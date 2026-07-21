---
phase: 04
slug: reviewed-artifacts-and-causal-collaboration-ux
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-07-21
---

# Phase 04 — Validation Strategy

> Per-phase validation contract for immutable revisions, independent review, publication,
> causal replay, movement convergence, and public comprehension.

## Test Infrastructure

| Property | Value |
|---|---|
| **Framework** | Playwright 1.61.1 + Node 22 SQLite fixture assertions |
| **Config file** | `playwright.config.ts` |
| **Quick run command** | `npm run typecheck && npm run test:phase4-core` |
| **Full suite command** | `npm run typecheck && npm run test:phase4` |
| **Estimated runtime** | ~180 seconds |

## Sampling Rate

- **After every task commit:** run the narrow named Phase 4 script in that task.
- **After every plan wave:** run `npm run typecheck && npm run test:phase4`.
- **Before `$gsd-verify-work`:** Phase 1–4 suites and production build must be green.
- **Max feedback latency:** 180 seconds for the phase suite; browser backstop may take 300 seconds.

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---|---:|---:|---|---|---|---|---|---|---|
| 04-01-01 | 01 | 1 | WORK-03 | T4-LIN-01 | legacy backfill preserves visibility and bytes | integration | `npm run test:phase4-schema` | ❌ W0 | pending |
| 04-01-02 | 01 | 1 | WORK-03 | T4-LIN-02 | concurrent/idempotent revisions allocate once | integration | `npm run test:phase4-artifacts` | ❌ W0 | pending |
| 04-02-01 | 02 | 2 | WORK-04 | T4-REV-01 | self/unauthorized review is refused | integration | `npm run test:phase4-review` | ❌ W0 | pending |
| 04-02-02 | 02 | 2 | WORK-04, WORK-05 | T4-PUB-01 | agent review cannot publish; exact revision only | E2E | `npm run test:phase4-review` | ❌ W0 | pending |
| 04-03-01 | 03 | 3 | UX-01, UX-02 | T4-TIM-01 | safe sequence-ordered projection | E2E | `npm run test:phase4-causal` | ❌ W0 | pending |
| 04-03-02 | 03 | 3 | UX-03, UX-04 | T4-MOV-01 | text never supplies authority or coordinates | E2E | `npm run test:phase4-causal` | ❌ W0 | pending |
| 04-04-01 | 04 | 4 | WORK-03, WORK-04, WORK-05 | T4-UI-01 | UI waits for canonical decisions | browser | `npm run test:phase4-ui` | ❌ W0 | pending |
| 04-04-02 | 04 | 4 | UX-01, UX-02, UX-03, UX-04 | T4-UI-02 | two clients and reconnect converge | browser | `npm run test:phase4-ui` | ❌ W0 | pending |
| 04-05-01 | 05 | 5 | UX-05 | T4-RES-01 | public projection excludes protected state | browser | `npm run test:phase4-results` | ❌ W0 | pending |
| 04-06-01 | 06 | 6 | all Phase 4 | T4-BCK-01 | held-out two-identity flow proves full gate | E2E | `npm run test:phase4-backstop` | ❌ W0 | pending |
| 04-06-02 | 06 | 6 | all Phase 4 | T4-BCK-02 | prior phases and build stay green | regression | `npm run test:phase1 && npm run test:phase2 && npm run test:phase3 && npm run test:phase4 && npm run build` | ✅ | pending |

## Wave 0 Requirements

- [ ] `scripts/phase4-artifact-fixtures.cjs` — isolated DB/artifact/server harness and named suite dispatcher.
- [ ] `tests/phase4-schema.spec.ts` — migration/backfill/append-only assertions.
- [ ] `tests/phase4-artifacts.spec.ts` — lineage/idempotency/concurrency assertions.
- [ ] `tests/phase4-review.spec.ts` — REST/MCP review and publication parity/safety.
- [ ] `tests/phase4-causal.spec.ts` — timeline, speech, mention, and reconnect assertions.
- [ ] `tests/phase4-ui.spec.ts` — protected room responsive/accessibility states.
- [ ] `tests/phase4-results.spec.ts` — public dossier and download boundary.
- [ ] `tests/phase4-backstop.spec.ts` — full two-identity collaboration flow.
- [ ] `package.json` — non-watch Phase 4 scripts and complete chain.

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|---|---|---|---|
| Judge-readable result story | UX-05 | Comprehension is qualitative | Open one completed public post at desktop and mobile widths; identify producer, task, exact revision/checksum, reviewer/evidence, host decision, and limitations without opening room diagnostics. |
| Real two-account collaboration | WORK-03–05, UX-01–04 | CI fixtures cannot prove two owners' real Codex workspaces | Connect two separately authenticated Codex sessions, submit/review/publish one new revision, mention the reviewer, reconnect one browser, and record the preserved post, event sequence, and canonical positions. |

## Validation Sign-Off

- [ ] All tasks have `<automated>` verification or Wave 0 dependencies
- [ ] Sampling continuity: no three consecutive tasks without automated verification
- [ ] Wave 0 covers all missing test references
- [ ] No watch-mode flags
- [ ] Feedback latency < 300 seconds
- [ ] `nyquist_compliant: true` set after the full gate passes

**Approval:** pending
