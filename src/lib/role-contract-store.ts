import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { appendAuditEvent } from "@/lib/audit-store";
import { authorizeAction, type CollabPrincipal } from "@/lib/collab-policy";
import { listTasks, materializeRoleContractTasks } from "@/lib/collab-store";
import { commandFingerprint, findCommandReceipt, storeCommandReceipt, type CommandReceipt } from "@/lib/command-receipt-store";
import { database } from "@/lib/db";
import { appendRoomEvent, notifyCommittedRoomEvents, type RoomEvent } from "@/lib/room-event-store";

type Value = string | number | bigint | Uint8Array | null;
type Row = Record<string, Value>;
export const ROLE_CONTRACT_STATES = ["negotiating", "proposed", "ratified", "abandoned"] as const;
export type RoleContractState = typeof ROLE_CONTRACT_STATES[number];
export type RoleProposalInput = { ownerMemberId: string; role: string; taskTitle: string; acceptanceCriteria: string };
export type ProposeRoleContractInput = { expectedVersion: number; commandId: string; proposals: RoleProposalInput[]; maxTurns?: number };
export type DecideRoleContractInput = { decision: "ratify" | "reject"; expectedVersion: number; commandId: string };

const SERVER_MAX_TURNS = 6;
const text = (value: Value | undefined) => value == null ? "" : String(value);
const number = (value: Value | undefined) => Number(value || 0);
const receiptView = (receipt: CommandReceipt) => ({ id: receipt.id, eventStartSequence: receipt.eventStartSequence, eventEndSequence: receipt.eventEndSequence });

function normalized(value: string, max: number) {
  if (typeof value !== "string") throw new Error("INVALID_INPUT");
  const result = value.normalize("NFC").trim();
  if (!result || [...result].length > max || /[\u0000-\u001f\u007f]/.test(result)) throw new Error("INVALID_INPUT");
  return result;
}

function expectedVersion(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("INVALID_INPUT");
  return value;
}

function key(auth: CollabPrincipal, capability: string, commandId: string) {
  return { scopeType: "room" as const, scopeId: auth.roomId, actorScope: `member:${auth.memberId}:credential:${auth.credentialId}`, capability, commandId };
}

function assertRoomAgent(auth: CollabPrincipal, connection: DatabaseSync, now: string) {
  authorizeAction(auth, "contract.propose");
  if (auth.credentialClass !== "room-agent" || !auth.credentialId) throw new Error("FORBIDDEN");
  const valid = connection.prepare(`SELECT 1 FROM credentials WHERE id=? AND credential_class='room-agent' AND audience=?
    AND room_id=? AND member_id=? AND purpose='resident-agent' AND revoked_at IS NULL AND consumed_at IS NULL AND expires_at>?`)
    .get(auth.credentialId, `room:${auth.roomId}`, auth.roomId, auth.memberId, now);
  if (!valid) throw new Error("FORBIDDEN");
}

function assertHostBrowser(auth: CollabPrincipal, connection: DatabaseSync, now: string) {
  authorizeAction(auth, "contract.ratify");
  if (auth.credentialClass !== "browser" || auth.role !== "host" || !auth.credentialId) throw new Error("FORBIDDEN");
  const valid = connection.prepare(`SELECT 1 FROM credentials WHERE id=? AND credential_class='browser' AND audience=?
    AND room_id=? AND member_id=? AND purpose='room-access' AND revoked_at IS NULL AND consumed_at IS NULL AND expires_at>?`)
    .get(auth.credentialId, `room:${auth.roomId}`, auth.roomId, auth.memberId, now);
  if (!valid) throw new Error("FORBIDDEN");
}

function proposalsFor(connection: DatabaseSync, contractId: string) {
  return (connection.prepare("SELECT * FROM role_contract_proposals WHERE contract_id=? ORDER BY turn_index,id").all(contractId) as Row[]).map(row => ({
    id: text(row.id),
    proposerMemberId: text(row.proposer_member_id),
    ownerMemberId: text(row.owner_member_id),
    role: text(row.proposed_role),
    taskTitle: text(row.proposed_task_title),
    acceptanceCriteria: text(row.proposed_acceptance_criteria),
    turnIndex: number(row.turn_index),
  }));
}

