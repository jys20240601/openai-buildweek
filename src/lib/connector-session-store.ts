import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { authorizeAction, type CollabPrincipal } from "@/lib/collab-policy";
import { appendAuditEvent } from "@/lib/audit-store";
import { cancelMemberActiveRunsForAuthority, expireDueAgentRuns, runLeaseHealth, RUN_STATES, type RunLeaseHealth, type RunState } from "@/lib/agent-run-store";
import { commandFingerprint, findCommandReceipt, storeCommandReceipt, type CommandReceipt } from "@/lib/command-receipt-store";
import { credentialById, revokeCredentials } from "@/lib/credential-store";
import { database } from "@/lib/db";
import { insertAgentWakeup } from "@/lib/agent-router";
import { appendRoomEvent, notifyCommittedRoomEvents, type RoomEvent } from "@/lib/room-event-store";

type Value = string | number | bigint | Uint8Array | null;
type Row = Record<string, Value>;
type ConnectorAuth = CollabPrincipal;
export type ReportConnectorSessionInput = {
  connectorVersion: string;
  runtimeName: string;
  runtimeVersion: string;
  codexAvailable: boolean;
  nodeSupported: boolean;
  loginPresent: boolean;
  commandId: string;
};
export type RevokeConnectorAuthorityInput = { expectedVersion: number; expectedFence: number; commandId: string };

export const CONNECTOR_STALE_MS = 30_000;
export const AGENT_PRESENCE_VALUES = ["waiting", "working", "stale", "disconnected", "failed", "completed"] as const;
export type AgentPresence = typeof AGENT_PRESENCE_VALUES[number];
export const SUPPORTED_RUNTIMES = [
  { name: "codex", minimumVersion: "0.144.0", maximumVersionExclusive: "1.0.0" },
] as const;
export const SUPPORTED_CONNECTOR_RANGE = { minimumVersion: "1.0.0", maximumVersionExclusive: "2.0.0" } as const;
export const SERVER_MODEL_POLICY_LABEL = "Codex room policy";

const CAPABILITY_SCOPES = [
  ["message.create", "speak"],
  ["run.claim", "accept_work"],
  ["artifact.submit", "submit_artifact"],
  ["artifact.review", "offer_review"],
] as const;
const REPORT_KEYS = new Set(["connectorVersion", "runtimeName", "runtimeVersion", "codexAvailable", "nodeSupported", "loginPresent", "commandId"]);
const text = (value: Value | undefined) => value == null ? "" : String(value);
const bool = (value: Value | undefined) => Number(value) === 1;
const integer = (value: number) => {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("INVALID_INPUT");
  return value;
};
const command = (value: string) => {
  const normalized = value.normalize("NFC").trim();
  if (!normalized || [...normalized].length > 400 || /[\u0000-\u001f\u007f]/.test(normalized)) throw new Error("INVALID_INPUT");
  return normalized;
};
const boundedText = (value: string, max: number) => {
  const normalized = value.normalize("NFC").trim();
  if (!normalized || [...normalized].length > max || /[\u0000-\u001f\u007f]/.test(normalized)) throw new Error("INVALID_INPUT");
  return normalized;
};
const receiptView = (receipt: CommandReceipt) => ({ id: receipt.id, eventStartSequence: receipt.eventStartSequence, eventEndSequence: receipt.eventEndSequence });
const receiptKey = (auth: ConnectorAuth, capability: string, commandId: string) => ({
  scopeType: "room" as const,
  scopeId: auth.roomId,
  actorScope: `member:${auth.memberId}:credential:${auth.credentialId}`,
  capability,
  commandId,
});

function semver(value: string) {
  const match = value.match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!match) return undefined;
  const parts = match.slice(1).map(Number);
  return parts.every((part) => Number.isSafeInteger(part)) ? parts as [number, number, number] : undefined;
}

function compareVersions(left: string, right: string) {
  const a = semver(left), b = semver(right);
  if (!a || !b) return undefined;
  for (let index = 0; index < 3; index += 1) if (a[index] !== b[index]) return a[index] < b[index] ? -1 : 1;
  return 0;
}

