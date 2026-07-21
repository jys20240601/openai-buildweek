---
phase: 03-resident-connector-and-observable-two-agent-loop
plan: "06"
subsystem: resident-connector-loop
tags: [codex, cursor, wakeup, resume, fencing, recovery]
requires:
  - phase: 02-durable-event-replay-and-trigger-engine
    provides: Durable event cursors, targeted wakeups, fenced runs, and credential receipts
  - phase: 03-resident-connector-and-observable-two-agent-loop
    provides: Codex JSONL supervision and verified connector handshake contracts
provides:
  - Cursor-driven resident connector claim loop
  - Doctor-gated preflight and server handshake before work
  - Server-recorded explicit Codex thread resumption
  - In-flight run rekey and duplicate-free restart recovery
  - Split room-agent and run-authority 401 classification
affects: [03-08, 03-09, 03-10, 03-11, 03-12, 03-13]
tech-stack:
  added: []
  patterns:
    - Cursor acknowledgement follows the committed terminal run transition
    - Conversation identity is server-recorded metadata and never authorization
    - Replacement connectors recover active work through a fenced authority rekey
key-files:
  created: []
  modified:
    - public/wedig-agent.mjs
    - src/lib/agent-run-store.ts
    - src/lib/connector-session-store.ts
    - src/app/api/rooms/[code]/connector/route.ts
    - src/app/api/rooms/[code]/runs/route.ts
    - tests/phase3-connector.spec.ts
key-decisions:
  - "A connector claims only queued wakeups whose source event appears after its inherited durable cursor, and advances that cursor only after the run terminal transition commits."
  - "Resume always names a server-recorded thread id; local Codex history and the last-session selector are never consulted."
  - "A replacement room-agent credential may rekey an active run only after the original claiming credential is revoked or expired, preserving one fenced executor."
patterns-established:
  - "Doctor output is reduced locally to prerequisite booleans plus bounded runtime version strings before the handshake."
  - "Run credentials mutate lifecycle state; room-agent credentials discover wakeups and recover authority, and the two capabilities remain non-interchangeable."
requirements-completed: [AGNT-01, AGNT-02, AGNT-03, AGNT-04]
coverage:
  - id: D1
    description: "A failed local prerequisite is reported before claiming, while a valid handshake drives one queued wakeup through one finite Codex invocation."
    requirement: AGNT-01
    verification:
      - kind: integration
        ref: "tests/phase3-connector.spec.ts#preflight reports only prerequisite booleans and failed login claims no queued work"
        status: pass
      - kind: integration
        ref: "tests/phase3-connector.spec.ts#one wakeup runs once, cursor restart skips it, and the next cycle resumes one explicit thread"
        status: pass
    human_judgment: false
  - id: D2
    description: "Cursor inheritance prevents duplicate cycles and the next eligible wakeup resumes exactly the recorded conversation without a last-session lookup."
    requirement: AGNT-02
    verification:
      - kind: integration
        ref: "tests/phase3-connector.spec.ts#one wakeup runs once, cursor restart skips it, and the next cycle resumes one explicit thread"
        status: pass
      - kind: integration
        ref: "tests/phase3-connector.spec.ts#an unresumable explicit handle degrades to one fresh cursor-driven run"
        status: pass
    human_judgment: false
  - id: D3
    description: "A replacement connector rekeys one in-flight run and commits one terminal effect, while distinct 401 authority contexts cannot trigger a blind mutation retry."
    requirement: AGNT-04
    verification:
      - kind: integration
        ref: "tests/phase3-connector.spec.ts#a replacement connector rekeys one in-flight run and commits no duplicate effect"
        status: pass
      - kind: integration
        ref: "tests/phase3-connector.spec.ts#three 401 contexts classify separately and retired run authority never duplicates a terminal effect"
        status: pass
      - kind: regression
        ref: "npm run test:phase2-events"
        status: pass
    human_judgment: false
  - id: D4
    description: "Two independently authenticated connectors sharing one machine claim only their own wakeups and retain distinct explicit conversations."
    requirement: AGNT-03
    verification:
      - kind: integration
        ref: "tests/phase3-connector.spec.ts#two connectors sharing one host claim only their own wakeups and conversations"
        status: pass
    human_judgment: false
