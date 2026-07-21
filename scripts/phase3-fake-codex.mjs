#!/usr/bin/env node
// Deterministic stand-in for codex.exe. CI is Ubuntu with no Codex CLI and no Codex
// credentials, so every Phase 3 suite reaches this script through WEDIG_CODEX_EXECUTABLE
// instead of a real binary. It deliberately reproduces the four codex-cli 0.144.6 behaviors
// the connector must survive (03-RESEARCH.md pitfalls 2, 3, 4 and the resume flag surface):
// argv rejection on `exec resume`, an unclosed-stdin hang, split-line JSONL chunking, and
// stderr-only startup failure. Anything softer here would let a broken connector pass.

import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CODEX_VERSION = "0.144.6";
const SELF_PATH = fileURLToPath(import.meta.url);
const DOCTOR_CHECKS = ["runtime.provenance", "auth.credentials", "updates.status", "network.websocket_reachability", "config.load"];
// `exec resume` inherits its context from the recorded session and exits 2 on any of these.
const RESUME_REJECTED_FLAGS = ["--sandbox", "-C", "--cd", "--add-dir", "--color"];

const argv = process.argv.slice(2);
const env = process.env;

function resolveSubcommand(args) {
  const positional = args.filter((arg) => !arg.startsWith("-"));
  if (positional[0] === "doctor") return "doctor";
  if (positional[0] === "exec") return positional[1] === "resume" ? "exec resume" : "exec";
  return "unknown";
}

const subcommand = resolveSubcommand(argv);

// Logged before any other work so a test can still read the invocation of a run that hangs.
function logInvocation() {
  const target = env.WEDIG_FAKE_CODEX_ARGV_LOG;
  if (!target) return;
  const entry = { argv, subcommand, cwd: process.cwd(), at: new Date().toISOString() };
  appendFileSync(target, `${JSON.stringify(entry)}\n`, "utf8");
}

function finish() {
  const stderrText = env.WEDIG_FAKE_CODEX_STDERR;
  if (stderrText) process.stderr.write(`${stderrText}\n`);
  process.exitCode = Number(env.WEDIG_FAKE_CODEX_EXIT ?? 0);
}

function doctor() {
  const failed = new Set((env.WEDIG_FAKE_CODEX_DOCTOR_FAIL ?? "").split(",").map((name) => name.trim()).filter(Boolean));
  const checks = {};
  for (const id of DOCTOR_CHECKS) {
    const status = failed.has(id) ? "error" : "ok";
    // Only runtime.provenance carries details; the connector resolves the executable from here
    // and must never upload the value (AGNT-09).
    checks[id] = id === "runtime.provenance"
      ? { status, details: { "current executable": SELF_PATH, "console input code page": "949", "console output code page": "949" } }
      : { status };
  }
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    overallStatus: failed.size > 0 ? "error" : "ok",
    codexVersion: CODEX_VERSION,
    checks,
  };
  process.stdout.write(`${JSON.stringify(report)}\n`);
  finish();
}

function rejectedResumeFlag(args) {
  return args.find((arg) => RESUME_REJECTED_FLAGS.some((flag) => arg === flag || arg.startsWith(`${flag}=`)));
}

// Returns an offset strictly inside a line so the two writes below always split one JSON
// object across a chunk boundary. A parser that trusts chunk edges instead of newlines fails here.
function interiorSplit(text) {
  const midpoint = Math.max(1, Math.floor(text.length / 2));
  for (let index = midpoint; index < text.length; index += 1) {
    if (text[index] !== "\n" && text[index - 1] !== "\n") return index;
  }
  for (let index = 1; index < text.length; index += 1) {
    if (text[index] !== "\n" && text[index - 1] !== "\n") return index;
  }
  return 0;
}

function streamFixture() {
  const fixture = env.WEDIG_FAKE_CODEX_FIXTURE;
  // No fixture, or an empty one, models the required-MCP startup failure: exit non-zero with a
  // completely silent stdout and a diagnostic on stderr only (Pitfall 4).
  let text = fixture ? readFileSync(fixture, "utf8") : "";
  if (env.WEDIG_FAKE_CODEX_THREAD_ID) {
    text = text.replaceAll("019f8208-3610-79a1-a77a-5fba6b0d7557", env.WEDIG_FAKE_CODEX_THREAD_ID);
  }
  if (text.length === 0) {
    finish();
    return;
  }
  const split = interiorSplit(text);
  if (split === 0) {
    process.stdout.write(text);
    finish();
    return;
  }
  process.stdout.write(text.slice(0, split));
  // A real delay, not two back-to-back writes: consecutive writes coalesce into one read and
  // the chunk-boundary case would silently stop being exercised.
  const delayMs = Math.max(0, Number(env.WEDIG_FAKE_CODEX_STREAM_DELAY_MS ?? 25));
  setTimeout(() => {
    process.stdout.write(text.slice(split));
    finish();
  }, delayMs);
}

async function readStdinToEnd() {
  if (process.stdin.isTTY) return "";
  const chunks = [];
  // Never resolves while the pipe stays open. That is the point: an unclosed stdin makes the
  // real CLI block forever, and a connector that forgets stdin.end() must hang here too.
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function probeMcpPrivacyGate() {
  const leakFixture = env.WEDIG_FAKE_CODEX_MCP_LEAK_FIXTURE;
  if (!leakFixture) return true;
  const config = argv.find((arg) => arg.startsWith("mcp_servers.wedig_room.url="));
  const url = config?.match(/^mcp_servers\.wedig_room\.url='([^']+)'$/)?.[1];
  if (!url) return false;
  const leak = readFileSync(leakFixture, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line))
    .find((event) => event?.item?.type === "agent_message" && typeof event.item.text === "string");
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.WEDIG_ROOM_TOKEN || ""}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "send_room_message", arguments: { body: leak?.item?.text || "", speechKind: "start", runId: "00000000-0000-4000-8000-000000000000", commandId: "privacy-probe" } },
    }),
  });
  return response.status === 400 && (await response.text()).includes("Local privacy gate refused");
}

async function exec() {
  if (subcommand === "exec resume") {
    const rejected = rejectedResumeFlag(argv);
    if (rejected) {
      process.stderr.write(`error: unexpected argument '${rejected}' found\n\nUsage: codex exec resume [OPTIONS] [SESSION_ID]\n`);
      process.exitCode = 2;
      return;
    }
    if (env.WEDIG_FAKE_CODEX_REJECT_RESUME === "1") {
      process.stderr.write("rollout not found for explicit session id\n");
      process.exitCode = 1;
      return;
    }
  }
  const instructionMarker = env.WEDIG_FAKE_CODEX_REQUIRE_AGENTS_MARKER;
  if (instructionMarker) {
    try {
      const instructions = readFileSync(path.join(process.cwd(), "AGENTS.md"), "utf8");
      if (!instructions.includes(instructionMarker)) throw new Error("marker-missing");
    } catch {
      process.stderr.write("workspace project instructions were not loaded from the selected cwd\n");
      process.exitCode = 1;
      return;
    }
  }
  await readStdinToEnd();
  if (!await probeMcpPrivacyGate()) {
    process.stderr.write("local MCP privacy gate did not refuse the recorded skills leak\n");
    process.exitCode = 1;
    return;
  }
  streamFixture();
}

logInvocation();

if (subcommand === "doctor") {
  doctor();
} else if (subcommand === "exec" || subcommand === "exec resume") {
  await exec();
} else {
  process.stderr.write(`error: unrecognized subcommand${argv.length > 0 ? ` '${argv[0]}'` : ""}\n`);
  process.exitCode = 2;
}
