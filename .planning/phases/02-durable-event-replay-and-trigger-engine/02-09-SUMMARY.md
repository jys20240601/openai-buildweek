---
phase: 02-durable-event-replay-and-trigger-engine
plan: "09"
subsystem: agent-runs
tags: [sqlite, receipts, leases, fencing, rest, mcp]
requires:
  - phase: 02-08
    provides: hash-only fenced run claims, stable claim receipts, and lost-response rekey recovery
provides:
  - complete ten-state fenced run lifecycle with durable terminal history
  - bounded role-filtered host and participant run projections
  - REST and MCP parity for run claim, recovery, heartbeat, transition, cancel, retry, and listing
affects: [connector, host-run-ui, trigger-engine, scheduler]
tech-stack:
  added: []
  patterns: [conditional fenced mutation, terminal authority revocation, shared transport receipt]
key-files:
  created:
    - src/app/api/rooms/[code]/runs/[runId]/route.ts
  modified:
    - src/lib/agent-run-store.ts
    - src/lib/room-event-store.ts
    - src/app/api/rooms/[code]/runs/route.ts
    - src/app/api/mcp/route.ts
    - tests/phase2-events.spec.ts
    - tests/phase1-credentials-audit.spec.ts
key-decisions:
  - "Terminal transitions revoke active run credentials and advance the fence, while an exact receipt replay remains available without restoring authority."
  - "Completion is normalized to the transition command identity so REST and MCP share one fingerprint and receipt contract."
  - "Host cancellation and retry use the same store command path as MCP; retry creates a fresh queued run and leaves the prior terminal row immutable."
patterns-established:
  - "Run commands validate membership, active credential, server-time lease, expected version, and fence inside one immediate transaction."
  - "Transport adapters expose only role-filtered store projections and translate fence conflicts to a stable STALE_FENCE MCP code."
requirements-completed: [EVNT-03, EVNT-04, EVNT-07]
coverage:
  - id: D1
    description: "Run authority can renew and move through the ten-state lifecycle only with the current credential, version, fence, lease, and membership."
    requirement: EVNT-03
    verification:
      - kind: e2e
        ref: "tests/phase2-events.spec.ts#EVNT-03 run transition enforces fences, receipts, lease renewal, and exact expiry"
        status: pass
      - kind: e2e
        ref: "tests/phase2-events.spec.ts#EVNT-03 ten states and host projection remain bounded while participants see only their own safe run"
        status: pass
    human_judgment: false
  - id: D2
    description: "Terminal completion, cancellation, release, expiry, and retry preserve immutable reasons and revoke stale authority."
    requirement: EVNT-04
    verification:
      - kind: e2e
        ref: "tests/phase2-events.spec.ts#EVNT-04 run transition host cancel retry and connector release preserve immutable terminal history"
        status: pass
    human_judgment: false
  - id: D3
    description: "Hosts receive bounded diagnostic-safe run history while participants receive only their own safe run projection."
    requirement: EVNT-07
    verification:
      - kind: e2e
        ref: "tests/phase2-events.spec.ts#EVNT-03 ten states and host projection remain bounded while participants see only their own safe run"
        status: pass
    human_judgment: false
  - id: D4
    description: "REST and MCP share run commands, projections, receipts, and stable stale-fence errors."
    requirement: EVNT-04
    verification:
      - kind: e2e
        ref: "tests/phase2-events.spec.ts#EVNT-04 run MCP and REST MCP parity share run receipts, projections, and errors"
        status: pass
      - kind: integration
        ref: "npm run test:phase1-credentials-audit"
        status: pass
      - kind: other
        ref: "npm run typecheck"
        status: pass
    human_judgment: false
duration: 27min
completed: 2026-07-21
status: complete
---

# Phase 2 Plan 09: Fenced Run Lifecycle and MCP Parity Summary

**Agent runs now progress through a ten-state fenced lifecycle with immutable terminal history, safe projections, and one receipt contract across REST and MCP.**

## Performance

- **Duration:** 27 min
- **Started:** 2026-07-20T16:06:15Z
- **Completed:** 2026-07-20T16:33:02Z
- **Tasks:** 3
- **Files modified:** 7

## Accomplishments

- Added lease renewal, legal transitions, completion, release, host cancellation, retry, exact expiry, credential revocation, and durable terminal events.
- Added newest-first bounded host history and participant-only safe projections without credential identifiers, secrets, or private diagnostics.
- Registered list, claim, rekey, heartbeat, transition, cancel, and retry MCP tools over the same store functions and receipts as REST.

## Task Commits

1. **Pin ten-state transitions, terminal history, and transport parity** - `84d3d11` (test)
2. **Deliver fenced lifecycle and truthful projections** - `486d161` (feat)
3. **Close MCP run-command parity** - `7ed19d7` (feat)

## Files Created/Modified

- `src/app/api/rooms/[code]/runs/[runId]/route.ts` - Fenced REST run command endpoint.
- `src/app/api/rooms/[code]/runs/route.ts` - Bounded role-aware run listing and claim flow.
- `src/lib/agent-run-store.ts` - Ten-state lifecycle, lease/fence checks, terminal history, retry, receipts, and projections.
- `src/lib/room-event-store.ts` - Explicit durable run lifecycle event types.
- `src/app/api/mcp/route.ts` - MCP run command and projection parity.
- `tests/phase2-events.spec.ts` - Lifecycle, authority, projection, and transport parity coverage.
- `tests/phase1-credentials-audit.spec.ts` - Current required-command regression fixtures.

## Decisions Made

- Revoked terminal run tokens may replay only the exact accepted receipt; any new command fails unauthorized.
- Completion uses the transition command identity, preventing REST `complete` and MCP `toState: done` from creating divergent fingerprints.
- Connector release maps to `offline` with the allowlisted `connector_release` reason; host retry always creates a new queued run.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Test compatibility] Reconciled the credential regression suite with required command contracts**
- **Found during:** Task 3 (Close MCP run-command parity)
- **Issue:** The required Phase 1 regression still omitted command IDs from credential issue, revoke, membership review, and heartbeat calls, and expected a creation status for a receipt replay.
- **Fix:** Added deterministic command IDs and updated the replay expectation from 201 to 200 without changing production behavior.
- **Files modified:** `tests/phase1-credentials-audit.spec.ts`
- **Verification:** `npm run test:phase1-credentials-audit` passes 7/7.
- **Committed in:** `7ed19d7`

---

**Total deviations:** 1 auto-fixed test compatibility issue.
**Impact on plan:** The fix restored the explicitly required regression gate and introduced no product scope expansion.

## Issues Encountered

- The first credential regression run exposed stale test callers rather than a run-lifecycle defect; aligning them with the already-required command contract resolved all four failures.

## Verification

- `npm run typecheck` - passed
- `npm run test:phase2-events` - 30/30 passed, including production build
- `npm run test:phase1-credentials-audit` - 7/7 passed

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Plan 02-10 can consume durable terminal run events and truthful projections for trigger evaluation and scheduler behavior.
- No blockers remain.

## Self-Check: PASSED

- The declared REST run route exists and all modified files are committed.
- All three task commits are present.
- Type checking, all 30 Phase 2 event tests, the production build, and all 7 credential/audit regressions pass.

---
*Phase: 02-durable-event-replay-and-trigger-engine*
*Completed: 2026-07-21*
