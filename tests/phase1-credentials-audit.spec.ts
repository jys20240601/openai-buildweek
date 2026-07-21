import { DatabaseSync } from "node:sqlite";
import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test";
import { migrateDatabase } from "../src/lib/db";

type CredentialClass = "browser" | "account-agent" | "room-agent" | "launch" | "run";
type CredentialMetadata = {
  id: string;
  credentialClass: CredentialClass;
  audience: string;
  current?: boolean;
  revokedAt?: string | null;
};
type CredentialModule = {
  issueCredential(input: {
    credentialClass: CredentialClass;
    audience: string;
    subjectUserId?: string;
    roomId?: string;
    memberId?: string;
    purpose: string;
    scopes: string[];
    createdAt: string;
    expiresAt: string;
    secretPrefix?: string;
  }): { credential: CredentialMetadata; secret: string };
  authenticateCredential(secret: string, expected: {
    credentialClass: CredentialClass;
    audience: string;
    subjectUserId?: string;
    roomId?: string;
    memberId?: string;
    purpose: string;
    scopes: string[];
    at: string;
  }): CredentialMetadata | undefined;
  listCredentials(owner: { subjectUserId?: string; roomId?: string; memberId?: string }): CredentialMetadata[];
  revokeCredential(credentialId: string, owner: { subjectUserId?: string; roomId?: string; memberId?: string }, revokedAt: string): boolean;
  revokeCredentials(owner: { subjectUserId?: string; roomId?: string; memberId?: string }, input?: { credentialClass?: CredentialClass }, revokedAt?: string): number;
};
type AuditModule = {
  appendAuditEvent(database: DatabaseSync, input: {
    roomId: string;
    actorMemberId: string;
    actorUserId?: string;
    credentialClass: string;
    capability: string;
    targetType: string;
    targetId: string;
    action: string;
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
    outcome: string;
    requestId: string;
    createdAt: string;
  }): { id: string; replayed: boolean };
  listAuditEvents(roomId: string, input?: { limit?: number; cursor?: string }, database?: DatabaseSync): {
    events: Array<{ id: string; sequence: number; action: string; requestId: string }>;
    nextCursor: string | null;
  };
};

const baseURL = "http://127.0.0.1:3107";
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function context() {
  return playwrightRequest.newContext({ baseURL });
}

async function login(client: APIRequestContext, loginName: string, displayName: string) {
  const response = await client.post("/api/auth/test-login", { data: { login: loginName, displayName } });
  expect(response).toBeOK();
}

async function roomFixture(label: string) {
  const unique = `${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`.toLowerCase();
  const host = await context();
  const member = await context();
  await login(host, `host-${unique}`.slice(0, 39), "Credential Host");
  const post = await host.post("/api/posts", { data: {
    title: `Credential ${unique}`,
    goal: "Keep credentials independently revocable.",
    currentResult: "A room exists.",
    stuckPoint: "Credential classes are coupled.",
    neededHelp: "Prove lifecycle and audit contracts.",
    doneWhen: "Credential and audit tests pass.",
    license: "MIT",
  } });
  expect(post).toBeOK();
  const slug = String((await post.json()).post.slug);
  const hostJoin = await host.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Codex" } });
  expect(hostJoin).toBeOK();
  const hostPayload = await hostJoin.json();
  await login(member, `member-${unique}`.slice(0, 39), "Credential Member");
  const memberJoin = await member.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Codex" } });
  expect(memberJoin).toBeOK();
  const memberPayload = await memberJoin.json();
  return {
    clients: [host, member],
    code: String(hostPayload.room.code),
    hostToken: String(hostPayload.token),
    memberToken: String(memberPayload.token),
    memberId: String(memberPayload.member.id),
  };
}

async function mcpCall(client: APIRequestContext, token: string, name: string, args: Record<string, unknown>) {
  return client.post("/api/mcp", { headers: {
    ...auth(token),
    Accept: "application/json, text/event-stream",
    "MCP-Protocol-Version": "2025-06-18",
  }, data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } } });
}

async function mcpTools(client: APIRequestContext, token: string) {
  const response=await client.post("/api/mcp",{headers:{...auth(token),Accept:"application/json, text/event-stream","MCP-Protocol-Version":"2025-06-18"},data:{jsonrpc:"2.0",id:1,method:"tools/list",params:{}}});
  expect(response).toBeOK();
  return response.text();
}

