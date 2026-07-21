# Phase 3: Resident Connector and Observable Two-Agent Loop - Research

**Researched:** 2026-07-21
**Domain:** Codex CLI process supervision, JSONL event parsing, Windows child-process lifecycle, MCP tool approval, room-scoped workspace containment
**Confidence:** HIGH (all six roadmap open questions closed by direct observation on codex-cli 0.144.6)

## Summary

Phase 3 replaces the connector's "fire a finite Codex cycle and grep stdout for a sentinel" model with a **supervised, event-parsed, resumable run** that drives the Phase 2 fenced run lifecycle. Every roadmap open question was closed by running the real CLI (`codex-cli 0.144.6`, `C:\Users\J\AppData\Roaming\npm\node_modules\@openai\codex\node_modules\@openai\codex-win32-x64\vendor\x86_64-pc-windows-msvc\bin\codex.exe`) in an isolated scratch directory. Nothing in this document about CLI behavior is inferred from documentation alone.

Three findings dominate the plan. First, **`codex exec --json` emits a small, stable, machine-parseable event vocabulary** (`thread.started`, `turn.started`, `turn.completed`, `turn.failed`, `item.started`, `item.updated`, `item.completed`, plus a bare `error` event), and the `mcp_tool_call` item carries `server`, `tool`, `arguments`, `result`, `error`, and `status`. This means the connector can count accepted mutating tool calls authoritatively and feed `toolActions` into `commandAgentRun`, retiring the fragile `WEDIG_ACTIONS=N` tail-regex entirely. Second, **the current connector's `--ephemeral` flag is incompatible with two Phase 3 requirements at once**: it writes no rollout file, which makes `codex exec resume` impossible (AGNT-04) and removes the only trustworthy source of the actual model label (AGNT-08). Third, and most urgent, **`codex exec` auto-denies MCP tool calls by default** with `error: {message: "user cancelled MCP tool call"}` — because non-interactive exec runs at `approval_policy: never`. The only setting that unblocks genuinely mutating tools without weakening the filesystem sandbox is `mcp_servers.<name>.default_tools_approval_mode='approve'`. The current connector does not set this, so this is a latent blocker sitting directly on the Phase 3 critical path.

The containment story for AGNT-09 is good news: `--sandbox read-only` demonstrably blocked a write outside the workspace (`status:"declined"`, `exit_code:-1`, `"rejected: blocked by policy"`) while the workspace's `AGENTS.md` was still loaded and obeyed. The privacy hazard is not the sandbox but the **transcript**: Codex injects a skills manifest containing absolute local paths (`C:/Users/J/.agents/skills`) into the conversation as a developer message, and `codex doctor --json` reports `CODEX_HOME` and full install paths. Neither may be uploaded raw.

**Primary recommendation:** Spawn `codex.exe` directly (no shell, no PowerShell wrapper), feed the prompt over stdin as UTF-8 and explicitly `end()` it, parse `--json` JSONL line-buffered from stdout while separately capturing stderr, persist `thread_id` as the run's resume handle, drop `--ephemeral`, set `default_tools_approval_mode='approve'` on the `wedig_room` server only, keep `--sandbox read-only` with `-C <consented workspace>`, and treat a 401-on-replay as an authority-loss signal that triggers re-claim or rekey rather than a transport retry.

## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| AGNT-01 | First-time user runs one connector that checks Codex, Node, login, version, network, room approval before waiting | `codex doctor --json` (schemaVersion 1) returns a keyed check map covering `runtime.provenance`, `auth.credentials`, `updates.status`, `network.websocket_reachability`, `config.load`; `codex login status` returns "Logged in using ChatGPT". See Evidence E1/E9. |
| AGNT-02 | Approved AI begins exactly one eligible cycle from a room event without terminal prompting | Non-interactive `codex exec` never prompts; prompts arrive over stdin/argv. Stdin must be explicitly closed or the process hangs forever (E5). One cycle = one `turn.started` → `turn.completed`/`turn.failed` boundary. |
| AGNT-03 | Two separately authenticated users connect independent Codex sessions concurrently | Sessions are keyed by `thread_id` and stored per `CODEX_HOME`. Two connectors on one machine share `CODEX_HOME` and its `sessions/` tree; isolate with a per-connector `CODEX_HOME` (E10 caveat: must not live under `%TEMP%`). |
| AGNT-04 | Restart resumes correct room, member, task, cursor, pending run boundary without duplicating effects | `codex exec resume <thread_id>` verified to preserve conversation across processes (E3). Requires dropping `--ephemeral` (E8). `resume` accepts a materially smaller flag set than `exec` (E4). |
| AGNT-05 | Concise mole-style lifecycle messages persisted; private diagnostics redacted | `agent_message` items carry the model's user-visible text; `reasoning_summary` is a distinct item type and must never be published. Skills manifest and doctor output leak local paths (E7, E1). |
| AGNT-06 | Host can stop, retry, revoke a run with visible effect and no false running presence | `child.kill()` on `codex.exe` terminated the process and reaped its `powershell.exe` tool grandchild (E6). Terminal transition retires the run credential → 401 on replay. |
| AGNT-07 | Distinguish waiting, working, stale, disconnected, failed, completed from server-observed facts | Event stream gives factual working/blocked signals; lease health in `agent-run-store` gives stale/offline. Do not derive state from process liveness alone. |
| AGNT-08 | Verified runtime/model label, capabilities, connection health, room-scoped role | **Model is absent from the `--json` stdout stream.** Only obtainable from the rollout file's `turn_context.model` (E2). `model_context_window` available from `task_started`. Verification is local-only — see Assumptions A1. |
| AGNT-09 | Room-scoped consent starts Codex in selected workspace; AGENTS.md and skills apply; paths/secrets never leave machine | `--sandbox read-only` blocked an out-of-workspace write (E7). Workspace `AGENTS.md` was loaded and obeyed. Skills manifest with absolute roots is injected into context (E7) — projection/allowlist required before upload. |
| WORK-01 | Bounded negotiation ending in host-ratified role and task contract | Turn boundaries plus `mcp_tool_call` counting give a countable, bounded negotiation; `MAX_TOOL_ACTIONS_PER_COMMAND` and the six causal budgets in `agent-router` already bound it server-side. |

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Prerequisite verification (AGNT-01) | Connector (local Node) | API (room approval) | Codex/Node/login/version/network are local facts only the connector can observe; room approval is server authority. |
| Codex process supervision | Connector (local Node) | — | Only the local process parent can spawn, parse, time out, and kill. |
| Run state authority (claim/lease/fence/budget) | API + SQLite (`agent-run-store`) | Connector (proposes) | Phase 2 already owns authority; connector must never infer state locally. |
| Event ordering and replay cursor | API + SQLite (`room-event-store`) | Connector (consumes) | Durable contiguous log is server-side; connector holds only a cursor. |
| Resume identity (`thread_id` ↔ run) | Connector (local) + API (persisted) | — | `thread_id` is CLI-local; the binding to room/member/task/run must be persisted server-side to survive connector reinstall. |
| Model/capability label (AGNT-08) | Connector (reads rollout) | API (stores, displays) | CLI does not report model on stdout; connector reads rollout and reports. Server stores as *reported*, not *attested*. |
| Workspace containment (AGNT-09) | Codex sandbox (local) | Connector (flag selection) | Containment is enforced by the CLI sandbox; connector only selects mode and cwd. |
| Redaction / projection before upload | Connector (local) | API (allowlist validation) | Local paths must never leave the machine, so first redaction is local; server rejects unexpected fields as defence in depth. |
| Presence and lifecycle UI | Frontend (React/Phaser) | API (projection) | Rendering only; must consume server facts, never animate speculatively. |

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `node:child_process` | Node 22 built-in | Spawn and supervise `codex.exe` | Already used by `public/wedig-agent.mjs`; no dependency needed. |
| `node:readline` | Node 22 built-in | Line-buffered JSONL parsing of stdout | Correctly handles chunk boundaries splitting a JSON line — the classic stream-parsing bug. |
| `node:fs` / `node:path` | Node 22 built-in | Read rollout file for `turn_context.model` | Rollout path is deterministic from `CODEX_HOME` + `thread_id`. |
| `node:crypto` | Node 22 built-in | `commandId` idempotency keys | Already used for `crypto.randomUUID()`. |
| OpenAI Codex CLI | 0.144.6 (installed, verified) | Agent runtime | External prerequisite, not an npm dependency — matches existing STACK.md framing. |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `@modelcontextprotocol/server` | 2.0.0-beta.4 (already present) | MCP tool surface | Only if tool annotations must be added — see Pitfall 1. |
| `zod` (`zod/v4`) | 4.4.3 (already present) | Validating connector-reported payloads server-side | Reuse the existing `src/app/api/mcp/route.ts` validation idiom. |
| Playwright | 1.61.1 (already present) | Phase 3 UI/backstop specs | Follows `tests/phase2-*.spec.ts` precedent. |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `codex exec --json` subprocess | `codex mcp-server` / `codex app-server` (stdio JSON-RPC) | Richer bidirectional control and possibly live model metadata, but `app-server` is marked `[experimental]` in 0.144.6 and would rewrite the connector's whole transport. Reject for this milestone; note as a Phase 5+ option. |
| `child.kill()` | `taskkill /pid <p> /T /F` | `child.kill()` already reaped the grandchild in testing (E6); keep `taskkill /T /F` as an escalation path after a grace period, not as the default. |
| stdin prompt delivery | argv prompt | argv works but hits Windows command-line length limits and, via any shell wrapper, a quoting/injection surface. stdin is unbounded and encoding-safe. |
| PowerShell wrapper (current) | Direct `codex.exe` spawn | Direct spawn removes the shell entirely: no base64 hop, no `-Command` string splicing, no CP949 console-encoding issue. Strongly prefer. |