function liveAgentMemberIds(connection: DatabaseSync, roomId: string, now: string) {
  return (connection.prepare(`SELECT DISTINCT m.id FROM members m
    JOIN connector_sessions s ON s.room_id=m.room_id AND s.member_id=m.id AND s.ended_at IS NULL
    JOIN credentials c ON c.id=s.credential_id AND c.room_id=m.room_id AND c.member_id=m.id
    WHERE m.room_id=? AND m.membership_status='approved' AND m.removed_at IS NULL
    AND s.runtime_verified=1 AND s.codex_available=1 AND s.node_supported=1 AND s.login_present=1
    AND c.credential_class='room-agent' AND c.purpose='resident-agent' AND c.revoked_at IS NULL
    AND c.consumed_at IS NULL AND c.expires_at>? ORDER BY m.created_at,m.id`)
    .all(roomId, now) as Row[]).map(row => text(row.id));
}

function diagnostics(connection: DatabaseSync, row: Row, now: string) {
  const proposals = proposalsFor(connection, text(row.id)), owners = proposals.map(item => item.ownerMemberId);
  const overlap = new Set(owners).size !== owners.length;
  const owned = new Set(owners), gaps = liveAgentMemberIds(connection, text(row.room_id), now).filter(memberId => !owned.has(memberId));
  return { proposals, overlap, gaps, proposerCount: new Set(proposals.map(item => item.proposerMemberId)).size };
}

function allowedActions(auth: CollabPrincipal, state: RoleContractState) {
  if (state === "negotiating" && auth.credentialClass === "room-agent") return ["propose"];
  if (state === "proposed" && auth.credentialClass === "browser" && auth.role === "host") return ["ratify", "reject"];
  return [];
}

function project(connection: DatabaseSync, auth: CollabPrincipal, row: Row, now: string, override?: { overlap?: boolean; gaps?: string[] }) {
  const state = text(row.state) as RoleContractState, current = diagnostics(connection, row, now);
  const projection: Record<string, unknown> = {
    id: text(row.id),
    roomId: text(row.room_id),
    state,
    version: number(row.version),
    turnsUsed: number(row.turns_used),
    maxTurns: number(row.max_turns),
    overlap: override?.overlap ?? current.overlap,
    gaps: override?.gaps ?? current.gaps,
    proposals: current.proposals,
    terminalReason: text(row.terminal_reason) || null,
    allowedActions: allowedActions(auth, state),
    createdAt: text(row.created_at),
    updatedAt: text(row.updated_at),
  };
  if (state === "ratified") projection.ratifiedRoles = current.proposals.map(item => ({ ownerMemberId: item.ownerMemberId, role: item.role }));
  return projection;
}

function rowForReceipt(connection: DatabaseSync, receipt: CommandReceipt, roomId: string) {
  const row = connection.prepare("SELECT * FROM role_contracts WHERE id=? AND room_id=?").get(String(receipt.result.contractId || ""), roomId) as Row | undefined;
  if (!row) throw new Error("COMMAND_RECEIPT_CORRUPT");
  return row;
}

export function readRoleContract(auth: CollabPrincipal, connection: DatabaseSync = database()) {
  authorizeAction(auth, "room.read");
  const row = connection.prepare("SELECT * FROM role_contracts WHERE room_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1").get(auth.roomId) as Row | undefined;
  return row ? project(connection, auth, row, new Date().toISOString()) : null;
}