test("credential classes bind expiry, audience, subject, purpose, and scope with hash-only storage", async ({}, testInfo) => {
  const previousDatabasePath = process.env.OPENCOLLAB_DB_PATH;
  process.env.OPENCOLLAB_DB_PATH = testInfo.outputPath("credentials.sqlite");
  try {
    const modulePath = "../src/lib/" + "credential-store";
    const credentials = await import(modulePath) as CredentialModule;
    const createdAt = "2026-07-20T00:00:00.000Z";
    const expiresAt = "2026-07-20T00:05:00.000Z";
    const issued = credentials.issueCredential({
    credentialClass: "room-agent",
    audience: "room:R1",
    subjectUserId: "U1",
    roomId: "R1",
    memberId: "M1",
    purpose: "resident-agent",
    scopes: ["room.read", "task.write"],
    createdAt,
    expiresAt,
    secretPrefix: "oca_",
  });
  const expected = {
    credentialClass: "room-agent" as const,
    audience: "room:R1",
    subjectUserId: "U1",
    roomId: "R1",
    memberId: "M1",
    purpose: "resident-agent",
    scopes: ["room.read"],
    at: "2026-07-20T00:04:59.999Z",
  };
  expect(credentials.authenticateCredential(issued.secret, expected)?.id).toBe(issued.credential.id);
  expect(credentials.authenticateCredential(issued.secret, { ...expected, at: expiresAt })).toBeUndefined();
  expect(credentials.authenticateCredential(issued.secret, { ...expected, audience: "room:R2" })).toBeUndefined();
  expect(credentials.authenticateCredential(issued.secret, { ...expected, roomId: "R2" })).toBeUndefined();
  expect(credentials.authenticateCredential(issued.secret, { ...expected, memberId: "M2" })).toBeUndefined();
  expect(credentials.authenticateCredential(issued.secret, { ...expected, purpose: "browser" })).toBeUndefined();
  expect(credentials.authenticateCredential(issued.secret, { ...expected, scopes: ["audit.read"] })).toBeUndefined();
  for (const [credentialClass,secretPrefix,purpose,scope] of [
    ["browser","oas_","web-session","account.read"],
    ["account-agent","ocu_","account-agent","draft.write"],
    ["launch","ocl_","resident-agent-launch","launch.exchange"],
    ["run","ocr_","managed-run","run.control"],
  ] as const) credentials.issueCredential({credentialClass,audience:"account",subjectUserId:"U1",purpose,scopes:[scope],createdAt,expiresAt,secretPrefix});
  expect(credentials.listCredentials({subjectUserId:"U1"}).map((item)=>item.credentialClass).sort()).toEqual([
    "account-agent","browser","launch","room-agent","run",
  ]);
  expect(credentials.revokeCredentials({subjectUserId:"U1"},{credentialClass:"launch"},"2026-07-20T00:01:00.000Z")).toBe(1);
  expect(credentials.listCredentials({subjectUserId:"U1"}).filter((item)=>item.revokedAt)).toHaveLength(1);

    const database = new DatabaseSync(process.env.OPENCOLLAB_DB_PATH);
    try {
      const rows = database.prepare("SELECT * FROM credentials").all();
      const stored = JSON.stringify(rows);
      expect(stored).not.toContain(issued.secret);
      expect(stored).not.toContain(issued.secret.slice(4));
      expect(stored).not.toContain("token\"");
    } finally {
      database.close();
    }
  } finally {
    if (previousDatabasePath === undefined) delete process.env.OPENCOLLAB_DB_PATH;
    else process.env.OPENCOLLAB_DB_PATH = previousDatabasePath;
  }
});

