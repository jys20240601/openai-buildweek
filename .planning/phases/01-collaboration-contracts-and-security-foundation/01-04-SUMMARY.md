---
phase: 01-collaboration-contracts-and-security-foundation
plan: "04"
subsystem: ui
tags: [react, playwright, phaser, mcp, credentials, audit, authorization, reliability]

requires:
  - phase: 01-02
    provides: scoped credential sessions, revocation, and append-only redacted audit APIs
  - phase: 01-03
    provides: canonical task workflow, allowed actions, versions, dependencies, and completion projection
provides:
  - fail-closed live-room membership, loading, denial, and retry states
  - server-owned task governance with expected-version transitions
  - redacted independent credential management and host-only audit pagination
  - IME-safe Phaser controls and MCP-only concise informal mole speech enforcement
  - deterministic four-worker verification with bounded polling and revocation-race protection
affects: [phase-02-events, resident-connector, live-room, pixel-office, evaluation]

tech-stack:
  added: []
  patterns: [server-returned UI affordances, protected snapshot clearing, host-gated fetch, MCP-boundary content validation, single-flight polling]

key-files:
  created:
    - src/components/credential-panel.tsx
    - src/components/audit-panel.tsx
    - tests/phase1-live-room-ui.spec.ts
  modified:
    - package.json
    - src/components/live-room.tsx
    - src/components/pixel-office-game.tsx
    - src/app/live-room.css
    - src/app/api/mcp/route.ts
    - src/app/api/rooms/[code]/events/route.ts
    - public/wedig-agent.mjs
    - playwright.config.ts

key-decisions:
  - "Render task controls only from server-returned allowedActions and send the returned expected version on every transition."
  - "Clear the protected room snapshot after post-authorization 401/403 responses; permit legacy session recovery only before a protected snapshot has loaded."
  - "Validate character speech only at the AI MCP tool boundary so human REST chat and professional artifact bodies remain verbatim."
  - "Fetch credentials for every approved member but construct and fetch audit UI only for the server-confirmed host."
  - "Track whether protected room authority was ever established so concurrent 401 handlers cannot reinterpret revocation as initial-session recovery."
  - "Run local Playwright against a production build to remove HMR compilation resets from four-worker verification."

patterns-established:
  - "Authority termination: clear React refs/state, local room capability, and office projection together before rendering recovery copy."
  - "Sensitive lists: retain typed redacted metadata only, update from server results, and explicitly name selected versus wider destructive scope."

requirements-completed: [GOV-01, GOV-03, GOV-06, WORK-02]

coverage:
  - id: D1
    description: "Pending, approved, removed, revoked, loading, and retryable live-room states fail closed without protected-content flashes."
    requirement: GOV-01
    verification:
      - kind: automated_ui
        ref: "tests/phase1-live-room-ui.spec.ts#membership, protected state, legal task actions, stale recovery, and focused chat stay server-owned"
        status: pass
      - kind: automated_ui
        ref: "tests/phase1-live-room-ui.spec.ts#loading, retryable, revoked, credential, and host audit panels fail closed without leaking protected bodies"
        status: pass
    human_judgment: false
  - id: D2
    description: "Task cards expose canonical owner, criteria, dependencies, state, version, terminal reason, and only legal server actions."
    requirement: WORK-02
    verification:
      - kind: automated_ui
        ref: "tests/phase1-live-room-ui.spec.ts#membership, protected state, legal task actions, stale recovery, and focused chat stay server-owned"
        status: pass
      - kind: integration
        ref: "npm run test:phase1-workflow"
        status: pass
    human_judgment: false
  - id: D3
    description: "Users inspect redacted room-session metadata and revoke one selected connection or an explicitly confirmed wider scope."
    requirement: GOV-03
    verification:
      - kind: automated_ui
        ref: "tests/phase1-live-room-ui.spec.ts#loading, retryable, revoked, credential, and host audit panels fail closed without leaking protected bodies"
        status: pass
      - kind: integration
        ref: "npm run test:phase1-credentials-audit"
        status: pass
    human_judgment: false
  - id: D4
    description: "Hosts inspect newest-first redacted consequential audit history while members neither render nor request it."
    requirement: GOV-06
    verification:
      - kind: automated_ui
        ref: "tests/phase1-live-room-ui.spec.ts#loading, retryable, revoked, credential, and host audit panels fail closed without leaking protected bodies"
        status: pass
    human_judgment: false
  - id: D5
    description: "Focused chat preserves English and IME input, office labels remain legible without Lounge/Debug overlays, and AI MCP speech is concise informal Korean."
    verification:
      - kind: automated_ui
        ref: "tests/phase1-live-room-ui.spec.ts#MCP AI speech and Phaser office contracts"
        status: pass
      - kind: e2e
        ref: "npm run test:e2e -- --workers=1 (35 passed)"
        status: pass
    human_judgment: false

