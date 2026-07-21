import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

const STDERR_LIMIT = 8_192;
const DEFAULT_STOP_GRACE_MS = 1_500;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let cachedExecutable = null;

function mcpConfigArgs(mcpUrl, reasoning) {
  return [
    "-c", `model_reasoning_effort='${reasoning}'`,
    "-c", `mcp_servers.wedig_room.url='${mcpUrl}'`,
    "-c", "mcp_servers.wedig_room.bearer_token_env_var='WEDIG_ROOM_TOKEN'",
    "-c", "mcp_servers.wedig_room.required=true",
    "-c", "mcp_servers.wedig_room.default_tools_approval_mode='approve'",
    "-c", "shell_environment_policy.exclude=['WEDIG_ROOM_TOKEN']",
  ];
}

export function buildExecArgs({ cwd, mcpUrl, reasoning = "medium" }) {
  return [
    "exec", "--json", "-",
    "-C", cwd,
    "--sandbox", "read-only",
    "--skip-git-repo-check",
    "--color", "never",
    ...mcpConfigArgs(mcpUrl, reasoning),
  ];
}

export function buildResumeArgs({ threadId, mcpUrl, reasoning = "medium" }) {
  return [
    "exec", "resume", threadId, "--json", "-",
    "--skip-git-repo-check",
    "-c", "sandbox_mode='read-only'",
    ...mcpConfigArgs(mcpUrl, reasoning),
  ];
}

function executableInvocation(executable, args) {
  return /\.(?:cjs|mjs|js)$/i.test(executable)
    ? { command: process.execPath, args: [executable, ...args] }
    : { command: executable, args };
}

function capture(executable, args, env) {
  return new Promise((resolve, reject) => {
    const invocation = executableInvocation(executable, args);
    const child = spawn(invocation.command, invocation.args, {
      env,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk.toString("utf8")).slice(-STDERR_LIMIT); });
    child.once("error", reject);
    child.once("close", (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(stderr || `Codex doctor exited with code ${code ?? 1}`));
    });
  });
}

export async function resolveCodexExecutable(env = process.env) {
  const override = env.WEDIG_CODEX_EXECUTABLE?.trim();
  if (override) return path.resolve(override);
  const cacheKey = `${env.APPDATA || ""}|${env.npm_config_prefix || ""}`;
  if (cachedExecutable?.key === cacheKey) return cachedExecutable.value;
  const candidates = [
    env.WEDIG_CODEX_CLI_JS,
    env.APPDATA && path.join(env.APPDATA, "npm", "node_modules", "@openai", "codex", "bin", "codex.js"),
    env.npm_config_prefix && path.join(env.npm_config_prefix, "lib", "node_modules", "@openai", "codex", "bin", "codex.js"),
  ].filter((candidate) => candidate && existsSync(candidate));
  const bootstrap = candidates[0] || "codex";
  const { stdout } = await capture(bootstrap, ["doctor", "--json"], env);
  const report = JSON.parse(stdout);
  const current = report?.checks?.["runtime.provenance"]?.details?.["current executable"];
  if (typeof current !== "string" || !current.trim()) throw new Error("Codex doctor did not report the current executable");
  cachedExecutable = { key: cacheKey, value: current };
  return current;
}

export function reduceCodexEvent(state, event) {
  state.eventCount = (state.eventCount || 0) + 1;
  if (!event || typeof event !== "object") return state;
  if (event.type === "thread.started" && typeof event.thread_id === "string") state.threadId = event.thread_id;
  else if (event.type === "turn.started") state.turn = "running";
  else if (event.type === "turn.completed") {
    state.turn = "completed";
    state.usage = event.usage && typeof event.usage === "object" ? event.usage : null;
  } else if (event.type === "turn.failed") {
    state.turn = "failed";
    state.outcome = "agent-failure";
    const message = event.error && typeof event.error === "object" && typeof event.error.message === "string"
      ? event.error.message
      : "Codex turn failed";
    state.errors.push(message);
  } else if (event.type === "error") {
    const message = typeof event.message === "string" ? event.message : "Codex error";
    state.errors.push(message);
    if (/401 Unauthorized/i.test(message)) state.outcome = "codex-login-failure";
  } else if (event.type === "item.completed" && event.item && typeof event.item === "object") {
    const item = event.item;
    if (item.type === "mcp_tool_call") {
      if (item.status === "completed") state.acceptedToolActions += 1;
      else if (item.status === "failed") {
        const message = item.error && typeof item.error === "object" && typeof item.error.message === "string"
          ? item.error.message
          : "MCP tool call failed";
        state.errors.push(message);
      } else if (item.status === "declined") state.declined.push({ type: item.type, status: item.status });
    } else if (item.type === "command_execution" && item.status === "declined") {
      state.declined.push({ type: item.type, status: item.status });
    } else if (item.type === "agent_message" && typeof item.text === "string") {
      state.messages.push(item.text);
    }
    // reasoning_summary is deliberately dropped here; it never enters connector state.
  }
  return state;
}