test("selected browser and room-agent revocation leaves sibling sessions valid with REST MCP parity", async () => {
  const first = await context();
  const second = await context();
  const unique = `sessions-${Date.now().toString(36)}`;
  try {
    await login(first, unique, "Session Owner");
    await login(second, unique, "Session Owner");
    const listed = await first.get("/api/auth/credentials");
    expect(listed).toBeOK();
    const sessions = (await listed.json()).credentials as Array<CredentialMetadata>;
    expect(sessions.filter((item) => item.credentialClass === "browser")).toHaveLength(2);
    const current = sessions.find((item) => item.current);
    expect(current).toBeTruthy();
    const revoked = await first.delete("/api/auth/credentials", { data: { credentialId: current!.id } });
    expect(revoked.status()).toBe(204);
    expect((await first.get("/api/auth/me")).status()).toBe(401);
    expect((await second.get("/api/auth/me")).status()).toBe(200);
    expect((await second.delete("/api/auth/credentials",{data:{}})).status()).toBe(400);

    const fixture = await roomFixture("room-revoke");
    const [host] = fixture.clients;
    try {
      const one = await host.post(`/api/rooms/${fixture.code}/agent-token`, { headers: auth(fixture.hostToken),data:{commandId:"issue-room-agent-one"} });
      const two = await host.post(`/api/rooms/${fixture.code}/agent-token`, { headers: auth(fixture.hostToken),data:{commandId:"issue-room-agent-two"} });
      expect(one.status()).toBe(201);
      expect(two.status()).toBe(201);
      const firstAgent = String((await one.json()).token);
      const secondAgent = String((await two.json()).token);
      expect(await mcpTools(host,firstAgent)).not.toContain("list_room_credentials");
      expect(await mcpTools(host,firstAgent)).not.toContain("revoke_room_credential");
      const rest = await host.get(`/api/rooms/${fixture.code}/credentials`, { headers: auth(fixture.hostToken) });
      expect(rest).toBeOK();
      const roomCredentials = (await rest.json()).credentials as Array<CredentialMetadata>;
      const agentCredentials = roomCredentials.filter((item) => item.credentialClass === "room-agent");
      expect(agentCredentials).toHaveLength(2);
      const mcpList = await mcpCall(host, fixture.hostToken, "list_room_credentials", {});
      expect(mcpList).toBeOK();
      const listText = await mcpList.text();
      for (const item of agentCredentials) expect(listText).toContain(item.id);
      const mcpRevoke = await mcpCall(host, fixture.hostToken, "revoke_room_credential", { credentialId: agentCredentials[0].id });
      expect(mcpRevoke).toBeOK();
      const statuses = await Promise.all([firstAgent, secondAgent].map((token) => host.get(`/api/rooms/${fixture.code}`, { headers: auth(token) }).then((response) => response.status())));
      expect(statuses.sort()).toEqual([200, 401]);
      expect((await host.get(`/api/rooms/${fixture.code}`, { headers: auth(fixture.hostToken) })).status()).toBe(200);
      const auditResponse=await host.get(`/api/rooms/${fixture.code}/audit?limit=100`,{headers:auth(fixture.hostToken)});
      expect(auditResponse).toBeOK();
      const auditActions=((await auditResponse.json()).events as Array<{action:string}>).map((event)=>event.action);
      expect(auditActions.filter((action)=>action==="credential.issued")).toHaveLength(2);
      expect(auditActions.filter((action)=>action==="credential.revoked")).toHaveLength(1);
    } finally {
      await Promise.all(fixture.clients.map((client) => client.dispose()));
    }
    const accountAgentResponse=await second.post("/api/auth/agent-token");
    expect(accountAgentResponse.status()).toBe(201);
    const accountAgent=String((await accountAgentResponse.json()).token);
    expect(await mcpTools(second,accountAgent)).not.toContain("list_account_credentials");
    expect(await mcpTools(second,accountAgent)).not.toContain("revoke_account_credential");
    expect((await second.delete("/api/auth/credentials",{data:{all:true}})).status()).toBe(204);
    expect((await second.get("/api/auth/me")).status()).toBe(401);
  } finally {
    await first.dispose();
    await second.dispose();
  }
});

