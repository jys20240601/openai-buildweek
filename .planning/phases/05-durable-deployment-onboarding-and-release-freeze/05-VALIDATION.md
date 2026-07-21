---
phase: 05
slug: durable-deployment-onboarding-and-release-freeze
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-07-21
---

# Phase 05 — Validation Strategy

> Per-phase validation contract for recoverable Windows deployment, coordinated backup/restore, redacted trace evidence, external onboarding, bounded classroom load, and the frozen public release surface.

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Playwright 1.61.1, Node.js built-in test/assert/SQLite, Windows PowerShell 5.1 |
| **Config file** | `playwright.config.ts`; Wave 0 adds a Phase 5 fixture dispatcher |
| **Quick run command** | `npm run typecheck && npm run test:phase5-ops` |
| **UI run command** | `npm run test:phase5-ui` |
| **Load run command** | `npm run test:phase5-load` |
| **Full suite command** | `npm run test:phase5` |
| **Estimated runtime** | Quick under 90 seconds; full isolated phase suite under 8 minutes |

## Sampling Rate

- **After every task commit:** Run the narrow Phase 5 named command for that task plus `npm run typecheck` when TypeScript changes.
- **After every plan wave:** Run `npm run test:phase5`.
- **Before `$gsd-verify-work`:** Run `npm run test:release`, isolated restore/load proofs, exact local/public readiness parity, and the external UAT evidence validator.
- **Max feedback latency:** 90 seconds for quick checks; 8 minutes for the phase suite; external reboot/UAT are separately timed manual backstops.

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 05-01-01 | 01 | 1 | OPS-01, OPS-07 | T5-READY-01 | RED gate discovers tests, skips none, and fails only on the intended absent release slice. | browser RED | `npx playwright test tests/phase5-release-panel.spec.ts --reporter=json` plus Plan 01 JSON parser | Wave 0 | pending |
| 05-01-02 | 01 | 1 | OPS-01, OPS-07 | T5-READY-01 | Strict manifest, evidence binding, and sanitized route keep missing, stale, and mismatched data non-ready. | integration | `npx playwright test tests/phase5-release-panel.spec.ts --grep "release API|evidence relation|fail closed"` | Wave 0 | pending |
| 05-01-03 | 01 | 1 | OPS-01, OPS-07 | T5-READY-02 | Public Results implements every approved state plus locale, accessibility, overflow, and visual backstops. | browser | `npm run typecheck && npx playwright test tests/phase5-release-panel.spec.ts` | Wave 0 | pending |
| 05-02-01 | 02 | 2 | OPS-01, OPS-02 | T5-REC-01 | RED gate rejects zero, skipped, missing-browser/server, and unintended failure results. | Windows RED | `npx playwright test tests/phase5-readiness.spec.ts --reporter=json` plus Plan 02 JSON parser | Wave 0 | pending |
| 05-02-02 | 02 | 2 | OPS-02 | T5-REC-01 | Exact task/listener/tunnel repair refuses unrelated processes and task-shape drift. | Windows fixture | `npx playwright test tests/phase5-readiness.spec.ts --grep "task|listener|recovery"` | Wave 0 | pending |
| 05-02-03 | 02 | 2 | OPS-01 | T5-REC-04 | Five safe rows and one atomic readiness snapshot fail closed without internal disclosure. | integration | `npx playwright test tests/phase5-readiness.spec.ts && npm run typecheck` | Wave 0 | pending |
| 05-03-01 | 03 | 2 | OPS-03 | T5-BKP-01 | RED gate proves intended backup-test discovery/failure rather than infrastructure failure. | integration RED | `npx playwright test tests/phase5-backup-restore.spec.ts --reporter=json` plus Plan 03 JSON parser | Wave 0 | pending |
| 05-03-02 | 03 | 2 | OPS-03 | T5-BKP-01 | Concurrent WAL snapshot, manifest hashes, allowlist, and same-destination no-mutation refusal hold. | integration | `npx playwright test tests/phase5-backup-restore.spec.ts --grep "backup|concurrent|destination"` | Wave 0 | pending |
| 05-03-03 | 03 | 2 | OPS-03 | T5-BKP-03 | Clean isolated restore proves integrity, parity, representative download, and production-target refusal. | integration | `npx playwright test tests/phase5-backup-restore.spec.ts` | Wave 0 | pending |
| 05-04-01 | 04 | 2 | OPS-04 | T5-TRACE-01 | RED gate fails only on the intended absent exporter and includes privacy/determinism fixtures. | integration RED | `npx playwright test tests/phase5-ops-evidence.spec.ts --reporter=json` plus Plan 04 JSON parser | Wave 0 | pending |
| 05-04-02 | 04 | 2 | OPS-04 | T5-TRACE-01 | Complete request-to-outcome evidence uses aliases and rejects broken/private chains. | integration | `npx playwright test tests/phase5-ops-evidence.spec.ts --grep "chain|alias|privacy"` | Wave 0 | pending |
| 05-04-03 | 04 | 2 | OPS-04 | T5-TRACE-03 | Parallel exports are byte-deterministic and interruption cannot expose partial output. | integration | `npx playwright test tests/phase5-ops-evidence.spec.ts` | Wave 0 | pending |
| 05-05-01 | 05 | 2 | OPS-06 | T5-LOAD-01 | RED gate asserts the exact profile and metric definitions and fails only on the absent runner. | load RED | `npx playwright test tests/phase5-classroom-load.spec.ts --reporter=json` plus Plan 05 JSON parser | Wave 0 | pending |
| 05-05-02 | 05 | 2 | OPS-06 | T5-LOAD-01 | Classroom-v1 preserves exact totals, continuity, receipt uniqueness, checksums, and isolation. | isolated load | `npx playwright test tests/phase5-classroom-load.spec.ts --grep "classroom-v1|continuity|checksum"` | Wave 0 | pending |
| 05-05-03 | 05 | 2 | OPS-06 | T5-LOAD-01 | Two-run report includes all failures, p50/p95/max, UTF-8 bytes, code points, and thresholds. | report | `npx playwright test tests/phase5-classroom-load.spec.ts` | Wave 0 | pending |
| 05-06-01 | 06 | 2 | OPS-05, OPS-07 | T5-UAT-01 | RED gate fails only on the absent validator and distinguishes rehearsal from real OAuth/machines. | browser RED | `npx playwright test tests/phase5-external-uat.spec.ts --reporter=json` plus Plan 06 JSON parser | Wave 0 | pending |
| 05-06-02 | 06 | 2 | OPS-05, OPS-07 | T5-UAT-02 | Validator requires fresh-machine/account, attempts, interventions, release/checksum, review, publication, trace, and footage facts. | evidence validator | `npx playwright test tests/phase5-external-uat.spec.ts --grep "validator|evidence|privacy"` | Wave 0 | pending |
| 05-06-03 | 06 | 2 | OPS-05, OPS-07 | T5-UAT-03 | Automated independent-context journey reaches governed public checksum without claiming physical-machine proof. | browser | `npx playwright test tests/phase5-external-uat.spec.ts` | Wave 0 | pending |
| 05-07-01 | 07 | 3 | OPS-01–07 | T5-FREEZE-01 | Committed controller, exact Node 22 CI artifact, and complete release graph fail on zero, skip, or provenance drift. | release integration | `npm run test:phase5 && npm run test:release` | Existing plus Wave 0 | pending |
| 05-07-02 | 07 | 3 | OPS-01–07 | T5-FREEZE-02 | Clean sourceCommit and matching successful Node 22 CI evidence gate candidate execution and cutover. | candidate gate | `gh auth status && node scripts/phase5-release.mjs verify-ci-evidence --source-commit HEAD --input .planning/phases/05-durable-deployment-onboarding-and-release-freeze/05-CI-EVIDENCE.json && node scripts/phase5-release.mjs verify-candidate && node scripts/phase5-release.mjs public-smoke --origin https://wedig.dev` | Wave 3 | pending |
| 05-07-03 | 07 | 3 | OPS-01–07 | T5-FREEZE-01 | Real external UAT, pre-login reboot, separate evidenceCommit, and all sourceCommit gates pass before freeze. | human checkpoint + release gate | `node scripts/phase5-external-uat.mjs validate --input .planning/phases/05-durable-deployment-onboarding-and-release-freeze/05-EXTERNAL-UAT.md && node scripts/phase5-release.mjs verify-ci-evidence --source-commit-from-manifest && node scripts/phase5-release.mjs verify-frozen && npm run test:release` | External proof missing | pending |

