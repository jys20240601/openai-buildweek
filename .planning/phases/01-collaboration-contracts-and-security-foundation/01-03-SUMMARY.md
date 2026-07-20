---
phase: 01-collaboration-contracts-and-security-foundation
plan: "03"
subsystem: workflow
tags: [state-machine, optimistic-concurrency, dependencies, projection, sqlite, mcp, playwright, asvs]

requires: [01-02]
provides:
  - Six-state single-owner task commands with criteria, dependencies, weights, versions, and terminal reasons
  - Replay-safe expected-version transitions with same-transaction redacted audit effects
  - Exact canonical progress and four-gate completion projection shared by room, post status, and MCP
affects: [01-04-live-room-governance, 01-05-cross-surface-projection, phase-2-events, phase-4-independent-review]

tech-stack:
  added: []
  patterns: [explicit transition matrix, compare-and-set versions, command replay receipts, integer projection, committed read snapshots]

key-files:
  created: [src/lib/collab-projection.ts, src/app/api/rooms/[code]/tasks/[taskId]/route.ts, tests/phase1-workflow-projection.spec.ts]
  modified: [src/lib/db.ts, src/lib/collab-store.ts, src/lib/collab-policy.ts, src/lib/post-store.ts, src/app/api/rooms/[code]/tasks/route.ts, src/app/api/rooms/_shared.ts, src/app/api/mcp/route.ts, package.json]

key-decisions:
  - "Preserve the legacy task status CHECK as a compatibility mirror while workflow_status owns the exact six-state contract."
  - "Use floor division over positive integer task weights, fixed unmet-gate order, and canonical-ID deduplication for every projection."
  - "Treat artifact approval, independent review, and host publication as separate facts; artifact review never transitions a task or publishes a result implicitly."
  - "Hash bounded command identities into non-secret audit request IDs while retaining full replay identity in the command receipt table."

patterns-established:
  - "Task command: normalize NFC text by Unicode code point, recheck actor/owner/dependencies in BEGIN IMMEDIATE, compare version, mutate, receipt, audit, commit."
  - "Projection read: collect task/artifact/publication facts inside one SQLite read snapshot and serialize one unchanged CollaborationProjection."
  - "Completion safety: 100 percent required task weight is only one of four explicit gates and cannot imply publication."

requirements-completed: [WORK-02, WORK-06, WORK-07]

coverage:
  - id: D1
    description: "Approved owners, hosts, and scoped room agents can invoke only the exact legal six-state task transitions with stable replay and stale-version conflict behavior."
    requirement: WORK-02
    verification:
      - kind: integration
        ref: "tests/phase1-workflow-projection.spec.ts#task creation and transition matrix, dependency, replay, and race tests"
        status: pass
    human_judgment: false
  - id: D2
    description: "Required integer task weights produce one exact bounded projection that is byte-equivalent through room REST, post status, and MCP."
    requirement: WORK-06
    verification:
      - kind: e2e
        ref: "tests/phase1-workflow-projection.spec.ts#canonical projection and transport parity tests"
        status: pass
    human_judgment: false
  - id: D3
    description: "Task, artifact, independent-review, and host-publication gates stay separate, deterministic, reversible, and resistant to task-only auto-publication."
    requirement: WORK-07
    verification:
      - kind: integration
        ref: "tests/phase1-workflow-projection.spec.ts#later-gate, invalidation, and approved-task boundary tests"
        status: pass
    human_judgment: false

duration: 26min
completed: 2026-07-20
status: complete
---

# Phase 1 Plan 03: Legal Task Workflow and Canonical Completion Summary

**A replay-safe six-state task machine now feeds one exact weighted progress and four-gate completion projection across REST, post status, and MCP without auto-publication.**

## Performance

- **Duration:** 26 min
- **Started:** 2026-07-20T08:01:20Z
- **Completed:** 2026-07-20T08:27:34Z
- **Tasks:** 3
- **Files modified:** 13

## Accomplishments

