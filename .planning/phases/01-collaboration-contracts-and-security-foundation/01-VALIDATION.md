---
phase: 1
slug: collaboration-contracts-and-security-foundation
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-07-20
---

# Phase 1 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Installed Playwright runner for request/domain/browser contracts; Node.js 22 `node:sqlite` fixture script |
| **Config file** | Existing `playwright.config.ts`; no package install or second runner |
| **Quick run command** | `npm run typecheck && npm run test:phase1-governance` (replace suffix with the active plan suite) |
| **Full suite command** | `npm run typecheck && npm run build && npm run test:phase1 && npm run test:e2e` |
| **Runtime target** | Node.js 22; one worker for deterministic SQLite races |

## Sampling Rate

- **After every task commit:** Run `npm run typecheck` plus the active plan's focused Playwright request/domain/browser spec.
- **After every plan wave:** Run all completed `test:phase1-*` scripts; request/domain specs use one worker.
- **Before `$gsd-verify-work`:** The full suite must be green on Node.js 22.
- Tests run without watch mode and preserve Playwright traces/screenshots on failure.

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 01-01-02/03 | 01-01 | 1 | GOV-01, GOV-02, GOV-04, GOV-05 | T-01-01..04 | Pending/removed principals deny; assignment rechecks; REST/MCP parity; content is not authority. | request/domain | `npm run test:phase1-governance` | W0 Task 01-01-01 | pending |
| 01-02-02 | 01-02 | 2 | GOV-03 | T-02-01..02 | Credential classes expire and revoke independently without multi-session rotation. | request/domain | `npm run test:phase1-credentials-audit -- --grep "credential|session|expiry|scope|revoke"` | W0 Task 01-02-01 | pending |
| 01-02-03 | 01-02 | 2 | GOV-06 | T-02-02..04 | Audit events are append-only, host-scoped, correlated, and secret-redacted. | request/domain | `npm run test:phase1-credentials-audit` | W0 Task 01-02-01 | pending |
| 01-03-02 | 01-03 | 3 | WORK-02 | T-03-01..02 | Illegal transitions, stale versions, invalid owners, and unmet dependencies fail atomically. | request/domain | `npm run test:phase1-workflow -- --grep "task|transition|version"` | W0 Task 01-03-01 | pending |
| 01-03-03 | 01-03 | 3 | WORK-06, WORK-07 | T-03-03..04 | Exact projection agrees across transports and completion waits for every gate. | request/domain | `npm run test:phase1-workflow` | W0 Task 01-03-01 | pending |
| 01-04-02/03 | 01-04 | 4 | GOV-01, GOV-03, GOV-06, WORK-02 | T-04-01..04 | Live-room protected states, session targeting, audit, and legal task controls match server authority. | browser | `npm run test:phase1-live-room-ui` | W0 Task 01-04-01 | pending |
| 01-05-02/03 | 01-05 | 5 | WORK-06, WORK-07 | T-05-01..04 | Five surfaces render one projection and never restore local completion authority. | browser | `npm run test:phase1-cross-surface` | W0 Task 01-05-01 | pending |
| 01-06-01/02 | 01-06 | 6 | GOV-01, GOV-03, GOV-06, WORK-02, WORK-06, WORK-07 | T-06-01..03 | Responsive/fullscreen/empty/loading/error/overflow/long-text contracts remain safe and usable. | browser/visual | `npm run test:phase1-ui-states` | tests/phase1-ui-states.spec.ts | pending |

## Wave 0 Requirements

- [ ] `scripts/phase1-db-fixtures.cjs` — empty/legacy/rerun/two-connection SQLite fixtures using Node.js 22 built-ins.
- [ ] `tests/phase1-governance.spec.ts` — shared membership, policy, REST/MCP, replay, and race corpus.
- [ ] `tests/phase1-credentials-audit.spec.ts` — multi-session, revocation, expiry, audit, and redaction corpus.
- [ ] `tests/phase1-workflow-projection.spec.ts` — transition and canonical completion corpus.
- [ ] `tests/phase1-live-room-ui.spec.ts`, `tests/phase1-cross-surface.spec.ts`, `tests/phase1-ui-states.spec.ts` — browser contracts.
- [ ] `package.json` — non-watch focused scripts plus aggregate `test:phase1`; no new dependency.

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Real GitHub session revocation across two computers | GOV-03 | CI test authentication does not validate the complete GitHub/Cloudflare cookie boundary. | Use the configured 2080Ti and 5080 accounts, open multiple sessions, revoke one, confirm only that session fails and no token appears in logs/UI. |
| Human comprehension of consistent completion state | WORK-06, WORK-07 | Cross-surface wording and user understanding require deployed observation. | Complete the governed workflow, open board/post/room/Results/My Page on both computers, and confirm state and progress agree. |

## Validation Sign-Off

- [ ] All tasks have automated verification or create their focused test in the first task.
- [ ] No three consecutive tasks lack automated feedback.
- [ ] Wave 0 creates every missing test reference above.
- [ ] Commands use no watch-mode flags and no unreviewed package install.
- [ ] Full suite passes on Node.js 22 and the production build completes.
- [ ] `nyquist_compliant: true` and `wave_0_complete: true` are set only after validation artifacts pass.

**Approval:** pending execution
