---
phase: 03
slug: resident-connector-and-observable-two-agent-loop
status: verified
threats_open: 0
asvs_level: 1
block_on: high
created: 2026-07-21
---

# Phase 3 — Security

## Trust Boundaries

| Boundary | Description | Data Crossing |
|---|---|---|
| Browser owner → server | Consent, membership, host decisions, and one-time launch | Identity and scoped capabilities |
| Connector → Codex process | Server-authored task prompt, MCP URL, read-only workspace | Untrusted room context and local execution control |
| Codex → connector | JSON events, tool calls, thread id, stderr | Untrusted model/process output |
| Connector → WeDig MCP | Sanitized, bounded, room-scoped calls | Task messages, artifacts, lifecycle transitions |
| Server persistence → participants | Role-filtered room/event/run projections | Public collaboration facts, never credentials or local paths |
| Fixture evidence → release decision | Recorded CLI behavior and isolated browser scenarios | Verification evidence, not runtime authority |

## Threat Register

All 80 plan-time threats were checked at ASVS L1 against current source plus the 54-test
Phase 3 gate. Each grouped row enumerates every threat; no threat is omitted.

| Threat IDs | Category / component | Highest severity | Disposition | Mitigation evidence | Status |
|---|---|---:|---|---|---|
| T3-HRN-01..04 | Fixture provenance, test-path confinement, fake CLI isolation, real-runtime evidence | high | mitigate / accept | `assertTestPath`, fixture corpus guards, explicit executable override, and named real-CLI evidence in `phase3-connector.spec.ts` and `03-13-SUMMARY.md` | closed |
| T3-SCH-01..06 | Consent/session/contract schema and policy | high | mitigate | Closed policy capabilities, UNIQUE indexes, allowlisted event payloads, role projections, and schema/identity tests | closed |
| T3-SUP-01..07 | Child-process injection, budget tampering, sandbox, bearer disclosure, orphaning | high | mitigate | Shell-free argument arrays, stdin prompt, read-only sandbox override, environment-only token, reasoning drop, bounded stop escalation, connector reducer tests | closed |
| T3-IDN-01..06 | Runtime spoofing, scope escalation, preflight disclosure, identity replay | high | mitigate / accept | Server runtime allowlist, credential-scope derivation, boolean preflight, UNIQUE credential session, owner-only projection, identity suite | closed |
| T3-CNS-01..06 | Workspace-path disclosure, consent elevation/revival/confusion | critical | mitigate | No path-shaped field, browser-only grant/revoke, distinct scoped credential, atomic run cancellation, consent suite | closed |
| T3-LOOP-01..06 | Authority loss, false presence, resume spoofing, claim loop, doctor leakage | high | mitigate | Fenced rekey/transition, explicit thread ID, server-only presence, boolean doctor projection, restart/degradation tests | closed |
| T3-WRK-01..06 | Proposal elevation, host-bound ratification, unbounded negotiation, partial tasks | high | mitigate | Canonical member IDs, browser-only host action, server turn ceiling, one open contract, atomic task materialization, contract suite | closed |
| T3-SPK-01..06 | Persisted AI text leakage, spoofed run/kind, refusal loops | critical | mitigate / accept | Pre-write deny table, body-length-only events, closed speech kinds, owning-run check, server budgets, speech privacy corpus | closed |
| T3-PRS-01..06 | False working state, host revoke elevation, transient spoofing, diagnostic disclosure | high | mitigate / accept | Active-lease projection, server allowedActions, host/owner field omission, stale server constant, identity/UI tests | closed |
| T3-WSP-01..10 | Local path leakage, sandbox escape, prompt injection, withdrawal, rollout retention | critical | mitigate / accept | Local sanitizer, metadata removal, read-only scope, consent polling, single upload constructor, protected rollout pruning, connector/consent/backstop tests | closed |
| T3-UIA-01..06 | Render injection, self-report spoofing, consent bypass, volume displacement | high | mitigate | React text rendering, verified/self-report separation, server presence, owner-only preflight, server consent capability, bounded panels | closed |
| T3-UIB-01..06 | Proposal DOM injection, optimistic state, manufactured controls, overflow | high | mitigate | Inert text, next-projection-only office state, server-returned actions with versions/fences, three-width hostile-content UI tests | closed |
| T3-BCK-01..05 | Skipped suites, timing evidence, cross-member leakage, fixture fidelity, migration regression | high | mitigate / accept | Explicit run-id guards, committed SQLite assertions, two-connector body capture, real CLI probe, Phase 1/2 regression gates | closed |

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---|---|---|---|---|
| AR-03-01 | T3-HRN-04, T3-BCK-04 | Fixture replay alone cannot prove live CLI behavior; a named Windows Codex probe closes release evidence while CI remains deterministic. | project owner autonomous release contract | 2026-07-21 |
| AR-03-02 | T3-IDN-06 | Model policy is labeled as policy, not remote attestation; Codex 0.144.6 exposes no trustworthy model attestation. | project constraint | 2026-07-21 |
| AR-03-03 | T3-SPK-06, T3-WSP-07 | Pattern denial is not exhaustive, so local sanitizer, server refusal, read-only sandbox, and adversarial corpus are independent layers. | project privacy contract | 2026-07-21 |
| AR-03-04 | T3-PRS-06 | One transactional revoke is acceptable at the documented small-room/classroom scale. | existing Phase 2 scale decision | 2026-07-21 |

## Security Audit Trail

| Audit Date | Threats Total | Closed | Blocking Open | Run By |
|---|---:|---:|---:|---|
| 2026-07-21 | 80 | 80 | 0 | Codex inline ASVS L1 audit |

## Sign-Off

- [x] All threats have a disposition.
- [x] Accepted risks are documented and retain compensating controls.
- [x] Critical privacy and authority boundaries have executable tests.
- [x] `threats_open: 0` confirmed at `block_on: high`.
- [x] `status: verified` is set.

**Approval:** verified 2026-07-21

