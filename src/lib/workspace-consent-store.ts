/**
 * Workspace consent is a sixth room-scoped capability. Its room/member binding, purpose, scope,
 * expiry, and revocation are independent from browser, account-agent, room-agent, launch, and run
 * authority; none of those five credentials may be interchanged with this one.
 */
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { cancelMemberActiveRunsForConsent } from "@/lib/agent-run-store";
import { appendAuditEvent } from "@/lib/audit-store";
import { authorizeAction, type CollabPrincipal } from "@/lib/collab-policy";
import { commandFingerprint, findCommandReceipt, storeCommandReceipt, type CommandReceipt } from "@/lib/command-receipt-store";
import { credentialForSecret, issueCredential, revokeCredential } from "@/lib/credential-store";
import { database } from "@/lib/db";
import { appendRoomEvent, notifyCommittedRoomEvents, type RoomEvent } from "@/lib/room-event-store";

type Value = string | number | bigint | Uint8Array | null;
type Row = Record<string, Value>;
export type GrantWorkspaceConsentInput = { workspaceLabel: string; commandId: string };
export type RevokeWorkspaceConsentInput = { commandId: string };

const CONSENT_TTL_MS = 4 * 60 * 60_000;
const text = (value: Value | undefined) => value == null ? "" : String(value);
const receiptView = (receipt: CommandReceipt) => ({
  id: receipt.id,
  eventStartSequence: receipt.eventStartSequence,
  eventEndSequence: receipt.eventEndSequence,
});

function normalized(value: string, max: number) {
  if (typeof value !== "string") throw new Error("INVALID_INPUT");
  const result = value.normalize("NFC").trim();
  if (!result || [...result].length > max || /[\u0000-\u001f\u007f]/.test(result)) throw new Error("INVALID_INPUT");
  return result;
}

function workspaceLabel(value: string) {
  const label = normalized(value, 40);
  if (/^(?:[A-Za-z]:|[\\/]|~[\\/]|file:)/i.test(label)) {
    throw new Error("INVALID_INPUT");
  }
  return label;
}

function receiptKey(auth: CollabPrincipal, capability: string, commandId: string) {
  return {
    scopeType: "room" as const,
    scopeId: auth.roomId,
    actorScope: `member:${auth.memberId}:credential:${auth.credentialId}`,
    capability,
    commandId,
  };
}

function assertBrowser(auth: CollabPrincipal, connection: DatabaseSync, now: string) {
  authorizeAction(auth, "consent.manage");
  if (auth.credentialClass !== "browser" || !auth.credentialId) throw new Error("FORBIDDEN");
  const valid = connection.prepare(`SELECT 1 FROM credentials WHERE id=? AND credential_class='browser' AND audience=?
    AND room_id=? AND member_id=? AND purpose='room-access' AND revoked_at IS NULL AND consumed_at IS NULL AND expires_at>?`)
    .get(auth.credentialId, `room:${auth.roomId}`, auth.roomId, auth.memberId, now);
  const member = connection.prepare("SELECT 1 FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL")
    .get(auth.memberId, auth.roomId);
  if (!valid || !member) throw new Error("FORBIDDEN");
}

function projection(connection: DatabaseSync, auth: CollabPrincipal, memberId: string, now = new Date().toISOString()) {
  const member = connection.prepare("SELECT 1 FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL")
    .get(memberId, auth.roomId);
  if (!member) throw new Error("MEMBER_NOT_FOUND");
  const row = connection.prepare(`SELECT wc.*,c.expires_at capability_expires_at FROM workspace_consents wc
    JOIN credentials c ON c.id=wc.credential_id WHERE wc.room_id=? AND wc.member_id=? AND wc.revoked_at IS NULL
    AND c.revoked_at IS NULL AND c.consumed_at IS NULL AND c.expires_at>? ORDER BY wc.granted_at DESC,wc.id DESC LIMIT 1`)
    .get(auth.roomId, memberId, now) as Row | undefined;
  if (!row) return { granted: false };
  const consent: Record<string, unknown> = {
    granted: true,
    grantedAt: text(row.granted_at),
    capabilityExpiresAt: text(row.capability_expires_at),
  };
  if (memberId === auth.memberId) consent.workspaceLabel = text(row.workspace_label);
  return consent;
}

