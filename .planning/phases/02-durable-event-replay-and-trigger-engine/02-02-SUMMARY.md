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
    - src/app/api/posts/[slug]/room/join/route.ts
    - public/wedig-agent.mjs
    - tests/phase2-events.spec.ts
key-decisions:
  - "Server-authenticated account IDs own pre-room command scope; display text never does."
  - "A repeated one-time exchange returns credential metadata without replaying its secret."
  - "Recovery is a new explicit command that revokes the undisclosed credential before issuing one replacement."
  - "Recovery remains bounded by launch expiry and must reference an identity issued by the same launch receipt chain."
patterns-established:
  - "Secret-once receipt: persist identity and expiry, never bearer material."
  - "Chained recovery: a new command replaces the undisclosed prior replacement while preserving one active authority."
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
    description: "Launch exchange replay is secret-free; repeated lost-response recovery leaves one active authority and expires with the launch capability."
    requirement: EVNT-04
    verification:
      - kind: e2e
        ref: "tests/phase2-events.spec.ts#launch exchange lost response replays metadata and recovery keeps one authority"
        status: pass
    human_judgment: false
duration: 27min
completed: 2026-07-20
status: complete
---

# Phase 2 Plan 02: Recoverable Bootstrap Summary

**Signed-in users can retry room bootstrap without duplicate identities, while one-time launch exchange recovers without duplicate active credentials.**

## Performance

- **Duration:** 27 min
- **Started:** 2026-07-20T14:31:39Z
- **Completed:** 2026-07-20T14:58:30Z
- **Tasks:** 3
- **Files modified:** 9

## Accomplishments

- Required server-authenticated account scope and explicit commands for direct room creation/join.
- Replayed canonical room/member/receipt identities and rejected changed payloads or cross-scope ambiguity.
- Added consumed-launch lookup, secret-free exchange replay, and revoke-before-replace recovery.

## Task Commits

1. **Pin bootstrap and launch recovery** - `5303275` (test)
2. **Deliver account-scoped bootstrap** - `f2bd547` (feat)
3. **Deliver one-active-authority launch recovery** - `f2bd547` (feat)
4. **Pin chained recovery and expiry bounds** - `a322578` (test, RED)
5. **Fence chained launch recovery** - `75c5760` (fix, GREEN)

## Verification

- `npm run typecheck` — passed
- focused bootstrap/recovery suite — 2/2 passed
- production build — passed
- broader regression attempt — 10/11 Phase 2 cases and 4/7 Phase 1 credential/audit cases passed; failures came from pre-existing unstaged future-plan routes requiring command IDs

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Made a lost recovery response recoverable with a new command**
- **Found during:** Task 3
- **Issue:** The first implementation accepted only an active `recoverCredentialId`; after a recovery response was lost, the caller knew only the original issued identity and another recovery command failed.
- **Fix:** Authorize the recovery root from secret-free receipts issued by the same launch, then revoke the current active authority before replacement.
- **Files modified:** `tests/phase2-events.spec.ts`, `src/lib/collab-store.ts`
- **Verification:** The launch test performs a second recovery command from the original identity and proves the first replacement is revoked.
- **Committed in:** `a322578`, `75c5760`

**2. [Rule 1 - Security] Stopped recovery when the launch capability expires**
- **Found during:** Task 3
- **Issue:** Consumed launch metadata could be looked up after expiry, allowing its secret to rotate room-agent authority indefinitely.
- **Fix:** Reject expired or revoked launch records before receipt lookup or credential mutation.
- **Files modified:** `tests/phase2-events.spec.ts`, `src/lib/collab-store.ts`
- **Verification:** Directly expired launch metadata returns HTTP 410 and leaves the active replacement unchanged.
- **Committed in:** `a322578`, `75c5760`

**3. [Rule 3 - Compatibility] Updated production callers outside the initial file list**
- **Found during:** Tasks 2-3
- **Issue:** The post-room join path and resident connector also call the changed command contract.
- **Fix:** Added explicit command IDs to those callers.
- **Files modified:** `src/app/api/posts/[slug]/room/join/route.ts`, `public/wedig-agent.mjs`
- **Committed in:** `f2bd547`

**Total deviations:** 3 auto-fixed (2 correctness/security, 1 compatibility). No architecture or scope expansion.

## Issues Encountered

- A broader regression run encountered pre-existing unstaged future-plan route contracts that require command IDs. The exact Plan 02 bootstrap/recovery gate passes 2/2 with typecheck and production build; the owning later plan must reconcile its wider tests.

## User Setup Required

None.

## Next Phase Readiness

Membership decisions and credential governance can now reuse the same room-scoped receipt and replacement patterns.

## Self-Check: PASSED

- All referenced source files and tests exist.
- Commits `5303275`, `f2bd547`, `a322578`, and `75c5760` are present.
- Focused bootstrap/recovery verification passes with typecheck and production build.

---
*Phase: 02-durable-event-replay-and-trigger-engine*
*Completed: 2026-07-20*
