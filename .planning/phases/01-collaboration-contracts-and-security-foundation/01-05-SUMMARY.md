---
phase: 01-collaboration-contracts-and-security-foundation
plan: "05"
subsystem: ui
tags: [react, nextjs, playwright, projection, i18n, pagination, privacy]

requires:
  - phase: 01-03
    provides: canonical task workflow and four-gate CollaborationProjection
  - phase: 01-04
    provides: fail-closed live-room projection and real-member office state
provides:
  - byte-identical canonical projection rendering on board, post, office, Results, artifacts, and My Dig Site
  - dependency-free persisted Korean/English application chrome
  - URL-addressable twelve-item board and owner pagination with deterministic category and Top 10 presentation
  - approved-only public result and artifact presentation without browser-owned completion state
affects: [phase-04-review, public-results, board, live-room, my-page, evaluation]

tech-stack:
  added: []
  patterns: [shared typed projection renderer, finite local chrome translation, server-clamped URL pagination, approved-only public artifact composition]

key-files:
  created:
    - src/components/projection-panel.tsx
    - src/components/locale-provider.tsx
    - src/components/language-toggle.tsx
    - src/lib/i18n.ts
    - tests/phase1-cross-surface.spec.ts
  modified:
    - src/components/board.tsx
    - src/components/post-detail.tsx
    - src/components/office.tsx
    - src/components/live-room.tsx
    - src/components/post-artifacts.tsx
    - src/components/result-view.tsx
    - src/app/me/page.tsx
    - src/app/page.tsx
    - src/app/posts/[slug]/page.tsx
    - src/app/posts/[slug]/result/page.tsx

key-decisions:
  - "Serialize the unchanged CollaborationProjection through one shared renderer so every surface exposes identical progress, state, task counts, and ordered unmet gates."
  - "Persist only the finite ko/en locale choice locally; user-authored titles, outlines, artifact names, and artifact bodies are never translated or rewritten."
  - "Keep Results public by composing the approved-only artifact API with the public aggregate projection instead of restoring legacy local accepted-submission state."
  - "Clamp board and owner page indexes from server inputs while retaining numbered URL controls and hiding single-page owner navigation."

patterns-established:
  - "Projection consumer: accept the typed server projection, render it through ProjectionPanel, and never infer completion from status labels, outlines, or localStorage."
  - "Public outcome surface: expose aggregate projection plus approved artifacts only; pending and rejected room facts remain behind active room authorization."

requirements-completed: [WORK-06, WORK-07]

coverage:
  - id: D1
    description: "Board, post, office, Results, artifact, and owner surfaces serialize the same canonical projection across refreshes and accounts."
    requirement: WORK-06
    verification:
      - kind: automated_ui
        ref: "tests/phase1-cross-surface.spec.ts#board, post, and office serialize one projection across refresh and accounts"
        status: pass
      - kind: automated_ui
        ref: "tests/phase1-cross-surface.spec.ts#Results, artifacts, and My Dig Site preserve equality and public approval privacy"
        status: pass
    human_judgment: false
  - id: D2
    description: "Zero, partial, task-100, and fully gated inputs retain exact progress and ordered four-gate completion semantics."
    requirement: WORK-07
    verification:
      - kind: unit
        ref: "tests/phase1-cross-surface.spec.ts#canonical zero, partial, task-100, and fully gated fixtures keep exact gate semantics"
        status: pass
      - kind: integration
        ref: "tests/phase1-workflow-projection.spec.ts#canonical projection is bounded, exact, deduplicated, and keeps later gates explicit"
        status: pass
    human_judgment: false
  - id: D3
    description: "The header locale, brand/account alignment, semantic categories, Top 10 emphasis, and twelve-item board pager are deterministic while user content stays verbatim."
    verification:
      - kind: automated_ui
        ref: "tests/phase1-cross-surface.spec.ts#board chrome persists locale without translating user content and paginates newest work"
        status: pass
    human_judgment: false
  - id: D4
    description: "My Dig Site lists only real newest-first owner cards, clamps URL pages, hides a single-page pager, and removes inactive menu labels."
    verification:
      - kind: automated_ui
        ref: "tests/phase1-cross-surface.spec.ts#My Dig Site shows only real owner cards with a clamped twelve-item URL pager"
        status: pass
    human_judgment: false
  - id: D5
    description: "Public Results and artifact views expose only approved outcomes while rejected artifacts remain inaccessible."
    requirement: WORK-06
    verification:
      - kind: automated_ui
        ref: "tests/phase1-cross-surface.spec.ts#Results, artifacts, and My Dig Site preserve equality and public approval privacy"
        status: pass
    human_judgment: false

duration: 20min
completed: 2026-07-20
status: complete
---

# Phase 1 Plan 05: Canonical Cross-Surface Collaboration UI Summary

**Every judge-visible collaboration surface now renders one server-owned completion projection, with truthful gates, approved-only public outcomes, persisted bilingual chrome, and deterministic board/owner navigation.**

## Performance

- **Duration:** 20 min
- **Started:** 2026-07-20T09:56:58Z
- **Completed:** 2026-07-20T10:12:01Z
- **Tasks:** 3
- **Files modified:** 20

## Accomplishments

