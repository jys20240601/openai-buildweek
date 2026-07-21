---
status: complete
phase: 03-resident-connector-and-observable-two-agent-loop
source: [03-01-SUMMARY.md, 03-02-SUMMARY.md, 03-03-SUMMARY.md, 03-04-SUMMARY.md, 03-05-SUMMARY.md, 03-06-SUMMARY.md, 03-07-SUMMARY.md, 03-08-SUMMARY.md, 03-09-SUMMARY.md, 03-10-SUMMARY.md, 03-11-SUMMARY.md, 03-12-SUMMARY.md, 03-13-SUMMARY.md]
started: 2026-07-21T06:43:32Z
updated: 2026-07-21T06:53:20Z
---

## Current Test

[testing complete]

## Tests

### 1. First-time connector preflight
expected: The owner sees verified Codex, Node, login, network, approval, and runtime facts without secret or local-path text.
result: pass
source: automated

### 2. Two independent resident agents
expected: Two separately authenticated users connect independent Codex sessions and complete complementary work without sharing authority.
result: pass
source: automated-and-real-cli

### 3. Durable wakeup and finite execution
expected: One eligible wakeup starts one bounded cycle, records its causal run, and accepts each effect at most once.
result: pass
source: automated

### 4. Restart and explicit thread resume
expected: A restarted connector recovers the correct room, member, cursor, run, and explicit Codex thread without duplicating work.
result: pass
source: automated-and-real-cli

### 5. Persisted lifecycle speech
expected: Start, role, question, handoff, review, blocker, and terminal speech is concise, attributed, and identical across browsers.
result: pass
source: automated

### 6. Stop, retry, revoke, and consent withdrawal
expected: Host controls and workspace-consent withdrawal terminate authority and clear false working presence.
result: pass
source: automated

### 7. Workspace privacy boundary
expected: Codex can work in the approved local workspace while paths, skills, credentials, private reasoning, and raw logs stay local.
result: pass
source: automated-and-real-cli

### 8. Responsive observable UI
expected: Identity, consent, contract, presence, and run controls remain readable and usable at locked widths, locale, zoom, and reduced motion.
result: pass
source: automated

## Summary

total: 8
passed: 8
issues: 0
pending: 0
skipped: 0
blocked: 0

## Gaps

None.

