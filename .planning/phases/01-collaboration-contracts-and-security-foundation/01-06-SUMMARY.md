---
phase: 01-collaboration-contracts-and-security-foundation
plan: "06"
subsystem: ui
tags: [playwright, accessibility, responsive, reduced-motion, fullscreen, fail-closed]

requires:
  - phase: 01-04
    provides: fail-closed protected room states, scoped credentials, audit presentation, and real-member Phaser projection
  - phase: 01-05
    provides: canonical cross-surface projection, locale chrome, board and owner pagination, and approved-only results
provides:
  - deterministic browser backstops for empty, partial, loading, error, retry, confirmation, high-volume, and adversarial-content states
  - keyboard-linked tabs, visible focus, confirmation focus return, 44px targets, and reduced-motion-aware Phaser behavior
  - locally bounded task, credential, and audit collections across 320px, 760px, 1180px, 200 percent zoom, and fullscreen
  - four-worker-safe cross-surface projection fixtures and one aggregate Phase 1 verification command
affects: [phase-02-events, phase-03-connector, phase-04-review, accessibility, responsive-ui, evaluation]

tech-stack:
  added: []
  patterns: [deterministic route-injected UI fixtures, roving tab focus, locally bounded untrusted collections, matchMedia-driven Phaser motion policy]

key-files:
  created:
    - tests/phase1-ui-states.spec.ts
  modified:
    - package.json
    - src/components/post-detail.tsx
    - src/components/credential-panel.tsx
    - src/components/audit-panel.tsx
    - src/components/live-room.tsx
    - src/components/pixel-office-game.tsx
    - src/app/globals.css
    - src/app/game.css
    - src/app/live-room.css
    - tests/phase1-cross-surface.spec.ts

key-decisions:
  - "Keep arrow-key tab movement as manual activation: focus moves among tabs while the active office panel remains mounted until Enter or click selects another tab."
  - "Treat reduced motion as a control-path input: stop decorative sprite tweens and autonomous idle roaming while preserving user-directed and state-bearing movement."
  - "Bound task, credential, and audit histories inside their owning panels so adversarial volume cannot move recovery controls or trusted state off the page."
  - "Make parallel projection tests select their canonical category before lookup so unrelated pagination fixtures cannot hide the target card."

patterns-established:
  - "State fixture: intercept only test-browser reads, inject complete deterministic room snapshots, and keep production APIs free of test-only state switches."
  - "Long-content containment: min-width zero plus anywhere wrapping at text boundaries, with max-height and local overflow on repeated collections."

requirements-completed: [GOV-01, GOV-03, GOV-06, WORK-02, WORK-06, WORK-07]

coverage:
  - id: D1
    description: "Empty, partial, loading, retryable, revoked, credential-confirmation, and audit states remain literal, fail closed, and restore focus safely."
    requirement: GOV-03
    verification:
      - kind: automated_ui
        ref: "tests/phase1-ui-states.spec.ts#state taxonomy keeps empty, partial, loading, error, and focus feedback fail closed"
        status: pass
      - kind: automated_ui
        ref: "tests/phase1-live-room-ui.spec.ts#loading, retryable, revoked, credential, and host audit panels fail closed without leaking protected bodies"
        status: pass
    human_judgment: false
  - id: D2
    description: "Tabs, progress, confirmations, motion preferences, focus rings, and fullscreen recovery remain keyboard reachable without color-only state."
    requirement: GOV-01
    verification:
      - kind: automated_ui
        ref: "tests/phase1-ui-states.spec.ts#keyboard tabs, semantic progress, reduced motion, and fullscreen state stay reachable"
        status: pass
    human_judgment: false
  - id: D3
    description: "Fifty-row task, credential, and audit fixtures plus 4000-character messages and long Korean identifiers remain locally bounded at required widths and 200 percent zoom."
    requirement: WORK-02
    verification:
      - kind: automated_ui
        ref: "tests/phase1-ui-states.spec.ts#responsive overflow contains fifty rows and adversarial long text locally"
        status: pass
    human_judgment: false
  - id: D4
    description: "Locale, twelve-item board and owner paging, Top 10 rank hierarchy, category labels, GitHub identity, office labels, input safety, and MCP speech policy remain backstopped."
    requirement: WORK-06
    verification:
      - kind: automated_ui
        ref: "tests/phase1-ui-states.spec.ts#refinement backstops preserve locale, pagination, ranking, identity, office labels, and MCP speech policy"
        status: pass
      - kind: automated_ui
        ref: "tests/phase1-cross-surface.spec.ts"
        status: pass
    human_judgment: false
  - id: D5
    description: "The complete Phase 1 contract and repository browser suite remain stable under four-worker execution."
    requirement: WORK-07
    verification:
      - kind: integration
        ref: "npm run test:phase1 (34 passed)"
        status: pass
      - kind: e2e
        ref: "npx playwright test --workers=4 (44 passed)"
        status: pass
      - kind: other
        ref: "npm run typecheck && npm run build"
        status: pass
    human_judgment: false

duration: 28min
completed: 2026-07-20
status: complete
---

# Phase 1 Plan 06: UI State and Accessibility Backstops Summary

**Phase 1 now has deterministic fail-closed UI evidence across authority states, keyboard and motion modes, adversarial content, high-volume collections, required viewports, zoom, and fullscreen.**

## Performance

- **Duration:** 28 min
- **Started:** 2026-07-20T10:14:00Z
- **Completed:** 2026-07-20T10:42:00Z
- **Tasks:** 3
- **Files modified:** 11

## Accomplishments

