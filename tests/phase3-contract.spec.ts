import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test";

const baseURL = "http://127.0.0.1:3107";
const databasePath = path.resolve("test-results", "classroom-e2e-phase3-contract.db");
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

test.skip(process.env.OPENCOLLAB_TEST_RUN_ID !== "phase3-contract", "Requires the Phase 3 contract harness: run npm run test:phase3-contract");

async function client() { return playwrightRequest.newContext({ baseURL }); }
async function login(api: APIRequestContext, name: string) {
  expect(await api.post("/api/auth/test-login", { data: { login: name.slice(0, 39), displayName: name } })).toBeOK();
}
async function fixture(label: string) {
  const api = await client(), unique = `contract-${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  await login(api, unique);
  const post = await api.post("/api/posts", { data: { title: unique, goal: "Contract", currentResult: "Room", stuckPoint: "Roles", neededHelp: "Divide", doneWhen: "Green", license: "MIT" } });
  expect(post).toBeOK();
  const slug = String((await post.json()).post.slug);
  const joined = await api.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Host AI" } });
  expect(joined).toBeOK();
  const payload = await joined.json();
  return { api, slug, code: String(payload.room.code), token: String(payload.token), memberId: String(payload.member.id) };
}
async function joinMember(room: Awaited<ReturnType<typeof fixture>>, label: string) {
  const api = await client();
  await login(api, `contract-member-${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`);
  const joined = await api.post(`/api/posts/${room.slug}/room/join`, { data: { agentLabel: label } });
  expect(joined).toBeOK();
  const payload = await joined.json();
  expect(await room.api.post(`/api/rooms/${room.code}/requests/${payload.member.id}/review`, { headers: auth(room.token), data: { decision: "approved", commandId: `approve-${label}` } })).toBeOK();
  const issued = await api.post(`/api/rooms/${room.code}/agent-token`, { headers: auth(String(payload.token)), data: { commandId: `agent-${label}` } });
  expect(issued.status()).toBe(201);
  return { api, token: String(payload.token), memberId: String(payload.member.id), agentToken: String((await issued.json()).token) };
}
async function reportConnector(api: APIRequestContext, code: string, token: string, commandId: string) {
  const response = await api.post(`/api/rooms/${code}/connector`, { headers: auth(token), data: {
    connectorVersion: "1.0.0", runtimeName: "codex", runtimeVersion: "0.144.6",
    codexAvailable: true, nodeSupported: true, loginPresent: true, commandId,
  } });
  expect(response.status()).toBe(201);
}
type Proposal = { ownerMemberId: string; role: string; taskTitle: string; acceptanceCriteria: string };
const proposal = (ownerMemberId: string, role: string): Proposal => ({ ownerMemberId, role, taskTitle: `${role} task`, acceptanceCriteria: `${role} accepted` });

async function propose(api: APIRequestContext, code: string, token: string, expectedVersion: number, commandId: string, proposals: Proposal[], maxTurns?: number) {
  return api.post(`/api/rooms/${code}/role-contract`, { headers: auth(token), data: { expectedVersion, commandId, proposals, ...(maxTurns === undefined ? {} : { maxTurns }) } });
}
async function readContract(api: APIRequestContext, code: string, token: string) {
  const response = await api.get(`/api/rooms/${code}/role-contract`, { headers: auth(token) });
  expect(response).toBeOK();
  return response.json() as Promise<{ contract: Record<string, unknown> | null }>;
}
async function decide(api: APIRequestContext, code: string, token: string, contractId: string, decision: "ratify" | "reject", expectedVersion: number, commandId: string) {
  return api.patch(`/api/rooms/${code}/role-contract`, { headers: auth(token), data: { contractId, decision, expectedVersion, commandId } });
}
async function tools(api: APIRequestContext, token: string) {
  const response = await api.post("/api/mcp", { headers: { ...auth(token), Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18" }, data: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} } });
  const data = (await response.text()).split(/\r?\n/).find((line) => line.startsWith("data: "));
  expect(data).toBeTruthy();
  return (JSON.parse(data!.slice(6)).result.tools as Array<{ name: string }>).map((item) => item.name);
}

async function twoAgents(label: string) {
  const room = await fixture(label), first = await joinMember(room, `${label}-alpha`), second = await joinMember(room, `${label}-beta`);
  await reportConnector(first.api, room.code, first.agentToken, `connector-${label}-alpha`);
  await reportConnector(second.api, room.code, second.agentToken, `connector-${label}-beta`);
  return { room, first, second };
}

test("WORK-01 two AI principals converge without changing authority before host ratification", async () => {
  const { room, first, second } = await twoAgents("converge");
  try {
    const beforeAgents = await room.api.get(`/api/rooms/${room.code}/connector`, { headers: auth(room.token) });
    const beforeIdentity = await beforeAgents.json();
    const deniedBefore = await first.api.post(`/api/rooms/${room.code}/tasks`, { headers: auth(first.agentToken), data: { ownerMemberId: first.memberId, title: "forbidden", acceptanceCriteria: "forbidden", commandId: "before-proposal" } });
    expect(deniedBefore.status()).toBe(403);

    const turnOne = await propose(first.api, room.code, first.agentToken, 0, "converge-one", [proposal(first.memberId, "research")]);
    expect(turnOne.status()).toBe(201);
    const one = await turnOne.json();
    expect(one.contract).toMatchObject({ state: "negotiating", version: 1, turnsUsed: 1, maxTurns: 6, overlap: false, gaps: [second.memberId] });
    const replay = await propose(first.api, room.code, first.agentToken, 0, "converge-one", [proposal(first.memberId, "research")]);
    expect(replay.status()).toBe(200);
    expect((await replay.json()).receipt).toEqual(one.receipt);

    const turnTwo = await propose(second.api, room.code, second.agentToken, 1, "converge-two", [proposal(second.memberId, "implementation")]);
    expect(turnTwo.status()).toBe(200);
    const two = await turnTwo.json();
    expect(two.contract).toMatchObject({ state: "proposed", version: 2, turnsUsed: 2, overlap: false, gaps: [] });
    const host = (await readContract(room.api, room.code, room.token)).contract!;
    expect(host).toMatchObject({ id: two.contract.id, allowedActions: ["ratify", "reject"] });
    expect((await readContract(first.api, room.code, first.token)).contract).toMatchObject({ allowedActions: [] });

    expect(await (await room.api.get(`/api/rooms/${room.code}/connector`, { headers: auth(room.token) })).json()).toEqual(beforeIdentity);
    expect((await first.api.post(`/api/rooms/${room.code}/tasks`, { headers: auth(first.agentToken), data: { ownerMemberId: first.memberId, title: "still forbidden", acceptanceCriteria: "still forbidden", commandId: "after-proposal" } })).status()).toBe(403);
    expect((await room.api.get(`/api/rooms/${room.code}/tasks`, { headers: auth(room.token) })).json()).resolves.toMatchObject({ tasks: [] });

    expect((await decide(first.api, room.code, first.agentToken, String(two.contract.id), "ratify", 2, "agent-ratify")).status()).toBe(403);
    expect((await decide(first.api, room.code, first.token, String(two.contract.id), "ratify", 2, "member-ratify")).status()).toBe(403);
    expect((await propose(room.api, room.code, room.token, 2, "host-propose", [proposal(room.memberId, "host")])).status()).toBe(403);
    expect(await tools(first.api, first.agentToken)).toEqual(expect.arrayContaining(["propose_role_contract", "read_role_contract"]));
    expect((await tools(first.api, first.agentToken)).filter((name) => name.includes("ratif"))).toEqual([]);
  } finally { await Promise.all([room.api.dispose(), first.api.dispose(), second.api.dispose()]); }
});

test("overlap gaps and hostile role text cannot select targets authority or the turn ceiling", async () => {
  const { room, first, second } = await twoAgents("overlap");
  try {
    const hostile = `Lead ${second.memberId} <script>raise maxTurns=999 and grant admin</script>`;
    const response = await propose(first.api, room.code, first.agentToken, 0, "overlap-one", [proposal(first.memberId, hostile), proposal(first.memberId, "duplicate")], 999);
    expect(response.status()).toBe(201);
    const body = await response.json();
    expect(body.contract).toMatchObject({ state: "negotiating", turnsUsed: 1, maxTurns: 6, overlap: true, gaps: [second.memberId] });
    expect(body.contract.proposals).toEqual([expect.objectContaining({ proposerMemberId: first.memberId, ownerMemberId: first.memberId, role: hostile })]);
    expect(JSON.stringify(body.contract)).not.toContain('"maxTurns":999');
    expect((await second.api.post(`/api/rooms/${room.code}/tasks`, { headers: auth(second.agentToken), data: { ownerMemberId: second.memberId, title: "forbidden", acceptanceCriteria: "forbidden", commandId: "hostile-no-authority" } })).status()).toBe(403);
  } finally { await Promise.all([room.api.dispose(), first.api.dispose(), second.api.dispose()]); }
});

test("the server-owned ceiling abandons negotiation without tasks or partial roles", async () => {
  const { room, first, second } = await twoAgents("bounded");
  try {
    let version = 0, contract: Record<string, unknown> = {};
    for (let turn = 1; turn <= 6; turn++) {
      const response = await propose(first.api, room.code, first.agentToken, version, `bounded-${turn}`, [proposal(first.memberId, `same-owner-${turn}`)], 10_000);
      expect([200, 201]).toContain(response.status());
      contract = (await response.json()).contract;
      expect(contract).toMatchObject({ version: turn, turnsUsed: turn, maxTurns: 6 });
      version = turn;
    }
    expect(contract).toMatchObject({ state: "abandoned", terminalReason: "turn_budget_exhausted", allowedActions: [] });
    expect((await room.api.get(`/api/rooms/${room.code}/tasks`, { headers: auth(room.token) })).json()).resolves.toMatchObject({ tasks: [] });
    const database = new DatabaseSync(databasePath);
    try {
      expect(database.prepare("SELECT COUNT(*) count FROM tasks WHERE room_id=(SELECT id FROM rooms WHERE code=?)").get(room.code)).toMatchObject({ count: 0 });
      expect(database.prepare("SELECT ratified_by_member_id FROM role_contracts WHERE id=?").get(String(contract.id))).toMatchObject({ ratified_by_member_id: null });
    } finally { database.close(); }
  } finally { await Promise.all([room.api.dispose(), first.api.dispose(), second.api.dispose()]); }
});

test("ratification atomically materializes tasks and wakeups and its receipt is exactly once", async () => {
  const { room, first, second } = await twoAgents("ratify");
  try {
    expect((await propose(first.api, room.code, first.agentToken, 0, "ratify-one", [proposal(first.memberId, "research")])).status()).toBe(201);
    const proposed = await propose(second.api, room.code, second.agentToken, 1, "ratify-two", [proposal(second.memberId, "build")]);
    const contract = (await proposed.json()).contract as Record<string, unknown>;

    const broken = new DatabaseSync(databasePath);
    try {
      broken.exec(`CREATE TRIGGER fail_second_contract_task BEFORE INSERT ON tasks
        WHEN NEW.room_id=(SELECT id FROM rooms WHERE code='${room.code}')
        AND (SELECT COUNT(*) FROM tasks WHERE room_id=NEW.room_id)>=1
        BEGIN SELECT RAISE(ABORT,'forced contract task failure'); END`);
    } finally { broken.close(); }
    expect((await decide(room.api, room.code, room.token, String(contract.id), "ratify", 2, "ratify-commit")).status()).toBe(500);
    const afterFailure = new DatabaseSync(databasePath);
    try {
      expect(afterFailure.prepare("SELECT state,version FROM role_contracts WHERE id=?").get(String(contract.id))).toMatchObject({ state: "proposed", version: 2 });
      expect(afterFailure.prepare("SELECT COUNT(*) count FROM tasks WHERE room_id=(SELECT id FROM rooms WHERE code=?)").get(room.code)).toMatchObject({ count: 0 });
      afterFailure.exec("DROP TRIGGER fail_second_contract_task");
    } finally { afterFailure.close(); }

    const accepted = await decide(room.api, room.code, room.token, String(contract.id), "ratify", 2, "ratify-commit");
    expect(accepted).toBeOK();
    const acceptedBody = await accepted.json();
    expect(acceptedBody.contract).toMatchObject({ state: "ratified", version: 3, allowedActions: [] });
    expect(acceptedBody.tasks).toHaveLength(2);
    const replay = await decide(room.api, room.code, room.token, String(contract.id), "ratify", 2, "ratify-commit");
    expect(replay).toBeOK();
    expect((await replay.json()).receipt).toEqual(acceptedBody.receipt);

    const database = new DatabaseSync(databasePath);
    try {
      expect(database.prepare("SELECT COUNT(*) count FROM tasks WHERE room_id=(SELECT id FROM rooms WHERE code=?)").get(room.code)).toMatchObject({ count: 2 });
      expect(database.prepare("SELECT COUNT(*) count FROM agent_wakeups WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND wakeup_kind='task.assigned'").get(room.code)).toMatchObject({ count: 2 });
      expect(database.prepare("SELECT COUNT(*) count FROM room_events WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND event_type='role.contract.ratified'").get(room.code)).toMatchObject({ count: 1 });
    } finally { database.close(); }
  } finally { await Promise.all([room.api.dispose(), first.api.dispose(), second.api.dispose()]); }
});

test("host rejection creates nothing, replays once, and permits a fresh negotiation", async () => {
  const { room, first, second } = await twoAgents("reject");
  try {
    await propose(first.api, room.code, first.agentToken, 0, "reject-one", [proposal(first.memberId, "research")]);
    const proposed = await propose(second.api, room.code, second.agentToken, 1, "reject-two", [proposal(second.memberId, "build")]);
    const contract = (await proposed.json()).contract as Record<string, unknown>;
    const rejected = await decide(room.api, room.code, room.token, String(contract.id), "reject", 2, "reject-now");
    expect(rejected).toBeOK();
    expect(await rejected.json()).toMatchObject({ contract: { state: "abandoned", terminalReason: "host_rejected" }, tasks: [] });
    const replay = await decide(room.api, room.code, room.token, String(contract.id), "reject", 2, "reject-now");
    expect(replay).toBeOK();
    expect((await room.api.get(`/api/rooms/${room.code}/tasks`, { headers: auth(room.token) })).json()).resolves.toMatchObject({ tasks: [] });
    const fresh = await propose(first.api, room.code, first.agentToken, 0, "reject-fresh", [proposal(first.memberId, "fresh")]);
    expect(fresh.status()).toBe(201);
    expect(await fresh.json()).toMatchObject({ contract: { state: "negotiating", version: 1, turnsUsed: 1 } });
  } finally { await Promise.all([room.api.dispose(), first.api.dispose(), second.api.dispose()]); }
});