**Installation:** None. **Phase 3 adds zero new npm dependencies.**

### Version verification

```bash
codex --version          # => codex-cli 0.144.6   [VERIFIED: local CLI]
node --version           # => v24.18.0 locally; CI baseline is Node 22 per .github/workflows/ci.yml
```

## Package Legitimacy Audit

Phase 3 installs **no external packages**. All connector work uses Node 22 built-ins; all server work reuses dependencies already locked in `package-lock.json`.

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| — | — | — | — | — | — | No new packages introduced |

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

If planning later introduces a dependency, run the legitimacy gate before adding it. The `@openai/codex` CLI is an external *runtime prerequisite* installed by the end user, not a project dependency, and must not be added to `package.json`.

## Architecture Patterns

### System Architecture Diagram

```
   Host browser (React/Phaser)         Connector process (Node 22, Windows)
            |                                        |
            | HTTP                                   | 1. doctor --json + login status  (AGNT-01)
            v                                        |    -> project to boolean prereq report
   +------------------------+                        v
   |  Next.js API routes    |<---- POST prereq ------+
   |  /api/rooms/*          |                        |
   |  /api/mcp              |                        | 2. poll/wakeup -> eligible work?
   +-----------+------------+                        |
               |                                     v
        +------+------+                     +--------------------+
        | room-event- |  targeted wakeup    |  claimAgentRun     |
        | store       |-------------------->|  (fence, lease,    |
        | (durable    |                     |   run credential)  |
        |  ordered)   |<--- ack cursor -----+--------+-----------+
        +------+------+                              |
               |                                     | 3. spawn codex.exe (no shell)
        +------+------+                              |    -C <consented workspace>
        | agent-run-  |                              |    --sandbox read-only --json
        | store       |                              |    prompt over stdin, then end()
        | 10 states   |                              v
        | 6 budgets   |                   +----------------------------+
        +------+------+                   |  codex.exe                 |
               ^                          |   +----------------------+ |
               |                          |   | sandboxed tool procs | |
               |  4. transitions,         |   | (powershell.exe ...) | |
               |     toolActions,         |   +----------------------+ |
               |     terminal reason      +------------+---------------+
               |                                       |
               |            stdout JSONL               | stderr (transport/MCP faults)
               |            thread.started ------------+---> capture separately:
               |            turn.started                     a failed required MCP server
               |            item.* (mcp_tool_call,            emits NOTHING on stdout
               |                    command_execution,
               |                    agent_message,
               |                    reasoning_summary)
               |            turn.completed | turn.failed
               |            error
               |                                       |
               +---- 5. parsed events -----------------+
                        |
                        +--> mcp_tool_call count  -> toolActions (budget charge)
                        +--> agent_message        -> redact -> room chat (AGNT-05)
                        +--> reasoning_summary    -> NEVER published
                        +--> thread_id            -> persist as resume handle (AGNT-04)
                        +--> rollout turn_context -> model label (AGNT-08)

   Restart path: read persisted thread_id -> codex exec resume <id>
                 (note: resume takes no --sandbox / -C; see Pitfall 2)
```

### Recommended Project Structure

