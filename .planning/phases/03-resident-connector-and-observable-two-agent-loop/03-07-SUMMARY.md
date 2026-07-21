---
phase: 03-resident-connector-and-observable-two-agent-loop
plan: "07"
subsystem: role-contracts
tags: [sqlite, negotiation, ratification, tasks, mcp, governance]
requires:
  - phase: 03-resident-connector-and-observable-two-agent-loop
    provides: Role-contract schema, bounded room events, credential policy, and targeted wakeups
provides:
  - Server-refereed two-agent role negotiation
  - Canonical overlap, gap, and convergence detection
  - Browser-host-only ratification and rejection
  - Atomic contract task and wakeup materialization
affects: [03-06, 03-08, 03-11, 03-13]
tech-stack:
  added: []
  patterns:
    - Negotiation ceilings and owner eligibility originate from server state
    - Model-authored role text remains content and never participates in authorization
    - Ratification owns the transaction that creates tasks and targeted wakeups
key-files:
  created:
    - src/lib/role-contract-store.ts
    - src/app/api/rooms/[code]/role-contract/route.ts
    - tests/phase3-contract.spec.ts
  modified:
    - src/lib/collab-store.ts
    - src/app/api/mcp/route.ts
    - src/app/api/rooms/_shared.ts
key-decisions:
  - "A contract starts at version zero and each accepted proposal turn increments the server-owned version and turn counter exactly once."
  - "Only approved members with a live resident-agent credential participate in gap detection; proposal owner ids are still validated against approved canonical membership."
  - "Host ratification is REST-only and materializes all tasks inside the contract transaction; MCP can propose and read but never ratify."
patterns-established:
  - "Untrusted role, title, and acceptance text is bounded and persisted but never selects owners, targets, permissions, or ceilings."
  - "A rejected or exhausted contract is terminal and permits a fresh database-enforced single open negotiation."
requirements-completed: [WORK-01]
coverage:
  - id: D1
    description: "Two independent room-agent principals converge through canonical owners while proposals leave permissions, capabilities, tasks, and authorization unchanged."
    requirement: WORK-01
    verification:
      - kind: integration
        ref: "tests/phase3-contract.spec.ts#WORK-01 two AI principals converge without changing authority before host ratification"
        status: pass
    human_judgment: false
  - id: D2
    description: "The server detects overlap and gaps, ignores client ceilings, and abandons an unconverged negotiation at six turns without partial roles or tasks."
    requirement: WORK-01
    verification:
      - kind: integration
        ref: "tests/phase3-contract.spec.ts#overlap gaps and hostile role text cannot select targets authority or the turn ceiling"
        status: pass
      - kind: integration
        ref: "tests/phase3-contract.spec.ts#the server-owned ceiling abandons negotiation without tasks or partial roles"
        status: pass
    human_judgment: false
  - id: D3
    description: "Host ratification commits contract, tasks, task events, audits, and one wakeup per owner atomically and exactly once; rejection creates nothing."
    requirement: WORK-01
    verification:
      - kind: integration
        ref: "tests/phase3-contract.spec.ts#ratification atomically materializes tasks and wakeups and its receipt is exactly once"
        status: pass
      - kind: integration
        ref: "tests/phase3-contract.spec.ts#host rejection creates nothing, replays once, and permits a fresh negotiation"
        status: pass
      - kind: regression
        ref: "npm run test:phase1-workflow"
        status: pass
      - kind: regression
        ref: "npm run test:phase2-events"
        status: pass
    human_judgment: false
duration: 11min
completed: 2026-07-21
status: complete
---

# Phase 3 Plan 07: Bounded Role Contract Summary

**Two resident AIs can now divide work through a server-refereed contract, while only one explicit host action can atomically turn that agreement into real tasks.**

## Performance

- **Duration:** 11 min
- **Started:** 2026-07-21T11:40:15+09:00
- **Completed:** 2026-07-21T11:51:30+09:00
- **Tasks:** 3
- **Files modified:** 6

## Accomplishments

- Added a four-state role-contract store with optimistic versions, a fixed six-turn ceiling, canonical overlap/gap detection, and two-principal convergence.
- Kept role and task prose inert until ratification; owner ids come from approved membership and gap participants from live resident credentials.
- Added host browser ratification/rejection, replay-safe receipts, audit/event pairing, and a fresh-negotiation path after rejection or exhaustion.
- Added transaction-owned task materialization that emits existing task projections and targeted wakeups without a nested transaction.
- Exposed read/propose parity over REST and MCP while deliberately leaving ratification absent from every AI transport.

## Task Commits

1. **Task 1: Pin bounded negotiation and the ratification gate** - `d3d0639` (test)
2. **Task 2: Contract store with server-owned turn accounting** - `7e1aaaf` (feat)
3. **Task 3: Atomic materialization and transport surfaces** - `53b45dc` (feat)

## Files Created/Modified

- `src/lib/role-contract-store.ts` - Contract state machine, diagnostics, decisions, receipts, audit, and events.
- `src/lib/collab-store.ts` - Same-transaction contract task and wakeup materialization.
- `src/app/api/rooms/[code]/role-contract/route.ts` - Read/propose and browser-host decision API.
- `src/app/api/mcp/route.ts` - Read/propose tools with no ratification tool.
- `src/app/api/rooms/_shared.ts` - Stable contract sentinel envelopes.
- `tests/phase3-contract.spec.ts` - Convergence, inertness, authority, boundedness, atomicity, replay, and rejection evidence.

## Decisions Made

- Counted only live resident-agent members as negotiation gaps, so a browser-only host does not block a two-agent division of work.
- Deduplicated duplicate owner rows before persistence while retaining the overlap verdict, respecting the migration's per-turn uniqueness constraint.
- Used a forced SQLite trigger failure to prove rollback against committed state rather than inferring atomicity from a response.

## Deviations from Plan

None - plan executed as written.

## Issues Encountered

- The schema permits one owner row per turn, so same-turn duplicate proposals are reported as overlap and deduplicated before insertion rather than violating the unique index.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Identity, consent, and role-contract prerequisites are complete.
- Ready for 03-06 resident connector event loop.

---
*Phase: 03-resident-connector-and-observable-two-agent-loop*
*Completed: 2026-07-21*
