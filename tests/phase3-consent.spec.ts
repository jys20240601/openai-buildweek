import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test";

const baseURL = "http://127.0.0.1:3107";
const databasePath = path.resolve("test-results", "classroom-e2e-phase3-consent.db");
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

test.skip(process.env.OPENCOLLAB_TEST_RUN_ID !== "phase3-consent", "Requires the Phase 3 consent harness: run npm run test:phase3-consent");

async function client() { return playwrightRequest.newContext({ baseURL }); }
async function login(api: APIRequestContext, name: string) {
  expect(await api.post("/api/auth/test-login", { data: { login: name.slice(0, 39), displayName: name } })).toBeOK();
}
async function fixture(label: string) {
  const api = await client(), unique = `consent-${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  await login(api, unique);
  const post = await api.post("/api/posts", { data: { title: unique, goal: "Consent", currentResult: "Room", stuckPoint: "Boundary", neededHelp: "Verify", doneWhen: "Green", license: "MIT" } });
  expect(post).toBeOK();
  const slug = String((await post.json()).post.slug);
  const joined = await api.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Codex" } });
  expect(joined).toBeOK();
  const payload = await joined.json();
  return { api, slug, code: String(payload.room.code), token: String(payload.token), memberId: String(payload.member.id) };
}
async function joinMember(room: Awaited<ReturnType<typeof fixture>>, label: string) {
  const api = await client();
  await login(api, `consent-member-${label}-${Date.now().toString(36)}`);
  const joined = await api.post(`/api/posts/${room.slug}/room/join`, { data: { agentLabel: "Claude" } });
  expect(joined).toBeOK();
  const payload = await joined.json();
  expect(await room.api.post(`/api/rooms/${room.code}/requests/${payload.member.id}/review`, { headers: auth(room.token), data: { decision: "approved", commandId: `approve-${label}` } })).toBeOK();
  return { api, token: String(payload.token), memberId: String(payload.member.id) };
}
async function grant(api: APIRequestContext, code: string, token: string, workspaceLabel: string, commandId: string, extra: Record<string, unknown> = {}) {
  return api.post(`/api/rooms/${code}/workspace-consent`, { headers: auth(token), data: { workspaceLabel, commandId, ...extra } });
}
async function readConsent(api: APIRequestContext, code: string, token: string, memberId?: string) {
  const query = memberId ? `?memberId=${encodeURIComponent(memberId)}` : "";
  const response = await api.get(`/api/rooms/${code}/workspace-consent${query}`, { headers: auth(token) });
  expect(response).toBeOK();
  return response.json() as Promise<Record<string, unknown>>;
}
async function issueAgent(api: APIRequestContext, code: string, token: string, commandId: string) {
  const response = await api.post(`/api/rooms/${code}/agent-token`, { headers: auth(token), data: { commandId } });
  expect(response.status()).toBe(201);
  return response.json() as Promise<{ token: string; credentialId: string }>;
}
async function mcpTools(api: APIRequestContext, token: string) {
  const response = await api.post("/api/mcp", { headers: { ...auth(token), Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18" }, data: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} } });
  const data = (await response.text()).split(/\r?\n/).find((line) => line.startsWith("data: "));
  expect(data).toBeTruthy();
  return (JSON.parse(data!.slice(6)).result.tools as Array<{ name: string }>).map((tool) => tool.name);
}

test("AGNT-09 path-shaped input is rejected and no committed surface contains a local path", async () => {
  const room = await fixture("path");
  const canaries = ["C:\\Users\\private\\repo", "\\\\server\\share\\repo", "/home/private/repo"];
  try {
    const rejected = await grant(room.api, room.code, room.token, "safe-label", "path-rejected", { absolutePath: canaries[0], uncPath: canaries[1], homePath: canaries[2] });
    expect(rejected.status()).toBe(400);
    expect(await rejected.json()).toMatchObject({ errorCode: "INVALID_INPUT" });
    const accepted = await grant(room.api, room.code, room.token, "내 프로젝트", "path-grant");
    expect(accepted.status()).toBe(201);
    const body = await accepted.json();
    expect(body).toMatchObject({ consent: { granted: true, workspaceLabel: "내 프로젝트" }, capabilitySecret: expect.stringMatching(/^ocw_/) });

    const database = new DatabaseSync(databasePath);
    try {
      const tables = database.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as Array<{ name: string }>;
      let committed = "";
      for (const { name } of tables) committed += JSON.stringify(database.prepare(`SELECT * FROM "${name.replaceAll('"', '""')}"`).all());
      for (const canary of canaries) expect(committed).not.toContain(canary);
      const event = database.prepare("SELECT payload_json FROM room_events WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND event_type='workspace.consent.granted'").get(room.code) as { payload_json: string };
      expect(JSON.parse(event.payload_json)).toEqual({ labelLength: 6 });
      const audit = JSON.stringify(database.prepare("SELECT * FROM audit_events WHERE room_id=(SELECT id FROM rooms WHERE code=?)").all(room.code));
      expect(audit).not.toContain("내 프로젝트");
    } finally { database.close(); }
  } finally { await room.api.dispose(); }
});