export function readWorkspaceConsent(auth: CollabPrincipal, memberId = auth.memberId, connection: DatabaseSync = database()) {
  authorizeAction(auth, "room.read");
  return projection(connection, auth, normalized(memberId, 200));
}

export function grantWorkspaceConsent(auth: CollabPrincipal, input: GrantWorkspaceConsentInput, connection: DatabaseSync = database()) {
  const label = workspaceLabel(input.workspaceLabel), commandId = normalized(input.commandId, 400);
  const fingerprint = commandFingerprint({ workspaceLabel: label }), key = receiptKey(auth, "workspace.consent.grant", commandId);
  const now = new Date().toISOString(), expiresAt = new Date(Date.parse(now) + CONSENT_TTL_MS).toISOString();
  connection.exec("BEGIN IMMEDIATE");
  try {
    assertBrowser(auth, connection, now);
    const replay = findCommandReceipt(connection, key, fingerprint);
    if (replay) {
      const consent = projection(connection, auth, auth.memberId, now);
      connection.exec("COMMIT");
      return { consent, replayed: true, receipt: receiptView(replay) };
    }

    const prior = connection.prepare("SELECT id,credential_id FROM workspace_consents WHERE room_id=? AND member_id=? AND revoked_at IS NULL")
      .get(auth.roomId, auth.memberId) as Row | undefined;
    if (prior) {
      connection.prepare("UPDATE workspace_consents SET revoked_at=?,version=version+1 WHERE id=? AND revoked_at IS NULL").run(now, prior.id);
      const priorCredentialId = text(prior.credential_id);
      if (priorCredentialId) revokeCredential(priorCredentialId, { roomId: auth.roomId, memberId: auth.memberId }, now, connection);
    }

    const actor = connection.prepare("SELECT user_id FROM members WHERE id=? AND room_id=?").get(auth.memberId, auth.roomId) as Row;
    const issued = issueCredential({
      credentialClass: "room-agent",
      audience: `room:${auth.roomId}`,
      subjectUserId: text(actor.user_id) || undefined,
      roomId: auth.roomId,
      memberId: auth.memberId,
      purpose: "workspace-consent",
      scopes: ["workspace.execute"],
      createdAt: now,
      expiresAt,
      secretPrefix: "ocw_",
    }, connection);
    const consentId = randomUUID();
    connection.prepare(`INSERT INTO workspace_consents(id,room_id,member_id,credential_id,workspace_label,version,granted_at)
      VALUES(?,?,?,?,?,1,?)`).run(consentId, auth.roomId, auth.memberId, issued.credential.id, label, now);
    const audit = appendAuditEvent(connection, {
      roomId: auth.roomId,
      actorMemberId: auth.memberId,
      credentialClass: auth.credentialClass,
      capability: "consent.manage",
      targetType: "workspace-consent",
      targetId: consentId,
      action: "workspace.consent.granted",
      before: { status: prior ? "replaced" : "absent" },
      after: { status: "granted", expiresAt },
      outcome: "accepted",
      requestId: commandId,
      createdAt: now,
    });
    const event = appendRoomEvent(connection, {
      roomId: auth.roomId,
      type: "workspace.consent.granted",
      actorMemberId: auth.memberId,
      targetType: "workspace-consent",
      targetId: consentId,
      targetMemberId: auth.memberId,
      commandId,
      auditEventId: audit.id,
      payload: { labelLength: [...label].length },
      createdAt: now,
    });
    const receipt = storeCommandReceipt(connection, key, fingerprint, { consentId, grantedAt: now, expiresAt }, { start: event.sequence, end: event.sequence }, now);
    const consent = projection(connection, auth, auth.memberId, now);
    connection.exec("COMMIT");
    notifyCommittedRoomEvents(event);
    return { consent, capabilitySecret: issued.secret, replayed: false, receipt: receiptView(receipt) };
  } catch (error) {
    try { connection.exec("ROLLBACK"); } catch {}
    throw error;
  }
}

