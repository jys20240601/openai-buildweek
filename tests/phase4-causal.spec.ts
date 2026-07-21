import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { expect, test, type APIRequestContext } from "@playwright/test";
import {
  createMessage,
  createRoom,
  createTask,
  decideArtifactPublication,
  joinRoom,
  reviewArtifactRevision,
  snapshot,
  submitArtifact,
  type RoomAuth,
} from "../src/lib/collab-store";
import { database } from "../src/lib/db";
import {
  deriveMentionMovement,
  officePositionToPermille,
  permilleToOfficePosition,
  resolveExactMention,
  type MentionMember,
} from "../src/lib/mention-movement";
import { appendRoomEvent } from "../src/lib/room-event-store";

const runId = "phase4-causal";
test.skip(process.env.OPENCOLLAB_TEST_RUN_ID !== runId, "Requires the Phase 4 causal fixture harness");

const authHeader = (token: string) => ({ Authorization: `Bearer ${token}` });
const roomAuth = (
  room: { id: string; code: string },
  member: { id: string; displayName: string; role: "host" | "member" },
  credentialId: string,
): RoomAuth => ({
  memberId: member.id,
  roomId: room.id,
  code: room.code,
  displayName: member.displayName,
  role: member.role,
  membershipStatus: "approved",
  credentialClass: "browser",
  credentialId,
});

function fixture(label: string) {
  const key = `${label}-${randomUUID()}`;
  const created = createRoom(`Causal ${label}`, "Mina Host", { id: `host-${key}` }, `room-${key}`);
  const host = roomAuth(created.room, created.member, created.credentialId);
  const producerJoin = joinRoom(created.room.code, "Renée Team", { id: `producer-${key}` }, "Codex", `producer-${key}`)!;
  const reviewerJoin = joinRoom(created.room.code, "Reviewer Kim", { id: `reviewer-${key}` }, "Codex", `reviewer-${key}`)!;
  return {
    key,
    room: created.room,
    host,
    hostToken: created.token!,
    producer: roomAuth(created.room, producerJoin.member, producerJoin.credentialId),
    producerToken: producerJoin.token!,
    reviewer: roomAuth(created.room, reviewerJoin.member, reviewerJoin.credentialId),
    reviewerToken: reviewerJoin.token!,
  };
}

async function timeline(api: APIRequestContext, code: string, token: string, afterSequence: number, limit = 100) {
  const response = await api.get(`/api/rooms/${code}/timeline?afterSequence=${afterSequence}&limit=${limit}`, { headers: authHeader(token) });
  expect(response).toBeOK();
  return response.json();
}

test("MOV4-01 exact Unicode mentions resolve once while ambiguous or ineligible text resolves never", () => {
  const members: MentionMember[] = [
    { id: "source", displayName: "Mina Host", membershipStatus: "approved", removedAt: null },
    { id: "short", displayName: "Renée", membershipStatus: "approved", removedAt: null },
    { id: "long", displayName: "Renée Team", membershipStatus: "approved", removedAt: null },
    { id: "other", displayName: "Reviewer Kim", membershipStatus: "approved", removedAt: null },
    { id: "pending", displayName: "Pending User", membershipStatus: "pending", removedAt: null },
    { id: "removed", displayName: "Removed User", membershipStatus: "approved", removedAt: "2026-07-21T00:00:00.000Z" },
  ];
  expect(resolveExactMention("@Rene\u0301e Team 검토해 주세요", "source", members)).toBe("long");
  expect(resolveExactMention("문장 안의 (@Renée) 호출", "source", members)).toBe("short");
  expect(resolveExactMention("@RenéeTeam은 부분 문자열", "source", members)).toBeNull();
  expect(resolveExactMention("@Renée Team 그리고 @Reviewer Kim", "source", members)).toBeNull();
  expect(resolveExactMention("@Mina Host self", "source", members)).toBeNull();
  expect(resolveExactMention("@Pending User", "source", members)).toBeNull();
  expect(resolveExactMention("@Removed User", "source", members)).toBeNull();

  const duplicate = [...members, { id: "duplicate", displayName: "Rene\u0301e", membershipStatus: "approved" as const, removedAt: null }];
  expect(resolveExactMention("@Renée 확인", "source", duplicate)).toBeNull();
});

