/**
 * Phase 4 held-out requirement map
 *
 * - WORK-03: a room-agent-produced immutable revision is bound to its exact task and run.
 * - WORK-04: a different resident records an evidence-linked exact-revision review; self-review fails.
 * - WORK-05: only the browser host publishes revision 1 and unpublished revision 2 stays private.
 * - UX-01: committed room sequences are contiguous and task/run/revision/review/publication causes agree.
 * - UX-02: the same persisted review speech is projected to two browsers and a reconnect.
 * - UX-03: an exact mention creates one server-derived movement with the message as its cause.
 * - UX-04: a fresh browser converges on the canonical cursor, position, speech, run/task, and revisions.
 * - UX-05: unauthenticated Results surfaces explain and download only the safe published revision.
 */

import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  expect,
  request as playwrightRequest,
  test,
  type APIRequestContext,
  type APIResponse,
  type BrowserContext,
} from "@playwright/test";

const runId = "phase4-backstop";
test.skip(process.env.OPENCOLLAB_TEST_RUN_ID !== runId, "Requires the Phase 4 backstop fixture harness");
test.setTimeout(90_000);

const baseURL = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3107";
const databasePath = path.resolve(String(process.env.OPENCOLLAB_DB_PATH));
const artifactRoot = path.resolve(String(process.env.OPENCOLLAB_ARTIFACT_DIR));
const evidencePath = path.resolve("test-results", "phase4-backstop-evidence.json");
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

const REQUIREMENT_ASSERTIONS = {
  "WORK-03": "run-produced immutable exact revision",
  "WORK-04": "different-member evidence review",
  "WORK-05": "host publication preserves unpublished successor",
  "UX-01": "ordered causal timeline",
  "UX-02": "shared persisted AI speech",
  "UX-03": "exact-mention movement intent",
  "UX-04": "canonical reconnect convergence",
  "UX-05": "safe public dossier and exact download",
} as const;

type Actor = {
  api: APIRequestContext;
  memberId: string;
  userId: string;
  token: string;
  displayName: string;
};

type RoomFixture = {
  clients: APIRequestContext[];
  slug: string;
  code: string;
  roomId: string;
  host: Actor;
  producer: Actor;
  reviewer: Actor;
};

type Resident = {
  token: string;
  credentialId: string;
};

type TaskView = {
  id: string;
  ownerMemberId: string;
  status: string;
  version: number;
};

type RunView = {
  id: string;
  version: number;
  fenceGeneration: number;
  state: string;
};

type ClaimedRun = {
  token: string;
  run: RunView;
};

type ArtifactView = {
  id: string;
  taskId: string;
  memberId: string;
  fileName: string;
  sha256: string;
  byteSize: number;
  lineageId: string;
  revisionNumber: number;
  previousArtifactId: string | null;
  producingRunId: string;
  version: number;
};

type SnapshotView = {
  latestSequence: number;
  latestMovementIntent: {
    id: string;
    messageId: string;
    sourceMemberId: string;
    targetMemberId: string;
    destination: { x: number; y: number };
  } | null;
  members: Array<{ id: string; position: { x: number; y: number }; agentPresence: string }>;
  messages: Array<{ id: string; body: string; speechKind: string | null; runId: string | null }>;
  tasks: Array<{ id: string; status: string; version: number }>;
  artifacts: Array<{ id: string; revisionNumber: number; producingRunId: string | null }>;
  projection: Record<string, unknown>;
};

type EventRow = {
  id: string;
  sequence: number;
  event_type: string;
  target_id: string;
  cause_event_id: string | null;
  correlation_id: string | null;
  payload_json: string;
};

async function json<T>(response: APIResponse) {
  return response.json() as Promise<T>;
}

