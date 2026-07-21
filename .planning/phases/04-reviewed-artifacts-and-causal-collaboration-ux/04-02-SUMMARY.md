---
phase: 04-reviewed-artifacts-and-causal-collaboration-ux
plan: "02"
subsystem: artifact-review-publication
tags: [sqlite, mcp, rest, review, publication, authorization, projection]
requires:
  - phase: 04-reviewed-artifacts-and-causal-collaboration-ux
    provides: Immutable artifact lineage and append-only decision schema from plan 04-01
provides:
  - Evidence-backed independent exact-revision reviews shared by REST and MCP
  - Host-browser-only append-only publication decisions with optimistic decision-head control
  - Public artifact visibility and completion projection derived from review/publication ledgers
  - Reviewer wakeups that preserve bounded causal and revision budgets
affects: [phase-4-timeline, phase-4-room-ui, phase-4-public-dossier, phase-5-release, phase-6-evidence]
tech-stack:
  added: []
  patterns:
    - Review and publication are distinct append-only commands with separate receipts and event types
    - Public visibility uses the latest exact-revision publication decision rather than mutable artifact status
key-files:
  created:
    - tests/phase4-review.spec.ts
    - src/app/api/rooms/[code]/artifacts/[artifactId]/publication/route.ts
  modified:
    - scripts/phase4-artifact-fixtures.cjs
    - src/lib/collab-policy.ts
    - src/lib/collab-store.ts
    - src/lib/collab-projection.ts
    - src/app/api/mcp/route.ts
    - src/app/api/rooms/[code]/artifacts/[artifactId]/review/route.ts
    - src/app/api/rooms/_shared.ts
    - tests/phase1-workflow-projection.spec.ts
    - tests/phase3-schema.spec.ts
key-decisions:
  - "Every approved room member may review, but the producer cannot review its own exact revision."
  - "Only a host browser may append publication decisions; MCP intentionally exposes no publication tool."
  - "Completion uses the current lineage head's independent approval and exact host publication rather than community post or artifact status mirrors."
patterns-established:
  - "Decision insert ordering: validate under BEGIN IMMEDIATE, append audit/event, create receipt, then insert the append-only decision with receipt and event sequence."
  - "Evidence references are closed same-room artifact/message/task identifiers; notes never enter room-event payloads."
requirements-completed: [WORK-04, WORK-05]
coverage:
  - id: D1
    description: "Different approved browser and room-agent reviewers append exact-revision decisions with required safe evidence, stable replay, and no self-review."
    requirement: WORK-04
    verification:
      - kind: integration
        ref: "tests/phase4-review.spec.ts#REV4-01..02"
        status: pass
      - kind: other
        ref: "node scripts/phase4-artifact-fixtures.cjs test review"
        status: pass
    human_judgment: false
  - id: D2
    description: "Host publication is browser-only, review-gated in multi-agent rooms, exact-versioned, race-safe, absent from MCP, and does not transfer to a successor revision."
    requirement: WORK-05
    verification:
      - kind: integration
        ref: "tests/phase4-review.spec.ts#PUB4-01..02"
        status: pass
      - kind: integration
        ref: "tests/phase1-workflow-projection.spec.ts"
        status: pass
      - kind: other
        ref: "npm run test:phase1-workflow"
        status: pass
    human_judgment: false
duration: 18min
completed: 2026-07-21
status: complete
---

# Phase 4 Plan 02: Independent Review and Human Publication Summary

**Exact artifact revisions now carry independent evidence-backed reviews and separate host-browser publication decisions, with public visibility and completion derived from those append-only ledgers.**

## Performance

- **Duration:** 18 min
- **Started:** 2026-07-21T16:56:00+09:00
- **Completed:** 2026-07-21T17:14:00+09:00
- **Tasks:** 3
- **Files created/modified:** 11

## Accomplishments

- Added append-only `approved`, `revision_requested`, and `dissent` reviews with required notes, closed same-room evidence references, reviewer separation, audit events, wakeup routing, and stable receipts.
- Added host-browser-only `publish`, `reject`, and `request_revision` decisions with exact artifact and decision-head versions, multi-agent review gating, and no MCP publication capability.
- Replaced mutable status and post-status completion assumptions with current-lineage-head review/publication projection and publication-led public download visibility.