test("room-agent credential REST access returns audited 403 responses without mutation", async () => {
  const fixture = await roomFixture("room-agent-credential-denial");
  const [host] = fixture.clients;
  try {
    const issued = await Promise.all([
      host.post(`/api/rooms/${fixture.code}/agent-token`, { headers: auth(fixture.hostToken),data:{commandId:"issue-denied-agent-one"} }),
      host.post(`/api/rooms/${fixture.code}/agent-token`, { headers: auth(fixture.hostToken),data:{commandId:"issue-denied-agent-two"} }),
    ]);
    expect(issued.map((response) => response.status())).toEqual([201, 201]);
    const agents = await Promise.all(issued.map((response) => response.json() as Promise<{ token: string; credentialId: string }>));
    const requestId = `direct-credential-${Date.now()}`;
    const deniedGet = await host.get(`/api/rooms/${fixture.code}/credentials`, {
      headers: { ...auth(agents[0].token), "x-request-id": `${requestId}-get` },
    });
    expect(deniedGet.status()).toBe(403);
    expect(await deniedGet.json()).toEqual({ error: "Forbidden", errorCode: "FORBIDDEN" });
    const deniedDelete = await host.delete(`/api/rooms/${fixture.code}/credentials`, {
      headers: { ...auth(agents[0].token), "x-request-id": `${requestId}-delete` },
      data: { credentialId: agents[1].credentialId,commandId:`${requestId}-delete-command` },
    });
    expect(deniedDelete.status()).toBe(403);
    expect(await deniedDelete.json()).toEqual({ error: "Forbidden", errorCode: "FORBIDDEN" });

    const listed = await host.get(`/api/rooms/${fixture.code}/credentials`, { headers: auth(fixture.hostToken) });
    expect(listed).toBeOK();
    const credentials = (await listed.json()).credentials as Array<CredentialMetadata>;
    expect(credentials.filter((credential) => credential.credentialClass === "room-agent" && !credential.revokedAt)).toHaveLength(2);
    expect(await Promise.all(agents.map(({ token }) => host.get(`/api/rooms/${fixture.code}`, { headers: auth(token) }).then((response) => response.status())))).toEqual([200, 200]);

    const audit = await host.get(`/api/rooms/${fixture.code}/audit?limit=100`, { headers: auth(fixture.hostToken) });
    expect(audit).toBeOK();
    const events = (await audit.json()).events as Array<{
      action: string;
      capability: string;
      credentialClass: string;
      targetType: string;
      outcome: string;
      requestId: string;
    }>;
    expect(events.filter((event) => event.action === "credential.revoked")).toHaveLength(0);
    expect(events.filter((event) => event.action === "authorization.denied")).toEqual(expect.arrayContaining([
      expect.objectContaining({ capability: "credential.manage", credentialClass: "room-agent", targetType: "room", outcome: "denied", requestId: `${requestId}-get` }),
      expect.objectContaining({ capability: "credential.manage", credentialClass: "room-agent", targetType: "room", outcome: "denied", requestId: `${requestId}-delete` }),
    ]));
  } finally {
    await Promise.all(fixture.clients.map((client) => client.dispose()));
  }
});

test("artifact review commands append independent exact-revision evidence and replay receipts", async () => {
  const fixture = await roomFixture("artifact-review");
  const [host, reviewer] = fixture.clients;
  try {
    const approvedJoin = await host.post(`/api/rooms/${fixture.code}/requests/${fixture.memberId}/review`, {
      headers: auth(fixture.hostToken),
      data: { decision: "approved", commandId: "approve-independent-reviewer" },
    });
    expect(approvedJoin).toBeOK();
    const submitted = await host.post(`/api/rooms/${fixture.code}/artifacts`, {
      headers: auth(fixture.hostToken),
      data: { fileName: "review-ledger.md", mediaType: "text/markdown", encoding: "utf8", content: "review ledger", idempotencyKey: "artifact-review-ledger" },
    });
    expect(submitted.status()).toBe(201);
    const artifactId = String((await submitted.json()).artifact.id);
    const review = (decision: "approved" | "revision_requested" | "dissent", commandId: string) => reviewer.post(`/api/rooms/${fixture.code}/artifacts/${artifactId}/review`, {
      headers: auth(fixture.memberToken),
      data: { decision, expectedVersion: 1, commandId, evidenceNote: `${decision}-for-r1`, evidenceRefs: [] },
    });

    expect(await review("approved", "first-approval").then((response) => response.json())).toMatchObject({
      review: { artifactId, decision: "approved", artifactVersion: 1, independent: true },
      replayed: false,
    });
    expect(await review("revision_requested", "revision-request").then((response) => response.json())).toMatchObject({
      review: { artifactId, decision: "revision_requested", artifactVersion: 1, independent: true },
      replayed: false,
    });
    const concurrent = await Promise.all([review("dissent", "final-dissent"), review("dissent", "final-dissent")]);
    expect(concurrent.map((response) => response.status())).toEqual([200, 200]);
    const receipts = await Promise.all(concurrent.map((response) => response.json()));
    expect(receipts.map((receipt) => receipt.replayed).sort()).toEqual([false, true]);
    expect(receipts).toEqual(expect.arrayContaining([
      expect.objectContaining({ review: expect.objectContaining({ decision: "dissent", artifactVersion: 1, independent: true }) }),
    ]));
    expect(await review("approved", "final-dissent").then((response) => response.status())).toBe(409);

    const snapshot = await host.get(`/api/rooms/${fixture.code}`, { headers: auth(fixture.hostToken) }).then((response) => response.json());
    const artifact = snapshot.room.artifacts.find((candidate: { id: string }) => candidate.id === artifactId);
    expect(artifact).toMatchObject({ status: "pending_review", version: 1 });
    expect(artifact.reviews.map((entry: { decision: string; artifactVersion: number; independent: boolean }) => [entry.decision, entry.artifactVersion, entry.independent])).toEqual([
      ["approved", 1, true], ["revision_requested", 1, true], ["dissent", 1, true],
    ]);
    const audit = await host.get(`/api/rooms/${fixture.code}/audit?limit=100`, { headers: auth(fixture.hostToken) }).then((response) => response.json());
    const reviews = (audit.events as Array<{ action: string; targetId: string; after: { decision: string }; sequence: number }>)
      .filter((event) => event.action === "artifact.review.recorded" && event.targetId === artifactId)
      .sort((left, right) => left.sequence - right.sequence);
    expect(reviews.map((event) => event.after.decision)).toEqual(["approved", "revision_requested", "dissent"]);
  } finally {
    await Promise.all(fixture.clients.map((client) => client.dispose()));
  }
});

