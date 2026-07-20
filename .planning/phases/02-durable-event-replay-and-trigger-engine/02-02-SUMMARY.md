---
phase: 02-durable-event-replay-and-trigger-engine
plan: "02"
subsystem: auth
tags: [idempotency, account-scope, credentials, launch, recovery]
requires:
  - phase: 02-01
    provides: scoped command receipts and ordered room events
provides:
  - account-scoped idempotent room creation and joining
  - secret-once launch exchange receipts
  - explicit launch recovery with exactly one active room-agent credential
affects: [membership, connector, credentials, replay]
tech-stack:
  added: []
  patterns: [pre-room account receipts, secret-free replay metadata, explicit credential replacement]
key-files:
  created: []
  modified:
    - src/lib/collab-store.ts
    - src/lib/credential-store.ts
    - src/app/api/rooms/route.ts
    - src/app/api/rooms/[code]/join/route.ts
    - src/app/api/agent-launch/exchange/route.ts
    - tests/phase2-events.spec.ts
key-decisions:
  - "Server-authenticated account IDs own pre-room command scope; display text never does."
  - "A repeated one-time exchange returns credential metadata without replaying its secret."
  - "Recovery is a new explicit command that revokes the undisclosed credential before issuing one replacement."
patterns-established:
  - "Secret-once receipt: persist identity and expiry, never bearer material."
requirements-completed: [EVNT-04]
coverage:
  - id: D1
    description: "Lost room-create and join responses replay the same room/member identity across canonical Unicode retries."
    requirement: EVNT-04
    verification:
      - kind: e2e
        ref: "tests/phase2-events.spec.ts#room create and join retry preserve account-scoped identities"
        status: pass
    human_judgment: false
  - id: D2
    description: "Launch exchange replay is secret-free and explicit recovery leaves one active authority."
    requirement: EVNT-04
    verification:
      - kind: e2e
        ref: "tests/phase2-events.spec.ts#launch exchange lost response replays metadata and recovery keeps one authority"
        status: pass
    human_judgment: false
duration: 20min
completed: 2026-07-20
status: complete
---

# Phase 2 Plan 02: Recoverable Bootstrap Summary

**Signed-in users can retry room bootstrap without duplicate identities, while one-time launch exchange recovers without duplicate active credentials.**

## Accomplishments

- Required server-authenticated account scope and explicit commands for direct room creation/join.
- Replayed canonical room/member/receipt identities and rejected changed payloads or cross-scope ambiguity.
- Added consumed-launch lookup, secret-free exchange replay, and revoke-before-replace recovery.

## Task Commits

1. **Pin bootstrap and launch recovery** - `5303275` (test)
2. **Deliver account-scoped bootstrap** - `f2bd547` (feat)
3. **Deliver one-active-authority launch recovery** - `f2bd547` (feat)

## Verification

- `npm run typecheck` — passed
- focused bootstrap/recovery suite — 2/2 passed
- production build — passed

## Deviations from Plan

- Updated the real post-room join path and resident connector alongside the listed legacy routes so production callers use the same command contract.

## User Setup Required

None.

## Next Phase Readiness

Membership decisions and credential governance can now reuse the same room-scoped receipt and replacement patterns.

---
*Phase: 02-durable-event-replay-and-trigger-engine*
*Completed: 2026-07-20*