export function proposeRoleContractTurn(auth: CollabPrincipal, input: ProposeRoleContractInput, connection: DatabaseSync = database()) {
  const commandId = normalized(input.commandId, 400), expected = expectedVersion(input.expectedVersion);
  if (!Array.isArray(input.proposals) || !input.proposals.length || input.proposals.length > 50) throw new Error("INVALID_INPUT");
  const proposals = input.proposals.map(item => ({
    ownerMemberId: normalized(item.ownerMemberId, 200),
    role: normalized(item.role, 160),
    taskTitle: normalized(item.taskTitle, 160),
    acceptanceCriteria: normalized(item.acceptanceCriteria, 4000),
  }));
  const fingerprint = commandFingerprint({ expectedVersion: expected, proposals }), receiptKey = key(auth, "role.contract.propose", commandId);
  const now = new Date().toISOString();
  connection.exec("BEGIN IMMEDIATE");
  try {
    assertRoomAgent(auth, connection, now);
    const replay = findCommandReceipt(connection, receiptKey, fingerprint);
    if (replay) {
      const row = rowForReceipt(connection, replay, auth.roomId), contract = project(connection, auth, row, now, {
        overlap: Boolean(replay.result.overlap),
        gaps: Array.isArray(replay.result.gaps) ? replay.result.gaps.map(String) : [],
      });
      connection.exec("COMMIT");
      return { contract, replayed: true, created: false, receipt: receiptView(replay) };
    }
    let row = connection.prepare("SELECT * FROM role_contracts WHERE room_id=? AND state IN('negotiating','proposed') ORDER BY created_at DESC,rowid DESC LIMIT 1").get(auth.roomId) as Row | undefined;
    let created = false;
    if (!row) {
      if (expected !== 0) throw new Error("STALE_VERSION");
      const id = randomUUID();
      connection.prepare(`INSERT INTO role_contracts(id,room_id,state,version,turns_used,max_turns,created_at,updated_at)
        VALUES(?,?,'negotiating',0,0,?,?,?)`).run(id, auth.roomId, SERVER_MAX_TURNS, now, now);
      row = connection.prepare("SELECT * FROM role_contracts WHERE id=?").get(id) as Row;
      created = true;
    }
    if (text(row.state) !== "negotiating") throw new Error("CONTRACT_NOT_NEGOTIATING");
    if (number(row.version) !== expected) throw new Error("STALE_VERSION");
    for (const item of proposals) {
      if (!connection.prepare("SELECT 1 FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL").get(item.ownerMemberId, auth.roomId)) throw new Error("INVALID_CONTRACT_OWNER");
    }
    const turnIndex = number(row.turns_used) + 1, unique = new Map<string, typeof proposals[number]>();
    for (const item of proposals) if (!unique.has(item.ownerMemberId)) unique.set(item.ownerMemberId, item);
    const insert = connection.prepare(`INSERT INTO role_contract_proposals(id,contract_id,room_id,proposer_member_id,owner_member_id,proposed_role,proposed_task_title,proposed_acceptance_criteria,turn_index,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`);
    for (const item of unique.values()) insert.run(randomUUID(), row.id, auth.roomId, auth.memberId, item.ownerMemberId, item.role, item.taskTitle, item.acceptanceCriteria, turnIndex, now);
    const current = diagnostics(connection, row, now), overlap = proposals.length !== unique.size || current.overlap, gaps = current.gaps;
    const converged = !overlap && gaps.length === 0 && current.proposerCount >= 2;
    const abandoned = !converged && turnIndex >= number(row.max_turns), state: RoleContractState = converged ? "proposed" : abandoned ? "abandoned" : "negotiating";
    const terminalReason = abandoned ? "turn_budget_exhausted" : null, nextVersion = expected + 1;
    const changed = connection.prepare(`UPDATE role_contracts SET state=?,version=?,turns_used=?,terminal_reason=?,updated_at=?,abandoned_at=?
      WHERE id=? AND state='negotiating' AND version=? AND turns_used=?`).run(state, nextVersion, turnIndex, terminalReason, now, abandoned ? now : null, row.id, expected, turnIndex - 1);
    if (Number(changed.changes) !== 1) throw new Error("STALE_VERSION");
    row = connection.prepare("SELECT * FROM role_contracts WHERE id=?").get(row.id) as Row;
    const eventType = state === "proposed" ? "role.contract.proposed" : state === "abandoned" ? "role.contract.abandoned" : "role.contract.countered";
    const audit = appendAuditEvent(connection, { roomId: auth.roomId, actorMemberId: auth.memberId, credentialClass: auth.credentialClass,
      capability: "contract.propose", targetType: "role-contract", targetId: text(row.id), action: eventType,
      before: { status: "negotiating", version: expected }, after: { status: state, version: nextVersion }, outcome: "success", requestId: commandId, createdAt: now });
    const payload = state === "abandoned"
      ? { contractId: text(row.id), state, terminalReason, version: nextVersion }
      : { contractId: text(row.id), state, version: nextVersion, turnIndex, proposalCount: unique.size };
    const event = appendRoomEvent(connection, { roomId: auth.roomId, type: eventType, actorMemberId: auth.memberId, targetType: "role-contract",
      targetId: text(row.id), targetMemberId: auth.memberId, commandId, auditEventId: audit.id, correlationId: `role-contract:${text(row.id)}`, payload, createdAt: now });
    const receipt = storeCommandReceipt(connection, receiptKey, fingerprint, { contractId: text(row.id), state, version: nextVersion, overlap, gaps }, { start: event.sequence, end: event.sequence }, now);
    const contract = project(connection, auth, row, now, { overlap, gaps });
    connection.exec("COMMIT");
    notifyCommittedRoomEvents(event);
    return { contract, replayed: false, created, receipt: receiptView(receipt) };
  } catch (error) {
    try { connection.exec("ROLLBACK"); } catch {}
    throw error;
  }
}

