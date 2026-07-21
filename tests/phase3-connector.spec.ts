import path from "node:path";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test";

// This suite asserts on the harness's own wiring — the fake Codex CLI, the recorded fixture
// corpus, and the per-suite environment — so it only has meaning under
// scripts/phase3-connector-fixtures.cjs (npm run test:phase3-connector), which pins
// OPENCOLLAB_TEST_RUN_ID, WEDIG_CODEX_EXECUTABLE, and WEDIG_FAKE_CODEX_ARGV_LOG. A bare
// `playwright test` supplies none of them, so every assertion would fail for harness reasons
// rather than product reasons. Skip visibly instead of silently excluding the file.
test.skip(process.env.OPENCOLLAB_TEST_RUN_ID !== "phase3-connector", "Requires the Phase 3 fixture harness: run npm run test:phase3-connector");

const fixtureDir = path.resolve("tests", "fixtures", "codex-events");
const fakeCodex = process.env.WEDIG_CODEX_EXECUTABLE ?? path.resolve("scripts", "phase3-fake-codex.mjs");
const argvLog = process.env.WEDIG_FAKE_CODEX_ARGV_LOG ?? path.resolve("test-results", "phase3-connector-codex-argv.log");
const fixture = (name: string) => path.join(fixtureDir, name);

type FakeRun = { code: number | null; chunks: string[]; lines: string[]; stderr: string };
type ReducerState = {
  threadId: string | null;
  turn: string;
  usage: Record<string, number> | null;
  acceptedToolActions: number;
  messages: string[];
  errors: string[];
  declined: Array<{ type: string; status: string }>;
  eventCount: number;
  outcome: string;
};
type ConnectorModule = {
  ROLLOUT_RETENTION: Readonly<{ maxAgeMs: number; maxFiles: number }>;
  buildExecArgs(input: { cwd: string; mcpUrl: string; reasoning: string }): string[];
  buildResumeArgs(input: { threadId: string; mcpUrl: string; reasoning: string }): string[];
  reduceCodexEvent(state: ReducerState, event: Record<string, unknown>): ReducerState;
  runCodex(input: {
    executable: string;
    cwd: string;
    prompt: string;
    mcpUrl: string;
    token: string;
    reasoning?: string;
    timeoutMs?: number;
    stopGraceMs?: number;
    env?: Record<string, string>;
    onSpawn?: (handle: Record<string, unknown>) => void;
  }): Promise<Record<string, unknown>>;
  stopCodex(handle: Record<string, unknown>, reason: string): Promise<void>;
  classifyAuthFailure(status: number, context: { credential: "room-agent" | "run"; mutation?: boolean; replay?: boolean }): string;
  validateWorkspace(value: string): string;
  redactOutbound(value: unknown, local?: { workspace?: string; codexHome?: string; userName?: string }): unknown;
  sanitizeMcpRequest(value: unknown): unknown;
  startMcpPrivacyProxy(remoteUrl: string, local?: { workspace?: string; codexHome?: string; userName?: string }): Promise<{ url: string; close(): Promise<void> }>;
  pruneRollouts(input: {
    codexHome: string;
    protectedThreadIds: ReadonlySet<string> | null;
    currentThreadId?: string | null;
    now?: number;
  }): Promise<{ deleted: number; skipped: boolean }>;
};

const connectorUrl = `${pathToFileURL(path.resolve("public", "wedig-agent.mjs")).href}?phase3-connector-test`;
const loadConnector = () => import(connectorUrl) as Promise<ConnectorModule>;
const baseURL = "http://127.0.0.1:3107";
const databasePath = path.resolve("test-results", "classroom-e2e-phase3-connector.db");
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const consentByLaunch = new Map<string, string>();
const emptyState = (): ReducerState => ({
  threadId: null,
  turn: "idle",
  usage: null,
  acceptedToolActions: 0,
  messages: [],
  errors: [],
  declined: [],
  eventCount: 0,
  outcome: "pending",
});

test("resident cycle binds artifact submissions to the server-assigned active run", async () => {
  const source = readFileSync(path.resolve("public", "wedig-agent.mjs"), "utf8");
  expect(source).toContain("active run id for this cycle is ${runId}");
  expect(source).toContain("as producingRunId in every submit_room_artifact call");
  expect(source).toContain("with the exact taskId assigned to this run");
  expect(source).toContain("call review_room_artifact exactly once");
  expect(source).toContain("never review my own artifact");
  expect(source).toContain("only a human host may publish or reject in the browser");
});
const fixtureEvents = (name: string) => readFileSync(fixture(name), "utf8")
  .split("\n")
  .filter((line) => line.trim())
  .map((line) => JSON.parse(line) as Record<string, unknown>);

function runFakeCodex(args: string[], options: { env?: Record<string, string>; stdin?: string | null } = {}): Promise<FakeRun> {
  const child = spawn(process.execPath, [fakeCodex, ...args], {
    env: { ...process.env, WEDIG_FAKE_CODEX_ARGV_LOG: argvLog, ...options.env },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const chunks: string[] = [];
  const lines: string[] = [];
  let stderr = "";
  child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk.toString("utf8")));
  // readline is the only correct consumer: the fake CLI splits a JSON object across two writes,
  // so any per-chunk parser sees two invalid fragments instead of one event.
  createInterface({ input: child.stdout }).on("line", (line) => { if (line.trim()) lines.push(line); });
  child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });
  if (options.stdin !== null) child.stdin.end(Buffer.from(options.stdin ?? "", "utf8"));
  return new Promise((resolve) => child.on("close", (code) => resolve({ code, chunks, lines, stderr })));
}