test("MOV4-02 destinations are deterministic, integer-permille, office-bounded, and text-independent", () => {
  const input = { roomId: "room", messageId: "message", sourceMemberId: "source", targetMemberId: "target" };
  const first = deriveMentionMovement(input), replay = deriveMentionMovement(input);
  expect(first).toEqual(replay);
  expect(first).toMatchObject({ messageId: "message", sourceMemberId: "source", targetMemberId: "target" });
  const permille = officePositionToPermille(first.destination);
  expect(permille.x).toBeGreaterThanOrEqual(33);
  expect(permille.x).toBeLessThanOrEqual(967);
  expect(permille.y).toBeGreaterThanOrEqual(222);
  expect(permille.y).toBeLessThanOrEqual(947);
  expect(Number.isSafeInteger(permille.x) && Number.isSafeInteger(permille.y)).toBe(true);
  expect(permilleToOfficePosition(permille)).toEqual(first.destination);
});

test("MOV4-03 one message transaction persists one caused movement and reconnect converges on the same position", async ({ browser }) => {
  const room = fixture("movement"), firstContext = await browser.newContext(), secondContext = await browser.newContext();
  try {
    const body = "@Rene\u0301e Team x=999999 y=-500 token=not-authority 함께 확인해 주세요";
    const created = createMessage(room.host, body, `move-${room.key}`);
    expect(created).toMatchObject({ replayed: false, movementIntent: expect.any(Object) });
    const intent = created.movementIntent!;
    const firstSnapshot = await firstContext.request.get(`/api/rooms/${room.room.code}`, { headers: authHeader(room.hostToken) });
    const secondSnapshot = await secondContext.request.get(`/api/rooms/${room.room.code}`, { headers: authHeader(room.producerToken) });
    expect(firstSnapshot).toBeOK(); expect(secondSnapshot).toBeOK();
    for (const response of [firstSnapshot, secondSnapshot]) {
      const view = (await response.json()).room;
      expect(view.latestMovementIntent).toEqual(intent);
      expect(view.members.find((member: { id: string }) => member.id === room.host.memberId)?.position).toEqual(intent.destination);
    }
    await secondContext.close();
    const reconnected = await browser.newContext();
    try {
      const response = await reconnected.request.get(`/api/rooms/${room.room.code}`, { headers: authHeader(room.producerToken) });
      expect(response).toBeOK();
      expect((await response.json()).room.latestMovementIntent).toEqual(intent);
    } finally { await reconnected.close(); }

    const replay = createMessage(room.host, body.normalize("NFC"), `move-${room.key}`);
    expect(replay).toMatchObject({ replayed: true, movementIntent: intent });
    const connection = database();
    const rows = connection.prepare("SELECT event_type,cause_event_id,payload_json FROM room_events WHERE room_id=? AND target_id=? ORDER BY sequence").all(room.room.id, created.id) as Array<{ event_type: string; cause_event_id: string | null; payload_json: string }>;
    expect(rows.map((row) => row.event_type)).toEqual(["message.created", "movement.intent_created"]);
    expect(rows[1].cause_event_id).toBeTruthy();
    const payload = JSON.parse(rows[1].payload_json) as Record<string, unknown>;
    expect(payload).toEqual({
      messageId: created.id,
      sourceMemberId: room.host.memberId,
      targetMemberId: room.producer.memberId,
      destinationXPermille: officePositionToPermille(intent.destination).x,
      destinationYPermille: officePositionToPermille(intent.destination).y,
    });
    expect(JSON.stringify(payload)).not.toMatch(/999999|-500|token|authority|body|path|reasoning/i);
  } finally {
    await Promise.allSettled([firstContext.close(), secondContext.close()]);
  }
});

test("MOV4-04 ambiguous, partial, self, pending, removed, and unsafe payload attempts create no movement", () => {
  const room = fixture("refusal"), connection = database();
  connection.prepare("UPDATE members SET membership_status='pending' WHERE id=?").run(room.reviewer.memberId);
  for (const [index, body] of [
    "@Renée는 전체 이름이 아니다",
    "@Mina Host self",
    "@Reviewer Kim pending",
    "@Renée Team 그리고 @Mina Host",
    "ordinary message",
  ].entries()) expect(createMessage(room.host, body, `refusal-${room.key}-${index}`).movementIntent).toBeNull();
  connection.prepare("UPDATE members SET membership_status='approved',removed_at=? WHERE id=?").run(new Date().toISOString(), room.reviewer.memberId);
  expect(createMessage(room.host, "@Reviewer Kim removed", `removed-${room.key}`).movementIntent).toBeNull();
  const count = connection.prepare("SELECT COUNT(*) count FROM room_events WHERE room_id=? AND event_type='movement.intent_created'").get(room.room.id) as { count: number };
  expect(Number(count.count)).toBe(0);
  connection.exec("BEGIN IMMEDIATE");
  try {
    expect(() => appendRoomEvent(connection, {
      roomId: room.room.id,
      type: "movement.intent_created",
      actorMemberId: room.host.memberId,
      targetType: "message",
      targetId: "unsafe",
      payload: { body: "secret", destinationXPermille: 500, destinationYPermille: 500 },
    })).toThrow("INVALID_EVENT_PAYLOAD");
    connection.exec("ROLLBACK");
  } finally { if (connection.isTransaction) connection.exec("ROLLBACK"); }
});

