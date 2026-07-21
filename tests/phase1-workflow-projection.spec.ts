import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test";

type TaskState = "queued" | "in_progress" | "submitted" | "approved" | "rejected" | "cancelled";
type TaskView = {
  id: string;
  ownerMemberId: string;
  acceptanceCriteria: string;
  dependencyIds: string[];
  requiredWeight: number;
  status: TaskState;
  version: number;
  terminalReason: string | null;
  allowedActions: TaskState[];
};
type Projection = {
  progress: number;
  completionState: "incomplete" | "ready_for_publication" | "complete";
  publicationReady: boolean;
  complete: boolean;
  task: { requiredCount: number; approvedCount: number; requiredWeight: number; approvedWeight: number };
  gates: { tasksApproved: boolean; requiredArtifactApproved: boolean; independentReviewApproved: boolean; hostPublished: boolean };
  unmetGates: string[];
};
type Fixture = {
  clients: APIRequestContext[];
  host: APIRequestContext;
  owner: APIRequestContext;
  code: string;
  slug: string;
  hostToken: string;
  ownerToken: string;
  hostId: string;
  ownerId: string;
};

const baseURL = "http://127.0.0.1:3107";
const headers = (token: string) => ({ Authorization: `Bearer ${token}` });

async function context() {
  return playwrightRequest.newContext({ baseURL });
}

async function login(client: APIRequestContext, loginName: string, displayName: string) {
  const response = await client.post("/api/auth/test-login", { data: { login: loginName, displayName } });
  expect(response).toBeOK();
}

async function roomFixture(label: string): Promise<Fixture> {
  const unique = `${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`.toLowerCase();
  const host = await context();
  const owner = await context();
  await login(host, `host-${unique}`.slice(0, 39), "Workflow Host");
  const post = await host.post("/api/posts", { data: {
    title: `Workflow ${unique}`,
    goal: "Use one legal task state machine.",
    currentResult: "The room is ready.",
    stuckPoint: "Task state is not canonical.",
    neededHelp: "Prove transitions and completion gates.",
    doneWhen: "Every transport returns one projection.",
    license: "MIT",
  } });
  expect(post).toBeOK();
  const slug = String((await post.json()).post.slug);
  const hostJoin = await host.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Codex" } });
  expect(hostJoin).toBeOK();
  const hostPayload = await hostJoin.json();
  await login(owner, `owner-${unique}`.slice(0, 39), "Workflow Owner");
  const ownerJoin = await owner.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Codex" } });
  expect(ownerJoin).toBeOK();
  const ownerPayload = await ownerJoin.json();
  const approved = await host.post(`/api/rooms/${hostPayload.room.code}/requests/${ownerPayload.member.id}/review`, {
    headers: headers(String(hostPayload.token)), data: { decision: "approved", commandId: `approve-${ownerPayload.member.id}` },
  });
  expect(approved).toBeOK();
  return {
    clients: [host, owner], host, owner, code: String(hostPayload.room.code), slug,
    hostToken: String(hostPayload.token), ownerToken: String(ownerPayload.token),
    hostId: String(hostPayload.member.id), ownerId: String(ownerPayload.member.id),
  };
}

async function createTask(fixture: Fixture, commandId: string, overrides: Record<string, unknown> = {}) {
  return fixture.host.post(`/api/rooms/${fixture.code}/tasks`, {
    headers: headers(fixture.hostToken),
    data: {
      ownerMemberId: fixture.ownerId,
      title: "검증 가능한 작업 🐹",
      acceptanceCriteria: "결과가 NFC로 보존되고 테스트가 통과한다 e\u0301",
      dependencyIds: [],
      requiredWeight: 3,
      commandId,
      ...overrides,
    },
  });
}

