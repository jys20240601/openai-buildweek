/**
 * Phase 3 requirement map
 *
 * - AGNT-01: "two independent connectors complete the negotiated room loop" checks both
 *   connector-owned preflight/session rows before either connector can claim work.
 * - AGNT-02/WORK-01: the same test records two bounded role turns, browser-only ratification,
 *   and the two complementary task owners materialized by that ratification.
 * - AGNT-03: the same test starts two OS processes with separate launch capabilities,
 *   workspaces, CODEX_HOME directories, fixtures, argv logs, sessions, claims, and threads.
 * - AGNT-04: "a killed connector recovers..." checks an explicit resume identifier, server
 *   cursor recovery, one rekeyed in-flight run, and a reported fresh-run degradation.
 * - AGNT-05: the full-loop test links four lifecycle speech kinds to each connector run and
 *   proves replay leaves one durable message and one receipt.
 * - AGNT-06: "retired authority..." checks 401 after terminal retirement, host cancellation,
 *   connector-authority revocation, absence of live leases/credentials, and failed next claim.
 * - AGNT-07: the full-loop test observes all six presence values through the server projection.
 * - AGNT-08: the full-loop test checks verified runtime identity from each connector handshake.
 * - AGNT-09: the full-loop test compares each connector's captured request bodies against the
 *   other member's paths, labels, and capabilities; "workspace consent withdrawal..." checks
 *   that revocation cancels the durable run and stops the local process.
 *
 * Structural limitation / required Windows human check
 *
 * Fixture replay cannot prove the installed Windows Codex CLI still (1) admits a mutating WeDig
 * MCP call under the per-server approval mode, (2) accepts the reduced explicit-resume flags,
 * (3) declines an out-of-workspace write while loading workspace instructions, or (4) exposes no
 * injected skills-manifest path or CODEX_HOME value to room chat. Run those four checks with the
 * real logged-in Windows CLI before release; do not infer them from this suite.
 */

import path from "node:path";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createServer, type Server } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { expect, request as playwrightRequest, test, type APIRequestContext, type TestInfo } from "@playwright/test";

test.skip(process.env.OPENCOLLAB_TEST_RUN_ID !== "phase3-backstop", "Requires the Phase 3 backstop harness: run npm run test:phase3-backstop");
test.setTimeout(60_000);

const baseURL = "http://127.0.0.1:3107";
const databasePath = path.resolve("test-results", "classroom-e2e-phase3-backstop.db");
const fakeCodex = process.env.WEDIG_CODEX_EXECUTABLE ?? path.resolve("scripts", "phase3-fake-codex.mjs");
const alphaLog = process.env.WEDIG_FAKE_CODEX_ALPHA_ARGV_LOG ?? path.resolve("test-results", "phase3-backstop-alpha-codex-argv.log");
const betaLog = process.env.WEDIG_FAKE_CODEX_BETA_ARGV_LOG ?? path.resolve("test-results", "phase3-backstop-beta-codex-argv.log");
const successFixture = path.resolve("tests", "fixtures", "codex-events", "success.jsonl");
const resumeFixture = path.resolve("tests", "fixtures", "codex-events", "resume.jsonl");
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

type Room = { api: APIRequestContext; slug: string; code: string; token: string; memberId: string };
type Member = { api: APIRequestContext; token: string; memberId: string; label: string };
type Agent = { token: string; credentialId: string };
type ConnectorProcess = {
  child: ChildProcessWithoutNullStreams;
  closed: Promise<{ code: number | null; stdout: string; stderr: string }>;
};
type CapturedRequest = { method: string; pathname: string; body: string };

async function client() {
  return playwrightRequest.newContext({ baseURL });
}

