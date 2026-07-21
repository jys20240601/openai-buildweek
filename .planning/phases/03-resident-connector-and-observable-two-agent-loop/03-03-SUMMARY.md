---
phase: 03-resident-connector-and-observable-two-agent-loop
plan: "03"
subsystem: resident-agent-runtime
tags: [codex-cli, mcp, jsonl, process-supervision, windows]
requires:
  - phase: 03-resident-connector-and-observable-two-agent-loop
    provides: Recorded Codex event corpus, fake CLI harness, and Phase 3 policy surface
provides:
  - Shell-free Codex executable resolution and invocation
  - Structured Codex event reduction with accepted MCP action accounting
  - Bounded connector stop with Windows process-tree escalation
affects: [03-04, 03-05, 03-06, resident-connector, agent-run-control]
tech-stack:
  added: []
  patterns:
    - Direct child-process spawn with argument arrays and UTF-8 stdin
    - Defensive JSONL event reduction that discards reasoning items
    - Idempotent bounded stop shared by timeout, signal, and server control
key-files:
  created: []
  modified:
    - public/wedig-agent.mjs
    - tests/phase3-connector.spec.ts
key-decisions:
  - "Fresh and resumed Codex runs use separate argument builders because exec resume rejects working-directory, sandbox, and color flags accepted by fresh exec."
  - "Only completed mcp_tool_call events count as accepted actions; model-authored prose never contributes to the budget charge."
  - "Reasoning items are discarded at the reducer boundary and cannot enter connector results or later upload paths."
patterns-established:
  - "Supervisor outcomes distinguish connector startup, Codex login, agent failure, completion, and stop."
  - "The first stop request owns the reason and all later requests share one stop promise."
requirements-completed: [AGNT-02, AGNT-06]
coverage:
  - id: D1
    description: "Codex is spawned without a shell, receives its prompt through closed UTF-8 stdin, and enables mutating tools only for wedig_room."
    requirement: AGNT-02
    verification:
      - kind: integration
        ref: "tests/phase3-connector.spec.ts#connector builds separate shell-free exec and resume argument contracts"
        status: pass
      - kind: integration
        ref: "tests/phase3-connector.spec.ts#connector supervisor closes stdin, classifies silent startup failure, and never inserts a shell"
        status: pass
    human_judgment: false
  - id: D2
    description: "Accepted agent actions are derived from completed MCP tool-call events while private reasoning and unknown vocabulary remain non-observable."
    requirement: AGNT-02
    verification:
      - kind: unit
        ref: "tests/phase3-connector.spec.ts#connector reducer counts completed MCP calls and ignores private reasoning"
        status: pass
    human_judgment: false
  - id: D3
    description: "Stopping a Codex run settles once and escalates to a process-tree kill only after the grace period."
    requirement: AGNT-06
    verification:
      - kind: integration
        ref: "tests/phase3-connector.spec.ts#connector stop resolves once, is a no-op after close, and escalates only after grace"
        status: pass
    human_judgment: false
duration: 13min
completed: 2026-07-21
status: complete
---

# Phase 3 Plan 03: Direct Codex Supervision Summary

**The resident connector now runs Codex directly, derives accepted work from structured MCP events, and stops the complete process tree within a bounded grace period.**

## Performance

- **Duration:** 13 min
- **Started:** 2026-07-21T10:41:00+09:00
- **Completed:** 2026-07-21T10:54:14+09:00
- **Tasks:** 3
- **Files modified:** 2

## Accomplishments

- Replaced the PowerShell/base64/sentinel invocation with resolved executable spawning, separate fresh/resume argv contracts, and closed UTF-8 stdin.
- Added a defensive JSONL reducer that counts only completed MCP tool calls, distinguishes startup/login/agent failures, and never retains reasoning summaries.
- Routed timeout, signal, and host stop through one idempotent bounded stop with Windows process-tree escalation.

## Task Commits

1. **Task 1: Pin the supervision contract against the recorded corpus** - `a995499` (test)
2. **Task 2: Resolve, build, spawn, and parse** - `ffed254` (feat)
3. **Task 3: Bounded stop with escalation** - `21b8936` (fix)

## Files Created/Modified

- `public/wedig-agent.mjs` - Direct Codex resolution, argv builders, event reducer, supervisor, and bounded stop.
- `tests/phase3-connector.spec.ts` - Recorded-corpus contracts for argv, reducer, startup failures, stdin closure, and stop races.

## Decisions Made

- Kept fresh and resume argument builders separate to match the observed Codex CLI contract.
- Counted accepted actions only from completed `mcp_tool_call` events and dropped reasoning items at ingestion.
- Preserved the first stop reason while sharing one promise among timeout, signal, and repeated stop callers.

## Deviations from Plan

None - plan executed as written.

## Issues Encountered

- The initial RED suite failed because importing the old connector executed environment validation. Moving runtime startup behind an import-safe main guard resolved this as part of the planned supervisor design.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- The structured supervisor and stop handle are ready for connector handshake, trigger, recovery, and host-control plans.
- No blocker remains for 03-04.

---
*Phase: 03-resident-connector-and-observable-two-agent-loop*
*Completed: 2026-07-21*