export function decideRoleContract(auth: CollabPrincipal, contractIdInput: string, input: DecideRoleContractInput, connection: DatabaseSync = database()) {
  const contractId = normalized(contractIdInput, 200), commandId = normalized(input.commandId, 400), expected = expectedVersion(input.expectedVersion);
  if (!(["ratify", "reject"] as string[]).includes(input.decision)) throw new Error("INVALID_INPUT");
  const fingerprint = commandFingerprint({ contractId, decision: input.decision, expectedVersion: expected }), receiptKey = key(auth, "role.contract.decide", commandId);
  const now = new Date().toISOString();
  connection.exec("BEGIN IMMEDIATE");
  try {
    assertHostBrowser(auth, connection, now);
    const replay = findCommandReceipt(connection, receiptKey, fingerprint);
    if (replay) {
      const row = rowForReceipt(connection, replay, auth.roomId), taskIds = Array.isArray(replay.result.taskIds) ? replay.result.taskIds.map(String) : [];
      const tasks = listTasks(auth).filter(task => taskIds.includes(task.id));
      connection.exec("COMMIT");
      return { contract: project(connection, auth, row, now), tasks, replayed: true, receipt: receiptView(replay) };
    }
    let row = connection.prepare("SELECT * FROM role_contracts WHERE id=? AND room_id=?").get(contractId, auth.roomId) as Row | undefined;
    if (!row) throw new Error("CONTRACT_NOT_FOUND");
    if (text(row.state) !== "proposed") throw new Error("CONTRACT_NOT_PROPOSED");
    if (number(row.version) !== expected) throw new Error("STALE_VERSION");
    const nextVersion = expected + 1, ratified = input.decision === "ratify", state: RoleContractState = ratified ? "ratified" : "abandoned";
    const terminalReason = ratified ? null : "host_rejected";
    const changed = connection.prepare(`UPDATE role_contracts SET state=?,version=?,ratified_by_member_id=?,terminal_reason=?,updated_at=?,ratified_at=?,abandoned_at=?
      WHERE id=? AND room_id=? AND state='proposed' AND version=?`).run(state, nextVersion, ratified ? auth.memberId : null, terminalReason, now, ratified ? now : null, ratified ? null : now, contractId, auth.roomId, expected);
    if (Number(changed.changes) !== 1) throw new Error("STALE_VERSION");
    const events: RoomEvent[] = [];
    let tasks: ReturnType<typeof listTasks> = [];
    if (ratified) {
      const roleTasks = proposalsFor(connection, contractId).map(item => ({ ownerMemberId: item.ownerMemberId, title: item.taskTitle, acceptanceCriteria: item.acceptanceCriteria }));
      const materialized = materializeRoleContractTasks(auth, { contractId, tasks: roleTasks, createdAt: now }, connection);
      tasks = materialized.tasks;
      events.push(...materialized.events);
    }
    const audit = appendAuditEvent(connection, { roomId: auth.roomId, actorMemberId: auth.memberId, credentialClass: auth.credentialClass,
      capability: "contract.ratify", targetType: "role-contract", targetId: contractId,
      action: ratified ? "role.contract.ratified" : "role.contract.abandoned", before: { status: "proposed", version: expected },
      after: { status: state, version: nextVersion }, outcome: "success", requestId: commandId, createdAt: now });
    const event = appendRoomEvent(connection, { roomId: auth.roomId, type: ratified ? "role.contract.ratified" : "role.contract.abandoned",
      actorMemberId: auth.memberId, targetType: "role-contract", targetId: contractId, commandId, auditEventId: audit.id,
      correlationId: `role-contract:${contractId}`, payload: ratified
        ? { contractId, state, version: nextVersion, taskCount: tasks.length }
        : { contractId, state, version: nextVersion, terminalReason }, createdAt: now });
    events.push(event);
    row = connection.prepare("SELECT * FROM role_contracts WHERE id=?").get(contractId) as Row;
    const receipt = storeCommandReceipt(connection, receiptKey, fingerprint, { contractId, state, version: nextVersion, taskIds: tasks.map(task => task.id) }, { start: events[0].sequence, end: event.sequence }, now);
    const contract = project(connection, auth, row, now);
    connection.exec("COMMIT");
    notifyCommittedRoomEvents(events);
    return { contract, tasks, replayed: false, receipt: receiptView(receipt) };
  } catch (error) {
    try { connection.exec("ROLLBACK"); } catch {}
    throw error;
  }
}