export function revokeWorkspaceConsent(auth: CollabPrincipal, input: RevokeWorkspaceConsentInput, connection: DatabaseSync = database()) {
  const commandId = normalized(input.commandId, 400), fingerprint = commandFingerprint({ revoke: true });
  const key = receiptKey(auth, "workspace.consent.revoke", commandId), now = new Date().toISOString();
  connection.exec("BEGIN IMMEDIATE");
  try {
    assertBrowser(auth, connection, now);
    const replay = findCommandReceipt(connection, key, fingerprint);
    if (replay) {
      const consent = projection(connection, auth, auth.memberId, now);
      connection.exec("COMMIT");
      return { consent, terminatedRuns: Number(replay.result.terminatedRuns), replayed: true, receipt: receiptView(replay) };
    }
    const active = connection.prepare("SELECT id,credential_id FROM workspace_consents WHERE room_id=? AND member_id=? AND revoked_at IS NULL")
      .get(auth.roomId, auth.memberId) as Row | undefined;
    const events: RoomEvent[] = [];
    let terminatedRuns = 0;
    if (active) {
      connection.prepare("UPDATE workspace_consents SET revoked_at=?,version=version+1 WHERE id=? AND revoked_at IS NULL").run(now, active.id);
      const credentialId = text(active.credential_id);
      if (credentialId) revokeCredential(credentialId, { roomId: auth.roomId, memberId: auth.memberId }, now, connection);
      const cancelled = cancelMemberActiveRunsForConsent(connection, {
        roomId: auth.roomId,
        memberId: auth.memberId,
        actorMemberId: auth.memberId,
        commandId,
        now,
      });
      terminatedRuns = cancelled.length;
      events.push(...cancelled);
      const audit = appendAuditEvent(connection, {
        roomId: auth.roomId,
        actorMemberId: auth.memberId,
        credentialClass: auth.credentialClass,
        capability: "consent.manage",
        targetType: "workspace-consent",
        targetId: text(active.id),
        action: "workspace.consent.revoked",
        before: { status: "granted" },
        after: { status: "revoked", revoked: true },
        outcome: "accepted",
        requestId: commandId,
        createdAt: now,
      });
      events.push(appendRoomEvent(connection, {
        roomId: auth.roomId,
        type: "workspace.consent.revoked",
        actorMemberId: auth.memberId,
        targetType: "workspace-consent",
        targetId: text(active.id),
        targetMemberId: auth.memberId,
        commandId,
        auditEventId: audit.id,
        payload: { terminatedRuns },
        createdAt: now,
      }));
    }
    const eventRange = events.length ? { start: events[0].sequence, end: events.at(-1)!.sequence } : undefined;
    const receipt = storeCommandReceipt(connection, key, fingerprint, { consentId: active ? text(active.id) : null, terminatedRuns }, eventRange, now);
    const consent = projection(connection, auth, auth.memberId, now);
    connection.exec("COMMIT");
    if (events.length) notifyCommittedRoomEvents(events);
    return { consent, terminatedRuns, replayed: false, receipt: receiptView(receipt) };
  } catch (error) {
    try { connection.exec("ROLLBACK"); } catch {}
    throw error;
  }
}

export function consentCapabilityFor(auth: CollabPrincipal, secret: string, connection: DatabaseSync = database()) {
  const now = new Date().toISOString(), credential = credentialForSecret(secret, now, connection);
  if (auth.credentialClass !== "room-agent" || !credential || credential.credentialClass !== "room-agent" || credential.audience !== `room:${auth.roomId}` ||
    credential.roomId !== auth.roomId || credential.memberId !== auth.memberId || credential.purpose !== "workspace-consent" ||
    !credential.scopes.includes("workspace.execute")) return undefined;
  const active = connection.prepare(`SELECT id,granted_at FROM workspace_consents WHERE room_id=? AND member_id=? AND credential_id=?
    AND revoked_at IS NULL`).get(auth.roomId, auth.memberId, credential.id) as Row | undefined;
  if (!active) return undefined;
  return { consentId: text(active.id), credentialId: credential.id, roomId: auth.roomId, memberId: auth.memberId, expiresAt: credential.expiresAt };
}