test("mention assignment bulk commands roll back mixed targets and replay without duplicates", async () => {
  const fixture = await roomFixture("mention-atomic");
  const [host] = fixture.clients;
  try {
    const initial = await host.get(`/api/rooms/${fixture.code}`, { headers: auth(fixture.hostToken) }).then((response) => response.json());
    const hostId = String(initial.room.me.id);
    const body = "@전체 원자 배정";
    const commandId = "atomic-mention-retry";
    const request = (assignments: Array<{ ownerMemberId: string; title: string; acceptanceCriteria: string }>) => host.post(`/api/rooms/${fixture.code}/mention-assignments`, {
      headers: auth(fixture.hostToken), data: { body, commandId, assignments },
    });
    const valid = { ownerMemberId: hostId, title: "원자 작업", acceptanceCriteria: "한 번만 만들어진다." };
    expect(await request([valid, { ...valid, ownerMemberId: fixture.memberId, title: "승인 전 대상" }]).then((response) => response.status())).toBe(403);
    const afterFailure = await host.get(`/api/rooms/${fixture.code}`, { headers: auth(fixture.hostToken) }).then((response) => response.json());
    expect(afterFailure.room.messages).toHaveLength(0);
    expect(afterFailure.room.tasks).toHaveLength(0);

    const created = await request([valid]);
    expect(created.status()).toBe(201);
    expect(await created.json()).toMatchObject({ replayed: false, tasks: [{ title: "원자 작업" }] });
    const replay = await request([valid]);
    expect(replay.status()).toBe(200);
    expect(await replay.json()).toMatchObject({ replayed: true, tasks: [{ title: "원자 작업" }] });
    const final = await host.get(`/api/rooms/${fixture.code}`, { headers: auth(fixture.hostToken) }).then((response) => response.json());
    expect(final.room.messages.filter((message: { body: string }) => message.body === body)).toHaveLength(1);
    expect(final.room.tasks.filter((task: { title: string }) => task.title === "원자 작업")).toHaveLength(1);
  } finally {
    await Promise.all(fixture.clients.map((client) => client.dispose()));
  }
});