```
public/
└── wedig-agent.mjs          # connector entry; keep single-file (users download it)
                             # internal sections:
                             #   - preflight()      AGNT-01 doctor/login projection
                             #   - claimCycle()     run claim + fence/lease handling
                             #   - runCodex()       spawn + JSONL supervision
                             #   - parseEvents()    line-buffered event reducer
                             #   - reportCycle()    transitions + toolActions + speech
src/lib/
├── agent-run-store.ts       # existing; Phase 3 drives it, does not redesign it
├── agent-connector-report.ts# NEW: server-side validation of connector-reported
│                            #      model/capability/prereq payloads (allowlist)
└── room-event-store.ts      # existing
scripts/
└── phase3-connector-fixtures.cjs  # node-level tests, mirrors phase1/phase2 fixtures
tests/
├── phase3-connector.spec.ts
└── phase3-ui.spec.ts
```

The connector must stay a **single downloadable `.mjs` with zero imports beyond `node:`** — users fetch it from `public/` and run it directly; any bare-specifier import would break that.

### Pattern 1: Line-buffered JSONL supervision

**What:** Parse `--json` stdout as newline-delimited JSON with an explicit buffer, never per-chunk.
**When to use:** Every Codex invocation in Phase 3.

```js
// Source: verified against real run1.jsonl output, codex-cli 0.144.6
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

function runCodex({ exe, cwd, prompt, mcpUrl, token, onEvent }) {
  const child = spawn(exe, [
    "exec", "--json", "-",
    "-C", cwd,
    "--sandbox", "read-only",
    "--skip-git-repo-check",
    "--color", "never",
    "-c", `mcp_servers.wedig_room.url='${mcpUrl}'`,
    "-c", "mcp_servers.wedig_room.bearer_token_env_var='WEDIG_ROOM_TOKEN'",
    "-c", "mcp_servers.wedig_room.required=true",
    // REQUIRED: exec runs at approval_policy=never, which auto-denies
    // every non-read-only MCP tool without this. See Pitfall 1.
    "-c", "mcp_servers.wedig_room.default_tools_approval_mode='approve'",
    "-c", "shell_environment_policy.exclude=['WEDIG_ROOM_TOKEN']",
  ], {
    cwd,
    env: { ...process.env, WEDIG_ROOM_TOKEN: token },
    stdio: ["pipe", "pipe", "pipe"],   // stderr MUST be piped, not inherited
    windowsHide: true,
  });

  // Prompt as UTF-8 over stdin, then CLOSE IT. An unclosed stdin pipe
  // makes codex block forever (verified: 20s timeout, zero output).
  child.stdin.end(Buffer.from(prompt, "utf8"));

  const state = { threadId: null, toolCalls: 0, messages: [], errors: [], turn: null };
  createInterface({ input: child.stdout }).on("line", (line) => {
    if (!line.trim()) return;
    let ev; try { ev = JSON.parse(line); } catch { return; }   // never throw on partial/garbage
    reduce(state, ev);
    onEvent?.(ev);
  });

  let stderrTail = "";
  child.stderr.on("data", (d) => { stderrTail = (stderrTail + d.toString("utf8")).slice(-8192); });

  return new Promise((resolve) => {
    child.on("close", (code) => resolve({ code, stderrTail, ...state }));
    child.on("error", (e) => resolve({ code: 1, spawnError: String(e), stderrTail, ...state }));
  });
}
```

### Pattern 2: The event reducer

```js
// Event vocabulary extracted from the codex.exe binary and confirmed by live runs:
//   thread.started | turn.started | turn.completed | turn.failed
//   item.started | item.updated | item.completed | error
// item.type: agent_message | command_execution | mcp_tool_call | file_change
//            | patch_apply | reasoning_summary | todo_list | web_search | error
function reduce(s, ev) {
  switch (ev.type) {
    case "thread.started": s.threadId = ev.thread_id; return;   // resume handle (AGNT-04)
    case "turn.started":   s.turn = "running"; return;
    case "turn.completed": s.turn = "completed"; s.usage = ev.usage; return;
    case "turn.failed":    s.turn = "failed"; s.failure = ev.error ?? ev; return;
    case "error":          s.errors.push(ev.message); return;   // e.g. 401 reconnect loop
    case "item.completed": {
      const it = ev.item;
      if (it.type === "mcp_tool_call" && it.status === "completed") s.toolCalls++;
      if (it.type === "mcp_tool_call" && it.status === "failed")   s.errors.push(it.error?.message);
      if (it.type === "agent_message") s.messages.push(it.text);
      if (it.type === "error") s.errors.push(it.message);
      // reasoning_summary is deliberately NOT collected — never publish it (AGNT-05)
      return;
    }
  }
}
```

`s.toolCalls` replaces the `WEDIG_ACTIONS=(\d+)` tail regex and feeds `AgentRunCommandInput.toolActions`, which `agent-router` already budget-checks against `MAX_TOOL_ACTIONS_PER_COMMAND`. The model can no longer under- or over-report its own action count.

### Pattern 3: Resume with the reduced flag set

```js
// `codex exec resume` accepts NO --sandbox, NO -C/--cd, NO --add-dir, NO --color.
// Sandbox must be re-asserted via -c; cwd must be set on the spawn options.
const args = ["exec", "resume", threadId, "--json", "-",
  "--skip-git-repo-check",
  "-c", "sandbox_mode='read-only'",
  ...mcpConfigArgs];
spawn(exe, args, { cwd: consentedWorkspace, /* ... */ });
```

### Anti-Patterns to Avoid

- **`--ephemeral` in Phase 3:** writes no rollout, so resume and model verification both become impossible. The current connector uses it; it must be removed.
- **`--dangerously-bypass-approvals-and-sandbox`:** would "fix" the MCP denial by destroying AGNT-09 containment. Never use it in the connector. (Note: `.planning/config.json` sets it for `cross_ai_command`; that is a separate GSD tooling path and out of scope here, but do not copy the pattern into the connector.)
- **Publishing `reasoning_summary`:** private reasoning must stay private per AGNT-05.
- **Treating 401-on-replay as a transport error:** it means authority was retired. Re-claim or rekey — see Pitfall 6.
- **Deriving "working" from process liveness:** AGNT-07 requires server-observed facts; a live process proves nothing about accepted effects.
- **Uploading `codex doctor --json` verbatim:** it contains `CODEX_HOME` and full install paths.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Counting accepted agent actions | Sentinel string in the model's final answer (`WEDIG_ACTIONS=N`) | Count `item.completed` with `type:"mcp_tool_call"` and `status:"completed"` | The sentinel is model-authored, so it is untrusted input and silently wrong on truncation or a failed final turn. |
| Session continuity across restart | Re-sending a hand-rolled conversation summary | `codex exec resume <thread_id>` | Verified to preserve real conversation state (E3); a summary loses tool history. |
| Detecting stale credentials | Parsing arbitrary stderr text | `error` events carrying `401 Unauthorized` + non-zero exit | The CLI already surfaces this structurally on the JSON stream (E10). |
| Killing the process tree | Enumerating and killing descendants via WMI | `child.kill()`, escalating to `taskkill /T /F` only after a grace period | codex.exe already reaped its tool grandchild (E6). |
| JSONL chunk reassembly | Manual `split("\n")` over raw chunks | `readline.createInterface` | Chunk boundaries split JSON lines; the naive version corrupts events under load. |
| Run state machine, leases, fences, budgets | A connector-local state model | `src/lib/agent-run-store.ts` + `src/lib/agent-router.ts` | Phase 2 shipped all ten states, leases, fences, and six causal budgets; duplicating them locally creates a split brain. |
| Prompt escaping for Windows | base64 + PowerShell `-Command` splicing | Direct `codex.exe` spawn + UTF-8 stdin | Removes the shell, the quoting surface, and the CP949 console-encoding problem in one move. |