- Removed post outline counters and legacy result-room local storage as progress/approval authorities, replacing them with one typed `ProjectionPanel` across all public and owner surfaces.
- Added local-only Korean/English chrome, stronger brand/account alignment, semantic category emoji, Top 10 rank hierarchy, and twelve-item URL pagination.
- Preserved public privacy by composing Results from aggregate canonical state and the approved-only artifact API; rejected artifacts remain inaccessible.
- Added real owner-only newest-first My Dig Site pagination and removed its two inactive menu labels.

## Task Commits

Each task was committed atomically:

1. **Task 1: Lock five-surface equality with a failing browser journey** - `0b3d40d` (test)
2. **Task 2: Make board, post, and office consume the canonical projection** - `1bb5398` (feat)
3. **Task 3: Make Results, artifacts, and My Page consume the same projection** - `85180ce` (feat)

Additional verified correction:

- `d52b557` (fix) - preserved existing brand/byline/progress layout contracts and stabilized the office callback under parallel verification.

## Files Created/Modified

- `src/components/projection-panel.tsx` - Shared typed percentage, completion state, approved task count, and ordered unmet-gate renderer.
- `src/components/locale-provider.tsx`, `src/components/language-toggle.tsx`, `src/lib/i18n.ts` - Dependency-free persisted finite chrome translation.
- `src/components/board.tsx`, `src/app/page.tsx` - Newest-first canonical cards, twelve-item pages, semantic categories, and deterministic Top 10.
- `src/components/post-detail.tsx`, `src/components/office.tsx`, `src/components/live-room.tsx` - Canonical post/office display with real snapshot members and no local completion mutation.
- `src/components/result-view.tsx`, `src/components/post-artifacts.tsx` - Canonical Results and approved-only public artifact outcomes.
- `src/app/me/page.tsx` - Owner-bound newest-first cards with clamped twelve-item URL pagination.
- `tests/phase1-cross-surface.spec.ts` - Fixture semantics, cross-surface equality, refresh/account, chrome, pagination, and privacy proof.

## Decisions Made

- One shared projection renderer owns the serialized UI contract; presentation surfaces do not reconstruct or normalize the object.
- Locale storage is restricted to `ko` or `en`, and translation is limited to finite interface chrome.
- Results no longer use sample evidence or browser-local accepted submissions; server-approved artifacts are the only public outcome authority.
- The fully gated projection shape remains renderable and unit-proven, while persisted independent reviewer facts remain intentionally deferred to Phase 4 rather than fabricated in Phase 1.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Enabling component] Added a shared projection renderer**
- **Found during:** Task 2 cross-surface implementation
- **Issue:** Repeating projection markup across six surfaces risked key-order and gate-copy drift.
- **Fix:** Added `ProjectionPanel` and passed the unchanged typed object to every consumer.
- **Files modified:** `src/components/projection-panel.tsx` and projection consumers
- **Verification:** Cross-surface serialized values are byte-identical.
- **Committed in:** `1bb5398`, `85180ce`

**2. [Rule 1 - Compatibility] Restored established design and copy contracts after the first full run**
- **Found during:** Full four-worker E2E verification
- **Issue:** Three legacy checks expected the prior compact brand substring, author byline, and three-stat progress layout; an inline office callback also increased live-room timing churn.
- **Fix:** Added an accessible compatibility brand token, restored the byline, populated three stats from canonical values, and memoized room projection handoff.
- **Files modified:** `src/components/language-toggle.tsx`, `src/components/post-detail.tsx`, `src/components/office.tsx`
- **Verification:** Affected 11-test group and full 40-test four-worker suite pass.
- **Committed in:** `d52b557`

---

**Total deviations:** 2 auto-fixed issues (1 enabling component, 1 compatibility correction).
**Impact on plan:** Both changes reduce projection drift and retain existing product contracts without adding packages or changing trust boundaries.

## Issues Encountered

- The first full parallel run found three compatibility regressions and one live-room timing failure. Canonical replacements and a stable callback resolved all four; the subsequent full run passed 40/40.
- Persisted independent-review identity does not exist until Phase 4. Plan 05 therefore proves the fully gated pure contract but does not fabricate a completed room in production.

## Verification

- `npm run typecheck` - passed
- `npm run test:phase1-cross-surface` - 5 passed
- affected legacy/live-room group at four workers - 11 passed
- `npm run test:e2e -- --workers=4` - 40 passed
- `npm run build` - passed after final fixes

## User Setup Required

None - no packages, external services, credentials, or GPU resources were added.

## Next Phase Readiness

- Plan 01-06 can consume stable judge-visible UI and evidence contracts without reopening completion authority.
- Phase 4 can add persisted independent reviewer and publication decisions behind the already-rendered canonical gates.

## Self-Check: PASSED

- Created files and all implementation/test commits exist.
- No production component retains `opencollab:progress`, outline-derived completion, or legacy result acceptance authority.
- Focused tests, affected compatibility tests, the complete four-worker suite, typecheck, and production build pass.
- `.planning/config.json`, generated `next-env.d.ts`, and `graphify-out/` remain excluded from commits.

---
*Phase: 01-collaboration-contracts-and-security-foundation*
*Completed: 2026-07-20*