- Added normalized single-owner task creation with acceptance criteria, explicit empty dependencies, integer required weights, stable ordering, and replay-safe command identity.
- Enforced all eight listed legal edges across `queued`, `in_progress`, `submitted`, `approved`, `rejected`, and `cancelled`, including actor, active-owner, dependency, artifact, reason, terminal, and expected-version gates.
- Added a canonical integer projection with deterministic floor rounding, canonical-ID deduplication, fixed unmet-gate order, and transaction-consistent REST/post/MCP parity.
- Removed implicit task transition and publication side effects from artifact submission/review, so task approval or 100 percent progress cannot bypass independent review or human publication.
- Proved one-winner same-version races, settled replay, Unicode code-point boundaries, reordered dependency replay, lawful projection invalidation, and the full prior 31-test browser suite.

## Task Commits

Each task was committed atomically:

1. **Task 1: Lock the task and completion journey with failing tests** - `92f1817` (test)
2. **Task 2: Deliver versioned single-owner task commands** - `e104f53` (feat)
3. **Task 3: Project one progress and completion result everywhere** - `806f109` (feat)

Post-task contract and verification fixes: `8f9589f`, `a7a15b5`

## Files Created/Modified

- `src/lib/collab-projection.ts` - Pure exact weighted progress and ordered four-gate completion contract.
- `src/lib/collab-store.ts` - Owned task commands, transition policy/gates, replay receipts, audit effects, committed snapshots, and projection facts.
- `src/lib/db.ts` - Migration 5 for workflow fields, dependency edges, and transition command receipts.
- `src/lib/post-store.ts` - Community posts expose canonical projection-derived collaboration status rather than an independent completion decision.
- `src/app/api/rooms/[code]/tasks/route.ts` - Normalized bounded task creation adapter with legacy field compatibility.
- `src/app/api/rooms/[code]/tasks/[taskId]/route.ts` - Expected-version PATCH transition endpoint.
- `src/app/api/rooms/_shared.ts` - Stable task/dependency/version error translation.
- `src/app/api/mcp/route.ts` - Shared task creation/transition tools and structured error parity.
- `tests/phase1-workflow-projection.spec.ts` - Transition, dependency, replay, concurrency, precision, invalidation, and transport equality proof.
- `tests/phase1-governance.spec.ts` - Migration-count compatibility update.
- `tests/my-page.spec.ts` - Rejects the obsolete artifact-only completion expectation.
- `package.json` - Focused non-watch `test:phase1-workflow` command.

## Decisions Made

- Kept the legacy four-value `tasks.status` column as a compatibility mirror and made the migrated `workflow_status` field authoritative. This avoided a risky SQLite table/FK rebuild while exposing exactly six domain states.
- Used NFC normalization and Unicode code-point limits in the domain command, with transport byte budgets sized for the worst allowed emoji input.
- Sorted dependency sets by canonical task creation/ID order before persistence and replay comparison, making equivalent command orderings idempotent.
- Used `floor(approvedWeight * 100 / requiredWeight)` so partial work never rounds into the 100-percent boundary.
- Marked later-phase independent-review facts explicitly false in current database snapshots. The pure contract accepts them when Phase 4 supplies canonical review records.
- Derived host publication only from the stored post publication status and removed artifact review's old publication audit side effect.

## ASVS Threat Closure

- **Task tampering/elevation:** client state/progress claims are ignored; approved actor, active owner, dependency state, artifact state, legal edge, and expected version are rechecked in one immediate transaction.
- **Repudiation/replay:** every successful transition stores one actor-scoped command receipt and one redacted before/after/version audit event in the committing transaction.
- **Projection tampering:** progress uses bounded integer facts, canonical identity deduplication, fixed ordering, and one read snapshot; clients receive no mutation path for progress/completion.
- **Dependency denial of service:** rooms are capped at 200 tasks and 50 dependencies per task, with deterministic bounded cycle traversal and missing/self rejection.
- **Audit disclosure:** long untrusted command identities are SHA-256 reduced before entering audit request metadata; task bodies, criteria, reasons, and secrets are not serialized into audit state.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Added the workflow schema to the numbered migration owner**

