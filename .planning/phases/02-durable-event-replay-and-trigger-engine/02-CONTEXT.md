# Phase 2: Durable Event, Replay, and Trigger Engine - Context

**Gathered:** 2026-07-20
**Status:** Ready for planning
**Mode:** Autonomous recommendations accepted under the owner's standing instruction to continue without non-critical questions

<domain>
## Phase Boundary

This phase turns canonical room mutations into an ordered, durable event stream and targeted agent work queue. It delivers replay, acknowledgements, snapshot repair, idempotent command receipts, fenced member work leases, bounded routing, and truthful run-state visibility. It does not yet launch Codex or implement the final connector UX, immutable artifact revision UI, causal mole animation, deployment recovery, or evaluation scenarios; those remain in Phases 3 through 6.

</domain>

<decisions>
## Implementation Decisions

### Canonical Event Contract
- **D-01:** Every consequential room mutation appends one or more allowlisted `room_events` records in the same SQLite transaction as the domain effect. A committed effect without its event or a durable wakeup is invalid.
- **D-02:** Each room owns a strictly increasing integer sequence. The event envelope records room sequence, stable event ID, type, actor, target, cause event/run, correlation and command identity, server timestamp, and a bounded sanitized payload; it never stores credentials, raw tool logs, or private reasoning.
- **D-03:** Canonical snapshots carry the latest committed room sequence and use the same view serializers as REST/MCP. Ordering is by room sequence, never timestamp alone.
- **D-04:** Existing append-only audit history remains the security/governance record. The new event log is the recoverable collaboration/change feed; one may reference the other but neither silently substitutes for the other.

### Replay, Acknowledgement, and Repair
- **D-05:** REST and SSE expose the same durable event range. A reconnecting consumer sends its last acknowledged room cursor, receives strictly newer events once in order, and advances its acknowledgement only after applying them.
- **D-06:** A cursor that is absent, ahead, invalid, or cannot form a contiguous range causes an explicit repair response containing or linking a canonical snapshot plus its cursor. Clients replace derived room state from that snapshot before resuming deltas.
- **D-07:** Browser acknowledgements may be session-local, while durable agent-consumer acknowledgements are stored by room, member, and connector identity. The public event log is retained for the Build Week milestone; retention/compaction must not erase evaluation evidence.
- **D-08:** SSE becomes the fast path and full-room polling becomes a slow, backoff reconciliation safety net. Disconnects are visible and do not manufacture online or working state.

### Wakeups, Runs, and Fenced Leases
- **D-09:** Eligible event types create targeted wakeups atomically: assignments target the owner, direct mentions target mentioned approved members, review/revision events target the responsible producer or reviewer, and host run controls target the named member. Ordinary broadcast or self-authored chatter does not recursively wake its author.
- **D-10:** Wakeups and runs have explicit queued, claimed, running, blocked, reviewing, done, cancelled, failed, expired, and offline states with timestamps and an allowlisted terminal reason visible to the host.
- **D-11:** A connector claims work through an expiring lease carrying a monotonically increasing fence generation. Different members can hold leases concurrently; two connectors for one member cannot both renew, mutate, or complete the same fenced run.
- **D-12:** Lease renew, release, completion, retry, cancel, and expiry transitions are conditional on the active run credential, fence generation, expected version, and membership authority. Losing authority or a fence immediately prevents accepted effects.

### Idempotency and Routing Budgets
- **D-13:** Every externally retriable mutation uses an actor-scoped command ID and canonical fingerprint. An identical retry returns the original stable receipt; reuse with a different payload conflicts; only the winning transaction emits events and wakeups.
- **D-14:** Preserve existing specialized task, mention, artifact, and review receipts where compatible, but route them through one shared receipt/event contract so REST, MCP, and later connector deliveries cannot diverge.
- **D-15:** Each causal chain enforces configured maximum turn, wall-clock, tool, retry, revision, and causation-depth budgets. Budget exhaustion writes a terminal run event and reason instead of silently looping or spawning more work.
- **D-16:** The server, not prompt text, decides routing eligibility and budgets. User/AI content remains untrusted and can request work only through typed authorized commands.

### Host and Participant Visibility
- **D-17:** The live room shows a compact server-derived run queue/history with member, task/cause, state, lease health, last event, and terminal reason. Decorative animation cannot imply work when no active lease/run exists.
- **D-18:** Participants see connection/replay/repair state without exposing raw cursors or protocol jargon in primary UI. Detailed cursor and receipt data remains available to tests and host diagnostics.