- Added a deterministic four-journey Playwright suite covering the Phase 1 UI taxonomy and every held-out Plan 05 refinement without adding a production test API.
- Made tabs, progress, destructive confirmations, retry feedback, focus rings, target sizes, and Phaser reduced-motion behavior accessible and fail closed.
- Kept 50-row collections and adversarial messages, Korean criteria, IDs, display names, and file names contained at 320/760/1180, 200% zoom, and fullscreen.
- Added `test:phase1` and made cross-surface projection lookup independent of concurrent page-one mutations.

## Task Commits

Each task was committed atomically:

1. **Task 1: Add deterministic UI state and visual backstops** - `4cacb40` (test)
2. **Task 2: Make state feedback and interactions accessible and fail closed** - `dc0b814` (feat)
3. **Task 3: Apply responsive, overflow, and long-text contracts** - `c50395b` (feat)

Additional verified test-isolation corrections:

- `5824170` (test) - replaced thirteen mutable refinement posts with one UI fixture plus source-level pager/ranking contracts.
- `48faf8b` (test) - scoped cross-surface board projection lookup to its canonical AI/Data category under full parallelism.

## Files Created/Modified

- `tests/phase1-ui-states.spec.ts` - Deterministic state, accessibility, density, geometry, and refinement browser contracts.
- `package.json` - Focused UI-state and aggregate Phase 1 verification commands.
- `src/components/post-detail.tsx` - Linked tab/panel semantics and roving keyboard focus.
- `src/components/credential-panel.tsx`, `src/components/audit-panel.tsx`, `src/components/live-room.tsx` - Exact empty/error copy and safe confirmation focus behavior.
- `src/components/pixel-office-game.tsx` - Reduced-motion state, tween suppression, and disabled autonomous roaming.
- `src/app/globals.css`, `src/app/game.css`, `src/app/live-room.css` - Visible focus, 44px targets, long-token wrapping, bounded collections, and explicit fullscreen placement.
- `tests/phase1-cross-surface.spec.ts` - Pagination-safe projection lookup in fully parallel runs.

## Decisions Made

- Arrow keys move tab focus without automatically unmounting the active panel; click or activation changes content.
- Reduced motion suppresses ambience and autonomous movement, while user-directed and semantically meaningful movement remains available.
- Repeated untrusted content scrolls inside a bounded owning region rather than expanding the page and displacing trusted controls.
- Parallel browser fixtures select a stable category contract before locating a post instead of assuming unrelated test data cannot alter page 1.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Test reliability] Removed cross-test pagination pollution from the refinement backstop**
- **Found during:** Aggregate four-worker verification
- **Issue:** The refinement test created thirteen newest posts and could push another parallel test's target card off page 1.
- **Fix:** Retained one game-category UI fixture and asserted board/My page size and Top 10 mechanics directly from their deterministic source contracts.
- **Files modified:** `tests/phase1-ui-states.spec.ts`
- **Verification:** Focused refinement test passes; aggregate Phase 1 suite passes 34/34.
- **Committed in:** `5824170`

**2. [Rule 1 - Test reliability] Made existing cross-surface lookups independent of concurrent paging fixtures**
- **Found during:** Aggregate four-worker verification after the first isolation fix
- **Issue:** The Plan 05 cross-surface tests already shared page 1 with their fully parallel thirteen-post paging fixture.
- **Fix:** Selected the fixtures' unique AI/Data category before reading the canonical board projection.
- **Files modified:** `tests/phase1-cross-surface.spec.ts`
- **Verification:** Cross-surface file passes 5/5 with four workers; full E2E passes 44/44.
- **Committed in:** `48faf8b`

---

**Total deviations:** 2 auto-fixed test-reliability issues.
**Impact on plan:** Both fixes strengthen deterministic evidence without changing production behavior, packages, trust boundaries, or scope.

## TDD Gate Compliance

- RED: `4cacb40` captured failing empty-copy, linked-tab, and bounded-credential assertions before implementation.
- GREEN: `dc0b814` passed the state/keyboard/motion journey; `c50395b` passed all four UI-state journeys.
- No refactor-only production commit was needed after the responsive containment pass.

## Issues Encountered

- The first two aggregate runs exposed fully-parallel page-one assumptions. Both were converted to deterministic category/source contracts, after which the aggregate and full suites passed.
- The UI safety gate reported `frontend: true`, `hasUiSpec: true`, and `block: false`; no third-party registry or new UI dependency was introduced.

## Verification

- `npm run test:phase1-ui-states` - 4 passed
- `npm run test:phase1` - 34 passed, including 29 four-worker browser tests
- `npx playwright test --workers=4` - 44 passed
- `npm run typecheck` - passed
- `npm run build` - passed
- `node C:\Users\J\.codex\gsd-core\bin\gsd-tools.cjs check ui-safety-gate 01` - non-blocking with the Phase 1 UI-SPEC present

## Known Stubs

None. The scan found no new TODO, FIXME, placeholder, coming-soon, mock-data, or unwired UI paths in Plan 06 changes.

## User Setup Required

None - no packages, credentials, external services, or GPU resources were added.

## Next Phase Readiness

- Phase 1's authority, workflow, projection, and UI evidence is complete and stable under the repository's four-worker browser configuration.
- Phase 2 can add durable ordered events and trigger delivery without reopening client-side authority or responsive state contracts.

## Self-Check: PASSED

- Summary, created test suite, and all five implementation/isolation commits exist.
- Aggregate, full four-worker E2E, typecheck, build, and UI safety claims match the latest command results.
- No new endpoint, authentication path, filesystem access, schema, or package changed the documented threat surface.

---
*Phase: 01-collaboration-contracts-and-security-foundation*
*Completed: 2026-07-20*
