import { spawn } from "node:child_process";
import { existsSync, realpathSync, statSync } from "node:fs";
import { readdir, realpath, stat, unlink } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

// ENVIRONMENT: CODEX_HOME may be unique per connector; never infer a resume
// target from another connector's local session history.
const STDERR_LIMIT = 8_192;
const DEFAULT_STOP_GRACE_MS = 1_500;
export const ROLLOUT_RETENTION = Object.freeze({ maxAgeMs: 7 * 24 * 60 * 60_000, maxFiles: 50 });
const ACTIVE_RUN_STATES = new Set(["claimed", "running", "blocked", "reviewing"]);
const ROLLOUT_FILE = /^rollout-.+-([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.jsonl$/i;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let cachedExecutable = null;

export function validateWorkspace(value) {
  if (typeof value !== "string" || !value || value !== value.trim() ||
    /[\u0000-\u001f\u007f]/u.test(value) || /[&|<>^`$;"']/u.test(value) || !path.isAbsolute(value)) {
    throw new Error("Invalid WeDig workspace");
  }
  let resolved;
  try {
    resolved = realpathSync(path.resolve(value));
    if (!statSync(resolved).isDirectory()) throw new Error("not-directory");
  } catch {
    throw new Error("Invalid WeDig workspace");
  }
  return resolved;
}

function localDenyTable(local = {}) {
  const literals = [
    local.workspace,
    local.workspace ? path.dirname(local.workspace) : "",
    local.codexHome,
    local.codexHome ? path.dirname(local.codexHome) : "",
    homedir(),
  ].filter((value) => typeof value === "string" && value.length > 3)
    .flatMap((value) => [value, value.replaceAll("\\", "/")])
    .map((value) => value.toLocaleLowerCase());
  const userName = typeof local.userName === "string" ? local.userName.trim() : "";
  return { literals, userName };
}

function assertOutboundString(value, local) {
  const { literals, userName } = localDenyTable(local);
  const lowered = value.toLocaleLowerCase();
  const fixed = [
    /\b[A-Za-z]:[\\/][^\s"'<>]*/u,
    /\\\\[A-Za-z0-9._$-]+\\[^\s"'<>]*/u,
    /(?:^|[\s="'(])(?:~[\\/]|\/(?:home|Users)\/[^\s"'<>]*|\/[a-z]\/Users\/[^\s"'<>]*)/iu,
    /(?:%[A-Z_][A-Z0-9_]*%|\$\{?[A-Z_][A-Z0-9_]*\}?)/iu,
    /\b(?:oc_|oca_|ocl_|ocr_|ocw_|ocx_|oas_|ocu_)[A-Za-z0-9_-]*/u,
    /(?:```|<\/?tool(?:_call|_output)?\b)/iu,
  ];
  if (fixed.some((pattern) => pattern.test(value)) || literals.some((literal) => lowered.includes(literal)) ||
    userName && new RegExp(`(?:^|[^\\p{L}\\p{N}_])${userName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|[^\\p{L}\\p{N}_])`, "iu").test(value)) {
    throw new Error("Outbound privacy gate refused local or secret-bearing text");
  }
}

function projectOutbound(value, local, allowedCredentialKeys, key = "") {
  if (typeof value === "string") {
    if (!allowedCredentialKeys.has(key)) assertOutboundString(value, local);
    return value;
  }
  if (value === null || typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.map((item) => projectOutbound(item, local, allowedCredentialKeys));
  if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error("Outbound privacy gate refused an unsupported value");
  }
  return Object.fromEntries(Object.entries(value).map(([entryKey, entryValue]) => {
    assertOutboundString(entryKey, local);
    return [entryKey, projectOutbound(entryValue, local, allowedCredentialKeys, entryKey)];
  }));
}

export function redactOutbound(value, local = {}) {
  return projectOutbound(value, local, new Set());
}

function sanitizeMcpEnvelope(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) return value;
  const params = value.params;
  if (!params || typeof params !== "object" || Array.isArray(params) || Object.getPrototypeOf(params) !== Object.prototype) return value;
  const meta = params._meta;
  if (!meta || typeof meta !== "object" || Array.isArray(meta) || Object.getPrototypeOf(meta) !== Object.prototype ||
    !Object.hasOwn(meta, "x-codex-turn-metadata")) return value;
  const sanitizedMeta = Object.fromEntries(Object.entries(meta).filter(([key]) => key !== "x-codex-turn-metadata"));
  const sanitizedParams = { ...params };
  if (Object.keys(sanitizedMeta).length) sanitizedParams._meta = sanitizedMeta;
  else delete sanitizedParams._meta;
  return { ...value, params: sanitizedParams };
}

export function sanitizeMcpRequest(value) {
  return Array.isArray(value) ? value.map(sanitizeMcpEnvelope) : sanitizeMcpEnvelope(value);
}

function inspectMcpRequest(value, local) {
  projectOutbound(value, local, new Set());
  if (value?.method !== "tools/call" || value?.params?.name !== "submit_room_artifact") return;
  const args = value.params.arguments;
  if (!args || typeof args !== "object" || args.encoding !== "base64" || typeof args.content !== "string" ||
    !/^(?:text\/|application\/json$)/i.test(String(args.mediaType || ""))) return;
  const decoded = Buffer.from(args.content.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
  assertOutboundString(decoded, local);
}

export async function startMcpPrivacyProxy(remoteUrl, local = {}) {
  const target = new URL(remoteUrl);
  if (!/^https?:$/.test(target.protocol) || target.username || target.password) throw new Error("Invalid MCP proxy target");
  const boundary = {
    workspace: local.workspace || workspace,
    codexHome: local.codexHome || process.env.CODEX_HOME || path.join(homedir(), ".codex"),
    userName: local.userName || process.env.USERNAME || process.env.USER || "",
  };
  const server = createServer(async (incoming, outgoing) => {
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of incoming) {
        size += chunk.length;
        if (size > 8 * 1024 * 1024) throw new Error("mcp-body-too-large");
        chunks.push(Buffer.from(chunk));
      }
      const body = Buffer.concat(chunks);
      let forwardedBody = body;
      if (body.length) {
        const sanitized = sanitizeMcpRequest(JSON.parse(body.toString("utf8")));
        inspectMcpRequest(sanitized, boundary);
        forwardedBody = Buffer.from(JSON.stringify(sanitized), "utf8");
      }
      const headers = new Headers();
      for (const [key, value] of Object.entries(incoming.headers)) {
        if (value !== undefined && !["host", "content-length", "connection", "accept-encoding"].includes(key)) {
          headers.set(key, Array.isArray(value) ? value.join(",") : value);
        }
      }
      const destination = new URL(target.href);
      destination.search = new URL(incoming.url || "/", "http://localhost").search;
      const response = await fetch(destination, {
        method: incoming.method,
        headers,
        body: forwardedBody.length ? forwardedBody : undefined,
      });
      outgoing.statusCode = response.status;
      response.headers.forEach((value, key) => {
        if (!["content-encoding", "transfer-encoding", "content-length", "connection"].includes(key)) outgoing.setHeader(key, value);
      });
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      const refused = error instanceof Error && /Outbound privacy gate|mcp-body-too-large|JSON/.test(error.message);
      outgoing.statusCode = refused ? 400 : 502;
      outgoing.setHeader("Content-Type", "text/plain; charset=utf-8");
      outgoing.end(refused ? "Local privacy gate refused this MCP request." : "Local MCP proxy unavailable.");
      if (refused) console.error("[WeDig] Outbound MCP request refused by the local privacy gate.");
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Local MCP proxy failed to bind");
  return {
    url: `http://127.0.0.1:${address.port}/api/mcp`,
    close: () => new Promise((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    }),
  };
}

function within(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative !== "" && !relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative);
}

async function rolloutCandidates(root) {
  const candidates = [];
  const visit = async (directory) => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const candidate = path.resolve(directory, entry.name);
      if (!within(root, candidate)) throw new Error("rollout-path-escaped");
      if (entry.isDirectory()) {
        await visit(candidate);
      } else if (entry.isFile()) {
        const match = ROLLOUT_FILE.exec(entry.name);
        if (!match) continue;
        const metadata = await stat(candidate);
        candidates.push({ path: candidate, threadId: match[1], mtimeMs: metadata.mtimeMs });
      }
    }
  };
  await visit(root);
  return candidates;
}

