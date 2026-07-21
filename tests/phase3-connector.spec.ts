import path from "node:path";
import { readFileSync, readdirSync } from "node:fs";
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";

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
};

const connectorUrl = `${pathToFileURL(path.resolve("public", "wedig-agent.mjs")).href}?phase3-connector-test`;
const loadConnector = () => import(connectorUrl) as Promise<ConnectorModule>;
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
