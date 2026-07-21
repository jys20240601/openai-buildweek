---
phase: 05-durable-deployment-onboarding-and-release-freeze
plan: "03"
subsystem: operations-recovery
tags: [sqlite, wal, backup, restore, sha256, playwright]
requires:
  - phase: 05-durable-deployment-onboarding-and-release-freeze
    plan: "01"
    provides: Canonical schema and published representative artifact relation
provides:
  - WAL-safe coordinated SQLite and immutable-artifact snapshots
  - Exact allowlisted manifest with detached SHA-256 verification
  - Atomic same-destination refusal and contained staging promotion
  - Isolated restore drill with public-style representative download proof
affects: [phase-5-release-freeze, phase-6-evidence, production-operations]
tech-stack:
  added: []
  patterns:
    - A writer fence encloses Node SQLite online backup and DB-derived immutable artifact copying
    - Backup and restore promote unique verified staging trees only into nonexistent destinations
    - Recovery is accepted only after an isolated HTTP list/download/checksum proof
key-files:
  created:
    - scripts/phase5-backup-restore.mjs
    - tests/phase5-backup-restore.spec.ts
  modified: []
key-decisions:
  - "Use node:sqlite.backup() under BEGIN IMMEDIATE rather than copying the main database or WAL files."
  - "Treat database artifact rows as the only file allowlist and reject every extra, missing, changed, or linked entry."
  - "Bind restore success to a loopback-only nonproduction candidate that serves the restored representative bytes."
patterns-established:
  - "Immutable recovery destination: validate first, stage uniquely, verify completely, and rename once."
  - "Restore safety: canonical roots, lexical containment, no symlinks, no existing target, and hard refusal of live paths and port 3108."
requirements-completed: [OPS-03]
coverage:
  - id: D1
    description: "Concurrent WAL writes produce one self-consistent database and exact DB-referenced artifact snapshot."
    requirement: OPS-03
    verification:
      - kind: integration
        ref: "tests/phase5-backup-restore.spec.ts#backup concurrent snapshot is exact and destination retries are byte immutable"
        status: pass
    human_judgment: false
  - id: D2
    description: "Manifest, detached digest, exact file set, path containment, and byte hashes fail closed under tampering or escape attempts."
    requirement: OPS-03
    verification:
      - kind: security
        ref: "tests/phase5-backup-restore.spec.ts#snapshot verification rejects missing extra tampered manifest and escape inputs"
        status: pass
    human_judgment: false
  - id: D3
    description: "A clean isolated restore revalidates SQLite and file parity before proving the published representative download checksum."
    requirement: OPS-03
    verification:
      - kind: integration
        ref: "tests/phase5-backup-restore.spec.ts#restore drill proves representative download in an isolated target"
        status: pass
      - kind: security
        ref: "tests/phase5-backup-restore.spec.ts#restore safety refuses production path port and symlink escape"
        status: pass
    human_judgment: false
duration: 16min
completed: 2026-07-21
status: complete
---

# Phase 5 Plan 03: Coordinated Backup and Isolated Restore Summary

**Operators can now create an immutable, manifest-verified SQLite/artifact snapshot and accept it only after a clean isolated restore serves the exact published representative bytes.**

## Performance

- **Duration:** 16 min
- **Started:** 2026-07-21T22:42:27+09:00
- **Completed:** 2026-07-21T22:58:00+09:00
- **Tasks:** 3
- **Files created/modified:** 2

## Accomplishments

- Added a finite Node 22.16+ CLI that fences writers, uses SQLite's online backup API, derives the artifact allowlist from the snapshot database, and atomically promotes only a completely verified snapshot.
- Added exact-key manifest and detached SHA-256 validation covering database integrity/schema, row parity, the complete directory allowlist, file sizes, file hashes, and representative publication state.
- Added a clean restore drill that refuses production or ambiguous targets before writes, reconstructs only allowlisted data, boots a bounded loopback candidate, and verifies public-style list/download bytes and checksum.
- Proved concurrent commit consistency, byte-immutable retry refusal, tamper detection, path and symlink containment, production-port refusal, and restored download behavior in five isolated Playwright cases.

## Task Commits

Each task was committed atomically:

1. **Task 1: Lock WAL concurrency, retry refusal, and target-safety behavior** - `48df408` (test)
2. **Task 2: Create and atomically promote a coordinated snapshot** - `4a7e272` (feat)
3. **Task 3: Prove restore on a clean isolated target and representative download** - `b04533d` (feat)

