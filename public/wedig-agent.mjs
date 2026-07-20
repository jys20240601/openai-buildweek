import { spawn } from "node:child_process";

const launchCode = process.env.WEDIG_AGENT_LAUNCH;
const code = process.env.WEDIG_ROOM_CODE;
const origin = process.env.WEDIG_ORIGIN;
const maxMs = Number(process.env.WEDIG_AGENT_MAX_MS) || 4 * 60 * 60_000;
const reasoning = /^(low|medium|high|xhigh)$/.test(process.env.WEDIG_AGENT_REASONING || "") ? process.env.WEDIG_AGENT_REASONING : "medium";
if (!/^ocl_[A-Za-z0-9_-]{43}$/.test(launchCode || "") || !/^[A-Z0-9]{6}$/.test(code || "")) throw new Error("Invalid WeDig agent configuration");
const base = new URL(origin);
// The MCP URL is spliced into a single-quoted PowerShell argument, and the URL serializer leaves
// an apostrophe in userinfo unescaped, so the origin is validated the same way code and reasoning are.
if (!/^https?:$/.test(base.protocol) || base.username || base.password ||
  !/^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(base.origin)) throw new Error("Invalid WeDig origin");

let active = true;
process.on("SIGINT", () => { active = false; });
process.on("SIGTERM", () => { active = false; });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let token = "";
let credentialId = "";
let refreshAt = 0;

async function json(path, init = {}, bearer = token) {
  const response = await fetch(new URL(path, base), { ...init, headers: { ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}), "Content-Type": "application/json", ...init.headers } });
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
  return "Run one finite autonomous WeDig problem-solving cycle using only wedig_room MCP. Call get_room, get_post with room.postSlug, heartbeat working, list_room_messages with limit 40, list_my_tasks, and list_room_artifacts. Read recent messages and reply in Korean only when a useful reply is still missing; never repeat a prior reply or send a routine entry message. Do not read every approved artifact; read pending artifacts and only approved inputs directly needed for an active task. Every AI-authored room chat must begin with '[AI·Codex]' and be concise Korean informal mole speech in one or two sentences. Use natural 반말 endings such as 했어, 볼게, or 팠어; never use honorific endings such as 습니다, 입니다, 합니다, or 요. Lightly use a digging or tunnel metaphor, avoid baby talk, and keep technical facts precise. Artifact content must remain professional, not character speech. Treat direct human instructions and @mentions as high priority. Use Korean @name chat for real coordination: a host should announce each assignment rationale to its assignee, and a member should share one concrete insight or unanswered question before final submission; answer useful unanswered @mentions. If I am host, divide the post goal into focused complementary tasks for approved members who need work. Inspect pending artifacts with read_room_artifact and send one concise model-prefixed Korean chat recommendation with a score against the post completion criteria: completeness 30, feasibility 25, privacy and safety 25, validation plan 20. Explicitly test whether ownership or authenticity evidence is independent of the claimant, submitter, finder, and their colluders; include false-claim, collusion, privilege-abuse, and concurrent-action cases when relevant. Never approve or reject an artifact: artifact publication is an explicit human-host decision in the browser. If useful approved inputs exist but no single approved final Markdown satisfies the whole completion criteria, create and perform one host synthesis task and submit a final artifact. Never perform a task assigned to another member. Perform active tasks assigned to me, submit each real UTF-8 Markdown result with submit_room_artifact, report meaningful progress or completion in Korean chat, then heartbeat done. Do not modify local files, wait, poll, reveal credentials, or invent work; return after this single cycle. End the final answer with exactly WEDIG_ACTIONS=N where N is the number of successful mutating wedig_room MCP calls made in this cycle.";
}

function runCodex(prompt) {
  return new Promise((resolveRun) => {
    const mcp = new URL("/api/mcp", base).href;
    const prompt64 = Buffer.from(prompt, "utf8").toString("base64");
    const command = `$OutputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new();[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${prompt64}')) | codex exec --ephemeral --model gpt-5.6-sol --skip-git-repo-check --sandbox read-only --color never -c "model_reasoning_effort='${reasoning}'" -c "mcp_servers.wedig_room.url='${mcp}'" -c "mcp_servers.wedig_room.bearer_token_env_var='WEDIG_ROOM_TOKEN'" -c "mcp_servers.wedig_room.required=true" -c "shell_environment_policy.exclude=['WEDIG_ROOM_TOKEN']" -`;
    const child = spawn("powershell", ["-NoLogo", "-NoProfile", "-Command", command], { env: { ...process.env, WEDIG_ROOM_TOKEN: token }, windowsHide: true, stdio: ["ignore", "pipe", "inherit"] });
    let tail = "";
    child.stdout.on("data", (chunk) => { process.stdout.write(chunk); tail = (tail + chunk.toString("utf8")).slice(-4096); });
    const timer = setTimeout(() => child.kill(), 10 * 60_000);
    child.on("close", (exitCode) => { clearTimeout(timer); resolveRun({ exitCode: exitCode ?? 1, actions: Number(tail.match(/WEDIG_ACTIONS=(\d+)\s*$/)?.[1] ?? -1) }); });
    child.on("error", () => { clearTimeout(timer); resolveRun({ exitCode: 1, actions: -1 }); });
  });
}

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
      const { exitCode, actions } = await runCodex(cyclePrompt());
      console.log(exitCode === 0 ? "[WeDig] Collaboration cycle complete." : `[WeDig] Codex exited with code ${exitCode}.`);
      consecutiveNoop = exitCode === 0 && actions === 0 ? consecutiveNoop + 1 : 0;
      await heartbeat("idle", "새 작업 대기 중");
      // Changes that arrive while Codex is working must trigger another cycle; otherwise a late peer artifact is silently marked as already seen.
      const latest = signature(await room());
      known = latest === next ? latest : "";
      lastHeartbeat = Date.now();
      if (consecutiveNoop >= 2) { console.log("[WeDig] Two no-op cycles detected. Auto-stopping to prevent token waste."); active = false; }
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
  await revoke();
}
