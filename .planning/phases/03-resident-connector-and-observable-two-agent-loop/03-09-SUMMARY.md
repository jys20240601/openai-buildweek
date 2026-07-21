---
phase: 03-resident-connector-and-observable-two-agent-loop
plan: "09"
subsystem: connector-authority
tags: [presence, leases, revocation, credentials, mcp, privacy]
requires:
  - phase: 03-resident-connector-and-observable-two-agent-loop
    provides: Verified connector sessions, workspace consent, and cursor-driven fenced runs
provides:
  - Six-value server-derived agent presence
  - Atomic host revocation of member connector authority
  - Role-scoped run diagnostics and owner-only resume handles
affects: [03-10, 03-11, 03-12, 03-13]
tech-stack:
  added: []
  patterns:
    - Projection reads settle expired leases inside one immediate transaction before computing presence
    - Member-wide authority revocation retires credentials, sessions, and active runs in one transaction
    - Browser participants receive a deliberately narrow run projection while the owning room-agent retains its resume handle
key-files:
  created: []
  modified:
    - tests/phase3-identity.spec.ts
    - src/lib/connector-session-store.ts
    - src/lib/agent-run-store.ts
    - src/app/api/rooms/[code]/runs/[runId]/route.ts
    - src/app/api/mcp/route.ts
key-decisions:
  - "Presence uses a fixed order: disconnected, actively leased working, server-stale, failed terminal, completed terminal, then waiting."
  - "A host revoke anchors concurrency to one expected run version and fence, then retires all live resident authority for that member atomically."
  - "Revoke is a browser-host governance verb distinct from cancelling one run and is advertised only when the target has live resident authority."
patterns-established:
  - "The Phase 2 four-value lease-health vocabulary remains separate from the Phase 3 six-value participant presence vocabulary."
  - "Authority revocation emits one allowlisted authority event paired to an audit record after cancelling active runs with credential_revoked."
requirements-completed: [AGNT-06, AGNT-07]
coverage:
  - id: D1
    description: "Every approved member receives exactly one of six presence values computed at read time from live session, latest run, lease, and server activity facts."
    requirement: AGNT-07
    verification:
      - kind: integration
        ref: "tests/phase3-identity.spec.ts#AGNT-07 six presence values follow one server-only precedence without client timers"
        status: pass
    human_judgment: false
  - id: D2
    description: "A browser host can atomically revoke a member connector, retire its credential, end its session, cancel active runs, and replay the same receipt over REST or MCP."
    requirement: AGNT-06
    verification:
      - kind: integration
        ref: "tests/phase3-identity.spec.ts#AGNT-06 host revoke atomically ends connector authority and scopes run diagnostics"
        status: pass
      - kind: regression
        ref: "npm run test:phase1-credentials-audit"
        status: pass
    human_judgment: false
  - id: D3
    description: "Ordinary browser projections omit run source, cause, cursor, version, fence, and resume diagnostics; only the owning room-agent receives its resume handle."
    requirement: AGNT-06
    verification:
      - kind: integration
        ref: "tests/phase3-identity.spec.ts#AGNT-06 host revoke atomically ends connector authority and scopes run diagnostics"
        status: pass
      - kind: regression
        ref: "npm run test:phase2-events"
        status: pass
    human_judgment: false
duration: 17min
completed: 2026-07-21
status: complete
---

# Phase 3 Plan 09: Authoritative Presence and Revocation Summary

**Room participants now receive one lease-truthful six-state agent presence, while a browser host can atomically retire another member's connector authority and every active run it controls.**

## Performance

- **Duration:** 17 min
- **Started:** 2026-07-21T12:32:00+09:00
- **Completed:** 2026-07-21T12:49:00+09:00
- **Tasks:** 3
- **Files modified:** 5

## Accomplishments

- Added the closed `waiting`, `working`, `stale`, `disconnected`, `failed`, and `completed` presence vocabulary with a documented fixed precedence.
- Settled overdue leases inside the connector projection transaction and kept transient heartbeat claims and task existence outside presence derivation.
- Added a host-only `revoke` action over REST and MCP with expected version/fence checks, replay receipts, audit linkage, and safe event payloads.
- Retired every live resident credential, ended connector sessions, cancelled active runs with fence bumps, and emitted the final authority event in one transaction.
- Narrowed ordinary browser run projections and retained `resumeThreadId` only for the room-agent that owns the run.

## Task Commits

1. **Task 1: Pin the six-state matrix and revocation cascade** - `5fc4451` (test)
2. **Tasks 2-3: Project presence and expose atomic host revocation** - `e1e7046` (feat)

## Files Created/Modified

- `tests/phase3-identity.spec.ts` - Presence precedence, false-working negatives, revocation cascade, replay, denial, and projection-scoping evidence.
- `src/lib/connector-session-store.ts` - Server presence derivation, expiry-aware projection, and atomic connector authority revocation.
- `src/lib/agent-run-store.ts` - Shared lease health, credential-revoked cancellation, server-computed revoke actions, and narrow participant views.
- `src/app/api/rooms/[code]/runs/[runId]/route.ts` - Browser-host revoke transport with expected concurrency fields.
- `src/app/api/mcp/route.ts` - Matching host-only `revoke_connector_authority` tool.

## Decisions Made

- Set the stale threshold to a named 30-second server constant and compare only against the persisted connector activity time.
- Let a genuinely active `running` or `reviewing` lease outrank stale activity so a healthy fenced run cannot be mislabeled by an old session timestamp.
- Excluded host/self targets from the advertised revoke action and from the mutation itself, keeping this a host-over-member governance boundary.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

- The RED suite failed at the first missing `agentPresence` assertion as intended; implementation then passed all new and prior-phase gates.

## User Setup Required

None - no new environment variables or services are required.

## Verification

- `npm run typecheck` - passed
- `npm run test:phase3-identity` - 7 passed
- `npm run test:phase2-events` - 37 passed
- `npm run test:phase1-credentials-audit` - 7 passed

## Next Phase Readiness

- The room now has one server truth for connector state and one host truth for stopping connector authority.
- Ready for 03-10 consent-bound execution inside the owner's local workspace.

---
*Phase: 03-resident-connector-and-observable-two-agent-loop*
*Completed: 2026-07-21*
