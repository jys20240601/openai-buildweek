import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test";

const baseURL = "http://127.0.0.1:3107";
const databasePath = path.resolve("test-results", "classroom-e2e-phase3-identity.db");
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const supported = {
  connectorVersion: "1.0.0",
  runtimeName: "codex",
  runtimeVersion: "0.144.6",
  codexAvailable: true,
  nodeSupported: true,
  loginPresent: true,
};

test.skip(process.env.OPENCOLLAB_TEST_RUN_ID !== "phase3-identity", "Requires the Phase 3 identity harness: run npm run test:phase3-identity");

async function client() {
  return playwrightRequest.newContext({ baseURL });
}

async function login(api: APIRequestContext, loginName: string) {
  const response = await api.post("/api/auth/test-login", { data: { login: loginName, displayName: loginName } });
  expect(response).toBeOK();
}

async function fixture(label: string) {
  const api = await client();
  const unique = `id-${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  await login(api, unique.slice(0, 39));
  const post = await api.post("/api/posts", { data: { title: unique, goal: "Identity", currentResult: "Room", stuckPoint: "Trust", neededHelp: "Verify", doneWhen: "Green", license: "MIT" } });
  expect(post).toBeOK();
  const slug = String((await post.json()).post.slug);
  const joined = await api.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Codex" } });
  expect(joined).toBeOK();
  const payload = await joined.json();
  return { api, slug, code: String(payload.room.code), token: String(payload.token), memberId: String(payload.member.id) };
}

async function joinMember(room: Awaited<ReturnType<typeof fixture>>, label: string) {
  const api = await client();
  await login(api, `member-${label}-${Date.now().toString(36)}`.slice(0, 39));
  const joined = await api.post(`/api/posts/${room.slug}/room/join`, { data: { agentLabel: "Claude" } });
  expect(joined).toBeOK();
  const payload = await joined.json();
  const reviewed = await room.api.post(`/api/rooms/${room.code}/requests/${payload.member.id}/review`, {
    headers: auth(room.token),
    data: { decision: "approved", commandId: `approve-${label}` },
  });
  expect(reviewed).toBeOK();
  return { api, token: String(payload.token), memberId: String(payload.member.id) };
}

async function issueAgent(api: APIRequestContext, code: string, token: string, commandId: string) {
  const response = await api.post(`/api/rooms/${code}/agent-token`, { headers: auth(token), data: { commandId } });
  expect(response.status()).toBe(201);
  return response.json() as Promise<{ token: string; credentialId: string }>;
}

async function report(api: APIRequestContext, code: string, token: string, commandId: string, overrides: Record<string, unknown> = {}) {
  return api.post(`/api/rooms/${code}/connector`, { headers: auth(token), data: { ...supported, commandId, ...overrides } });
}

async function agents(api: APIRequestContext, code: string, token: string) {
  const response = await api.get(`/api/rooms/${code}/connector`, { headers: auth(token) });
  expect(response).toBeOK();
  return (await response.json()).agents as Array<Record<string, unknown>>;
}

async function mcp(api: APIRequestContext, token: string, name: string, args: Record<string, unknown>) {
  return api.post("/api/mcp", {
    headers: { ...auth(token), Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18" },
    data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
  });
}

async function mcpResult(response: Awaited<ReturnType<typeof mcp>>) {
  const raw = await response.text();
  const data = raw.split(/\r?\n/).find((line) => line.startsWith("data: "));
  expect(data).toBeTruthy();
  const rpc = JSON.parse(data!.slice(6)) as { result?: { structuredContent?: Record<string, unknown>; isError?: boolean }; error?: unknown };
  return rpc.result ?? { structuredContent: { error: rpc.error }, isError: true };
}

test("AGNT-08 runtime identity is verified only by the closed server allowlist", async () => {
  const room = await fixture("runtime");
  try {
    const agent = await issueAgent(room.api, room.code, room.token, "runtime-agent");
    const accepted = await report(room.api, room.code, agent.token, "runtime-supported");
    expect(accepted.status()).toBe(201);
    expect(await accepted.json()).toMatchObject({ session: { runtimeVerified: true, runtime: { name: "codex", version: "0.144.6" } } });

    for (const [index, runtime] of [
      { input: { runtimeName: "unknown-runtime-C:\\private", runtimeVersion: "9.9.9" }, forbidden: "unknown-runtime-C:\\private" },
      { input: { runtimeName: "openai-codex", runtimeVersion: "0.144.6" }, forbidden: "openai-codex" },
      { input: { runtimeName: "codex", runtimeVersion: "0.143.0" }, forbidden: "0.143.0" },
    ].entries()) {
      const rejected = await report(room.api, room.code, agent.token, `runtime-unverified-${index}`, runtime.input);
      expect(rejected).toBeOK();
      expect(await rejected.json()).toMatchObject({ session: { runtimeVerified: false, runtime: null } });
      const projection = await agents(room.api, room.code, room.token);
      expect(projection.find((item) => item.memberId === room.memberId)).toMatchObject({ runtimeVerified: false, runtime: null, claimedLabel: "Codex" });
      expect(JSON.stringify(projection)).not.toContain(runtime.forbidden);
    }

    const unsupported = await report(room.api, room.code, agent.token, "connector-old", { connectorVersion: "0.9.0" });
    expect(unsupported.status()).toBe(409);
    expect(await unsupported.json()).toMatchObject({ errorCode: "UNSUPPORTED_CONNECTOR" });
    const invalidDetail = await report(room.api, room.code, agent.token, "runtime-detail", { localPath: "C:\\secret", errorText: "token=secret" });
    expect(invalidDetail.status()).toBe(400);
  } finally {
    await room.api.dispose();
  }
});

test("AGNT-08 capabilities derive from live credential scopes and lose exactly one removed scope", async () => {
  const room = await fixture("scopes");
  try {
    const agent = await issueAgent(room.api, room.code, room.token, "scope-agent");
    expect((await report(room.api, room.code, agent.token, "scope-report")).status()).toBe(201);
    const mine = (await agents(room.api, room.code, room.token)).find((item) => item.memberId === room.memberId)!;
    expect(mine.capabilities).toEqual(["speak", "accept_work", "submit_artifact", "offer_review"]);

    const database = new DatabaseSync(databasePath);
    try {
      const row = database.prepare("SELECT scopes_json FROM credentials WHERE id=?").get(agent.credentialId) as { scopes_json: string };
      const scopes = (JSON.parse(row.scopes_json) as string[]).filter((scope) => scope !== "artifact.submit");
      database.prepare("UPDATE credentials SET scopes_json=? WHERE id=?").run(JSON.stringify(scopes), agent.credentialId);
    } finally {
      database.close();
    }
    const narrowed = (await agents(room.api, room.code, room.token)).find((item) => item.memberId === room.memberId)!;
    expect(narrowed.capabilities).toEqual(["speak", "accept_work", "offer_review"]);
  } finally {
    await room.api.dispose();
  }
});

test("AGNT-01 preflight booleans are present only for the connector owner", async () => {
  const room = await fixture("disclosure");
  const member = await joinMember(room, "disclosure");
  try {
    const hostAgent = await issueAgent(room.api, room.code, room.token, "disclosure-host-agent");
    const memberAgent = await issueAgent(member.api, room.code, member.token, "disclosure-member-agent");
    expect((await report(room.api, room.code, hostAgent.token, "disclosure-host")).status()).toBe(201);
    expect((await report(member.api, room.code, memberAgent.token, "disclosure-member", { loginPresent: false })).status()).toBe(201);

    const hostView = await agents(room.api, room.code, room.token);
    expect(hostView.find((item) => item.memberId === room.memberId)).toHaveProperty("preflight", { codexAvailable: true, nodeSupported: true, loginPresent: true, connectorSupported: true });
    expect(hostView.find((item) => item.memberId === member.memberId)).not.toHaveProperty("preflight");
    const memberView = await agents(member.api, room.code, member.token);
    expect(memberView.find((item) => item.memberId === member.memberId)).toHaveProperty("preflight", { codexAvailable: true, nodeSupported: true, loginPresent: false, connectorSupported: true });
    expect(memberView.find((item) => item.memberId === room.memberId)).not.toHaveProperty("preflight");
    expect(memberView.find((item) => item.memberId === room.memberId)).toMatchObject({ role: "host", runtime: { name: "codex", version: "0.144.6" }, capabilities: expect.any(Array), claimedLabel: "Codex" });
    expect((await member.api.get(`/api/rooms/${room.code}/connector`)).status()).toBe(401);
  } finally {
    await Promise.all([room.api.dispose(), member.api.dispose()]);
  }
});

test("AGNT-03 independent credentials hold concurrent sessions and end only themselves", async () => {
  const room = await fixture("parallel");
  const member = await joinMember(room, "parallel");
  try {
    const hostAgent = await issueAgent(room.api, room.code, room.token, "parallel-host-agent");
    const memberAgent = await issueAgent(member.api, room.code, member.token, "parallel-member-agent");
    expect((await report(room.api, room.code, hostAgent.token, "parallel-host")).status()).toBe(201);
    expect((await report(member.api, room.code, memberAgent.token, "parallel-member")).status()).toBe(201);
    expect((await agents(room.api, room.code, room.token)).filter((item) => item.connected)).toHaveLength(2);

    const ended = await member.api.delete(`/api/rooms/${room.code}/connector`, { headers: auth(memberAgent.token), data: { commandId: "parallel-member-end" } });
    expect(ended.status()).toBe(204);
    const after = await agents(room.api, room.code, room.token);
    expect(after.find((item) => item.memberId === member.memberId)).toMatchObject({ connected: false });
    expect(after.find((item) => item.memberId === room.memberId)).toMatchObject({ connected: true });
    expect((await room.api.delete(`/api/rooms/${room.code}/connector`, { headers: auth(room.token), data: { commandId: "browser-end" } })).status()).toBe(403);
  } finally {
    await Promise.all([room.api.dispose(), member.api.dispose()]);
  }
});

test("connector handshake is idempotent and REST MCP share receipts projections and errors", async () => {
  const room = await fixture("parity");
  try {
    const agent = await issueAgent(room.api, room.code, room.token, "parity-agent");
    const input = { ...supported, commandId: "parity-report" };
    const first = await room.api.post(`/api/rooms/${room.code}/connector`, { headers: auth(agent.token), data: input });
    expect(first.status()).toBe(201);
    const firstBody = await first.json();
    const replay = await mcpResult(await mcp(room.api, agent.token, "report_connector_session", input));
    expect(replay.structuredContent).toMatchObject({ replayed: true, receipt: firstBody.receipt });
    const restProjection = { agents: await agents(room.api, room.code, room.token) };
    expect((await mcpResult(await mcp(room.api, room.token, "list_room_agents", {}))).structuredContent).toEqual(restProjection);

    const database = new DatabaseSync(databasePath);
    try {
      expect(database.prepare("SELECT COUNT(*) count FROM connector_sessions WHERE credential_id=?").get(agent.credentialId)).toMatchObject({ count: 1 });
      expect(database.prepare("SELECT COUNT(*) count FROM room_events WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND command_id=? AND event_type LIKE 'connector.%'").get(room.code, "parity-report")).toMatchObject({ count: 2 });
    } finally {
      database.close();
    }

    const browserRest = await report(room.api, room.code, room.token, "browser-report");
    expect(browserRest.status()).toBe(403);
    const browserMcp = await mcpResult(await mcp(room.api, room.token, "report_connector_session", { ...supported, commandId: "browser-mcp-report" }));
    expect(browserMcp.isError).toBe(true);
  } finally {
    await room.api.dispose();
  }
});