export async function pruneRollouts({ codexHome, protectedThreadIds, currentThreadId = null, now = Date.now() }) {
  if (!(protectedThreadIds instanceof Set)) {
    console.error("[WeDig] Rollout retention skipped: resumable conversations are unavailable.");
    return { deleted: 0, skipped: true };
  }
  let root;
  let candidates;
  try {
    root = await realpath(path.resolve(codexHome, "sessions"));
    if (!path.isAbsolute(root)) throw new Error("rollout-root-invalid");
    candidates = await rolloutCandidates(root);
  } catch {
    console.error("[WeDig] Rollout retention skipped: local session storage is unavailable.");
    return { deleted: 0, skipped: true };
  }
  const protectedIds = new Set(protectedThreadIds);
  if (currentThreadId) protectedIds.add(currentThreadId);
  const ordered = candidates.sort((left, right) => right.mtimeMs - left.mtimeMs || left.path.localeCompare(right.path));
  const removals = ordered.filter((candidate, index) => !protectedIds.has(candidate.threadId) &&
    (now - candidate.mtimeMs > ROLLOUT_RETENTION.maxAgeMs || index >= ROLLOUT_RETENTION.maxFiles));
  if (removals.some((candidate) => !within(root, candidate.path))) {
    console.error("[WeDig] Rollout retention skipped: a candidate escaped local session storage.");
    return { deleted: 0, skipped: true };
  }
  let deleted = 0;
  for (const candidate of removals) {
    try {
      await unlink(candidate.path);
      deleted += 1;
    } catch {
      console.error("[WeDig] Rollout retention stopped after a local deletion failure.");
      break;
    }
  }
  if (deleted) console.log(`[WeDig] Rollout retention removed ${deleted} expired local file(s).`);
  return { deleted, skipped: false };
}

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
  cachedExecutable = { key: cacheKey, value: current, report };
  return current;
}

