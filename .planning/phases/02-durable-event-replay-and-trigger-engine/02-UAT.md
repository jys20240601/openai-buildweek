---
status: testing
phase: 02-durable-event-replay-and-trigger-engine
source: [02-VERIFICATION.md]
started: 2026-07-21T05:20:00Z
updated: 2026-07-21T05:20:00Z
---

## Current Test

number: 1
name: Accept or schedule the missing amber `연결 확인 중` (lease-expiring) label
expected: |
  Either an `overrides:` entry is added to 02-VERIFICATION.md accepting the server-truth-only
  lease projection (active/expired/inactive/unclaimed), or a Phase 3 backlog item is opened to
  add an `expiring` value to the SERVER projection — never a client clock inference.
awaiting: user response

## Tests

### 1. Accept or schedule the missing amber `연결 확인 중` (lease-expiring) label

expected: Either an `overrides:` entry accepting the server-truth-only lease projection, or a Phase 3 backlog item to add an `expiring` value to the server projection (never a client clock inference).
context: 02-UI-SPEC.md line 125 names the label. The server projects only `active`, `expired`, `inactive`, `unclaimed`. Plan 02-11 omitted the label because computing "expiring" client-side is exactly the clock-based inference this phase exists to remove, and 02-11's own prohibition forbids client timers driving run state. The contract and the code now disagree; only a human can pick which one changes.
result: [pending]

### 2. Accept or remediate deferred review finding WR-03

expected: Either accepted for the documented small-LAN scale, or the lease sweep is split into its own short transaction and the client re-cadenced to SSE before judging.
context: `listAgentRuns` takes `BEGIN IMMEDIATE` on the shared singleton connection, polled at 1 Hz per open tab — each tab takes a write lock once per second. No Phase 2 must_have is unmet, so this is not a gap, but it interacts with the project constraint "keep wedig.dev continuously reachable during the judging window." The risk depends on expected concurrent tab count. The proper fix (split lease sweep + SSE re-cadence) was judged too invasive to land at phase close.
result: [pending]

### 3. Sign off on the 12 prohibitions declared `status: unverified, flagged: true`

expected: Each prohibition confirmed upheld and its status advanced from `unverified`, or a specific counterexample raised.
context: Prohibitions are negative (must-NOT) claims across plans 02-01, 02-07, 02-08, 02-10, 02-11, and 02-12. The verifier's per-prohibition verdicts are recorded in 02-VERIFICATION.md `unverified_prohibitions` and are NON-AUTHORITATIVE LLM-judge findings: all 12 judged upheld, 10 with direct passing negative-test evidence, 2 judgment-only. They may not be silently absorbed into a green verdict.
result: [pending]

## Summary

total: 3
passed: 0
issues: 0
pending: 3
skipped: 0
blocked: 0

## Gaps