async function login(api: APIRequestContext, label: string) {
  const loginName = `${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  expect(await api.post("/api/auth/test-login", { data: { login: loginName.slice(0, 39), displayName: label } })).toBeOK();
}

async function roomFixture(label: string): Promise<Room> {
  const api = await client();
  await login(api, `backstop-host-${label}`);
  const post = await api.post("/api/posts", { data: {
    title: `Backstop ${label} ${Date.now().toString(36)}`,
    goal: "Two independent residents complete complementary work",
    currentResult: "Room created",
    stuckPoint: "Need durable proof",
    neededHelp: "Negotiate, run, and submit",
    doneWhen: "Committed evidence is contiguous",
    license: "MIT",
  } });
  expect(post).toBeOK();
  const slug = String((await post.json()).post.slug);
  const joined = await api.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Host observer" } });
  expect(joined).toBeOK();
  const payload = await joined.json();
  return { api, slug, code: String(payload.room.code), token: String(payload.token), memberId: String(payload.member.id) };
}

async function joinMember(room: Room, label: string): Promise<Member> {
  const api = await client();
  await login(api, `backstop-${label}`);
  const joined = await api.post(`/api/posts/${room.slug}/room/join`, { data: { agentLabel: label } });
  expect(joined).toBeOK();
  const payload = await joined.json();
  expect(await room.api.post(`/api/rooms/${room.code}/requests/${payload.member.id}/review`, {
    headers: bearer(room.token),
    data: { decision: "approved", commandId: `approve-${label}` },
  })).toBeOK();
  return { api, token: String(payload.token), memberId: String(payload.member.id), label };
}

async function issueAgent(member: Member, code: string, commandId: string): Promise<Agent> {
  const response = await member.api.post(`/api/rooms/${code}/agent-token`, {
    headers: bearer(member.token),
    data: { commandId },
  });
  expect(response.status()).toBe(201);
  const body = await response.json();
  return { token: String(body.token), credentialId: String(body.credentialId) };
}

async function grantConsent(member: Member, code: string, workspaceLabel: string, commandId: string) {
  const response = await member.api.post(`/api/rooms/${code}/workspace-consent`, {
    headers: bearer(member.token),
    data: { workspaceLabel, commandId },
  });
  expect(response.status()).toBe(201);
  const body = await response.json();
  return String(body.capabilitySecret);
}

async function issueLaunch(member: Member, code: string, commandId: string) {
  const response = await member.api.post(`/api/rooms/${code}/agent-launch`, {
    headers: bearer(member.token),
    data: { commandId },
  });
  expect(response.status()).toBe(201);
  return String((await response.json()).launchCode);
}

async function reportConnector(member: Member, code: string, agentToken: string, commandId: string) {
  const response = await member.api.post(`/api/rooms/${code}/connector`, {
    headers: bearer(agentToken),
    data: {
      connectorVersion: "1.0.0",
      runtimeName: "codex",
      runtimeVersion: "0.144.6",
      codexAvailable: true,
      nodeSupported: true,
      loginPresent: true,
      commandId,
    },
  });
  expect(response.status()).toBe(201);
}

function createWorkspace(testInfo: TestInfo, name: string) {
  const workspace = testInfo.outputPath(name);
  mkdirSync(workspace, { recursive: true });
  writeFileSync(path.join(workspace, "AGENTS.md"), `BACKSTOP_${name.toUpperCase()}\n`, "utf8");
  mkdirSync(path.join(workspace, "codex-home"), { recursive: true });
  return workspace;
}

function startConnector(input: {
  launchCode: string;
  code: string;
  consent: string;
  workspace: string;
  argvLog: string;
  origin?: string;
  fixture?: string;
  threadId?: string;
  maxMs?: number;
  pollMs?: number;
  streamDelayMs?: number;
  extraEnv?: Record<string, string>;
}): ConnectorProcess {
  const child = spawn(process.execPath, [path.resolve("public", "wedig-agent.mjs")], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      WEDIG_AGENT_LAUNCH: input.launchCode,
      WEDIG_ROOM_CODE: input.code,
      WEDIG_ORIGIN: input.origin ?? baseURL,
      WEDIG_WORKSPACE: input.workspace,
      WEDIG_WORKSPACE_CONSENT: input.consent,
      WEDIG_AGENT_MAX_MS: String(input.maxMs ?? 1_200),
      WEDIG_AGENT_POLL_MS: String(input.pollMs ?? 100),
      WEDIG_CODEX_EXECUTABLE: fakeCodex,
      WEDIG_FAKE_CODEX_ARGV_LOG: input.argvLog,
      WEDIG_FAKE_CODEX_FIXTURE: input.fixture ?? successFixture,
      CODEX_HOME: path.join(input.workspace, "codex-home"),
      ...(input.threadId ? { WEDIG_FAKE_CODEX_THREAD_ID: input.threadId } : {}),
      ...(input.streamDelayMs === undefined ? {} : { WEDIG_FAKE_CODEX_STREAM_DELAY_MS: String(input.streamDelayMs) }),
      ...input.extraEnv,
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  child.stdin.end();
  let stdout = "", stderr = "";
  child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
  child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });
  const closed = new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
    child.once("close", (code) => resolve({ code, stdout, stderr }));
  });
  return { child, closed };
}

async function captureProxy() {
  const requests: CapturedRequest[] = [];
  const server: Server = createServer(async (incoming, outgoing) => {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
    const body = Buffer.concat(chunks);
    requests.push({ method: incoming.method ?? "GET", pathname: incoming.url ?? "/", body: body.toString("utf8") });
    const headers = new Headers();
    for (const [key, value] of Object.entries(incoming.headers)) {
      if (value !== undefined && !["host", "content-length", "connection"].includes(key)) {
        headers.set(key, Array.isArray(value) ? value.join(",") : value);
      }
    }
    const response = await fetch(new URL(incoming.url ?? "/", baseURL), {
      method: incoming.method,
      headers,
      body: body.length ? body : undefined,
    });
    outgoing.statusCode = response.status;
    response.headers.forEach((value, key) => {
      if (!["content-encoding", "transfer-encoding", "content-length", "connection"].includes(key)) outgoing.setHeader(key, value);
    });
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("capture proxy did not bind");
  return {
    origin: `http://127.0.0.1:${address.port}`,
    requests,
    close: () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
  };
}

function readArgv(logPath: string) {
  try {
    return readFileSync(logPath, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as { argv: string[]; subcommand: string; cwd: string });
  } catch {
    return [];
  }
}

function withDatabase<T>(read: (database: DatabaseSync) => T): T {
  const database = new DatabaseSync(databasePath);
  try { return read(database); } finally { database.close(); }
}

async function roomAgents(room: Room) {
  const response = await room.api.get(`/api/rooms/${room.code}/connector`, { headers: bearer(room.token) });
  expect(response).toBeOK();
  return (await response.json()).agents as Array<Record<string, unknown>>;
}

async function projectedPresence(room: Room, memberId: string) {
  return String((await roomAgents(room)).find((agent) => agent.memberId === memberId)?.agentPresence ?? "missing");
}

async function createTask(room: Room, memberId: string, commandId: string) {
  const response = await room.api.post(`/api/rooms/${room.code}/tasks`, {
    headers: bearer(room.token),
    data: { ownerMemberId: memberId, title: `Task ${commandId}`, acceptanceCriteria: `Complete ${commandId}`, commandId },
  });
  expect(response.status()).toBe(201);
  return (await response.json()).task as Record<string, unknown>;
}