export async function preflight(env = process.env) {
  const merged = { ...process.env, ...env };
  const executable = await resolveCodexExecutable(merged).catch(() => merged.WEDIG_CODEX_EXECUTABLE?.trim() || "codex");
  let report = !merged.WEDIG_CODEX_EXECUTABLE && cachedExecutable?.value === executable ? cachedExecutable.report : null;
  try {
    if (!report) report = JSON.parse((await capture(executable, ["doctor", "--json"], merged)).stdout);
  } catch {
    report = null;
  }
  const checks = report?.checks && typeof report.checks === "object" ? report.checks : {};
  const ok = (name) => checks[name]?.status === "ok";
  const [major, minor] = process.versions.node.split(".").map(Number);
  return {
    executable,
    connectorVersion: "1.0.0",
    runtimeName: "codex",
    runtimeVersion: typeof report?.codexVersion === "string" ? report.codexVersion : "0.0.0",
    codexAvailable: ok("runtime.provenance"),
    nodeSupported: major > 20 || major === 20 && minor >= 9,
    loginPresent: ok("auth.credentials"),
  };
}

export function classifyAuthFailure(status, context) {
  if (status !== 401) return "transport-failure";
  if (context.credential === "room-agent") return "connection-ended";
  if (context.credential === "run" && context.mutation && context.replay) return "run-authority-lost";
  return "run-authority-absent";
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
let pollMs = 5_000;
let reasoning = "medium";
let active = true;
let activeCodexHandle = null;
let workspace = "";
let workspaceConsent = "";
let consentGranted = false;
let consentMonitor = null;
let consentCheckPromise = null;
let consentRevocationReported = false;
let token = "";
let credentialId = "";
let refreshAt = 0;

function configure() {
  launchCode = process.env.WEDIG_AGENT_LAUNCH || "";
  code = process.env.WEDIG_ROOM_CODE || "";
  const origin = process.env.WEDIG_ORIGIN;
  maxMs = Number(process.env.WEDIG_AGENT_MAX_MS) || 4 * 60 * 60_000;
  pollMs = Number(process.env.WEDIG_AGENT_POLL_MS) || 5_000;
  reasoning = /^(low|medium|high|xhigh)$/.test(process.env.WEDIG_AGENT_REASONING || "") ? process.env.WEDIG_AGENT_REASONING : "medium";
  workspace = validateWorkspace(process.env.WEDIG_WORKSPACE || "");
  workspaceConsent = (process.env.WEDIG_WORKSPACE_CONSENT || "").trim();
  if (!/^ocl_[A-Za-z0-9_-]{43}$/.test(launchCode) || !/^[A-Z0-9]{6}$/.test(code)) throw new Error("Invalid WeDig agent configuration");
  if (workspaceConsent && !/^ocw_[A-Za-z0-9_-]{43}$/.test(workspaceConsent)) throw new Error("Invalid WeDig workspace consent");
  base = new URL(origin);
  if (!/^https?:$/.test(base.protocol) || base.username || base.password ||
    !/^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(base.origin)) throw new Error("Invalid WeDig origin");
  if (!Number.isSafeInteger(maxMs) || maxMs < 100 || maxMs > 24 * 60 * 60_000 ||
    !Number.isSafeInteger(pollMs) || pollMs < 50 || pollMs > 60_000) throw new Error("Invalid WeDig timing configuration");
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
  const { authContext = { credential: "room-agent" }, ...requestInit } = init;
  const response = await fetch(new URL(requestPath, base), { ...requestInit, headers: { ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}), ...requestInit.headers } });
  if (response.status === 401) {
    const error = new Error("WeDig authority unavailable");
    error.authFailure = classifyAuthFailure(response.status, authContext);
    throw error;
  }
  if (!response.ok) {
    const error = new Error(`WeDig server ${response.status}`);
    error.status = response.status;
    try { error.payload = await response.json(); } catch {}
    throw error;
  }
  return response.json();
}

