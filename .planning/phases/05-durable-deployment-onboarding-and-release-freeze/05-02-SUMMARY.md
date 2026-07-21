---
phase: 05-durable-deployment-onboarding-and-release-freeze
plan: "02"
subsystem: infra
tags: [windows, scheduled-task, powershell, readiness, recovery]

requires:
  - phase: 05-01
    provides: Frozen release identity and strict readiness snapshot contract
provides:
  - Exact idempotent Windows Scheduled Task lifecycle controller
  - Bounded exact-process listener and named-tunnel recovery
  - Atomic five-check readiness probe with safe public output
affects: [05-07, production-operations, release-readiness]

tech-stack:
  added: []
  patterns: [exact process identity, fixture-only task emulation, atomic readiness replacement]

key-files:
  created: [scripts/wedig-production-task.ps1, scripts/wedig-scheduler-roundtrip.ps1, tests/phase5-readiness.spec.ts]
  modified: [scripts/start-wedig-production.ps1, scripts/classroom-status.ps1]

key-decisions:
  - "Task registration accepts an OS-managed credential only in memory and persists no password."
  - "Recovery refuses unrelated listeners and targets only the configured repository, port, and named tunnel identity."
  - "Readiness publishes a strict five-check snapshot only after detached-manifest and version identity verification."

patterns-established:
  - "Exact recovery ownership: inspect executable, command line, repository, port, configuration, and metrics before stopping or accepting a child."
  - "Safe readiness projection: expose only release identity, five named states, observation time, and aggregate readiness."

requirements-completed: [OPS-01]
requirements-partial: [OPS-02]

coverage:
  - id: D1
    description: The automated portion of exact Scheduled Task lifecycle and bounded listener/tunnel recovery preserves unrelated tasks and processes.
    requirement: OPS-02
    verification:
      - kind: integration
        ref: "tests/phase5-readiness.spec.ts#task install status remove is exact idempotent and preserves unrelated fixture state"
        status: pass
      - kind: integration
        ref: "tests/phase5-readiness.spec.ts#listener refusal and exact server tunnel recovery preserve unrelated children"
        status: pass
      - kind: integration
        ref: "tests/phase5-readiness.spec.ts#isolated Scheduler service round-trip preserves schema trigger order"
        status: pass
    human_judgment: false
  - id: D2
    description: Atomic readiness distinguishes five operational surfaces, validates exact frozen identity, and emits no private diagnostics.
    requirement: OPS-01
    verification:
      - kind: integration
        ref: "tests/phase5-readiness.spec.ts#readiness always emits five safe rows and atomically retains the last complete snapshot"
        status: pass
      - kind: other
        ref: "npm run typecheck"
        status: pass
    human_judgment: false
  - id: D3
    description: A real OS-managed credential restores production before interactive login after reboot.
    requirement: OPS-02
    verification: []
    human_judgment: true
    rationale: "The plan explicitly retains the real credential, reboot, and pre-login proof for Plan 05-07 so live production is not disturbed during automated execution."

duration: 147min
completed: 2026-07-21
status: complete
---

# Phase 5 Plan 02: Durable Windows Production Readiness Summary

**Exact Windows task recovery and an atomic five-surface readiness contract now reject unrelated processes, stale identity, and unsafe diagnostics.**

## Performance

- **Duration:** 147 min
- **Started:** 2026-07-21T13:24:06Z
- **Completed:** 2026-07-21T15:51:36Z
- **Tasks:** 3
- **Files modified:** 5

## Accomplishments

- Added an idempotent install/status/remove controller with exact task shape, startup/logon/repeating triggers, OS-managed credentials, and no serialized secret.
- Hardened the one-shot launcher to refuse unrelated listeners and recover only the configured Next.js child and named tunnel with bounded health checks.
- Replaced implicit status with a detached-manifest-verified, five-row readiness probe that atomically retains the last complete snapshot and never exposes raw diagnostics.

## Task Commits

Each task was committed atomically:

1. **Task 1: Define fail-closed task, listener, tunnel, and readiness fixtures** - `ece22c8` (test)
2. **Task 2: Add the exact Scheduled Task lifecycle and bounded watchdog** - `31fcda3`, `ab8ecf6` (feat, fix)
3. **Task 3: Emit atomic explicit readiness for operator and public projection** - `4ba89e4`, `f24fc46` (feat, fix)

Additional scope-preservation correction: `464d431` (fix)

Pre-merge audit remediation: `4674cbe`, `4ee87e9` (test, fix)