async function transition(
  fixture: Fixture,
  client: APIRequestContext,
  token: string,
  taskId: string,
  toState: TaskState,
  expectedVersion: number,
  commandId: string,
  reason?: string,
) {
  return client.patch(`/api/rooms/${fixture.code}/tasks/${taskId}`, {
    headers: headers(token), data: { toState, expectedVersion, commandId, reason },
  });
}

async function mcpCall(client: APIRequestContext, token: string, name: string, args: Record<string, unknown>) {
  return client.post("/api/mcp", { headers: {
    ...headers(token), Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18",
  }, data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } } });
}

function mcpEnvelope<T>(text:string) {
  const trimmed=text.trim(),json=trimmed.startsWith("{")?trimmed:trimmed.split(/\r?\n/).find((line)=>line.startsWith("data: "))?.slice(6);
  if(!json)throw new Error("MCP response did not contain a JSON message");
  return JSON.parse(json) as {result:{structuredContent:T}};
}

async function submitArtifact(fixture: Fixture, taskId: string, key: string) {
  const response = await fixture.owner.post(`/api/rooms/${fixture.code}/artifacts`, {
    headers: headers(fixture.ownerToken), data: {
      taskId, fileName: `${key}.md`, mediaType: "text/markdown", encoding: "utf8",
      content: `evidence for ${key}`, idempotencyKey: key,
    },
  });
  expect(response.status()).toBe(201);
  return String((await response.json()).artifact.id);
}

async function createSubmittedTask(fixture: Fixture, key: string) {
  const created = await createTask(fixture, key);
  expect(created.status()).toBe(201);
  const task = (await created.json()).task as TaskView;
  expect(await transition(fixture, fixture.owner, fixture.ownerToken, task.id, "in_progress", 1, `${key}-start`)).toBeOK();
  const artifactId = await submitArtifact(fixture, task.id, `${key}-artifact`);
  expect(await transition(fixture, fixture.owner, fixture.ownerToken, task.id, "submitted", 2, `${key}-submit`)).toBeOK();
  return { task, artifactId };
}

test("task creation requires an active owner and criteria, preserves Unicode, dependencies, weight, and replay", async () => {
  const fixture = await roomFixture("task-create");
  try {
    const missingOwner = await createTask(fixture, "missing-owner", { ownerMemberId: "" });
    expect(missingOwner.status()).toBe(400);
    const missingCriteria = await createTask(fixture, "missing-criteria", { acceptanceCriteria: "" });
    expect(missingCriteria.status()).toBe(400);

    const created = await createTask(fixture, "unicode-task");
    expect(created.status()).toBe(201);
    const first = (await created.json()).task as TaskView;
    expect(first).toMatchObject({
      ownerMemberId: fixture.ownerId,
      acceptanceCriteria: "결과가 NFC로 보존되고 테스트가 통과한다 é",
      dependencyIds: [], requiredWeight: 3, status: "queued", version: 1, terminalReason: null,
    });
    const replay = await createTask(fixture, "unicode-task");
    expect(replay.status()).toBe(200);
    expect(await replay.json()).toMatchObject({ replayed: true, task: { id: first.id, version: 1 } });
    const conflict = await createTask(fixture, "unicode-task", { acceptanceCriteria: "changed" });
    expect(conflict.status()).toBe(409);

    const missingDependency = await createTask(fixture, "missing-dependency", { dependencyIds: ["00000000-0000-4000-8000-000000000000"] });
    expect(missingDependency.status()).toBe(400);
    expect((await missingDependency.json()).errorCode).toBe("INVALID_DEPENDENCY");
    const secondPrerequisite = await createTask(fixture, "second-prerequisite");
    expect(secondPrerequisite.status()).toBe(201);
    const secondId=String((await secondPrerequisite.json()).task.id);
    const dependent = await createTask(fixture, "dependent", { dependencyIds: [secondId,first.id], requiredWeight: 7 });
    expect(dependent.status()).toBe(201);
    expect((await dependent.json()).task).toMatchObject({ dependencyIds: [first.id,secondId], requiredWeight: 7 });
    const reorderedReplay=await createTask(fixture,"dependent",{dependencyIds:[first.id,secondId],requiredWeight:7});
    expect(reorderedReplay.status()).toBe(200);
    expect(await reorderedReplay.json()).toMatchObject({replayed:true,task:{dependencyIds:[first.id,secondId]}});

    const emojiBoundary=await createTask(fixture,"c".repeat(200),{title:"🐹".repeat(160)});
    expect(emojiBoundary.status()).toBe(201);
    expect((await emojiBoundary.json()).task.title).toBe("🐹".repeat(160));
    expect((await createTask(fixture,"emoji-overflow",{title:"🐹".repeat(161)})).status()).toBe(400);
  } finally {
    await Promise.all(fixture.clients.map((client) => client.dispose()));
  }
});