function latestWakeup(code: string, memberId: string) {
  return withDatabase((database) => database.prepare(`SELECT w.id,w.version,w.fence_generation FROM agent_wakeups w
    WHERE w.room_id=(SELECT id FROM rooms WHERE code=?) AND w.target_member_id=? AND w.state='queued'
    ORDER BY w.created_at DESC,w.id DESC LIMIT 1`).get(code, memberId) as { id: string; version: number; fence_generation: number });
}

async function claimRun(member: Member, code: string, agentToken: string, commandId: string) {
  const wakeup = latestWakeup(code, member.memberId);
  const response = await member.api.post(`/api/rooms/${code}/runs`, {
    headers: bearer(agentToken),
    data: { wakeupId: wakeup.id, expectedVersion: Number(wakeup.version), expectedFence: Number(wakeup.fence_generation), commandId },
  });
  expect(response.status()).toBe(201);
  return response.json() as Promise<{ token: string; run: { id: string; version: number; fenceGeneration: number } }>;
}

async function transitionRun(member: Member, code: string, runToken: string, run: { id: string; version: number; fenceGeneration: number }, toState: string, commandId: string) {
  const response = await member.api.patch(`/api/rooms/${code}/runs/${run.id}`, {
    headers: bearer(runToken),
    data: { action: "transition", toState, expectedVersion: run.version, expectedFence: run.fenceGeneration, commandId, toolActions: 0 },
  });
  expect(response).toBeOK();
  return (await response.json()).run as { id: string; version: number; fenceGeneration: number };
}

async function terminate(process: ConnectorProcess) {
  if (process.child.exitCode === null && process.child.signalCode === null) process.child.kill("SIGTERM");
  return process.closed;
}

