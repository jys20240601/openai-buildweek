# Recorded Codex event fixtures

Newline-delimited JSON streams replayed by `scripts/phase3-fake-codex.mjs` so Phase 3 can be
validated on Ubuntu CI, where no Codex CLI and no Codex credentials exist.

Every event type, item type, status value, and literal error string below is taken from the
`codex-cli 0.144.6` observations recorded in
`.planning/phases/03-resident-connector-and-observable-two-agent-loop/03-RESEARCH.md`.
Tool names and room-specific arguments are this project's own MCP surface
(`src/app/api/mcp/route.ts`); the probe used a throwaway `probe`/`heartbeat` server, so the
`server`/`tool` fields are retargeted to `wedig_room` while the envelope shape is unchanged.

## Provenance

| Fixture | Evidence ID | What it establishes | Fidelity |
|---|---|---|---|
| `success.jsonl` | E11 + Observed event stream (Code Examples) | Full happy path: `thread.started` → `turn.started` → `agent_message` → `command_execution` `in_progress`/`completed` pair → three `mcp_tool_call` items `status:"completed"` → `turn.completed` with `usage`. Feeds the `toolActions` count that replaces `WEDIG_ACTIONS=N`. | Transcribed envelope; `usage` numbers are the recorded ones |
| `mcp-denied.jsonl` | E11 (default approval-mode row) | `codex exec` runs at `approval_policy: never`, so every unannotated MCP tool returns `status:"failed"` with `error.message` exactly `user cancelled MCP tool call`. Pitfall 1. | Transcribed |
| `auth-401.jsonl` | E10, Pitfall 7 | Absent or stale Codex credentials surface as five bare `error` events carrying `Reconnecting... N/5 (unexpected status 401 Unauthorized ...)` and then exit 1 — never an interactive prompt. Drives the fail-fast credential-expiry path. | Transcribed |
| `mcp-startup-failure.jsonl` | E10, Pitfall 4 | Intentionally **empty**. A `required=true` MCP server that fails to start produces zero stdout bytes; the diagnostic goes to stderr only. Proves `exit != 0 && events.length === 0` must map to a connector-side startup failure, not an agent failure. | Transcribed (absence is the observation) |
| `sandbox-declined.jsonl` | E7 | `--sandbox read-only` blocks an out-of-workspace write: `status:"declined"`, `exit_code:-1`, aggregated output `rejected: blocked by policy`. `declined` is a third status alongside `completed` and `failed`. AGNT-09. | Transcribed |
| `skills-leak.jsonl` | E7, Pitfall 8 | An `agent_message` embedding a drive-letter path, a UNC path, and a POSIX-form home path, so the redaction allowlist has something to strip before anything reaches room chat. AGNT-05/AGNT-09. | Transcribed path forms |
| `resume.jsonl` | E3 | `codex exec resume <thread_id>` reuses the exact `thread_id` from `success.jsonl` and recalls prior conversation across processes. AGNT-04. | Transcribed |
| `unknown-vocabulary.jsonl` | Binary token extraction + Assumption A6 | `item.updated`, `turn.failed`, a `reasoning_summary` item, a `web_search` item, and one deliberately fabricated `codex.future_event`. Proves the reducer tolerates unknown event and item types without throwing, and that `reasoning_summary` is never published. | **Shape-inferred, not observed live** — see A6/Open Question 2 |

`unknown-vocabulary.jsonl` is the only fixture whose payload shapes were not confirmed by a live
run. The type names come from strings extracted from the `codex.exe` binary. Nothing in the
connector may branch on the inner fields of `turn.failed`; the fixture exists to prove tolerance,
not to pin a schema.

## Redaction and secret policy

- No fixture contains a bearer token, an OAuth secret, or any value shaped like this project's
  `oc_`/`oas_` token prefixes.
- The only absolute paths present are the published probe-sandbox paths
  (`C:/Users/J/.agents/skills`, the `wedig-probe` scratch directory) plus a synthetic
  `\\wedig-probe\share\...` UNC path that names no real host. They appear **only** in
  `skills-leak.jsonl` and `sandbox-declined.jsonl`, where being redactable is the point.
- Rollout files, `codex doctor --json` output, and the skills manifest itself are never checked
  in; they contain `CODEX_HOME` and full install paths.

## Re-recording

Re-capture on any Codex CLI upgrade. The event schema, flag surface, and approval semantics are
all version-coupled, and `codex exec resume`'s reduced flag set is undocumented behavior. Reproduce
with the Evidence Index commands in `03-RESEARCH.md`, in a scratch directory, with a scratch
`CODEX_HOME`.