test("the exact actor, dependency, artifact, reason, terminal, and version gates govern transitions", async () => {
  const fixture = await roomFixture("transition");
  try {
    const created = await createTask(fixture, "transition-task");
    expect(created.status()).toBe(201);
    const task = (await created.json()).task as TaskView;

    const illegal = await transition(fixture, fixture.owner, fixture.ownerToken, task.id, "submitted", 1, "illegal-edge");
    expect(illegal.status()).toBe(409);
    expect((await illegal.json()).errorCode).toBe("INVALID_TRANSITION");
    const started = await transition(fixture, fixture.owner, fixture.ownerToken, task.id, "in_progress", 1, "start");
    expect(started.status()).toBe(200);
    expect((await started.json()).task).toMatchObject({ status: "in_progress", version: 2 });
    const stale = await transition(fixture, fixture.host, fixture.hostToken, task.id, "cancelled", 1, "stale", "cancel stale");
    expect(stale.status()).toBe(409);
    expect((await stale.json()).errorCode).toBe("STALE_VERSION");
    const noArtifact = await transition(fixture, fixture.owner, fixture.ownerToken, task.id, "submitted", 2, "submit-empty");
    expect(noArtifact.status()).toBe(409);
    expect((await noArtifact.json()).errorCode).toBe("TASK_GATE_BLOCKED");

    const artifactId = await submitArtifact(fixture, task.id, "transition-artifact");
    const submitted = await transition(fixture, fixture.owner, fixture.ownerToken, task.id, "submitted", 2, "submit");
    expect(submitted.status()).toBe(200);
    expect((await submitted.json()).task).toMatchObject({ status: "submitted", version: 3 });
    const wrongActor = await transition(fixture, fixture.owner, fixture.ownerToken, task.id, "approved", 3, "owner-approve");
    expect(wrongActor.status()).toBe(403);
    const unreviewed = await transition(fixture, fixture.host, fixture.hostToken, task.id, "approved", 3, "approve-too-soon");
    expect(unreviewed.status()).toBe(409);
    expect((await unreviewed.json()).errorCode).toBe("TASK_GATE_BLOCKED");
    expect(await fixture.host.post(`/api/rooms/${fixture.code}/artifacts/${artifactId}/review`, {
      headers: headers(fixture.hostToken), data: { decision: "approved", note: "artifact accepted", expectedVersion: 1, commandId: `approve-${artifactId}` },
    })).toBeOK();
    const approved = await transition(fixture, fixture.host, fixture.hostToken, task.id, "approved", 3, "approve");
    expect(approved.status()).toBe(200);
    expect((await approved.json()).task).toMatchObject({ status: "approved", version: 4 });
    const approvedRoom=await fixture.host.get(`/api/rooms/${fixture.code}`,{headers:headers(fixture.hostToken)});
    const approvedProjection=(await approvedRoom.json()).room.projection as Projection;
    expect(approvedProjection).toMatchObject({
      progress:100,completionState:"ready_for_publication",publicationReady:true,complete:false,
      gates:{tasksApproved:true,requiredArtifactApproved:true,independentReviewApproved:true,hostPublished:false},
      unmetGates:["host_publication"],
    });
    const replay = await transition(fixture, fixture.host, fixture.hostToken, task.id, "approved", 3, "approve");
    expect(replay.status()).toBe(200);
    expect(await replay.json()).toMatchObject({ replayed: true, task: { status: "approved", version: 4 } });
    const terminalExit = await transition(fixture, fixture.host, fixture.hostToken, task.id, "cancelled", 4, "terminal", "no exit");
    expect(terminalExit.status()).toBe(409);
  } finally {
    await Promise.all(fixture.clients.map((client) => client.dispose()));
  }
});

