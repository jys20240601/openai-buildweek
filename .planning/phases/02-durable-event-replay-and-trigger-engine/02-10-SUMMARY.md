---
phase: 02-durable-event-replay-and-trigger-engine
plan: "10"
subsystem: trigger-engine
tags: [routing, wakeups, budgets, sqlite, rest, mcp]
requires:
  - phase: 02-09
    provides: fenced run lifecycle, durable terminal history, and REST/MCP run parity
provides:
  - pure server-owned typed target policy with self-exclusion and content-independent routing
  - atomic wakeup emission inside assignment, mention, artifact review, and revision transactions
  - six independent causal budgets that terminate once with an allowlisted reason
  - bounded budget projection shared by REST and MCP
affects: [connector, host-run-ui, scheduler, artifact-review]
tech-stack:
  added: []
  patterns: [pure routing policy module, canonical-id candidate filtering, causal lineage inheritance, first-reason budget evaluation]
key-files:
  created:
    - src/lib/agent-router.ts
  modified:
    - src/lib/agent-run-store.ts
    - src/lib/room-event-store.ts
    - src/lib/collab-store.ts
    - src/lib/db.ts
    - src/app/api/mcp/route.ts
    - src/app/api/rooms/[code]/runs/[runId]/route.ts
    - src/app/api/rooms/_shared.ts
    - tests/phase2-events.spec.ts
key-decisions:
  - "Routing eligibility is keyed on a typed server-chosen origin rather than the event type alone, so the calling store function — not any payload text — decides whether a mutation may wake anyone."
  - "Candidate member ids must match a canonical identifier shape; any candidate carrying spaces, mentions, or operators is discarded rather than trusted."
  - "Wakeups carry causal lineage columns so a run claimed long after its source mutation still inherits the chain's depth, revision, and retry counters."
  - "Budget termination revokes run authority, so a post-termination command is answered 401 by the credential gate rather than repeating the 409 budget conflict."
patterns-established:
  - "Routing runs inside the mutation's own transaction; one ineligible target rolls back the source effect, its event, and every sibling wakeup."
  - "checkRunBudgets evaluates all six ceilings in one fixed order so an exhausted chain always reports the same first reason."
  - "A chain that hits the causation or revision ceiling records one agent.wakeup.suppressed event instead of creating another wakeup."
requirements-completed: [EVNT-02, EVNT-05]
coverage:
  - id: D1
    description: "Only assignment, direct mention, artifact review, artifact revision, and host retry create typed targeted wakeups; the actor, broadcast, presence, diagnostic, and governance mutations never do."
    requirement: EVNT-02
    verification:
      - kind: unit
        ref: "tests/phase2-events.spec.ts#EVNT-02 typed routing matrix targets only eligible members and never the actor"
        status: pass
      - kind: e2e
        ref: "tests/phase2-events.spec.ts#EVNT-02 a real assignment wakes the approved owner once and replay adds no wakeup"
        status: pass
    human_judgment: false
  - id: D2
    description: "Prompt, chat, artifact, and tool text cannot authorize a wakeup, broaden targets, or raise a ceiling."
    requirement: EVNT-02
    verification:
      - kind: unit
        ref: "tests/phase2-events.spec.ts#EVNT-02 untrusted text cannot grant scope choose targets or raise ceilings"
        status: pass
      - kind: e2e
        ref: "tests/phase2-events.spec.ts#EVNT-05 REST and MCP publish one bounded budget projection that clients cannot raise"
        status: pass
    human_judgment: false
  - id: D3
    description: "Multi-target routing is all-or-nothing and duplicate source processing creates no additional wakeup."
    requirement: EVNT-02
    verification:
      - kind: integration
        ref: "tests/phase2-events.spec.ts#EVNT-02 targeted wakeups commit atomically and duplicate source processing adds none"
        status: pass
    human_judgment: false
  - id: D4
    description: "Turn, wall-clock, tool, retry, revision, and causation-depth ceilings each terminate once with their own allowlisted reason and no child wakeup."
    requirement: EVNT-05
    verification:
      - kind: unit
        ref: "tests/phase2-events.spec.ts#EVNT-05 every causal budget stops once with its own allowlisted reason"
        status: pass
      - kind: e2e
        ref: "tests/phase2-events.spec.ts#EVNT-05 an exhausted turn budget terminates the run once and spawns no child wakeup"
        status: pass
    human_judgment: false
  - id: D5
    description: "REST and MCP expose identical bounded budget projections and error codes while Phase 1 mutations stay authorized and idempotent."
    requirement: EVNT-05
    verification:
      - kind: e2e
        ref: "tests/phase2-events.spec.ts#EVNT-05 REST and MCP publish one bounded budget projection that clients cannot raise"
        status: pass
      - kind: integration
        ref: "npm run test:phase1-workflow"
        status: pass
      - kind: other
        ref: "npm run typecheck"
        status: pass
    human_judgment: false
duration: 9min
completed: 2026-07-21
status: complete
---

# Phase 2 Plan 10: Server-Owned Targeted Routing and Causal Budgets Summary

**Room mutations now wake exactly the intended approved members inside one transaction, and every causal chain stops at a server-owned ceiling with one truthful reason.**

## Performance

- **Duration:** 9 min
- **Started:** 2026-07-20T17:09:29Z
- **Completed:** 2026-07-20T17:18:48Z
- **Tasks:** 3
- **Files modified:** 9

## Accomplishments

