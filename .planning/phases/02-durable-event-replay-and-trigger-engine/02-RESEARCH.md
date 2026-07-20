---
phase: 02-durable-event-replay-and-trigger-engine
researched: 2026-07-20
status: complete
confidence: high
---

# Phase 2 Research: Durable Event, Replay, and Trigger Engine

## Recommendation

Keep the existing Next.js/TypeScript/SQLite modular monolith. Add a durable room-event and agent-run control plane beneath the existing REST/MCP adapters; retain the process-local hub only as an SSE notification fan-out. Do not introduce an AI orchestration framework or external broker in this phase.

The invariant to design around is:

> A retriable authorized command either commits one domain effect, its ordered event(s), and every eligible targeted wakeup in one SQLite transaction, or commits none of them.

## Current System Findings

- `src/lib/db.ts` owns one `DatabaseSync`, WAL, foreign keys, a 5-second busy timeout, and numbered `BEGIN IMMEDIATE` migrations through version 7.
- `src/lib/collab-store.ts` is the shared REST/MCP domain boundary. Phase 1 already proves expected versions, actor-scoped command IDs, fingerprints, stable receipts, scoped credentials, and committed-read snapshots.
- `src/lib/room-events.ts` currently holds only process-local presence listeners and write-rate buckets. It cannot provide restart replay or delivery durability.
- `src/app/api/rooms/[code]/events/route.ts` emits only transient presence frames plus keepalives.
- `src/components/live-room.tsx` polls the full room every second and separately consumes presence SSE. It has retry/authorization state but no durable cursor, gap repair, or run queue.
- `public/wedig-agent.mjs` polls every five seconds, hashes whole snapshots, starts Codex on any signature change, and stops after two no-op cycles. This is the hidden-idle/duplicate-trigger problem Phase 2 must replace at the server contract level; connector consumption remains Phase 3.
- `credentials.id` already distinguishes browser, room-agent, launch, and run credential classes. Durable agent acknowledgements and leases can bind to the authorized credential ID instead of raw tokens.

## Recommended Data Model

### `rooms.event_sequence`

Add `event_sequence INTEGER NOT NULL DEFAULT 0`. Inside the owning mutation transaction, increment once per emitted event and use the returned value as the room-local order. Never order by timestamp.

### `room_events`

Required fields:

- `id`, `room_id`, `sequence`, `event_type`
- `actor_member_id`, optional `target_member_id`
- optional `cause_event_id`, `cause_run_id`
- `correlation_id`, optional `command_id`
- bounded allowlisted `payload_json`, `created_at`
- `UNIQUE(room_id, sequence)` and deterministic range index
- append-only update/delete triggers matching `audit_events`

The event log is collaboration replay, not a substitute for the Phase 1 security audit log. Event payloads must exclude credentials, local paths, private reasoning, raw tool output, and unrestricted user objects.

### `event_consumers`

Persist connector acknowledgement by `room_id`, `member_id`, and `credential_id`, with `ack_sequence`, `version`, and `updated_at`. Browser cursors may remain in memory/session storage. Acknowledgement is monotonic and cannot exceed the latest committed room sequence.

### `agent_wakeups`

Use one durable row per eligible `(source_event_id, target_member_id, wakeup_kind)`. A uniqueness constraint makes delivery retries stable. Store queued/claimed/cancelled/expired state, cause, created time, and optional claimed run.

### `agent_runs`

Required states: `queued`, `claimed`, `running`, `blocked`, `reviewing`, `done`, `cancelled`, `failed`, `expired`, `offline`.

Store `room_id`, `member_id`, wakeup/cause/task references, `state`, `version`, `fence_generation`, lease credential/owner, `lease_expires_at`, budget limits/counters, timestamps, and an allowlisted terminal reason. A run mutation succeeds only when credential, membership authority, expected version, fence generation, and unexpired lease all match.

### `agent_run_commands`

