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
  - Strict alias-only JSON and Markdown external-UAT evidence validator bound to a detached-digest candidate manifest
  - Concrete external trace and footage file digest/size verification without emitting their paths
  - Human-fillable ordered recording checklist with fail-closed proof fields
  - Deterministic three-session rehearsal of the governed public collaboration journey
affects: [phase-5-release-freeze, phase-5-external-uat, phase-6-evidence]
tech-stack:
  added: []
  patterns:
    - External proof and automated rehearsal use separate validation modes and cannot be interchanged
    - Process-global release fixtures are temporary, serialized, recognized by the server before use, and removed in finally
    - External files are hashed from CLI inputs while rehearsal records those proof classes as pending and not claimable
key-files:
  created:
    - tests/phase5-external-uat.spec.ts
    - scripts/phase5-external-uat.mjs
    - "01. docs/phase5-external-uat-template.md"
  modified: []
key-decisions:
  - "External validation requires true physical-machine and fresh-GitHub assertions; rehearsal validation requires those facts to remain false and explicitly pending."
  - "Evidence candidate facts must exactly match a strict manifest whose bytes match its detached SHA-256; trace and footage facts must match supplied files."
  - "Every decoded key and string is recursively scanned after JSON parsing so Unicode escapes cannot conceal forbidden material."
  - "Artifact release binding is proven through the public Ready projection after publication, not by exposing private persistence fields on the artifact DTO."
patterns-established:
  - "Fail-closed evidence envelope: JSON and Markdown share one exact schema, proof files are verified, and output is reconstructed without paths."
  - "Honest rehearsal boundary: browser contexts and test auth prove workflow seams but never claim physical computers or real GitHub OAuth freshness."
requirements-completed: [OPS-07]
requirements-partial: [OPS-05]
coverage:
  - id: D1
    description: "A strict redacted validator and ordered template bind evidence to the candidate manifest/detached digest, verify concrete external trace/footage files, and reject incomplete, mismatched, escaped-private, or extra data."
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
duration: 77min
completed: 2026-07-21
status: complete
---

# Phase 5 Plan 06: External UAT Rehearsal Summary

**Manifest-bound evidence validation and a three-session browser rehearsal prove every automatable onboarding seam; OPS-05 remains partial until Plan 05-07 supplies physical-machine and fresh-GitHub proof.**

## Performance

- **Duration:** 77 min
- **Started:** 2026-07-21T14:01:50Z
- **Completed:** 2026-07-21T15:19:16Z
- **Tasks:** 3
- **Files created/modified:** 4

## Accomplishments

- Added an exact-key JSON/Markdown validator that verifies the strict candidate manifest and detached digest, requires every release/build/app/connector/schema/rubric fact to match, and reconstructs sanitized output.
- Required external trace and footage files as concrete CLI proof inputs and verified their SHA-256 and byte sizes; rehearsal instead records both proof classes as pending and not claimable.
- Recursively scanned every decoded key and string after JSON parsing, rejecting Unicode-escaped token, Bearer, path, and private-identity canaries without echoing them.
- Rehearsed the full workflow with separate host, producer, reviewer, and clean-public contexts, including consented connector download, verified preflight, persisted `[AI·Codex]` speech, completed runs, independent exact-revision review, host-browser publication, public release readiness, and byte-for-byte SHA-256 download verification.

## Task Commits

Each task was committed atomically:

1. **Task 1: Define the governed onboarding and evidence-validation contract** - `38edcf7` (test)
2. **Task 2: Build the redacted template and strict external-UAT validator** - `649edb4` (feat)
3. **Task 3: Rehearse the complete journey before real filming** - `342fc37` (test)

Pre-merge audit remediation was also committed RED/GREEN:

1. **RED: Expose manifest, decoded-privacy, and concrete-proof gaps** - `2c7f3df` (test)
2. **GREEN: Verify strict candidate and external proof inputs** - `296adf7` (fix)

## Files Created/Modified

- `tests/phase5-external-uat.spec.ts` - Governed journey, manifest/digest equality, concrete proof-file integrity, decoded privacy canaries, and rehearsal limitation contract.
- `scripts/phase5-external-uat.mjs` - Exact-schema validator with strict candidate parsing, streaming proof-file hashing, recursive decoded scanning, explicit trust-boundary labels, and sanitized output.
- `01. docs/phase5-external-uat-template.md` - Ordered operator checklist, proof-input command contract, and fail-closed evidence envelope.
- `.planning/phases/05-durable-deployment-onboarding-and-release-freeze/05-06-SUMMARY.md` - Plan outcomes, traceability, and next-phase boundary.

## Decisions Made

- Kept `validate` and `validate-rehearsal` as separate commands so an automated record cannot satisfy external physical/account claims by omission or relabeling.
- Required `--manifest` plus `--manifest-sha256` for both modes and compared every recorded candidate fact against the parsed strict manifest.
- Required actual trace and aliased footage files only in external mode, hashed them in bounded-memory chunks, and rejected digest/size mismatches or missing proof.
- Kept machine separation and never-seen GitHub assertions human-attested and labeled them `human-attested-not-automated`; rehearsal labels them `pending-not-claimable`.
- Scanned decoded keys and strings recursively before schema validation, then reconstructed output from validated allowlisted fields rather than echoing input.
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