- Added `src/lib/agent-router.ts` as a pure policy module owning typed target derivation, self-exclusion, candidate-shape validation, and the six-ceiling budget check.
- Wired atomic routing into the real assignment, direct-mention, artifact-submission, and artifact-rejection transactions so a source effect, its event, and all wakeups share one commit.
- Gave wakeups causal lineage columns through migration 11, so a run claimed later still inherits the chain's depth, revision, and retry counters.
- Charged turn and server-clamped tool counters on accepted run commands, derived wall time from server timestamps, and terminated exhausted runs once with an allowlisted reason.
- Published a bounded budget projection through the shared REST and MCP run views and mapped `BUDGET_EXHAUSTED` to one stable code on both transports.

## Task Commits

1. **Pin the routing matrix, self-exclusion, and all budget ceilings** - `9866fdf` (test)
2. **Deliver atomic typed wakeup routing** - `35d7396` (feat)
3. **Enforce causal budgets and transport parity** - `aa84a05` (feat)

## Files Created/Modified

- `src/lib/agent-router.ts` - Typed origins, target derivation, canonical-id filtering, budget evaluation, wakeup insertion, and actor lineage lookup.
- `src/lib/agent-run-store.ts` - Budget enforcement, counter charging, lineage inheritance at claim, and budget terminal records.
- `src/lib/collab-store.ts` - Routing inside assignment, mention, artifact submission, and artifact rejection transactions.
- `src/lib/room-event-store.ts` - `agent.run.budget_exhausted` and `agent.wakeup.suppressed` durable event types.
- `src/lib/db.ts` - Migration 11 adding wakeup causal lineage columns and a source index.
- `src/app/api/rooms/[code]/runs/[runId]/route.ts` - Server-clamped `toolActions` charge input.
- `src/app/api/mcp/route.ts` - MCP tool parity for tool charges and the budget error code.
- `src/app/api/rooms/_shared.ts` - Stable `BUDGET_EXHAUSTED` REST mapping.
- `tests/phase2-events.spec.ts` - Target matrix, injection, atomicity, duplicate-delivery, six-budget, and parity coverage.

## Decisions Made

- Routing keys on a typed server-chosen origin, not the event type alone, so the calling store function decides eligibility and no payload text can reach the decision.
- Candidate ids must match a canonical identifier shape, which discards injected mentions, instructions, and SQL fragments before any membership lookup.
- Wall-clock budget starts when a connector claims the work rather than when it was queued, so a long-queued wakeup is not born already expired.
- A chain that reaches the causation or revision ceiling records one `agent.wakeup.suppressed` event instead of creating another wakeup, keeping termination visible without emitting noise for ordinary ineligible events.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Added migration 11 for wakeup causal lineage**
- **Found during:** Task 2 (Deliver atomic typed wakeup routing)
- **Issue:** `agent_runs` already carried the budget counters from Plan 02-08, but `agent_wakeups` had nowhere to store the causal depth, revision, and retry counters a wakeup must hand to the run that later claims it. Without this the causation-depth and revision ceilings could not be enforced across the queue boundary.
- **Fix:** Added migration 11 (`causal-wakeup-lineage`) with three additive `INTEGER NOT NULL DEFAULT 0` columns plus a source index, and updated the existing migration-count assertion from 10 to 11.
- **Files modified:** `src/lib/db.ts`, `tests/phase2-events.spec.ts`
- **Verification:** `EVNT-01 migration is idempotent and empty cursor is zero` passes.
- **Committed in:** `35d7396`

**2. [Rule 1 - Test expectation] Corrected the post-termination status assertion**
- **Found during:** Task 3 (Enforce causal budgets and transport parity)
- **Issue:** The red fixture expected a repeated post-exhaustion command to return 409 `BUDGET_EXHAUSTED`. Budget termination revokes the run credential, so the credential gate correctly answers 401 before the budget check is reached.
- **Fix:** Updated the fixture to expect 401 and added a second replay assertion proving the terminal event count and child-wakeup count stay at one and zero.
- **Files modified:** `tests/phase2-events.spec.ts`
- **Verification:** `EVNT-05 an exhausted turn budget terminates the run once and spawns no child wakeup` passes.
- **Committed in:** `aa84a05`

---

**Total deviations:** 2 auto-fixed issues.
**Impact on plan:** Neither expanded product scope. The migration was required to make the causal ceilings real across the queue boundary, and the status fix aligned the fixture with the already-decided authority-revocation contract from Plan 02-09.

## Issues Encountered

- The first budget run surfaced the 401/409 ordering above rather than a defect: authority revocation is evaluated before budget state, which is the correct precedence for a terminal run.

## Verification

- `npm run typecheck` - passed
- `npm run test:phase2-events` - 37/37 passed, including the production build
- `npm run test:phase1-workflow` - 7/7 passed

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Plan 02-11 can consume durable targeted wakeups and bounded budget projections for host run visibility.
- Phase 3 owns model execution; this plan launched no Codex process and did not rewrite the resident connector's execution loop.
- No blockers remain.

## Self-Check: PASSED

- `src/lib/agent-router.ts` exists and every declared modified file is committed.
- All three task commits (`9866fdf`, `35d7396`, `aa84a05`) are present in history.
- Type checking, all 37 Phase 2 event tests, the production build, and all 7 Phase 1 workflow projection tests pass.

---
*Phase: 02-durable-event-replay-and-trigger-engine*
*Completed: 2026-07-21*
