---
phase: 05-durable-deployment-onboarding-and-release-freeze
plan: "06"
subsystem: external-uat-evidence
tags: [playwright, external-uat, evidence-validation, privacy, sha256]
requires:
  - phase: 04-reviewed-artifacts-and-causal-collaboration-ux
    provides: Governed task/run, independent artifact review, host publication, and public exact-revision download
  - phase: 05-durable-deployment-onboarding-and-release-freeze
    provides: Plan 05-01 immutable artifact-to-release binding and safe public release projection
provides:
  - Strict alias-only JSON and Markdown external-UAT evidence validator
  - Human-fillable ordered recording checklist with fail-closed proof fields
  - Deterministic three-session rehearsal of the governed public collaboration journey
affects: [phase-5-release-freeze, phase-5-external-uat, phase-6-evidence]
tech-stack:
  added: []
  patterns:
    - External proof and automated rehearsal use separate validation modes and cannot be interchanged
    - Process-global release fixtures are temporary, serialized, recognized by the server before use, and removed in finally
key-files:
  created:
    - tests/phase5-external-uat.spec.ts
    - scripts/phase5-external-uat.mjs
    - "01. docs/phase5-external-uat-template.md"
  modified: []
key-decisions:
  - "External validation requires true physical-machine and fresh-GitHub assertions; rehearsal validation requires those facts to remain false and explicitly pending."
  - "Evidence accepts only exact keys, aliases, counts, timestamps, checksums, and version facts, with forbidden canary scanning over the entire record."
  - "Artifact release binding is proven through the public Ready projection after publication, not by exposing private persistence fields on the artifact DTO."
patterns-established:
  - "Fail-closed evidence envelope: JSON and Markdown share one exact schema and sanitized output projection."
  - "Honest rehearsal boundary: browser contexts and test auth prove workflow seams but never claim physical computers or real GitHub OAuth freshness."
requirements-completed: [OPS-05, OPS-07]
coverage:
  - id: D1
    description: "A strict redacted validator and ordered template require every journey, timing, retry, intervention, trace, footage, release, checksum, and separation fact while rejecting secrets and extra keys."
    requirement: OPS-05
    verification:
      - kind: integration
        ref: "tests/phase5-external-uat.spec.ts#phase5 validator rejects every named evidence and privacy failure"
        status: pass
      - kind: integration
        ref: "tests/phase5-external-uat.spec.ts#phase5 evidence privacy contract distinguishes rehearsal from external proof"
        status: pass
    human_judgment: false
  - id: D2
    description: "Three independent browser sessions rehearse request, approval, connector preflight/download, persisted Codex speech, task/run completion, exact artifact review, host publication, release binding, and clean public checksum."
    requirement: OPS-07
    verification:
      - kind: automated_ui
        ref: "npx playwright test tests/phase5-external-uat.spec.ts (3 passed)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Real second-computer separation and a GitHub identity never previously seen by WeDig remain an explicit Plan 05-07 proof boundary."
    requirement: OPS-05
    verification: []
    human_judgment: true
    rationale: "Browser automation cannot establish physical-machine provenance or prove that a real GitHub identity has never been seen by the deployment."
duration: 42min
completed: 2026-07-21
status: complete
---

# Phase 5 Plan 06: External UAT Rehearsal Summary

**A strict redacted evidence contract and three-session browser rehearsal now prove every automatable onboarding seam while leaving physical-machine and real GitHub freshness claims to Plan 05-07.**

## Performance

- **Duration:** 42 min
- **Started:** 2026-07-21T14:01:50Z
- **Completed:** 2026-07-21T14:43:22Z
- **Tasks:** 3
- **Files created/modified:** 4

## Accomplishments

- Added an exact-key JSON/Markdown validator that rejects incomplete journeys, overclaimed separation, account reuse, self-review, release/checksum mismatches, missing denominators or footage, secrets, device fingerprints, private bodies, paths, and extra fields.
- Added an eight-step human recording checklist whose default record fails closed and whose external and rehearsal modes preserve their distinct proof boundaries.
- Rehearsed the full workflow with separate host, producer, reviewer, and clean-public contexts, including consented connector download, verified preflight, persisted `[AI·Codex]` speech, completed runs, independent exact-revision review, host-browser publication, public release readiness, and byte-for-byte SHA-256 download verification.

## Task Commits

Each task was committed atomically:

1. **Task 1: Define the governed onboarding and evidence-validation contract** - `38edcf7` (test)
2. **Task 2: Build the redacted template and strict external-UAT validator** - `649edb4` (feat)
3. **Task 3: Rehearse the complete journey before real filming** - `342fc37` (test)

## Files Created/Modified