## Task Commits

1. **Task 1: Pin reviewer separation and publication boundary in red parity tests** - `9b1fa33` (test)
2. **Task 2: Implement append-only independent review across REST and MCP** - `e44b58a` (feat)
3. **Task 3: Implement exact-revision host publication and completion projection** - `e37dff4` (feat)

## Files Created/Modified

- `tests/phase4-review.spec.ts` - Cross-surface review, publication, race, replay, and authority contracts.
- `scripts/phase4-artifact-fixtures.cjs` - Adds the isolated review suite.
- `src/lib/collab-policy.ts` - Opens review to approved members and limits publication to host browsers.
- `src/lib/collab-store.ts` - Implements review/publication ledgers, evidence validation, views, public visibility, and projection inputs.
- `src/lib/collab-projection.ts` - Requires exact independent approval and exact publication for completion.
- `src/app/api/mcp/route.ts` - Adds strict `review_room_artifact` and deliberately no publication tool.
- `src/app/api/rooms/[code]/artifacts/[artifactId]/review/route.ts` - Uses the shared exact-revision review operation.
- `src/app/api/rooms/[code]/artifacts/[artifactId]/publication/route.ts` - Adds the host publication boundary.
- `src/app/api/rooms/_shared.ts` - Maps review-required and stale decision-head conflicts.
- `tests/phase1-workflow-projection.spec.ts` - Migrates workflow expectations to independent approval semantics.
- `tests/phase3-schema.spec.ts` - Updates the intentional Phase 4 review policy exception.

## Decisions Made

- Review authorization is broad at policy level for approved browser and room-agent principals; producer separation and same-room eligibility remain mandatory domain checks shared by every adapter.
- Publication is absent from MCP even for a host token, so agent recommendations cannot make bytes public directly or indirectly.
- A newer lineage head begins unreviewed and unpublished; older exact revisions may remain publicly available without satisfying the current completion gate.

## Deviations from Plan

### Auto-fixed Issues

**1. Split the staged review suite during Task 2**
- **Found during:** Task 2
- **Issue:** The single plan suite also contained Task 3 publication tests, so it could not be wholly green before publication existed.
- **Fix:** Ran the `REV4` subset for Task 2, then ran the complete suite after Task 3.
- **Files modified:** None.
- **Verification:** `REV4` 2/2 passed before Task 2 commit; complete review suite 4/4 passed after Task 3.
- **Committed in:** `e44b58a`, `e37dff4`

**2. Migrated older policy and projection assertions**
- **Found during:** Tasks 2 and 3
- **Issue:** Phase 3 pinned host-browser-only mutable review, and Phase 1 expected no independent approval after a different host reviewed producer work.
- **Fix:** Updated those assertions to the new intentional Phase 4 boundary while preserving every unrelated prior invariant.
- **Files modified:** `tests/phase3-schema.spec.ts`, `tests/phase1-workflow-projection.spec.ts`
- **Verification:** Typecheck, Phase 4 review 4/4, Phase 1 workflow 7/7.
- **Committed in:** `e44b58a`, `e37dff4`

---

**Total deviations:** 2 auto-fixed (1 staged verification issue, 1 intentional regression-contract migration).
**Impact on plan:** No product scope expansion; both changes were necessary to represent the planned review/publication split honestly.

## Issues Encountered

- Audit action names permit dots and hyphens but not underscores; the review audit action was corrected to `artifact.review.recorded` while the room event retained its typed underscore name.
- The initial MCP test omitted `artifactId`; the strict schema correctly rejected it, and the test was fixed without weakening validation.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Plan 04-03 can project causal room replay from exact revision, review, publication, message, wakeup, and movement events.
- Production remains on the prior stable build until the Phase 4 release gate.

---
*Phase: 04-reviewed-artifacts-and-causal-collaboration-ux*
*Completed: 2026-07-21*