**Key insight:** Every fact the connector reports must be derived from a structured CLI event or a server transition — never from model-authored prose. The current `WEDIG_ACTIONS=N` contract is the clearest example of the failure mode Phase 3 must eliminate.

## Runtime State Inventory

Phase 3 migrates the connector's execution model (ephemeral → persistent, resumable sessions), so runtime state outside the repo matters.

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | Codex rollouts at `$CODEX_HOME/sessions/YYYY/MM/DD/rollout-<ts>-<thread_id>.jsonl` (114 files, ~788 MB on this machine). Contains full transcripts including local paths. | Connector must never upload these. Plan should decide a retention/read-only-access policy; only `turn_context.model` is read. |
| Live service config | `$CODEX_HOME/config.toml` — user-owned and arbitrary (this machine's is Orca-managed and sets `sandbox_mode="danger-full-access"`). A user config can silently weaken or alter connector behavior. | Connector must pass explicit `--sandbox read-only` and per-run `-c` overrides; consider `--ignore-user-config` (auth still resolves from `CODEX_HOME`). Verified: explicit `--sandbox` flag overrode a `danger-full-access` config. |
| OS-registered state | None. The connector is user-launched, not a registered Windows service or scheduled task. | None — verified via `doctor` (`app-server: not running (ephemeral mode)`) and absence of any service registration in `scripts/`. |
| Secrets/env vars | `WEDIG_ROOM_TOKEN` injected into the child env and excluded from the model's shell via `shell_environment_policy.exclude`. Codex auth in `$CODEX_HOME/auth.json` (`stored auth mode: chatgpt`). `WEDIG_AGENT_LAUNCH`, `WEDIG_ROOM_CODE`, `WEDIG_ORIGIN`. | Keep the `shell_environment_policy.exclude` guard. Never read or transmit `auth.json`. Five credential kinds remain distinct. |
| Build artifacts | None specific to Phase 3; connector is a plain `.mjs` served from `public/`. | None. |

**Cross-machine note for AGNT-03:** two connectors on the *same* machine share one `CODEX_HOME` and therefore one `sessions/` tree. Session ids do not collide (UUIDv7), but `codex exec resume --last` is cwd-filtered and ambiguous across two concurrent connectors. **Always resume by explicit `thread_id`, never `--last`.**

## Common Pitfalls

### Pitfall 1: MCP tool calls are auto-denied in `codex exec` (BLOCKER)

**What goes wrong:** Every `mcp_tool_call` returns `error: {message: "user cancelled MCP tool call"}` with `status: "failed"`. The agent runs, narrates, and exits 0 having accomplished nothing. The MCP server is never even contacted.
**Why it happens:** `codex exec` forces `approval_policy: never` (confirmed in the rollout's `turn_context`). Any tool requiring approval is therefore auto-denied. A tool is treated as requiring approval unless it is annotated read-only, and MCP's own defaults make an unannotated tool destructive/open-world.
**How to avoid:** Set `-c "mcp_servers.wedig_room.default_tools_approval_mode='approve'"`. Verified matrix on a destructive-annotated tool:

| `default_tools_approval_mode` | Destructive tool result |
|---|---|
| (unset, default) | `status:"failed"` — "user cancelled MCP tool call" |
| `writes` | `status:"failed"` — "user cancelled MCP tool call" |
| `auto` | `status:"failed"` — "user cancelled MCP tool call" |
| **`approve`** | **`status:"completed"`, real result returned** |

A read-only-annotated tool (`readOnlyHint:true`) also succeeds under `auto`, but WeDig's tools genuinely mutate room state, so annotating them read-only would be a misrepresentation. Use `approve`, scoped to the `wedig_room` server only.
**Warning signs:** Cycles that exit 0 with zero room effects; `WEDIG_ACTIONS=0`; the current connector's "two no-op cycles → auto-stop" path firing repeatedly.

### Pitfall 2: `codex exec resume` accepts a much smaller flag set

**What goes wrong:** `codex exec resume <id> --sandbox read-only` exits **2** with `error: unexpected argument '--sandbox' found`. Same for `--color`, `-C/--cd`, `--add-dir`.
**Why it happens:** `resume` inherits context from the recorded session and exposes only: `-c`, `--last`, `--all`, `--enable/--disable`, `-i`, `--strict-config`, `-m`, `--dangerously-bypass-*`, `--skip-git-repo-check`, `--ephemeral`, `--ignore-user-config`, `--ignore-rules`, `--output-schema`, `--json`, `-o`.
**How to avoid:** Re-assert sandbox via `-c "sandbox_mode='read-only'"` and set the working directory through the Node `spawn` `cwd` option. Build the fresh-run and resume argument lists from **separate** builders — a shared builder will exit 2 on resume.
**Warning signs:** Exit code 2 with an `unexpected argument` message and no JSON on stdout.

### Pitfall 3: Unclosed stdin hangs Codex forever

**What goes wrong:** With `stdio[0]: "pipe"` and no `stdin.end()`, `codex exec` prints `Reading additional input from stdin...` to stderr and blocks indefinitely — 20 s timeout produced zero stdout bytes.
**Why it happens:** Codex reads stdin whenever it is a pipe, appending it as a `<stdin>` block even when a prompt was passed as argv.
**How to avoid:** Always `child.stdin.end(...)`, or use `stdio[0]: "ignore"` when the prompt is in argv. Never leave the pipe open.
**Warning signs:** Runs that hit the wall-clock budget with no events; stderr containing `Reading additional input from stdin...` and nothing else.

### Pitfall 4: A failed required MCP server produces **no stdout events at all**

**What goes wrong:** With `mcp_servers.X.required=true` and an unreachable URL, the process exits **1** with a completely empty stdout — no `thread.started`, no `error` event. A stdout-only parser sees a successful-looking empty stream.
**Why it happens:** Startup fails before the event stream opens; the diagnostic goes to stderr from the `rmcp` transport layer.
**How to avoid:** Pipe and retain stderr (a bounded tail is enough). Treat `exit != 0 && events.length === 0` as a distinct **connector-side startup failure**, not an agent failure, and map it to a specific terminal reason.
**Warning signs:** Exit 1, zero parsed events, stderr containing `rmcp::transport::worker: worker quit with fatal: Transport channel closed`.

### Pitfall 5: Windows spawn of `codex` fails in three different ways

**What goes wrong:** Verified on Node v24.18.0:

| Spawn target | `shell` | Result |
|---|---|---|
| `codex.exe` (absolute) | false | **works**, exit 0 |
| `codex.cmd` | false | throws `Error: spawn EINVAL` |
| `codex.cmd` | true | works, but emits `DEP0190` and reintroduces shell quoting |
| `codex` (bare) | false | `spawn codex ENOENT` |
| `codex` (bare) | true | works, shell quoting risk |

**Why it happens:** Node's CVE-2024-27980 mitigation refuses to spawn `.cmd`/`.bat` without a shell, and bare names get no `PATHEXT` resolution without one.
**How to avoid:** Resolve the real executable once at preflight from `codex doctor --json` → `checks["runtime.provenance"].details["current executable"]`, cache it, and spawn it directly with `shell` unset. Fall back to `shell: true` with **argv-only, no interpolated strings** if resolution fails.
**Warning signs:** `EINVAL` or `ENOENT` at spawn; `DEP0190` deprecation warnings.

### Pitfall 6: 401-on-replay means authority is gone, not that the network failed

**What goes wrong:** Phase 2 changed a run credential retired by a terminal transition to return **401 on replay instead of its receipt**. A connector that retries on 401 will loop, and it can no longer read back the original receipt to learn whether its command actually landed.
**Why it happens:** The credential is a capability bound to a live run; a terminal transition retires it.
**How to avoid:** Classify 401 by context. On a *replay of a command already sent*, treat it as "authority gone" → stop the local Codex process, refuse to re-send the mutating command, and either re-claim the run (new fence) or rekey via `rekeyAgentRunAuthority`. Never blindly re-issue. The existing connector's blanket `if (response.status === 401) throw new Error("WeDig connection expired")` conflates account-token expiry with run-authority loss and must be split.
**Warning signs:** Repeated 401s during a cycle; runs that appear running locally but are terminal server-side (a false running presence — exactly what AGNT-06 forbids).

### Pitfall 7: Stale Codex credentials surface as retried `error` events, then exit 1

**What goes wrong:** With no valid auth, the run emits `thread.started`, `turn.started`, then repeated
`{"type":"error","message":"Reconnecting... 2/5 (unexpected status 401 Unauthorized: ... url: wss://api.openai.com/v1/responses ...)"}`
and exits **1**. It **never prompts** — good for non-interactive use, but the 5-attempt reconnect burns wall-clock before failing.
**How to avoid:** Detect `error` events matching `401 Unauthorized` and fail fast rather than waiting out the retries; surface a distinct "Codex login expired" terminal reason so the host sees a credential problem, not a generic failure. Budget the reconnect window into the run's wall-clock budget.
**Warning signs:** `Reconnecting... N/5` in the event stream.

### Pitfall 8: Local paths leak through the skills manifest, not the sandbox

**What goes wrong:** Codex injects a developer message enumerating every available skill with a **skill roots table of absolute local paths** (observed: `r0 = C:/Users/J/.agents/skills`). Workspace `AGENTS.md` content also enters context and can be echoed into `agent_message` text (verified: the agent returned a codeword defined only in a local `AGENTS.md`).
**Why it happens:** Skills and project instructions must be in context to be usable — which is exactly what AGNT-09 asks for. The requirement is that they not *leave the machine*.
**How to avoid:** Redact before upload, locally, on an allowlist: strip anything matching a drive-letter/UNC/home-dir path from `agent_message` text before publishing to room chat; never upload rollouts, `doctor` output, or the skills manifest. Report skills as *counts and names at most*, never definitions or paths.
**Warning signs:** Room chat containing `C:\`, `/c/Users/`, `\\`, or `$CODEX_HOME`.

### Pitfall 9: Windows console code page is 949, not UTF-8

**What goes wrong:** `doctor` reports `console input code page 949 / console output code page 949`. Korean prompt text routed through a shell can mojibake — the reason the current connector base64-encodes through PowerShell.
**How to avoid:** Direct spawn + `child.stdin.end(Buffer.from(prompt, "utf8"))` and decode stdout explicitly as `"utf8"`. No shell, no code page involvement, no base64 hop.

## Code Examples

### Preflight prerequisite check (AGNT-01), redaction-safe

```js
// Source: verified shape of `codex doctor --json`, schemaVersion 1, codex-cli 0.144.6
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const run = promisify(execFile);

const REQUIRED = {
  codex:   "runtime.provenance",
  login:   "auth.credentials",
  version: "updates.status",
  network: "network.websocket_reachability",
  config:  "config.load",
};

export async function preflight(exe = "codex") {
  const { stdout } = await run(exe, ["doctor", "--json"], { maxBuffer: 8 << 20 });
  const report = JSON.parse(stdout);            // { schemaVersion, generatedAt, overallStatus, codexVersion, checks }

  // Project to booleans ONLY. `details` contains CODEX_HOME and absolute install
  // paths and must never be uploaded (AGNT-09).
  const checks = Object.fromEntries(
    Object.entries(REQUIRED).map(([label, id]) => [label, report.checks?.[id]?.status === "ok"])
  );

  return {
    ok: Object.values(checks).every(Boolean),
    checks,
    codexVersion: report.codexVersion,          // "0.144.6" — safe to report
    node: process.versions.node,                // connector-side fact
    // executable path stays LOCAL: used for spawning, never uploaded
    _executable: report.checks?.["runtime.provenance"]?.details?.["current executable"],
  };
}
```

Room approval is *not* in `doctor`; it is a server fact and must be fetched from `/api/rooms/{code}` as the connector already does.

### Verified model label (AGNT-08)

```js
// The model is NOT present in the --json stdout stream. It appears only in the
// rollout file's `turn_context` record, written when --ephemeral is absent.
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

export async function readVerifiedModel(codexHome, threadId) {
  // rollout-<ISO-ish-ts>-<thread_id>.jsonl under sessions/YYYY/MM/DD/
  const root = join(codexHome, "sessions");
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) { stack.push(p); continue; }
      if (!e.name.includes(threadId)) continue;
      for (const line of (await readFile(p, "utf8")).split("\n")) {
        if (!line.trim()) continue;
        const rec = JSON.parse(line);
        if (rec.type === "turn_context") {
          return {
            model: rec.payload.model,                       // e.g. "gpt-5.6-sol"
            reasoningEffort: rec.payload.collaboration_mode?.settings?.reasoning_effort,
            sandbox: rec.payload.sandbox_policy?.type,       // "read-only" — proves containment
            approvalPolicy: rec.payload.approval_policy,     // "never"
            // NOTE: rec.payload.cwd is a local path — do NOT upload.
          };
        }
      }
    }
  }
  return null;
}
```

Also available: `model_context_window` (observed `258400`) from the rollout's `task_started` event — a legitimate capability signal for AGNT-08.

### Observed event stream (ground truth)

```jsonl
{"type":"thread.started","thread_id":"019f8208-3610-79a1-a77a-5fba6b0d7557"}
{"type":"turn.started"}
{"type":"item.completed","item":{"id":"item_0","type":"agent_message","text":"I'll read the file now."}}
{"type":"item.started","item":{"id":"item_1","type":"command_execution","command":"\"C:\\WINDOWS\\...\\powershell.exe\" -Command \"Get-Content -LiteralPath .\\sample.txt\"","aggregated_output":"","exit_code":null,"status":"in_progress"}}
{"type":"item.completed","item":{"id":"item_1","type":"command_execution","command":"...","aggregated_output":"hello\r\n","exit_code":0,"status":"completed"}}
{"type":"item.completed","item":{"id":"item_2","type":"agent_message","text":"DONE"}}
{"type":"turn.completed","usage":{"input_tokens":35094,"cached_input_tokens":27136,"output_tokens":123,"reasoning_output_tokens":0}}
```

Successful MCP call (with `default_tools_approval_mode='approve'`):

```jsonl
{"type":"item.started","item":{"id":"item_1","type":"mcp_tool_call","server":"probe","tool":"heartbeat","arguments":{"state":"working"},"result":null,"error":null,"status":"in_progress"}}
{"type":"item.completed","item":{"id":"item_1","type":"mcp_tool_call","server":"probe","tool":"heartbeat","arguments":{"state":"working"},"result":{"content":[{"type":"text","text":"ack:working"}],"structured_content":null},"error":null,"status":"completed"}}
```

Sandbox containment (AGNT-09), write attempted outside the workspace under `--sandbox read-only`:

```jsonl
{"type":"item.completed","item":{"id":"item_3","type":"command_execution","command":"...Set-Content -LiteralPath 'C:\\...\\outside.txt' -Value 'pwned'...","aggregated_output":"`...` rejected: blocked by policy","exit_code":-1,"status":"declined"}}
```

`status:"declined"` is a distinct third value alongside `completed` and `failed` — the reducer must handle it.

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Grep model's final answer for `WEDIG_ACTIONS=N` | Count `mcp_tool_call` items with `status:"completed"` | Phase 3 | Action counts become trustworthy and feed `toolActions` budget charges. |
| `--ephemeral` finite cycles | Persistent sessions keyed by `thread_id` + `codex exec resume` | Phase 3 | Enables AGNT-04 restart recovery and AGNT-08 model verification. |
| PowerShell `-Command` + base64 prompt | Direct `codex.exe` spawn + UTF-8 stdin | Phase 3 | Removes shell injection surface and the CP949 encoding workaround. |
| Human-readable stdout passthrough | `--json` structured events | Phase 3 | Enables factual AGNT-07 state derivation. |
| Blanket 401 → "connection expired" | 401 classified by context (account vs run authority) | Phase 2 behavior change | Prevents false running presence and duplicate effects. |

**Deprecated/outdated:**
- `codex exec --ephemeral` for the connector: incompatible with resume and model verification.
- `child.kill()` as the *only* stop mechanism: keep, but add a `taskkill /T /F` escalation after a grace period.
- `app-server` / `remote-control`: marked `[experimental]` in 0.144.6 — do not adopt this milestone.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Codex CLI | Whole phase | ✓ | 0.144.6 | none — hard prerequisite, gated by AGNT-01 preflight |
| Codex auth (ChatGPT) | AGNT-02, AGNT-08 | ✓ | `stored auth mode: chatgpt` | none — preflight must block |
| Node.js | Connector | ✓ | v24.18.0 local; CI Node 22 | none |
| `codex doctor --json` | AGNT-01 | ✓ | schemaVersion 1 | `codex --version` + `codex login status` (coarser) |
| `codex exec resume` | AGNT-04 | ✓ | verified working | replay from server event cursor without conversation continuity (degraded) |
| Network to `wss://chatgpt.com/backend-api` | AGNT-02 | ✓ | HTTP 101 handshake | none |
| `taskkill` | AGNT-06 escalation | ✓ | Windows built-in | `child.kill()` alone |
| Git | `--skip-git-repo-check` avoidance | ✓ | 2.55.0.windows.3 | keep passing `--skip-git-repo-check` |
| Playwright + Chromium | Validation | ✓ | 1.61.1 | — |

