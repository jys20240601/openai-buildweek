---
phase: 02-durable-event-replay-and-trigger-engine
plan: "11"
subsystem: live-room-ui
tags: [ui, replay, run-monitor, i18n, accessibility, responsive]
requires:
  - phase: 02-10
    provides: server-owned targeted routing, causal budgets, and the bounded run projection
  - phase: 02-09
    provides: fenced run lifecycle and the ten-state REST/MCP run view
provides:
  - localized replay banner exposing connected, reconnecting, and repairing state without protocol jargon
  - bounded agent run monitor rendering all ten server states, lease health, cause, last activity, and allowlisted terminal reasons
  - host-only redacted diagnostics disclosure and server-returned run actions with confirmation and expected version
  - office and roster working state derived exclusively from an active server run holding a valid lease
affects: [live-room, pixel-office, locale, phase2-ui-suite]
tech-stack:
  added: []
  patterns: [server-projection-only UI state, closed-allowlist label maps routed through i18n, bounded panel scroll regions, reduced-motion suppression of decorative liveness]
key-files:
  created:
    - tests/phase2-ui.spec.ts
  modified:
    - package.json
    - src/components/live-room.tsx
    - src/components/office.tsx
    - src/components/pixel-office-game.tsx
    - src/lib/i18n.ts
    - src/app/live-room.css
    - src/app/game.css
    - tests/phase1-ui-states.spec.ts
key-decisions:
  - "Working state anywhere in the room is derived only from a server run in running or reviewing with leaseHealth active; tasks, presence heartbeats, and client timers can no longer imply activity."
  - "The run monitor renders for every member because the server already scopes rows by role, while the diagnostics disclosure and the member column stay host-only."
  - "Terminal reasons and lease health render through closed allowlist maps into locale keys, so an unknown server value degrades to the unavailable label instead of leaking raw text."
  - "Redacted diagnostics expose only shortened run and cause identifiers plus cursor, fence generation, and version; the primary row carries no protocol vocabulary at all."
patterns-established:
  - "Every new chrome string routes through i18n.ts with matching ko and en entries; user-authored cause titles and member names render verbatim."
  - "Run history owns a bounded 520px scroll region so fifty rows and four-thousand-character text cannot displace room controls or cause page overflow."
  - "Run action buttons appear only when the server returns them in allowedActions and always submit the projected expectedVersion and expectedFence."
requirements-completed: [EVNT-06, EVNT-07]
coverage:
  - id: D1
    description: "All ten run states render as distinct localized text with lease health, cause, last activity, and allowlisted terminal reason."
    requirement: EVNT-06
    verification:
      - kind: e2e
        ref: "tests/phase2-ui.spec.ts#host run monitor renders every state, lease health, and only server-returned actions"
        status: pass
    human_judgment: false
  - id: D2
    description: "Empty, loading, error, partial, and zero-one-many shells follow the contracted copy with no fabricated rows."
    requirement: EVNT-06
    verification:
      - kind: e2e
        ref: "tests/phase2-ui.spec.ts#run monitor empty, loading, error, and partial states follow the contract"
        status: pass
    human_judgment: false
  - id: D3
    description: "Participants understand connection recovery in localized plain language with no cursor, fence, sequence, or receipt vocabulary."
    requirement: EVNT-07
    verification:
      - kind: e2e
        ref: "tests/phase2-ui.spec.ts#replay banner localizes connection recovery without protocol jargon"
        status: pass
    human_judgment: false
  - id: D4
    description: "Non-hosts receive no diagnostics shell, no foreign run rows, and no private protocol fields in the DOM."
    requirement: EVNT-07
    verification:
      - kind: e2e
        ref: "tests/phase2-ui.spec.ts#participants receive no host diagnostics shell and no foreign run rows"
        status: pass
    human_judgment: false
  - id: D5
    description: "Stop and retry confirm explicitly, submit expected version and fence, and recover safely from a stale-version conflict."
    requirement: EVNT-06
    verification:
      - kind: e2e
        ref: "tests/phase2-ui.spec.ts#host run actions confirm, disable the pending row, and refresh stale state"
        status: pass
    human_judgment: false
  - id: D6
    description: "Pixel office activity matches an active server run with a valid lease and never an assigned task or transient presence."
    requirement: EVNT-07
    verification:
      - kind: e2e
        ref: "tests/phase2-ui.spec.ts#pixel office shows working only for an active server run with a valid lease"
        status: pass
    human_judgment: false
  - id: D7
    description: "Fifty rows and four-thousand-character safe text stay panel-scrolled with 44x44px controls at 320, 760, 1180, and 200% zoom."
    requirement: EVNT-06
    verification:
      - kind: e2e
        ref: "tests/phase2-ui.spec.ts#run monitor contains volume and adversarial text at 320, 760, 1180, and 200% zoom"
        status: pass
    human_judgment: false
  - id: D8
    description: "Controls are keyboard reachable with visible focus and returned focus, changes announce politely, and reduced motion removes state animation."
    requirement: EVNT-07
    verification:
      - kind: e2e
        ref: "tests/phase2-ui.spec.ts#run monitor stays keyboard reachable, announced, and motion-free under reduced motion"
        status: pass
    human_judgment: false