test("workspace label is owner-only and consent is scoped to one room", async () => {
  const room = await fixture("scope"), owner = await joinMember(room, "owner"), observer = await joinMember(room, "observer");
  try {
    expect((await grant(owner.api, room.code, owner.token, "owner-workspace", "scope-grant")).status()).toBe(201);
    expect(await readConsent(owner.api, room.code, owner.token)).toMatchObject({ consent: { granted: true, workspaceLabel: "owner-workspace" } });
    const hostView = await readConsent(room.api, room.code, room.token, owner.memberId);
    expect(hostView.consent).toMatchObject({ granted: true });
    expect(hostView.consent).not.toHaveProperty("workspaceLabel");
    const observerView = await readConsent(observer.api, room.code, observer.token, owner.memberId);
    expect(observerView.consent).toMatchObject({ granted: true });
    expect(observerView.consent).not.toHaveProperty("workspaceLabel");
    expect((await room.api.get(`/api/rooms/${room.code}/workspace-consent`)).status()).toBe(401);

    const secondPost = await owner.api.post("/api/posts", { data: { title: `other-${Date.now()}`, goal: "Other", currentResult: "Room", stuckPoint: "None", neededHelp: "None", doneWhen: "Green", license: "MIT" } });
    const secondSlug = String((await secondPost.json()).post.slug);
    const secondJoin = await owner.api.post(`/api/posts/${secondSlug}/room/join`, { data: { agentLabel: "Claude" } });
    const second = await secondJoin.json();
    expect(await readConsent(owner.api, String(second.room.code), String(second.token))).toMatchObject({ consent: { granted: false } });
  } finally { await Promise.all([room.api.dispose(), owner.api.dispose(), observer.api.dispose()]); }
});

test("consent capability is distinct and AI authorities cannot grant or revoke", async () => {
  const room = await fixture("authority");
  try {
    const granted = await grant(room.api, room.code, room.token, "authority-workspace", "authority-grant");
    expect(granted.status()).toBe(201);
    const capabilitySecret = String((await granted.json()).capabilitySecret);
    expect((await room.api.get(`/api/rooms/${room.code}/connector`, { headers: auth(capabilitySecret) })).status()).toBe(401);

    const agent = await issueAgent(room.api, room.code, room.token, "authority-agent");
    const agentGrant = await grant(room.api, room.code, agent.token, "forbidden", "authority-agent-grant");
    expect(agentGrant.status()).toBe(403);
    expect((await room.api.delete(`/api/rooms/${room.code}/workspace-consent`, { headers: auth(agent.token), data: { commandId: "authority-agent-revoke" } })).status()).toBe(403);
    expect((await mcpTools(room.api, agent.token)).filter((name) => name.includes("consent"))).toEqual([]);

    const database = new DatabaseSync(databasePath);
    let runSecret = "";
    try {
      const roomRow = database.prepare("SELECT id FROM rooms WHERE code=?").get(room.code) as { id: string };
      const credential = await import("../src/lib/credential-store");
      runSecret = credential.issueCredential({ credentialClass: "run", audience: "run:consent-test", roomId: roomRow.id, memberId: room.memberId, purpose: "agent-run", scopes: ["run.execute"], expiresAt: new Date(Date.now() + 60_000).toISOString(), secretPrefix: "ocr_" }, database).secret;
    } finally { database.close(); }
    expect((await grant(room.api, room.code, runSecret, "forbidden", "authority-run-grant")).status()).toBe(401);

    const denialAudit = new DatabaseSync(databasePath);
    try {
      expect(denialAudit.prepare("SELECT COUNT(*) count FROM audit_events WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND action='authorization.denied' AND capability='consent.manage'").get(room.code)).toMatchObject({ count: 2 });
    } finally { denialAudit.close(); }
  } finally { await room.api.dispose(); }
});