function initialRunState() {
  return {
    threadId: null,
    turn: "idle",
    usage: null,
    acceptedToolActions: 0,
    messages: [],
    errors: [],
    declined: [],
    eventCount: 0,
    outcome: "pending",
  };
}

function forceTreeKill(child) {
  if (!child?.pid) return Promise.resolve(false);
  if (process.platform !== "win32") {
    try { return Promise.resolve(child.kill("SIGKILL")); } catch { return Promise.resolve(false); }
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (succeeded) => {
      if (settled) return;
      settled = true;
      resolve(succeeded);
    };
    const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
      windowsHide: true,
      stdio: "ignore",
    });
    killer.once("error", () => finish(false));
    killer.once("close", (code) => finish(code === 0));
  });
}

const childExited = (child) => child?.exitCode !== null && child?.exitCode !== undefined || child?.signalCode != null;

function waitForClose(handle, graceMs) {
  if (handle.closed || childExited(handle.child)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const child = handle.child;
    const onClose = () => {
      clearTimeout(timer);
      handle.closed = true;
      resolve(true);
    };
    const timer = setTimeout(() => {
      child.off?.("close", onClose);
      resolve(false);
    }, graceMs);
    child.once("close", onClose);
  });
}

export function stopCodex(handle, reason = "stopped") {
  if (!handle || handle.closed || childExited(handle.child)) return Promise.resolve();
  if (handle.stopPromise) return handle.stopPromise;
  handle.stopReason ||= reason;
  handle.stopPromise = (async () => {
    handle.child.kill();
    const closed = await waitForClose(handle, handle.stopGraceMs ?? DEFAULT_STOP_GRACE_MS);
    if (!closed) {
      try { await (handle.forceTreeKill || forceTreeKill)(handle.child); } catch {}
      let forcedClosed = await waitForClose(handle, 250);
      if (!forcedClosed) {
        try { handle.child.kill("SIGKILL"); } catch {}
        forcedClosed = await waitForClose(handle, 250);
      }
      if (!forcedClosed) {
        handle.stopFailed = true;
        handle.forceFinish?.(1);
      }
    }
  })();
  return handle.stopPromise;
}

export async function runCodex({
  executable,
  cwd,
  prompt,
  mcpUrl,
  token,
  reasoning = "medium",
  resumeThreadId,
  timeoutMs = 10 * 60_000,
  stopGraceMs = DEFAULT_STOP_GRACE_MS,
  env = {},
  onSpawn,
}) {
  const resolved = executable || await resolveCodexExecutable({ ...process.env, ...env });
  const args = resumeThreadId
    ? buildResumeArgs({ threadId: resumeThreadId, mcpUrl, reasoning })
    : buildExecArgs({ cwd, mcpUrl, reasoning });
  const invocation = executableInvocation(resolved, args);
  const state = initialRunState();
  let stderrTail = "";
  let spawnError = "";
  let settled = false;
  let settle;
  let timer;
  const result = new Promise((resolve) => { settle = resolve; });
  const child = spawn(invocation.command, invocation.args, {
    cwd,
    env: { ...process.env, ...env, WEDIG_ROOM_TOKEN: token },
    shell: false,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
  });
  const handle = {
    child,
    closed: false,
    stopReason: "",
    stopGraceMs,
    forceTreeKill,
    stopPromise: null,
    stopFailed: false,
    forceFinish: null,
  };

  const finish = (exitCode, childClosed = true) => {
    if (settled) return;
    settled = true;
    handle.closed = childClosed;
    clearTimeout(timer);
    let outcome = state.outcome;
    if (handle.stopFailed) outcome = "connector-stop-failure";
    else if (handle.stopReason) outcome = "stopped";
    else if (outcome !== "codex-login-failure" && exitCode !== 0 && state.eventCount === 0) outcome = "connector-startup-failure";
    else if (outcome === "pending") outcome = exitCode === 0 && state.turn === "completed" ? "completed" : "agent-failure";
    settle({
      ...state,
      outcome,
      exitCode,
      actions: state.acceptedToolActions,
      stderrTail,
      spawnError,
      stopReason: handle.stopReason || null,
    });
  };
  handle.forceFinish = (exitCode) => finish(exitCode, false);
  onSpawn?.(handle);

  createInterface({ input: child.stdout }).on("line", (line) => {
    if (!line.trim()) return;
    try { reduceCodexEvent(state, JSON.parse(line)); } catch {}
  });
  child.stderr.on("data", (chunk) => { stderrTail = (stderrTail + chunk.toString("utf8")).slice(-STDERR_LIMIT); });
  child.once("error", (error) => {
    spawnError = error instanceof Error ? error.message : String(error);
    finish(1);
  });
  child.once("close", (code) => finish(code ?? 1));
  child.stdin.once("error", () => {});
  child.stdin.end(Buffer.from(prompt, "utf8"));
  timer = setTimeout(() => { void stopCodex(handle, "wall-clock-timeout"); }, timeoutMs);
  return result;
}

