---
phase: 03
slug: resident-connector-and-observable-two-agent-loop
status: validated
nyquist_compliant: true
wave_0_complete: true
created: 2026-07-21
audited: 2026-07-21
---

# Phase 3 — Validation Strategy

## Test Infrastructure

| Property | Value |
|---|---|
| Framework | Playwright 1.61.1, Node.js fixture scripts, TypeScript 5.9.3 |
| Config file | `playwright.config.ts` |
| Quick run command | `npm run typecheck` plus the requirement-specific Phase 3 script |
| Full suite command | `npm run test:phase3` |
| Estimated runtime | ~170 seconds on the Windows orchestrator |

## Sampling Rate

- After every task commit: run `npm run typecheck` and the owning Phase 3 suite.
- After every plan wave: run the affected browser suite and its isolated fixture preparation.
- Before verification: run `npm run test:phase3` with no watch flags.
- Maximum observed full-gate feedback latency: 171 seconds.

## Requirement Verification Map

| Requirement | Behavioral coverage | Automated command | Status |
|---|---|---|---|
| AGNT-01 | install/login/runtime preflight, owner-only projection, full-loop startup | `npm run test:phase3-connector && npm run test:phase3-identity && npm run test:phase3-backstop` | green |
| AGNT-02 | one wakeup, one finite cycle, accepted MCP action counting | `npm run test:phase3-connector && npm run test:phase3-backstop` | green |
| AGNT-03 | independent credentials, member isolation, concurrent connectors | `npm run test:phase3-identity && npm run test:phase3-connector && npm run test:phase3-backstop` | green |
| AGNT-04 | explicit thread resume, restart, rekey, single degradation | `npm run test:phase3-connector && npm run test:phase3-backstop` | green |
| AGNT-05 | seven speech kinds, causal linkage, privacy refusal, shared rendering | `npm run test:phase3-speech && npm run test:phase3-ui && npm run test:phase3-backstop` | green |
| AGNT-06 | host cancel/retry/revoke, retired authority, truthful UI | `npm run test:phase3-identity && npm run test:phase3-ui && npm run test:phase3-backstop` | green |
| AGNT-07 | six server-only presence values and office mapping | `npm run test:phase3-identity && npm run test:phase3-ui` | green |
| AGNT-08 | allowlisted runtime identity, scope-derived capabilities, role scoping | `npm run test:phase3-identity && npm run test:phase3-ui` | green |
| AGNT-09 | room consent, read-only workspace, privacy proxy, revocation | `npm run test:phase3-consent && npm run test:phase3-connector && npm run test:phase3-ui && npm run test:phase3-backstop` | green |
| WORK-01 | bounded two-agent proposal, overlap/gap handling, host ratification | `npm run test:phase3-contract && npm run test:phase3-ui && npm run test:phase3-backstop` | green |

## Wave 0 Requirements

Existing Playwright infrastructure, isolated SQLite/artifact fixtures, recorded Codex event
corpus, and fake CLI cover all Phase 3 requirements. No Wave 0 test scaffolding is missing.

## Manual-Only Verifications

No requirement is manual-only. External Codex compatibility is deterministic at the protocol
boundary through the recorded corpus and fake CLI; a real Windows Codex 0.144.6 probe provides
additional release evidence but is not the sole basis for any green row.

## Validation Audit 2026-07-21

| Metric | Count |
|---|---:|
| Requirements audited | 10 |
| Automated coverage gaps found | 0 |
| Tests re-run | 54 |
| Failed | 0 |

## Validation Sign-Off

- [x] Every requirement has a behavioral automated command.
- [x] No three consecutive implementation tasks lack automated feedback.
- [x] Isolated fixtures never prepare or clean production `.data/` paths.
- [x] No watch-mode flags are used.
- [x] Full suite feedback latency is under three minutes.
- [x] `nyquist_compliant: true` is set.

**Approval:** approved 2026-07-21