test("AGNT-01..09 two independent connectors complete the negotiated room loop", async ({}, testInfo) => {
  const room = await roomFixture("full-loop");
  const alpha = await joinMember(room, "alpha-resident"), beta = await joinMember(room, "beta-resident");
  const alphaWorkspace = createWorkspace(testInfo, "alpha-private-workspace"), betaWorkspace = createWorkspace(testInfo, "beta-private-workspace");
  const alphaLabel = "ALPHA_PRIVATE_WORKSPACE", betaLabel = "BETA_PRIVATE_WORKSPACE";
  const alphaAgent = await issueAgent(alpha, room.code, "full-alpha-agent"), betaAgent = await issueAgent(beta, room.code, "full-beta-agent");
  const firstTurn = await alpha.api.post(`/api/rooms/${room.code}/role-contract`, {
    headers: bearer(alphaAgent.token),
    data: { expectedVersion: 0, commandId: "full-role-alpha", proposals: [{
      ownerMemberId: alpha.memberId, role: "evidence researcher", taskTitle: "Collect evidence", acceptanceCriteria: "Durable evidence exists",
    }] },
  });
  expect(firstTurn.status()).toBe(201);
  expect(await firstTurn.json()).toMatchObject({ contract: { state: "negotiating", turnsUsed: 1, version: 1 } });
  const replayedTurn = await alpha.api.post(`/api/rooms/${room.code}/role-contract`, {
    headers: bearer(alphaAgent.token),
    data: { expectedVersion: 0, commandId: "full-role-alpha", proposals: [{
      ownerMemberId: alpha.memberId, role: "evidence researcher", taskTitle: "Collect evidence", acceptanceCriteria: "Durable evidence exists",
    }] },
  });
  expect(replayedTurn.status()).toBe(200);
  const secondTurn = await beta.api.post(`/api/rooms/${room.code}/role-contract`, {
    headers: bearer(betaAgent.token),
    data: { expectedVersion: 1, commandId: "full-role-beta", proposals: [{
      ownerMemberId: beta.memberId, role: "implementation verifier", taskTitle: "Verify implementation", acceptanceCriteria: "Independent verification exists",
    }] },
  });
  expect(secondTurn).toBeOK();
  const proposed = (await secondTurn.json()).contract as Record<string, unknown>;
  expect(proposed).toMatchObject({ state: "proposed", turnsUsed: 2, version: 2, gaps: [], overlap: false });
  const alphaConsent = await grantConsent(alpha, room.code, alphaLabel, "full-alpha-consent");
  const betaConsent = await grantConsent(beta, room.code, betaLabel, "full-beta-consent");
  const alphaLaunch = await issueLaunch(alpha, room.code, "full-alpha-launch"), betaLaunch = await issueLaunch(beta, room.code, "full-beta-launch");
  const alphaProxy = await captureProxy(), betaProxy = await captureProxy();
  const observed = new Set<string>();
  const processes: ConnectorProcess[] = [];
  try {
    observed.add(await projectedPresence(room, alpha.memberId));
    observed.add(await projectedPresence(room, beta.memberId));
    const alphaProcess = startConnector({
      launchCode: alphaLaunch, code: room.code, consent: alphaConsent, workspace: alphaWorkspace,
      argvLog: alphaLog, origin: alphaProxy.origin, threadId: "11111111-1111-4111-8111-111111111111",
      maxMs: 8_500, pollMs: 2_000, streamDelayMs: 1_500,
    });
    const betaProcess = startConnector({
      launchCode: betaLaunch, code: room.code, consent: betaConsent, workspace: betaWorkspace,
      argvLog: betaLog, origin: betaProxy.origin, threadId: "22222222-2222-4222-8222-222222222222",
      maxMs: 8_500, pollMs: 2_000, streamDelayMs: 1_500,
    });
    processes.push(alphaProcess, betaProcess);

    await expect.poll(async () => `${await projectedPresence(room, alpha.memberId)}|${await projectedPresence(room, beta.memberId)}`, { timeout: 10_000 })
      .toBe("waiting|waiting");
    observed.add("waiting");
    const agentProjection = await roomAgents(room);
    for (const member of [alpha, beta]) {
      const projected = agentProjection.find((agent) => agent.memberId === member.memberId)!;
      expect(projected).toMatchObject({
        connected: true,
        runtimeVerified: true,
        runtime: { name: "codex", version: "0.144.6" },
      });
      expect(projected).not.toHaveProperty("preflight");
    }
    const alphaOwn = await alpha.api.get(`/api/rooms/${room.code}/connector`, { headers: bearer(alpha.token) }).then((response) => response.json());
    expect((alphaOwn.agents as Array<Record<string, unknown>>).find((agent) => agent.memberId === alpha.memberId)).toMatchObject({
      preflight: { codexAvailable: true, nodeSupported: true, loginPresent: true, connectorSupported: true },
    });
    const alphaCycleAgent = await issueAgent(alpha, room.code, "full-alpha-cycle-agent");
    const betaCycleAgent = await issueAgent(beta, room.code, "full-beta-cycle-agent");
    const ratified = await room.api.patch(`/api/rooms/${room.code}/role-contract`, {
      headers: bearer(room.token),
      data: { contractId: proposed.id, decision: "ratify", expectedVersion: 2, commandId: "full-role-ratify" },
    });
    expect(ratified).toBeOK();
    const ratifiedBody = await ratified.json();
    expect(ratifiedBody.contract).toMatchObject({ state: "ratified", version: 3 });
    expect(new Set((ratifiedBody.tasks as Array<{ ownerMemberId: string }>).map((task) => task.ownerMemberId)))
      .toEqual(new Set([alpha.memberId, beta.memberId]));

    await expect.poll(async () => `${await projectedPresence(room, alpha.memberId)}|${await projectedPresence(room, beta.memberId)}`, { timeout: 10_000 })
      .toBe("working|working");
    observed.add("working");
    const activeRuns = withDatabase((database) => database.prepare(`SELECT id,member_id FROM agent_runs
      WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND state='running' ORDER BY member_id`).all(room.code) as Array<{ id: string; member_id: string }>);
    expect(activeRuns).toHaveLength(2);
    const runByMember = new Map(activeRuns.map((run) => [run.member_id, run.id]));
    const tasks = ratifiedBody.tasks as Array<{ id: string; ownerMemberId: string }>;
    for (const [member, agent, prefix] of [[alpha, alphaCycleAgent, "alpha"], [beta, betaCycleAgent, "beta"]] as const) {
      const task = tasks.find((item) => item.ownerMemberId === member.memberId)!;
      const producingRunId = runByMember.get(member.memberId)!;
      const artifact = await member.api.post(`/api/rooms/${room.code}/artifacts`, {
        headers: bearer(agent.token),
        data: { taskId: task.id, producingRunId, fileName: `${prefix}-evidence.md`, mediaType: "text/markdown", encoding: "utf8", content: `# ${prefix}\n\nVerified result.`, idempotencyKey: `full-${prefix}-artifact` },
      });
      expect(artifact.status()).toBe(201);
    }
    const speech = [
      ["start", "시작 굴을 팠어"],
      ["role", "맡은 역할 경계를 확인했어"],
      ["handoff", "검증 결과를 넘겼어"],
      ["terminal", "배정 작업을 마쳤어"],
    ] as const;
    for (const [member, agent, prefix] of [[alpha, alphaCycleAgent, "alpha"], [beta, betaCycleAgent, "beta"]] as const) {
      for (const [kind, body] of speech) {
        const commandId = `full-${prefix}-${kind}`;
        const response = await member.api.post(`/api/rooms/${room.code}/messages`, {
          headers: bearer(agent.token),
          data: { body: `[AI·Codex] ${body}.`, speechKind: kind, runId: runByMember.get(member.memberId), commandId },
        });
        expect(response.status()).toBe(201);
        if (kind === "start") {
          const replay = await member.api.post(`/api/rooms/${room.code}/messages`, {
            headers: bearer(agent.token),
            data: { body: `[AI·Codex] ${body}.`, speechKind: kind, runId: runByMember.get(member.memberId), commandId },
          });
          expect(replay.status()).toBe(200);
          expect(await replay.json()).toMatchObject({ message: { replayed: true } });
        }
      }
    }

    await expect.poll(async () => `${await projectedPresence(room, alpha.memberId)}|${await projectedPresence(room, beta.memberId)}`, { timeout: 10_000 })
      .toBe("completed|completed");
    observed.add("completed");

    const staleAt = new Date(Date.now() - 60_000).toISOString();
    withDatabase((database) => database.prepare("UPDATE connector_sessions SET last_activity_at=? WHERE member_id=? AND ended_at IS NULL").run(staleAt, alpha.memberId));
    expect(await projectedPresence(room, alpha.memberId)).toBe("stale");
    observed.add("stale");
    const now = new Date().toISOString();
    withDatabase((database) => {
      database.prepare("UPDATE connector_sessions SET last_activity_at=? WHERE member_id=? AND ended_at IS NULL").run(now, alpha.memberId);
      database.prepare("UPDATE agent_runs SET state='failed',terminal_reason='execution_failed',failed_at=?,completed_at=NULL,updated_at=? WHERE id=?").run(now, now, runByMember.get(alpha.memberId)!);
    });
    expect(await projectedPresence(room, alpha.memberId)).toBe("failed");
    observed.add("failed");
    withDatabase((database) => database.prepare("UPDATE agent_runs SET state='done',terminal_reason='completed',completed_at=?,failed_at=NULL,updated_at=? WHERE id=?").run(now, now, runByMember.get(alpha.memberId)!));

    const closed = await Promise.all(processes.map((process) => process.closed));
    expect(closed.map((result) => result.code)).toEqual([0, 0]);
    expect(await projectedPresence(room, alpha.memberId)).toBe("disconnected");
    expect(await projectedPresence(room, beta.memberId)).toBe("disconnected");
    observed.add("disconnected");
    expect(observed).toEqual(new Set(["waiting", "working", "stale", "disconnected", "failed", "completed"]));

    withDatabase((database) => {
      const roomId = String((database.prepare("SELECT id FROM rooms WHERE code=?").get(room.code) as { id: string }).id);
      const sessions = database.prepare("SELECT id,member_id,credential_id,runtime_verified,codex_available,node_supported,login_present FROM connector_sessions WHERE room_id=? ORDER BY member_id").all(roomId) as Array<Record<string, string | number>>;
      expect(sessions).toHaveLength(2);
      expect(new Set(sessions.map((row) => String(row.member_id)))).toEqual(new Set([alpha.memberId, beta.memberId]));
      expect(new Set(sessions.map((row) => String(row.credential_id))).size).toBe(2);
      expect(sessions.every((row) => [row.runtime_verified, row.codex_available, row.node_supported, row.login_present].every((value) => Number(value) === 1))).toBe(true);
      const runs = database.prepare(`SELECT r.id,r.member_id,r.wakeup_id,r.claimed_by_credential_id,r.resume_thread_id,r.state,r.terminal_reason,w.wakeup_kind
        FROM agent_runs r JOIN agent_wakeups w ON w.id=r.wakeup_id WHERE r.room_id=? ORDER BY r.member_id,r.created_at,r.id`).all(roomId) as Array<Record<string, string>>;
      expect(runs).toHaveLength(4);
      expect(new Set(runs.map((row) => row.wakeup_id)).size).toBe(4);
      expect(new Set(runs.map((row) => row.claimed_by_credential_id)).size).toBe(2);
      expect(new Set(runs.map((row) => row.claimed_by_credential_id))).toEqual(new Set(sessions.map((row) => String(row.credential_id))));
      expect(new Set(runs.map((row) => row.resume_thread_id))).toEqual(new Set([
        "11111111-1111-4111-8111-111111111111",
        "22222222-2222-4222-8222-222222222222",
      ]));
      expect(runs.filter((row) => row.wakeup_kind === "task.assigned")).toHaveLength(2);
      expect(runs.filter((row) => row.wakeup_kind === "artifact.review_requested")).toHaveLength(2);
      for (const memberId of [alpha.memberId, beta.memberId]) {
        expect(runs.filter((row) => row.member_id === memberId).map((row) => row.wakeup_kind).sort())
          .toEqual(["artifact.review_requested", "task.assigned"]);
      }
      expect(runs.every((row) => row.state === "done" && row.terminal_reason === "completed")).toBe(true);
      expect(database.prepare("SELECT COUNT(*) count FROM tasks WHERE room_id=?").get(roomId)).toMatchObject({ count: 2 });
      expect(database.prepare("SELECT COUNT(*) count FROM artifacts WHERE room_id=?").get(roomId)).toMatchObject({ count: 2 });
      expect(database.prepare("SELECT COUNT(*) count FROM messages WHERE room_id=?").get(roomId)).toMatchObject({ count: 8 });
      expect(database.prepare("SELECT COUNT(*) count FROM role_contract_proposals WHERE room_id=?").get(roomId)).toMatchObject({ count: 2 });
      for (const commandId of [
        "full-role-alpha", "full-role-beta", "full-role-ratify",
        ...["alpha", "beta"].flatMap((prefix) => ["start", "role", "handoff", "terminal"].map((kind) => `full-${prefix}-${kind}`)),
        "full-alpha-artifact", "full-beta-artifact",
      ]) {
        expect(database.prepare("SELECT COUNT(*) count FROM command_receipts WHERE scope_id=? AND command_id=?").get(roomId, commandId), commandId).toMatchObject({ count: 1 });
      }
      for (const run of runs) {
        expect(database.prepare("SELECT COUNT(*) count FROM room_events WHERE room_id=? AND target_id=? AND event_type='agent.run.transitioned' AND json_extract(payload_json,'$.toState')='done'").get(roomId, run.id)).toMatchObject({ count: 1 });
      }
      const sequences = (database.prepare("SELECT sequence FROM room_events WHERE room_id=? ORDER BY sequence").all(roomId) as Array<{ sequence: number }>).map((row) => Number(row.sequence));
      const roomSequence = Number((database.prepare("SELECT event_sequence FROM rooms WHERE id=?").get(roomId) as { event_sequence: number }).event_sequence);
      expect(sequences).toEqual(Array.from({ length: roomSequence }, (_, index) => index + 1));
    });

    const alphaWire = alphaProxy.requests.map((request) => request.body).join("\n");
    const betaWire = betaProxy.requests.map((request) => request.body).join("\n");
    for (const canary of [betaWorkspace, betaLabel, beta.token, betaAgent.token, betaCycleAgent.token, betaLaunch, betaConsent]) expect(alphaWire).not.toContain(canary);
    for (const canary of [alphaWorkspace, alphaLabel, alpha.token, alphaAgent.token, alphaCycleAgent.token, alphaLaunch, alphaConsent]) expect(betaWire).not.toContain(canary);
    for (const wire of [alphaWire, betaWire]) {
      expect(wire).not.toContain(alphaWorkspace);
      expect(wire).not.toContain(betaWorkspace);
      expect(wire).not.toContain(alphaLabel);
      expect(wire).not.toContain(betaLabel);
      expect(wire).not.toMatch(/\b[A-Za-z]:[\\/](?:Users|home)[\\/]/i);
    }
    const alphaExec = readArgv(alphaLog).filter((entry) => entry.subcommand.startsWith("exec") && entry.cwd === path.resolve(alphaWorkspace));
    const betaExec = readArgv(betaLog).filter((entry) => entry.subcommand.startsWith("exec") && entry.cwd === path.resolve(betaWorkspace));
    expect(alphaExec.map((entry) => entry.subcommand)).toEqual(["exec", "exec resume"]);
    expect(betaExec.map((entry) => entry.subcommand)).toEqual(["exec", "exec resume"]);
    expect(alphaExec.every((entry) => entry.cwd === path.resolve(alphaWorkspace))).toBe(true);
    expect(betaExec.every((entry) => entry.cwd === path.resolve(betaWorkspace))).toBe(true);
  } finally {
    await Promise.all(processes.map((process) => terminate(process)));
    await Promise.all([alphaProxy.close(), betaProxy.close()]);
    await Promise.all([room.api.dispose(), alpha.api.dispose(), beta.api.dispose()]);
  }
});

