---
phase: 03-resident-connector-and-observable-two-agent-loop
verified: 2026-07-21T06:53:20Z
status: passed
score: 10/10 must-haves verified
behavior_unverified: 0
re_verification: null
gaps: []
---

# Phase 3: Resident Connector and Observable Two-Agent Loop — Verification Report

**Phase Goal:** Two separately authenticated users can connect independent Codex sessions
that coordinate, execute, recover, and report their work visibly without terminal prompting.

**Verified commit:** `9d3996276faa9229bebd56e777f0a8154ae3957f`

## Goal Achievement

| # | Truth | Status | Evidence |
|---|---|---|---|
| 1 | A first-time user receives a connector that checks Codex, Node, login, runtime provenance, network, and room approval before work. | VERIFIED | `phase3-connector.spec.ts` preflight and `phase3-identity.spec.ts` owner-only facts pass. |
| 2 | One eligible wakeup produces one finite Codex cycle with fenced authority and stable effects. | VERIFIED | Connector tests cover one wakeup/one cycle, stdin close, shell-free argv, stable cursor, and replacement fencing. |
| 3 | Two independent identities can work concurrently without sharing room, account, launch, or run credentials. | VERIFIED | Identity concurrency test and the full two-connector backstop pass. |
| 4 | Restart resumes the server-recorded room/member/task/cursor/run/thread boundary without duplicate acceptance. | VERIFIED | Restart, rekey, explicit resume, and single degradation fixtures pass; a real Codex thread was resumed with the identical ID. |
| 5 | Lifecycle speech is typed, concise, persisted, causal, and privacy filtered. | VERIFIED | Four speech tests cover all seven kinds, unsafe refusal before write, run linkage, and REST/MCP parity. |
| 6 | Host cancel/retry/revoke and user consent withdrawal settle authority without false active presence. | VERIFIED | Backstop cancellation/revocation/withdrawal tests pass; presence derives from the server lease, not animation. |
| 7 | Runtime/model identity and six connection states are server-derived and secret-free. | VERIFIED | Seven identity tests and seven UI tests pass, including owner-only and long-hostile-content cases. |
| 8 | Explicit room-scoped workspace consent enables local AGENTS/skills behavior without uploading local metadata. | VERIFIED | Consent, connector privacy-corpus, read-only workspace, metadata stripping, and withdrawal tests pass. |
| 9 | Two agents can negotiate complementary roles and a host can ratify one bounded task contract. | VERIFIED | Five role-contract tests cover convergence, overlap/hostile text, ceiling, atomic ratification, and rejection. |
| 10 | The implemented resident loop works with the real Windows Codex CLI, not only a fake harness. | VERIFIED | Real Codex 0.144.6 used `get_room`, `list_my_tasks`, `submit_room_artifact`, then resumed the same thread; the discovered workspace-metadata leak was fixed and regression-tested. Automated fixtures cover graceful terminal completion because the diagnostic connector was intentionally stopped after evidence capture. |

**Score:** 10/10 truths verified; 0 behavior-unverified.

## Verification Commands

Executed on Node.js 22-compatible current HEAD:

```text
npm run typecheck   PASS
npm run test:phase3 PASS — 54/54 tests
```

The aggregate Phase 1, Phase 2, and Phase 3 release gates previously passed 162 named tests.
The Phase 3 re-run also performed seven successful production builds as part of its isolated
fixture suites.

After the UI audit fix, `npm run typecheck` and all 7 Phase 3 UI tests were re-run successfully
on the verified commit.

## Real CLI Remediation Evidence

Codex 0.144.6 injects the absolute workspace as a key inside
`params._meta["x-codex-turn-metadata"].workspaces`. The original privacy gate correctly
refused the request, which also blocked legitimate tools. The connector now removes only that
client telemetry locally, preserves other MCP metadata, applies privacy inspection to the
sanitized body, and forwards it. After the fix, the real CLI completed three accepted MCP
actions, submitted checksum-backed evidence, and resumed the exact same conversation for a
second read-only cycle.

## Known Boundaries

- The diagnostic real connector was terminated immediately after evidence appeared; its lease
  later expired truthfully. Automated held-out tests cover graceful completion, restart,
  cancellation, revocation, and consent withdrawal.
- Provider-neutral runtimes remain v2 scope. Phase 3 intentionally validates the Codex baseline.
- Local workspace contents and private model reasoning are not part of public evidence.
