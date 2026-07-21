---
phase: 06
slug: repeatable-evaluation-and-build-week-evidence
status: draft
nyquist_compliant: false
wave_0_complete: true
created: 2026-07-22
---

# Phase 06 — Validation Strategy

## Test Infrastructure

| Property | Value |
|---|---|
| Framework | Node.js 22 ESM validator plus Playwright test runner |
| Contract command | `node scripts/phase6-evidence-validator.mjs contract` |
| Focused command | `PLAYWRIGHT_BASE_URL=http://127.0.0.1:1 npx playwright test tests/phase6-evidence-validator.spec.ts --workers=1` |
| Live evidence | Frozen `wedig.dev`, three prepared identities, immutable JSON dossiers and canonical post/artifact references |
| Safety | Unit fixtures use temporary files only; live scenarios never use test authentication or mutable historical evidence |

## Sampling and Failure Policy

- Run contract validation after every scenario/rubric edit.
- Run focused validator tests after every validator/fixture edit.
- Validate each dossier immediately after capture and again after aggregate generation.
- Preserve all failed and blocked attempts; a missing attempt is a blocking validation failure.
- A failed live scenario is evidence, not a reason to redefine the scenario or rubric.

## Per-Plan Verification Map

| Plan | Requirement | Automated gate | Human backstop |
|---|---|---|---|
| 06-01 | EVAL-02, EVAL-03, EVAL-04 | Contract command + focused validator suite | Confirm scenario/rubric meaning before issuance |
| 06-02 | EVAL-01, EVAL-03, EVAL-04 | Runner/exporter fixture tests; valid/tampered dossier checks | Confirm aliases and privacy boundary |
| 06-03 | EVAL-01, EVAL-02 | Validate seven typical/edge WeDig dossiers and denominator manifest | Operate prepared independent identities |
| 06-04 | EVAL-01, EVAL-02, EVAL-04 | Validate seeded/interruption/permission/forgery results and all negative cases | Execute preregistered injections only |
| 06-05 | EVAL-01, EVAL-04 | Validate three baseline arms, matched-pair equality, ratios, and denominator report | Perform manual copy/paste arms without WeDig coordination |
| 06-06 | EVAL-05, EVAL-06 | Clean tracked-file/link/claim consistency checks | New judge/account reproduction; owner handles final submission |

## Blocking Contract Cases

- 10 WeDig scenarios are not exactly 4/3/3 or do not cover all five domains.
- Any of the three manual arms is counted inside the ten or drifts from its paired input/measurements.
- Draft binding contains an issued release/version value.
- A dossier lacks independent identity, terminal outcome, artifact revision/SHA-256, exact reviewer separation, frozen version binding, complete attempt denominator, criterion uncertainty, or human confirmation.
- Seeded defect, interruption recovery, permission attack, or forgery attack is absent or replaced after execution begins.
- A claim says `x10` without observed ratio support, says “exactly once,” claims automatic blocking, or generalizes a scoped attack into security/tamper-proof language.

## Manual-Only Verifications

| Behavior | Why manual | Required record |
|---|---|---|
| Independent prepared identities | A fixture cannot prove real GitHub/Codex ownership on separate prepared computers | Alias-only attestation, attempt timing, governed actions, and public result |
| Manual copy/paste baseline | Automation would contaminate the manual coordination count | Screen recording reference, handoff count, elapsed time, reviewer/publication trail |
| Clean judge reproduction | Existing developer state cannot prove README-only onboarding | New account/browser timing, all blocks/retries, first verified public result |
| Devpost final boundary | Legal attestation and final submit are owner-only | Explicit unchecked owner checkpoint; no automation credential/action |

## Validation Sign-Off

- [x] Wave 0 contract, rubric, validator, fixtures, and focused negative cases exist.
- [x] Ten WeDig runs and three separate manual arms are structurally distinct.
- [x] Permission and forgery adversarial gates are explicit.
- [ ] Frozen release binding has been issued from completed Phase 5 evidence.
- [ ] All 10 WeDig dossiers and 3 baseline arms validate with complete denominators.
- [ ] Clean-judge reproduction and submission consistency gates pass.
- [ ] `nyquist_compliant: true` is set only after automated and human backstops complete.

**Approval:** pending live execution