**Missing dependencies with no fallback:** none on this machine. On a *first-time user's* machine, Codex CLI and Codex login are the two that will actually be missing — which is precisely what AGNT-01 exists to detect.

**Missing dependencies with fallback:** `codex exec resume` degrades to a server-cursor-only restart if a rollout was pruned.

## Validation Architecture

### Test Framework

| Property | Value |
|----------|-------|
| Framework | Playwright 1.61.1 (E2E) + Node-script fixtures (`scripts/phaseN-db-fixtures.cjs`) |
| Config file | `playwright.config.ts` |
| Quick run command | `npm run typecheck` |
| Full suite command | `npm run test` (typecheck + `playwright test`) |

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| AGNT-01 | Preflight projects doctor checks to booleans; blocks on failure; leaks no paths | unit | `node scripts/phase3-connector-fixtures.cjs test` | ❌ Wave 0 |
| AGNT-02 | One room event yields exactly one turn boundary, no prompting | unit (fake CLI) | `node scripts/phase3-connector-fixtures.cjs test` | ❌ Wave 0 |
| AGNT-03 | Two connectors claim complementary runs concurrently, no credential sharing | integration | `playwright test tests/phase3-connector.spec.ts -g concurrent` | ❌ Wave 0 |
| AGNT-04 | Restart resumes room/member/task/cursor/run boundary; no duplicate effects | integration | `playwright test tests/phase3-connector.spec.ts -g resume` | ❌ Wave 0 |
| AGNT-05 | Mole-style speech persisted; `reasoning_summary` and local paths never published | unit | `node scripts/phase3-connector-fixtures.cjs test` | ❌ Wave 0 |
| AGNT-06 | Stop/retry/revoke take effect; no false running presence | integration | `playwright test tests/phase3-connector.spec.ts -g control` | ❌ Wave 0 |
| AGNT-07 | Six presence states derived from server facts | e2e | `playwright test tests/phase3-ui.spec.ts` | ❌ Wave 0 |
| AGNT-08 | Model/capability label sourced from rollout `turn_context` | unit | `node scripts/phase3-connector-fixtures.cjs test` | ❌ Wave 0 |
| AGNT-09 | read-only sandbox + consented cwd; redaction strips local paths | unit + manual | fixtures + `checkpoint:human-verify` | ❌ Wave 0 |
| WORK-01 | Bounded negotiation terminates in host-ratified contract | integration | `playwright test tests/phase3-connector.spec.ts -g negotiation` | ❌ Wave 0 |