test("dependency approval unlocks start and simultaneous expected-version commands have one winner", async () => {
  const fixture = await roomFixture("dependency-race");
  try {
    const prerequisite = (await (await createTask(fixture, "prerequisite")).json()).task as TaskView;
    const dependent = (await (await createTask(fixture, "dependent-race", { dependencyIds: [prerequisite.id] })).json()).task as TaskView;
    const blocked = await transition(fixture, fixture.owner, fixture.ownerToken, dependent.id, "in_progress", 1, "blocked-start");
    expect(blocked.status()).toBe(409);
    expect((await blocked.json()).errorCode).toBe("DEPENDENCY_BLOCKED");

    expect(await transition(fixture, fixture.owner, fixture.ownerToken, prerequisite.id, "in_progress", 1, "prerequisite-start")).toBeOK();
    const prerequisiteArtifact = await submitArtifact(fixture, prerequisite.id, "prerequisite-artifact");
    expect(await transition(fixture, fixture.owner, fixture.ownerToken, prerequisite.id, "submitted", 2, "prerequisite-submit")).toBeOK();
    expect(await fixture.host.post(`/api/rooms/${fixture.code}/artifacts/${prerequisiteArtifact}/review`, {
      headers: headers(fixture.hostToken), data: { decision: "approved", evidenceNote: "Host checked the prerequisite evidence.", expectedVersion: 1, commandId: `approve-${prerequisiteArtifact}` },
    })).toBeOK();
    expect(await transition(fixture, fixture.host, fixture.hostToken, prerequisite.id, "approved", 3, "prerequisite-approve")).toBeOK();
    const unlocked = await transition(fixture, fixture.owner, fixture.ownerToken, dependent.id, "in_progress", 1, "unlocked-start");
    expect(unlocked).toBeOK();

    const raceTask = (await (await createTask(fixture, "race-task")).json()).task as TaskView;
    const noReason = await transition(fixture, fixture.host, fixture.hostToken, raceTask.id, "cancelled", 1, "missing-reason");
    expect(noReason.status()).toBe(400);
    const race = await Promise.all([
      transition(fixture, fixture.host, fixture.hostToken, raceTask.id, "cancelled", 1, "race-a", "superseded"),
      transition(fixture, fixture.host, fixture.hostToken, raceTask.id, "cancelled", 1, "race-b", "superseded"),
    ]);
    expect(race.map((response) => response.status()).sort()).toEqual([200, 409]);
    const winner = race.find((response) => response.status() === 200)!;
    expect((await winner.json()).task).toMatchObject({ status: "cancelled", version: 2, terminalReason: "superseded" });

    const audit = await fixture.host.get(`/api/rooms/${fixture.code}/audit?limit=100`, { headers: headers(fixture.hostToken) });
    expect(audit).toBeOK();
    const transitions = ((await audit.json()).events as Array<{ action: string; targetId: string }>).filter((event) => event.action === "task.transitioned" && event.targetId === raceTask.id);
    expect(transitions).toHaveLength(1);
  } finally {
    await Promise.all(fixture.clients.map((client) => client.dispose()));
  }
});