- **Found during:** Task 2
- **Issue:** The plan required migrated task/dependency/command storage but omitted `src/lib/db.ts` from its task file list.
- **Fix:** Added migration 5 without rebuilding the legacy FK graph and updated the legacy migration-count proof.
- **Files modified:** `src/lib/db.ts`, `tests/phase1-governance.spec.ts`
- **Verification:** Governance migration rerun passes and the production build applies all five migrations.
- **Committed in:** `e104f53`

**2. [Rule 1 - Regression] Replaced artifact-only My Page completion**

- **Found during:** Full-suite verification
- **Issue:** A prior browser assertion expected one host-approved artifact and zero tasks to display `협업 완료`, contradicting the locked four-gate contract.
- **Fix:** Asserted `협업 진행` and explicit absence of premature completion.
- **Files modified:** `tests/my-page.spec.ts`
- **Verification:** Focused My Page tests pass 2/2 and the full suite passes 31/31.
- **Committed in:** `8f9589f`

**3. [Rule 1 - Bug] Bounded audit request IDs and canonicalized dependency replay**

- **Found during:** Threat/stub scan after Task 3
- **Issue:** Maximum-length command IDs could exceed audit metadata limits, and equivalent dependency sets in a different order conflicted on replay.
- **Fix:** Hash command identity into bounded non-secret audit request IDs and compare dependency sets in creation/ID order.
- **Files modified:** `src/lib/collab-store.ts`, `src/app/api/rooms/[code]/tasks/route.ts`, `tests/phase1-workflow-projection.spec.ts`
- **Verification:** 200-character command IDs, 160-code-point emoji, reordered replay, focused workflow, build, and 31-test suite pass.
- **Committed in:** `a7a15b5`

---

**Total deviations:** 3 auto-fixed (1 missing critical, 2 regressions/bugs)
**Impact on plan:** All fixes were required to preserve migration safety, the explicit completion boundary, or the planned bounded/idempotent command contract. No package, UI, GPU, or later-phase feature was added.

## Authentication Gates

None.

## Issues Encountered

- The legacy four-state `status` column remains as a compatibility mirror because rebuilding `tasks` would also require rebuilding artifact foreign keys. All current domain reads and transitions use `workflow_status`.
- Current persisted facts intentionally cannot satisfy independent review until the later review phase adds its canonical records; the gate remains visible and unmet instead of being bypassed.

## Verification

- `npm run typecheck` - passed.
- `npm run test:phase1-governance` - 5/5 passed.
- `npm run test:phase1-credentials-audit` - 4/4 passed.
- `npm run test:phase1-workflow` - 7/7 passed.
- `npm run build` - passed with the new PATCH route in the production route manifest.
- `npm test` - 31/31 Playwright tests passed with four workers.
- Stub scan - no goal-blocking placeholder or unwired projection/task source found.
- Secret scan - no raw credential value added; only legacy schema/hash column names appear.

## User Setup Required

None - no external service configuration or package installation required.

## Next Phase Readiness

- Plan 01-04 can render task owner, criteria, dependencies, state, version, terminal reason, and only returned `allowedActions` from room snapshots.
- Plans 01-05 and 01-06 can consume the unchanged JSON-serializable `CollaborationProjection` while implementing the already-committed UI refinements.
- No blocker; `.planning/config.json` and `graphify-out/` remain outside this plan's commits.

## Self-Check: PASSED

- Confirmed all five Plan 01-03 task/fix commits exist in git history.
- Confirmed the projection module, transition route, workflow tests, migration, and updated adapters exist on disk.
- Confirmed focused security/workflow suites, the production build, and the 31-test full browser suite pass after the final fixes.
- Confirmed task approval and 100 percent progress still leave independent-review and host-publication gates unmet.

---
*Phase: 01-collaboration-contracts-and-security-foundation*
*Completed: 2026-07-20*