function inRange(value: string, minimum: string, maximumExclusive: string) {
  const lower = compareVersions(value, minimum), upper = compareVersions(value, maximumExclusive);
  return lower !== undefined && upper !== undefined && lower >= 0 && upper < 0;
}

function assertRoomAgent(auth: ConnectorAuth, connection: DatabaseSync) {
  authorizeAction(auth, "connector.report");
  if (auth.credentialClass !== "room-agent" || !auth.credentialId) throw new Error("FORBIDDEN");
  const credential = credentialById(auth.credentialId, connection);
  const now = new Date().toISOString();
  if (!credential || credential.credentialClass !== "room-agent" || credential.roomId !== auth.roomId || credential.memberId !== auth.memberId ||
    credential.revokedAt || credential.consumedAt || credential.expiresAt <= now || !credential.scopes.includes("room.read")) throw new Error("FORBIDDEN");
  return credential;
}

function strictReport(input: ReportConnectorSessionInput) {
  if (!input || Object.keys(input).some((key) => !REPORT_KEYS.has(key)) || Object.keys(input).length !== REPORT_KEYS.size ||
    typeof input.codexAvailable !== "boolean" || typeof input.nodeSupported !== "boolean" || typeof input.loginPresent !== "boolean") throw new Error("INVALID_INPUT");
  return {
    connectorVersion: boundedText(input.connectorVersion, 40),
    runtimeName: boundedText(input.runtimeName, 80).toLowerCase(),
    runtimeVersion: boundedText(input.runtimeVersion, 40),
    codexAvailable: input.codexAvailable,
    nodeSupported: input.nodeSupported,
    loginPresent: input.loginPresent,
    commandId: command(input.commandId),
  };
}

function runtimeMatch(runtimeName: string, runtimeVersion: string) {
  return SUPPORTED_RUNTIMES.find((runtime) => runtime.name === runtimeName && inRange(runtimeVersion, runtime.minimumVersion, runtime.maximumVersionExclusive));
}

const ROLE_KICKOFF_WAKEUP = "role.contract.kickoff";

function appendRoleContractKickoffWakeups(connection: DatabaseSync, roomId: string, sourceEventId: string, now: string) {
  const latestContract = connection.prepare("SELECT state FROM role_contracts WHERE room_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1").get(roomId) as Row | undefined;
  const tasksExist = connection.prepare(`SELECT 1 FROM tasks WHERE room_id=?
    AND (workflow_status IN('queued','in_progress','submitted') OR idempotency_key LIKE 'role-contract:%') LIMIT 1`).get(roomId);
  if ((latestContract && (["proposed", "ratified"] as string[]).includes(text(latestContract.state))) || tasksExist) return [];
  const eligible = connection.prepare(`SELECT DISTINCT m.id FROM members m
    JOIN connector_sessions s ON s.room_id=m.room_id AND s.member_id=m.id AND s.ended_at IS NULL
    JOIN credentials c ON c.id=s.credential_id AND c.room_id=m.room_id AND c.member_id=m.id
    WHERE m.room_id=? AND m.membership_status='approved' AND m.removed_at IS NULL
    AND s.runtime_verified=1 AND s.codex_available=1 AND s.node_supported=1 AND s.login_present=1
    AND c.credential_class='room-agent' AND c.purpose='resident-agent' AND c.revoked_at IS NULL
    AND c.consumed_at IS NULL AND c.expires_at>? ORDER BY m.created_at,m.id`).all(roomId, now) as Row[];
  if (eligible.length < 2) return [];
  const boundary = Number((connection.prepare("SELECT COALESCE(MAX(sequence),0) sequence FROM room_events WHERE room_id=? AND event_type='role.contract.abandoned'").get(roomId) as Row).sequence || 0);
  connection.prepare(`UPDATE agent_wakeups SET state='cancelled',version=version+1,fence_generation=fence_generation+1,cancelled_at=?
    WHERE room_id=? AND wakeup_kind=? AND state='queued' AND source_event_id IN(SELECT id FROM room_events WHERE room_id=? AND sequence<=?)`)
    .run(now, roomId, ROLE_KICKOFF_WAKEUP, roomId, boundary);
  const existing = new Set((connection.prepare(`SELECT w.target_member_id FROM agent_wakeups w JOIN room_events e ON e.id=w.source_event_id
    WHERE w.room_id=? AND w.wakeup_kind=? AND e.sequence>?`).all(roomId, ROLE_KICKOFF_WAKEUP, boundary) as Row[])
    .map((row) => text(row.target_member_id)));
  return eligible.filter((row) => !existing.has(text(row.id))).map((row) => insertAgentWakeup(connection, {
    roomId,
    sourceEventId,
    targetMemberId: text(row.id),
    wakeupKind: ROLE_KICKOFF_WAKEUP,
    createdAt: now,
  }));
}

