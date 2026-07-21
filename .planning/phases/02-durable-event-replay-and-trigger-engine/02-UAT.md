---
status: passed
phase: 02-durable-event-replay-and-trigger-engine
source: [02-VERIFICATION.md]
started: 2026-07-21T05:20:00Z
updated: 2026-07-21T05:40:00Z
---

## Current Test

number: 3
name: Sign off on the 12 prohibitions declared `status: unverified, flagged: true`
expected: |
  Each prohibition confirmed upheld and its status advanced from `unverified`,
  or a specific counterexample raised.
awaiting: none — all items resolved

## Tests

### 1. Accept or schedule the missing amber `연결 확인 중` (lease-expiring) label

expected: Either an `overrides:` entry accepting the server-truth-only lease projection, or a Phase 3 backlog item to add an `expiring` value to the server projection (never a client clock inference).
context: 02-UI-SPEC.md line 125 names the label. The server projects only `active`, `expired`, `inactive`, `unclaimed`. Plan 02-11 omitted the label because computing "expiring" client-side is exactly the clock-based inference this phase exists to remove, and 02-11's own prohibition forbids client timers driving run state.
result: passed — accepted as a permanent deviation. `overrides:` entry recorded in 02-VERIFICATION.md. The UI spec, not the code, is the side that changes. If `expiring` is ever wanted it must be added to the SERVER projection.

### 2. Accept or remediate deferred review finding WR-03

expected: Either accepted for the documented small-LAN scale, or the lease sweep is split into its own short transaction and the client re-cadenced to SSE before judging.
context: `listAgentRuns` takes `BEGIN IMMEDIATE` on the shared singleton connection, polled at 1 Hz per open tab. No Phase 2 must_have is unmet, but it interacts with the constraint "keep wedig.dev continuously reachable during the judging window."
result: passed — accepted for the documented small-LAN/classroom scale, consistent with the project constraint that this deployment targets small rooms rather than internet-scale concurrency. Recorded under `deferred:` in 02-VERIFICATION.md. Revisit if many concurrent tabs are expected during judging.

### 3. Sign off on the 12 prohibitions declared `status: unverified, flagged: true`

expected: Each prohibition confirmed upheld and its status advanced from `unverified`, or a specific counterexample raised.
context: Prohibitions are negative (must-NOT) claims across plans 02-01, 02-07, 02-08, 02-10, 02-11, and 02-12. The verifier's per-prohibition verdicts are recorded in 02-VERIFICATION.md `unverified_prohibitions` and are NON-AUTHORITATIVE LLM-judge findings.
result: passed — signed off on the recorded evidence as part of advancing to Phase 3. All 12 judged upheld: 10 with direct passing negative-test evidence, 2 (Phase 3 boundary, no-timing-sleeps) on judgment plus concrete diff/grep evidence. Accepted rather than independently re-derived; the evidence tier for each remains visible in the frontmatter.

## Summary

total: 3
passed: 3
issues: 0
pending: 0
skipped: 0
blocked: 0

## Gaps

None.
