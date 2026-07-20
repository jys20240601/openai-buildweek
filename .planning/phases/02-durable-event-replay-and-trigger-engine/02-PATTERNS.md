---
phase: 02-durable-event-replay-and-trigger-engine
created: 2026-07-20
status: complete
---

# Phase 2 Pattern Map

## Data Flow

```text
REST/MCP command
  -> shared authorize/parse
  -> collab domain transaction
  -> receipt check
  -> domain effect + room event + targeted wakeup
  -> COMMIT
  -> transient SSE notify
  -> cursor range / repair snapshot
  -> browser or connector acknowledgement
  -> fenced run claim / transitions
```

## File-to-Analog Map

| Planned responsibility | Closest analog | Pattern to preserve |
|---|---|---|
| Migration 8+ | `src/lib/db.ts` migrations 3–7 | One owner, ordered `Migration[]`, `BEGIN IMMEDIATE`, idempotent table/index/column creation |
| Append-only room events | `src/lib/audit-store.ts`, migration 4 | Allowlisted serialization, room sequence index, no-update/no-delete triggers |
| Stable command receipts | `createTask`, `transitionTask`, `createMentionAssignments`, `reviewArtifact` in `src/lib/collab-store.ts` | Actor-scoped command ID, canonical fingerprint, replay same result, conflict on changed payload |
| Atomic domain mutation | Phase 1 store mutations | Validate and write all coupled rows before one `COMMIT`; best-effort rollback |
| Canonical repair snapshot | `committedRead()` + `snapshot()` | One committed read, shared serializer, role-filtered data |
| Thin room routes | `src/app/api/rooms/_shared.ts` and task transition route | `authorize`, bounded `body`/`text`, store delegation, `caught` error mapping |
| MCP parity | `src/app/api/mcp/route.ts` | Zod v4 inputs, same store function as REST, stable `structuredContent` |
| SSE lifecycle | `src/app/api/rooms/[code]/events/route.ts` | Node runtime, abort cleanup, keepalive, bounded listener hub |
| Browser recovery | `src/components/live-room.tsx` | Abortable effects, explicit connection state, preserve drafts, clear on 401/403 |
| Responsive panel | Existing `.live-*` selectors in `src/app/live-room.css` | Plain CSS, bounded panel scroll, reduced motion, mobile stacking |
| Migration/E2E fixture | `scripts/phase1-db-fixtures.cjs`, `tests/phase1-governance.spec.ts` | Guard deletes to `test-results`, isolated DB, Playwright API contexts, real Next server |

## Concrete Existing Patterns

### Migration ownership

`src/lib/db.ts` owns schema migration and connection pragmas. Phase 2 must append migrations after version 7; no store may create tables at import time.

```ts
database.exec("BEGIN IMMEDIATE");
try {
  migration.up(database);
  database.prepare("INSERT INTO schema_migrations...").run(...);
  database.exec("COMMIT");
} catch (error) {
  try { database.exec("ROLLBACK"); } catch {}
  throw error;
}
```

### Command replay

Phase 1 operations normalize payload text, calculate a fingerprint, look up the actor-scoped command row, return the stored result for an equal fingerprint, and throw `IDEMPOTENCY_CONFLICT` otherwise. New event/run commands should centralize this shape without changing existing public receipts.

### Shared transport seam

Routes do not contain domain SQL. They use:

```ts
const auth = authorize(request, code, "capability.name");
if (auth instanceof Response) return auth;
const input = await body(request, maxBytes);
return Response.json(storeOperation(auth, parsedInput));
```

MCP exposes the same store operation with Zod input and maps expected conflicts into structured error codes.

### Snapshot authority

`snapshot(auth)` uses `committedRead()` and shared view functions for members/tasks/messages/artifacts/projection. Repair must add the committed room cursor to this response, not build a second client-only state model.

### SSE overlay

The current process-local listener map is valid only for low-latency notification/presence. Durable collaboration events must be read from SQLite on initial connect/reconnect; listener memory may be empty after restart without data loss.

### Client lifecycle

`LiveRoom` already uses `AbortController`, cleanup functions, exponential SSE retry, `syncing.current`, and 401/403 protected-state clearing. Replace the one-second authoritative snapshot timer with cursor replay plus slow backoff reconciliation; keep these cancellation and denial patterns.

## New Symbols and Likely Homes

| File | New symbols |
|---|---|
| `src/lib/room-event-store.ts` | `RoomEvent`, `RoomEventType`, `appendRoomEvent`, `listRoomEvents`, `acknowledgeRoomEvents`, `repairRoomEvents`, `notifyCommittedRoomEvents` |
| `src/lib/agent-run-store.ts` | `AgentRunState`, `RunTerminalReason`, `routeWakeups`, `listAgentRuns`, `claimAgentRun`, `renewAgentRunLease`, `transitionAgentRun`, `cancelAgentRun`, `retryAgentRun` |
| `src/lib/db.ts` | Migration 8+ tables/columns/indexes/triggers |
| `src/lib/collab-store.ts` | transaction hooks/callbacks that emit events and wakeups without transport coupling |
| `src/app/api/rooms/[code]/events/route.ts` | Durable range/SSE cursor parsing and `id:` frames |
| `src/app/api/rooms/[code]/events/ack/route.ts` | Durable connector acknowledgement endpoint |
| `src/app/api/rooms/[code]/runs/route.ts` | Host run list and connector claim endpoint |
| `src/app/api/rooms/[code]/runs/[runId]/route.ts` | Heartbeat/transition/cancel/retry endpoint |
| `src/components/live-room.tsx` | replay state, cursor application, repair path, host run monitor wiring |

Exact names may be adjusted during planning, but keep domain modules flat in `src/lib` and route files thin.

## Test Patterns

- Use `APIRequestContext` for parallel REST requests and direct MCP parity calls.
- Use a legacy database fixture, then call `migrateDatabase()` twice and inspect schema/rows.
- Use explicit barriers or `Promise.all` for races; assert one accepted fence and one stable receipt.
- Use isolated database/output paths based on `OPENCOLLAB_TEST_RUN_ID`.
- Assert persisted rows after restart, not merely SSE frame arrival.
- Keep visual tests at 320/760/1180, 200% zoom, 50 rows, long text, keyboard focus, and reduced motion.

## Prohibited Patterns

- No new ORM, broker, AI framework, WebSocket dependency, or second database handle.
- No ordering by timestamp alone.
- No event/wakeup append after the owning transaction commits.
- No authorization, budget, or routing decision derived from prompt/chat content.
- No raw token, local path, private reasoning, or unrestricted object in event/run payloads.
- No final connector/Codex loop rewrite in Phase 2; only expose/test the contract Phase 3 will consume.