duration: 25min
completed: 2026-07-21
status: complete
---

# Phase 2 Plan 11: Replay Status, Host Run Monitor, and Truthful Office Summary

**The room now shows server replay health and every agent run state in plain localized language, and a mole only works when a server run actually holds a valid lease.**

## Performance

- **Duration:** 25 min
- **Started:** 2026-07-20T17:25:01Z
- **Completed:** 2026-07-20T17:49:34Z
- **Tasks:** 3
- **Files modified:** 8 (1 created)

## Accomplishments

- Added `tests/phase2-ui.spec.ts` and the `test:phase2-ui` script covering ten run states, both roles, actions, diagnostics redaction, every state shell, office truth, volume, long text, and accessibility.
- Replaced the bare connection line with a localized replay banner carrying connected/reconnecting/repairing copy, last sync time, and the retry and recovery actions.
- Built the bounded host run monitor rendering member, cause, ten localized states, lease health, last activity, and allowlisted terminal reasons from the server projection alone.
- Gated the redacted diagnostics disclosure to hosts and wired stop/retry to server `allowedActions` with explicit confirmation, expected version and fence, pending-row disabling, and stale-version recovery.
- Cut the last fabricated activity path: office moles, the roster label, and the HUD count now read only from an active server run with a valid lease, and disconnected moles hold their last canonical position.
- Added 61 ko and en locale entries so no new chrome string is hard-coded in either language.

## Task Commits

1. **Pin replay banner, run monitor, and office truth UI contracts** - `28b1371` (test)
2. **Deliver localized replay status and host run monitor** - `54202f8` (feat)
3. **Enforce truthful office state and responsive accessibility** - `8359a6c` (feat)

## Files Created/Modified

- `tests/phase2-ui.spec.ts` - Eight scenarios covering states, roles, actions, diagnostics, office truth, responsive volume, long text, and accessibility.
- `package.json` - `test:phase2-ui` script and its inclusion in `test:phase2`.
- `src/components/live-room.tsx` - Run projection state and polling, replay banner, run monitor, diagnostics disclosure, run confirmations, and run-derived member projection.
- `src/components/office.tsx` - HUD working count sourced from run-derived member state.
- `src/components/pixel-office-game.tsx` - Disconnected moles stop walking and hold their last canonical position.
- `src/lib/i18n.ts` - ko and en entries for connection, recovery, ten run states, lease health, thirteen terminal reasons, diagnostics, and confirmation copy.
- `src/app/live-room.css` - Replay banner, bounded run panel, 44x44px controls, focus rings, responsive columns, and reduced-motion rules.
- `src/app/game.css` - Reduced-motion suppression of decorative liveness animation.
- `tests/phase1-ui-states.spec.ts` - Deterministic sync trigger for the connection-error assertion.

## Decisions Made

- Working state is a server fact, not a UI inference. The previous projection marked a member working whenever a task sat in queued, in_progress, or submitted, which made the office look busy with no connector attached at all. Working now requires a run in `running` or `reviewing` whose `leaseHealth` is `active`.
- The run monitor renders for every member rather than hosts only, because `listAgentRuns` already scopes rows by role. The host-only surface is the member column and the diagnostics disclosure, which is where the disclosure risk actually lives.
- Terminal reasons and lease health map through closed allowlists into locale keys. An unrecognised server value renders as the unavailable label instead of leaking raw enum text into the UI.
- Diagnostics show only shortened identifiers plus cursor, fence generation, and version. The primary run row contains no protocol vocabulary at all, so the participant-facing surface stays jargon-free by construction.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Made the Phase 2 reconnect fixture trigger its own sync**