test("every listed cancellation, change-request, rejection, and resubmission transition is reachable", async () => {
  // This integration path persists four complete task lifecycles; cold four-worker dev compilation can exceed the 30s default.
  test.setTimeout(60_000);
  const fixture = await roomFixture("transition-table");
  try {
    const queued = (await (await createTask(fixture, "cancel-queued")).json()).task as TaskView;
    expect(await transition(fixture,fixture.host,fixture.hostToken,queued.id,"cancelled",1,"cancel-queued-command","not needed")).toBeOK();

    const active = (await (await createTask(fixture, "cancel-active")).json()).task as TaskView;
    expect(await transition(fixture,fixture.owner,fixture.ownerToken,active.id,"in_progress",1,"s".repeat(200))).toBeOK();
    expect(await transition(fixture,fixture.host,fixture.hostToken,active.id,"cancelled",2,"active-cancel","scope changed")).toBeOK();

    const changeRequested = await createSubmittedTask(fixture,"change-request");
    const returned = await transition(fixture,fixture.host,fixture.hostToken,changeRequested.task.id,"in_progress",3,"return","add evidence");
    expect(await returned.json()).toMatchObject({ task: { status: "in_progress", version: 4 } });
    expect(await transition(fixture,fixture.owner,fixture.ownerToken,changeRequested.task.id,"submitted",4,"resubmit")).toBeOK();
    const rejected = await transition(fixture,fixture.host,fixture.hostToken,changeRequested.task.id,"rejected",5,"reject","criteria not met");
    expect(await rejected.json()).toMatchObject({ task: { status: "rejected", version: 6, terminalReason: "criteria not met" } });

    const cancelledSubmission = await createSubmittedTask(fixture,"cancel-submitted");
    expect(await transition(fixture,fixture.host,fixture.hostToken,cancelledSubmission.task.id,"cancelled",3,"cancel-submitted-command","superseded")).toBeOK();
  } finally {
    await Promise.all(fixture.clients.map((client) => client.dispose()));
  }
});

test("task creation and expected-version transition have REST MCP parity", async () => {
  const fixture = await roomFixture("task-parity");
  try {
    const created = await mcpCall(fixture.host,fixture.hostToken,"create_room_task",{
      ownerMemberId:fixture.ownerId,title:"MCP task",acceptanceCriteria:"One shared command path",dependencyIds:[],requiredWeight:5,commandId:"mcp-create",
    });
    expect(created).toBeOK();
    const createdEnvelope=mcpEnvelope<{task:TaskView}>(await created.text());
    const task=createdEnvelope.result.structuredContent.task;
    expect(task).toMatchObject({status:"queued",version:1,ownerMemberId:fixture.ownerId});
    const transitioned=await mcpCall(fixture.host,fixture.hostToken,"transition_room_task",{
      taskId:task.id,toState:"in_progress",expectedVersion:1,commandId:"mcp-start",
    });
    expect(transitioned).toBeOK();
    const transitionedEnvelope=mcpEnvelope<{task:TaskView}>(await transitioned.text());
    expect(transitionedEnvelope.result.structuredContent.task).toMatchObject({status:"in_progress",version:2});
    const stale=await transition(fixture,fixture.host,fixture.hostToken,task.id,"cancelled",1,"rest-stale","too late");
    expect(stale.status()).toBe(409);
    expect((await stale.json()).errorCode).toBe("STALE_VERSION");
  } finally {
    await Promise.all(fixture.clients.map((client) => client.dispose()));
  }
});

