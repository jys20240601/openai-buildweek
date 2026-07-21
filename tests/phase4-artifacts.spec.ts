import { createHash, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import {
  createRoom,
  createTask,
  issueRoomAgentToken,
  joinRoom,
  submitArtifact,
  type ArtifactInput,
  type RoomAuth,
} from "../src/lib/collab-store";
import { claimAgentRun, listQueuedAgentWakeups } from "../src/lib/agent-run-store";
import { database } from "../src/lib/db";

type RevisionInput = ArtifactInput & { previousArtifactId?: string; producingRunId?: string };
type ArtifactResult = ReturnType<typeof submitArtifact> & {
  artifact: ReturnType<typeof submitArtifact>["artifact"] & {
    lineageId: string;
    revisionNumber: number;
    previousArtifactId: string | null;
    producingRunId: string | null;
  };
};

function roomAuth(
  room: { id: string; code: string },
  member: { id: string; displayName: string; role: "host" | "member" },
  credentialId: string,
  credentialClass: "browser" | "room-agent" = "browser",
): RoomAuth {
  return {
    memberId: member.id,
    roomId: room.id,
    code: room.code,
    displayName: member.displayName,
    role: member.role,
    membershipStatus: "approved",
    credentialClass,
    credentialId,
  };
}

function fixture(label: string) {
  const key = `${label}-${randomUUID()}`;
  const created = createRoom(`Phase 4 ${label}`, "Artifact Host", { id: `user-host-${key}` }, `room-${key}`);
  const host = roomAuth(created.room, created.member, created.credentialId);
  const producerJoin = joinRoom(created.room.code, "Artifact Producer", { id: `user-producer-${key}` }, "Codex", `join-producer-${key}`)!;
  const reviewerJoin = joinRoom(created.room.code, "Artifact Reviewer", { id: `user-reviewer-${key}` }, "Codex", `join-reviewer-${key}`)!;
  const producer = roomAuth(created.room, producerJoin.member, producerJoin.credentialId);
  const reviewer = roomAuth(created.room, reviewerJoin.member, reviewerJoin.credentialId);
  const createdTask = createTask(host, {
    ownerMemberId: producer.memberId,
    title: `Artifact task ${label}`,
    acceptanceCriteria: "Preserve exact immutable revision evidence.",
    commandId: `task-${key}`,
  });
  return { key, room: created.room, host, producer, reviewer, task: createdTask.task };
}

function input(key: string, taskId: string, content: string, overrides: Partial<RevisionInput> = {}): RevisionInput {
  return {
    taskId,
    fileName: `${key}.md`,
    mediaType: "text/markdown",
    content: Buffer.from(content),
    idempotencyKey: key,
    ...overrides,
  };
}

function asRevision(result: ReturnType<typeof submitArtifact>) {
  return result as ArtifactResult;
}

function artifactFiles(roomId: string) {
  const root = path.resolve(process.env.OPENCOLLAB_ARTIFACT_DIR!);
  const roomPath = path.resolve(root, roomId);
  try { return readdirSync(roomPath).sort(); } catch { return []; }
}

function claimRun(owner: RoomAuth, taskId: string, key: string) {
  const issued = issueRoomAgentToken(owner, `agent-token-${key}`);
  const agent = { ...owner, credentialClass: "room-agent" as const, credentialId: issued.credentialId };
  const wakeup = listQueuedAgentWakeups(agent).find((item) => item.taskId === taskId);
  expect(wakeup).toBeTruthy();
  const claimed = claimAgentRun(agent, {
    wakeupId: wakeup!.id,
    expectedVersion: wakeup!.expectedVersion,
    expectedFence: wakeup!.expectedFence,
    commandId: `claim-${key}`,
  });
  return { agent, runId: claimed.run.id };
}

test("ART4-01 initial browser revision has a self lineage and honest null run", async () => {
  const fx = fixture("initial");
  const result = asRevision(submitArtifact(fx.producer, input(`${fx.key}-r1`, fx.task.id, "revision one")));
  expect(result.artifact).toMatchObject({
    lineageId: result.artifact.id,
    revisionNumber: 1,
    previousArtifactId: null,
    producingRunId: null,
    taskId: fx.task.id,
    memberId: fx.producer.memberId,
    sha256: createHash("sha256").update("revision one").digest("hex"),
  });
});

test("ART4-02 a valid successor advances one lineage without mutating prior bytes or checksum", async () => {
  const fx = fixture("successor");
  const first = asRevision(submitArtifact(fx.producer, input(`${fx.key}-r1`, fx.task.id, "immutable first")));
  const second = asRevision(submitArtifact(fx.producer, input(`${fx.key}-r2`, fx.task.id, "corrected second", { previousArtifactId: first.artifact.id })));
  expect(second.artifact).toMatchObject({
    lineageId: first.artifact.id,
    revisionNumber: 2,
    previousArtifactId: first.artifact.id,
    producingRunId: null,
  });
  const rows = database().prepare("SELECT id,stored_name,sha256,byte_size FROM artifacts WHERE lineage_id=? ORDER BY revision_number").all(first.artifact.id) as Array<{ id: string; stored_name: string; sha256: string; byte_size: number }>;
  expect(rows.map((row) => row.id)).toEqual([first.artifact.id, second.artifact.id]);
  expect(rows[0]).toMatchObject({ sha256: createHash("sha256").update("immutable first").digest("hex"), byte_size: 15 });
  const priorPath = path.resolve(process.env.OPENCOLLAB_ARTIFACT_DIR!, fx.room.id, rows[0].stored_name);
  expect(readFileSync(priorPath, "utf8")).toBe("immutable first");
});

test("ART4-03 stale and concurrent successors from one head cannot both commit", async () => {
  const fx = fixture("race");
  const first = asRevision(submitArtifact(fx.producer, input(`${fx.key}-r1`, fx.task.id, "head")));
  const attempts = await Promise.allSettled([
    Promise.resolve().then(() => submitArtifact(fx.producer, input(`${fx.key}-r2-a`, fx.task.id, "candidate a", { previousArtifactId: first.artifact.id }))),
    Promise.resolve().then(() => submitArtifact(fx.producer, input(`${fx.key}-r2-b`, fx.task.id, "candidate b", { previousArtifactId: first.artifact.id }))),
  ]);
  expect(attempts.filter((item) => item.status === "fulfilled")).toHaveLength(1);
  expect(attempts.filter((item) => item.status === "rejected")).toHaveLength(1);
  expect(String((attempts.find((item) => item.status === "rejected") as PromiseRejectedResult).reason)).toContain("STALE_ARTIFACT_REVISION");
  expect(database().prepare("SELECT COUNT(*) count FROM artifacts WHERE lineage_id=?").get(first.artifact.id)).toMatchObject({ count: 2 });
  expect(() => submitArtifact(fx.producer, input(`${fx.key}-stale`, fx.task.id, "late candidate", { previousArtifactId: first.artifact.id })))
    .toThrow(/STALE_ARTIFACT_REVISION/);
});

test("ART4-04 task, producer, and producing-run ownership are validated before durable writes", async () => {
  const fx = fixture("authority");
  issueRoomAgentToken(fx.reviewer, `reviewer-agent-${fx.key}`);
  expect(() => submitArtifact(fx.reviewer, input(`${fx.key}-wrong-owner`, fx.task.id, "wrong owner"))).toThrow(/FORBIDDEN_TASK/);
  const { agent, runId } = claimRun(fx.producer, fx.task.id, fx.key);
  expect(() => submitArtifact(agent, input(`${fx.key}-missing-run`, fx.task.id, "missing run"))).toThrow(/PRODUCING_RUN_REQUIRED/);

  const other = fixture("other-run");
  const otherRun = claimRun(other.producer, other.task.id, other.key);
  expect(() => submitArtifact(agent, input(`${fx.key}-foreign-run`, fx.task.id, "foreign run", { producingRunId: otherRun.runId })))
    .toThrow(/FORBIDDEN_RUN/);
  expect(() => submitArtifact(agent, input(`${fx.key}-cross-task`, other.task.id, "cross task", { producingRunId: runId })))
    .toThrow(/FORBIDDEN_TASK|FORBIDDEN_RUN/);

  const valid = asRevision(submitArtifact(agent, input(`${fx.key}-agent`, fx.task.id, "agent evidence", { producingRunId: runId })));
  expect(valid.artifact.producingRunId).toBe(runId);
  expect(database().prepare(`SELECT w.target_member_id targetMemberId,w.wakeup_kind wakeupKind,w.task_id taskId
    FROM agent_wakeups w JOIN room_events e ON e.id=w.source_event_id
    WHERE e.event_type='artifact.submitted' AND e.target_id=?`).all(valid.artifact.id)).toEqual([{
    targetMemberId: fx.reviewer.memberId,
    wakeupKind: "artifact.review_requested",
    taskId: fx.task.id,
  }]);
  expect(asRevision(submitArtifact(agent, input(`${fx.key}-agent`, fx.task.id, "agent evidence", { producingRunId: runId }))).replayed).toBe(true);
  expect(database().prepare(`SELECT COUNT(*) count FROM agent_wakeups w JOIN room_events e ON e.id=w.source_event_id
    WHERE e.event_type='artifact.submitted' AND e.target_id=?`).get(valid.artifact.id)).toMatchObject({ count: 1 });
});

test("ART4-05 revision command replay is stable and changed lineage intent conflicts", async () => {
  const fx = fixture("replay");
  const first = asRevision(submitArtifact(fx.producer, input(`${fx.key}-r1`, fx.task.id, "first")));
  const command = `${fx.key}-r2`;
  const payload = input(command, fx.task.id, "second", { previousArtifactId: first.artifact.id });
  const created = asRevision(submitArtifact(fx.producer, payload));
  const replay = asRevision(submitArtifact(fx.producer, payload));
  expect(replay).toMatchObject({ replayed: true, artifact: { id: created.artifact.id, lineageId: first.artifact.id, revisionNumber: 2 } });
  expect(replay.receipt).toEqual(created.receipt);
  const changedIntent: RevisionInput = { ...payload, previousArtifactId: created.artifact.id };
  expect(() => submitArtifact(fx.producer, changedIntent)).toThrow(/IDEMPOTENCY_CONFLICT/);
  expect(database().prepare("SELECT COUNT(*) count FROM artifacts WHERE member_id=? AND idempotency_key=?").get(fx.producer.memberId, command))
    .toMatchObject({ count: 1 });
});

test("ART4-06 failed successor validation leaves no row and cleans its exact file", async () => {
  const fx = fixture("rollback");
  const first = asRevision(submitArtifact(fx.producer, input(`${fx.key}-r1`, fx.task.id, "first")));
  const second = asRevision(submitArtifact(fx.producer, input(`${fx.key}-r2`, fx.task.id, "second", { previousArtifactId: first.artifact.id })));
  const before = artifactFiles(fx.room.id);
  expect(() => submitArtifact(fx.producer, input(`${fx.key}-stale`, fx.task.id, "orphan candidate", { previousArtifactId: first.artifact.id })))
    .toThrow(/STALE_ARTIFACT_REVISION/);
  expect(artifactFiles(fx.room.id)).toEqual(before);
  expect(database().prepare("SELECT COUNT(*) count FROM artifacts WHERE room_id=?").get(fx.room.id)).toMatchObject({ count: 2 });
  expect(second.artifact.revisionNumber).toBe(2);
});
