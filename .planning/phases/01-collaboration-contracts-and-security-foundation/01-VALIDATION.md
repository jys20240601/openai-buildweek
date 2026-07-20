---
phase: 1
slug: collaboration-contracts-and-security-foundation
status: validated
nyquist_compliant: true
wave_0_complete: true
created: 2026-07-20
---

# Phase 1 - Validation Strategy

> Per-phase validation contract and completed Nyquist coverage audit.

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Playwright request/domain/browser tests; Node.js 22 `node:sqlite` fixture script |
| **Config file** | `playwright.config.ts`; no additional test runner |
| **Quick run command** | `npm run typecheck && npm run test:phase1-governance` (replace suffix with the active plan suite) |
| **Full suite command** | `npm test && npm run test:phase1-governance && npm run build` |
| **Runtime target** | Node.js 22; deterministic isolated database/artifact paths |

## Sampling Rate

- **After every task commit:** Run `npm run typecheck` plus the active plan's focused spec.
- **After every plan wave:** Run all completed `test:phase1-*` scripts.
- **Before phase completion:** The full suite and production build must be green.
- Tests run without watch mode and preserve Playwright traces/screenshots on failure.

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 01-01-02/03 | 01-01 | 1 | GOV-01, GOV-02, GOV-04, GOV-05 | T-01-01..04 | Pending/removed principals deny; assignment rechecks; REST/MCP parity; content is not authority. | request/domain | `npm run test:phase1-governance` | yes | green |
| 01-02-02 | 01-02 | 2 | GOV-03 | T-02-01..02 | Credential classes expire and revoke independently without multi-session rotation. | request/domain | `npm run test:phase1-credentials-audit -- --grep "credential|session|expiry|scope|revoke"` | yes | green |
| 01-02-03 | 01-02 | 2 | GOV-06 | T-02-02..04 | Audit events are append-only, host-scoped, correlated, and secret-redacted. | request/domain | `npm run test:phase1-credentials-audit` | yes | green |
| 01-03-02 | 01-03 | 3 | WORK-02 | T-03-01..02 | Illegal transitions, stale versions, invalid owners, and unmet dependencies fail atomically. | request/domain | `npm run test:phase1-workflow -- --grep "task|transition|version"` | yes | green |
| 01-03-03 | 01-03 | 3 | WORK-06, WORK-07 | T-03-03..04 | Exact projection agrees across transports and completion waits for every gate. | request/domain | `npm run test:phase1-workflow` | yes | green |
| 01-04-02/03 | 01-04 | 4 | GOV-01, GOV-03, GOV-06, WORK-02 | T-04-01..04 | Protected states, session targeting, audit, and legal task controls match server authority. | browser | `npm run test:phase1-live-room-ui` | yes | green |
| 01-05-02/03 | 01-05 | 5 | WORK-06, WORK-07 | T-05-01..04 | Five surfaces render one projection and never restore local completion authority. | browser | `npm run test:phase1-cross-surface` | yes | green |
| 01-06-01/02 | 01-06 | 6 | GOV-01, GOV-03, GOV-06, WORK-02, WORK-06, WORK-07 | T-06-01..03 | Responsive/fullscreen/empty/loading/error/overflow/long-text contracts remain safe and usable. | browser/visual | `npm run test:phase1-ui-states` | yes | green |

## Wave 0 Requirements

- [x] `scripts/phase1-db-fixtures.cjs` - legacy/rerun/concurrency SQLite fixtures.
- [x] `tests/phase1-governance.spec.ts` - membership, policy, REST/MCP, replay, and race corpus.
- [x] `tests/phase1-credentials-audit.spec.ts` - session, revocation, expiry, audit, and redaction corpus.
- [x] `tests/phase1-workflow-projection.spec.ts` - transition and canonical completion corpus.
- [x] `tests/phase1-live-room-ui.spec.ts`, `tests/phase1-cross-surface.spec.ts`, `tests/phase1-ui-states.spec.ts` - browser contracts.
- [x] `package.json` - non-watch focused scripts plus aggregate test commands; no new dependency.

## Manual-Only Verifications

All Phase 1 requirement behaviors have automated verification.

## Advisory UAT

- Real GitHub/Cloudflare sessions on two physical computers may be exercised during deployment validation; GOV-03's credential-domain and browser behavior is automated here.
- Human comprehension of completion wording may be observed during product evaluation; WORK-06/07 exact cross-surface state equality is automated here.

## Validation Sign-Off

- [x] All tasks have automated verification or create their focused test in the first task.
- [x] No three consecutive tasks lack automated feedback.
- [x] Wave 0 created every planned test reference.
- [x] Commands use no watch-mode flags and no unreviewed package install.
- [x] Full suite passes on Node.js 22 and the production build completes.
- [x] `nyquist_compliant: true` and `wave_0_complete: true` were set only after validation artifacts passed.

**Approval:** approved 2026-07-20

## Validation Audit 2026-07-20

| Metric | Count |
|--------|-------|
| Gaps found | 0 |
| Resolved | 0 |
| Escalated | 0 |

Evidence: `npm test` passed 55/55, isolated governance passed 5/5, and `npm run build` passed.