test("AGNT-04 a killed connector recovers the server boundary once and reports resume degradation", async ({}, testInfo) => {
  const room = await roomFixture("restart");
  const member = await joinMember(room, "restart-resident");
  const workspace = createWorkspace(testInfo, "restart-workspace");
  const consent = await grantConsent(member, room.code, "RESTART_WORKSPACE", "restart-consent");
  const processes: ConnectorProcess[] = [];
  const threadId = "33333333-3333-4333-8333-333333333333";
  try {
    await createTask(room, member.memberId, "restart-task-one");
    const first = startConnector({ launchCode: await issueLaunch(member, room.code, "restart-launch-one"), code: room.code, consent, workspace, argvLog: alphaLog, threadId });
    processes.push(first);
    expect((await first.closed).code).toBe(0);
    const firstAck = withDatabase((database) => Number((database.prepare("SELECT acked_event_sequence FROM connector_sessions WHERE member_id=? ORDER BY started_at DESC LIMIT 1").get(member.memberId) as { acked_event_sequence: number }).acked_event_sequence));

    await createTask(room, member.memberId, "restart-task-two");
    const beforeMidLog = readArgv(alphaLog).length;
    const interrupted = startConnector({
      launchCode: await issueLaunch(member, room.code, "restart-launch-interrupted"), code: room.code, consent, workspace, argvLog: alphaLog,
      threadId: "44444444-4444-4444-8444-444444444444", maxMs: 8_000, streamDelayMs: 5_000,
    });
    processes.push(interrupted);
    await expect.poll(() => withDatabase((database) => Number((database.prepare("SELECT COUNT(*) count FROM agent_runs WHERE member_id=? AND state='running'").get(member.memberId) as { count: number }).count)), { timeout: 10_000 }).toBe(1);
    await expect.poll(() => readArgv(alphaLog).slice(beforeMidLog).some((entry) => entry.subcommand === "exec resume"), { timeout: 10_000 }).toBe(true);
    interrupted.child.kill("SIGTERM");
    expect([0, null]).toContain((await interrupted.closed).code);
    const beforeRecovery = withDatabase((database) => ({
      tasks: Number((database.prepare("SELECT COUNT(*) count FROM tasks WHERE room_id=(SELECT id FROM rooms WHERE code=?)").get(room.code) as { count: number }).count),
      messages: Number((database.prepare("SELECT COUNT(*) count FROM messages WHERE room_id=(SELECT id FROM rooms WHERE code=?)").get(room.code) as { count: number }).count),
      artifacts: Number((database.prepare("SELECT COUNT(*) count FROM artifacts WHERE room_id=(SELECT id FROM rooms WHERE code=?)").get(room.code) as { count: number }).count),
      transitions: Number((database.prepare("SELECT COUNT(*) count FROM room_events WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND event_type='task.transitioned'").get(room.code) as { count: number }).count),
      runs: Number((database.prepare("SELECT COUNT(*) count FROM agent_runs WHERE room_id=(SELECT id FROM rooms WHERE code=?)").get(room.code) as { count: number }).count),
    }));
    const recoveryLogStart = readArgv(alphaLog).length;
    const recovered = startConnector({
      launchCode: await issueLaunch(member, room.code, "restart-launch-recovery"), code: room.code, consent, workspace, argvLog: alphaLog,
      fixture: resumeFixture, threadId,
    });
    processes.push(recovered);
    expect((await recovered.closed).code).toBe(0);
    const recoveryExec = readArgv(alphaLog).slice(recoveryLogStart).filter((entry) => entry.subcommand.startsWith("exec"));
    expect(recoveryExec).toHaveLength(1);
    expect(recoveryExec[0].subcommand).toBe("exec resume");
    expect(recoveryExec[0].argv.slice(0, 3)).toEqual(["exec", "resume", threadId]);
    expect(recoveryExec[0].argv).not.toContain("--last");

    withDatabase((database) => {
      const after = {
        tasks: Number((database.prepare("SELECT COUNT(*) count FROM tasks WHERE room_id=(SELECT id FROM rooms WHERE code=?)").get(room.code) as { count: number }).count),
        messages: Number((database.prepare("SELECT COUNT(*) count FROM messages WHERE room_id=(SELECT id FROM rooms WHERE code=?)").get(room.code) as { count: number }).count),
        artifacts: Number((database.prepare("SELECT COUNT(*) count FROM artifacts WHERE room_id=(SELECT id FROM rooms WHERE code=?)").get(room.code) as { count: number }).count),
        transitions: Number((database.prepare("SELECT COUNT(*) count FROM room_events WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND event_type='task.transitioned'").get(room.code) as { count: number }).count),
        runs: Number((database.prepare("SELECT COUNT(*) count FROM agent_runs WHERE room_id=(SELECT id FROM rooms WHERE code=?)").get(room.code) as { count: number }).count),
      };
      expect(after).toEqual(beforeRecovery);
      const runs = database.prepare("SELECT id,state,recovery_count,resume_thread_id FROM agent_runs WHERE member_id=? ORDER BY created_at,id").all(member.memberId) as Array<Record<string, string | number>>;
      expect(runs).toHaveLength(2);
      expect(runs.every((run) => run.state === "done" && run.resume_thread_id === threadId)).toBe(true);
      expect(runs[1].recovery_count).toBe(1);
      expect(database.prepare("SELECT COUNT(*) count FROM room_events WHERE target_id=? AND event_type='agent.run.transitioned' AND json_extract(payload_json,'$.toState')='done'").get(runs[1].id)).toMatchObject({ count: 1 });
      const latestAck = Number((database.prepare("SELECT acked_event_sequence FROM connector_sessions WHERE member_id=? ORDER BY started_at DESC LIMIT 1").get(member.memberId) as { acked_event_sequence: number }).acked_event_sequence);
      expect(latestAck).toBeGreaterThan(firstAck);
    });

    await createTask(room, member.memberId, "restart-task-degraded");
    const degradedLogStart = readArgv(alphaLog).length;
    const degraded = startConnector({
      launchCode: await issueLaunch(member, room.code, "restart-launch-degraded"), code: room.code, consent, workspace, argvLog: alphaLog,
      threadId, extraEnv: { WEDIG_FAKE_CODEX_REJECT_RESUME: "1" },
    });
    processes.push(degraded);
    const degradedResult = await degraded.closed;
    expect(degradedResult.code).toBe(0);
    expect(degradedResult.stdout).toContain("Resume unavailable; continued with a fresh server-cursor cycle.");
    expect(readArgv(alphaLog).slice(degradedLogStart).filter((entry) => entry.subcommand.startsWith("exec")).map((entry) => entry.subcommand))
      .toEqual(["exec resume", "exec"]);
    withDatabase((database) => {
      expect(database.prepare("SELECT COUNT(*) count FROM agent_runs WHERE member_id=? AND state='done'").get(member.memberId)).toMatchObject({ count: 3 });
      expect(database.prepare("SELECT COUNT(*) count FROM agent_wakeups WHERE target_member_id=?").get(member.memberId)).toMatchObject({ count: 3 });
    });
  } finally {
    await Promise.all(processes.map((process) => terminate(process)));
    await Promise.all([room.api.dispose(), member.api.dispose()]);
  }
});