## Wave 0 Requirements

- [ ] `scripts/phase5-ops-fixtures.cjs` — isolated DB/artifact/build/port fixture dispatcher that fails on missing, zero, or skipped tests.
- [ ] `tests/phase5-readiness.spec.ts` — safe readiness, process/tunnel identity, manifest mismatch, and negative disclosure cases.
- [ ] `tests/phase5-backup-restore.spec.ts` — concurrent WAL snapshot, manifest, tamper/missing/extra/path traversal, empty-target, and representative checksum cases.
- [ ] `tests/phase5-ops-evidence.spec.ts` — alias trace completeness and forbidden-key/pattern checks.
- [ ] `tests/phase5-release-panel.spec.ts` — ready/partial/stale/unavailable/not-frozen, locales, long values, 320/760/1180 widths, zoom, and reduced-motion cases.
- [ ] `tests/phase5-classroom-load.spec.ts` — fixed 12-member protocol profile, latency distributions, rate-limit boundary, event continuity, receipt replay, and checksum assertions.
- [ ] `tests/phase5-external-uat.spec.ts` — deterministic onboarding UI and post-run evidence-validator contract.
- [ ] `package.json` — `test:phase5-ops`, `test:phase5-ui`, `test:phase5-load`, `test:phase5`, and Phase 5 insertion into `test:release`.

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Windows host/pre-login recovery | OPS-02 | A fixture cannot prove the installed OS principal and startup trigger survive a real reboot. | From a second device, record the public build/release, reboot the mini-PC, and time `wedig.dev` recovery without interactive launch; confirm exact task/action identity and no unrelated listener acceptance. |
| Fresh external two-computer journey and raw filming | OPS-05 | The server must not fingerprint physical machines, and test auth cannot prove real GitHub OAuth/Codex setup. | Confirm a never-before-seen GitHub identity, label machines A/B without hardware identifiers, perform request→approval→connector→speech→task→artifact→independent review→host publication, record retries/interventions/debugging and raw-video evidence ID. |

## Validation Sign-Off

- [ ] All tasks have automated verification or an explicit manual backstop.
- [ ] Sampling continuity: no three consecutive tasks without automated verification.
- [ ] Wave 0 covers every missing Phase 5 command and fixture.
- [ ] No watch-mode flags.
- [ ] Quick feedback latency stays below 90 seconds.
- [ ] Production port 3108/tunnel/live data are not mutated by isolated fixtures.
- [ ] `nyquist_compliant: true` is set only after automated and manual backstops pass.

**Approval:** pending
