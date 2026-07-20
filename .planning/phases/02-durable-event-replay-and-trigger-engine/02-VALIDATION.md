---
phase: 02
slug: durable-event-replay-and-trigger-engine
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-07-20
---

# Phase 2 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

## Test Infrastructure

| Property | Value |
|---|---|
| **Framework** | Playwright 1.61 + Node.js 22 `node:test`/fixture assertions |
| **Config file** | `playwright.config.ts` |
| **Quick run command** | `npm run typecheck` |
| **Full suite command** | `npm run test:phase2 && npm run test:phase1 && npm run build` |
| **Estimated runtime** | ~240 seconds |

## Sampling Rate

- **After every task commit:** Run the narrow named Phase 2 spec or `npm run typecheck`.
- **After every plan wave:** Run `npm run test:phase2`.
- **Before verification:** Run `npm run test:phase2 && npm run test:phase1 && npm run build`.
- **Max feedback latency:** 240 seconds.

## Per-Task Verification Map

| Slice | Wave | Requirements | Threat refs | Secure behavior | Automated command | File exists | Status |
|---|---:|---|---|---|---|---|---|
| Event envelope + atomic append | 1 | EVNT-01, EVNT-02, EVNT-04 | T2-EVT-01..04 | No partial effect/event/wakeup; payload allowlist | `npm run test:phase2-events -- --grep "event|atomic|receipt"` | Wave 0 | pending |
| Replay + acknowledgement + repair | 2 | EVNT-01, EVNT-06 | T2-RPL-01..03 | Authorized contiguous replay or explicit repair | `npm run test:phase2-events -- --grep "replay|cursor|repair"` | Wave 0 | pending |
| Wakeup + fenced runs | 3 | EVNT-02, EVNT-03, EVNT-04, EVNT-07 | T2-RUN-01..05 | Only current authorized fence mutates/completes | `npm run test:phase2-events -- --grep "wakeup|lease|fence|run"` | Wave 0 | pending |
| Routing + causal budgets | 4 | EVNT-02, EVNT-05 | T2-RTE-01..04 | Self-events excluded; each budget terminates once | `npm run test:phase2-events -- --grep "routing|budget|causation"` | Wave 0 | pending |
| Browser replay + host run UI | 5 | EVNT-06, EVNT-07 | T2-UI-01..03 | No secret diagnostics; UI matches server facts | `npm run test:phase2-ui` | Wave 0 | pending |
| Concurrency/restart/backstop closure | 6 | EVNT-01..07 | all | Restart, race, responsive, REST/MCP parity | `npm run test:phase2 && npm run test:phase1 && npm run build` | Wave 0 | pending |

## Wave 0 Requirements

- [ ] `scripts/phase2-db-fixtures.cjs` — guarded legacy/restart fixture and isolated database paths.
- [ ] `tests/phase2-events.spec.ts` — API/domain concurrency, replay, fence, routing, and budget coverage.
- [ ] `tests/phase2-ui.spec.ts` — host/participant replay and run-state UI coverage.
- [ ] `package.json` — `test:phase2-events`, `test:phase2-ui`, and `test:phase2` scripts.

## Manual-Only Verifications

All Phase 2 requirement behaviors have automated verification. Real two-computer Codex execution is Phase 3 scope.

## Validation Sign-Off

- [ ] Every task has an automated verify command or an explicit Wave 0 dependency.
- [ ] No three consecutive tasks lack automated verification.
- [ ] Wave 0 creates every missing test reference.
- [ ] No watch-mode flags.
- [ ] Feedback latency remains below 240 seconds.
- [ ] `nyquist_compliant: true` after execution validation.

**Approval:** pending execution