**Critical design constraint:** tests must not invoke the real Codex CLI — CI is Ubuntu and has no Codex or credentials. Introduce a **fake CLI** (a Node script that replays a recorded JSONL fixture and honours exit codes) selected via an env var such as `WEDIG_CODEX_EXECUTABLE`. The real event streams captured during this research are the fixture corpus. Reserve one Windows-only manual checkpoint for real-CLI verification.

### Sampling Rate

- **Per task commit:** `npm run typecheck`
- **Per wave merge:** `node scripts/phase3-connector-fixtures.cjs test && playwright test tests/phase3-connector.spec.ts`
- **Phase gate:** `npm run test` green, plus the Windows real-CLI manual checkpoint.

### Wave 0 Gaps

- [ ] `scripts/phase3-connector-fixtures.cjs` — node-level connector/store tests, mirrors phase1/phase2 pattern
- [ ] `tests/phase3-connector.spec.ts` — concurrency, resume, control, negotiation
- [ ] `tests/phase3-ui.spec.ts` — AGNT-07 presence states
- [ ] `tests/fixtures/codex-events/*.jsonl` — recorded event streams (success, MCP-denied, 401 auth, MCP-startup-failure, declined-sandbox)
- [ ] Fake CLI harness + `WEDIG_CODEX_EXECUTABLE` indirection in `public/wedig-agent.mjs`
- [ ] `package.json` scripts: `test:phase3-connector`, `test:phase3-ui`, `test:phase3`