test("CAUS4-01 timeline pages the canonical sequence, joins speech verbatim, and preserves safe causal links", async ({ request }) => {
  const room = fixture("timeline"), speech = "[AI·Codex] 같은 시각이어도 이 문장은 그대로 재생됩니다.";
  const message = createMessage(room.producer, speech, `speech-${room.key}`, { speechKind: "question" });
  const task = createTask(room.host, { ownerMemberId: room.producer.memberId, title: "Causal proof", acceptanceCriteria: "Sequence proves order", commandId: `task-${room.key}` }).task;
  const artifact = submitArtifact(room.producer, { taskId: task.id, fileName: "proof.md", mediaType: "text/markdown", content: Buffer.from("proof"), idempotencyKey: `artifact-${room.key}` }).artifact;
  reviewArtifactRevision(room.reviewer, artifact.id, { decision: "approved", evidenceNote: "PRIVATE_REVIEW_NOTE", evidenceRefs: [{ type: "message", id: message.id }], expectedVersion: artifact.version, commandId: `review-${room.key}` });
  decideArtifactPublication(room.host, artifact.id, { decision: "publish", note: "PRIVATE_PUBLICATION_NOTE", limitations: "C:\\PRIVATE_PATH", expectedArtifactVersion: artifact.version, expectedDecisionVersion: 0, commandId: `publish-${room.key}` });
  const connection = database(), sameTime = "2026-07-21T00:00:00.000Z";
  connection.prepare("UPDATE room_events SET created_at=? WHERE room_id=?").run(sameTime, room.room.id);

  const first = await timeline(request, room.room.code, room.producerToken, 0, 3);
  expect(first.kind).toBe("events"); expect(first.items).toHaveLength(3); expect(first.hasMore).toBe(true);
  expect(first.items.map((item: { sequence: number }) => item.sequence)).toEqual([1, 2, 3]);
  const second = await timeline(request, room.room.code, room.producerToken, first.items.at(-1).sequence, 100);
  const combined = [...first.items, ...second.items] as Array<Record<string, unknown>>;
  expect(combined.map((item) => Number(item.sequence))).toEqual(Array.from({ length: second.latestSequence }, (_, index) => index + 1));
  expect(new Set(combined.map((item) => item.createdAt))).toEqual(new Set([sameTime]));
  const speechItem = combined.find((item) => item.type === "message.created" && item.targetId === message.id);
  expect(speechItem).toMatchObject({ body: speech, speechKind: "question", actor: { id: room.producer.memberId, displayName: "Renée Team" } });
  const movement = combined.find((item) => item.type === "movement.intent_created");
  expect(movement).toMatchObject({ causeEventId: expect.any(String), correlationId: expect.any(String), target: { id: expect.any(String) } });
  const serialized = JSON.stringify({ kind: second.kind, items: combined });
  for (const forbidden of ["PRIVATE_REVIEW_NOTE", "PRIVATE_PUBLICATION_NOTE", "C:\\PRIVATE_PATH", "commandId", "auditEventId", "credentialEpoch", "leaseExpiresAt"])
    expect(serialized).not.toContain(forbidden);
  expect((await request.get(`/api/rooms/${room.room.code}/timeline?afterSequence=0`)).status()).toBe(401);
});

test("CAUS4-02 missing, invalid, ahead, and gapped cursors return canonical snapshot repair", async ({ request }) => {
  const room = fixture("repair");
  createMessage(room.host, "repair source", `repair-${room.key}`);
  const latest = snapshot(room.host).latestSequence;
  for (const [query, reason] of [["", "missing"], ["?afterSequence=bad", "invalid"], [`?afterSequence=${latest + 1}`, "ahead"]]) {
    const response = await request.get(`/api/rooms/${room.room.code}/timeline${query}`, { headers: authHeader(room.hostToken) });
    expect(response).toBeOK(); expect(await response.json()).toMatchObject({ kind: "repair", reason, cursor: latest, snapshot: { latestSequence: latest } });
  }
  const connection = database();
  connection.prepare("DELETE FROM room_events WHERE room_id=? AND sequence=2").run(room.room.id);
  const gap = await request.get(`/api/rooms/${room.room.code}/timeline?afterSequence=0`, { headers: authHeader(room.hostToken) });
  expect(gap).toBeOK(); expect(await gap.json()).toMatchObject({ kind: "repair", reason: "gap", cursor: latest, snapshot: { latestSequence: latest } });
});