test("append-only audit deduplicates replay and paginates tied timestamps stably", async ({}, testInfo) => {
  const database = new DatabaseSync(testInfo.outputPath("audit.sqlite"));
  try {
    migrateDatabase(database);
    const modulePath = "../src/lib/" + "audit-store";
    const audit = await import(modulePath) as AuditModule;
    const base = {
      roomId: "room-audit",
      actorMemberId: "member-host",
      actorUserId: "user-host",
      credentialClass: "browser",
      capability: "task.create",
      targetType: "task",
      before: { status: "absent" },
      after: { status: "assigned", token: "secret-token-canary", body: "prompt-body-canary" },
      outcome: "success",
      createdAt: "2026-07-20T00:00:00.000Z",
    };
    database.exec("BEGIN IMMEDIATE");
    const first = audit.appendAuditEvent(database, { ...base, targetId: "task-1", action: "task.created", requestId: "request-1" });
    const replay = audit.appendAuditEvent(database, { ...base, targetId: "task-1", action: "task.created", requestId: "request-1" });
    const second = audit.appendAuditEvent(database, { ...base, targetId: "task-2", action: "task.created", requestId: "request-2" });
    database.exec("COMMIT");
    expect(replay).toMatchObject({ id: first.id, replayed: true });
    const page = audit.listAuditEvents("room-audit", { limit: 1 }, database);
    expect(page.events.map((event) => event.id)).toEqual([second.id]);
    const next = audit.listAuditEvents("room-audit", { limit: 1, cursor: page.nextCursor! }, database);
    expect(next.events.map((event) => event.id)).toEqual([first.id]);
    expect(page.events[0].sequence).toBeGreaterThan(next.events[0].sequence);
    const serialized = JSON.stringify([page, next]);
    expect(serialized).not.toContain("secret-token-canary");
    expect(serialized).not.toContain("prompt-body-canary");
    const protections = database.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='audit_events'").all();
    expect(protections).toHaveLength(2);
    expect(() => database.prepare("UPDATE audit_events SET action='tampered' WHERE id=?").run(first.id)).toThrow();
    expect(() => database.prepare("DELETE FROM audit_events WHERE id=?").run(first.id)).toThrow();
  } finally {
    try { database.exec("ROLLBACK"); } catch {}
    database.close();
  }
});

test("host-only room audit is redacted, causally ordered, and replay-safe across REST and MCP", async () => {
  const fixture = await roomFixture("audit-api");
  const [host, member] = fixture.clients;
  try {
    const review = await host.post(`/api/rooms/${fixture.code}/requests/${fixture.memberId}/review`, {
      headers: auth(fixture.hostToken), data: { decision: "approved",commandId:"approve-audit-member" },
    });
    expect(review).toBeOK();
    const task = {
      assignedMemberId: fixture.memberId,
      title: "Audit-safe assignment",
      body: "secret-token-canary prompt-body-canary reasoning-canary",
      idempotencyKey: "audit-task-replay",
    };
    const runControl=await member.post(`/api/rooms/${fixture.code}/heartbeat`,{headers:auth(fixture.memberToken),data:{state:"working",detail:"reasoning-canary",commandId:"audit-heartbeat"}});
    expect(runControl).toBeOK();
    const created = await host.post(`/api/rooms/${fixture.code}/tasks`, { headers: auth(fixture.hostToken), data: task });
    const replay = await host.post(`/api/rooms/${fixture.code}/tasks`, { headers: auth(fixture.hostToken), data: task });
    expect(created.status()).toBe(201);
    expect(replay.status()).toBe(200);

    const denied = await member.get(`/api/rooms/${fixture.code}/audit`, { headers: auth(fixture.memberToken) });
    expect(denied.status()).toBe(403);
    const firstPage = await host.get(`/api/rooms/${fixture.code}/audit?limit=1`, { headers: auth(fixture.hostToken) });
    expect(firstPage).toBeOK();
    const firstPayload = await firstPage.json();
    expect(firstPayload.events).toHaveLength(1);
    expect(firstPayload.nextCursor).toBeTruthy();
    const secondPage = await host.get(`/api/rooms/${fixture.code}/audit?limit=20&cursor=${encodeURIComponent(firstPayload.nextCursor)}`, { headers: auth(fixture.hostToken) });
    expect(secondPage).toBeOK();
    const events = [...firstPayload.events, ...(await secondPage.json()).events] as Array<{ id: string; sequence: number; action: string; targetId: string }>;
    expect(new Set(events.map((event) => event.id)).size).toBe(events.length);
    expect(events.filter((event) => event.action === "task.created")).toHaveLength(1);
    expect(events.filter((event) => event.action === "run.state-changed")).toHaveLength(1);
    const approval = events.find((event) => event.action === "membership.approved");
    const assignment = events.find((event) => event.action === "task.created");
    expect(approval).toBeTruthy();
    expect(assignment).toBeTruthy();
    expect(assignment!.sequence).toBeGreaterThan(approval!.sequence);
    const serialized = JSON.stringify(events);
    for (const canary of ["secret-token-canary", "prompt-body-canary", "reasoning-canary"]) expect(serialized).not.toContain(canary);

    const mcp = await mcpCall(host, fixture.hostToken, "list_room_audit", { limit: 20 });
    expect(mcp).toBeOK();
    const mcpText = await mcp.text();
    expect(mcpText).toContain(assignment!.id);
    expect(mcpText).not.toContain("prompt-body-canary");
  } finally {
    await Promise.all(fixture.clients.map((client) => client.dispose()));
  }
});
