---
phase: 04-reviewed-artifacts-and-causal-collaboration-ux
plan: "01"
subsystem: artifact-lineage
tags: [sqlite, artifacts, revisions, idempotency, playwright, event-ledger]
requires:
  - phase: 03-resident-connector-and-observable-two-agent-loop
    provides: Fenced resident runs, targeted wakeups, receipts, and durable room events
provides:
  - Immutable artifact lineage with exact predecessor, revision, task, producer, and optional run provenance
  - Migration 13 with append-only review and publication decision relations plus deployed-data backfill
  - Race-safe transactional successor allocation and stable idempotent replay
  - Isolated migration and artifact contract suites
affects: [phase-4-review, phase-4-timeline, phase-4-results, phase-5-release, phase-6-evidence]
tech-stack:
  added: []
  patterns:
    - BEGIN IMMEDIATE resolves lineage head before exclusive file creation and metadata commit
    - Legacy compatibility events remain alongside the canonical revision event during reader migration
key-files:
  created:
    - scripts/phase4-artifact-fixtures.cjs
    - tests/phase4-schema.spec.ts
    - tests/phase4-artifacts.spec.ts
  modified:
    - src/lib/db.ts
    - src/lib/room-event-store.ts
    - src/lib/collab-store.ts
key-decisions:
  - "A lineage has one current head in v1; concurrent successors from the same predecessor do not branch."
  - "Browser submissions record null run provenance, while resident-agent submissions require an active same-room/member/task run."
  - "The legacy artifact.submitted event remains emitted while artifact.revision_submitted becomes the exact-revision evidence event."
patterns-established:
  - "Immutable revision allocation: validate receipt, task, run, predecessor, and head under one immediate transaction before writing bytes."
  - "Deployed-data migration: preserve artifact ids and files, then backfill lineage and legacy decision evidence without claiming false independence."
requirements-completed: [WORK-03]
coverage:
  - id: D1
    description: "Clean and deployed schema 12 databases migrate to immutable revision and append-only decision storage without losing legacy visibility."
    requirement: WORK-03
    verification:
      - kind: integration
        ref: "tests/phase4-schema.spec.ts#SCHM4-01..03 and EVNT4-01"
        status: pass
      - kind: other
        ref: "node scripts/phase4-artifact-fixtures.cjs test schema"
        status: pass
    human_judgment: false
  - id: D2
    description: "Initial, successor, replayed, stale, raced, browser, and agent-produced revisions preserve exact immutable identity and bytes."
    requirement: WORK-03
    verification:
      - kind: integration
        ref: "tests/phase4-artifacts.spec.ts#ART4-01..06"
        status: pass
      - kind: other
        ref: "node scripts/phase4-artifact-fixtures.cjs test artifacts"
        status: pass
    human_judgment: false
duration: 25min
completed: 2026-07-21
status: complete
---

# Phase 4 Plan 01: Immutable Artifact Revisions Summary

**Artifacts now advance through one race-safe immutable lineage with exact checksum, predecessor, producer, task, and verified run provenance while deployed results retain their original identity and visibility.**

## Performance

- **Duration:** 25 min
- **Started:** 2026-07-21T16:30:00+09:00
- **Completed:** 2026-07-21T16:55:00+09:00
- **Tasks:** 3
- **Files created/modified:** 6

## Accomplishments

- Added migration 13 lineage fields, indexes, append-only review/publication tables, mutation guards, and safe legacy backfill.
- Made revision submission validate task ownership, resident run provenance, exact current head, command fingerprint, and exclusive file creation inside one immediate transaction.
- Proved initial and successor identity, unchanged prior bytes/checksum, stale and concurrent refusal, stable replay, cross-boundary denial, and rollback cleanup in isolated suites.

## Task Commits

1. **Task 1: Pin migration, lineage, and race invariants in red tests** - `2b630fa` (test)
2. **Task 2: Add migration 13 and preserve deployed artifact visibility** - `6a193ed` (feat)
3. **Task 3: Make submitArtifact allocate an immutable exact revision** - `e2e6af8` (feat)

## Files Created/Modified

- `scripts/phase4-artifact-fixtures.cjs` - Starts isolated per-suite Next, SQLite, and artifact paths without touching production data.
- `tests/phase4-schema.spec.ts` - Proves clean/deployed migration, legacy visibility, append-only guards, and event payload boundaries.
- `tests/phase4-artifacts.spec.ts` - Proves lineage allocation, race handling, ownership, run provenance, replay, and file cleanup.
- `src/lib/db.ts` - Adds migration 13 lineage and decision history schema.
- `src/lib/room-event-store.ts` - Adds closed revision, review, and publication event contracts.
- `src/lib/collab-store.ts` - Adds canonical revision views and transactional immutable submission.

## Decisions Made

- Kept `artifact.submitted` as a compatibility event and emitted `artifact.revision_submitted` beside it, so existing reviewer wakeup routing remains stable while later Phase 4 readers move to exact-revision evidence.
- Treated a browser-supplied run id as forbidden rather than silently dropping it, preventing provenance spoofing.
- Returned canonical rows after receipt attachment so newly created artifacts report `source: live`; migrated rows without a command receipt report `source: legacy`.

## Deviations from Plan

### Auto-fixed Issues

**1. Compatibility event retained during exact-revision migration**
- **Found during:** Task 3
- **Issue:** Replacing `artifact.submitted` immediately would break existing Phase 2 reviewer wakeup routing and consumers before their Phase 4 migration.
- **Fix:** Emit both the compatibility event and the canonical revision event in the same transaction and receipt range.
- **Files modified:** `src/lib/collab-store.ts`
- **Verification:** Artifact suite 6/6 and existing typed event payload validation pass.
- **Committed in:** `e2e6af8`

---

**Total deviations:** 1 auto-fixed compatibility issue.
**Impact on plan:** No scope expansion; the exact-revision contract shipped without prematurely breaking established consumers.

## Issues Encountered

- TypeScript inferred `randomUUID()` as a UUID template-literal type; annotating the mutable lineage id as `string` preserved the intended predecessor-derived assignment.
- Next builds added isolated fixture paths to generated TypeScript includes; those generated edits were restored before the task commit.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Plan 04-02 can record independent reviews and host publication decisions against an exact immutable artifact revision.
- No blocker remains; production is intentionally still on the prior stable build until the Phase 4 release gate.

---
*Phase: 04-reviewed-artifacts-and-causal-collaboration-ux*
*Completed: 2026-07-21*
