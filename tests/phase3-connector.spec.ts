import path from "node:path";
import { readFileSync, readdirSync } from "node:fs";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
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
