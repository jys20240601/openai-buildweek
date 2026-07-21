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
| 05-01-01 | 01 | 1 | OPS-01, OPS-07 | T5-READY-01 | Missing, stale, or mismatched readiness can never become Ready; response is allowlisted. | integration | `npm run test:phase5-ops -- readiness` | Wave 0 | pending |
| 05-02-01 | 02 | 2 | OPS-02 | T5-REC-01 | Only the exact WeDig listener/tunnel may be repaired after repeated failures; unrelated listeners are refused. | Windows fixture | `npm run test:phase5-ops -- recovery` | Wave 0 | pending |
| 05-03-01 | 03 | 1 | OPS-03 | T5-BKP-01 | WAL-safe snapshot, manifest hashes, row/file parity, tamper denial, and live-target refusal hold. | integration | `npm run test:phase5-ops -- backup-restore` | Wave 0 | pending |
| 05-04-01 | 04 | 1 | OPS-04 | T5-TRACE-01 | The complete causal chain is exported through aliases without bodies, tokens, paths, prompts, or raw errors. | integration | `npm run test:phase5-ops -- trace` | Wave 0 | pending |
| 05-05-01 | 05 | 2 | OPS-07 | T5-PUB-01 | Public release panel binds one exact result to one strict manifest and preserves all safe UI states. | browser | `npm run test:phase5-ui -- release` | Wave 0 | pending |
| 05-06-01 | 06 | 2 | OPS-06 | T5-LOAD-01 | The fixed classroom profile preserves 100% expected successes, zero unexpected 5xx/gaps/duplicate acceptance, and stated p95 limits. | isolated load | `npm run test:phase5-load` | Wave 0 | pending |
| 05-07-01 | 07 | 3 | OPS-05 | T5-UAT-01 | Two independent GitHub identities and credentials complete join-to-publication with exact release/checksum evidence; machine separation stays manual. | browser + evidence validator | `npm run test:phase5-ui -- onboarding` | Partial; external proof missing | pending |
| 05-07-02 | 07 | 3 | OPS-01–07 | T5-FREEZE-01 | Freeze requires complete release, ops, public, restore, load, and UAT evidence with every failure in the denominator. | release gate | `npm run test:release` | Existing; Phase 5 insertion pending | pending |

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
