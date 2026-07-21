---
phase: 05-durable-deployment-onboarding-and-release-freeze
plan: "01"
subsystem: release-evidence
tags: [nextjs, sqlite, release-manifest, sha256, playwright, i18n]
requires:
  - phase: 04-reviewed-artifacts-and-causal-collaboration-ux
    provides: Exact published artifact revisions, safe public dossiers, and the Results surface
provides:
  - Strict frozen release manifest and detached SHA-256 validation
  - Immutable server-owned artifact-to-release evidence binding
  - Sanitized public release/readiness projection with fixed fields and least-ready classification
  - Accessible bilingual release evidence panel on public Results
affects: [phase-5-operations, phase-5-onboarding, phase-5-release-freeze, phase-6-evidence]
tech-stack:
  added: []
  patterns:
    - Operator files cross the public boundary only through exact-schema validation and a fixed allowlist projection
    - Published evidence is Ready only when every effective artifact lineage matches one frozen release
key-files:
  created:
    - src/lib/release-manifest.ts
    - src/app/api/release/route.ts
    - tests/phase5-release-panel.spec.ts
  modified:
    - playwright.config.ts
    - src/lib/db.ts
    - src/lib/collab-store.ts
    - src/components/post-artifacts.tsx
    - src/components/result-view.tsx
    - src/lib/i18n.ts
    - src/app/game.css
key-decisions:
  - "Release identity is assigned by the server at artifact creation and becomes immutable once present."
  - "Invalid, missing, stale, incomplete, or evidence-mismatched operator facts never default to Ready."
  - "The browser renders fixed local explanation copy instead of trusting public response prose."
patterns-established:
  - "Frozen evidence relation: current effective published lineage heads must all carry the exact manifest release ID."
  - "Safe readiness projection: seven fixed versions and five fixed checks remain visible even when unknown."
requirements-completed: [OPS-01, OPS-07]
coverage:
  - id: D1
    description: "A strict release reader validates exact manifest/readiness schemas, detached SHA-256, compatibility, freshness, and effective public-evidence relation."
    requirement: OPS-07
    verification:
      - kind: integration
        ref: "tests/phase5-release-panel.spec.ts#release API fail closed strict projection and evidence relation"
        status: pass
    human_judgment: false
  - id: D2
    description: "The public Results page displays one accessible bilingual release panel with fixed version and readiness order across every non-ready state."
    requirement: OPS-01
    verification:
      - kind: automated_ui
        ref: "npx playwright test tests/phase5-release-panel.spec.ts (9 passed)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Artifact release identity is nullable for legacy data, assigned only by the server for new artifacts, and immutable after assignment."
    requirement: OPS-07
    verification:
      - kind: integration
        ref: "tests/phase5-release-panel.spec.ts#release API fail closed strict projection and evidence relation"
        status: pass
    human_judgment: false
duration: 21min
completed: 2026-07-21
status: complete
---

# Phase 5 Plan 01: Public Release Evidence Summary

**Public Results now binds reviewed evidence to one hash-verified frozen release and displays its exact versions and readiness state through a safe bilingual panel.**

## Performance

- **Duration:** 21 min
- **Started:** 2026-07-21T12:35:30Z
- **Completed:** 2026-07-21T12:56:36Z
- **Tasks:** 3
- **Files created/modified:** 10

## Accomplishments

- Added strict manifest, detached checksum, compatibility, freshness, and least-ready classification with an exact public response allowlist.
- Bound newly submitted artifacts to the current validated release server-side and protected non-null release identity with migration 14's immutable trigger.
- Added the fixed seven-version/five-check Results panel with truthful loading, missing, partial, stale, unavailable, and not-frozen states in Korean and English.
- Proved refresh-race safety, privacy canaries, narrow/zoom overflow, visual hierarchy, and reduced-motion accessibility with nine browser cases.

## Task Commits

Each task was committed atomically:

1. **Task 1: Lock the public release journey with a failing browser contract** - `20bb28f` (test)
2. **Task 2: Serve one strict release snapshot bound to exact public evidence** - `e332224` (feat)
3. **Task 3: Render the approved bilingual release panel on Results** - `4431a36` (feat)

## Files Created/Modified

- `tests/phase5-release-panel.spec.ts` - Release API, state, race, privacy, locale, responsive, hierarchy, and accessibility contract.
- `src/lib/release-manifest.ts` - Exact manifest/readiness parsing, detached checksum verification, evidence relation, and safe projection.
- `src/app/api/release/route.ts` - Bounded no-store public release endpoint with sanitized errors.
- `src/lib/db.ts` - Migration 14 for nullable immutable `artifacts.release_id`.
- `src/lib/collab-store.ts` - Server-owned release assignment during artifact creation.
- `src/components/post-artifacts.tsx` - Bilingual release panel with guarded refresh and fixed safe rendering.
- `src/components/result-view.tsx` - Removes the duplicate Results projection while retaining the artifact projection.
- `src/lib/i18n.ts` - Complete Korean and English release-panel copy.
- `src/app/game.css` - Approved release evidence layout, state colors, responsive behavior, focus, and reduced motion.
- `tests/phase2-events.spec.ts` - Updates the central migration-count regression assertion for migration 14.
- `playwright.config.ts` - Gives Playwright workers and the managed server one inherited test-only database/artifact identity.
- `tests/phase1-credentials-audit.spec.ts` - Restores its temporary database override before the worker runs later files.
- `tests/phase1-cross-surface.spec.ts` - Checks the retained single Results projection after duplicate removal.
- `tests/phase4-schema.spec.ts` - Advances the current migration-count contract to 14.
- `tests/phase4-results.spec.ts` - Waits safely for its direct legacy SQLite write under parallel server traffic.
- `tests/phase4-review.spec.ts` - Scopes negative mutation assertions to the exact artifact under test.

