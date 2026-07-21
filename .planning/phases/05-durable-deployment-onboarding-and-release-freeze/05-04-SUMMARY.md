---
phase: 05-durable-deployment-onboarding-and-release-freeze
plan: "04"
subsystem: operations-evidence
tags: [sqlite, causal-trace, privacy, atomic-write, playwright]
requires:
  - phase: 05-durable-deployment-onboarding-and-release-freeze
    plan: "01"
    provides: Frozen release identity and immutable reviewed publication evidence
provides:
  - Fixed alias-only request-to-publication causal trace projection
  - Deterministic JSON and derived Markdown evidence from durable timestamps
  - Fail-closed privacy, referential-completeness, and terminal-outcome validation
  - Atomic whole-pair promotion with interruption-safe prior-target preservation
affects: [phase-5-external-uat, phase-5-release-freeze, phase-6-evidence]
tech-stack:
  added: []
  patterns:
    - Canonically sort each durable fact kind before assigning local sequential aliases
    - Publish immutable content-addressed generations through one atomically replaced current pointer
key-files:
  created:
    - scripts/phase5-trace-export.mjs
    - tests/phase5-ops-evidence.spec.ts
  modified: []
key-decisions:
  - "Evidence contains a fixed allowlist projection only; source identifiers remain internal join material and are rejected if they reach final bytes."
  - "A publication-sequence anchor resolves the production relational graph across event ordering, cause/correlation metadata, entity receipt links, run/task lineage, independent review, and host publication."
  - "The complete JSON/Markdown pair is an immutable generation; a crash-released SQLite writer lock serializes one atomic current-pointer replacement."
patterns-established:
  - "Alias graph: separate deterministic counters for actors, requests, receipts, correlations, audits, events, runs, tasks, lineages, artifacts, reviews, and publications."
  - "Safe failure surface: every CLI failure emits one stable sentinel without paths, source values, exceptions, or stack traces."
requirements-completed: [OPS-04]
coverage:
  - id: D1
    description: "One complete durable request-to-outcome chain exports with exact keys, complete alias references, an independent reviewer, host publication, and checksum outcome."
    requirement: OPS-04
    verification:
      - kind: integration
        ref: "tests/phase5-ops-evidence.spec.ts#production-shaped chain exports real artifact-target review and publication events"
        status: pass
    human_judgment: false
  - id: D2
    description: "Broken causation and selected secret canaries fail closed while unselected token, path, body, note, prompt, reasoning, resume-thread, and raw-error canaries never appear."
    requirement: OPS-04
    verification:
      - kind: integration
        ref: "tests/phase5-ops-evidence.spec.ts#orphan chain and unsafe selected values fail closed"
        status: pass
    human_judgment: false
  - id: D3
    description: "Repeated and parallel same-target exports are byte-identical, and interruption after generation, pointer staging, or pointer swap always exposes one complete generation or no target."
    requirement: OPS-04
    verification:
      - kind: integration
        ref: "npx playwright test tests/phase5-ops-evidence.spec.ts (6 passed)"
        status: pass
    human_judgment: false
duration: 68min
completed: 2026-07-21
status: complete
---

# Phase 5 Plan 04: Alias-Only Causal Trace Summary

**Operators can now export one deterministic, judge-verifiable request-to-publication trace without exposing identities, credentials, private text, paths, prompts, reasoning, or raw errors.**

## Performance

- **Duration:** 68 min
- **Started:** 2026-07-21T13:24:06Z
- **Completed:** 2026-07-21T14:31:49Z
- **Tasks:** 3
- **Files created/modified:** 2

## Accomplishments

- Added a read-only finite CLI that anchors an exact publication sequence and resolves its audit/request, command-receipt, event/cause/correlation, run, task, artifact lineage/revision/checksum, independent review, host decision, and public outcome facts.
- Assigned stable per-kind aliases only after canonical sorting, emitted an exact-key JSON graph plus fact-only Markdown, and sourced every timestamp from durable rows.
- Rejected missing terminals, orphaned links, incomplete receipts, invalid revisions/checksums, self-review, unsafe selected values, schema drift, and zero-result traces with a sanitized one-line error.
- Proved the exporter against the real production stores: review/publication events target the artifact with null cause, entity receipt links differ from event request IDs, and host publication remains valid while artifact status is `pending_review` and the independent decision is dissent.
- Fsynced immutable content-addressed generations and serialized same-target writers with a SQLite transaction whose OS lock releases on crash; one atomic pointer swap keeps old or new complete evidence visible at every boundary.

## Task Commits

Each task was committed atomically:

1. **Task 1: Define complete-chain and disclosure-negative trace fixtures** - `d5ecd87` (test)
2. **Task 2: Export a fixed alias-first causal projection** - `ff7f593` (feat)
3. **Task 3: Make output deterministic and atomic under parallelism/interruption** - `a8619c2` (fix)
4. **Pre-merge RED: Lock production event and promotion semantics** - `6262ff7` (test)
5. **Pre-merge fix: Align production causality and crash-safe promotion** - `9de22de` (fix)
6. **Verification fix: Narrow production run fixture results** - `10a0017` (test)