duration: 26min
completed: 2026-07-21
status: complete
---

# Phase 3 Plan 06: Cursor-Driven Resident Connector Summary

**The resident connector now turns one durable targeted wakeup into one fenced Codex cycle, resumes only an explicit server-recorded conversation, and recovers in-flight work without duplicate terminal effects.**

## Performance

- **Duration:** 26 min
- **Started:** 2026-07-21T11:52:00+09:00
- **Completed:** 2026-07-21T12:18:00+09:00
- **Tasks:** 3
- **Files modified:** 9

## Accomplishments

- Replaced snapshot-signature polling and the local no-op counter with durable event-range inspection, member-targeted wakeup claims, and server-owned run transitions.
- Added a one-time Codex doctor preflight, versioned connector handshake, inherited acknowledged cursor, and per-loop connector activity touch.
- Persisted reducer-captured Codex thread ids on runs and resumed only by that explicit identifier, with a reported fresh-cycle fallback when rollout recovery is unavailable.
- Split room-agent expiry, first-attempt run-authority absence, replay authority loss, and ordinary transport failure into distinct classifications with no blind mutation resend.
- Allowed a replacement connector to rekey a still-active run only after the original room-agent authority ended, retaining the same run row with a higher fence and recovery count.
- Proved independent connectors on one host do not share wakeups, run claims, or conversations.

## Task Commits

1. **Task 1: Pin the cycle, restart, and authority-loss contract** - `e63f648` (test)
2. **Tasks 2-3: Implement the handshake, cursor claim loop, explicit resume, and split authority recovery** - `5f6559b` (feat)

## Files Created/Modified

- `public/wedig-agent.mjs` - Preflight, handshake, cursor loop, claims, run lifecycle, explicit resume, recovery, and 401 classification.
- `scripts/phase3-fake-codex.mjs` - Deterministic thread identities and explicit-resume rejection fixture behavior.
- `src/lib/agent-run-store.ts` - Connector-owned wakeup projection, resume metadata, active-run replacement rekey, and terminal thread persistence.
- `src/lib/connector-session-store.ts` - Cursor inheritance for replacement connector credentials.
- `src/app/api/rooms/[code]/connector/route.ts` - Connector activity and acknowledged-cursor touch surface.
- `src/app/api/rooms/[code]/runs/route.ts` - Room-agent-only queued wakeup discovery.
- `src/app/api/rooms/[code]/runs/[runId]/route.ts` - Resume-thread lifecycle input.
- `src/app/api/mcp/route.ts` - Resume-thread parity for run transitions.
- `tests/phase3-connector.spec.ts` - Preflight, cursor, explicit resume, degraded resume, replacement recovery, authority classification, and concurrency evidence.

## Decisions Made

- Kept the room-agent token on MCP and wakeup discovery while reserving the run credential for fenced lifecycle mutations.
- Returned claim and resume metadata only to the owning room-agent projection; browser and other-member projections remain unchanged.
- Preserved the run's current lifecycle state during recovery rekey rather than resetting a running run to claimed.

## Deviations from Plan

- The plan named only connector and test files, but end-to-end recovery required four minimal server surfaces: queued wakeup discovery, connector cursor touch, cursor inheritance, and resume metadata on the run lifecycle. These additions preserve the existing capability boundaries and are covered by Phase 2 regression tests.

## Issues Encountered

- The first full RED run inherited the older five-second polling delay and was stopped after proving the preflight assertion red; focused RED then completed deterministically before implementation.
- A terminated fixture server briefly retained the test SQLite handle; retrying after process cleanup restored the isolated harness without production impact.

## User Setup Required

None - the connector continues to discover Codex locally and uses existing launch configuration.

## Verification

- `npm run typecheck` - passed
- `npm run test:phase3-connector -- --retries=0` - 16 passed
- `npm run test:phase2-events -- --retries=0` - 37 passed
- `node --check public/wedig-agent.mjs` - passed
- `node --check scripts/phase3-fake-codex.mjs` - passed

## Next Phase Readiness

- The connector now has the durable work boundary required by lifecycle speech, presence projection, and workspace-containment plans.
- Ready for 03-08 typed lifecycle speech and server-side refusal.

---
*Phase: 03-resident-connector-and-observable-two-agent-loop*
*Completed: 2026-07-21*
