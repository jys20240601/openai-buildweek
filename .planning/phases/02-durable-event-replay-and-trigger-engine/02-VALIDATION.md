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

**Canonical contract scope:** requirements `EVNT-01` through `EVNT-07` and decisions `D-01` through `D-18` from `02-CONTEXT.md`. No `D-19+` decision exists for Phase 2.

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
- **After every plan wave:** Run that plan row's focused non-watch command below.
- **Before verification:** Run `npm run test:phase2 && npm run test:phase1 && npm run build`.
- **Max task/wave feedback latency:** 60 seconds; the ~240-second aggregate is release-gate only.

## Per-Task Verification Map

| Slice | Wave | Requirements | Threat refs | Secure behavior | Automated command | File exists | Status |
|---|---:|---|---|---|---|---|---|
| Message event/receipt foundation | 1 | EVNT-01, EVNT-04 | T2-EVT-01..04 | One message/effect/event/receipt transaction; no presence change | `npm run test:phase2-events -- --grep "message|event range|receipt|scope"` | Wave 0 | pending |
| Account/room bootstrap receipts | 2 | EVNT-04 | T2-BOOT-01..03 | Lost room/join/launch response replays one identity/authority | `npm run test:phase2-events -- --grep "room create|join retry|launch exchange|account scope"` | Wave 0 | pending |
| Membership/credential governance | 3 | EVNT-01, EVNT-04 | T2-GOV-01..03 | One governance effect/event/receipt; no presence change/secret persistence | `npm run test:phase2-events -- --grep "membership receipt|credential receipt|credential recovery"` | Wave 0 | pending |
| Chat/explicit heartbeat parity | 4 | EVNT-01, EVNT-04 | T2-CHAT-01..02 | Message never mutates presence; explicit heartbeat alone may | `npm run test:phase2-events -- --grep "message parity|explicit heartbeat|MCP receipt"` | Wave 0 | pending |
| Read-path purity | 5 | EVNT-04 | T2-READ-01..02 | Repeated GET/download leaves database and presence unchanged | `npm run test:phase2-events -- --grep "read purity|implicit heartbeat"` | Wave 0 | pending |
| Collaboration write receipts | 6 | EVNT-01, EVNT-04 | T2-WRT-01..03 | Tasks/mentions/artifacts/reviews commit intended effect/event/receipt only | `npm run test:phase2-events -- --grep "task receipt|artifact fingerprint|write parity"` | Wave 0 | pending |
| Replay/ack/repair/SSE | 7 | EVNT-01, EVNT-06 | T2-RPL-01..03 | Authorized contiguous replay or explicit canonical repair | `npm run test:phase2-events -- --grep "replay|cursor|ack|repair|SSE"` | Wave 0 | pending |
| Claim/rekey REST core | 8 | EVNT-03, EVNT-04 | T2-RUN-01..05 | One claimant fence and one recoverable active hash-only authority | `npm run test:phase2-events -- --grep "REST claim|rekey|lost response|fence"` | Wave 0 | pending |
| Ten-state lifecycle/MCP | 9 | EVNT-03, EVNT-04, EVNT-07 | T2-RUN2-01..04 | Current fence alone transitions; projections and transports agree | `npm run test:phase2-events -- --grep "run transition|ten states|host projection|run MCP"` | Wave 0 | pending |
| Wakeup routing/budgets retrofit | 10 | EVNT-02, EVNT-05 | T2-RTE-01..04 | Prior eligible mutations atomically gain typed wakeups; every budget stops once | `npm run test:phase2-events -- --grep "routing|target|budget|causation"` | Wave 0 | pending |
| Replay/run-state UI | 11 | EVNT-06, EVNT-07 | T2-UI-01..03 | No secret diagnostics; UI/office match server lease facts | `npm run test:phase2-ui` | Wave 0 | pending |
| Held-out release closure | 12 | EVNT-01..07 | all | Migration/restart/race/privacy/parity backstops and aggregate CI | `npm run test:phase2 && npm run test:phase1 && npm run build` | Wave 0 | pending |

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
- [ ] Each task/wave focused command remains below 60 seconds; full aggregate is release-gate only.
- [ ] Validation and checker scope references only decisions D-01 through D-18.
- [ ] `nyquist_compliant: true` after execution validation.

**Approval:** pending execution