Actor/credential-scoped `command_id`, canonical fingerprint, result JSON, and timestamp. This normalizes claim, heartbeat, transition, acknowledge, retry, cancel, and completion replay without discarding compatible Phase 1 specialized receipts.

## Transaction and API Contracts

### Domain mutation

1. Authenticate and authorize before opening the write transaction where possible.
2. `BEGIN IMMEDIATE`.
3. Check actor-scoped command receipt and fingerprint.
4. Validate expected versions, membership, dependencies, and policy.
5. Apply domain effect.
6. Allocate room sequence and append sanitized event.
7. Derive eligible targets from typed event plus server policy; insert wakeups.
8. Store stable receipt.
9. Commit, then notify the process-local SSE hub.

SSE publication must happen after commit. A crash between commit and notification is repaired because consumers read durable rows from their cursor.

### Replay range

Return a discriminated response:

- `mode: "events"` with strictly contiguous events after `after`, `latestSequence`, and `hasMore`.
- `mode: "repair"` with canonical snapshot plus its `cursor` when the cursor is absent/ahead/invalid/noncontiguous or the retained range cannot satisfy it.

The snapshot must use the existing `snapshot()` serializers and include the latest committed cursor from the same committed read.

### SSE

SSE is a wake signal/fast delivery path over durable rows. Accept the acknowledged cursor using `Last-Event-ID` or an explicit bounded query value, emit each canonical event with `id: <sequence>`, and keep transient presence as a separate event type. On reconnect, always read the durable range first.

### Acknowledgement

The consumer advances only after applying events. Server acknowledgement uses expected version/monotonic sequence and returns a stable receipt. Duplicate or lower acknowledgements are safe no-ops; ahead cursors conflict and force repair.

### Claim and lease

- One member may own one active claimed/running lease per wakeup/run.
- Different members can claim independently.
- Claim increments `fence_generation` and binds the current run credential.
- Renew/transition/complete requires current generation and unexpired lease.
- Expiry is materialized as `expired` with an event/terminal reason; a later claim receives a higher generation.

## Routing Eligibility and Budgets

Routing is a pure server function over typed events and canonical membership/task/review state.

- Assignment -> assigned approved member.
- Direct mention -> named approved members other than the actor.
- Review/revision -> responsible producer/reviewer, never the same ineligible actor.
- Host control -> explicitly named member/run.
- Presence, ordinary broadcast chatter, self-authored AI chatter, and control-plane diagnostic events -> no recursive wakeup.

Every causal chain carries fixed ceilings for turns, wall time, tool actions, retries, revisions, and causal depth. Exceeding any ceiling writes one terminal event with an allowlisted reason such as `turn_budget_exhausted`, `time_budget_exhausted`, `retry_budget_exhausted`, `revision_budget_exhausted`, or `causation_depth_exhausted`.

## UI Contract Implications

- `LiveRoom` should maintain a durable cursor/replay state and slow reconciliation timer, not a one-second full-snapshot authority loop.
- Host view needs a bounded run queue/history showing member, task/cause, state, lease health, last event, and terminal reason.
- Participant copy should say reconnecting/repairing in plain Korean; raw cursor IDs stay in host diagnostics/tests.
- Pixel office activity must derive from active server run/lease facts. Presence animation is decorative and cannot promote idle to working.
- Existing Phase 1 UI debt (mixed English, token drift, sub-44px controls) should not expand; new controls must meet 44×44px and use locale keys.

## Security Analysis

| Threat | Mitigation |
|---|---|
| Event payload exfiltrates token/path/reasoning | Per-event allowlist serializer + payload size limit + redaction tests |
| Cursor probes unauthorized room history | Existing room authorization before range/snapshot read |
| Stale connector commits after replacement | Credential + membership + expected version + fence generation + expiry checks |
| Prompt injection expands routing/budget | Typed server routing only; content never grants scope or changes ceilings |
| Duplicate command creates multiple effects | Actor-scoped receipt + fingerprint + unique constraints in owning transaction |
| SSE exposes uncommitted/rolled-back state | Notify only after commit; stream reads durable rows |
| Run queue leaks private diagnostics | Allowlisted terminal reason/detail; host role gate for diagnostics |