## Decisions Made

- Required the detached hash to cover the exact manifest bytes; a syntactically valid but altered manifest fails closed.
- Kept readiness as a separate atomic operator snapshot so Plan 05-02 can collect runtime facts without mutating the frozen release manifest.
- Selected only the highest effective published revision per lineage and required every selected artifact to match the manifest release.
- Ignored server-provided prose in the browser and mapped only fixed check keys/states to local safe explanations.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Removed an existing duplicate Results projection**
- **Found during:** Task 3 (release-panel full browser contract)
- **Issue:** `ResultView` and `PostArtifacts` each rendered a `ProjectionPanel`, violating the required single projection and duplicating completion evidence.
- **Fix:** Removed the outer `results` projection, retained the existing `projection-artifacts` panel, and aligned the prior cross-surface equality checks with that single canonical projection.
- **Files modified:** `src/components/result-view.tsx`, `tests/phase1-cross-surface.spec.ts`
- **Verification:** The original nine-failure bundle passes 26/26 and the full Playwright gate passes 130/130 runnable cases.
- **Committed in:** `4431a36`, `d5cab2e`

**2. [Rule 3 - Blocking] Advanced the prior migration-count regression**
- **Found during:** Task 2 (migration 14 verification)
- **Issue:** Phase 2 and Phase 4 regression assertions hard-coded 13 migrations and rejected the required next migration.
- **Fix:** Updated both current-schema expectations to 14 while retaining the migration 13 lineage assertions.
- **Files modified:** `tests/phase2-events.spec.ts`, `tests/phase4-schema.spec.ts`
- **Verification:** Both Phase 4 schema cases and the Phase 5 API/evidence integration case pass; production build passes.
- **Committed in:** `e332224`, `d5cab2e`

**3. [Rule 3 - Blocking] Unified managed-server and worker test storage without weakening authorization**
- **Found during:** Post-wave full-suite integration gate
- **Issue:** Direct domain fixtures used the worker's default database/artifact paths while the managed Next.js server used isolated paths, producing false 401s and undefined artifact roots. One credential test also leaked a temporary database override into later files on the same worker.
- **Fix:** Exported one test-only path identity before worker fork, passed the same paths to the managed server, and restored the credential fixture's prior environment in `finally`.
- **Files modified:** `playwright.config.ts`, `tests/phase1-credentials-audit.spec.ts`
- **Verification:** Authorization remains unchanged; the original bundle passes 26/26, the same-worker credential/retry/legacy sequence passes 3/3, and `npm test` passes.
- **Committed in:** `d5cab2e`, `c7c6059`

**4. [Rule 1 - Bug] Removed parallel-suite false failures from direct SQLite assertions**
- **Found during:** Post-wave full-suite integration gate
- **Issue:** A direct legacy write had no busy timeout, and a negative review test compared the global review count while unrelated workers legitimately wrote reviews.
- **Fix:** Applied the existing 5-second SQLite wait policy to the legacy fixture and scoped the negative invariant to its exact artifact.
- **Files modified:** `tests/phase4-results.spec.ts`, `tests/phase4-review.spec.ts`
- **Verification:** Phase 4 review passes 5/5; the combined regression bundle passes 26/26; `npm test` passes with no failures.
- **Committed in:** `d5cab2e`, `be2bd05`

---

**Total deviations:** 4 auto-fixed (2 bugs, 2 blocking regression updates)
**Impact on plan:** All changes preserve production authorization and behavior while making the release migration and full-suite verification deterministic. No feature scope was added.

## Issues Encountered

- The plan's `spawnSync('npx.cmd', ...)` RED verifier returns `EINVAL` under local Node 24 on Windows. The same JSON-reporter assertion was run through the installed Playwright Node CLI and proved nine discovered, non-skipped cases with the intended marked product failure.
- The post-wave gate exposed worker/server database identity drift, a leaked fixture environment override, and two global parallel assertions. The fixes keep every managed test run on isolated storage and avoid touching live production state.

## User Setup Required

None - invalid or absent release/readiness files intentionally render the documented not-frozen state. Plan 05-02 supplies the checked-in operator collector and production paths.

## Next Phase Readiness

- Plan 05-02 can atomically write the five-check readiness snapshot consumed by this public projection.
- Plan 05-06 can use the fixed panel during fresh-account onboarding, and Plan 05-07 can freeze the final manifest and rerun the public evidence gate.
- No implementation blocker remains.

## Self-Check: PASSED

- Created paths verified: `src/lib/release-manifest.ts`, `src/app/api/release/route.ts`, and `tests/phase5-release-panel.spec.ts`.
- Commits verified: `20bb28f`, `e332224`, `4431a36`, `4d2b5aa`, `0cfeda3`, `d5cab2e`, `be2bd05`, and `c7c6059`.
- Targeted regression bundle: 26 passed with no errors.
- Full gate: `npm test` completed 222 tests with 130 passed, 92 explicit fixture-harness skips, and no errors; typecheck is included.
- The negative self-check marker is absent.

---
*Phase: 05-durable-deployment-onboarding-and-release-freeze*
*Completed: 2026-07-21*
