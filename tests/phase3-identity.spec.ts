import path from "node:path";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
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

function seedWakeup(code: string, memberId: string, label: string) {
  const database = new DatabaseSync(databasePath), id = randomUUID(), now = new Date().toISOString();
  try {
    const room = database.prepare("SELECT id FROM rooms WHERE code=?").get(code) as { id: string };
    const source = database.prepare("SELECT id FROM room_events WHERE room_id=? ORDER BY sequence DESC LIMIT 1").get(room.id) as { id: string };
    database.prepare(`INSERT INTO agent_wakeups(id,room_id,source_event_id,target_member_id,wakeup_kind,state,version,fence_generation,created_at)
      VALUES(?,?,?,?,?,'queued',0,0,?)`).run(id, room.id, source.id, memberId, `task.${label}`, now);
    return id;
  } finally { database.close(); }
}

async function claimRun(api: APIRequestContext, code: string, memberId: string, agentToken: string, label: string) {
  const response = await api.post(`/api/rooms/${code}/runs`, { headers: auth(agentToken), data: {
    wakeupId: seedWakeup(code, memberId, label), expectedVersion: 0, expectedFence: 0, commandId: `claim-${label}`,
  } });
  expect(response.status()).toBe(201);
  return response.json() as Promise<{ token: string; run: { id: string; version: number; fenceGeneration: number } }>;
}

const ownAgent = (items: Array<Record<string, unknown>>, memberId: string) => items.find((item) => item.memberId === memberId)!;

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