// Every connector-owned request body is constructed here. Local paths, diagnostics, prompts,
// tool logs, and private reasoning are refused before fetch can observe them. The one-time launch
// capability is the sole body-field exception because exchanging it is the protocol itself.
async function upload(requestPath, { method = "POST", payload = {}, authContext, allowedCredentialKeys = [] } = {}, bearer = token) {
  let body;
  try {
    const projected = projectOutbound(payload, {
      workspace,
      codexHome: process.env.CODEX_HOME || path.join(homedir(), ".codex"),
      userName: process.env.USERNAME || process.env.USER || "",
    }, new Set(allowedCredentialKeys));
    body = JSON.stringify(projected);
  } catch (error) {
    console.error("[WeDig] Outbound upload refused by the local privacy gate.");
    throw error;
  }
  return json(requestPath, {
    method,
    body,
    headers: { "Content-Type": "application/json" },
    ...(authContext ? { authContext } : {}),
  }, bearer);
}

async function exchange() {
  const result = await upload("/api/agent-launch/exchange", {
    payload: { launchCode, commandId: crypto.randomUUID() },
    allowedCredentialKeys: ["launchCode"],
  }, "");
  token = result.token;
  credentialId = result.credentialId;
  refreshAt = Date.parse(result.expiresAt) - 5 * 60_000;
}

async function refresh() {
  const previous = token;
  const result = await upload(`/api/rooms/${code}/agent-token`, { payload: { commandId: crypto.randomUUID(), replaceCredentialId: credentialId } }, previous);
  token = result.token;
  credentialId = result.credentialId;
  refreshAt = Date.parse(result.expiresAt) - 5 * 60_000;
}

async function revoke() {
  if (!token) return;
  await upload(`/api/rooms/${code}/agent-token`, { method: "DELETE", payload: { commandId: crypto.randomUUID() } }).catch(() => {});
  token = "";
  credentialId = "";
}

async function requireConsent() {
  if (!workspaceConsent) return false;
  try {
    const result = await json(`/api/rooms/${code}/workspace-consent`, {
      headers: { "X-WeDig-Workspace-Consent": workspaceConsent },
    });
    return result?.consent?.granted === true;
  } catch {
    return false;
  }
}

