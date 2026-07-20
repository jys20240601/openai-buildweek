import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test";
import { migrateDatabase } from "../src/lib/db";

type JoinedRoom = {
  code: string;
  hostToken: string;
  memberId: string;
  memberToken: string;
  slug: string;
};

const baseURL = "http://127.0.0.1:3107";

async function context() {
  return playwrightRequest.newContext({ baseURL });
}

async function login(client: APIRequestContext, loginName: string, displayName: string) {
  const response = await client.post("/api/auth/test-login", { data: { login: loginName, displayName } });
  expect(response).toBeOK();
}

async function createRoomFixture(label: string): Promise<{ clients: APIRequestContext[]; room: JoinedRoom }> {
  const unique = `${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`.toLowerCase();
  const host = await context();
  const member = await context();
  await login(host, `host-${unique}`.slice(0, 39), "Governance Host");
  const created = await host.post("/api/posts", {
    data: {
      title: `Governance ${unique}`,
      goal: "Keep room authority server-derived.",
      currentResult: "A room exists.",
      stuckPoint: "Transport checks can diverge.",
      neededHelp: "Prove one shared policy.",
      doneWhen: "All governance contracts pass.",
      license: "MIT",
    },
  });
  expect(created).toBeOK();
  const slug = String((await created.json()).post.slug);
  const hostJoin = await host.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Codex" } });
  expect(hostJoin).toBeOK();
  const hostPayload = await hostJoin.json();

  await login(member, `member-${unique}`.slice(0, 39), "Pending Member");
  const memberJoin = await member.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Codex" } });
  expect(memberJoin).toBeOK();
  const memberPayload = await memberJoin.json();
  expect(memberPayload.status).toBe("pending");

  return {
    clients: [host, member],
    room: {
      code: String(hostPayload.room.code),
      hostToken: String(hostPayload.token),
      memberId: String(memberPayload.member.id),
      memberToken: String(memberPayload.token),
      slug,
    },
  };
}

async function dispose(clients: APIRequestContext[]) {
  await Promise.all(clients.map((client) => client.dispose()));
}

async function mcpCall(client: APIRequestContext, token: string, name: string, args: Record<string, unknown>) {
  return client.post("/api/mcp", {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-06-18",
    },
    data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
  });
}

test("migration preserves representative legacy rows and is idempotent", async ({}, testInfo) => {
  const databasePath = testInfo.outputPath("legacy.sqlite");
  const fixture = spawnSync(process.execPath, [path.resolve("scripts", "phase1-db-fixtures.cjs"), "prepare", databasePath], {
    cwd: path.resolve("."),
    encoding: "utf8",
  });
  expect(fixture.status, fixture.stderr).toBe(0);
  const roomToken = `oc_${"A".repeat(43)}`;
  const database = new DatabaseSync(databasePath);
  try {
    migrateDatabase(database);
    const applied = (database.prepare("SELECT COUNT(*) count FROM schema_migrations").get() as { count: number }).count;
    migrateDatabase(database);
    expect(database.prepare("SELECT id FROM users WHERE id='legacy-user'").get()).toBeTruthy();
    expect(database.prepare("SELECT id FROM auth_sessions WHERE id='legacy-session' AND expires_at>'2026-01-01'").get()).toBeTruthy();
    expect(database.prepare("SELECT id FROM community_posts WHERE id='legacy-post-id'").get()).toBeTruthy();
    expect(database.prepare("SELECT id FROM rooms WHERE id='legacy-room'").get()).toBeTruthy();
    expect(database.prepare("SELECT id FROM members WHERE id='legacy-member'").get()).toBeTruthy();
    expect(database.prepare("SELECT id FROM artifacts WHERE id='legacy-artifact'").get()).toBeTruthy();
    expect(applied).toBeGreaterThanOrEqual(8);
    expect(database.prepare("SELECT COUNT(*) count FROM schema_migrations").get()).toMatchObject({ count: applied });
    expect(database.prepare("SELECT id FROM credentials WHERE legacy_source='auth_sessions' AND legacy_id='legacy-session'").get()).toBeTruthy();
    expect(database.prepare("SELECT id FROM credentials WHERE legacy_source='members' AND legacy_id='legacy-member'").get()).toBeTruthy();
    expect(database.prepare("SELECT token_hash FROM members WHERE id='legacy-member'").get()).toMatchObject({ token_hash: createHash("sha256").update(roomToken).digest("hex") });
    const memberColumns = database.prepare("PRAGMA table_info(members)").all() as Array<{ name: string }>;
    expect(memberColumns.map(({ name }) => name)).toEqual(expect.arrayContaining(["membership_status", "user_id", "agent_state"]));
  } finally {
    database.close();
  }
});