duration: 40min
completed: 2026-07-20
status: complete
---

# Phase 1 Plan 04: Protected Live-Room Governance Summary

**Server-owned live-room governance now exposes safe membership, task, credential, and audit controls without weakening WeDig's pixel-mole collaboration experience.**

## Performance

- **Duration:** 40 min
- **Started:** 2026-07-20T08:34:00Z
- **Completed:** 2026-07-20T09:14:00Z
- **Tasks:** 3
- **Files modified:** 9

## Accomplishments

- Added fail-closed pending/loading/denied/retry states that remove protected room and office data as soon as authority ends.
- Rendered server-owned task ownership, criteria, dependencies, versions, terminal reasons, canonical progress, and returned legal transitions.
- Added independently scoped redacted connection management and newest-first host-only audit history with explicit destructive confirmations.
- Preserved English/IME chat input, simplified and enlarged real mole labels/bubbles, and enforced concise informal AI speech only through MCP.

## Task Commits

Each task was committed atomically:

1. **Task 1: Lock the live-room governance journey with a failing browser test** - `0c66ba7` (test)
2. **Task 2: Render server-owned membership and legal task state** - `edbdfee` (feat)
3. **Task 3: Add scoped connection management and host audit panels** - `efe8675` (feat)

Additional verified correction:

- `7a93d14` (fix) - retained the existing connector's `mole speech` proof phrase while preserving stricter informal guidance.
- `e610a45` (fix) - stabilized four-worker loading, polling, stream cleanup, and post-revocation authority termination.

## Files Created/Modified

- `tests/phase1-live-room-ui.spec.ts` - Two-account protected-state, task, credential, audit, input, Phaser, and MCP speech proof.
- `src/components/live-room.tsx` - Fail-closed membership shell, canonical task UI, scoped actions, and panel integration.
- `src/components/credential-panel.tsx` - Redacted session list and selected/all revocation confirmations.
- `src/components/audit-panel.tsx` - Host-only redacted audit list with cursor pagination.
- `src/components/pixel-office-game.tsx` - IME-safe global capture behavior and legible functional overlays.
- `src/app/live-room.css` - Responsive governance, confirmation, credential, and audit presentation.
- `src/app/api/mcp/route.ts` - AI-only model prefix, sentence bound, and informal-register validation.
- `public/wedig-agent.mjs` - Matching resident prompt contract.
- `package.json` - Focused Plan 01-04 Playwright command.
- `playwright.config.ts` - Deterministic local production-build test server with isolated storage.
- `src/app/api/rooms/[code]/events/route.ts` - Explicit abort-listener removal for closed SSE streams.

## Decisions Made

- UI authority is never inferred from role-like text or task state; current server membership, projection, and `allowedActions` are the sole source.
- A 401/403 after protected content has loaded clears all protected React state instead of silently minting replacement authority.
- Credential and audit panels poll at a bounded one-second cadence so their rows remain server-confirmed without optimistic security state.
- AI character-style validation is deliberately limited to `send_room_message` through MCP; human REST messages and artifact bytes are untouched.
- Once a protected snapshot has loaded, every later 401/403 is terminal for that connection even when concurrent panel and room requests finish out of order.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Test bug] Corrected the protected canary and strict accessibility locators**
- **Found during:** Tasks 1-3 browser verification
- **Issue:** The initial test used a host-owned task that is intentionally absent from a member's role-filtered task list, read local storage before it stabilized, and matched framework announcers as generic status/alert elements.
- **Fix:** Used protected room chat as the cross-role canary, waited for a valid stored session, and filtered status/alert locators by their contracted text.
- **Files modified:** `tests/phase1-live-room-ui.spec.ts`
- **Verification:** Focused suite passes 4/4.
- **Committed in:** `edbdfee`, `efe8675`