- `tests/phase5-external-uat.spec.ts` - Governed journey, strict negative fixtures, privacy boundary, and rehearsal limitation contract.
- `scripts/phase5-external-uat.mjs` - Exact-schema JSON/Markdown validator with separate external and rehearsal modes and sanitized output.
- `01. docs/phase5-external-uat-template.md` - Ordered operator checklist and fail-closed evidence envelope.
- `.planning/phases/05-durable-deployment-onboarding-and-release-freeze/05-06-SUMMARY.md` - Plan outcomes, traceability, and next-phase boundary.

## Decisions Made

- Kept `validate` and `validate-rehearsal` as separate commands so an automated record cannot satisfy external physical/account claims by omission or relabeling.
- Allowed only aliases and bounded proof facts; all output is reconstructed from validated fields rather than echoing input.
- Proved the persisted release relation through `/api/release` reaching `ready` for the exact candidate after host publication, preserving the artifact API's existing least-privilege projection.
- Serialized the spec because the release manifest/readiness files are process-global, then polled server recognition before submitting the release-bound artifact.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Exercised connector consent instead of dismissing it**
- **Found during:** Task 3 (complete governed journey)
- **Issue:** Dismissing the workspace consent overlay correctly prevented the connector download, so the rehearsal timed out before proving the planned user action.
- **Fix:** Added a consent helper that names the workspace, checks the approval box, submits the dialog, and verifies the real connector download filename.
- **Files modified:** `tests/phase5-external-uat.spec.ts`
- **Verification:** The focused journey and full three-test phase suite pass.
- **Committed in:** `342fc37`

**2. [Rule 1 - Bug] Proved release binding through the supported public contract**
- **Found during:** Task 3 (exact release-bound checksum assertion)
- **Issue:** The first rehearsal assumed a private `releaseId` field on the artifact DTO and used non-canonical compatibility text, while the product intentionally exposes binding through the public release projection.
- **Fix:** Staged an exact valid frozen manifest/readiness pair, waited for server recognition, published the reviewed artifact, and required the public projection to become `ready` for that release before checksum verification.
- **Files modified:** `tests/phase5-external-uat.spec.ts`
- **Verification:** The governed journey passes with exact release ID and SHA-256 assertions and leaves no manifest/readiness files behind.
- **Committed in:** `342fc37`

**3. [Rule 3 - Blocking] Removed parallel startup ambiguity for process-global release fixtures**
- **Found during:** Task 3 full phase verification
- **Issue:** The focused journey passed, but the three-worker run could briefly observe the global release fixture as absent during server startup.
- **Fix:** Serialized this spec and added bounded polling before artifact submission and after publication.
- **Files modified:** `tests/phase5-external-uat.spec.ts`
- **Verification:** `npx playwright test tests/phase5-external-uat.spec.ts` passes 3/3 in one clean run.
- **Committed in:** `342fc37`

---

**Total deviations:** 3 auto-fixed (2 bugs, 1 blocking determinism issue)
**Impact on plan:** All fixes stay inside the planned test artifact and strengthen the intended user path, public release contract, and deterministic isolation. No production behavior or scope changed.

## Issues Encountered

- The fresh worktree had no installed dependencies, so `npm ci` restored the locked toolchain without changing tracked dependency files.
- The plan's inline Node `spawnSync('npx.cmd', ...)` RED verifier returns `EINVAL` under local Node 24 on Windows. Running the same JSON-reporter logic through the installed Playwright CLI confirmed three discovered, non-skipped cases and the intended `PHASE5_RED_UAT_EXPECTED` failure.

## Security Review

- The evidence validator exposes no new network or authorization surface; it reads one operator-selected local evidence file and emits only a fixed sanitized projection.
- Secret, token, device fingerprint, path, prompt, reasoning, terminal body/log, and raw-content canaries fail validation. No critical/high threat remains unmitigated in the automated scope.
- No runtime stubs or placeholder implementation remains; template placeholder values are intentionally human-fillable and fail validation until replaced.

## User Setup Required

None for the automated rehearsal. Plan 05-07 must run the checklist on real external hardware with real GitHub OAuth and supply the manual evidence that this plan intentionally cannot claim.

## Next Phase Readiness

- Plan 05-07 can follow the exact eight-step template against the frozen candidate without terminal debugging.
- The real second-machine and never-seen GitHub assertions remain pending human evidence by design; they are not blockers to this rehearsal plan's completion.

## Self-Check: PASSED

- All three planned artifacts exist and all three task commits resolve from this branch.
- `npx playwright test tests/phase5-external-uat.spec.ts` passes 3/3.
- `npm run typecheck` passes.
- The worktree contains no staged candidate manifest, readiness file, generated `next-env.d.ts` change, or live production mutation.

---
*Phase: 05-durable-deployment-onboarding-and-release-freeze*
*Completed: 2026-07-21*