- **Found during:** Task 2 (replay banner verification)
- **Issue:** The reconnect scenario broke the room snapshot endpoint and then waited for the banner to flip. The client only re-syncs on a 15-second backoff timer or an SSE room event, so the assertion depended on timer luck rather than on behaviour.
- **Fix:** The test now sends a chat message after breaking the endpoint. The message POST succeeds against the real server and its follow-up sync deterministically hits the failing snapshot, flipping the banner to reconnecting.
- **Files modified:** `tests/phase2-ui.spec.ts`
- **Verification:** `replay banner localizes connection recovery without protocol jargon` passes.
- **Committed in:** `54202f8`

**2. [Rule 1 - Bug] Repaired the same latent timing flaw in the Phase 1 connection assertion**

- **Found during:** Task 3 (full verification)
- **Issue:** `npm run test:phase1-ui-states` failed on the connection-error alert. Direct bisection proved this is not a regression: restoring `live-room.tsx`, `office.tsx`, `pixel-office-game.tsx`, `i18n.ts`, `live-room.css`, and `game.css` to commit `28b1371` reproduced the identical failure, and disabling the new run polling or reverting the office derivation individually did not change the outcome. The assertion allowed 10 seconds for a sync that the client schedules 15 seconds after mount.
- **Fix:** Applied the same deterministic trigger as above — a chat message whose follow-up sync hits the failing snapshot.
- **Files modified:** `tests/phase1-ui-states.spec.ts`
- **Verification:** All five Phase 1 UI state tests pass.
- **Committed in:** `8359a6c`

**3. [Rule 2 - Missing critical functionality] Added the run-history reload action**

- **Found during:** Task 2
- **Issue:** The UI spec names a retryable load-error state but supplies no CTA for it, which would leave a failed run-history fetch with no recovery path other than waiting for the next poll.
- **Fix:** Added the `runReload` key in both locales and a reload button that renders beside the load-error alert.
- **Files modified:** `src/lib/i18n.ts`, `src/components/live-room.tsx`, `src/app/live-room.css`
- **Verification:** `run monitor empty, loading, error, and partial states follow the contract` passes.
- **Committed in:** `54202f8`

**4. [Rule 2 - Missing critical functionality] Raised task action controls to the 44px target**

- **Found during:** Task 3
- **Issue:** `01-UI-REVIEW.md` flagged `.task-actions button` at 36px, below the accessibility target the Phase 2 contract also requires.
- **Fix:** Raised the desktop minimum height to 44px, matching the existing mobile rule.
- **Files modified:** `src/app/live-room.css`
- **Verification:** Phase 1 and Phase 2 UI suites pass.
- **Committed in:** `54202f8`

---

**Total deviations:** 4 auto-fixed issues.
**Impact on plan:** None expanded product scope. Two were test-determinism repairs, one closed a missing recovery path the spec implied, and one closed a known Phase 1 accessibility debt inside the file this plan already owns.

## Issues Encountered

- The Phase 1 UI-state failure initially looked like a regression from run polling. Bisecting by restoring each changed source file to the pre-implementation commit proved the failure predates this plan; the assertion was simply racing a 15-second client timer.

## Notes for the Phase 2 UI Review

- The spec's `연결 확인 중` expiring-lease label is intentionally unused. The server projects only `active`, `expired`, `inactive`, and `unclaimed`, and deriving an expiring state client-side would be exactly the clock-based inference this plan removes.
- The run monitor lives in the existing live-room side column rather than as a new column beside the Phaser canvas, because the office and the live room are separate components. The `min-width:1180px` rule pins that column to 360–420px, matching the spec's width band.

## Verification

- `npm run typecheck` - passed
- `npm run test:phase2-ui` - 8/8 passed
- `npm run test:phase1-ui-states` - 5/5 passed
- `npm run build` - passed

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- The room UI now consumes the fenced run lifecycle and bounded budgets end to end, closing the Phase 2 UI slice.
- Phase 3 owns model execution; this plan started no Codex process and did not change the resident connector.
- No blockers remain.

## Self-Check: PASSED

- `tests/phase2-ui.spec.ts` exists and every declared modified file is committed.
- All three task commits (`28b1371`, `54202f8`, `8359a6c`) are present in history.
- Type checking, all 8 Phase 2 UI tests, all 5 Phase 1 UI state tests, and the production build pass.
- The three pre-existing dirty items (`.planning/config.json`, `next-env.d.ts`, `graphify-out/`) remain untouched.

---
*Phase: 02-durable-event-replay-and-trigger-engine*
*Completed: 2026-07-21*