Second pre-merge audit remediation: `9b1f6dc`, `07883cd`, `e6676b8` (test, fix, fix)

Final XML compatibility remediation: `972bb97`, `207e633` (test, fix)

Authoritative Scheduler normalization remediation: `3bf8d22`, `64ad7cb` (test, fix)

Scheduler activity-window remediation: `b6cbafe`, `60cc06c` (test, fix)

**Plan metadata:** committed with this summary

## Files Created/Modified

- `scripts/wedig-production-task.ps1` - Installs, exports, fully validates, reports, and removes one exact task path/name XML contract; fixture modes provide non-destructive proof.
- `scripts/wedig-scheduler-roundtrip.ps1` - Creates one uniquely named disposable Scheduler folder/task, reports service-normalized trigger order, and removes both in `finally`.
- `scripts/start-wedig-production.ps1` - Ensures exact configured listener and tunnel executable/start-time/decoded-argv identities with safe Windows argument quoting.
- `scripts/classroom-status.ps1` - Verifies release, app, database, artifact, connector, and public/tunnel state and atomically publishes strict readiness.
- `tests/phase5-readiness.spec.ts` - Exercises lifecycle shape, process preservation, recovery, privacy, mismatch, and interrupted-publication behavior on isolated ports and paths.

## Decisions Made

- The task action includes `-ExpectedPort` so task configuration drift cannot silently redirect the production ensure action.
- Task status is based on the complete exported Scheduler XML at one exact folder/name, not partial CIM projections.
- Scheduler-populated metadata/defaults are safety-normalized while outer trigger order is limited to the canonical form and exact service-observed equivalents.
- Scheduler boundaries accept local, fractional UTC, and explicit-offset Windows forms only while the 3650-day repetition remains active; five minutes of future tolerance covers the generated one-minute lead and modest clock skew.
- Node and cloudflared are launched directly with Windows-correct quoting and can be stopped only after an immediate full-identity recheck.
- Signed manifest values are treated as untrusted public-output inputs and must pass strict identifier, commit, timestamp, and compatibility validation.
- Actual task installation and reboot were not performed because production continuity is protected and the plan assigns that manual evidence to Plan 05-07.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Used the installed Playwright CLI for the initial RED proof**
- **Found during:** Task 1
- **Issue:** Node 24 on Windows returned `EINVAL` when the literal verifier used `spawnSync("npx.cmd", ...)`, before Playwright could start.
- **Fix:** Ran the equivalent installed Playwright JSON reporter contract, then verified the final prescribed direct `npx playwright` command.
- **Files modified:** None
- **Verification:** Four specs were discovered with no skips; only the intended lifecycle assertion failed in RED.
- **Committed in:** `ece22c8`

**2. [Rule 2 - Missing Critical] Bound the scheduled action to the configured port**
- **Found during:** Task 2
- **Issue:** Exact task comparison covered the script path but the action did not pass the selected port into the launcher.
- **Fix:** Added `-ExpectedPort` to the task action and fail-closed launcher validation.
- **Files modified:** `scripts/wedig-production-task.ps1`, `scripts/start-wedig-production.ps1`, `tests/phase5-readiness.spec.ts`
- **Verification:** The isolated task-shape and recovery cases pass.
- **Committed in:** `ab8ecf6`

**3. [Rule 2 - Security] Rejected unsafe values in otherwise valid signed manifests**
- **Found during:** Task 3
- **Issue:** A correctly hashed manifest could contain path-like release/version values that would be copied into public readiness output.
- **Fix:** Added strict identifiers, commit SHA, UTC timestamps, freeze consistency, and a non-leak regression canary.
- **Files modified:** `scripts/classroom-status.ps1`, `tests/phase5-readiness.spec.ts`
- **Verification:** The unsafe manifest is rejected, the canary is absent, and the prior complete snapshot remains byte-identical.
- **Committed in:** `f24fc46`

**4. [Rule 1 - Correctness] Preserved the complete registered action and trigger collections**
- **Found during:** Pre-merge audit
- **Issue:** Registered-task projection inspected only the first action and silently dropped unknown triggers, allowing extra entries to pass exact status.
- **Fix:** Canonicalized every action and trigger, retained unknown entries, and rejected any duplicate or additional item.
- **Files modified:** `scripts/wedig-production-task.ps1`, `tests/phase5-readiness.spec.ts`
- **Verification:** Injected duplicate action and unknown extra-trigger status checks both fail closed, followed by idempotent repair.
- **Committed in:** `4674cbe`, `4ee87e9`