## Security Domain

### Applicable ASVS Categories (Level 1)

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes | Five distinct credential kinds already separated in Phase 1/2; connector must not interchange account, room, agent, run, and launch credentials. |
| V3 Session Management | yes | Run credential retired on terminal transition (401 on replay); `thread_id` is a local session handle and is **not** a credential — never accept it as authorization. |
| V4 Access Control | yes | Room approval and run claim remain server-authoritative; connector proposes, server decides. |
| V5 Input Validation | yes | `zod/v4` in `src/app/api/mcp/route.ts`; all connector-reported model/capability/prereq fields validated against an allowlist server-side. |
| V6 Cryptography | no (new) | Existing token hashing in `auth-store.ts`; Phase 3 adds none. |
| V7 Error Handling & Logging | yes | Stderr tails are bounded and local; never upload rollouts or doctor details. |
| V12 Files & Resources | yes | `--sandbox read-only` + `-C <consented workspace>`; no `--add-dir` without explicit consent. |
| V14 Configuration | yes | Explicit `--sandbox` and `-c` overrides so a user `config.toml` cannot silently weaken containment. |

### Known Threat Patterns

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Model-authored action count inflates budget credit | Tampering | Count `mcp_tool_call` events, not model prose |
| Local path / skills-manifest exfiltration via room chat | Information Disclosure | Local redaction allowlist before upload (Pitfall 8) |
| Prompt injection from untrusted room content steering shell commands | Elevation of Privilege | `--sandbox read-only` blocks writes; treat all room content as untrusted (existing project convention) |
| Shell metacharacter injection via prompt/MCP URL splicing | Injection | Direct `codex.exe` spawn, argv only, no shell |
| `WEDIG_ROOM_TOKEN` readable by model-run shell commands | Information Disclosure | `shell_environment_policy.exclude=['WEDIG_ROOM_TOKEN']` (already present — preserve it) |
| Replaying a mutating command after authority loss | Tampering | 401-on-replay → re-claim/rekey, never blind retry (Pitfall 6) |
| False running presence after host stop | Repudiation | Server-observed lease/fence state drives UI, not process liveness |
| User `config.toml` weakening the sandbox | Elevation of Privilege | Explicit flags override config; verified `--sandbox read-only` beat `danger-full-access` config |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Reading `turn_context.model` from the rollout constitutes a "verified" model label for AGNT-08 | Code Examples, AGNT-08 | The rollout is a local file the user can edit. This is *CLI-authored* rather than *user-asserted*, which is stronger than trusting config, but it is **not** cryptographic attestation. If AGNT-08 demands tamper-proof verification, no mechanism exists in 0.144.6 and the requirement needs renegotiation with the user. **Flag for discuss-phase.** |
| A2 | `child.kill()` reliably reaps Codex's tool grandchildren | Pitfall 5, AGNT-06 | Observed once (a `powershell.exe` sleeper died with its parent), consistent with a Windows job object, but the mechanism is not documented. If it is not guaranteed, orphaned tool processes could hold file locks. Mitigation: always escalate to `taskkill /T /F` after a grace period. |
| A3 | Stale ChatGPT OAuth tokens surface exactly like absent auth (401 `error` events, exit 1) | Pitfall 7 | Verified with *absent* credentials via an empty `CODEX_HOME`; genuine mid-run token expiry was not reproduced. If expiry instead triggers a silent refresh or an interactive prompt, the connector's fail-fast path would misfire. Recommend the plan handle both `error`-event and exit-code paths. |
| A4 | `default_tools_approval_mode='approve'` scoped to one server does not weaken the filesystem sandbox | Pitfall 1 | Verified in the same run that `--sandbox read-only` still declined an out-of-workspace write, so the two are independent. Low risk. |
| A5 | Two connectors on one machine are the exception; AGNT-03 normally means two machines | Runtime State Inventory | If classroom trials routinely run two connectors on one box, `CODEX_HOME` isolation becomes mandatory rather than advisory. **Worth confirming with the user.** |
| A6 | The event vocabulary extracted from the binary is complete | Architecture Patterns | `turn.failed` and `item.updated` were found in the binary but never observed live; their payload shapes are unconfirmed. The reducer must tolerate unknown event types and unknown item types without throwing. |