test("eligible connectors ignore disconnected credentials and cancelled tasks while kickoff epochs remain replay-safe", async () => {
  const room = await fixture("role-kickoff"), member = await joinMember(room, "role-kickoff"), disconnected = await joinMember(room, "role-disconnected");
  try {
    const hostAgent = await issueAgent(room.api, room.code, room.token, "role-kickoff-host-agent");
    const memberAgent = await issueAgent(member.api, room.code, member.token, "role-kickoff-member-agent");
    await issueAgent(disconnected.api, room.code, disconnected.token, "role-kickoff-disconnected-agent");
    const baseline = new DatabaseSync(databasePath), baselineAt = new Date().toISOString();
    try {
      const roomRow = baseline.prepare("SELECT id FROM rooms WHERE code=?").get(room.code) as { id: string };
      baseline.prepare(`INSERT INTO tasks(id,room_id,assigned_member_id,created_by,title,body,status,idempotency_key,version,acceptance_criteria,required_weight,workflow_status,terminal_reason,created_at,updated_at)
        VALUES(?,?,?,?,?,?,'rejected',?,1,?,1,'cancelled','host_cancelled',?,?)`).run(randomUUID(), roomRow.id, member.memberId, room.memberId,
          "cancelled baseline", "cancelled baseline", "manual-cancelled-baseline", "cancelled baseline", baselineAt, baselineAt);
    } finally { baseline.close(); }
    expect((await report(room.api, room.code, hostAgent.token, "role-kickoff-host")).status()).toBe(201);
    expect((await report(member.api, room.code, memberAgent.token, "role-kickoff-member-unready", { loginPresent: false })).status()).toBe(201);

    const database = new DatabaseSync(databasePath);
    try {
      expect(database.prepare("SELECT COUNT(*) count FROM agent_wakeups WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND wakeup_kind='role.contract.kickoff'").get(room.code)).toMatchObject({ count: 0 });
    } finally { database.close(); }

    const readyInput = { ...supported, commandId: "role-kickoff-member-ready" };
    expect((await member.api.post(`/api/rooms/${room.code}/connector`, { headers: auth(memberAgent.token), data: readyInput })).status()).toBe(201);
    expect((await member.api.post(`/api/rooms/${room.code}/connector`, { headers: auth(memberAgent.token), data: readyInput })).status()).toBe(200);
    expect((await report(room.api, room.code, hostAgent.token, "role-kickoff-host-repeat")).status()).toBe(201);
    expect((await report(member.api, room.code, memberAgent.token, "role-kickoff-member-repeat")).status()).toBe(201);

    for (const actor of [{ api: room.api, token: hostAgent.token }, { api: member.api, token: memberAgent.token }]) {
      const response = await actor.api.get(`/api/rooms/${room.code}/runs?limit=100`, { headers: auth(actor.token) });
      expect(response).toBeOK();
      expect((await response.json()).wakeups).toEqual([expect.objectContaining({ wakeupKind: "role.contract.kickoff", taskId: null })]);
    }
    const verified = new DatabaseSync(databasePath);
    try {
      expect(verified.prepare("SELECT COUNT(*) count,COUNT(DISTINCT target_member_id) targets,COUNT(DISTINCT source_event_id) sources FROM agent_wakeups WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND wakeup_kind='role.contract.kickoff'").get(room.code))
        .toMatchObject({ count: 2, targets: 2, sources: 1 });
      expect(verified.prepare("SELECT COUNT(*) count FROM tasks WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND workflow_status='cancelled'").get(room.code)).toMatchObject({ count: 1 });
    } finally { verified.close(); }

    const firstTurn = await room.api.post(`/api/rooms/${room.code}/role-contract`, { headers: auth(hostAgent.token), data: {
      expectedVersion: 0, commandId: "role-kickoff-propose-host", proposals: [{ ownerMemberId: room.memberId, role: "research", taskTitle: "Research", acceptanceCriteria: "Evidence ready" }],
    } });
    expect(firstTurn.status()).toBe(201);
    expect(await firstTurn.json()).toMatchObject({ contract: { state: "negotiating", gaps: [member.memberId] } });
    const secondTurn = await member.api.post(`/api/rooms/${room.code}/role-contract`, { headers: auth(memberAgent.token), data: {
      expectedVersion: 1, commandId: "role-kickoff-propose-member", proposals: [{ ownerMemberId: member.memberId, role: "verification", taskTitle: "Verify", acceptanceCriteria: "Independent review ready" }],
    } });
    expect(secondTurn).toBeOK();
    const proposed = await secondTurn.json();
    expect(proposed).toMatchObject({ contract: { state: "proposed", version: 2, gaps: [], overlap: false } });
    expect(await room.api.patch(`/api/rooms/${room.code}/role-contract`, { headers: auth(room.token), data: {
      contractId: proposed.contract.id, decision: "reject", expectedVersion: 2, commandId: "role-kickoff-reject",
    } })).toBeOK();
    expect((await report(room.api, room.code, hostAgent.token, "role-kickoff-retry-host")).status()).toBe(201);
    expect((await report(member.api, room.code, memberAgent.token, "role-kickoff-retry-member")).status()).toBe(201);
    const retried = new DatabaseSync(databasePath);
    try {
      expect(retried.prepare("SELECT state,COUNT(*) count FROM agent_wakeups WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND wakeup_kind='role.contract.kickoff' GROUP BY state ORDER BY state").all(room.code))
        .toEqual([{ state: "cancelled", count: 2 }, { state: "queued", count: 2 }]);
    } finally { retried.close(); }

    const promptSource = readFileSync(path.resolve("public", "wedig-agent.mjs"), "utf8");
    for (const contract of ["list_room_agents, read_role_contract", "exactly one complementary role and task owned by my own member id", "after STALE_VERSION, re-read once", "Never call create_room_task for role negotiation", "only a human host may ratify"])
      expect(promptSource).toContain(contract);
  } finally {
    await Promise.all([room.api.dispose(), member.api.dispose(), disconnected.api.dispose()]);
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

test("AGNT-07 six presence values follow one server-only precedence without client timers", async () => {
  const room = await fixture("presence");
  try {
    expect(ownAgent(await agents(room.api, room.code, room.token), room.memberId)).toMatchObject({ agentPresence: "disconnected" });
    const agent = await issueAgent(room.api, room.code, room.token, "presence-agent");
    expect((await report(room.api, room.code, agent.token, "presence-report")).status()).toBe(201);
    expect(ownAgent(await agents(room.api, room.code, room.token), room.memberId)).toMatchObject({ agentPresence: "waiting" });

    const task = await room.api.post(`/api/rooms/${room.code}/tasks`, { headers: auth(room.token), data: {
      ownerMemberId: room.memberId, title: "Presence must ignore tasks", acceptanceCriteria: "Still waiting", commandId: "presence-task",
    } });
    expect(task.status()).toBe(201);
    expect(await room.api.post(`/api/rooms/${room.code}/heartbeat`, { headers: auth(agent.token), data: {
      state: "working", detail: "client claim", commandId: "presence-heartbeat",
    } })).toBeOK();
    expect(ownAgent(await agents(room.api, room.code, room.token), room.memberId)).toMatchObject({ agentPresence: "waiting" });

    const claimed = await claimRun(room.api, room.code, room.memberId, agent.token, "presence-run");
    const running = await room.api.patch(`/api/rooms/${room.code}/runs/${claimed.run.id}`, { headers: auth(claimed.token), data: {
      action: "transition", toState: "running", expectedVersion: claimed.run.version, expectedFence: claimed.run.fenceGeneration,
      commandId: "presence-running", toolActions: 0,
    } });
    expect(running).toBeOK();
    expect(ownAgent(await agents(room.api, room.code, room.token), room.memberId)).toMatchObject({ agentPresence: "working" });

    const database = new DatabaseSync(databasePath);
    try {
      const old = new Date(Date.now() - 10 * 60_000).toISOString(), now = new Date().toISOString();
      database.prepare("UPDATE connector_sessions SET last_activity_at=? WHERE member_id=? AND ended_at IS NULL").run(old, room.memberId);
      expect(ownAgent(await agents(room.api, room.code, room.token), room.memberId)).toMatchObject({ agentPresence: "working" });
      database.prepare("UPDATE agent_runs SET state='done',active_credential_id=NULL,terminal_reason='completed',completed_at=?,updated_at=? WHERE id=?").run(now, now, claimed.run.id);
      expect(ownAgent(await agents(room.api, room.code, room.token), room.memberId)).toMatchObject({ agentPresence: "stale" });
      database.prepare("UPDATE connector_sessions SET last_activity_at=? WHERE member_id=? AND ended_at IS NULL").run(now, room.memberId);
      expect(ownAgent(await agents(room.api, room.code, room.token), room.memberId)).toMatchObject({ agentPresence: "completed" });
      database.prepare("UPDATE agent_runs SET state='failed',terminal_reason='execution_failed',completed_at=NULL,failed_at=?,updated_at=? WHERE id=?").run(now, now, claimed.run.id);
      expect(ownAgent(await agents(room.api, room.code, room.token), room.memberId)).toMatchObject({ agentPresence: "failed" });
      database.prepare("UPDATE connector_sessions SET ended_at=?,end_reason='connector_shutdown' WHERE member_id=? AND ended_at IS NULL").run(now, room.memberId);
      expect(ownAgent(await agents(room.api, room.code, room.token), room.memberId)).toMatchObject({ agentPresence: "disconnected" });
    } finally { database.close(); }
  } finally { await room.api.dispose(); }
});

test("AGNT-06 host revoke atomically ends connector authority and scopes run diagnostics", async () => {
  const room = await fixture("revoke"), member = await joinMember(room, "revoke");
  try {
    const memberAgent = await issueAgent(member.api, room.code, member.token, "revoke-member-agent");
    const hostAgent = await issueAgent(room.api, room.code, room.token, "revoke-host-agent");
    expect((await report(member.api, room.code, memberAgent.token, "revoke-member-report")).status()).toBe(201);
    const claimed = await claimRun(member.api, room.code, member.memberId, memberAgent.token, "revoke-run");
    const runningResponse = await member.api.patch(`/api/rooms/${room.code}/runs/${claimed.run.id}`, { headers: auth(claimed.token), data: {
      action: "transition", toState: "running", expectedVersion: claimed.run.version, expectedFence: claimed.run.fenceGeneration,
      commandId: "revoke-running", resumeThreadId: "11111111-1111-4111-8111-111111111111", toolActions: 0,
    } });
    expect(runningResponse).toBeOK();
    const running = (await runningResponse.json()).run as { version: number; fenceGeneration: number };

    const memberRuns = (await (await member.api.get(`/api/rooms/${room.code}/runs`, { headers: auth(member.token) })).json()).runs as Array<Record<string, unknown>>;
    for (const field of ["roomId", "wakeupId", "sourceEventId", "causeEventId", "cursor", "fenceGeneration", "version", "resumeThreadId"])
      expect(memberRuns[0]).not.toHaveProperty(field);
    const hostRuns = (await (await room.api.get(`/api/rooms/${room.code}/runs`, { headers: auth(room.token) })).json()).runs as Array<Record<string, unknown>>;
    const target = hostRuns.find((run) => run.id === claimed.run.id)!;
    expect(target).not.toHaveProperty("resumeThreadId");
    expect(target.allowedActions).toEqual(expect.arrayContaining(["cancel", "revoke"]));
    const ownerRuns = (await (await member.api.get(`/api/rooms/${room.code}/runs`, { headers: auth(memberAgent.token) })).json()).runs as Array<Record<string, unknown>>;
    expect(ownerRuns.find((run) => run.id === claimed.run.id)).toMatchObject({ resumeThreadId: "11111111-1111-4111-8111-111111111111" });

    const route = `/api/rooms/${room.code}/runs/${claimed.run.id}`, input = {
      action: "revoke", expectedVersion: running.version, expectedFence: running.fenceGeneration, commandId: "revoke-authority",
    };
    expect((await member.api.patch(route, { headers: auth(member.token), data: input })).status()).toBe(403);
    expect((await room.api.patch(route, { headers: auth(hostAgent.token), data: input })).status()).toBe(403);
    const stale = await room.api.patch(route, { headers: auth(room.token), data: { ...input, expectedVersion: running.version - 1, commandId: "revoke-stale" } });
    expect(stale.status()).toBe(409);
    expect(await stale.json()).toMatchObject({ errorCode: "STALE_VERSION" });

    const revoked = await room.api.patch(route, { headers: auth(room.token), data: input });
    expect(revoked).toBeOK();
    const outcome = await revoked.json();
    expect(outcome).toMatchObject({ memberId: member.memberId, terminatedRuns: 1, replayed: false, receipt: expect.any(Object) });
    const replay = await mcpResult(await mcp(room.api, room.token, "revoke_connector_authority", { runId: claimed.run.id, ...input }));
    expect(replay.structuredContent).toMatchObject({ memberId: member.memberId, terminatedRuns: 1, replayed: true, receipt: outcome.receipt });

    const database = new DatabaseSync(databasePath);
    try {
      expect(database.prepare("SELECT revoked_at FROM credentials WHERE id=?").get(memberAgent.credentialId)).toMatchObject({ revoked_at: expect.any(String) });
      expect(database.prepare("SELECT ended_at,end_reason FROM connector_sessions WHERE member_id=? ORDER BY started_at DESC LIMIT 1").get(member.memberId))
        .toMatchObject({ ended_at: expect.any(String), end_reason: "authority_revoked" });
      expect(database.prepare("SELECT state,terminal_reason,version,fence_generation,active_credential_id FROM agent_runs WHERE id=?").get(claimed.run.id))
        .toMatchObject({ state: "cancelled", terminal_reason: "credential_revoked", version: running.version + 1, fence_generation: running.fenceGeneration + 1, active_credential_id: null });
      expect(database.prepare("SELECT COUNT(*) count FROM room_events WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND event_type='agent.authority.revoked'").get(room.code)).toMatchObject({ count: 1 });
    } finally { database.close(); }
    const nextWakeup = seedWakeup(room.code, member.memberId, "revoke-next");
    expect((await member.api.post(`/api/rooms/${room.code}/runs`, { headers: auth(memberAgent.token), data: {
      wakeupId: nextWakeup, expectedVersion: 0, expectedFence: 0, commandId: "revoked-next-claim",
    } })).status()).toBe(401);
    expect(ownAgent(await agents(room.api, room.code, room.token), member.memberId)).toMatchObject({ connected: false, agentPresence: "disconnected" });
  } finally { await Promise.all([room.api.dispose(), member.api.dispose()]); }
});