## Files Created/Modified

- `tests/phase5-backup-restore.spec.ts` - WAL concurrency, immutable retry, tamper, path escape, production refusal, and representative restore contract.
- `scripts/phase5-backup-restore.mjs` - Coordinated `backup`, strict `verify`, isolated `restore-drill`, and bounded loopback candidate commands.

## Decisions Made

- Held a brief `BEGIN IMMEDIATE` writer fence while `node:sqlite.backup()` and artifact copying establish one point-in-time set, then released it before final verification and promotion.
- Normalized the staged database out of WAL mode and required `PRAGMA integrity_check`, schema version, artifact rows, exact tree entries, sizes, and SHA-256 values to agree before promotion.
- Kept the recovery server loopback-only, rejected production port 3108, stopped it before atomic target promotion, and wrote the restore report inside the promoted target.
- Required target and snapshot paths to be canonical, non-overlapping, nonsymlinked, contained, and nonexistent; no live database, artifact directory, production dist, or workspace-root restore is allowed.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Shortened isolated fixture paths for Windows SQLite backup**
- **Found during:** Task 2 (online-backup verification)
- **Issue:** Playwright's title-derived output path pushed the SQLite backup destination beyond the Windows path limit, failing before product behavior was exercised.
- **Fix:** Kept every fixture under `test-results` but assigned a compact UUID-based directory name.
- **Files modified:** `tests/phase5-backup-restore.spec.ts`
- **Verification:** The concurrent snapshot and complete five-case suite pass on Windows.
- **Committed in:** `4a7e272`

**2. [Rule 3 - Blocking] Force-added the planned operational script hidden by the repository ignore rule**
- **Found during:** Task 2 commit guard
- **Issue:** The broad existing `scripts/*` ignore pattern omitted the required new CLI from a normal staged commit.
- **Fix:** Explicitly staged only `scripts/phase5-backup-restore.mjs` without changing repository ignore policy.
- **Files modified:** None beyond the planned CLI.
- **Verification:** `git show --stat 4a7e272` and the final tracked-file self-check include the script.
- **Committed in:** `4a7e272`

---

**Total deviations:** 2 auto-fixed blocking issues.
**Impact on plan:** Both fixes were limited to making the planned Windows test fixture and required tracked CLI executable; no feature scope or production state changed.

## Issues Encountered

- The plan's RED verifier uses `spawnSync('npx.cmd', ...)`, which returns `EINVAL` under the local Node 24 Windows runtime before Playwright starts. Running the same JSON-reporter assertion through the installed Playwright CLI discovered all five non-skipped cases and confirmed the intended marked failure.
- Task 2's grep expression also matches the test filename (`phase5-backup-restore.spec.ts`), selecting later restore cases before Task 3 exists. The Task 2 boundary was therefore verified with its exact two test titles; the unfiltered planned command passes after Task 3.

## User Setup Required

None. The CLI requires explicit database, artifact, snapshot/restore roots, workspace, destination, and nonproduction port arguments and does not touch the checked-in production topology by default.

## Next Phase Readiness

- Plan 05-07 can execute this CLI against an operator-selected backup root during final freeze and retain the manifest, detached digest, and restore report as release evidence.
- The existing Phase 4 rollback remains untouched and is not relabeled as this coordinated backup.
- No implementation blocker remains.

## Self-Check: PASSED

- Created paths verified: `scripts/phase5-backup-restore.mjs`, `tests/phase5-backup-restore.spec.ts`, and this summary.
- Commits verified: `48df408`, `4a7e272`, and `b04533d`.
- Plan verification: `npx playwright test tests/phase5-backup-restore.spec.ts --workers=1` passed 5/5 with no skips or failures.
- Static verification: `npm run typecheck`, `node --check scripts/phase5-backup-restore.mjs`, `git diff --check`, and the stub-marker scan pass.
- Threat coverage: T5-BKP-01 through T5-BKP-04 are exercised by concurrency, tamper, path/live-target refusal, bounded lifecycle, and representative-download tests.
- Production safety: no live database, artifact directory, port 3108, production dist, retained rollback, or running deployment was mutated.

---
*Phase: 05-durable-deployment-onboarding-and-release-freeze*
*Completed: 2026-07-21*