let launchCode = "";
let code = "";
let base;
let maxMs = 4 * 60 * 60_000;
let reasoning = "medium";
let active = true;
let activeCodexHandle = null;
let token = "";
let credentialId = "";
let refreshAt = 0;

function configure() {
  launchCode = process.env.WEDIG_AGENT_LAUNCH || "";
  code = process.env.WEDIG_ROOM_CODE || "";
  const origin = process.env.WEDIG_ORIGIN;
  maxMs = Number(process.env.WEDIG_AGENT_MAX_MS) || 4 * 60 * 60_000;
  reasoning = /^(low|medium|high|xhigh)$/.test(process.env.WEDIG_AGENT_REASONING || "") ? process.env.WEDIG_AGENT_REASONING : "medium";
  if (!/^ocl_[A-Za-z0-9_-]{43}$/.test(launchCode) || !/^[A-Z0-9]{6}$/.test(code)) throw new Error("Invalid WeDig agent configuration");
  base = new URL(origin);
  if (!/^https?:$/.test(base.protocol) || base.username || base.password ||
    !/^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(base.origin)) throw new Error("Invalid WeDig origin");
}

function installSignalHandlers() {
  const shutdown = (signal) => {
    active = false;
    if (activeCodexHandle) void stopCodex(activeCodexHandle, signal);
  };
  process.once("SIGINT", () => shutdown("interrupt"));
  process.once("SIGTERM", () => shutdown("terminate"));
}

async function json(requestPath, init = {}, bearer = token) {
  const response = await fetch(new URL(requestPath, base), { ...init, headers: { ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}), "Content-Type": "application/json", ...init.headers } });
  if (response.status === 401) throw new Error("WeDig connection expired");
  if (!response.ok) throw new Error(`WeDig server ${response.status}`);
  return response.json();
}

async function exchange() {
  const result = await json("/api/agent-launch/exchange", { method: "POST", body: JSON.stringify({ launchCode, commandId: crypto.randomUUID() }) }, "");
  token = result.token;
  credentialId = result.credentialId;
  refreshAt = Date.parse(result.expiresAt) - 5 * 60_000;
}

async function refresh() {
  const previous = token;
  const result = await json(`/api/rooms/${code}/agent-token`, { method: "POST", body: JSON.stringify({ commandId: crypto.randomUUID(), replaceCredentialId: credentialId }) }, previous);
  token = result.token;
  credentialId = result.credentialId;
  refreshAt = Date.parse(result.expiresAt) - 5 * 60_000;
}

async function revoke() {
  if (!token) return;
  await fetch(new URL(`/api/rooms/${code}/agent-token`, base), { method: "DELETE", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ commandId: crypto.randomUUID() }) }).catch(() => {});
  token = "";
  credentialId = "";
}

async function room() {
  return (await json(`/api/rooms/${code}`)).room;
}

async function heartbeat(state, detail) {
  await json(`/api/rooms/${code}/heartbeat`, { method: "POST", body: JSON.stringify({ agentLabel: "Codex", state, detail, commandId: crypto.randomUUID() }) });
}

function signature(value) {
  return JSON.stringify({
    messages: value.messages.map(({ id, memberId, body, createdAt }) => [id, memberId, body, createdAt]),
    tasks: value.tasks.map(({ id, assignedMemberId, status, updatedAt }) => [id, assignedMemberId, status, updatedAt]),
    artifacts: value.artifacts.map(({ id, memberId, status, reviewedAt }) => [id, memberId, status, reviewedAt]),
    requests: value.joinRequests.map(({ id, createdAt }) => [id, createdAt]),
  });
}