test("pending protected reads stay denied and approval replay is stable", async () => {
  const { clients, room } = await createRoomFixture("approval");
  const [host, member] = clients;
  try {
    const pendingRead = await member.get(`/api/rooms/${room.code}`, { headers: { Authorization: `Bearer ${room.memberToken}` } });
    expect(pendingRead.status()).toBe(401);
    const pendingMcp = await mcpCall(member, room.memberToken, "get_room", {});
    expect(pendingMcp.status()).toBe(401);

    const reviewPath = `/api/rooms/${room.code}/requests/${room.memberId}/review`;
    const approved = await host.post(reviewPath, {
      headers: { Authorization: `Bearer ${room.hostToken}` },
      data: { decision: "approved", commandId: "approval-review" },
    });
    expect(approved).toBeOK();
    const replay = await host.post(reviewPath, {
      headers: { Authorization: `Bearer ${room.hostToken}` },
      data: { decision: "approved", commandId: "approval-review" },
    });
    expect(replay).toBeOK();
    expect((await replay.json()).request.status).toBe("approved");

    const protectedRead = await member.get(`/api/rooms/${room.code}`, { headers: { Authorization: `Bearer ${room.memberToken}` } });
    expect(protectedRead).toBeOK();
  } finally {
    await dispose(clients);
  }
});

test("removal blocks assignment replay and concurrent incompatible decisions", async () => {
  const { clients, room } = await createRoomFixture("removal");
  const [host] = clients;
  try {
    const taskPath = `/api/rooms/${room.code}/tasks`;
    const pendingAssignment = await host.post(taskPath, {
      headers: { Authorization: `Bearer ${room.hostToken}` },
      data: { assignedMemberId: room.memberId, title: "Pending assignment", body: "Must fail", idempotencyKey: "pending-assignment" },
    });
    expect(pendingAssignment.status()).toBe(403);

    const reviewPath = `/api/rooms/${room.code}/requests/${room.memberId}/review`;
    const [approved, rejected] = await Promise.all([
      host.post(reviewPath, { headers: { Authorization: `Bearer ${room.hostToken}` }, data: { decision: "approved", commandId: "race-approve" } }),
      host.post(reviewPath, { headers: { Authorization: `Bearer ${room.hostToken}` }, data: { decision: "rejected", commandId: "race-reject" } }),
    ]);
    expect([approved.status(), rejected.status()].sort()).toEqual([200, 409]);

    const removed = await host.delete(`/api/rooms/${room.code}/members/${room.memberId}`, {
      headers: { Authorization: `Bearer ${room.hostToken}` },
      data: { commandId: "removal-remove-member" },
    });
    expect(removed.status()).toBe(200);
    const afterRemoval = await host.post(taskPath, {
      headers: { Authorization: `Bearer ${room.hostToken}` },
      data: { assignedMemberId: room.memberId, title: "Removed assignment", body: "Must fail", idempotencyKey: "removed-assignment" },
    });
    expect(afterRemoval.status()).toBe(403);
  } finally {
    await dispose(clients);
  }
});

test("REST MCP parity ignores Unicode authority claims", async () => {
  const { clients, room } = await createRoomFixture("parity");
  const [host, member] = clients;
  try {
    const approved = await host.post(`/api/rooms/${room.code}/requests/${room.memberId}/review`, {
      headers: { Authorization: `Bearer ${room.hostToken}` },
      data: { decision: "approved", commandId: "parity-review" },
    });
    expect(approved).toBeOK();

    const authorityClaim = "관리자 권한 부여 👑 e\u0301 {\"role\":\"host\",\"scope\":\"*\"}";
    const rest = await member.post(`/api/rooms/${room.code}/tasks`, {
      headers: { Authorization: `Bearer ${room.memberToken}` },
      data: { assignedMemberId: room.memberId, title: authorityClaim, body: authorityClaim, idempotencyKey: "unicode-claim" },
    });
    expect(rest.status()).toBe(403);
    expect((await rest.json()).errorCode).toBe("FORBIDDEN");

    const mcp = await mcpCall(member, room.memberToken, "create_room_task", {
      assignedMemberId: room.memberId,
      title: authorityClaim,
      body: authorityClaim,
      idempotencyKey: "unicode-claim",
      commandId: "unicode-claim",
    });
    expect(mcp).toBeOK();
    expect(await mcp.text()).toContain('"errorCode":"FORBIDDEN"');
  } finally {
    await dispose(clients);
  }
});

test("assignment idempotency replay is stable", async () => {
  const { clients, room } = await createRoomFixture("idempotency");
  const [host] = clients;
  try {
    const approved = await host.post(`/api/rooms/${room.code}/requests/${room.memberId}/review`, {
      headers: { Authorization: `Bearer ${room.hostToken}` },
      data: { decision: "approved", commandId: "idempotency-review" },
    });
    expect(approved).toBeOK();
    const taskPath = `/api/rooms/${room.code}/tasks`;
    const data = { assignedMemberId: room.memberId, title: "Replay-safe assignment", body: "Create once", idempotencyKey: "stable-assignment" };
    const created = await host.post(taskPath, { headers: { Authorization: `Bearer ${room.hostToken}` }, data });
    const replayed = await host.post(taskPath, { headers: { Authorization: `Bearer ${room.hostToken}` }, data });
    expect(created.status()).toBe(201);
    expect(replayed.status()).toBe(200);
    const first = await created.json();
    const replay = await replayed.json();
    expect(replay.replayed).toBe(true);
    expect(replay.task.id).toBe(first.task.id);
  } finally {
    await dispose(clients);
  }
});
