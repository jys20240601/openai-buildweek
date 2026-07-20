---
phase: 02-durable-event-replay-and-trigger-engine
plan: "08"
subsystem: agent-runs
tags: [sqlite, receipts, leases, fencing, credentials, rest]
requires:
  - phase: 02-07
    provides: ordered durable events, replay repair, and credential-bound acknowledgement
provides:
  - hash-only fenced run claims with one active authority per wakeup
  - stable secret-free claim and rekey receipt replay
  - authenticated REST claim, list-own, and lost-response rekey endpoints
affects: [agent-run-lifecycle, connector, host-run-ui, mcp]
tech-stack:
  added: []
  patterns: [server-time lease boundary, monotonic fence generation, one-time credential disclosure]
key-files:
  created:
    - src/lib/agent-run-store.ts
    - src/app/api/rooms/[code]/runs/route.ts
    - src/app/api/rooms/[code]/runs/[runId]/rekey/route.ts
  modified:
    - src/lib/db.ts
    - src/lib/collab-policy.ts
    - src/lib/credential-store.ts
    - src/lib/room-event-store.ts
    - src/app/api/rooms/_shared.ts
    - tests/phase2-events.spec.ts
key-decisions:
  - "Run claims atomically bind one wakeup to one run, fence generation, and hash-only credential while allowing different members to claim independently."
  - "Claim and rekey retries persist only secret-free receipts; a new recovery command rotates authority and advances the fence without creating another run."
  - "Lease validity is decided exclusively by server time, with equality at lease_expires_at treated as expired."
patterns-established:
  - "Fenced authority recovery revokes the prior run credential before issuing one higher-epoch replacement in the same transaction."
requirements-completed: [EVNT-03, EVNT-04]
coverage:
  - id: D1
    description: "Different members can claim separate wakeups concurrently while competing connectors for one wakeup produce one accepted fence."
    requirement: EVNT-03
    verification:
      - kind: e2e
        ref: "tests/phase2-events.spec.ts#EVNT-03 REST claim race and lost response rekey preserve one fenced authority"
        status: pass
      - kind: e2e
        ref: "tests/phase2-events.spec.ts#EVNT-03 separate members claim concurrently while revoked or removed authority fails closed"
        status: pass
    human_judgment: false
  - id: D2
    description: "Lost claim or rekey responses recover through stable secret-free receipts and one higher-fence active credential."
    requirement: EVNT-04
    verification:
      - kind: e2e
        ref: "tests/phase2-events.spec.ts#EVNT-03 REST claim race and lost response rekey preserve one fenced authority"
        status: pass
    human_judgment: false
  - id: D3
    description: "REST claim, list-own, and rekey routes enforce room-agent identity, active membership, expected versions, fences, and lease expiry."
    requirement: EVNT-03
    verification:
      - kind: e2e
        ref: "npm run test:phase2-events -- --grep claim|rekey|lease|fence|lost response"
        status: pass
      - kind: other
        ref: "npm run typecheck"
        status: pass
    human_judgment: false
duration: 16min
completed: 2026-07-21
status: complete
---

# Phase 2 Plan 08: Fenced Run Claim and Rekey Summary

**Queued agent work now yields one hash-only fenced authority, with retry-stable claim receipts and lost-response rekey recovery through authenticated REST endpoints.**

## Accomplishments

- Added wakeup and run persistence with atomic claims, server-time leases, fence generations, credential epochs, and bounded recovery.
- Ensured same-wakeup races accept one connector while different members can claim independent work concurrently.
- Added room-agent-only claim, list-own, and rekey routes that return secrets once and secret-free metadata on replay.

## Task Commits

1. **Pin competing claims and lost-secret rekey behavior** - `2253961` (test)
2. **Deliver the hash-only fenced claim and rekey core** - `1952983` (feat)
3. **Expose a usable REST claim and rekey flow** - `0c652a7` (feat)

## Verification

- `npm run typecheck` - passed
- `npm run test:phase2-events -- --grep "claim|rekey|lease|fence|lost response"` - 3/3 passed
- Production build executed by the phase-2 harness - passed

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

- The previous session stopped after production commits began but before the required SUMMARY close-out. The safe-resume gate detected the partial state; existing commits and uncommitted implementation were verified and closed without re-dispatching duplicate work.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- The fenced claim/rekey authority is ready for Plan 02-09 to add the ten-state run lifecycle, host projection, and MCP parity.
- Remaining lifecycle transitions must continue to enforce the active credential, expected version, and current fence.

## Self-Check: PASSED

- All declared created files exist.
- All three plan commits are present.
- Type checking, targeted claim/rekey tests, and the production build pass.

---
*Phase: 02-durable-event-replay-and-trigger-engine*
*Completed: 2026-07-21*