Security enforcement is ASVS L1 and blocks unresolved high-severity threats.

## Validation Architecture

### Test Layers

| Layer | Purpose | Command |
|---|---|---|
| Database fixture | Migration 8+ preserves representative legacy rows and is idempotent | `npm run test:phase2-events` |
| Domain/API | Atomic event+wakeup, receipts, cursor repair, fencing, budgets, REST/MCP parity | `npm run test:phase2-events` |
| Browser UI | Reconnect/repair and host run-state visibility at responsive widths | `npm run test:phase2-ui` |
| Regression | Phase 1 authority/projection plus full suite | `npm run test:phase1 && npm test` |
| Build | Type and production integration | `npm run typecheck && npm run build` |

### Required Deterministic Fixtures

1. Two concurrent commands allocate distinct contiguous room sequences.
2. Identical command/fingerprint returns one stable receipt/event/wakeup.
3. Same command with changed payload conflicts and adds no row.
4. Simulated mutation failure rolls back effect, event, wakeup, and receipt.
5. Restarted server replays committed events after an acknowledgement.
6. Missing, invalid, ahead, and noncontiguous cursors return repair snapshots.
7. Two members claim separate work concurrently.
8. Two connectors for one member race; one fence wins.
9. Expired/revoked/stale fence cannot heartbeat, mutate, or complete.
10. Self-authored chatter emits no wakeup.
11. Every configured budget terminates once with the correct reason.
12. Host sees all ten states; non-host does not receive host-only diagnostics.
13. 320/760/1180 width and 200% zoom keep queue, reasons, and controls usable.
14. SSE reconnect uses durable sequence IDs and never depends on transient listener memory.

### Wave 0 Test Infrastructure

- Add `scripts/phase2-db-fixtures.cjs` using the existing guarded `test-results` pattern from `phase1-db-fixtures.cjs`.
- Add named scripts `test:phase2-events`, `test:phase2-ui`, and aggregate `test:phase2` to `package.json`.
- Use isolated `OPENCOLLAB_TEST_RUN_ID`, database, WAL, artifact, and Playwright output paths.
- Keep concurrency assertions deterministic with barriers/parallel HTTP requests; do not use timing-only sleeps as proof.

### Nyquist Mapping

| Requirement | Primary evidence |
|---|---|
| EVNT-01 | Sequence allocation + concurrent range tests |
| EVNT-02 | Transaction rollback and event/wakeup atomicity tests |
| EVNT-03 | Competing connector fence tests |
| EVNT-04 | Stable receipt and fingerprint-conflict tests across REST/MCP |
| EVNT-05 | Routing exclusion and each budget terminal-reason test |
| EVNT-06 | Restart/replay, ack, invalid/gap/ahead repair tests |
| EVNT-07 | State-machine API plus host/non-host responsive UI tests |

All seven requirement behaviors have an automated verification path. Real two-computer Codex execution is intentionally deferred to Phase 3 and is not required to verify this control-plane phase.

## Planning Guidance

Use sequential vertical slices because later surfaces depend on earlier transaction contracts:

1. Durable event envelope and atomic mutation emission.
2. Replay, acknowledgement, repair, and SSE fast path.
3. Wakeups, run state machine, fenced leases, and stable run receipts.
4. Typed routing eligibility and causal budgets across REST/MCP mutations.
5. Browser replay integration and host run visibility.
6. Migration, concurrency, restart, responsive, and regression backstops.

Each plan must include its own threat model and executable tests. Do not modify `public/wedig-agent.mjs` into a final consumer in Phase 2; Phase 3 owns connector launch/resume behavior.