test("a second grant leaves one active consent and returns each capability secret once", async () => {
  const room = await fixture("unique");
  try {
    const first = await grant(room.api, room.code, room.token, "first", "unique-first");
    expect(first.status()).toBe(201);
    const firstBody = await first.json();
    const replay = await grant(room.api, room.code, room.token, "first", "unique-first");
    expect(replay.status()).toBe(200);
    const replayBody = await replay.json();
    expect(replayBody.receipt).toEqual(firstBody.receipt);
    expect(replayBody).not.toHaveProperty("capabilitySecret");
    const second = await grant(room.api, room.code, room.token, "second", "unique-second");
    expect(second.status()).toBe(201);
    expect(await readConsent(room.api, room.code, room.token)).toMatchObject({ consent: { granted: true, workspaceLabel: "second" } });

    const database = new DatabaseSync(databasePath);
    try {
      expect(database.prepare("SELECT COUNT(*) count FROM workspace_consents WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND member_id=? AND revoked_at IS NULL").get(room.code, room.memberId)).toMatchObject({ count: 1 });
      expect(database.prepare("SELECT COUNT(*) count FROM workspace_consents wc JOIN credentials c ON c.id=wc.credential_id WHERE wc.room_id=(SELECT id FROM rooms WHERE code=?) AND c.revoked_at IS NOT NULL").get(room.code)).toMatchObject({ count: 1 });
    } finally { database.close(); }
  } finally { await room.api.dispose(); }
});

test("revocation retires consent and active run authority and grant replay cannot revive it", async () => {
  const room = await fixture("revoke"), member = await joinMember(room, "revoke-owner");
  try {
    const granted = await grant(member.api, room.code, member.token, "revoked-workspace", "revoke-grant");
    expect(granted.status()).toBe(201);
    const grantedBody = await granted.json();
    const agent = await issueAgent(member.api, room.code, member.token, "revoke-agent");
    const task = await room.api.post(`/api/rooms/${room.code}/tasks`, { headers: auth(room.token), data: { ownerMemberId: member.memberId, title: "Consent-bound task", acceptanceCriteria: "Stopped on revoke", commandId: "revoke-task" } });
    expect(task.status()).toBe(201);
    const database = new DatabaseSync(databasePath);
    let wakeupId = "";
    try { wakeupId = String((database.prepare("SELECT id FROM agent_wakeups WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND target_member_id=? ORDER BY created_at DESC LIMIT 1").get(room.code, member.memberId) as { id: string }).id); }
    finally { database.close(); }
    const claimed = await member.api.post(`/api/rooms/${room.code}/runs`, { headers: auth(agent.token), data: { wakeupId, expectedVersion: 0, expectedFence: 0, commandId: "revoke-claim" } });
    expect(claimed.status()).toBe(201);
    const claim = await claimed.json();
    expect(await member.api.patch(`/api/rooms/${room.code}/runs/${claim.run.id}`, { headers: auth(claim.token), data: { action: "transition", toState: "running", expectedVersion: 1, expectedFence: 1, commandId: "revoke-start" } })).toBeOK();

    const revoked = await member.api.delete(`/api/rooms/${room.code}/workspace-consent`, { headers: auth(member.token), data: { commandId: "revoke-now" } });
    expect(revoked).toBeOK();
    expect(await revoked.json()).toMatchObject({ terminatedRuns: 1 });
    expect(await readConsent(member.api, room.code, member.token)).toMatchObject({ consent: { granted: false } });
    expect((await member.api.patch(`/api/rooms/${room.code}/runs/${claim.run.id}`, { headers: auth(claim.token), data: { action: "renew", expectedVersion: 2, expectedFence: 1, commandId: "revoke-zombie" } })).status()).toBe(401);
    expect((await member.api.get(`/api/rooms/${room.code}/connector`, { headers: auth(String(grantedBody.capabilitySecret)) })).status()).toBe(401);

    const replay = await grant(member.api, room.code, member.token, "revoked-workspace", "revoke-grant");
    expect(replay.status()).toBe(200);
    expect(await replay.json()).toMatchObject({ consent: { granted: false }, receipt: grantedBody.receipt });
    const finalDb = new DatabaseSync(databasePath);
    try {
      expect(finalDb.prepare("SELECT state,terminal_reason,fence_generation FROM agent_runs WHERE id=?").get(claim.run.id)).toMatchObject({ state: "cancelled", terminal_reason: "host_cancelled", fence_generation: 2 });
      expect(finalDb.prepare("SELECT COUNT(*) count FROM workspace_consents WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND member_id=? AND revoked_at IS NULL").get(room.code, member.memberId)).toMatchObject({ count: 0 });
    } finally { finalDb.close(); }
  } finally { await Promise.all([room.api.dispose(), member.api.dispose()]); }
});