**5. [Rule 1 - Correctness] Required a frozen manifest for readiness**
- **Found during:** Pre-merge audit
- **Issue:** A valid signed candidate with `frozen: false` and no `frozenAt` could satisfy every readiness row.
- **Fix:** Required an actual Boolean `true` and a valid UTC `frozenAt` before accepting the manifest.
- **Files modified:** `scripts/classroom-status.ps1`, `tests/phase5-readiness.spec.ts`
- **Verification:** The signed unfrozen fixture is non-ready, publishes no candidate identity, and retains the previous complete snapshot.
- **Committed in:** `4674cbe`, `4ee87e9`

**6. [Rule 2 - Safety] Made fixture PID cleanup resistant to PID reuse**
- **Found during:** Pre-merge audit
- **Issue:** Test teardown terminated stored PIDs without confirming that the process still belonged to the fixture.
- **Fix:** Captured process name, exact command line, and creation time, then rechecked all three before every cleanup termination.
- **Files modified:** `tests/phase5-readiness.spec.ts`
- **Verification:** A simulated changed start time is refused and the unrelated sentinel remains alive.
- **Committed in:** `4674cbe`

**7. [Rule 1 - Traceability] Kept OPS-02 partial until real pre-login proof**
- **Found during:** Pre-merge audit
- **Issue:** The summary marked OPS-02 completed even though the real OS-managed credential and reboot proof is explicitly deferred.
- **Fix:** Marked only OPS-01 complete, recorded OPS-02 as partial, and retained its human-judgment coverage item for Plan 05-07.
- **Files modified:** `.planning/phases/05-durable-deployment-onboarding-and-release-freeze/05-02-SUMMARY.md`
- **Verification:** Coverage classification routes D3 to human verification.
- **Committed in:** Plan summary audit commit

**8. [Rule 1 - Correctness] Validated the complete exported Scheduled Task XML**
- **Found during:** Second pre-merge audit
- **Issue:** Partial CIM projection could not prove exact folder identity, task/trigger enabled state, or absence of unknown settings.
- **Fix:** Scoped every Scheduler operation by exact `TaskPath` and `TaskName`, registered controlled XML, and validated every namespace, attribute, action, trigger, principal, and setting from `Export-ScheduledTask`.
- **Files modified:** `scripts/wedig-production-task.ps1`, `tests/phase5-readiness.spec.ts`
- **Verification:** Exact XML passes; disabled task/trigger, extra action/trigger/setting, and another-folder URI all fail closed.
- **Committed in:** `9b1f6dc`, `07883cd`

**9. [Rule 2 - Safety] Revalidated full process identity immediately before every stop**
- **Found during:** Second pre-merge audit
- **Issue:** Name and command substrings could accept a spoof, while a stored PID could be reused between discovery and termination.
- **Fix:** Captured full executable path, UTC creation time, and decoded argv; both node and cloudflared stops re-read and exactly compare that identity immediately before `Stop-Process`.
- **Files modified:** `scripts/start-wedig-production.ps1`, `tests/phase5-readiness.spec.ts`
- **Verification:** Near-match argv spoof and changed server/tunnel identity fixtures are refused while the processes remain alive.
- **Committed in:** `9b1f6dc`, `e6676b8`

**10. [Rule 1 - Correctness] Replaced ad hoc process argument joining**
- **Found during:** Second pre-merge audit
- **Issue:** Embedded quotes and trailing backslashes were not escaped according to Windows command-line parsing rules.
- **Fix:** Added the standard backslash-doubling quote algorithm and native `CommandLineToArgvW` normalization for identity comparison.
- **Files modified:** `scripts/start-wedig-production.ps1`, `tests/phase5-readiness.spec.ts`
- **Verification:** Empty, spaced, embedded-quote, and trailing-backslash arguments round-trip through real fixture launches and exact identity checks.
- **Committed in:** `9b1f6dc`, `e6676b8`

**11. [Rule 1 - Correctness] Made registration metadata compatible with Scheduler export normalization**
- **Found during:** Final re-audit
- **Issue:** Strict registration comparison rejected documented Author/Date fields added by the Scheduler service; the preliminary trigger-order assumption still required a real service check.
- **Fix:** Accepted only one safe optional Author and Date and normalized both out of semantic drift, then routed trigger ordering to the isolated round-trip in deviation 12.
- **Files modified:** `scripts/wedig-production-task.ps1`, `tests/phase5-readiness.spec.ts`
- **Verification:** Desired and service-enriched XML round-trip; wrong order, unexpected/duplicate fields, unsafe Author, and invalid Date fail closed.
- **Committed in:** `972bb97`, `207e633`