test("AGNT-06 retired authority, host cancellation, and connector revocation fail closed", async ({}, testInfo) => {
  const room = await roomFixture("authority");
  const first = await joinMember(room, "authority-first"), second = await joinMember(room, "authority-second");
  const firstAgent = await issueAgent(first, room.code, "authority-first-agent"), secondAgent = await issueAgent(second, room.code, "authority-second-agent");
  const processes: ConnectorProcess[] = [];
  try {
    await reportConnector(first, room.code, firstAgent.token, "authority-first-report");
    await reportConnector(second, room.code, secondAgent.token, "authority-second-report");
    await createTask(room, first.memberId, "authority-first-task");
    const firstClaim = await claimRun(first, room.code, firstAgent.token, "authority-first-claim");
    const firstRunning = await transitionRun(first, room.code, firstClaim.token, firstClaim.run, "running", "authority-first-running");
    const terminalInput = { action: "transition", toState: "done", expectedVersion: firstRunning.version, expectedFence: firstRunning.fenceGeneration, commandId: "authority-first-terminal", toolActions: 0 };
    const terminal = await first.api.patch(`/api/rooms/${room.code}/runs/${firstClaim.run.id}`, { headers: bearer(firstClaim.token), data: terminalInput });
    expect(terminal).toBeOK();
    expect((await first.api.patch(`/api/rooms/${room.code}/runs/${firstClaim.run.id}`, { headers: bearer(firstClaim.token), data: terminalInput })).status()).toBe(401);

    await createTask(room, second.memberId, "authority-second-task");
    const secondClaim = await claimRun(second, room.code, secondAgent.token, "authority-second-claim");
    const secondRunning = await transitionRun(second, room.code, secondClaim.token, secondClaim.run, "running", "authority-second-running");
    const cancelledResponse = await room.api.patch(`/api/rooms/${room.code}/runs/${secondClaim.run.id}`, {
      headers: bearer(room.token),
      data: { action: "cancel", expectedVersion: secondRunning.version, expectedFence: secondRunning.fenceGeneration, commandId: "authority-host-cancel" },
    });
    expect(cancelledResponse).toBeOK();
    const cancelled = (await cancelledResponse.json()).run as { version: number; fenceGeneration: number };
    const revoked = await room.api.patch(`/api/rooms/${room.code}/runs/${secondClaim.run.id}`, {
      headers: bearer(room.token),
      data: { action: "revoke", expectedVersion: cancelled.version, expectedFence: cancelled.fenceGeneration, commandId: "authority-host-revoke" },
    });
    expect(revoked).toBeOK();
    expect(await revoked.json()).toMatchObject({ memberId: second.memberId, replayed: false });

    await createTask(room, second.memberId, "authority-second-after-revoke");
    const revokedWakeup = latestWakeup(room.code, second.memberId);
    expect((await second.api.post(`/api/rooms/${room.code}/runs`, {
      headers: bearer(secondAgent.token),
      data: { wakeupId: revokedWakeup.id, expectedVersion: Number(revokedWakeup.version), expectedFence: Number(revokedWakeup.fence_generation), commandId: "authority-revoked-next-claim" },
    })).status()).toBe(401);

    const workspace = createWorkspace(testInfo, "authority-reclaim-workspace");
    const consent = await grantConsent(first, room.code, "AUTHORITY_RECLAIM_WORKSPACE", "authority-reclaim-consent");
    await createTask(room, first.memberId, "authority-first-reclaim-task");
    const reclaim = startConnector({ launchCode: await issueLaunch(first, room.code, "authority-reclaim-launch"), code: room.code, consent, workspace, argvLog: alphaLog });
    processes.push(reclaim);
    expect((await reclaim.closed).code).toBe(0);

    withDatabase((database) => {
      expect(database.prepare("SELECT COUNT(*) count FROM command_receipts WHERE scope_id=(SELECT id FROM rooms WHERE code=?) AND command_id='authority-first-terminal'").get(room.code)).toMatchObject({ count: 1 });
      expect(database.prepare("SELECT COUNT(*) count FROM room_events WHERE target_id=? AND event_type='agent.run.transitioned' AND json_extract(payload_json,'$.toState')='done'").get(firstClaim.run.id)).toMatchObject({ count: 1 });
      expect(database.prepare("SELECT state,terminal_reason,active_credential_id FROM agent_runs WHERE id=?").get(secondClaim.run.id)).toMatchObject({ state: "cancelled", terminal_reason: "host_cancelled", active_credential_id: null });
      expect(database.prepare("SELECT revoked_at FROM credentials WHERE id=?").get(secondAgent.credentialId)).toMatchObject({ revoked_at: expect.any(String) });
      expect(database.prepare("SELECT COUNT(*) count FROM connector_sessions WHERE member_id=? AND ended_at IS NULL").get(second.memberId)).toMatchObject({ count: 0 });
      expect(database.prepare("SELECT COUNT(*) count FROM agent_runs WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND state IN('claimed','running','blocked','reviewing')").get(room.code)).toMatchObject({ count: 0 });
      expect(database.prepare("SELECT COUNT(*) count FROM credentials WHERE room_id=(SELECT id FROM rooms WHERE code=?) AND credential_class='run' AND revoked_at IS NULL AND expires_at>?").get(room.code, new Date().toISOString())).toMatchObject({ count: 0 });
      const firstRuns = database.prepare(`SELECT r.state,w.wakeup_kind FROM agent_runs r JOIN agent_wakeups w ON w.id=r.wakeup_id
        WHERE r.member_id=? ORDER BY r.created_at,r.id`).all(first.memberId) as Array<{ state: string; wakeup_kind: string }>;
      expect(firstRuns).toHaveLength(3);
      expect(firstRuns.every((run) => run.state === "done")).toBe(true);
      expect(firstRuns.map((run) => run.wakeup_kind).sort()).toEqual(["role.contract.kickoff", "task.assigned", "task.assigned"]);
    });
  } finally {
    await Promise.all(processes.map((process) => terminate(process)));
    await Promise.all([room.api.dispose(), first.api.dispose(), second.api.dispose()]);
  }
});