**4. [Rule 1 - Security] Bound recorded candidate facts to the actual strict manifest**
- **Found during:** Pre-merge audit
- **Issue:** The validator checked internal release consistency but did not read the candidate manifest or detached digest, allowing staged build/version facts to diverge from the release artifact.
- **Fix:** Required explicit manifest and detached-digest inputs, parsed the exact frozen schema and compatibility contract, and compared release, source, build, database schema, and every version field.
- **Files modified:** `tests/phase5-external-uat.spec.ts`, `scripts/phase5-external-uat.mjs`, `01. docs/phase5-external-uat-template.md`
- **Verification:** Candidate release/source/build/app/connector/schema/rubric/digest mismatches and a bad detached digest all fail; the complete suite passes 3/3.
- **Committed in:** `2c7f3df`, `296adf7`

**5. [Rule 1 - Security] Closed decoded Unicode privacy bypasses**
- **Found during:** Pre-merge audit
- **Issue:** Raw JSON text and key-only scanning could miss forbidden values represented with Unicode escapes.
- **Fix:** Recursively scanned every decoded key and string immediately after `JSON.parse`, before schema or proof validation, and retained sanitized error/output behavior.
- **Files modified:** `tests/phase5-external-uat.spec.ts`, `scripts/phase5-external-uat.mjs`
- **Verification:** Unicode-escaped token, Bearer, path, private-identity, and forbidden-key canaries fail as `forbidden-private-material` without being echoed.
- **Committed in:** `2c7f3df`, `296adf7`

**6. [Rule 1 - Security] Replaced synthetic proof flags with file integrity checks**
- **Found during:** Pre-merge audit
- **Issue:** External trace/footage could be claimed with booleans and aliases alone, while rehearsal synthesized recording metadata despite having no raw external proof.
- **Fix:** External mode now requires concrete trace and footage files with matching digest/size/timestamps; rehearsal requires both proof classes to be pending and not claimable and rejects supplied proof files.
- **Files modified:** `tests/phase5-external-uat.spec.ts`, `scripts/phase5-external-uat.mjs`, `01. docs/phase5-external-uat-template.md`
- **Verification:** Missing files, trace/footage digest or size mismatch, and synthesized rehearsal proof all fail; output contains no proof paths.
- **Committed in:** `2c7f3df`, `296adf7`

---

**Total deviations:** 6 auto-fixed (2 bugs, 1 blocking determinism issue, 3 security correctness gaps)
**Impact on plan:** All fixes stay inside the planned validator, template, and test artifacts. They strengthen evidence integrity and honesty without changing production behavior or depending on unmerged Plan 05-04 work.

## Issues Encountered

- The fresh worktree had no installed dependencies, so `npm ci` restored the locked toolchain without changing tracked dependency files.
- The plan's inline Node `spawnSync('npx.cmd', ...)` RED verifier returns `EINVAL` under local Node 24 on Windows. Running the same JSON-reporter logic through the installed Playwright CLI confirmed three discovered, non-skipped cases and the intended `PHASE5_RED_UAT_EXPECTED` failure.

## Security Review

- The evidence validator exposes no new network or authorization surface; it reads operator-selected evidence, manifest/digest, trace, and footage files and emits only a fixed sanitized projection without their paths.
- The strict candidate manifest, detached SHA-256, trace file, and every aliased footage file are independently hashed and compared with the evidence record; no Plan 05-04 implementation is assumed.
- Decoded secret, token, Bearer, device fingerprint, path, private identity, prompt, reasoning, terminal body/log, and raw-content canaries fail validation. No critical/high threat remains unmitigated in the automated scope.
- No runtime stubs or placeholder implementation remains; template placeholder values are intentionally human-fillable and fail validation until replaced.

## User Setup Required

None for the automated rehearsal. Plan 05-07 must provide the real manifest/digest, trace and footage file arguments, run the checklist on real external hardware with real GitHub OAuth, and supply the human attestations that this plan intentionally cannot claim.

## Next Phase Readiness

- Plan 05-07 can follow the exact eight-step template against the frozen candidate without terminal debugging.
- **OPS-07 is complete. OPS-05 is partial, not complete.** The real second-machine and never-seen GitHub assertions remain pending human evidence and can only be closed by Plan 05-07.

## Self-Check: PASSED

- All three planned artifacts exist and all five implementation/remediation commits resolve from this branch.
- `npx playwright test tests/phase5-external-uat.spec.ts` passes 3/3.
- `npm run typecheck` passes.
- The coverage classifier preserves the human-only OPS-05 proof boundary; no real-machine/fresh-account fact is auto-passed.
- The worktree contains no staged candidate manifest, readiness file, generated `next-env.d.ts` change, proof path, or live production mutation.

---
*Phase: 05-durable-deployment-onboarding-and-release-freeze*
*Completed: 2026-07-21*