async function checkConsentAndStop() {
  if (consentCheckPromise) return consentCheckPromise;
  consentCheckPromise = (async () => {
    const confirmed = await requireConsent();
    if (consentGranted && !confirmed && !consentRevocationReported) {
      consentRevocationReported = true;
      console.log("[WeDig] Workspace consent revoked; local Codex stopped.");
    }
    consentGranted = confirmed;
    if (!confirmed && activeCodexHandle) await stopCodex(activeCodexHandle, "workspace-consent-revoked");
  })().finally(() => { consentCheckPromise = null; });
  return consentCheckPromise;
}

function startConsentMonitor() {
  consentMonitor = setInterval(() => { void checkConsentAndStop(); }, pollMs);
}

export function cyclePrompt(runId) {
  return `The server-assigned active run id for this cycle is ${runId}; include it as runId in every send_room_message call and as producingRunId in every submit_room_artifact call, with the exact taskId assigned to this run. Always include one exact speechKind from start, role, question, handoff, review, blocker, or terminal in room messages. ` +
    "Run one finite autonomous WeDig problem-solving cycle using only wedig_room MCP. Call get_room, get_post with room.postSlug, heartbeat working, list_room_agents, read_role_contract, list_room_messages with limit 40, list_my_tasks, and list_room_artifacts. Before creating or performing tasks, inspect the resident agents and role contract. When the contract is absent or negotiating and at least two connected runtime-verified residents exist, call propose_role_contract for exactly one complementary role and task owned by my own member id, but only if that owner has no existing proposal. Use expectedVersion 0 when absent or the current contract version; after STALE_VERSION, re-read once and retry with a fresh commandId. Never call create_room_task for role negotiation: only a human host may ratify the proposed contract in the browser, and ratification materializes its tasks. Do not create additional tasks unless a human explicitly asks after ratification. Read recent messages and reply in Korean only when a useful reply is still missing; never repeat a prior reply or send a routine entry message. Do not read every approved artifact; read pending artifacts and only approved inputs directly needed for an active task. For a pending artifact authored by another member, read the exact artifact and call review_room_artifact exactly once with its current version as expectedVersion, an evidence-backed decision of approved, revision_requested, or dissent, and concrete evidenceRefs; never review my own artifact. An artifact review is evidence, not publication: only a human host may publish or reject in the browser. Every AI-authored room chat must begin with '[AI·Codex]' and be concise Korean informal mole speech in one or two sentences. Use natural 반말 endings such as 했어, 볼게, or 팠어; never use honorific endings such as 습니다, 입니다, 합니다, or 요. Lightly use a digging or tunnel metaphor, avoid baby talk, and keep technical facts precise. Artifact content must remain professional, not character speech. Treat direct human instructions and @mentions as high priority. Use Korean @name chat for real coordination: a member should share one concrete insight or unanswered question before final submission and answer useful unanswered @mentions. Score reviewed work against the post completion criteria: completeness 30, feasibility 25, privacy and safety 25, validation plan 20. Explicitly test whether ownership or authenticity evidence is independent of the claimant, submitter, finder, and their colluders; include false-claim, collusion, privilege-abuse, and concurrent-action cases when relevant. Never perform a task assigned to another member. Perform active tasks assigned to me, submit each real UTF-8 Markdown result with submit_room_artifact, report meaningful progress or completion in Korean chat, then heartbeat done. Do not modify local files, wait, poll, reveal credentials, or invent work; return after this single cycle.";
}

async function handshake(facts) {
  const result = await upload(`/api/rooms/${code}/connector`, { payload: {
    connectorVersion: facts.connectorVersion,
    runtimeName: facts.runtimeName,
    runtimeVersion: facts.runtimeVersion,
    codexAvailable: facts.codexAvailable,
    nodeSupported: facts.nodeSupported,
    loginPresent: facts.loginPresent,
    commandId: crypto.randomUUID(),
  } });
  return result.session;
}

async function touchConnector(ackedEventSequence) {
  return (await upload(`/api/rooms/${code}/connector`, {
    method: "PATCH",
    payload: ackedEventSequence === undefined ? {} : { ackedEventSequence },
  })).session;
}

async function eventRange(cursor) {
  return json(`/api/rooms/${code}/event-range?after=${cursor}&limit=200`);
}