test("AGNT-09 workspace consent withdrawal cancels the run and stops the connector", async ({}, testInfo) => {
  const room = await roomFixture("consent-withdrawal"), member = await joinMember(room, "consent-resident");
  const workspace = createWorkspace(testInfo, "consent-withdrawal-workspace");
  const consent = await grantConsent(member, room.code, "CONSENT_WITHDRAWAL_WORKSPACE", "withdraw-consent-grant");
  await createTask(room, member.memberId, "withdraw-active-task");
  const connector = startConnector({
    launchCode: await issueLaunch(member, room.code, "withdraw-launch"), code: room.code, consent, workspace,
    argvLog: betaLog, maxMs: 8_000, pollMs: 100, streamDelayMs: 5_000,
  });
  try {
    await expect.poll(() => withDatabase((database) => Number((database.prepare("SELECT COUNT(*) count FROM agent_runs WHERE member_id=? AND state='running'").get(member.memberId) as { count: number }).count)), { timeout: 10_000 }).toBe(1);
    const revoked = await member.api.delete(`/api/rooms/${room.code}/workspace-consent`, {
      headers: bearer(member.token),
      data: { commandId: "withdraw-consent-now" },
    });
    expect(revoked).toBeOK();
    expect(await revoked.json()).toMatchObject({ terminatedRuns: 1 });
    const closed = await connector.closed;
    expect(closed.code).toBe(0);
    expect(closed.stdout).toContain("Workspace consent revoked; local Codex stopped.");
    withDatabase((database) => {
      expect(database.prepare("SELECT COUNT(*) count FROM workspace_consents WHERE member_id=? AND revoked_at IS NULL").get(member.memberId)).toMatchObject({ count: 0 });
      expect(database.prepare("SELECT state,terminal_reason,active_credential_id FROM agent_runs WHERE member_id=? ORDER BY created_at DESC LIMIT 1").get(member.memberId)).toMatchObject({ state: "cancelled", terminal_reason: "host_cancelled", active_credential_id: null });
      expect(database.prepare("SELECT COUNT(*) count FROM credentials c JOIN agent_runs r ON c.audience='run:'||r.id WHERE r.member_id=? AND c.credential_class='run' AND c.revoked_at IS NULL").get(member.memberId)).toMatchObject({ count: 0 });
    });
  } finally {
    await terminate(connector);
    await Promise.all([room.api.dispose(), member.api.dispose()]);
  }
});