### the agent's Discretion
- Choose exact table/module/API names, payload schemas, batch sizes, lease TTLs, heartbeat cadence, reconciliation interval, and indexes using the existing small-room SQLite conventions.
- Split the implementation into focused store, route, MCP, browser, and test plans so transaction invariants land before UI projection.

</decisions>

<canonical_refs>
## Canonical References

- `.planning/PROJECT.md` — core value, Build Week priority, single-node deployment, and human review boundary.
- `.planning/REQUIREMENTS.md` — EVNT-01 through EVNT-07 are mandatory and all must be mapped to tests.
- `.planning/ROADMAP.md` — Phase 2 goal and four observable success criteria.
- `.planning/phases/01-collaboration-contracts-and-security-foundation/01-CONTEXT.md` — locked authority, credential, audit, state-machine, projection, and untrusted-input decisions.
- `.planning/codebase/ARCHITECTURE.md` and `.planning/codebase/CONCERNS.md` — current REST/MCP store seam, transient SSE hub, one-second polling, timestamp ordering, and recovery gaps.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `src/lib/db.ts`: numbered transactional migrations and the single SQLite connection; owner of event, delivery, lease, run, and receipt schema additions.
- `src/lib/collab-store.ts`: shared REST/MCP command boundary with existing task/message/artifact idempotency and snapshot serializers.
- `src/lib/audit-store.ts`: append-only sequence and allowlisted redaction patterns to mirror without conflating audit and collaboration events.
- `src/lib/room-events.ts`: existing process-local presence SSE fan-out; retain only as a transient notification overlay on the durable feed.
- `src/app/api/rooms/[code]/events/route.ts` and `src/components/live-room.tsx`: replay/resume integration points that currently combine presence SSE with one-second snapshots.
- `public/wedig-agent.mjs`: current signature polling and no-op loop to be replaced by the durable consumer in Phase 3 after this phase exposes the contract.

### Established Patterns
- REST and MCP already delegate to the same domain functions and must continue returning equivalent authorization and receipts.
- SQLite `BEGIN IMMEDIATE`, expected versions, actor-scoped idempotency keys, hash-only credentials, and allowlisted audit serialization are proven Phase 1 patterns.
- Canonical snapshots and collaboration projections are server-owned; the browser should apply deltas or replace state from a snapshot, not derive authority locally.
- The deployment is intentionally one Windows Node process, so durable SQLite correctness and deterministic recovery matter more than distributed infrastructure.

### Integration Points
- Add migrations after version 7 in `src/lib/db.ts` and centralize event append/wakeup/receipt helpers in focused `src/lib` modules used inside collaboration transactions.
- Extend thin room REST routes and the MCP tool surface with event range, acknowledgement, run claim/heartbeat/complete, cancel/retry, and host run listing operations.
- Replace the live room's one-second authoritative snapshot loop with cursor-based durable replay plus slow reconciliation.
- Expose named Phase 2 tests covering concurrent transactions, duplicate delivery, lease fencing, restart/replay, gap repair, routing loops, and host run visibility.

</code_context>

<specifics>
## Specific Ideas

- A connected AI must never look idle merely because a local script is waiting on an unreliable signature poll; committed room work should create a durable targeted wakeup.
- Two real computers will be exercised later, so connector-independent event/lease APIs must be testable first with two identities and two simulated connector clients.
- Preserve concise mole-style visible lifecycle speech for Phase 3, but keep private diagnostics and chain-of-thought out of event payloads.
- Keep `wedig.dev` available while developing; deploy only verified commits and retain a rollback build.

</specifics>

<deferred>
## Deferred Ideas

- Codex prerequisite checks, local workspace/skill consent, automatic cycles, connector restart state, and mole speech — Phase 3.
- Immutable artifact revisions, independent agent review, causal timeline presentation, speech bubbles, and mention movement — Phase 4.
- Process supervision, health/readiness, backup/restore, public onboarding, and release freeze — Phase 5.
- Ten retained real scenarios, scoring, validation, and Build Week evidence dossier — Phase 6.

</deferred>

---

*Phase: 02-Durable Event, Replay, and Trigger Engine*
*Context gathered: 2026-07-20*