**2. [Rule 1 - Compatibility] Restored the connector proof phrase after strengthening its prompt**
- **Found during:** Full E2E verification
- **Issue:** The stricter prompt said `mole-style sentences`, breaking an existing source contract that requires the literal `mole speech` phrase.
- **Fix:** Kept the exact proof phrase while retaining model prefix, one/two sentence, 반말, and no-honorific rules.
- **Files modified:** `public/wedig-agent.mjs`
- **Verification:** Affected legacy/workflow group passes 9/9 and full serial suite passes 35/35.
- **Committed in:** `7a93d14`

**3. [Rule 1 - Test reliability] Removed parallel loading and server lifecycle races**
- **Found during:** Independent post-merge four-worker verification
- **Issue:** The loading fixture awaited navigation before observing its gated request, polling requests overlapped during cold compilation, and the dev server reset unrelated requests under HMR load.
- **Fix:** Seeded and gated the exact approved session before navigation completion, guaranteed route/page cleanup, made credential and audit polling single-flight and abortable, removed SSE abort listeners, and ran local E2E against a production build.
- **Files modified:** `tests/phase1-live-room-ui.spec.ts`, `src/components/credential-panel.tsx`, `src/components/audit-panel.tsx`, `src/app/api/rooms/[code]/events/route.ts`, `playwright.config.ts`
- **Verification:** Loading scenario passes repeated focused runs; full four-worker suite passes 35/35 without listener warnings.
- **Committed in:** `e610a45`

**4. [Rule 1 - Security race] Prevented silent credential recovery after revocation**
- **Found during:** Production-server focused verification
- **Issue:** A concurrent 401 could observe `roomRef` after another handler cleared it and mistake post-authorization revocation for an initial missing snapshot, minting replacement authority.
- **Fix:** Added a monotonic protected-snapshot marker and permit legacy session recovery only before the first authorized room snapshot.
- **Files modified:** `src/components/live-room.tsx`, `tests/phase1-live-room-ui.spec.ts`
- **Verification:** Revocation scenario passes twice consecutively and the full four-worker suite passes.
- **Committed in:** `e610a45`

---

**Total deviations:** 4 auto-fixed bugs.
**Impact on plan:** All fixes preserve existing contracts and test the intended authority boundaries; no feature scope was added.

## Issues Encountered

- The original local four-worker run exposed cold-dev compilation, overlapping refresh, and a revocation/recovery race. The final production-server run passed all 35 tests at four workers with no request resets or listener warnings.

## Verification

- `npm run typecheck` - passed
- `npm run build` - passed
- `npm run test:phase1-live-room-ui` - 4 passed
- `npm run test:phase1-credentials-audit` - 4 passed
- `npm run test:phase1-workflow` - 7 passed
- `npm run test:e2e -- --workers=1` - 35 passed
- repeated loading/revocation scenario - 2/2 passed after the final security fix
- repeated transition-reachability scenario at four workers - 4/4 passed
- `npm test` (four workers) - 35/35 passed

## User Setup Required

None - no packages, external services, credentials, or GPU resources were added.

## Next Phase Readiness

- Phase 2 can publish durable events into a live room whose client already clears stale authority and renders canonical workflow state.
- Credential and audit surfaces are ready to include later run credentials and run-control events without changing their trust boundary.

## Self-Check: PASSED

- Created files exist: credential panel, audit panel, focused UI test, and this summary.
- Task and correction commits exist: `0c66ba7`, `edbdfee`, `efe8675`, `7a93d14`, and `e610a45`.
- Protected-state, redaction, production build, repeated focused tests, and the full four-worker browser suite all pass without listener warnings.

---
*Phase: 01-collaboration-contracts-and-security-foundation*
*Completed: 2026-07-20*
