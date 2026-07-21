---
phase: 03-resident-connector-and-observable-two-agent-loop
plan: "04"
subsystem: connector-identity
tags: [sqlite, credentials, runtime-allowlist, rest, mcp, privacy]
requires:
  - phase: 03-resident-connector-and-observable-two-agent-loop
    provides: Connector schema, Phase 3 event vocabulary, and credential-class policy
provides:
  - Server-allowlisted connector runtime identity
  - Credential-scope-derived resident-agent capabilities
  - Owner-only boolean preflight disclosure
  - REST and MCP connector identity parity
affects: [03-05, 03-06, 03-09, 03-10, 03-13]
tech-stack:
  added: []
  patterns:
    - Runtime identity is canonicalized by a closed server allowlist
    - Connector session commands use room-scoped receipts and committed events
    - Private preflight fields are omitted for every non-owner
key-files:
  created:
    - src/lib/connector-session-store.ts
    - src/app/api/rooms/[code]/connector/route.ts
    - tests/phase3-identity.spec.ts
  modified:
    - src/lib/collab-store.ts
    - src/app/api/rooms/_shared.ts
    - src/app/api/mcp/route.ts
key-decisions:
  - "Runtime declarations project only after a canonical name and version-range match; unmatched raw strings are stored as empty and never enter an event or response."
  - "Capability labels map from granular scopes on the live room-agent credential rather than from connector input."
  - "The preflight schema accepts exactly three booleans and the projection omits preflight entirely for non-owners, including the host."
patterns-established:
  - "One room-agent credential owns at most one connector session and one idempotent command identity."
  - "REST and MCP call the same store so projections, receipts, and sentinel errors cannot diverge."
requirements-completed: [AGNT-01, AGNT-03, AGNT-08]
coverage:
  - id: D1
    description: "Only server-allowlisted runtime names and versions project as verified identity; rejected raw strings never project."
    requirement: AGNT-08
    verification:
      - kind: integration
        ref: "tests/phase3-identity.spec.ts#AGNT-08 runtime identity is verified only by the closed server allowlist"
        status: pass
    human_judgment: false
  - id: D2
    description: "Capabilities derive from live room-agent credential scopes and preflight booleans reach only their owner."
    requirement: AGNT-01
    verification:
      - kind: integration
        ref: "tests/phase3-identity.spec.ts#AGNT-08 capabilities derive from live credential scopes and lose exactly one removed scope"
        status: pass
      - kind: integration
        ref: "tests/phase3-identity.spec.ts#AGNT-01 preflight booleans are present only for the connector owner"
        status: pass
    human_judgment: false
  - id: D3
    description: "Two independently authenticated members hold concurrent connector sessions and REST/MCP share receipts and projections."
    requirement: AGNT-03
    verification:
      - kind: integration
        ref: "tests/phase3-identity.spec.ts#AGNT-03 independent credentials hold concurrent sessions and end only themselves"
        status: pass
      - kind: integration
        ref: "tests/phase3-identity.spec.ts#connector handshake is idempotent and REST MCP share receipts projections and errors"
        status: pass
    human_judgment: false
duration: 28min
completed: 2026-07-21
status: complete
---

# Phase 3 Plan 04: Verified Connector Identity Summary

**Each resident connector now has a server-verified runtime, scope-derived capabilities, owner-only preflight facts, and one identity projection shared by REST and MCP.**

## Performance

- **Duration:** 28 min
- **Started:** 2026-07-21T10:55:00+09:00
- **Completed:** 2026-07-21T11:23:15+09:00
- **Tasks:** 3
- **Files modified:** 6

## Accomplishments

- Added an idempotent connector-session store with runtime and connector version ranges, monotonic acknowledged cursor support, and bounded start/end events.
- Derived the four resident capability labels from credential scopes while excluding raw runtime, path, diagnostic, and preflight detail.
- Added owner-scoped REST and MCP identity surfaces proven with two independent users and cross-transport replay.

## Task Commits

1. **Task 1: Pin verification semantics and disclosure scope** - `2e52048` (test)
2. **Task 2: Connector session store with server-side runtime allowlist** - `43a3ef4` (feat)
3. **Task 3: Connector REST route and MCP parity** - `a735f48` (feat)

## Files Created/Modified

- `src/lib/connector-session-store.ts` - Runtime allowlist, session receipts, cursor touch, end, and role-scoped identity projection.
- `src/app/api/rooms/[code]/connector/route.ts` - Authorized connector POST/GET/DELETE surface.
- `src/app/api/mcp/route.ts` - Matching report, list, and end connector tools.
- `src/lib/collab-store.ts` - Granular scopes on newly issued resident credentials.
- `src/app/api/rooms/_shared.ts` - Stable connector sentinel translation.
- `tests/phase3-identity.spec.ts` - Runtime, scope, disclosure, concurrency, and transport-parity evidence.

## Decisions Made

- Treated verification as a canonical runtime-name and supported-version match, not model attestation.
- Kept capabilities as a four-value closed projection over granular credential scopes.
- Omitted preflight from non-owner responses instead of returning empty or masked values.

## Deviations from Plan

None - plan executed as written.

## Issues Encountered

- Initial parity event counts accumulated across Playwright retries because the assertion did not scope by room; the test was corrected to prove exactly two events in the current room.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- The session identity and credential binding required by consent and connector-loop plans are available.
- Ready for 03-05 workspace consent.

---
*Phase: 03-resident-connector-and-observable-two-agent-loop*
*Completed: 2026-07-21*
