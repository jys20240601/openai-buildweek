---
phase: 04-reviewed-artifacts-and-causal-collaboration-ux
plan: "05"
subsystem: public-result-dossier
tags: [nextjs, sqlite, public-projection, artifacts, privacy, accessibility, i18n]
requires:
  - phase: 04-reviewed-artifacts-and-causal-collaboration-ux
    provides: Immutable revisions, independent reviews, and append-only human publication decisions
provides:
  - Publication-safe PublicArtifactDossier projection with explicit legacy availability states
  - Exact-revision public download authorization independent of room authentication
  - One bilingual judge-readable Results dossier shared by the post tab and dedicated result route
  - Responsive and adversarial browser coverage for public result privacy and comprehension
affects: [phase-4-release-gate, phase-5-real-use, phase-6-evidence, devpost]
tech-stack:
  added: []
  patterns:
    - Public routes ignore room bearer tokens and serialize only an explicit safe projection
    - Review evidence is public only when live, independent, exact-version, and recorded before publication
    - Legacy compatibility fields use null plus availability labels instead of fabricated provenance
key-files:
  created:
    - tests/phase4-results.spec.ts
  modified:
    - src/lib/collab-store.ts
    - src/components/post-artifacts.tsx
    - src/components/result-view.tsx
    - src/lib/i18n.ts
    - src/app/game.css
    - src/app/api/posts/[slug]/artifacts/route.ts
    - src/app/api/posts/[slug]/artifacts/[artifactId]/route.ts
key-decisions:
  - "A lineage shows its highest exact revision whose own latest decision is publish; an unpublished or rejected successor does not hide a still-published predecessor."
  - "Public result endpoints never widen when supplied a valid room token."
  - "Publication-safe review evidence is frozen at the publication event boundary; later reviews do not become public automatically."
  - "Legacy host, review-independence, time, run, and limitation placeholders are unavailable facts rather than proof."
requirements-completed: [UX-05]
coverage:
  - id: D1
    description: "Unauthenticated viewers receive one exact effective published revision per lineage and only that revision's authorized bytes."
    requirement: UX-05
    verification:
      - kind: integration
        ref: "tests/phase4-results.spec.ts"
        status: pass
    human_judgment: false
  - id: D2
    description: "Both Results surfaces render the same contributor, task, run availability, revision, checksum, review, publication, and limitation facts."
    requirement: UX-05
    verification:
      - kind: browser
        ref: "tests/phase4-results.spec.ts and tests/results-tab.spec.ts"
        status: pass
    human_judgment: false
  - id: D3
    description: "Legacy, retry, injection, bounded-many, responsive, and 200-percent text layouts remain honest and contained."
    requirement: UX-05
    verification:
      - kind: browser
        ref: "tests/phase4-results.spec.ts"
        status: pass
    human_judgment: false
duration: 31min
completed: 2026-07-21
status: complete
---

# Phase 4 Plan 05: Publication-safe Public Results Summary

**Public posts now explain one exact human-published outcome with safe provenance, independent review evidence, decision rationale, limitations, and exact bytes without exposing the protected room.**

## Performance

- **Duration:** 31 min
- **Started:** 2026-07-21T18:33:00+09:00
- **Completed:** 2026-07-21T19:04:00+09:00
- **Tasks:** 3
- **Files created/modified:** 14

## Accomplishments

- Added `PublicArtifactDossier`, selecting the highest still-published exact revision per lineage while keeping each revision's download authority independent.
- Removed token-dependent widening from public list and file routes and excluded room, member, lineage, command, run, event, credential, evidence-reference, path, prompt, and reasoning identifiers.
- Published only live independent review evidence that existed before the host's exact publication event; later reviews remain protected until a later publication decision.
- Replaced the mutable status/score Results list with one bilingual dossier used unchanged by both public Results surfaces.
- Added explicit legacy, browser-submission, no-review, no-limitations, loading, empty, retry, many-item, responsive, text-zoom, and inert hostile-content behavior.

## Task Commits

1. **Task 1: Pin public dossier and privacy boundaries** - `8dbc7cf` (test)
2. **Task 2: Project safe exact-revision results** - `a3930b7` (feat)
3. **Task 3: Render judge-readable shared dossiers** - `93c1374` (feat)

## Verification

- `npm run typecheck` - pass
- `node scripts/phase4-artifact-fixtures.cjs test results` - 5/5
- `node scripts/phase4-artifact-fixtures.cjs test review` - 5/5
- `node scripts/phase4-artifact-fixtures.cjs test ui` - 4/4
- `npm run test:phase1-cross-surface` - 6/6
- `npx playwright test tests/results-tab.spec.ts --workers=1` - 1/1

## Deviations from Plan

### Auto-fixed Issues

**1. Restored browser/API revision lineage inputs**
- **Found during:** Exact-lineage Results test
- **Issue:** The room artifact POST adapter discarded `previousArtifactId` and `producingRunId`, so browser-created successors became new lineages.
- **Fix:** Forward both validated optional values into the existing domain submission function.
- **Verification:** Published r2 replaces r1 in the primary dossier and a later request-revision decision falls back to still-published r1.

**2. Updated superseded review and cross-surface fixtures**
- **Found during:** Regression gate
- **Issue:** Older tests used producer self-review, mutable `rejected` review decisions, and reviewed-without-publication visibility.
- **Fix:** Use a distinct approved reviewer, exact review evidence, and explicit host publication decisions.
- **Verification:** Review 5/5, cross-surface 6/6, and Results regression 1/1 pass.

---

**Total deviations:** 2 auto-fixed adapter and regression-contract issues.
**Impact on plan:** No feature expansion; both fixes were necessary to exercise the planned exact-revision public contract through real HTTP paths.

## User Setup Required

None for this plan. Multi-computer, multi-GitHub real-use recording begins after the Phase 4 release gate.

## Next Phase Readiness

- Plan 04-06 can run the complete Phase 4 regression/CI gate, held-out collaboration loop, production refresh, and real-use readiness check.
- Phase 5 can then begin the multi-computer user journey and raw demo recording on the frozen public result contract.
- The prior production build remains running until Plan 04-06 authorizes replacement.

---
*Phase: 04-reviewed-artifacts-and-causal-collaboration-ux*
*Completed: 2026-07-21*