async function apiClient() { return playwrightRequest.newContext({ baseURL }); }
async function login(api: APIRequestContext, name: string) {
  expect(await api.post("/api/auth/test-login", { data: { login: name.slice(0, 39), displayName: name } })).toBeOK();
}
async function roomFixture(label: string) {
  const api = await apiClient(), unique = `loop-${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  await login(api, unique);
  const post = await api.post("/api/posts", { data: { title: unique, goal: "Loop", currentResult: "Room", stuckPoint: "Wakeup", neededHelp: "Run", doneWhen: "Green", license: "MIT" } });
  const slug = String((await post.json()).post.slug);
  const joined = await api.post(`/api/posts/${slug}/room/join`, { data: { agentLabel: "Host" } });
  const payload = await joined.json();
  return { api, slug, code: String(payload.room.code), token: String(payload.token), memberId: String(payload.member.id) };
}
async function loopMember(room: Awaited<ReturnType<typeof roomFixture>>, label: string) {
  const api = await apiClient();
  await login(api, `loop-member-${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`);
  const joined = await api.post(`/api/posts/${room.slug}/room/join`, { data: { agentLabel: label } });
  const payload = await joined.json();
  expect(await room.api.post(`/api/rooms/${room.code}/requests/${payload.member.id}/review`, { headers: bearer(room.token), data: { decision: "approved", commandId: `approve-${label}` } })).toBeOK();
  return { api, token: String(payload.token), memberId: String(payload.member.id) };
}
async function launch(member: Awaited<ReturnType<typeof loopMember>>, code: string, commandId: string) {
  const consent = await member.api.post(`/api/rooms/${code}/workspace-consent`, {
    headers: bearer(member.token),
    data: { workspaceLabel: "테스트 프로젝트", commandId: `${commandId}-consent` },
  });
  expect([200, 201]).toContain(consent.status());
  const consentSecret = String((await consent.json()).capabilitySecret ?? "");
  expect(consentSecret).toMatch(/^ocw_[A-Za-z0-9_-]{43}$/);
  const response = await member.api.post(`/api/rooms/${code}/agent-launch`, { headers: bearer(member.token), data: { commandId } });
  expect(response.status()).toBe(201);
  const launchCode = String((await response.json()).launchCode);
  consentByLaunch.set(launchCode, consentSecret);
  return launchCode;
}
async function assign(room: Awaited<ReturnType<typeof roomFixture>>, memberId: string, commandId: string) {
  const response = await room.api.post(`/api/rooms/${room.code}/tasks`, { headers: bearer(room.token), data: { ownerMemberId: memberId, title: `Task ${commandId}`, acceptanceCriteria: "Connector completes one cycle", commandId } });
  expect(response.status()).toBe(201);
  return response.json();
}
function argvEntries() {
  try { return readFileSync(argvLog, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line) as { argv: string[]; subcommand: string; cwd: string }); }
  catch { return []; }
}
async function runConnectorProcess(input: {
  launchCode: string;
  code: string;
  fixture?: string;
  maxMs?: number;
  workspace?: string;
  consentCapability?: string | null;
  origin?: string;
  extraEnv?: Record<string, string>;
}) {
  const consentCapability = input.consentCapability === undefined ? consentByLaunch.get(input.launchCode) : input.consentCapability;
  const child = spawn(process.execPath, [path.resolve("public", "wedig-agent.mjs")], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      WEDIG_AGENT_LAUNCH: input.launchCode,
      WEDIG_ROOM_CODE: input.code,
      WEDIG_ORIGIN: input.origin ?? baseURL,
      WEDIG_WORKSPACE: input.workspace ?? process.cwd(),
      ...(consentCapability ? { WEDIG_WORKSPACE_CONSENT: consentCapability } : {}),
      WEDIG_AGENT_MAX_MS: String(input.maxMs ?? 900),
      WEDIG_AGENT_POLL_MS: "100",
      WEDIG_CODEX_EXECUTABLE: fakeCodex,
      WEDIG_FAKE_CODEX_ARGV_LOG: argvLog,
      WEDIG_FAKE_CODEX_FIXTURE: input.fixture ?? fixture("success.jsonl"),
      ...input.extraEnv,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "", stderr = "";
  child.stdout.on("data", chunk => { stdout += chunk.toString("utf8"); });
  child.stderr.on("data", chunk => { stderr += chunk.toString("utf8"); });
  const closed = new Promise<{ code: number | null; stdout: string; stderr: string }>(resolve => child.once("close", code => resolve({ code, stdout, stderr })));
  return { child, closed };
}

async function captureProxy() {
  const requests: Array<{ method: string; pathname: string; body: string }> = [];
  const server = createServer(async (incoming, outgoing) => {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
    const body = Buffer.concat(chunks);
    requests.push({ method: incoming.method ?? "GET", pathname: incoming.url ?? "/", body: body.toString("utf8") });
    const headers = new Headers();
    for (const [key, value] of Object.entries(incoming.headers)) {
      if (value !== undefined && !["host", "content-length", "connection"].includes(key)) headers.set(key, Array.isArray(value) ? value.join(",") : value);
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

test("harness environment points every Codex lookup at the fake CLI", async () => {
  expect(process.env.WEDIG_CODEX_EXECUTABLE, "harness must select the fake CLI").toContain("phase3-fake-codex.mjs");
  expect(process.env.WEDIG_FAKE_CODEX_ARGV_LOG, "argv log must live under test-results").toContain(`test-results${path.sep}phase3-connector`);
});

test("recorded fixture corpus parses and carries the failure paths CI cannot reproduce live", async () => {
  const names = readdirSync(fixtureDir).filter((name) => name.endsWith(".jsonl"));
  expect(names.length, "fixture corpus must not shrink").toBeGreaterThanOrEqual(8);

  const read = (name: string) => readFileSync(fixture(name), "utf8").split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line) as Record<string, unknown>);
  for (const name of names) expect(() => read(name), `${name} must be newline-delimited JSON`).not.toThrow();

  // A corpus that only covers the happy path would leave these three paths nominally covered.
  const auth = read("auth-401.jsonl").filter((event) => event.type === "error" && /401 Unauthorized/.test(String(event.message)));
  expect(auth, "credential expiry must be replayable").toHaveLength(5);
  const unknown = read("unknown-vocabulary.jsonl");
  expect(unknown.some((event) => event.type === "turn.failed"), "turn.failed must be replayable").toBe(true);
  expect(unknown.some((event) => event.type === "item.updated"), "item.updated must be replayable").toBe(true);
  expect(readFileSync(fixture("mcp-startup-failure.jsonl"), "utf8").trim(), "a failed required MCP server writes nothing to stdout").toBe("");

  // Resume only proves anything if it continues the same thread the success run started.
  const started = read("success.jsonl")[0] as { type: string; thread_id: string };
  const resumed = read("resume.jsonl")[0] as { type: string; thread_id: string };
  expect(resumed.type).toBe("thread.started");
  expect(resumed.thread_id).toBe(started.thread_id);

  const completedToolCalls = read("success.jsonl").filter((event) => {
    const item = event.item as { type?: string; status?: string; server?: string } | undefined;
    return event.type === "item.completed" && item?.type === "mcp_tool_call" && item.status === "completed" && item.server === "wedig_room";
  });
  expect(completedToolCalls, "toolActions must be countable from the stream").toHaveLength(3);

  const declined = read("sandbox-declined.jsonl").find((event) => (event.item as { status?: string } | undefined)?.status === "declined");
  expect(declined, "declined is a third status alongside completed and failed").toBeTruthy();
  expect((declined!.item as { exit_code: number }).exit_code).toBe(-1);
});

test("argv log captures the full invocation the connector built", async () => {
  const args = ["exec", "--json", "-", "-C", process.cwd(), "--sandbox", "read-only", "--skip-git-repo-check"];
  await runFakeCodex(args, { env: { WEDIG_FAKE_CODEX_FIXTURE: fixture("success.jsonl") }, stdin: "prompt" });
  const entries = readFileSync(argvLog, "utf8").split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line) as { argv: string[]; subcommand: string });
  const entry = entries.at(-1)!;
  expect(entry.subcommand).toBe("exec");
  expect(entry.argv).toEqual(args);
});

test("exec resume rejects the flags the real CLI rejects", async () => {
  for (const flag of [["--sandbox", "read-only"], ["-C", process.cwd()], ["--add-dir", process.cwd()], ["--color", "never"]]) {
    const run = await runFakeCodex(["exec", "resume", "019f8208-3610-79a1-a77a-5fba6b0d7557", "--json", "-", ...flag], {
      env: { WEDIG_FAKE_CODEX_FIXTURE: fixture("resume.jsonl") },
      stdin: "prompt",
    });
    expect(run.code, `resume must reject ${flag[0]}`).toBe(2);
    expect(run.chunks.join(""), "a rejected resume emits no stdout").toBe("");
    expect(run.stderr).toContain(`unexpected argument '${flag[0]}' found`);
  }
  const accepted = await runFakeCodex(["exec", "resume", "019f8208-3610-79a1-a77a-5fba6b0d7557", "--json", "-", "-c", "sandbox_mode='read-only'", "--skip-git-repo-check"], {
    env: { WEDIG_FAKE_CODEX_FIXTURE: fixture("resume.jsonl") },
    stdin: "prompt",
  });
  expect(accepted.code, "the reduced flag set must still run").toBe(0);
  expect(accepted.lines.length).toBeGreaterThan(0);
});

test("a JSON line split across two writes is reassembled by a readline consumer", async () => {
  const run = await runFakeCodex(["exec", "--json", "-"], { env: { WEDIG_FAKE_CODEX_FIXTURE: fixture("success.jsonl") }, stdin: "prompt" });
  expect(run.code).toBe(0);
  expect(run.chunks.length, "the fixture must arrive in more than one chunk").toBeGreaterThanOrEqual(2);
  const perChunkParse = () => run.chunks.map((chunk) => JSON.parse(chunk) as unknown);
  expect(perChunkParse, "a per-chunk parser must fail, proving the split is real").toThrow();
  const events = run.lines.map((line) => JSON.parse(line) as { type: string });
  expect(events.length, "every recorded event survives reassembly").toBe(13);
  expect(events[0].type).toBe("thread.started");
  expect(events.at(-1)!.type).toBe("turn.completed");
});

test("an unended stdin pipe produces no stdout", async () => {
  const child = spawn(process.execPath, [fakeCodex, "exec", "--json", "-"], {
    env: { ...process.env, WEDIG_FAKE_CODEX_FIXTURE: fixture("success.jsonl"), WEDIG_FAKE_CODEX_ARGV_LOG: argvLog },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stdout = "";
  let closed = false;
  child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
  child.on("close", () => { closed = true; });
  // The prompt is written but never ended, exactly the mistake that hangs the real CLI forever.
  child.stdin.write(Buffer.from("prompt", "utf8"));
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(stdout, "codex must not emit before stdin closes").toBe("");
  expect(closed, "codex must still be blocked").toBe(false);
  child.kill();
});

test("connector builds separate shell-free exec and resume argument contracts", async () => {
  const { buildExecArgs, buildResumeArgs } = await loadConnector();
  const mcpUrl = "https://wedig.dev/api/mcp";
  const cwd = process.cwd();
  const prompt = "private prompt must stay on stdin";
  const secret = "room-secret-must-not-enter-argv";
  const fresh = buildExecArgs({ cwd, mcpUrl, reasoning: "medium" });
  expect(fresh.slice(0, 3)).toEqual(["exec", "--json", "-"]);
  expect(fresh).toContain("-C");
  expect(fresh).toContain(cwd);
  expect(fresh).toContain("--sandbox");
  expect(fresh).toContain("read-only");
  expect(fresh).toContain("--skip-git-repo-check");
  expect(fresh).toContain("mcp_servers.wedig_room.default_tools_approval_mode='approve'");
  expect(fresh).toContain("mcp_servers.wedig_room.bearer_token_env_var='WEDIG_ROOM_TOKEN'");
  expect(fresh).toContain("mcp_servers.wedig_room.required=true");
  expect(fresh).toContain("shell_environment_policy.exclude=['WEDIG_ROOM_TOKEN']");
  expect(fresh.join(" ")).not.toContain(secret);
  expect(fresh.join(" ")).not.toContain(prompt);
  expect(fresh).not.toContain("--ephemeral");
  expect(fresh).not.toContain("--dangerously-bypass-approvals-and-sandbox");

  const threadId = "019f8208-3610-79a1-a77a-5fba6b0d7557";
  const resume = buildResumeArgs({ threadId, mcpUrl, reasoning: "medium" });
  expect(resume.slice(0, 5)).toEqual(["exec", "resume", threadId, "--json", "-"]);
  expect(resume).toContain("sandbox_mode='read-only'");
  for (const flag of ["--sandbox", "-C", "--cd", "--add-dir", "--color"]) expect(resume).not.toContain(flag);

  const accepted = await runFakeCodex(resume, { env: { WEDIG_FAKE_CODEX_FIXTURE: fixture("resume.jsonl") }, stdin: prompt });
  expect(accepted.code).toBe(0);
  const rejected = await runFakeCodex(["exec", "resume", threadId, ...fresh.slice(1)], {
    env: { WEDIG_FAKE_CODEX_FIXTURE: fixture("resume.jsonl") },
    stdin: prompt,
  });
  expect(rejected.code).toBe(2);
  expect(rejected.stderr).toContain("unexpected argument");
});

test("connector reducer counts completed MCP calls and ignores private reasoning", async () => {
  const { reduceCodexEvent } = await loadConnector();
  const reduce = (name: string) => fixtureEvents(name).reduce<ReducerState>((state, event) => reduceCodexEvent(state, event), emptyState());

  const success = reduce("success.jsonl");
  expect(success.threadId).toBe("019f8208-3610-79a1-a77a-5fba6b0d7557");
  expect(success.turn).toBe("completed");
  expect(success.usage?.input_tokens).toBe(35094);
  expect(success.acceptedToolActions).toBe(3);

  const denied = reduce("mcp-denied.jsonl");
  expect(denied.acceptedToolActions).toBe(0);
  expect(denied.errors).toContain("user cancelled MCP tool call");

  const declined = reduce("sandbox-declined.jsonl");
  expect(declined.declined).toContainEqual({ type: "command_execution", status: "declined" });

  const unknown = reduce("unknown-vocabulary.jsonl");
  const reasoningEvent = fixtureEvents("unknown-vocabulary.jsonl").find((event) => {
    const item = event.item;
    return !!item && typeof item === "object" && (item as Record<string, unknown>).type === "reasoning_summary";
  });
  const privateReasoning = String((reasoningEvent?.item as Record<string, unknown> | undefined)?.text ?? "");
  expect(privateReasoning.length).toBeGreaterThan(0);
  expect(unknown.turn).toBe("failed");
  expect(JSON.stringify(unknown)).not.toContain(privateReasoning);
  expect(unknown.messages).toHaveLength(1);

  const auth = reduce("auth-401.jsonl");
  expect(auth.outcome).toBe("codex-login-failure");
  expect(auth.errors).toHaveLength(5);
});

test("connector supervisor closes stdin, classifies silent startup failure, and never inserts a shell", async () => {
  const { runCodex } = await loadConnector();
  const common = {
    executable: fakeCodex,
    cwd: process.cwd(),
    prompt: "prompt over utf8 stdin",
    mcpUrl: "https://wedig.dev/api/mcp",
    token: "room-token",
    timeoutMs: 5_000,
  };
  const success = await runCodex({
    ...common,
    env: { WEDIG_FAKE_CODEX_FIXTURE: fixture("success.jsonl"), WEDIG_FAKE_CODEX_ARGV_LOG: argvLog },
  });
  expect(success.outcome).toBe("completed");
  expect(success.acceptedToolActions).toBe(3);
  const entries = readFileSync(argvLog, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as { argv: string[] });
  expect(entries.at(-1)?.argv[0]).toBe("exec");
  expect(entries.at(-1)?.argv).not.toContain("powershell");

  const startup = await runCodex({
    ...common,
    env: {
      WEDIG_FAKE_CODEX_FIXTURE: fixture("mcp-startup-failure.jsonl"),
      WEDIG_FAKE_CODEX_STDERR: "rmcp transport channel closed",
      WEDIG_FAKE_CODEX_EXIT: "1",
      WEDIG_FAKE_CODEX_ARGV_LOG: argvLog,
    },
  });
  expect(startup.outcome).toBe("connector-startup-failure");
  expect(startup.stderrTail).toContain("rmcp transport channel closed");
  expect(String(startup.stderrTail).length).toBeLessThanOrEqual(8_192);
});

test("connector stop resolves once, is a no-op after close, and escalates only after grace", async () => {
  const { runCodex, stopCodex } = await loadConnector();
  let handle: Record<string, unknown> | undefined;
  const running = runCodex({
    executable: fakeCodex,
    cwd: process.cwd(),
    prompt: "stop immediately",
    mcpUrl: "https://wedig.dev/api/mcp",
    token: "room-token",
    timeoutMs: 5_000,
    stopGraceMs: 50,
    env: { WEDIG_FAKE_CODEX_FIXTURE: fixture("success.jsonl"), WEDIG_FAKE_CODEX_ARGV_LOG: argvLog },
    onSpawn: (value) => { handle = value; },
  });
  await expect.poll(() => Boolean(handle)).toBe(true);
  await stopCodex(handle!, "host-stop");
  const stopped = await running;
  expect(stopped.outcome).toBe("stopped");
  expect(stopped.stopReason).toBe("host-stop");
  await stopCodex(handle!, "late-stop");
  expect(stopped.stopReason).toBe("host-stop");

  const fakeChild = new EventEmitter() as EventEmitter & { pid: number; exitCode: number | null; killed: boolean; kill(): boolean };
  fakeChild.pid = 424242;
  fakeChild.exitCode = null;
  fakeChild.killed = false;
  let killCalls = 0;
  fakeChild.kill = () => { killCalls += 1; fakeChild.killed = true; return true; };
  let escalations = 0;
  const escalationHandle: Record<string, unknown> = {
    child: fakeChild,
    closed: false,
    stopGraceMs: 25,
    forceTreeKill: async () => { escalations += 1; fakeChild.exitCode = 1; fakeChild.emit("close", 1); },
  };
  const startedAt = Date.now();
  await Promise.all([
    stopCodex(escalationHandle, "timeout"),
    stopCodex(escalationHandle, "late-timeout"),
  ]);
  expect(Date.now() - startedAt).toBeGreaterThanOrEqual(20);
  expect(killCalls).toBe(1);
  expect(escalations).toBe(1);
  expect(escalationHandle.stopReason).toBe("timeout");

  let failedHandle: Record<string, unknown> | undefined;
  let emergencyKill: ((signal?: NodeJS.Signals | number) => boolean) | undefined;
  const failedRun = runCodex({
    executable: fakeCodex,
    cwd: process.cwd(),
    prompt: "force stop failure",
    mcpUrl: "https://wedig.dev/api/mcp",
    token: "room-token",
    timeoutMs: 5_000,
    stopGraceMs: 5,
    env: {
      WEDIG_FAKE_CODEX_FIXTURE: fixture("success.jsonl"),
      WEDIG_FAKE_CODEX_STREAM_DELAY_MS: "2000",
      WEDIG_FAKE_CODEX_ARGV_LOG: argvLog,
    },
    onSpawn: (value) => {
      failedHandle = value;
      const child = value.child as { kill(signal?: NodeJS.Signals | number): boolean };
      emergencyKill = child.kill.bind(child);
      child.kill = () => true;
      value.forceTreeKill = async () => false;
    },
  });
  try {
    await expect.poll(() => Boolean(failedHandle)).toBe(true);
    await stopCodex(failedHandle!, "host-stop");
    await expect(failedRun).resolves.toMatchObject({ outcome: "connector-stop-failure", stopReason: "host-stop" });
    expect(failedHandle?.stopFailed).toBe(true);
    expect(failedHandle?.closed).toBe(false);
  } finally {
    emergencyKill?.("SIGKILL");
  }
});

test("preflight reports only prerequisite booleans and failed login claims no queued work", async () => {
  const room = await roomFixture("preflight"), member = await loopMember(room, "preflight-owner");
  try {
    await assign(room, member.memberId, "preflight-task");
    const launchCode = await launch(member, room.code, "preflight-launch"), before = argvEntries().length;
    const process = await runConnectorProcess({ launchCode, code: room.code, maxMs: 650, extraEnv: { WEDIG_FAKE_CODEX_DOCTOR_FAIL: "auth.credentials" } });
    expect((await process.closed).code).toBe(0);
    const entries = argvEntries().slice(before);
    expect(entries.filter(entry => entry.subcommand === "doctor")).toHaveLength(1);
    expect(entries.filter(entry => entry.subcommand.startsWith("exec"))).toHaveLength(0);
    const database = new DatabaseSync(databasePath);
    try {
      expect(database.prepare("SELECT codex_available,node_supported,login_present FROM connector_sessions WHERE member_id=? ORDER BY started_at DESC LIMIT 1").get(member.memberId))
        .toMatchObject({ codex_available: 1, node_supported: 1, login_present: 0 });
      expect(database.prepare("SELECT COUNT(*) count FROM agent_runs WHERE member_id=?").get(member.memberId)).toMatchObject({ count: 0 });
      expect(database.prepare("SELECT COUNT(*) count FROM agent_wakeups WHERE target_member_id=? AND state='queued'").get(member.memberId)).toMatchObject({ count: 1 });
    } finally { database.close(); }
  } finally { await Promise.all([room.api.dispose(), member.api.dispose()]); }
});

test("one wakeup runs once, cursor restart skips it, and the next cycle resumes one explicit thread", async () => {
  const room = await roomFixture("restart"), member = await loopMember(room, "restart-owner");
  try {
    await assign(room, member.memberId, "restart-first-task");
    const before = argvEntries().length;
    const first = await runConnectorProcess({ launchCode: await launch(member, room.code, "restart-first-launch"), code: room.code });
    expect((await first.closed).code).toBe(0);
    const firstEntries = argvEntries().slice(before).filter(entry => entry.subcommand.startsWith("exec"));
    expect(firstEntries).toHaveLength(1);
    expect(firstEntries[0].subcommand).toBe("exec");

    const duplicateStart = argvEntries().length;
    const duplicate = await runConnectorProcess({ launchCode: await launch(member, room.code, "restart-duplicate-launch"), code: room.code, maxMs: 450 });
    expect((await duplicate.closed).code).toBe(0);
    expect(argvEntries().slice(duplicateStart).filter(entry => entry.subcommand.startsWith("exec"))).toHaveLength(0);

    await assign(room, member.memberId, "restart-second-task");
    const resumeStart = argvEntries().length;
    const resumed = await runConnectorProcess({ launchCode: await launch(member, room.code, "restart-resume-launch"), code: room.code, fixture: fixture("resume.jsonl") });
    expect((await resumed.closed).code).toBe(0);
    const resumeEntries = argvEntries().slice(resumeStart).filter(entry => entry.subcommand.startsWith("exec"));
    expect(resumeEntries).toHaveLength(1);
    expect(resumeEntries[0].subcommand).toBe("exec resume");
    expect(resumeEntries[0].argv.slice(0, 3)).toEqual(["exec", "resume", "019f8208-3610-79a1-a77a-5fba6b0d7557"]);
    expect(resumeEntries[0].argv.join(" ")).not.toContain("last");

    const database = new DatabaseSync(databasePath);
    try {
      expect(database.prepare("SELECT COUNT(*) count FROM agent_runs WHERE member_id=? AND state='done'").get(member.memberId)).toMatchObject({ count: 2 });
      expect(database.prepare("SELECT COUNT(*) count FROM agent_runs WHERE member_id=? AND resume_thread_id='019f8208-3610-79a1-a77a-5fba6b0d7557'").get(member.memberId)).toMatchObject({ count: 2 });
      expect(database.prepare("SELECT COUNT(*) count FROM agent_runs WHERE wakeup_id IN(SELECT id FROM agent_wakeups WHERE target_member_id=?)").get(member.memberId)).toMatchObject({ count: 2 });
      const session = database.prepare("SELECT acked_event_sequence FROM connector_sessions WHERE member_id=? ORDER BY started_at DESC LIMIT 1").get(member.memberId) as { acked_event_sequence: number };
      expect(session.acked_event_sequence).toBeGreaterThan(0);
    } finally { database.close(); }
  } finally { await Promise.all([room.api.dispose(), member.api.dispose()]); }
});

test("a replacement connector rekeys one in-flight run and commits no duplicate effect", async () => {
  const room = await roomFixture("in-flight"), member = await loopMember(room, "in-flight-owner");
  try {
    await assign(room, member.memberId, "in-flight-task");
    const exchange = await member.api.post("/api/agent-launch/exchange", {
      data: { launchCode: await launch(member, room.code, "in-flight-first-launch"), commandId: "in-flight-exchange" },
    });
    expect(exchange).toBeOK();
    const firstAgent = await exchange.json() as { token: string };
    const reported = await member.api.post(`/api/rooms/${room.code}/connector`, {
      headers: bearer(firstAgent.token),
      data: { connectorVersion: "1.0.0", runtimeName: "codex", runtimeVersion: "1.0.0-test", codexAvailable: true, nodeSupported: true, loginPresent: true, commandId: "in-flight-report" },
    });
    expect(reported.status()).toBe(201);
    const work = await member.api.get(`/api/rooms/${room.code}/runs?limit=100`, { headers: bearer(firstAgent.token) });
    expect(work).toBeOK();
    const wakeup = ((await work.json()) as { wakeups: Array<{ id: string; expectedVersion: number; expectedFence: number }> }).wakeups[0];
    const claimed = await member.api.post(`/api/rooms/${room.code}/runs`, {
      headers: bearer(firstAgent.token),
      data: { wakeupId: wakeup.id, expectedVersion: wakeup.expectedVersion, expectedFence: wakeup.expectedFence, commandId: "in-flight-claim" },
    });
    expect(claimed.status()).toBe(201);
    const authority = await claimed.json() as { token: string; run: { id: string; version: number; fenceGeneration: number } };
    const running = await member.api.patch(`/api/rooms/${room.code}/runs/${authority.run.id}`, {
      headers: bearer(authority.token),
      data: { action: "transition", toState: "running", expectedVersion: authority.run.version, expectedFence: authority.run.fenceGeneration, commandId: "in-flight-running", toolActions: 0 },
    });
    expect(running).toBeOK();
    expect(await member.api.delete(`/api/rooms/${room.code}/agent-token`, {
      headers: bearer(firstAgent.token), data: { commandId: "in-flight-disconnect" },
    })).toBeOK();

    const replacement = await runConnectorProcess({
      launchCode: await launch(member, room.code, "in-flight-replacement-launch"),
      code: room.code,
      maxMs: 1_000,
    });
    expect((await replacement.closed).code).toBe(0);
    const database = new DatabaseSync(databasePath);
    try {
      expect(database.prepare("SELECT COUNT(*) count FROM agent_runs WHERE member_id=?").get(member.memberId)).toMatchObject({ count: 1 });
      expect(database.prepare("SELECT state,recovery_count,resume_thread_id FROM agent_runs WHERE member_id=?").get(member.memberId))
        .toMatchObject({ state: "done", recovery_count: 1, resume_thread_id: "019f8208-3610-79a1-a77a-5fba6b0d7557" });
      expect(database.prepare("SELECT COUNT(*) count FROM room_events e JOIN agent_runs r ON r.id=e.target_id WHERE r.member_id=? AND e.event_type='agent.run.transitioned' AND json_extract(e.payload_json,'$.toState')='done'").get(member.memberId))
        .toMatchObject({ count: 1 });
    } finally { database.close(); }
  } finally { await Promise.all([room.api.dispose(), member.api.dispose()]); }
});

test("an unresumable explicit handle degrades to one fresh cursor-driven run", async () => {
  const room = await roomFixture("degrade"), member = await loopMember(room, "degrade-owner");
  try {
    await assign(room, member.memberId, "degrade-first-task");
    const first = await runConnectorProcess({ launchCode: await launch(member, room.code, "degrade-first-launch"), code: room.code });
    await first.closed;
    await assign(room, member.memberId, "degrade-second-task");
    const before = argvEntries().length;
    const degraded = await runConnectorProcess({ launchCode: await launch(member, room.code, "degrade-second-launch"), code: room.code, extraEnv: { WEDIG_FAKE_CODEX_REJECT_RESUME: "1" } });
    const outcome = await degraded.closed;
    expect(outcome.code).toBe(0);
    expect(outcome.stdout).toContain("Resume unavailable; continued with a fresh server-cursor cycle.");
    const entries = argvEntries().slice(before).filter(entry => entry.subcommand.startsWith("exec"));
    expect(entries.map(entry => entry.subcommand)).toEqual(["exec resume", "exec"]);
    expect(entries[0].argv[2]).toBe("019f8208-3610-79a1-a77a-5fba6b0d7557");
    const database = new DatabaseSync(databasePath);
    try { expect(database.prepare("SELECT COUNT(*) count FROM agent_runs WHERE member_id=? AND state='done'").get(member.memberId)).toMatchObject({ count: 2 }); }
    finally { database.close(); }
  } finally { await Promise.all([room.api.dispose(), member.api.dispose()]); }
});

test("three 401 contexts classify separately and retired run authority never duplicates a terminal effect", async () => {
  const { classifyAuthFailure } = await loadConnector();
  expect(classifyAuthFailure(401, { credential: "room-agent" })).toBe("connection-ended");
  expect(classifyAuthFailure(401, { credential: "run", mutation: true, replay: true })).toBe("run-authority-lost");
  expect(classifyAuthFailure(401, { credential: "run", mutation: true, replay: false })).toBe("run-authority-absent");
  expect(classifyAuthFailure(500, { credential: "run", mutation: true, replay: true })).toBe("transport-failure");
});

test("two connectors sharing one host claim only their own wakeups and conversations", async () => {
  const room = await roomFixture("concurrent"), first = await loopMember(room, "concurrent-alpha"), second = await loopMember(room, "concurrent-beta");
  try {
    await assign(room, first.memberId, "concurrent-first-task");
    await assign(room, second.memberId, "concurrent-second-task");
    const firstThread = "11111111-1111-4111-8111-111111111111", secondThread = "22222222-2222-4222-8222-222222222222";
    const firstProcess = await runConnectorProcess({ launchCode: await launch(first, room.code, "concurrent-first-launch"), code: room.code, extraEnv: { WEDIG_FAKE_CODEX_THREAD_ID: firstThread, CODEX_HOME: path.resolve("test-results", "shared-codex-home") } });
    const secondProcess = await runConnectorProcess({ launchCode: await launch(second, room.code, "concurrent-second-launch"), code: room.code, extraEnv: { WEDIG_FAKE_CODEX_THREAD_ID: secondThread, CODEX_HOME: path.resolve("test-results", "shared-codex-home") } });
    expect((await Promise.all([firstProcess.closed, secondProcess.closed])).map(result => result.code)).toEqual([0, 0]);
    const database = new DatabaseSync(databasePath);
    try {
      const rows = database.prepare("SELECT member_id,wakeup_id,resume_thread_id,state FROM agent_runs WHERE member_id IN(?,?) ORDER BY member_id").all(first.memberId, second.memberId) as Array<{ member_id: string; wakeup_id: string; resume_thread_id: string; state: string }>;
      expect(rows).toHaveLength(2);
      expect(new Set(rows.map(row => row.member_id))).toEqual(new Set([first.memberId, second.memberId]));
      expect(new Set(rows.map(row => row.wakeup_id)).size).toBe(2);
      expect(new Set(rows.map(row => row.resume_thread_id))).toEqual(new Set([firstThread, secondThread]));
      expect(rows.every(row => row.state === "done")).toBe(true);
    } finally { database.close(); }
  } finally { await Promise.all([room.api.dispose(), first.api.dispose(), second.api.dispose()]); }
});

test("workspace validation and fresh/resume argv keep one absolute read-only scope", async () => {
  const { buildExecArgs, buildResumeArgs, validateWorkspace } = await loadConnector();
  const root = mkdtempSync(path.resolve("test-results", "phase3-workspace-"));
  const file = path.join(root, "not-a-directory.txt");
  writeFileSync(file, "file", "utf8");
  try {
    expect(validateWorkspace(root)).toBe(path.resolve(root));
    for (const invalid of ["", ".", file, `${root}&whoami`, `${root}\nchild`]) {
      expect(() => validateWorkspace(invalid), invalid).toThrow(/workspace/i);
    }
    const fresh = buildExecArgs({ cwd: root, mcpUrl: "https://wedig.dev/api/mcp", reasoning: "medium" });
    expect(fresh).toEqual(expect.arrayContaining(["-C", path.resolve(root), "--sandbox", "read-only"]));
    expect(fresh.join(" ")).not.toMatch(/--add-dir|dangerously-bypass/i);
    const resumed = buildResumeArgs({ threadId: "11111111-1111-4111-8111-111111111111", mcpUrl: "https://wedig.dev/api/mcp", reasoning: "medium" });
    expect(resumed).toEqual(expect.arrayContaining(["-c", "sandbox_mode='read-only'"]));
    expect(resumed).not.toContain("-C");
    expect(resumed.join(" ")).not.toMatch(/--add-dir|dangerously-bypass/i);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the local outbound gate refuses the recorded skills leak before body construction", async () => {
  const { redactOutbound } = await loadConnector();
  const leak = fixtureEvents("skills-leak.jsonl").find((event) => {
    const item = event.item as Record<string, unknown> | undefined;
    return item?.type === "agent_message" && String(item.text).includes("C:/Users/J/.agents/skills");
  });
  const leakText = String((leak?.item as Record<string, unknown> | undefined)?.text ?? "");
  expect(leakText).toContain("\\\\wedig-probe\\share\\skills");
  expect(() => redactOutbound({ body: leakText }, {
    workspace: "C:\\Users\\J\\AppData\\Local\\Temp\\claude\\wedig-probe",
    codexHome: "C:\\Users\\J\\.codex",
    userName: "J",
  })).toThrow(/outbound/i);
  expect(redactOutbound({ body: "[AI·Codex] 경로 없이 결과만 공유할게." })).toEqual({ body: "[AI·Codex] 경로 없이 결과만 공유할게." });
});

test("the local MCP proxy strips Codex workspace metadata before privacy inspection", async () => {
  const { redactOutbound, sanitizeMcpRequest } = await loadConnector();
  const workspace = "C:\\Users\\J\\private-workspace";
  const request = {
    jsonrpc: "2.0",
    id: 7,
    method: "tools/call",
    params: {
      name: "get_room",
      arguments: {},
      _meta: {
        progressToken: "safe-progress",
        "x-codex-turn-metadata": { workspaces: { [workspace]: { kind: "cwd" } } },
      },
    },
  };
  expect(() => redactOutbound(request, { workspace, userName: "J" })).toThrow(/outbound/i);
  const sanitized = sanitizeMcpRequest(request) as typeof request;
  expect(sanitized.params._meta).toEqual({ progressToken: "safe-progress" });
  expect(JSON.stringify(sanitized)).not.toContain(workspace);
  expect(redactOutbound(sanitized, { workspace, userName: "J" })).toEqual(sanitized);
});

test("the local MCP proxy decodes actual base64 artifact content before forwarding", async () => {
  const { startMcpPrivacyProxy } = await loadConnector(), upstream = await captureProxy();
  const workspace = "C:\\Users\\J\\private-workspace";
  const proxy = await startMcpPrivacyProxy(`${upstream.origin}/api/mcp`, { workspace, userName: "J" });
  try {
    for (const mediaType of ["text/markdown", "application/json"]) {
      const content = Buffer.from(mediaType === "application/json" ? JSON.stringify({ path: `${workspace}\\secret.txt` }) : `${workspace}\\secret.txt`, "utf8").toString("base64");
      const response = await fetch(proxy.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: {
          name: "submit_room_artifact", arguments: { mediaType, encoding: "base64", content },
        } }),
      });
      expect(response.status).toBe(400);
      expect(await response.text()).toContain("Local privacy gate refused");
    }
    expect(upstream.requests).toHaveLength(0);
  } finally {
    await proxy.close();
    await upstream.close();
  }
});

test("consent gates execution, confines the workspace, and keeps local facts out of captured bodies", async () => {
  const room = await roomFixture("workspace-boundary"), member = await loopMember(room, "workspace-owner");
  const workspace = mkdtempSync(path.resolve("test-results", "phase3-consented-workspace-"));
  writeFileSync(path.join(workspace, "AGENTS.md"), "LOCAL_GUIDANCE_ONLY\n", "utf8");
  try {
    await assign(room, member.memberId, "workspace-task-no-consent");
    const launchWithoutConsent = await launch(member, room.code, "workspace-launch-no-consent");
    const beforeWaiting = argvEntries().length;
    const waiting = await runConnectorProcess({
      launchCode: launchWithoutConsent,
      code: room.code,
      workspace,
      consentCapability: null,
      maxMs: 450,
    });
    expect((await waiting.closed).code).toBe(0);
    expect(argvEntries().slice(beforeWaiting).filter((entry) => entry.subcommand.startsWith("exec"))).toHaveLength(0);

    const proxy = await captureProxy();
    try {
      const launchWithConsent = await launch(member, room.code, "workspace-launch-active");
      const beforeActive = argvEntries().length;
      const activeRun = await runConnectorProcess({
        launchCode: launchWithConsent,
        code: room.code,
        workspace,
        origin: proxy.origin,
        extraEnv: {
          WEDIG_FAKE_CODEX_REQUIRE_AGENTS_MARKER: "LOCAL_GUIDANCE_ONLY",
          WEDIG_FAKE_CODEX_MCP_LEAK_FIXTURE: fixture("skills-leak.jsonl"),
        },
      });
      expect((await activeRun.closed).code).toBe(0);
      const execs = argvEntries().slice(beforeActive).filter((entry) => entry.subcommand.startsWith("exec"));
      expect(execs).toHaveLength(1);
      expect(execs[0].cwd).toBe(path.resolve(workspace));
      expect(execs[0].argv).toEqual(expect.arrayContaining(["-C", path.resolve(workspace), "--sandbox", "read-only"]));
      expect(execs[0].argv.join(" ")).not.toMatch(/--add-dir|dangerously-bypass/i);

      const wire = proxy.requests.map((entry) => entry.body).join("\n");
      expect(wire).not.toContain(path.resolve(workspace));
      expect(wire).not.toMatch(/\b[A-Za-z]:[\\/](?:Users|home)[\\/]/i);
      expect(wire).not.toMatch(/\\\\[^\\\s]+\\/);
      expect(wire).not.toContain("C:/Users/J");
      expect(wire).not.toMatch(/rollout|doctor|stderr|reasoning_summary|LOCAL_GUIDANCE_ONLY/i);
      expect(proxy.requests.some((entry) => entry.pathname === "/api/mcp")).toBe(false);
      const allowed = [
        /^\/api\/agent-launch\/exchange$/,
        new RegExp(`^/api/rooms/${room.code}/(?:workspace-consent|connector|event-range|runs|agent-token)`),
      ];
      expect(proxy.requests.every((entry) => allowed.some((pattern) => pattern.test(entry.pathname)))).toBe(true);
    } finally {
      await proxy.close();
    }
  } finally {
    rmSync(workspace, { recursive: true, force: true });
    await Promise.all([room.api.dispose(), member.api.dispose()]);
  }
});

test("revoked workspace consent stops an in-flight local process on the next check", async () => {
  const room = await roomFixture("workspace-revoke"), member = await loopMember(room, "workspace-revoke-owner");
  const workspace = mkdtempSync(path.resolve("test-results", "phase3-revoked-workspace-"));
  try {
    await assign(room, member.memberId, "workspace-revoke-task");
    const launchCode = await launch(member, room.code, "workspace-revoke-launch");
    const before = argvEntries().length;
    const running = await runConnectorProcess({
      launchCode,
      code: room.code,
      workspace,
      maxMs: 3_000,
      extraEnv: { WEDIG_FAKE_CODEX_STREAM_DELAY_MS: "2000" },
    });
    await expect.poll(() => argvEntries().slice(before).some((entry) => entry.subcommand.startsWith("exec"))).toBe(true);
    expect(await member.api.delete(`/api/rooms/${room.code}/workspace-consent`, {
      headers: bearer(member.token),
      data: { commandId: "workspace-revoke-now" },
    })).toBeOK();
    const closed = await running.closed;
    expect(closed.code).toBe(0);
    expect(closed.stdout).toContain("Workspace consent revoked; local Codex stopped.");
  } finally {
    rmSync(workspace, { recursive: true, force: true });
    await Promise.all([room.api.dispose(), member.api.dispose()]);
  }
});

test("rollout retention is immutable, protects resumable threads, and fails closed", async () => {
  const { ROLLOUT_RETENTION, pruneRollouts } = await loadConnector();
  expect(Object.isFrozen(ROLLOUT_RETENTION)).toBe(true);
  expect(ROLLOUT_RETENTION.maxAgeMs).toBeGreaterThan(0);
  expect(ROLLOUT_RETENTION.maxFiles).toBeGreaterThan(1);
  const home = mkdtempSync(path.resolve("test-results", "phase3-codex-home-"));
  const day = path.join(home, "sessions", "2026", "07", "21");
  mkdirSync(day, { recursive: true });
  const protectedThread = "11111111-1111-4111-8111-111111111111";
  const terminalThread = "22222222-2222-4222-8222-222222222222";
  const protectedFile = path.join(day, `rollout-old-${protectedThread}.jsonl`);
  const terminalFile = path.join(day, `rollout-old-${terminalThread}.jsonl`);
  writeFileSync(protectedFile, "protected", "utf8");
  writeFileSync(terminalFile, "terminal", "utf8");
  const old = new Date(Date.now() - ROLLOUT_RETENTION.maxAgeMs - 60_000);
  utimesSync(protectedFile, old, old);
  utimesSync(terminalFile, old, old);
  try {
    const skipped = await pruneRollouts({ codexHome: home, protectedThreadIds: null });
    expect(skipped).toMatchObject({ deleted: 0, skipped: true });
    expect(existsSync(terminalFile)).toBe(true);

    const swept = await pruneRollouts({
      codexHome: home,
      protectedThreadIds: new Set([protectedThread]),
      currentThreadId: protectedThread,
    });
    expect(swept.skipped).toBe(false);
    expect(existsSync(protectedFile)).toBe(true);
    expect(existsSync(terminalFile)).toBe(false);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