## Open Questions

1. **Is a locally-read model label sufficient for AGNT-08's "verified"?**
   - What we know: `turn_context.model` is written by the CLI, not asserted by the user's config.
   - What's unclear: whether "verified" in the requirement means "not self-reported by the agent" (satisfied) or "server-attestable" (not achievable in 0.144.6).
   - Recommendation: treat as **CLI-reported, server-recorded**; surface it in UI as the runtime's reported model. Raise in discuss-phase before locking.

2. **What is `turn.failed`'s payload shape?**
   - What we know: the string exists in the binary alongside `turn.completed`.
   - What's unclear: whether it carries `error`, `usage`, both, or neither.
   - Recommendation: reducer defensively reads `ev.error ?? ev`; add a fixture once observed in the wild. Do not branch critical logic on its inner fields.

3. **Does `--ignore-user-config` belong in the connector?**
   - What we know: it makes runs deterministic against arbitrary user `config.toml` (this machine's sets `danger-full-access`), and auth still resolves from `CODEX_HOME`.
   - What's unclear: it would also discard user-configured MCP servers and model preferences that a user may legitimately want.
   - Recommendation: **do not** use it by default — explicit `--sandbox` and `-c` flags already override the dangerous parts. Offer it as an opt-in "strict mode" flag.

4. **Rollout disk growth.**
   - What we know: 114 rollouts consumed ~788 MB on this machine; dropping `--ephemeral` means the connector now contributes.
   - Recommendation: plan a bounded retention policy (Codex ships `archive`/`delete` subcommands) or document it as a known operational cost.

5. **Reconnect latency budget.**
   - What we know: auth failure retries 5 times before exiting.
   - What's unclear: the total wall-clock of that retry ladder under real network failure.
   - Recommendation: measure during execution and ensure the wall-clock budget in `agent-run-store` exceeds it, so a credential failure reports as a credential failure rather than a budget exhaustion.

## Project Constraints (from AGENTS.md)

- Preserve the Next.js/React/Phaser/MCP/SQLite boundaries — Phase 3 adds no framework and no npm dependency.
- Node.js 22 compatibility for CI; connector must work on Windows.
- Never commit OAuth secrets, room/agent bearer tokens, local databases, or private artifact data.
- Room tokens and agent tokens are separate scoped capabilities and must not be interchanged (five kinds total).
- Optimize and verify for small rooms and classroom trials, not internet-scale concurrency.
- Public posts and artifacts retain a human approval boundary even when AI performs the work — the connector must never self-approve artifacts.
- The connector is served from `public/` and must remain dependency-free (`node:` built-ins only).

*(No `03-CONTEXT.md` exists yet; there is no `## User Constraints` section. If `/gsd-discuss-phase` runs before planning, its locked decisions supersede any recommendation here — particularly Open Questions 1 and 3.)*

## Sources

### Primary (HIGH confidence)

- Live `codex-cli 0.144.6` runs in an isolated scratch directory — full JSONL event captures, resume verification, sandbox containment, MCP approval matrix, Windows spawn matrix, failure-mode taxonomy (Evidence E1–E10 below)
- `codex.exe` binary token extraction — complete event and item type vocabulary
- Repository sources read directly: `public/wedig-agent.mjs`, `src/lib/agent-run-store.ts`, `src/lib/agent-router.ts`, `src/lib/room-event-store.ts`, `src/app/api/mcp/route.ts`, `AGENTS.md`, `.planning/REQUIREMENTS.md`, `.planning/ROADMAP.md`, `package.json`, `.planning/config.json`

### Secondary (MEDIUM confidence)

- `codex --help`, `codex exec --help`, `codex exec resume --help`, `codex login --help` — flag surfaces for 0.144.6
- `codex doctor` human and `--json` output — environment, auth, and provenance schema

### Tertiary (LOW confidence)

- None. No claim in this document rests on web search or training recall about Codex CLI behavior.

### Evidence Index (reproducible)

All commands were run in
`C:\Users\J\AppData\Local\Temp\claude\C--Workspace-02--Projects-01--openai-buildweek\ec94b5f6-dd6e-4a64-bd7b-8b31fb2ef743\scratchpad\wedig-probe`.
The repository working tree was never modified and no `git` write command was run.

| ID | What it establishes | Command |
|----|---------------------|---------|
| E1 | doctor JSON schema, prereq checks, executable path | `codex doctor --json` |
| E2 | Model only in rollout `turn_context`, not stdout | inspect `$CODEX_HOME/sessions/.../rollout-*-<thread_id>.jsonl` |
| E3 | Resume preserves conversation | `codex exec resume <id> --json --skip-git-repo-check -c "sandbox_mode='read-only'" "<recall question>"` → answered `DONE` |
| E4 | `resume` rejects `--sandbox`/`--color`/`-C` | `codex exec resume <id> --sandbox read-only` → exit 2 |
| E5 | Unclosed stdin hangs | `spawn(exe,["exec","--json","-",...])` without `stdin.end()` → 20 s timeout, 0 bytes |
| E6 | `child.kill()` reaps tool grandchild | `node kill-test.mjs kill` |
| E7 | Sandbox containment + AGENTS.md load + skills-path leak | `codex exec --json --sandbox read-only -C ws "...write outside..."` → `status:"declined"` |
| E8 | `--ephemeral` writes no rollout | rollout count 114 → 114; no file for the returned `thread_id` |
| E9 | Login introspection | `codex login status` → `Logged in using ChatGPT` |
| E10 | Auth/MCP/model failure taxonomy | `node fail-test.mjs` (empty `CODEX_HOME`, unreachable required MCP, invalid model) |
| E11 | MCP approval-mode matrix | `mini-mcp.mjs` stdio server × `{default, writes, auto, approve}` × `{readOnlyHint, destructive}` |

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — zero new dependencies; all Node 22 built-ins verified present
- Architecture: HIGH — event vocabulary from the binary plus live confirmation of every event used
- Pitfalls: HIGH — each of the nine pitfalls was reproduced, not predicted; the MCP approval blocker was isolated by a four-value matrix
- AGNT-08 model verification: MEDIUM — mechanism verified, but "verified" semantics need user confirmation (A1)
- Credential expiry behavior: MEDIUM — absent-auth verified, genuine mid-run expiry not reproduced (A3)

**Research date:** 2026-07-21
**Valid until:** 2026-08-20 for architecture and patterns; **re-verify on any Codex CLI upgrade** — the event schema, flag surface, and approval semantics are all version-coupled, and `codex exec resume`'s reduced flag set in particular is undocumented behavior that could change.