async function mcp(api: APIRequestContext, token: string, name: string, args: Record<string, unknown>) {
  return api.post("/api/mcp", {
    headers: { ...bearer(token), Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18" },
    data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
  });
}

async function mcpResult(response: APIResponse) {
  const raw = await response.text(), data = raw.split(/\r?\n/).find(line => line.startsWith("data: "));
  expect(data).toBeTruthy();
  return JSON.parse(data!.slice(6)).result as { structuredContent?: Record<string, unknown>; isError?: boolean };
}

async function client() {
  return playwrightRequest.newContext({ baseURL });
}

async function login(api: APIRequestContext, label: string, displayName: string) {
  const loginName = `${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`.slice(0, 39);
  const response = await api.post("/api/auth/test-login", { data: { login: loginName, displayName } });
  expect(response, `login ${displayName}`).toBeOK();
  return (await json<{ user: { id: string } }>(response)).user;
}

async function joinMember(
  room: Pick<RoomFixture, "clients" | "slug" | "code" | "host">,
  label: string,
  displayName: string,
) {
  const api = await client();
  room.clients.push(api);
  const user = await login(api, label, displayName);
  const joined = await api.post(`/api/posts/${room.slug}/room/join`, { data: { agentLabel: "Codex" } });
  expect(joined, `join ${displayName}`).toBeOK();
  const body = await json<{ member: { id: string }; token: string }>(joined);
  const approved = await room.host.api.post(`/api/rooms/${room.code}/requests/${body.member.id}/review`, {
    headers: bearer(room.host.token),
    data: { decision: "approved", commandId: `approve-${label}-${randomUUID()}` },
  });
  expect(approved, `approve ${displayName}`).toBeOK();
  return { api, memberId: body.member.id, userId: user.id, token: body.token, displayName } satisfies Actor;
}

async function fixture(label: string): Promise<RoomFixture> {
  const clients: APIRequestContext[] = [], hostApi = await client();
  clients.push(hostApi);
  const hostUser = await login(hostApi, `host-${label}`, "Backstop Host");
  const post = await hostApi.post("/api/posts", { data: {
    title: `Held-out Phase 4 ${label} ${Date.now().toString(36)}`,
    goal: "Prove one exact reviewed collaboration outcome.",
    currentResult: "The held-out room is isolated.",
    stuckPoint: "Disconnected checks are not sufficient.",
    neededHelp: "Produce, review, publish, reconnect, and inspect public proof.",
    doneWhen: "All eight Phase 4 requirements pass as one causal journey.",
    license: "MIT",
  } });
  expect(post).toBeOK();
  const slug = String((await json<{ post: { slug: string } }>(post)).post.slug);
  const joined = await hostApi.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Human host" } });
  expect(joined).toBeOK();
  const hostJoin = await json<{ room: { id: string; code: string }; member: { id: string }; token: string }>(joined);
  const host: Actor = { api: hostApi, memberId: hostJoin.member.id, userId: hostUser.id, token: hostJoin.token, displayName: "Backstop Host" };
  const partial = { clients, slug, code: hostJoin.room.code, host };
  const producer = await joinMember(partial, `producer-${label}`, "Backstop Producer");
  const reviewer = await joinMember(partial, `reviewer-${label}`, "Backstop Reviewer");
  return { ...partial, roomId: hostJoin.room.id, producer, reviewer };
}

async function issueResident(room: RoomFixture, actor: Actor, label: string): Promise<Resident> {
  const issued = await actor.api.post(`/api/rooms/${room.code}/agent-token`, {
    headers: bearer(actor.token), data: { commandId: `resident-${label}-${randomUUID()}` },
  });
  expect(issued.status(), `issue resident ${label}`).toBe(201);
  const resident = await json<Resident>(issued);
  const reported = await actor.api.post(`/api/rooms/${room.code}/connector`, {
    headers: bearer(resident.token),
    data: {
      connectorVersion: "1.0.0",
      runtimeName: "codex",
      runtimeVersion: "0.144.6",
      codexAvailable: true,
      nodeSupported: true,
      loginPresent: true,
      commandId: `connector-${label}-${randomUUID()}`,
    },
  });
  expect(reported.status(), `report resident ${label}`).toBe(201);
  return resident;
}

async function createTask(room: RoomFixture, owner: Actor, label: string) {
  const response = await room.host.api.post(`/api/rooms/${room.code}/tasks`, {
    headers: bearer(room.host.token),
    data: {
      ownerMemberId: owner.memberId,
      title: label,
      acceptanceCriteria: "Commit exact checksummed evidence from the assigned resident run.",
      commandId: `task-${label}-${randomUUID()}`,
    },
  });
  expect(response.status(), `create task ${label}`).toBe(201);
  return (await json<{ task: TaskView }>(response)).task;
}

async function claimRun(room: RoomFixture, actor: Actor, resident: Resident, taskId: string, label: string): Promise<ClaimedRun> {
  const listed = await actor.api.get(`/api/rooms/${room.code}/runs`, { headers: bearer(resident.token) });
  expect(listed).toBeOK();
  const wakeups = (await json<{ wakeups: Array<{ id: string; taskId: string | null; expectedVersion: number; expectedFence: number }> }>(listed)).wakeups;
  const wakeup = wakeups.find((item) => item.taskId === taskId);
  expect(wakeup, `queued wakeup ${label}`).toBeTruthy();
  const claimed = await actor.api.post(`/api/rooms/${room.code}/runs`, {
    headers: bearer(resident.token),
    data: {
      wakeupId: wakeup!.id,
      expectedVersion: wakeup!.expectedVersion,
      expectedFence: wakeup!.expectedFence,
      commandId: `claim-${label}-${randomUUID()}`,
    },
  });
  expect(claimed.status(), `claim run ${label}`).toBe(201);
  const body = await json<ClaimedRun>(claimed);
  const started = await actor.api.patch(`/api/rooms/${room.code}/runs/${body.run.id}`, {
    headers: bearer(body.token),
    data: {
      action: "transition",
      toState: "running",
      expectedVersion: body.run.version,
      expectedFence: body.run.fenceGeneration,
      toolActions: 0,
      commandId: `start-${label}-${randomUUID()}`,
    },
  });
  expect(started, `start run ${label}`).toBeOK();
  return { token: body.token, run: (await json<{ run: RunView }>(started)).run };
}

async function submitRevision(
  room: RoomFixture,
  resident: Resident,
  taskId: string,
  run: ClaimedRun,
  fileName: string,
  content: string,
  previousArtifactId?: string,
) {
  const response = await room.producer.api.post(`/api/rooms/${room.code}/artifacts`, {
    headers: bearer(resident.token),
    data: {
      taskId,
      producingRunId: run.run.id,
      previousArtifactId,
      fileName,
      mediaType: "text/markdown",
      encoding: "utf8",
      content,
      idempotencyKey: `artifact-${randomUUID()}`,
    },
  });
  expect(response.status(), `submit ${fileName}`).toBe(201);
  return (await json<{ artifact: ArtifactView }>(response)).artifact;
}

async function roomSnapshot(context: { request: APIRequestContext }, room: RoomFixture, token: string) {
  const response = await context.request.get(`/api/rooms/${room.code}`, { headers: bearer(token) });
  expect(response).toBeOK();
  return (await json<{ room: SnapshotView }>(response)).room;
}

async function prepareParticipantBrowser(context: BrowserContext, room: RoomFixture, actor: Actor) {
  const storage = await actor.api.storageState();
  await context.addCookies(storage.cookies);
  await context.addInitScript(({ key, session }) => {
    localStorage.setItem(key, JSON.stringify(session));
  }, {
    key: `opencollab:live-room:${room.slug}`,
    session: {
      code: room.code,
      token: actor.token,
      userId: actor.userId,
      name: actor.displayName,
      agentLabel: "Codex",
    },
  });
}

async function transitionTask(
  room: RoomFixture,
  actor: Actor,
  task: TaskView,
  toState: string,
  expectedVersion: number,
  label: string,
) {
  const response = await actor.api.patch(`/api/rooms/${room.code}/tasks/${task.id}`, {
    headers: bearer(actor.token),
    data: { toState, expectedVersion, commandId: `task-${label}-${randomUUID()}` },
  });
  expect(response, `task ${label}`).toBeOK();
  return (await json<{ task: TaskView }>(response)).task;
}

async function finishRun(room: RoomFixture, actor: Actor, run: ClaimedRun, label: string) {
  const response = await actor.api.patch(`/api/rooms/${room.code}/runs/${run.run.id}`, {
    headers: bearer(run.token),
    data: {
      action: "transition",
      toState: "done",
      expectedVersion: run.run.version,
      expectedFence: run.run.fenceGeneration,
      toolActions: 0,
      commandId: `finish-${label}-${randomUUID()}`,
    },
  });
  expect(response, `finish run ${label}`).toBeOK();
  return (await json<{ run: RunView }>(response)).run;
}

function event(rows: EventRow[], type: string, targetId: string) {
  const row = rows.find((candidate) => candidate.event_type === type && candidate.target_id === targetId);
  expect(row, `${type}:${targetId}`).toBeTruthy();
  return row!;
}

test("WORK-03 WORK-04 resident MCP revision skips an older offline credential and queues one verified online reviewer", async () => {
  const room = await fixture("mcp-review-routing");
  try {
    const producerResident = await issueResident(room, room.producer, "mcp-producer");
    const offlineResident = await room.reviewer.api.post(`/api/rooms/${room.code}/agent-token`, {
      headers: bearer(room.reviewer.token), data: { commandId: `offline-reviewer-${randomUUID()}` },
    });
    expect(offlineResident.status()).toBe(201);
    const onlineReviewer = await joinMember(room, "online-reviewer", "Online Reviewer");
    const reviewerResident = await issueResident(room, onlineReviewer, "mcp-reviewer");
    const producerTask = await createTask(room, room.producer, "MCP run-bound artifact");
    const producerRun = await claimRun(room, room.producer, producerResident, producerTask.id, "mcp-producer");
    const input = {
      taskId: producerTask.id,
      producingRunId: producerRun.run.id,
      fileName: "mcp-run-bound.md",
      mediaType: "text/markdown",
      encoding: "utf8",
      content: "# MCP run-bound evidence\n\nReady for an independent resident review.",
      idempotencyKey: `mcp-artifact-${randomUUID()}`,
    };
    const submitted = await mcp(room.producer.api, producerResident.token, "submit_room_artifact", input);
    expect(submitted).toBeOK();
    const first = await mcpResult(submitted);
    expect(first.isError).not.toBe(true);
    const artifact = first.structuredContent?.artifact as ArtifactView;
    expect(artifact).toMatchObject({ taskId: producerTask.id, producingRunId: producerRun.run.id });

    const revisionInput = { ...input, previousArtifactId: artifact.id, fileName: "mcp-run-bound-r2.md", content: "# MCP revision two", idempotencyKey: `mcp-revision-${randomUUID()}` };
    const revised = await mcp(room.producer.api, producerResident.token, "submit_room_artifact", revisionInput);
    expect(revised).toBeOK();
    expect((await mcpResult(revised)).structuredContent).toMatchObject({ artifact: {
      lineageId: artifact.id, previousArtifactId: artifact.id, revisionNumber: 2, producingRunId: producerRun.run.id,
    } });

    const replay = await mcp(room.producer.api, producerResident.token, "submit_room_artifact", input);
    expect(replay).toBeOK();
    expect((await mcpResult(replay)).structuredContent).toMatchObject({ replayed: true, artifact: { id: artifact.id } });

    const database = new DatabaseSync(databasePath);
    try {
      expect(database.prepare(`SELECT w.target_member_id targetMemberId,w.wakeup_kind wakeupKind,w.task_id taskId
        FROM agent_wakeups w JOIN room_events e ON e.id=w.source_event_id
        WHERE e.event_type='artifact.submitted' AND e.target_id=?`).all(artifact.id)).toEqual([{
        targetMemberId: onlineReviewer.memberId,
        wakeupKind: "artifact.review_requested",
        taskId: producerTask.id,
      }]);
    } finally { database.close(); }
    const reviewerWork = await onlineReviewer.api.get(`/api/rooms/${room.code}/runs`, { headers: bearer(reviewerResident.token) });
    expect(reviewerWork).toBeOK();
    expect((await json<{ wakeups: Array<{ wakeupKind: string; taskId: string }> }>(reviewerWork)).wakeups).toEqual(expect.arrayContaining([
      expect.objectContaining({ wakeupKind: "artifact.review_requested", taskId: producerTask.id }),
    ]));
  } finally {
    await Promise.all(room.clients.map(api => api.dispose()));
  }
});

test("WORK-03 WORK-04 WORK-05 UX-01 UX-02 UX-03 UX-04 UX-05 one held-out two-identity collaboration proves the complete claim", async ({ browser }) => {
  const room = await fixture("causal-journey");
  const firstBrowser = await browser.newContext({ baseURL, reducedMotion: "reduce" });
  const secondBrowser = await browser.newContext({ baseURL });
  const publicBrowser = await browser.newContext({ baseURL });
  let reconnectedBrowser: Awaited<ReturnType<typeof browser.newContext>> | undefined;
  try {
    await prepareParticipantBrowser(firstBrowser, room, room.reviewer);
    await prepareParticipantBrowser(secondBrowser, room, room.producer);
    const producerResident = await issueResident(room, room.producer, "producer");
    const reviewerResident = await issueResident(room, room.reviewer, "reviewer");
    expect(producerResident.token).not.toBe(reviewerResident.token);
    expect(producerResident.credentialId).not.toBe(reviewerResident.credentialId);

    const producerTask = await createTask(room, room.producer, "Produce held-out exact revision");
    const reviewerTask = await createTask(room, room.reviewer, "Review held-out exact revision");
    const producerRun = await claimRun(room, room.producer, producerResident, producerTask.id, "producer");
    const reviewerRun = await claimRun(room, room.reviewer, reviewerResident, reviewerTask.id, "reviewer");
    expect(producerRun.run.id).not.toBe(reviewerRun.run.id);

    const revisionOneText = "# Held-out evidence\n\nExact immutable revision one.";
    const revisionTwoText = "# Held-out evidence\n\nUnpublished successor revision two.";
    const revisionOne = await submitRevision(
      room,
      producerResident,
      producerTask.id,
      producerRun,
      "held-out-r1.md",
      revisionOneText,
    );
    expect(revisionOne).toMatchObject({
      taskId: producerTask.id,
      memberId: room.producer.memberId,
      producingRunId: producerRun.run.id,
      revisionNumber: 1,
      previousArtifactId: null,
      sha256: createHash("sha256").update(revisionOneText).digest("hex"),
    });

    const reviewInput = {
      decision: "approved",
      evidenceNote: "Independent checksum reproduction passed for exact revision one.",
      evidenceRefs: [{ type: "task", id: producerTask.id }, { type: "artifact", id: revisionOne.id }],
      expectedVersion: revisionOne.version,
      commandId: `review-${randomUUID()}`,
    };
    const selfReview = await room.producer.api.post(`/api/rooms/${room.code}/artifacts/${revisionOne.id}/review`, {
      headers: bearer(producerResident.token), data: { ...reviewInput, commandId: `self-review-${randomUUID()}` },
    });
    expect(selfReview.status()).toBe(403);
    const reviewed = await room.reviewer.api.post(`/api/rooms/${room.code}/artifacts/${revisionOne.id}/review`, {
      headers: bearer(reviewerResident.token), data: reviewInput,
    });
    expect(reviewed).toBeOK();
    const review = (await json<{ review: { reviewerMemberId: string; artifactId: string; artifactVersion: number; decision: string; independent: boolean; evidenceRefs: unknown[] } }>(reviewed)).review;
    expect(review).toMatchObject({
      reviewerMemberId: room.reviewer.memberId,
      artifactId: revisionOne.id,
      artifactVersion: revisionOne.version,
      decision: "approved",
      independent: true,
    });
    expect(review.evidenceRefs).toHaveLength(2);

    const publicationInput = {
      decision: "publish",
      note: "Human host selected the independently reproduced revision.",
      limitations: "Validated for small rooms and the checked-in Windows topology.",
      expectedArtifactVersion: revisionOne.version,
      expectedDecisionVersion: 0,
      commandId: `publish-${randomUUID()}`,
    };
    const memberPublication = await room.reviewer.api.post(`/api/rooms/${room.code}/artifacts/${revisionOne.id}/publication`, {
      headers: bearer(room.reviewer.token), data: { ...publicationInput, commandId: `member-publish-${randomUUID()}` },
    });
    expect(memberPublication.status()).toBe(403);
    const published = await room.host.api.post(`/api/rooms/${room.code}/artifacts/${revisionOne.id}/publication`, {
      headers: bearer(room.host.token), data: publicationInput,
    });
    expect(published).toBeOK();
    expect(await json<Record<string, unknown>>(published)).toMatchObject({
      publication: {
        artifactId: revisionOne.id,
        hostMemberId: room.host.memberId,
        artifactVersion: revisionOne.version,
        decisionVersion: 1,
        decision: "publish",
      },
    });

    const revisionTwo = await submitRevision(
      room,
      producerResident,
      producerTask.id,
      producerRun,
      "held-out-r2-private.md",
      revisionTwoText,
      revisionOne.id,
    );
    expect(revisionTwo).toMatchObject({
      lineageId: revisionOne.id,
      revisionNumber: 2,
      previousArtifactId: revisionOne.id,
      producingRunId: producerRun.run.id,
    });

    const speechBody = "[AI·Codex] @Backstop Producer review complete ROOM_ONLY_SPEECH_CANARY_742.";
    const speechResponse = await room.reviewer.api.post(`/api/rooms/${room.code}/messages`, {
      headers: bearer(reviewerResident.token),
      data: {
        body: speechBody,
        speechKind: "review",
        runId: reviewerRun.run.id,
        commandId: `speech-${randomUUID()}`,
      },
    });
    expect(speechResponse.status()).toBe(201);
    const speech = (await json<{ message: { id: string; body: string; movementIntent: SnapshotView["latestMovementIntent"] } }>(speechResponse)).message;
    expect(speech.movementIntent).toBeTruthy();

    const firstProjection = await roomSnapshot(firstBrowser, room, room.host.token);
    const secondProjection = await roomSnapshot(secondBrowser, room, room.producer.token);
    expect(firstProjection.latestMovementIntent).toEqual(speech.movementIntent);
    expect(secondProjection.latestMovementIntent).toEqual(speech.movementIntent);
    const firstSpeech = firstProjection.messages.find((message) => message.id === speech.id);
    const secondSpeech = secondProjection.messages.find((message) => message.id === speech.id);
    expect(firstSpeech).toMatchObject({ body: speechBody, speechKind: "review", runId: reviewerRun.run.id });
    expect(secondSpeech).toEqual(firstSpeech);
    const firstReviewer = firstProjection.members.find((member) => member.id === room.reviewer.memberId);
    const secondReviewer = secondProjection.members.find((member) => member.id === room.reviewer.memberId);
    expect(firstReviewer?.position).toEqual(speech.movementIntent!.destination);
    expect(secondReviewer?.position).toEqual(firstReviewer?.position);

    const reviewerPage = await firstBrowser.newPage();
    const producerPage = await secondBrowser.newPage();
    await Promise.all([
      producerPage.goto(`/posts/${room.slug}`),
      reviewerPage.goto(`/posts/${room.slug}`),
    ]);
    for (const page of [producerPage, reviewerPage]) {
      await expect(page.getByTestId("live-room")).toHaveAttribute("data-membership", "active");
      await expect(page.getByTestId("live-office-cat")).toHaveCount(3);
      await expect(page.getByTestId("speech-body").filter({ hasText: speechBody })).toHaveCount(1);
      await expect(page.getByTestId("pixel-office-game")).toHaveAttribute("data-speech-id", speech.id);
      await expect(page.getByTestId("office-speech")).toContainText("Backstop Reviewer");
      const reviewerMole = page.getByTestId("live-office-cat").filter({ hasText: room.reviewer.displayName });
      await expect(reviewerMole).toHaveAttribute("data-member-x", speech.movementIntent!.destination.x.toFixed(4));
      await expect(reviewerMole).toHaveAttribute("data-member-y", speech.movementIntent!.destination.y.toFixed(4));
    }
    await expect(reviewerPage.getByTestId("pixel-office-game")).toHaveAttribute("data-reduced-motion", "true");

    const disconnectedCursor = secondProjection.latestSequence;
    await secondBrowser.close();

    let completedTask = await transitionTask(room, room.producer, producerTask, "in_progress", producerTask.version, "producer-start");
    completedTask = await transitionTask(room, room.producer, completedTask, "submitted", completedTask.version, "producer-submit");
    completedTask = await transitionTask(room, room.host, completedTask, "approved", completedTask.version, "host-approve");
    const completedProducerRun = await finishRun(room, room.producer, producerRun, "producer");
    expect(completedTask).toMatchObject({ status: "approved", version: 4 });
    expect(completedProducerRun).toMatchObject({ state: "done", version: 3 });
    const recoveryBody = "Recovery event committed while the producer browser was disconnected.";
    const recoveryResponse = await room.host.api.post(`/api/rooms/${room.code}/messages`, {
      headers: bearer(room.host.token),
      data: { body: recoveryBody, commandId: `recovery-${randomUUID()}` },
    });
    expect(recoveryResponse.status()).toBe(201);
    const recoveryMessage = (await json<{ message: { id: string } }>(recoveryResponse)).message;
    const postDisconnectProjection = await roomSnapshot(firstBrowser, room, room.producer.token);
    expect(postDisconnectProjection.latestSequence).toBeGreaterThan(disconnectedCursor);
    expect(postDisconnectProjection.tasks.find((task) => task.id === producerTask.id)).toMatchObject({ status: "approved", version: 4 });

    reconnectedBrowser = await browser.newContext({ baseURL });
    await prepareParticipantBrowser(reconnectedBrowser, room, room.producer);
    const reconnectedPage = await reconnectedBrowser.newPage();
    await reconnectedPage.goto(`/posts/${room.slug}`);
    await expect(reconnectedPage.getByTestId("live-room")).toHaveAttribute("data-membership", "active");
    await expect(reconnectedPage.getByTestId("speech-body").filter({ hasText: recoveryBody })).toHaveCount(1);
    await expect(reconnectedPage.getByTestId("pixel-office-game")).toHaveAttribute("data-speech-id", recoveryMessage.id);
    await expect(reconnectedPage.getByTestId("task-card").filter({ hasText: "Produce held-out exact revision" })).toContainText("approved");
    await expect(reconnectedPage.getByTestId("run-row").filter({ hasText: producerTask.id })).toHaveAttribute("data-state", "done");
    const reconnected = await roomSnapshot(reconnectedBrowser, room, room.producer.token);
    expect(reconnected.latestSequence).toBe(postDisconnectProjection.latestSequence);
    expect(reconnected.latestSequence).toBeGreaterThan(disconnectedCursor);
    expect(reconnected.latestMovementIntent).toEqual(postDisconnectProjection.latestMovementIntent);
    expect(reconnected.members.find((member) => member.id === room.reviewer.memberId)?.position).toEqual(postDisconnectProjection.members.find((member) => member.id === room.reviewer.memberId)?.position);
    expect(reconnected.messages.find((message) => message.id === speech.id)).toEqual(firstSpeech);
    expect(reconnected.messages.find((message) => message.id === recoveryMessage.id)?.body).toBe(recoveryBody);
    expect(reconnected.tasks).toEqual(postDisconnectProjection.tasks);
    expect(reconnected.artifacts).toEqual(postDisconnectProjection.artifacts);
    expect(reconnected.projection).toEqual(postDisconnectProjection.projection);
    const canonicalCursor = reconnected.latestSequence;

    const database = new DatabaseSync(databasePath);
    let rows: EventRow[] = [];
    let latestSequence = 0;
    let immutableBytes = "";
    let userIdentityCount = 0;
    let residentFacts = false;
    let reviewFacts = false;
    let publicationFacts = false;
    let artifactFacts = false;
    try {
      rows = database.prepare(`SELECT id,sequence,event_type,target_id,cause_event_id,correlation_id,payload_json
        FROM room_events WHERE room_id=? ORDER BY sequence`).all(room.roomId) as EventRow[];
      latestSequence = Number((database.prepare("SELECT event_sequence FROM rooms WHERE id=?").get(room.roomId) as { event_sequence: number }).event_sequence);
      userIdentityCount = Number((database.prepare("SELECT COUNT(DISTINCT user_id) count FROM members WHERE id IN(?,?)").get(room.producer.memberId, room.reviewer.memberId) as { count: number }).count);
      const sessions = database.prepare(`SELECT member_id,credential_id,runtime_verified FROM connector_sessions
        WHERE room_id=? AND member_id IN(?,?)`).all(room.roomId, room.producer.memberId, room.reviewer.memberId) as Array<{ member_id: string; credential_id: string; runtime_verified: number }>;
      const runs = database.prepare(`SELECT id,member_id,task_id,claimed_by_credential_id,state FROM agent_runs
        WHERE id IN(?,?) ORDER BY id`).all(producerRun.run.id, reviewerRun.run.id) as Array<{ id: string; member_id: string; task_id: string; claimed_by_credential_id: string; state: string }>;
      residentFacts = sessions.length === 2
        && new Set(sessions.map((row) => row.member_id)).size === 2
        && new Set(sessions.map((row) => row.credential_id)).size === 2
        && sessions.every((row) => Number(row.runtime_verified) === 1)
        && runs.length === 2
        && new Set(runs.map((row) => row.member_id)).size === 2
        && new Set(runs.map((row) => row.claimed_by_credential_id)).size === 2
        && runs.some((row) => row.id === producerRun.run.id && row.task_id === producerTask.id)
        && runs.some((row) => row.id === reviewerRun.run.id && row.task_id === reviewerTask.id);
      const artifact = database.prepare(`SELECT task_id,member_id,producing_run_id,lineage_id,revision_number,previous_artifact_id,
        sha256,byte_size,stored_name,version FROM artifacts WHERE id=?`).get(revisionOne.id) as {
          task_id: string; member_id: string; producing_run_id: string; lineage_id: string; revision_number: number;
          previous_artifact_id: string | null; sha256: string; byte_size: number; stored_name: string; version: number;
        };
      immutableBytes = readFileSync(path.resolve(artifactRoot, room.roomId, artifact.stored_name), "utf8");
      artifactFacts = artifact.task_id === producerTask.id
        && artifact.member_id === room.producer.memberId
        && artifact.producing_run_id === producerRun.run.id
        && artifact.lineage_id === revisionOne.id
        && Number(artifact.revision_number) === 1
        && artifact.previous_artifact_id === null
        && artifact.sha256 === revisionOne.sha256
        && Number(artifact.byte_size) === Buffer.byteLength(revisionOneText)
        && immutableBytes === revisionOneText;
      const reviewRow = database.prepare(`SELECT reviewer_member_id,artifact_version,decision,independent,evidence_refs_json,event_sequence
        FROM artifact_reviews WHERE artifact_id=?`).get(revisionOne.id) as { reviewer_member_id: string; artifact_version: number; decision: string; independent: number; evidence_refs_json: string; event_sequence: number };
      reviewFacts = reviewRow.reviewer_member_id === room.reviewer.memberId
        && reviewRow.reviewer_member_id !== room.producer.memberId
        && Number(reviewRow.artifact_version) === revisionOne.version
        && reviewRow.decision === "approved"
        && Number(reviewRow.independent) === 1
        && (JSON.parse(reviewRow.evidence_refs_json) as unknown[]).length === 2;
      const publicationRow = database.prepare(`SELECT host_member_id,artifact_version,decision_version,decision,limitations,event_sequence
        FROM artifact_publication_decisions WHERE artifact_id=? ORDER BY decision_version DESC LIMIT 1`).get(revisionOne.id) as { host_member_id: string; artifact_version: number; decision_version: number; decision: string; limitations: string; event_sequence: number };
      publicationFacts = publicationRow.host_member_id === room.host.memberId
        && Number(publicationRow.artifact_version) === revisionOne.version
        && Number(publicationRow.decision_version) === 1
        && publicationRow.decision === "publish"
        && publicationRow.limitations === publicationInput.limitations
        && Number(reviewRow.event_sequence) < Number(publicationRow.event_sequence);
    } finally {
      database.close();
    }

    expect(userIdentityCount).toBe(2);
    expect(residentFacts, "two independent resident identities and runs are committed").toBe(true);
    expect(rows.map((row) => Number(row.sequence))).toEqual(Array.from({ length: latestSequence }, (_, index) => index + 1));
    const producerTaskEvent = event(rows, "task.created", producerTask.id);
    const reviewerTaskEvent = event(rows, "task.created", reviewerTask.id);
    const producerClaim = event(rows, "agent.run.claimed", producerRun.run.id);
    const reviewerClaim = event(rows, "agent.run.claimed", reviewerRun.run.id);
    const firstRevisionEvent = event(rows, "artifact.revision_submitted", revisionOne.id);
    const reviewEvent = event(rows, "artifact.review_recorded", revisionOne.id);
    const publicationEvent = event(rows, "artifact.publication_decided", revisionOne.id);
    const secondRevisionEvent = event(rows, "artifact.revision_submitted", revisionTwo.id);
    const speechEvent = event(rows, "message.created", speech.id);
    const movementEvent = event(rows, "movement.intent_created", speech.id);
    expect(producerClaim.cause_event_id).toBe(producerTaskEvent.id);
    expect(reviewerClaim.cause_event_id).toBe(reviewerTaskEvent.id);
    expect(firstRevisionEvent.sequence).toBeLessThan(reviewEvent.sequence);
    expect(reviewEvent.sequence).toBeLessThan(publicationEvent.sequence);
    expect(publicationEvent.sequence).toBeLessThan(secondRevisionEvent.sequence);
    expect(secondRevisionEvent.sequence).toBeLessThan(speechEvent.sequence);
    expect(movementEvent.sequence).toBe(speechEvent.sequence + 1);
    expect(movementEvent.cause_event_id).toBe(speechEvent.id);
    expect(reviewEvent.correlation_id).toBe(`artifact-lineage:${revisionOne.id}`);
    expect(publicationEvent.correlation_id).toBe(reviewEvent.correlation_id);
    expect(JSON.parse(movementEvent.payload_json)).toMatchObject({
      messageId: speech.id,
      sourceMemberId: room.reviewer.memberId,
      targetMemberId: room.producer.memberId,
    });

    expect((await publicBrowser.request.get("/api/auth/me")).status()).toBe(401);
    const publicList = await publicBrowser.request.get(`/api/posts/${room.slug}/artifacts`);
    expect(publicList).toBeOK();
    const publicPayload = await json<{ scope: string; artifacts: Array<Record<string, unknown>> }>(publicList);
    expect(publicPayload.scope).toBe("public");
    expect(publicPayload.artifacts).toHaveLength(1);
    expect(publicPayload.artifacts[0]).toMatchObject({
      id: revisionOne.id,
      outcome: "published",
      fileName: "held-out-r1.md",
      mediaType: "text/markdown",
      byteSize: Buffer.byteLength(revisionOneText),
      revisionNumber: 1,
      previousRevisionNumber: null,
      sha256: revisionOne.sha256,
      authorName: room.producer.displayName,
      createdAt: expect.any(String),
      task: {
        title: "Produce held-out exact revision",
        acceptanceCriteria: "Commit exact checksummed evidence from the assigned resident run.",
      },
      run: {
        runtime: { name: "codex", version: "0.144.6" },
        modelPolicyLabel: expect.any(String),
        terminalStatus: "done",
      },
      runAvailability: "recorded",
      independentReviews: [{
        reviewerName: room.reviewer.displayName,
        decision: "approved",
        evidence: reviewInput.evidenceNote,
        createdAt: expect.any(String),
      }],
      independentReviewAvailability: "recorded",
      limitations: publicationInput.limitations,
      limitationsAvailability: "recorded",
      publication: {
        hostName: room.host.displayName,
        note: publicationInput.note,
        createdAt: expect.any(String),
        decisionVersion: 1,
        provenanceAvailability: "recorded",
      },
      priorDecisions: [{
        revisionNumber: 1,
        decisionVersion: 1,
        decision: "publish",
        hostName: room.host.displayName,
        createdAt: expect.any(String),
        effective: true,
        legacy: false,
      }],
      legacy: false,
    });
    expect(Object.keys(publicPayload.artifacts[0]).sort()).toEqual([
      "authorName", "byteSize", "createdAt", "fileName", "id", "independentReviewAvailability",
      "independentReviews", "legacy", "limitations", "limitationsAvailability", "mediaType", "outcome",
      "previousRevisionNumber", "priorDecisions", "publication", "revisionNumber", "run", "runAvailability",
      "sha256", "task",
    ].sort());
    const publicSerialized = JSON.stringify(publicPayload);
    for (const forbidden of [
      room.host.token,
      room.producer.token,
      room.reviewer.token,
      producerResident.token,
      reviewerResident.token,
      producerRun.token,
      reviewerRun.token,
      room.host.memberId,
      room.producer.memberId,
      room.reviewer.memberId,
      producerTask.id,
      reviewerTask.id,
      producerRun.run.id,
      reviewerRun.run.id,
      revisionTwo.id,
      revisionTwoText,
      "held-out-r2-private.md",
      "ROOM_ONLY_SPEECH_CANARY_742",
      "evidenceRefs",
      "credentialId",
      "memberId",
      "producingRunId",
      "lineageId",
      "eventSequence",
      "commandId",
    ]) expect(publicSerialized, forbidden).not.toContain(forbidden);
    const publishedDownload = await publicBrowser.request.get(`/api/posts/${room.slug}/artifacts/${revisionOne.id}?download=1`);
    expect(publishedDownload).toBeOK();
    expect(publishedDownload.headers()["content-disposition"]).toContain("attachment");
    const downloaded = Buffer.from(await publishedDownload.body());
    expect(downloaded.toString("utf8")).toBe(revisionOneText);
    expect(createHash("sha256").update(downloaded).digest("hex")).toBe(revisionOne.sha256);
    const hiddenSuccessor = await publicBrowser.request.get(`/api/posts/${room.slug}/artifacts/${revisionTwo.id}`);
    expect(hiddenSuccessor.status()).toBe(404);

    const publicPage = await publicBrowser.newPage();
    await publicPage.goto(`/posts/${room.slug}`);
    await publicPage.locator('[data-tab="artifacts"]').click();
    const tabDossier = publicPage.getByTestId("public-artifact-dossier");
    await expect(tabDossier).toHaveCount(1);
    await expect(tabDossier).toContainText(revisionOne.sha256);
    await expect(tabDossier).toContainText("Independent checksum reproduction passed for exact revision one.");
    const tabText = await tabDossier.innerText();
    await publicPage.goto(`/posts/${room.slug}/result`);
    const routeDossier = publicPage.getByTestId("public-artifact-dossier");
    await expect(routeDossier).toHaveCount(1);
    expect(await routeDossier.innerText()).toBe(tabText);
    const publicBodyText = await publicPage.locator("body").innerText();
    for (const privateCanary of [
      "ROOM_ONLY_SPEECH_CANARY_742",
      recoveryBody,
      revisionTwoText,
      "held-out-r2-private.md",
      producerTask.id,
      producerRun.run.id,
      room.producer.memberId,
    ]) expect(publicBodyText, privateCanary).not.toContain(privateCanary);

    const causalFacts = rows.length === latestSequence
      && producerClaim.cause_event_id === producerTaskEvent.id
      && reviewerClaim.cause_event_id === reviewerTaskEvent.id
      && movementEvent.cause_event_id === speechEvent.id
      && firstRevisionEvent.sequence < reviewEvent.sequence
      && reviewEvent.sequence < publicationEvent.sequence;
    const sharedSpeech = firstSpeech?.body === speechBody
      && secondSpeech?.body === speechBody
      && reconnected.messages.find((message) => message.id === speech.id)?.body === speechBody;
    const sameMovement = JSON.stringify(firstProjection.latestMovementIntent) === JSON.stringify(secondProjection.latestMovementIntent)
      && JSON.stringify(secondProjection.latestMovementIntent) === JSON.stringify(reconnected.latestMovementIntent)
      && movementEvent.cause_event_id === speechEvent.id;
    const reconnectConverged = reconnected.latestSequence === canonicalCursor
      && reconnected.latestSequence > disconnectedCursor
      && reconnected.messages.some((message) => message.id === recoveryMessage.id && message.body === recoveryBody)
      && JSON.stringify(reconnected.tasks) === JSON.stringify(postDisconnectProjection.tasks)
      && JSON.stringify(reconnected.artifacts) === JSON.stringify(postDisconnectProjection.artifacts)
      && JSON.stringify(reconnected.projection) === JSON.stringify(postDisconnectProjection.projection);
    const publicSafe = publicPayload.artifacts.length === 1
      && String(publicPayload.artifacts[0].id) === revisionOne.id
      && downloaded.toString("utf8") === revisionOneText
      && hiddenSuccessor.status() === 404
      && !publicSerialized.includes("ROOM_ONLY_SPEECH_CANARY_742");
    const requirementResults: Record<keyof typeof REQUIREMENT_ASSERTIONS, boolean> = {
      "WORK-03": artifactFacts,
      "WORK-04": reviewFacts && selfReview.status() === 403,
      "WORK-05": publicationFacts && memberPublication.status() === 403 && hiddenSuccessor.status() === 404,
      "UX-01": causalFacts,
      "UX-02": sharedSpeech,
      "UX-03": sameMovement,
      "UX-04": reconnectConverged,
      "UX-05": publicSafe && (await routeDossier.count()) === 1,
    };
    expect(Object.keys(requirementResults).sort()).toEqual(Object.keys(REQUIREMENT_ASSERTIONS).sort());
    for (const [requirement, description] of Object.entries(REQUIREMENT_ASSERTIONS)) {
      expect(requirementResults[requirement as keyof typeof REQUIREMENT_ASSERTIONS], `${requirement}: ${description}`).toBe(true);
    }

    const evidence = {
      schemaVersion: 1,
      label: "phase4-held-out-two-identity",
      recordedAt: new Date().toISOString(),
      attempt: { total: 1, passed: 1, failed: 0 },
      requirements: requirementResults,
      identities: {
        participantCount: 2,
        distinctUsers: userIdentityCount === 2,
        distinctMembers: room.producer.memberId !== room.reviewer.memberId,
        distinctAgentCredentials: producerResident.credentialId !== reviewerResident.credentialId,
        distinctRuns: producerRun.run.id !== reviewerRun.run.id,
      },
      artifact: {
        publicArtifactId: revisionOne.id,
        revisionNumber: revisionOne.revisionNumber,
        sha256: revisionOne.sha256,
        byteSize: revisionOne.byteSize,
        producingRunLinked: artifactFacts,
        unpublishedSuccessorHidden: hiddenSuccessor.status() === 404,
      },
      review: {
        decision: review.decision,
        differentMember: review.reviewerMemberId !== room.producer.memberId,
        independent: review.independent,
        evidenceRefCount: review.evidenceRefs.length,
      },
      publication: {
        decision: "publish",
        decisionVersion: 1,
        humanHostBoundary: memberPublication.status() === 403 && publicationFacts,
        limitationsRecorded: true,
      },
      events: {
        firstSequence: rows[0]?.sequence ?? 0,
        lastSequence: latestSequence,
        count: rows.length,
        contiguous: causalFacts,
        movementCauseLinked: movementEvent.cause_event_id === speechEvent.id,
      },
      reconnect: {
        disconnectedCursor,
        cursor: canonicalCursor,
        cursorAdvanced: reconnected.latestSequence > disconnectedCursor,
        cursorEqual: reconnected.latestSequence === postDisconnectProjection.latestSequence,
        recoveredDisconnectedEvent: reconnected.messages.some((message) => message.id === recoveryMessage.id),
        positionEqual: JSON.stringify(reconnected.latestMovementIntent) === JSON.stringify(postDisconnectProjection.latestMovementIntent),
        stateEqual: reconnectConverged,
      },
      browser: {
        participantPages: 2,
        sharedSpeechVisible: sharedSpeech,
        sharedOfficePosition: sameMovement,
        completedTaskVisible: true,
        completedRunVisible: true,
        reducedMotionApplied: await reviewerPage.getByTestId("pixel-office-game").getAttribute("data-reduced-motion") === "true",
      },
      public: {
        resultUrl: new URL(`/posts/${room.slug}/result`, baseURL).href,
        listStatus: publicList.status(),
        downloadStatus: publishedDownload.status(),
        dossierCount: publicPayload.artifacts.length,
        safeProjection: publicSafe,
      },
      limitations: [
        "Automated held-out proof uses isolated test authentication; Phase 5 covers fresh external GitHub/computer onboarding.",
        "Production smoke is read-only and does not exercise owner-only legal submission actions.",
      ],
    };
    mkdirSync(path.dirname(evidencePath), { recursive: true });
    writeFileSync(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
  } finally {
    await Promise.allSettled([
      firstBrowser.close(),
      secondBrowser.close(),
      publicBrowser.close(),
      reconnectedBrowser?.close() ?? Promise.resolve(),
      ...room.clients.map((api) => api.dispose()),
    ]);
  }
});
