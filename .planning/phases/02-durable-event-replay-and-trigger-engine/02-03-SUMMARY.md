---
phase: 02-durable-event-replay-and-trigger-engine
plan: "03"
subsystem: auth
tags: [membership, credentials, idempotency, audit, events]
requires:
  - phase: 02-02
    provides: recoverable account bootstrap and secret-once credential pattern
provides:
  - receipt-backed membership approval, rejection, and removal
  - receipt-backed credential issue, selected/all/self revoke, and replacement
  - governance events atomically linked to audit records
affects: [membership-ui, credential-ui, connector, replay]
tech-stack:
  added: []
  patterns: [governance effect-event-receipt transaction, revoked-authority receipt replay]
key-files:
  created: []
  modified:
    - src/lib/collab-store.ts
    - src/app/api/rooms/[code]/credentials/route.ts
    - src/app/api/rooms/[code]/requests/[memberId]/review/route.ts
    - tests/phase2-events.spec.ts
key-decisions:
  - "Membership and credential commands do not touch member presence timestamps."
  - "A revoked credential may authenticate only its exact existing revoke receipt, never a new command."
  - "Selected/all revoke fingerprints include target and scope so changed reuse conflicts."
patterns-established:
  - "Authority termination is replayable through an exact secret-free receipt without restoring authority."
requirements-completed: [EVNT-01, EVNT-04]
coverage:
  - id: D1
    description: "Membership review/removal retries preserve one receipt, event, result, and unchanged presence."
    requirement: EVNT-04
    verification:
      - kind: e2e
        ref: "tests/phase2-events.spec.ts#membership receipt review and removal retry once without presence mutation"
        status: pass
    human_judgment: false
  - id: D2
    description: "Credential issue and selected/all revoke retries remain secret-free and presence-neutral."
    requirement: EVNT-01
    verification:
      - kind: e2e
        ref: "tests/phase2-events.spec.ts#credential receipt issue and selected/all revoke retry without presence mutation"
        status: pass
    human_judgment: false
duration: 18min
completed: 2026-07-20
status: complete
---

# Phase 2 Plan 03: Governance Receipt Summary

**Membership and credential authority changes now commit once, replay safely, and never masquerade as presence.**

## Accomplishments

- Added required command receipts to approval/rejection/removal and credential issue/revoke routes.
- Removed membership-driven `last_seen_at` writes; only explicit heartbeat owns presence.
- Added secret-once launch/agent replacement plus exact replay after self/all revocation.

## Task Commits

1. **Pin governance receipt behavior** - `a843bff` (test)
2. **Deliver membership receipts** - `14b5c2d` (feat)
3. **Deliver credential receipts and recovery** - `14b5c2d` (feat)

## Verification

- `npm run typecheck` — passed
- focused governance/credential suite — 3/3 passed
- production build — passed

## Deviations from Plan

- Updated the resident connector to rotate credentials atomically and send explicit commands, preventing a production caller from retaining the old two-authority window.

## User Setup Required

None.

## Next Phase Readiness

REST/MCP chat and explicit heartbeat can now adopt the same command parity without hidden presence writes.

## Self-Check: PASSED

- Source and route files referenced by Plan 02-03 exist.
- Commits `a843bff` and `14b5c2d` are present and contain only the planned governance tests and implementation surfaces plus the documented resident-connector compatibility change.
- `npm run typecheck` and the focused governance/credential suite pass; the production build completed as part of the focused test command.

---
*Phase: 02-durable-event-replay-and-trigger-engine*
*Completed: 2026-07-20*