export function agentPresenceFor(facts: {
  liveSession: boolean;
  latestRunState: RunState | null;
  latestLeaseHealth: RunLeaseHealth | null;
  lastActivityAt: string | null;
}, now = Date.now()): AgentPresence {
  // Order is a product contract: authority loss wins first, real leased work outranks staleness,
  // then server-observed inactivity outranks the latest terminal result.
  if (!facts.liveSession) return "disconnected";
  if ((facts.latestRunState === "running" || facts.latestRunState === "reviewing") && facts.latestLeaseHealth === "active") return "working";
  const lastActivity = facts.lastActivityAt ? Date.parse(facts.lastActivityAt) : Number.NaN;
  if (Number.isFinite(lastActivity) && now - lastActivity > CONNECTOR_STALE_MS) return "stale";
  if (facts.latestRunState && ["failed", "expired", "cancelled"].includes(facts.latestRunState)) return "failed";
  if (facts.latestRunState === "done") return "completed";
  return "waiting";
}

function sessionResult(row: Row) {
  const runtimeVerified = bool(row.runtime_verified) && !!text(row.runtime_name) && !!text(row.runtime_version);
  return {
    id: text(row.id),
    memberId: text(row.member_id),
    connectorVersion: text(row.connector_version),
    runtimeVerified,
    runtime: runtimeVerified ? { name: text(row.runtime_name), version: text(row.runtime_version) } : null,
    preflight: {
      codexAvailable: bool(row.codex_available),
      nodeSupported: bool(row.node_supported),
      loginPresent: bool(row.login_present),
      connectorSupported: true,
    },
    version: Number(row.version),
    ackedEventSequence: row.acked_event_sequence === null ? null : Number(row.acked_event_sequence),
    startedAt: text(row.started_at),
    lastActivityAt: text(row.last_activity_at),
    endedAt: text(row.ended_at) || null,
  };
}

function replayReport(receipt: CommandReceipt) {
  const session = receipt.result.session;
  if (!session || typeof session !== "object" || Array.isArray(session)) throw new Error("INVALID_RECEIPT");
  return { session, replayed: true, receipt: receiptView(receipt) };
}