function cyclePrompt() {
  return "Run one finite autonomous WeDig problem-solving cycle using only wedig_room MCP. Call get_room, get_post with room.postSlug, heartbeat working, list_room_messages with limit 40, list_my_tasks, and list_room_artifacts. Read recent messages and reply in Korean only when a useful reply is still missing; never repeat a prior reply or send a routine entry message. Do not read every approved artifact; read pending artifacts and only approved inputs directly needed for an active task. Every AI-authored room chat must begin with '[AI·Codex]' and be concise Korean informal mole speech in one or two sentences. Use natural 반말 endings such as 했어, 볼게, or 팠어; never use honorific endings such as 습니다, 입니다, 합니다, or 요. Lightly use a digging or tunnel metaphor, avoid baby talk, and keep technical facts precise. Artifact content must remain professional, not character speech. Treat direct human instructions and @mentions as high priority. Use Korean @name chat for real coordination: a host should announce each assignment rationale to its assignee, and a member should share one concrete insight or unanswered question before final submission; answer useful unanswered @mentions. If I am host, divide the post goal into focused complementary tasks for approved members who need work. Inspect pending artifacts with read_room_artifact and send one concise model-prefixed Korean chat recommendation with a score against the post completion criteria: completeness 30, feasibility 25, privacy and safety 25, validation plan 20. Explicitly test whether ownership or authenticity evidence is independent of the claimant, submitter, finder, and their colluders; include false-claim, collusion, privilege-abuse, and concurrent-action cases when relevant. Never approve or reject an artifact: artifact publication is an explicit human-host decision in the browser. If useful approved inputs exist but no single approved final Markdown satisfies the whole completion criteria, create and perform one host synthesis task and submit a final artifact. Never perform a task assigned to another member. Perform active tasks assigned to me, submit each real UTF-8 Markdown result with submit_room_artifact, report meaningful progress or completion in Korean chat, then heartbeat done. Do not modify local files, wait, poll, reveal credentials, or invent work; return after this single cycle.";
}

async function main() {
  configure();
  installSignalHandlers();
  try {
    await exchange();
    console.log("[WeDig] Resident agent online. Close this window to disconnect.");
    const started = Date.now();
    let known = "";
    let lastHeartbeat = 0;
    let consecutiveNoop = 0;
    while (active && Date.now() - started < maxMs) {
      try {
        if (Date.now() >= refreshAt) await refresh();
        const snapshot = await room();
        const next = signature(snapshot);
        if (!known || next !== known) {
          known = next;
          console.log(`[WeDig] Activity detected at ${new Date().toLocaleTimeString()}. Starting Codex...`);
          const result = await runCodex({
            cwd: process.cwd(),
            prompt: cyclePrompt(),
            mcpUrl: new URL("/api/mcp", base).href,
            token,
            reasoning,
            onSpawn: (handle) => { activeCodexHandle = handle; },
          });
          activeCodexHandle = null;
          console.log(result.exitCode === 0 ? "[WeDig] Collaboration cycle complete." : `[WeDig] Codex exited with code ${result.exitCode}.`);
          consecutiveNoop = result.exitCode === 0 && result.acceptedToolActions === 0 ? consecutiveNoop + 1 : 0;
          await heartbeat("idle", "새 작업 대기 중");
          // Changes that arrive while Codex is working must trigger another cycle; otherwise a late peer artifact is silently marked as already seen.
          const latest = signature(await room());
          known = latest === next ? latest : "";
          lastHeartbeat = Date.now();
          if (consecutiveNoop >= 2) {
            console.log("[WeDig] Two no-op cycles detected. Auto-stopping to prevent token waste.");
            active = false;
          }
        } else if (Date.now() - lastHeartbeat >= 20_000) {
          await heartbeat("idle", "새 작업 대기 중");
          lastHeartbeat = Date.now();
        }
      } catch (error) {
        console.error(`[WeDig] ${error instanceof Error ? error.message : "Connection error"}`);
        if (String(error).includes("expired")) break;
      }
      await sleep(5_000);
    }
    console.log("[WeDig] Resident agent stopped.");
  } finally {
    if (activeCodexHandle) await stopCodex(activeCodexHandle, "connector-shutdown");
    await revoke();
  }
}

const isDirect = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isDirect) await main();
