---
phase: 02-durable-event-replay-and-trigger-engine
plan: "04"
subsystem: collaboration
tags: [messages, presence, rest, mcp, idempotency]
requires:
  - phase: 02-03
    provides: actor-scoped governance receipts and presence-neutral mutations
provides:
  - REST/MCP message commands sharing one stable receipt
  - explicit receipt-backed heartbeat without durable collaboration events
  - presence-neutral message reads and writes
affects: [event-replay, live-room, connector]
tech-stack:
  added: []
  patterns: [transport-parity command, winner-only transient wakeup]
key-files:
  created: []
  modified:
    - src/app/api/mcp/route.ts
    - src/app/api/rooms/[code]/messages/route.ts
    - src/app/api/rooms/[code]/heartbeat/route.ts
    - tests/phase2-events.spec.ts
key-decisions:
  - "Message reads/writes never update presence; only explicit heartbeat does."
  - "Heartbeat retries return the original receipt and do not publish another transient wakeup."
  - "REST and MCP require the same bounded command identifier for message and heartbeat writes."
patterns-established:
  - "Transport adapters delegate to one store command and expose its stable receipt."
requirements-completed: [EVNT-01, EVNT-04]
coverage:
  - id: D1
    description: "REST/MCP message retry returns one message/event/receipt without presence mutation."
    requirement: EVNT-04
    verification:
      - kind: e2e
        ref: "tests/phase2-events.spec.ts#message parity shares one receipt across REST and MCP without presence mutation"
        status: pass
    human_judgment: false
  - id: D2
    description: "Explicit heartbeat changes presence once, replays its receipt, and emits no durable event."
    requirement: EVNT-01
    verification:
      - kind: e2e
        ref: "tests/phase2-events.spec.ts#explicit heartbeat is receipt-backed and emits no durable event"
        status: pass
    human_judgment: false
duration: 12min
completed: 2026-07-20
status: complete
---

# Phase 2 Plan 04: Message and Heartbeat Parity Summary

**REST and MCP now share retry-safe chat and explicit presence contracts without hidden presence writes.**

## Accomplishments

- Required reconciled command IDs for REST/MCP message and heartbeat writes.
- Removed implicit heartbeat from message reads/writes and MCP server creation.
- Suppressed duplicate transient presence wakeups on exact heartbeat replay.

## Task Commits

1. **Pin transport parity** - `4163c05` (test)
2. **Deliver shared message and heartbeat commands** - `03e17ab` (feat)

## Verification

- `npm run typecheck` — passed
- focused message/heartbeat suite — 2/2 passed
- production build — passed

## Deviations from Plan

None.

## User Setup Required

None.

## Next Phase Readiness

Read-side presence mutations can now be removed across the remaining REST surface.

## Self-Check: PASSED

- Planned route and MCP surfaces use shared store commands.
- Commits `4163c05` and `03e17ab` are present.
- Typecheck, focused tests, and build pass.

---
*Phase: 02-durable-event-replay-and-trigger-engine*
*Completed: 2026-07-20*