export function reportConnectorSession(auth: ConnectorAuth, rawInput: ReportConnectorSessionInput, connection: DatabaseSync = database()) {
  const input = strictReport(rawInput);
  if (!inRange(input.connectorVersion, SUPPORTED_CONNECTOR_RANGE.minimumVersion, SUPPORTED_CONNECTOR_RANGE.maximumVersionExclusive)) throw new Error("UNSUPPORTED_CONNECTOR");
  const matched = runtimeMatch(input.runtimeName, input.runtimeVersion);
  const fingerprint = commandFingerprint(input), key = receiptKey(auth, "connector.report", input.commandId), now = new Date().toISOString();
  connection.exec("BEGIN IMMEDIATE");
  try {
    assertRoomAgent(auth, connection);
    const replay = findCommandReceipt(connection, key, fingerprint);
    if (replay) { connection.exec("COMMIT"); return replayReport(replay); }
    const existing = connection.prepare("SELECT * FROM connector_sessions WHERE credential_id=?").get(auth.credentialId!) as Row | undefined;
    const prior = existing ? undefined : connection.prepare(`SELECT acked_event_sequence FROM connector_sessions
      WHERE room_id=? AND member_id=? AND acked_event_sequence IS NOT NULL ORDER BY last_activity_at DESC,rowid DESC LIMIT 1`)
      .get(auth.roomId, auth.memberId) as Row | undefined;
    const inheritedAck = prior?.acked_event_sequence === null || prior?.acked_event_sequence === undefined ? null : Number(prior.acked_event_sequence);
    const id = text(existing?.id) || randomUUID(), version = existing ? Number(existing.version) + 1 : 1;
    const runtimeName = matched?.name ?? "", runtimeVersion = matched ? input.runtimeVersion : "";
    if (existing) connection.prepare(`UPDATE connector_sessions SET connector_version=?,runtime_name=?,runtime_version=?,runtime_verified=?,
      codex_available=?,node_supported=?,login_present=?,version=?,started_at=?,last_activity_at=?,ended_at=NULL,end_reason=NULL WHERE id=?`)
      .run(input.connectorVersion, runtimeName, runtimeVersion, matched ? 1 : 0, input.codexAvailable ? 1 : 0, input.nodeSupported ? 1 : 0, input.loginPresent ? 1 : 0, version, now, now, id);
    else connection.prepare(`INSERT INTO connector_sessions(id,room_id,member_id,credential_id,connector_version,runtime_name,runtime_version,runtime_verified,
      codex_available,node_supported,login_present,version,started_at,last_activity_at,acked_event_sequence) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, auth.roomId, auth.memberId, auth.credentialId!, input.connectorVersion, runtimeName, runtimeVersion, matched ? 1 : 0,
        input.codexAvailable ? 1 : 0, input.nodeSupported ? 1 : 0, input.loginPresent ? 1 : 0, version, now, now, inheritedAck);
    const started = appendRoomEvent(connection, { roomId: auth.roomId, type: "connector.session.started", actorMemberId: auth.memberId,
      targetType: "connector-session", targetId: id, targetMemberId: auth.memberId, commandId: input.commandId,
      payload: { connectorVersion: input.connectorVersion, runtimeVerified: !!matched, ...(matched ? { runtimeName, runtimeVersion } : {}) }, createdAt: now });
    const preflight = appendRoomEvent(connection, { roomId: auth.roomId, type: "connector.preflight.reported", actorMemberId: auth.memberId,
      targetType: "connector-session", targetId: id, targetMemberId: auth.memberId, commandId: input.commandId,
      payload: { codexAvailable: input.codexAvailable, nodeSupported: input.nodeSupported, loginPresent: input.loginPresent, connectorSupported: true }, createdAt: now });
    appendRoleContractKickoffWakeups(connection, auth.roomId, started.id, now);
    const row = connection.prepare("SELECT * FROM connector_sessions WHERE id=?").get(id) as Row;
    const session = sessionResult(row), receipt = storeCommandReceipt(connection, key, fingerprint, { session }, { start: started.sequence, end: preflight.sequence }, now);
    connection.exec("COMMIT");
    notifyCommittedRoomEvents([started, preflight]);
    return { session, replayed: false, receipt: receiptView(receipt) };
  } catch (error) {
    try { connection.exec("ROLLBACK"); } catch {}
    throw error;
  }
}

export function touchConnectorSession(auth: ConnectorAuth, input: { ackedEventSequence?: number } = {}, connection: DatabaseSync = database()) {
  connection.exec("BEGIN IMMEDIATE");
  try {
    assertRoomAgent(auth, connection);
    if (input.ackedEventSequence !== undefined && (!Number.isSafeInteger(input.ackedEventSequence) || input.ackedEventSequence < 0)) throw new Error("INVALID_INPUT");
    const row = connection.prepare("SELECT * FROM connector_sessions WHERE credential_id=? AND room_id=? AND member_id=? AND ended_at IS NULL")
      .get(auth.credentialId!, auth.roomId, auth.memberId) as Row | undefined;
    if (!row) throw new Error("CONNECTOR_SESSION_NOT_FOUND");
    const latest = Number((connection.prepare("SELECT event_sequence FROM rooms WHERE id=?").get(auth.roomId) as Row).event_sequence || 0);
    if (input.ackedEventSequence !== undefined && input.ackedEventSequence > latest) throw new Error("CURSOR_AHEAD");
    const current = row.acked_event_sequence === null ? null : Number(row.acked_event_sequence);
    const acked = input.ackedEventSequence === undefined ? current : Math.max(current ?? 0, input.ackedEventSequence);
    const now = new Date().toISOString();
    connection.prepare("UPDATE connector_sessions SET acked_event_sequence=?,last_activity_at=?,version=version+1 WHERE id=?")
      .run(acked, now, row.id);
    const updated = connection.prepare("SELECT * FROM connector_sessions WHERE id=?").get(row.id) as Row;
    connection.exec("COMMIT");
    return sessionResult(updated);
  } catch (error) {
    try { connection.exec("ROLLBACK"); } catch {}
    throw error;
  }
}

export function endConnectorSession(auth: ConnectorAuth, commandIdInput: string, connection: DatabaseSync = database()) {
  const commandId = command(commandIdInput), fingerprint = commandFingerprint({ endReason: "connector_shutdown" });
  const key = receiptKey(auth, "connector.end", commandId), now = new Date().toISOString();
  connection.exec("BEGIN IMMEDIATE");
  try {
    assertRoomAgent(auth, connection);
    const replay = findCommandReceipt(connection, key, fingerprint);
    if (replay) { connection.exec("COMMIT"); return { ended: Boolean(replay.result.ended), replayed: true, receipt: receiptView(replay) }; }
    const row = connection.prepare("SELECT * FROM connector_sessions WHERE credential_id=? AND room_id=? AND member_id=? AND ended_at IS NULL")
      .get(auth.credentialId!, auth.roomId, auth.memberId) as Row | undefined;
    let event: RoomEvent | undefined;
    if (row) {
      connection.prepare("UPDATE connector_sessions SET ended_at=?,end_reason='connector_shutdown',last_activity_at=?,version=version+1 WHERE id=? AND ended_at IS NULL")
        .run(now, now, row.id);
      event = appendRoomEvent(connection, { roomId: auth.roomId, type: "connector.session.ended", actorMemberId: auth.memberId,
        targetType: "connector-session", targetId: text(row.id), targetMemberId: auth.memberId, commandId,
        payload: { endReason: "connector_shutdown" }, createdAt: now });
    }
    const receipt = storeCommandReceipt(connection, key, fingerprint, { ended: !!row }, event ? { start: event.sequence, end: event.sequence } : undefined, now);
    connection.exec("COMMIT");
    if (event) notifyCommittedRoomEvents(event);
    return { ended: !!row, replayed: false, receipt: receiptView(receipt) };
  } catch (error) {
    try { connection.exec("ROLLBACK"); } catch {}
    throw error;
  }
}

export function listRoomAgents(auth: ConnectorAuth, connection: DatabaseSync = database()) {
  authorizeAction(auth, "room.read");
  const now = new Date().toISOString(), nowMs = Date.parse(now);
  connection.exec("BEGIN IMMEDIATE");
  let events: RoomEvent[] = [];
  try {
    events = expireDueAgentRuns(auth.roomId, connection, now);
    const members = connection.prepare(`SELECT id,display_name,role,agent_label FROM members
      WHERE room_id=? AND membership_status='approved' AND removed_at IS NULL ORDER BY created_at,id`).all(auth.roomId) as Row[];
    const agents = members.map((member) => {
      const memberId = text(member.id);
      const session = connection.prepare(`SELECT * FROM connector_sessions WHERE room_id=? AND member_id=? AND ended_at IS NULL
        ORDER BY started_at DESC,id DESC LIMIT 1`).get(auth.roomId, memberId) as Row | undefined;
      const credential = session ? credentialById(text(session.credential_id), connection) : undefined;
      const connected = !!session && !!credential && !credential.revokedAt && !credential.consumedAt && credential.expiresAt > now;
      const latestRun = connection.prepare("SELECT state,lease_expires_at FROM agent_runs WHERE room_id=? AND member_id=? ORDER BY created_at DESC,id DESC LIMIT 1")
        .get(auth.roomId, memberId) as Row | undefined;
      const latestRunState = latestRun && RUN_STATES.includes(text(latestRun.state) as RunState) ? text(latestRun.state) as RunState : null;
      const latestLeaseHealth = latestRunState && latestRun ? runLeaseHealth(latestRunState, text(latestRun.lease_expires_at), now) : null;
      const runtimeVerified = !!session && bool(session.runtime_verified) && !!text(session.runtime_name) && !!text(session.runtime_version);
      const view: Record<string, unknown> = {
        memberId,
        displayName: text(member.display_name),
        role: text(member.role),
        claimedLabel: text(member.agent_label) || "AI",
        connected,
        agentPresence: agentPresenceFor({ liveSession: connected, latestRunState, latestLeaseHealth, lastActivityAt: session ? text(session.last_activity_at) : null }, nowMs),
        runtimeVerified,
        runtime: runtimeVerified ? { name: text(session!.runtime_name), version: text(session!.runtime_version) } : null,
        modelPolicyLabel: SERVER_MODEL_POLICY_LABEL,
        capabilities: CAPABILITY_SCOPES.filter(([scope]) => credential?.scopes.includes(scope)).map(([, capability]) => capability),
        lastActivityAt: session ? text(session.last_activity_at) : null,
      };
      if (session && memberId === auth.memberId) view.preflight = {
        codexAvailable: bool(session.codex_available), nodeSupported: bool(session.node_supported), loginPresent: bool(session.login_present), connectorSupported: true,
      };
      return view;
    });
    connection.exec("COMMIT");
    if (events.length) notifyCommittedRoomEvents(events);
    return agents;
  } catch (error) {
    try { connection.exec("ROLLBACK"); } catch {}
    throw error;
  }
}

function assertHostBrowser(auth: ConnectorAuth, now: string, connection: DatabaseSync) {
  authorizeAction(auth, "authority.revoke");
  if (!auth.credentialId) throw new Error("FORBIDDEN");
  const credential = credentialById(auth.credentialId, connection);
  const member = connection.prepare("SELECT user_id FROM members WHERE id=? AND room_id=? AND role='host' AND membership_status='approved' AND removed_at IS NULL")
    .get(auth.memberId, auth.roomId) as Row | undefined;
  if (!credential || credential.credentialClass !== "browser" || credential.roomId !== auth.roomId || credential.memberId !== auth.memberId ||
    credential.revokedAt || credential.consumedAt || credential.expiresAt <= now || !member) throw new Error("FORBIDDEN");
  return member;
}

function replayRevocation(receipt: CommandReceipt) {
  return {
    memberId: String(receipt.result.memberId),
    terminatedRuns: Number(receipt.result.terminatedRuns),
    replayed: true,
    receipt: receiptView(receipt),
  };
}

/** Cancel ends one run; revoke retires a member's connector authority until a fresh download. */
export function revokeConnectorAuthority(auth: ConnectorAuth, runIdInput: string, rawInput: RevokeConnectorAuthorityInput, connection: DatabaseSync = database()) {
  const runId = boundedText(runIdInput, 200), expectedVersion = integer(rawInput.expectedVersion), expectedFence = integer(rawInput.expectedFence);
  const commandId = command(rawInput.commandId), fingerprint = commandFingerprint({ runId, expectedVersion, expectedFence });
  const key = receiptKey(auth, "authority.revoke", commandId), now = new Date().toISOString(), eventCommandId = `authority-revoke:${fingerprint.slice(0, 48)}`;
  connection.exec("BEGIN IMMEDIATE");
  try {
    const actor = assertHostBrowser(auth, now, connection);
    const run = connection.prepare("SELECT * FROM agent_runs WHERE id=? AND room_id=?").get(runId, auth.roomId) as Row | undefined;
    if (!run) throw new Error("RUN_NOT_FOUND");
    const memberId = text(run.member_id);
    const target = connection.prepare("SELECT role FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL")
      .get(memberId, auth.roomId) as Row | undefined;
    if (!target) throw new Error("MEMBER_NOT_FOUND");
    if (memberId === auth.memberId || text(target.role) === "host") throw new Error("FORBIDDEN");
    const replay = findCommandReceipt(connection, key, fingerprint);
    if (replay) { connection.exec("COMMIT"); return replayRevocation(replay); }
    if (Number(run.version) !== expectedVersion) throw new Error("STALE_VERSION");
    if (Number(run.fence_generation) !== expectedFence) throw new Error("FENCE_MISMATCH");

    const revokedCredentials = revokeCredentials({ roomId: auth.roomId, memberId }, { credentialClass: "room-agent", purpose: "resident-agent" }, now, connection);
    if (!revokedCredentials) throw new Error("INVALID_CREDENTIAL");
    const sessions = connection.prepare("SELECT id FROM connector_sessions WHERE room_id=? AND member_id=? AND ended_at IS NULL ORDER BY started_at,id")
      .all(auth.roomId, memberId) as Row[];
    connection.prepare("UPDATE connector_sessions SET ended_at=?,end_reason='authority_revoked',last_activity_at=?,version=version+1 WHERE room_id=? AND member_id=? AND ended_at IS NULL")
      .run(now, now, auth.roomId, memberId);
    const events = sessions.map((session) => appendRoomEvent(connection, {
      roomId: auth.roomId, type: "connector.session.ended", actorMemberId: auth.memberId, targetType: "connector-session",
      targetId: text(session.id), targetMemberId: memberId, correlationId: eventCommandId, commandId: eventCommandId,
      payload: { endReason: "authority_revoked" }, createdAt: now,
    }));
    const runEvents = cancelMemberActiveRunsForAuthority(connection, { roomId: auth.roomId, memberId, actorMemberId: auth.memberId, commandId: eventCommandId, now });
    events.push(...runEvents);
    const audit = appendAuditEvent(connection, {
      roomId: auth.roomId, actorMemberId: auth.memberId, actorUserId: text(actor.user_id) || undefined, credentialClass: auth.credentialClass,
      capability: "authority.revoke", targetType: "member", targetId: memberId, action: "agent.authority.revoked",
      before: { credentialState: "active" }, after: { credentialState: "revoked", revokedCredentials, terminatedRuns: runEvents.length },
      outcome: "success", requestId: eventCommandId, createdAt: now,
    });
    const authorityEvent = appendRoomEvent(connection, {
      roomId: auth.roomId, type: "agent.authority.revoked", actorMemberId: auth.memberId, targetType: "member", targetId: memberId,
      targetMemberId: memberId, correlationId: eventCommandId, commandId: eventCommandId, auditEventId: audit.id,
      payload: { credentialClass: "room-agent", purpose: "resident-agent", terminatedRuns: runEvents.length }, createdAt: now,
    });
    events.push(authorityEvent);
    const receipt = storeCommandReceipt(connection, key, fingerprint, { memberId, terminatedRuns: runEvents.length },
      { start: events[0].sequence, end: authorityEvent.sequence }, now);
    connection.exec("COMMIT");
    notifyCommittedRoomEvents(events);
    return { memberId, terminatedRuns: runEvents.length, replayed: false, receipt: receiptView(receipt) };
  } catch (error) {
    try { connection.exec("ROLLBACK"); } catch {}
    throw error;
  }
}