## Files Created/Modified

- `tests/phase5-ops-evidence.spec.ts` - Synthetic and real-store causal fixtures plus exact-schema, alias-graph, privacy, broken-link, deterministic, same-target parallel, and every-boundary interruption assertions.
- `scripts/phase5-trace-export.mjs` - Read-only relational alias projection, disclosure/schema validation, fact-only Markdown derivation, immutable generations, and atomic current-pointer promotion.

## Decisions Made

- Used publication event sequence as the finite trace anchor; ambiguity, absence, non-publish decisions, or missing upstream facts fail rather than widening collection.
- Followed production's durable relations instead of inventing a linear chain: task/run causes, artifact lineage correlation, event ordering, entity receipt IDs, review rows, and publication rows collectively establish the trace.
- Selected only causal metadata required for joins and evidence facts; body, name, note, credential, prompt, reasoning, path, payload, result, fingerprint, and resume-thread columns are never queried for evidence.
- Kept raw source IDs solely inside the process for referential joins and added a final scalar/byte scan that rejects any source value reaching output.
- Kept every validated generation immutable and atomically replaced only `current.json`; readers resolving either the old or new pointer always find both formats.

## Deviations from Plan

### Pre-merge audit corrections

**1. [Rule 1 - Bug] Replaced fabricated review/publication event causality with production relations**
- **Issue:** The first fixture invented `review`/`publication` event targets and direct causes, while production emits both against the artifact with null cause and a shared lineage correlation. It also treated event request IDs as receipt command IDs and used `run` instead of production's `agent-run` target.
- **Fix:** Added a fixture that executes the real collaboration/run stores, selected relevant ordered task/run/artifact events, followed only actual cause links, and resolved task/artifact/review/publication receipts through their durable entity IDs.
- **Verification:** The real-store trace reaches publication sequence 15 with artifact-target/null-cause review and publication events.
- **Committed in:** `6262ff7`, `9de22de`

**2. [Rule 1 - Bug] Removed legacy artifact approval assumptions**
- **Issue:** The exporter required `artifacts.status='approved'` and an approved independent review even though the current publication workflow records exact independent decisions separately and can publish a `pending_review` revision after dissent.
- **Fix:** Required an exact-version independent review plus the exact effective host `publish` decision, without treating the legacy artifact status or review decision label as publication authority.
- **Verification:** The production fixture exports `pending_review`, independent `dissent`, and final `published` truthfully.
- **Committed in:** `9de22de`

**3. [Rule 1 - Bug] Replaced the two-rename target gap with generation-pointer promotion**
- **Issue:** Moving the prior target aside before renaming the new directory created a crash window with a missing target and did not serialize writers sharing one output root.
- **Fix:** Added immutable checksum-addressed generation directories, a crash-released SQLite `BEGIN IMMEDIATE` writer lock, and one atomic `current.json` replacement. Old generations remain readable across the swap.
- **Verification:** Three same-root writers pass concurrently; faults after generation, pointer staging, and pointer swap expose the prior complete pair, the new complete pair, or no initial target—never a partial pair.
- **Committed in:** `6262ff7`, `9de22de`

---

**Total deviations:** 3 pre-merge audit corrections (3 bugs)
**Impact on plan:** The output remains alias-only and deterministic while matching production rows and strengthening crash/concurrency safety; no feature scope was added.

## Issues Encountered

- The plan's exact `spawnSync('npx.cmd', ...)` RED wrapper fails before Playwright starts with `EINVAL` under the local Node 24 Windows runtime. The installed Playwright CLI JSON reporter proved the intended `PHASE5_RED_TRACE_EXPECTED` absent-exporter failure; after implementation and remediation, the normal full `npx playwright` command passes all six cases.

## User Setup Required

None. Operators provide an explicit database path, output root, room selector, and publication sequence; the exporter is read-only and never touches live state beyond that snapshot read.

## Next Phase Readiness

- Plan 05-06 can attach the alias trace result to external UAT evidence without exporting the fresh user's identity or private collaboration text.
- Plan 05-07 can include this spec in the Phase 5/release gate and bind the exported checksum outcome to the frozen candidate.
- No implementation blocker remains.

## Self-Check: PASSED

- Created paths verified: `scripts/phase5-trace-export.mjs` and `tests/phase5-ops-evidence.spec.ts`.
- Commits verified: `d5ecd87`, `ff7f593`, `a8619c2`, `6262ff7`, `9de22de`, and `10a0017`.
- Focused verification: 5 passed with no skips or errors.
- Full verification: 6 passed with no skips or errors, including the real production stores and all pointer boundaries.
- Static verification: `npm run typecheck` and `node --check scripts/phase5-trace-export.mjs` passed.
- The negative self-check marker is absent.

---
*Phase: 05-durable-deployment-onboarding-and-release-freeze*
*Completed: 2026-07-21*