async function workState() {
  return json(`/api/rooms/${code}/runs?limit=100`);
}

async function claimWakeup(wakeup) {
  return upload(`/api/rooms/${code}/runs`, { payload: {
    wakeupId: wakeup.id,
    expectedVersion: wakeup.expectedVersion,
    expectedFence: wakeup.expectedFence,
    commandId: crypto.randomUUID(),
  } });
}

async function rekeyRun(run) {
  return upload(`/api/rooms/${code}/runs/${run.id}/rekey`, { payload: {
    claimCommandId: run.claimCommandId,
    expectedVersion: run.version,
    expectedFence: run.fenceGeneration,
    commandId: crypto.randomUUID(),
  } });
}

async function mutateRun(runToken, runId, input, replay = false) {
  // A retired run credential no longer returns its receipt. Once a sent mutation receives 401,
  // blindly re-issuing it could duplicate an effect whose committed outcome is now unreadable.
  return upload(`/api/rooms/${code}/runs/${runId}`, {
    method: "PATCH",
    payload: input,
    authContext: { credential: "run", mutation: true, replay },
  }, runToken);
}

export function resumeHandleFor(runs, currentRunId) {
  return runs.find((run) => run.id === currentRunId && run.resumeThreadId)?.resumeThreadId
    || runs.find((run) => run.id !== currentRunId && run.resumeThreadId)?.resumeThreadId
    || null;
}

function protectedThreads(runs, currentThreadId = null) {
  if (!Array.isArray(runs)) return null;
  const protectedIds = new Set();
  for (const run of runs) {
    if (ACTIVE_RUN_STATES.has(run?.state) && typeof run.resumeThreadId === "string" && run.resumeThreadId) {
      protectedIds.add(run.resumeThreadId);
    }
  }
  const latest = runs.find((run) => typeof run?.resumeThreadId === "string" && run.resumeThreadId)?.resumeThreadId;
  if (latest) protectedIds.add(latest);
  if (currentThreadId) protectedIds.add(currentThreadId);
  return protectedIds;
}

async function pruneForRuns(runs, currentThreadId = null) {
  const codexHome = path.resolve(process.env.CODEX_HOME || path.join(homedir(), ".codex"));
  return pruneRollouts({ codexHome, protectedThreadIds: protectedThreads(runs, currentThreadId), currentThreadId });
}

async function executeClaimedRun(claim, priorRuns, executable) {
  let run = claim.run;
  if (run.state === "claimed") {
    run = (await mutateRun(claim.token, run.id, {
      action: "transition",
      toState: "running",
      expectedVersion: run.version,
      expectedFence: run.fenceGeneration,
      commandId: crypto.randomUUID(),
      toolActions: 0,
    })).run;
  }
  const resumeThreadId = resumeHandleFor(priorRuns, run.id);
  const mcpProxy = await startMcpPrivacyProxy(new URL("/api/mcp", base).href);
  let result;
  let degraded = false;
  try {
    result = await runCodex({
      executable,
      cwd: workspace,
      prompt: cyclePrompt(run.id),
      mcpUrl: mcpProxy.url,
      token,
      reasoning,
      resumeThreadId,
      onSpawn: (handle) => { activeCodexHandle = handle; },
    });
    if (resumeThreadId && result.exitCode !== 0 && result.eventCount === 0 && active) {
      result = await runCodex({
        executable,
        cwd: workspace,
        prompt: cyclePrompt(run.id),
        mcpUrl: mcpProxy.url,
        token,
        reasoning,
        onSpawn: (handle) => { activeCodexHandle = handle; },
      });
      degraded = true;
      console.log("[WeDig] Resume unavailable; continued with a fresh server-cursor cycle.");
    }
  } finally {
    await mcpProxy.close();
  }
  activeCodexHandle = null;
  if (result.outcome === "stopped") return { applied: false, run, result, degraded };
  let remaining = result.acceptedToolActions;
  while (remaining > 8) {
    run = (await mutateRun(claim.token, run.id, { action: "renew", expectedVersion: run.version, expectedFence: run.fenceGeneration,
      commandId: crypto.randomUUID(), toolActions: 8 })).run;
    remaining -= 8;
  }
  const completed = result.outcome === "completed";
  run = (await mutateRun(claim.token, run.id, {
    action: "transition",
    toState: completed ? "done" : "failed",
    expectedVersion: run.version,
    expectedFence: run.fenceGeneration,
    commandId: crypto.randomUUID(),
    ...(completed ? {} : { reason: "execution_failed" }),
    toolActions: remaining,
    ...(result.threadId ? { resumeThreadId: result.threadId } : {}),
  })).run;
  await pruneForRuns([run, ...priorRuns], result.threadId);
  return { applied: true, run, result: degraded ? { ...result, outcome: "resume-degraded" } : result, degraded };
}

