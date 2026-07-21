---
phase: 03-resident-connector-and-observable-two-agent-loop
plan: "05"
subsystem: workspace-consent
tags: [sqlite, credentials, consent, privacy, revocation, rest]
requires:
  - phase: 03-resident-connector-and-observable-two-agent-loop
    provides: Credential boundaries, fenced run cancellation, and consent schema/event vocabulary
provides:
  - Per-room and per-member workspace consent capability
  - Owner-only workspace-label projection
  - Atomic consent, capability, and active-run revocation
  - Browser-only consent REST surface with no MCP widening path
affects: [03-06, 03-09, 03-10, 03-11, 03-13]
tech-stack:
  added: []
  patterns:
    - Workspace paths remain local while the server persists only a bounded user label
    - Consent authority is distinguished by purpose, audience, scope, expiry, and credential binding
    - Consent revocation and fenced run cancellation share one immediate transaction
key-files:
  created:
    - src/lib/workspace-consent-store.ts
    - src/app/api/rooms/[code]/workspace-consent/route.ts
    - tests/phase3-consent.spec.ts
  modified:
    - src/lib/agent-run-store.ts
    - src/app/api/rooms/_shared.ts
key-decisions:
  - "Consent uses a room/member-bound workspace-consent purpose and workspace.execute scope; the ordinary resident-agent authenticator rejects it despite the shared storage class."
  - "Only the consent owner receives workspaceLabel; every other approved member, including the host, receives the granted flag without that field."
  - "The existing run-cancel mutation was factored into a transaction-free internal primitive so consent revocation can retire all related authority atomically."
patterns-established:
  - "A replayed grant resolves authorization first and then projects current consent state, so revocation cannot be undone by an old command receipt."
  - "Browser-only capability changes are deliberately absent from MCP registration."
requirements-completed: [AGNT-09]
coverage:
  - id: D1
    description: "No absolute local path is accepted or persisted; only a bounded workspace label and its length cross the server boundary."
    requirement: AGNT-09
    verification:
      - kind: integration
        ref: "tests/phase3-consent.spec.ts#AGNT-09 path-shaped input is rejected and no committed surface contains a local path"
        status: pass
    human_judgment: false
  - id: D2
    description: "Consent is singular, room-scoped, owner-private, independently expiring, and not interchangeable with browser, resident, launch, or run authority."
    requirement: AGNT-09
    verification:
      - kind: integration
        ref: "tests/phase3-consent.spec.ts#workspace label is owner-only and consent is scoped to one room"
        status: pass
      - kind: integration
        ref: "tests/phase3-consent.spec.ts#consent capability is distinct and AI authorities cannot grant or revoke"
        status: pass
      - kind: integration
        ref: "tests/phase3-consent.spec.ts#a second grant leaves one active consent and returns each capability secret once"
        status: pass
    human_judgment: false
  - id: D3
    description: "Consent withdrawal retires its capability and every active run credential in the same transaction, while grant replay remains inert."
    requirement: AGNT-09
    verification:
      - kind: integration
        ref: "tests/phase3-consent.spec.ts#revocation retires consent and active run authority and grant replay cannot revive it"
        status: pass
      - kind: regression
        ref: "npm run test:phase2-events"
        status: pass
    human_judgment: false
duration: 17min
completed: 2026-07-21
status: complete
---

# Phase 3 Plan 05: Revocable Workspace Consent Summary

**Each room member can now grant one expiring workspace capability without revealing a local path, and withdrawing it atomically stops that member's active work.**

## Performance

- **Duration:** 17 min
- **Started:** 2026-07-21T11:23:15+09:00
- **Completed:** 2026-07-21T11:40:15+09:00
- **Tasks:** 3
- **Files modified:** 5

## Accomplishments

- Added a strict workspace-consent store that rejects path-shaped labels and persists no path-bearing input surface.
- Issued a room/member-bound, expiring `workspace.execute` capability whose secret is returned only on the first successful grant response.
- Made consent replacement and revocation replay-safe, with the workspace label omitted from room events, audits, receipts, and all non-owner projections.
- Reused the fenced run cancellation mutation inside the consent transaction so active run credentials cannot survive withdrawal.
- Added a browser-only REST route and proved that room-agent and run principals cannot grant or revoke consent and MCP advertises no consent tool.

## Task Commits

1. **Task 1: Pin the consent boundary** - `765ee05` (test)
2. **Task 2: Consent store issuing a revocable scoped capability** - `98bc660` (feat)
3. **Task 3: Browser-only consent route** - `1b96065` (feat)

## Files Created/Modified

- `src/lib/workspace-consent-store.ts` - Consent grant/read/revoke, capability validation, safe projections, receipts, audit, and events.
- `src/lib/agent-run-store.ts` - Shared fenced cancellation primitive usable inside the consent transaction.
- `src/app/api/rooms/[code]/workspace-consent/route.ts` - Browser-only GET/POST/DELETE surface.
- `src/app/api/rooms/_shared.ts` - Stable missing-member error envelope.
- `tests/phase3-consent.spec.ts` - Path absence, disclosure, scoping, capability confusion, uniqueness, revocation, and replay evidence.

## Decisions Made

- Kept the server structurally path-blind by accepting exactly `workspaceLabel` and `commandId`, rejecting extra fields and path-shaped label values.
- Used credential purpose, audience, scope, room/member ownership, expiry, and the active consent row together as the capability identity.
- Resolved idempotent replay only after browser authorization and returned the current projection rather than the historic grant projection.

## Deviations from Plan

None - plan executed as written. The run store refactor is the required reuse point for same-transaction fenced cancellation.

## Issues Encountered

- The initial suite failed entirely with the expected 404 responses before the route existed; no implementation defect remained after GREEN.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Workspace consent is ready for the resident event loop and local-workspace containment checks.
- Ready for 03-06 resident loop work after the remaining Wave 2 prerequisite, 03-07 role negotiation, is complete.

---
*Phase: 03-resident-connector-and-observable-two-agent-loop*
*Completed: 2026-07-21*