**12. [Rule 1 - Correctness] Made real Scheduler normalization authoritative**
- **Found during:** Final XSD re-audit and local Scheduler sampling
- **Issue:** The published base-type sequence and actual Windows exports differ: this host omitted default `Enabled` and `StopAtDurationEnd`, while other exports place explicit Enabled after StartBoundary.
- **Fix:** Kept the generator XSD-canonical, accepted only the canonical or demonstrated Windows outer forms, and compared repetition children as an exact semantic set with optional false-default normalization.
- **Files modified:** `scripts/wedig-production-task.ps1`, `scripts/wedig-scheduler-roundtrip.ps1`, `tests/phase5-readiness.spec.ts`
- **Verification:** The unique real Scheduler fixture passed and was removed; supported forms/permutations pass while repetition-first, duplicate, and unknown children fail closed.
- **Committed in:** `3bf8d22`, `64ad7cb`

**13. [Rule 1 - Correctness] Required an active repeating-trigger window**
- **Found during:** Final activity-window audit
- **Issue:** Any parseable start boundary passed exact validation, so a materially future or already expired repeating trigger could suppress watchdog execution while status still reported exact.
- **Fix:** Parsed Scheduler-local, fractional UTC, and explicit-offset timestamps as instants; rejected boundaries beyond a five-minute registration/clock tolerance and boundaries whose 3650-day repetition window has ended.
- **Files modified:** `scripts/wedig-production-task.ps1`, `tests/phase5-readiness.spec.ts`
- **Verification:** Current, near-future-tolerated, active past, UTC, and offset forms pass; one-day-future and 3651-day-old boundaries fail closed.
- **Committed in:** `b6cbafe`, `60cc06c`

---

**Total deviations:** 13 auto-fixed (1 blocking, 8 correctness, 3 security/safety, 1 traceability)
**Impact on plan:** All fixes preserve the planned scope, strengthen exact identity and privacy guarantees, and avoid overstating OPS-02 completion.

## Issues Encountered

- The repository ignores `scripts/*`; the lifecycle script was explicitly staged, and a temporary ignore-rule change was removed in `464d431`. Final `.gitignore` content is identical to the plan base.
- Windows synchronous child execution retained inherited pipes while fixture grandchildren lived. Test helpers use explicit temporary stdout/stderr files and clean up every owned child PID.
- PowerShell returned tunnel metrics as bytes in one path; the launcher normalizes metrics content before evaluating HA connections.

## User Setup Required

No live setup was performed. Plan 05-07 must supply the OS-managed task credential and record the real reboot/pre-login recovery proof; absence of that credential remains a fail-closed blocker rather than weakening the task principal.

## Next Phase Readiness

- Automated lifecycle, active-window and service-normalized exported-task inspection, exact process/argv recovery, frozen identity, atomic publication, PID-safe cleanup, privacy, parser, and type checks are green.
- Plan 05-07 can perform the controlled real Scheduled Task install and pre-login reboot proof without changing the checked-in contract.

## Self-Check: PASSED

- All five implementation files and the focused specification exist.
- `npx playwright test tests/phase5-readiness.spec.ts --workers=1`: 5 passed in 64.6s.
- `npm run typecheck`: passed.
- All four PowerShell scripts parse successfully; `git diff --check` passes.
- Injected extra actions/triggers and signed unfrozen manifests fail closed; changed PID identity is refused during cleanup.
- Disabled/unknown task XML, same-name other-folder URI, near-match argv spoofing, and changed pre-stop server/tunnel identities fail closed.
- Scheduler-added Author/Date and defaulted trigger/repetition fields round-trip without false drift; unsupported order and unexpected/duplicate fields fail closed.
- Scheduler boundaries preserve valid local/UTC/offset current and active-past schedules while far-future and expired repetition windows fail closed.
- The real unique Scheduler fixture passed and a read-only cleanup check found no fixture folders afterward.
- Windows quoting passed empty, embedded-quote, and trailing-backslash round-trip fixtures.
- No `.gitignore` diff exists against `d89013c183becd31d93c5546fbefddb5fa30cb96`.
- All implementation commits are present and no live production task, port, tunnel, or data was mutated.

---
*Phase: 05-durable-deployment-onboarding-and-release-freeze*
*Completed: 2026-07-21*