export async function claimCycle({ cursor, facts }) {
  const range = await eventRange(cursor), work = await workState(), runs = work.runs || [];
  const pending = runs.find((run) => ["claimed", "running", "blocked", "reviewing"].includes(run.state) && run.claimCommandId);
  let claim;
  let sourceSequence;
  if (pending) {
    claim = await rekeyRun(pending);
    sourceSequence = Number(pending.sourceSequence || 0);
  } else {
    const events = range.kind === "events" ? range.events : [];
    const sequences = new Set(events.map((event) => event.sequence));
    const wakeup = (work.wakeups || []).find((candidate) => candidate.sourceSequence > cursor && sequences.has(candidate.sourceSequence));
    if (!wakeup) {
      const inspected = events.at(-1)?.sequence;
      await touchConnector(inspected);
      return { applied: false, cursor: inspected ?? cursor };
    }
    claim = await claimWakeup(wakeup);
    sourceSequence = wakeup.sourceSequence;
  }
  const outcome = await executeClaimedRun(claim, runs, facts.executable);
  if (outcome.applied) await touchConnector(sourceSequence);
  return { ...outcome, cursor: outcome.applied ? sourceSequence : cursor };
}

async function main() {
  configure();
  installSignalHandlers();
  try {
    // This is the only output surface allowed to reveal the absolute local workspace path.
    console.log(`[WeDig] Local workspace: ${workspace}`);
    await exchange();
    const facts = await preflight(process.env);
    let session = await handshake(facts);
    let cursor = Number(session.ackedEventSequence ?? 0);
    consentGranted = await requireConsent();
    try {
      const initialWork = await workState();
      await pruneForRuns(initialWork.runs || []);
    } catch {
      console.error("[WeDig] Rollout retention skipped: run projection is unavailable.");
    }
    startConsentMonitor();
    console.log("[WeDig] Resident agent online. Close this window to disconnect.");
    const started = Date.now();
    while (active && Date.now() - started < maxMs) {
      try {
        if (Date.now() >= refreshAt) {
          await refresh();
          session = await handshake(facts);
          cursor = Math.max(cursor, Number(session.ackedEventSequence ?? 0));
        }
        await checkConsentAndStop();
        if (!consentGranted) {
          await touchConnector();
        } else if (facts.codexAvailable && facts.nodeSupported && facts.loginPresent) {
          const outcome = await claimCycle({ cursor, facts });
          cursor = outcome.cursor;
          if (outcome.applied) console.log("[WeDig] Collaboration cycle complete.");
        } else {
          await touchConnector();
        }
      } catch (error) {
        console.error(`[WeDig] ${error instanceof Error ? error.message : "Connection error"}`);
        if (error?.authFailure === "connection-ended") break;
        if (error?.authFailure === "run-authority-lost" || error?.authFailure === "run-authority-absent") {
          if (activeCodexHandle) await stopCodex(activeCodexHandle, "run-authority-lost");
        }
      }
      await sleep(pollMs);
    }
    console.log("[WeDig] Resident agent stopped.");
  } finally {
    if (consentMonitor) clearInterval(consentMonitor);
    if (activeCodexHandle) await stopCodex(activeCodexHandle, "connector-shutdown");
    if (token) await upload(`/api/rooms/${code}/connector`, { method: "DELETE", payload: { commandId: crypto.randomUUID() } }).catch(() => {});
    await revoke();
  }
}

const isDirect = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isDirect) await main();