test("canonical projection is bounded, exact, deduplicated, and keeps later gates explicit", async () => {
  const modulePath = "../src/lib/" + "collab-projection";
  const { deriveCollaborationProjection } = await import(modulePath) as {
    deriveCollaborationProjection(input: {
      tasks: Array<{ id: string; status: TaskState; requiredWeight: number }>;
      artifacts: Array<{ id: string; taskId: string | null; status: string; independentlyReviewed: boolean }>;
      hostPublished: boolean;
    }): Projection;
  };
  const empty = deriveCollaborationProjection({ tasks: [], artifacts: [], hostPublished: false });
  expect(empty).toMatchObject({ progress: 0, completionState: "incomplete", publicationReady: false, complete: false });
  expect(empty.unmetGates).toEqual(["required_tasks", "required_artifact", "independent_review", "host_publication"]);

  const partial = deriveCollaborationProjection({
    tasks: [
      { id: "b", status: "queued", requiredWeight: 2 },
      { id: "a", status: "approved", requiredWeight: 1 },
      { id: "a", status: "approved", requiredWeight: 1 },
    ],
    artifacts: [], hostPublished: false,
  });
  expect(partial.progress).toBe(33);
  expect(partial.task).toEqual({ requiredCount: 2, approvedCount: 1, requiredWeight: 3, approvedWeight: 1 });

  const ready = deriveCollaborationProjection({
    tasks: [{ id: "task", status: "approved", requiredWeight: 7 }],
    artifacts: [
      { id: "artifact", taskId: "task", status: "approved", independentlyReviewed: true },
      { id: "artifact", taskId: "task", status: "approved", independentlyReviewed: true },
    ],
    hostPublished: false,
  });
  expect(ready).toMatchObject({ progress: 100, completionState: "ready_for_publication", publicationReady: true, complete: false });
  expect(ready.unmetGates).toEqual(["host_publication"]);
  expect(deriveCollaborationProjection({
    tasks: [{ id: "task", status: "approved", requiredWeight: 7 }],
    artifacts: [{ id: "artifact", taskId: "task", status: "approved", independentlyReviewed: true }],
    hostPublished: true,
  })).toMatchObject({ progress: 100, completionState: "complete", complete: true, unmetGates: [] });
  const invalidated=deriveCollaborationProjection({
    tasks:[{id:"task",status:"approved",requiredWeight:7}],
    artifacts:[{id:"artifact",taskId:"task",status:"rejected",independentlyReviewed:true}],hostPublished:true,
  });
  expect(invalidated).toMatchObject({progress:100,completionState:"incomplete",complete:false});
  expect(invalidated.unmetGates).toEqual(["required_artifact","independent_review"]);
  const reordered=deriveCollaborationProjection({
    tasks:[{id:"a",status:"approved",requiredWeight:1},{id:"b",status:"queued",requiredWeight:2}],artifacts:[],hostPublished:false,
  });
  expect(JSON.stringify(reordered)).toBe(JSON.stringify(partial));
});

test("room REST, post status, and MCP return byte-equivalent canonical projections", async () => {
  const fixture = await roomFixture("projection-parity");
  try {
    const created = await createTask(fixture, "projection-task", { requiredWeight: 11 });
    expect(created.status()).toBe(201);
    const rest = await fixture.host.get(`/api/rooms/${fixture.code}`, { headers: headers(fixture.hostToken) });
    const post = await fixture.host.get(`/api/posts/${fixture.slug}/room/status`, { headers: headers(fixture.hostToken) });
    const mcp = await mcpCall(fixture.host, fixture.hostToken, "get_room", {});
    expect(rest).toBeOK();
    expect(post).toBeOK();
    expect(mcp).toBeOK();
    const restProjection = (await rest.json()).room.projection as Projection;
    const postProjection = (await post.json()).room.projection as Projection;
    const envelope = mcpEnvelope<{room:{projection:Projection}}>(await mcp.text());
    const mcpProjection = envelope.result.structuredContent.room.projection;
    expect(JSON.stringify(postProjection)).toBe(JSON.stringify(restProjection));
    expect(JSON.stringify(mcpProjection)).toBe(JSON.stringify(restProjection));
    expect(restProjection).toMatchObject({ progress: 0, completionState: "incomplete", complete: false });
  } finally {
    await Promise.all(fixture.clients.map((client) => client.dispose()));
  }
});
