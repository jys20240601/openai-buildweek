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

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest + V8 coverage for store/API contracts; Playwright for browser E2E |
| **Config file** | `vitest.config.ts` — Wave 0 creates; `playwright.config.ts` exists |
| **Quick run command** | `npm run typecheck && npm run test:unit -- --run && npm run test:api -- --run` |
| **Full suite command** | `npm run typecheck && npm run build && npm run test:unit && npm run test:api && npm run test:e2e` |
| **Estimated runtime** | quick <30 seconds; full <5 minutes on the mini-PC target |

---

## Sampling Rate

- **After every task commit:** Run the task's focused Vitest file plus `npm run typecheck`.
- **After every plan wave:** Run `npm run test:unit && npm run test:api` plus the focused Playwright specs named by that plan.
- **Before `$gsd-verify-work`:** The full suite must be green on Node.js 22.
- **Max feedback latency:** 30 seconds per task; 5 minutes per wave.

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| TBD-GOV-01 | TBD | TBD | GOV-01 | T1-AUTHZ | Pending/rejected principals cannot read or mutate protected room state. | unit/API | `npm run test:api -- --run -t "membership authorization"` | W0 | pending |
| TBD-GOV-02 | TBD | TBD | GOV-02 | T1-AUTHZ | Only approved active members can be assigned; removal wins assignment races. | unit/API | `npm run test:unit -- --run -t "approved assignee"` | W0 | pending |
| TBD-GOV-03 | TBD | TBD | GOV-03 | T2-TOKEN | Credential classes expire and revoke independently without multi-tab rotation. | unit/API | `npm run test:unit -- --run -t "credential lifecycle"` | W0 | pending |
| TBD-GOV-04 | TBD | TBD | GOV-04 | Equivalent REST and MCP calls return equivalent allow/deny outcome classes. | API | `npm run test:api -- --run -t "REST MCP parity"` | W0 | pending |
| TBD-GOV-05 | TBD | TBD | GOV-05 | Untrusted content cannot alter the server-derived principal, scope, or policy input. | unit/API | `npm run test:api -- --run -t "untrusted content"` | W0 | pending |
| TBD-GOV-06 | TBD | TBD | GOV-06 | Audit events are append-only, host-scoped, correlated, and secret-redacted. | unit/API | `npm run test:unit -- --run -t "audit event"` | W0 | pending |
| TBD-WORK-02 | TBD | TBD | WORK-02 | Illegal task transitions, stale versions, invalid owners, and unmet dependencies fail atomically. | unit/API | `npm run test:unit -- --run -t "task transition"` | W0 | pending |
| TBD-WORK-06 | TBD | TBD | WORK-06 | All five UI surfaces render the same canonical progress and completion projection. | E2E | `npx playwright test tests/results-tab.spec.ts tests/my-page.spec.ts --workers=1` | existing/extend | pending |
| TBD-WORK-07 | TBD | TBD | WORK-07 | Completion stays unavailable until every required task/artifact/review/publication gate passes. | unit/E2E | `npm run test:unit -- --run -t "completion gate"` | W0 | pending |

*Planner replaces `TBD-*` rows with final task IDs after PLAN.md creation.*

---

## Wave 0 Requirements

- [ ] `vitest.config.ts` — Node test environment, V8 coverage, deterministic timeout, and isolated test patterns.
- [ ] `tests/unit/test-db.ts` — temporary file-backed SQLite and artifact-directory fixture with cleanup.
- [ ] `tests/unit/legacy-schema.ts` — representative pre-Phase-1 schema for migration tests.
- [ ] `tests/unit/policy-matrix.test.ts` — shared actor/credential/membership/state/action corpus.
- [ ] `tests/api/transport-parity.test.ts` — REST/MCP adapter parity harness over the same policy cases.
- [ ] `package.json` — non-watch `test:unit` and `test:api` scripts.
- [ ] Extend `tests/session-recovery.spec.ts` for independent concurrent room sessions.
- [ ] Extend Results/My Page E2E coverage for canonical task-to-completion transitions.

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Real GitHub account/session revocation across two computers | GOV-03 | CI uses test authentication and cannot validate the complete GitHub/Cloudflare cookie boundary. | Connect two accounts, open two sessions for one member, revoke one session, confirm only that session fails and no token appears in logs/UI. |
| Human comprehension of consistent completion state | WORK-06, WORK-07 | Cross-surface wording and user understanding need observation in the deployed interface. | Complete the governed workflow, open board/post/room/Results/My Page on both computers, and confirm state and progress agree. |

---

## Validation Sign-Off

- [ ] All tasks have automated verification or an explicit Wave 0 dependency.
- [ ] No three consecutive tasks lack automated feedback.
- [ ] Wave 0 covers every missing test reference above.
- [ ] Commands use no watch-mode flags.
- [ ] Quick feedback latency remains below 30 seconds.
- [ ] Full suite passes on Node.js 22 and the production build completes.
- [ ] `nyquist_compliant: true` and `wave_0_complete: true` are set after validation artifacts pass.

**Approval:** pending
