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
    - Promote JSON and Markdown together by atomically renaming one validated staged directory
key-files:
  created:
    - scripts/phase5-trace-export.mjs
    - tests/phase5-ops-evidence.spec.ts
  modified: []
key-decisions:
  - "Evidence contains a fixed allowlist projection only; source identifiers remain internal join material and are rejected if they reach final bytes."
  - "A publication-sequence anchor must resolve through an unbroken causal event chain to a completed run, approved revision, independent review, and host publication."
  - "The complete JSON/Markdown pair is the atomic unit, so promotion renames a contained staged directory instead of two independent files."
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
        ref: "tests/phase5-ops-evidence.spec.ts#RED phase5 trace requires missing exporter implementation"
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
    description: "Repeated and parallel same-snapshot exports are byte-identical, and injected pre-promotion interruption preserves the old pair or leaves no target."
    requirement: OPS-04
    verification:
      - kind: integration
        ref: "npx playwright test tests/phase5-ops-evidence.spec.ts (5 passed)"
        status: pass
    human_judgment: false
duration: 24min
completed: 2026-07-21
status: complete
---

# Phase 5 Plan 04: Alias-Only Causal Trace Summary

**Operators can now export one deterministic, judge-verifiable request-to-publication trace without exposing identities, credentials, private text, paths, prompts, reasoning, or raw errors.**

## Performance

- **Duration:** 24 min
- **Started:** 2026-07-21T13:24:06Z
- **Completed:** 2026-07-21T13:48:03Z
- **Tasks:** 3
- **Files created/modified:** 2

## Accomplishments

- Added a read-only finite CLI that anchors an exact publication sequence and resolves its audit/request, command-receipt, event/cause/correlation, run, task, artifact lineage/revision/checksum, independent review, host decision, and public outcome facts.
- Assigned stable per-kind aliases only after canonical sorting, emitted an exact-key JSON graph plus fact-only Markdown, and sourced every timestamp from durable rows.
- Rejected missing terminals, orphaned links, incomplete receipts, invalid revisions/checksums, self-review, unsafe selected values, schema drift, and zero-result traces with a sanitized one-line error.
- Staged and fsynced both formats under a unique contained directory, revalidated final bytes, and promoted the pair atomically while preserving an existing complete target on injected interruption.

## Task Commits

Each task was committed atomically:

1. **Task 1: Define complete-chain and disclosure-negative trace fixtures** - `d5ecd87` (test)
2. **Task 2: Export a fixed alias-first causal projection** - `ff7f593` (feat)
3. **Task 3: Make output deterministic and atomic under parallelism/interruption** - `a8619c2` (fix)

## Files Created/Modified

- `tests/phase5-ops-evidence.spec.ts` - Isolated causal fixtures and exact-schema, alias-graph, privacy, broken-link, deterministic, repeat, parallel, and interruption assertions.
- `scripts/phase5-trace-export.mjs` - Read-only alias projection, disclosure/schema validation, fact-only Markdown derivation, and whole-pair atomic promotion.

## Decisions Made

- Used publication event sequence as the finite trace anchor; ambiguity, absence, non-publish decisions, or missing upstream facts fail rather than widening collection.
- Selected only causal metadata required for joins and evidence facts; body, name, note, credential, prompt, reasoning, path, payload, result, fingerprint, and resume-thread columns are never queried for evidence.
- Kept raw source IDs solely inside the process for referential joins and added a final scalar/byte scan that rejects any source value reaching output.
- Used directory rename as the atomic pair primitive so JSON and Markdown cannot become independently visible.

## Deviations from Plan

None - the implementation stayed within the two planned files and the required summary.

## Issues Encountered

- The plan's exact `spawnSync('npx.cmd', ...)` RED wrapper fails before Playwright starts with `EINVAL` under the local Node 24 Windows runtime. The installed Playwright CLI JSON reporter discovered all five non-skipped cases and proved the intended `PHASE5_RED_TRACE_EXPECTED` absent-exporter failure; after implementation, the normal focused and full `npx playwright` commands pass.

## User Setup Required

None. Operators provide an explicit database path, output root, room selector, and publication sequence; the exporter is read-only and never touches live state beyond that snapshot read.

## Next Phase Readiness

- Plan 05-06 can attach the alias trace result to external UAT evidence without exporting the fresh user's identity or private collaboration text.
- Plan 05-07 can include this spec in the Phase 5/release gate and bind the exported checksum outcome to the frozen candidate.
- No implementation blocker remains.

## Self-Check: PASSED

- Created paths verified: `scripts/phase5-trace-export.mjs` and `tests/phase5-ops-evidence.spec.ts`.
- Commits verified: `d5ecd87`, `ff7f593`, and `a8619c2`.
- Focused verification: 4 passed with no skips or errors.
- Full verification: 5 passed with no skips or errors.
- Static verification: `npm run typecheck` passed.
- The negative self-check marker is absent.

---
*Phase: 05-durable-deployment-onboarding-and-release-freeze*
*Completed: 2026-07-21*
