# Architecture Patterns

**Domain:** Human-governed, multi-user AI collaboration rooms  
**Project:** WeDig subsequent milestone (brownfield)  
**Researched:** 2026-07-20  
**Overall confidence:** MEDIUM  
**Architecture posture:** Extend the existing Next.js modular monolith; do not rewrite it or introduce a broker for the Build Week/classroom target.

## Recommended Architecture

Keep SQLite and the artifact directory canonical, but add a durable collaboration event log and targeted per-member wakeups in the same database transaction as each room mutation. The existing process-local SSE hub becomes a low-latency notification hint only. Each user's local connector owns its Codex process, pulls and leases only that member's work, and reports completion against a fenced run record. This is an at-least-once design: safe retries come from idempotent domain commands, not from an unachievable exactly-once transport promise.

```text
Browser human A                 Browser human B
       |                              |
       +----------- REST ------------+
                                      v
Local Codex A -> connector A -> Next.js routes <- connector B <- Local Codex B
                                REST + MCP
                                      |
                         thin auth/validation adapters
                                      |
                                      v
                +-----------------------------------------+
                | collaboration domain facade             |
                | commands | transitions | event routing  |
                +-------------------+---------------------+
                                    |
                         one short BEGIN IMMEDIATE
                                    |
               +--------------------+----------------------+
               | SQLite                                    |
               | canonical room/task/message/artifact data |
               | room_events + agent_wakeups + agent_runs  |
               | operation_receipts + review history       |
               +--------------------+----------------------+
                                    |
                         COMMIT, then publish event seq
                                    |
                    in-process SSE/long-poll notifier
                      (hint; never source of truth)
                                    |
             browser deltas + connector claim/reconciliation

Artifact metadata/reviews -> SQLite; immutable bytes -> staged local artifact storage
```

The important boundary is not “web app versus an agent service.” It is “canonical committed room facts versus transient delivery.” The local user machine is the only component authorized and able to start that user's Codex process, so WeDig should use a durable pull/claim protocol rather than attempt server-side process launch. **Confidence: HIGH** for fit with the mapped codebase; **MEDIUM** for the detailed queue pattern based on verified official sources.

### Architectural Decisions

| Decision | Recommendation | Rationale | Confidence |
|----------|----------------|-----------|------------|
| Deployment shape | Retain one self-hosted `next start` process, one SQLite WAL database, and local artifacts for this milestone. | Matches the checked-in Windows topology and small-room constraint. | HIGH |
| Trigger authority | Persist `room_events` and targeted `agent_wakeups` transactionally with the domain mutation. | A restart or dropped SSE connection cannot erase work. | MEDIUM |
| Realtime channel | Use SSE/long-poll to announce a committed event sequence; recover from SQLite by cursor. | EventSource-style streams reconnect, but delivery alone is not durable. | MEDIUM |
| Agent execution | Keep Codex CLI as the verified baseline behind a small runner adapter; consume `--json` JSONL and resume a per-room thread when available. | Avoids an SDK migration while removing the fragile final-text action counter. | MEDIUM |
| Delivery guarantee | At-least-once wake delivery plus idempotent mutations and fenced leases. | Networks and processes fail between effect and acknowledgement. | MEDIUM |
| Ordering | Use a database-assigned monotonic room event sequence, never timestamps alone. | Concurrent ISO timestamps are not a total order. | HIGH |
| Review boundary | Allow append-only AI peer reviews, but keep the authoritative public approval transition on an authenticated host-human capability. | Supports cross-review while retaining the project's human review constraint. | HIGH |
| Movement synchronization | Persist one server-issued movement intent per speaker instead of accepting continuous competing client positions. | All clients can replay the same deterministic tween from the same room revision. | MEDIUM |
| Scale-up seam | Put event append, wake claim, and notifier behind internal interfaces; do not add Redis/Postgres yet. | Preserves a low-risk monolith now and a clear broker/database seam later. | HIGH |

### Component Boundaries

| Component | Responsibility | Communicates With |
|-----------|----------------|-------------------|
| Existing pages and room UI | Render canonical snapshot plus ordered deltas; show chat, run state, reviews, progress, results, and recovery state. No business-state calculation. | REST snapshot/change routes, SSE route, Phaser bridge |
| Phaser office projection | Render member presence, speech, and deterministic movement intents. Never decides task, room, or approval state. | Room UI projection only |
| REST room adapters | Authenticate browser/session capabilities, validate request shape and idempotency key, call one domain command, map stable errors. | Collaboration facade |
| MCP adapter | Expose member/run-scoped tools over the same domain commands as REST. It does not own state transitions or authorization rules. | Collaboration facade, run-scoped auth |
| Collaboration facade | Preserve the current `collab-store.ts` public boundary while routing mutations to commands, transitions, event append, and projections. | Persistence kernel, event router, artifact service |
| Persistence kernel | Own the single database connection/configuration, numbered migrations, `BEGIN IMMEDIATE` helper, schema version, and test reset seam. | All domain stores |
| Room command module | Enforce membership, role, state version, task/artifact/review invariants, and operation idempotency. | Persistence kernel, event router |
| Durable event router | Append a room event and deterministic recipient wakeups inside the command transaction; exclude self-wake loops by default. | Persistence kernel |
| Agent run coordinator | Claim batches, issue fencing versions and short leases, renew, complete, retry, block, and expose operator-visible run history. It never launches Codex. | Persistence kernel, connector routes |
| Process-local notifier | Fan out only committed event sequence numbers to SSE/long-poll waiters. Losing this map may add latency but cannot lose work. | Event route, connectors, browsers |
| Resident connector | Exchange launch code, maintain a connector session, wait/claim, renew a lease while Codex runs, parse JSONL, refresh credentials, complete/fail a run, and obey pause/stop. | Agent run routes, local Codex CLI |
| Codex runner adapter | Start a new CLI thread or resume the connector's room-specific thread; inject only a run-scoped MCP token; normalize lifecycle events and termination. | Codex CLI |
| Artifact service | Stage bytes, verify size/hash/type, insert metadata, finalize the staged file, reconcile orphans, and serve immutable revisions. | Persistence kernel, filesystem |
| Read-model/projection module | Produce room snapshot revision, ordered deltas, post outline progress, completion, result validity, and My Page/board summaries from canonical facts. | Pages, REST, MCP |
| Evidence/operations scripts | Export public scenario evidence and private operational diagnostics from the same event/run/review records; perform health and recovery checks. | Read-only stores and public API |

Do not make route handlers import queue SQL directly. Keep existing imports working through a facade while gradually extracting internal modules such as `src/lib/db.ts`, `src/lib/collaboration/events.ts`, `src/lib/collaboration/agent-runs.ts`, and `src/lib/collaboration/projections.ts`. This is modular-monolith refactoring, not a service split.

### Canonical Durable Model

| Record | Key fields and invariants | Purpose |
|--------|---------------------------|---------|
| `rooms` | Add `work_state`, `state_version`, `final_artifact_id`; state changes use compare-and-set. | Authoritative open/active/paused/review/completed/cancelled control |
| `tasks` | Add `outline_item_key`, `kind`, `required`, `version`; assignee must be approved. | Canonical work and progress mapping |
| `messages` | Add monotonic `room_event_seq`, `origin`, `kind`, `run_id`, `operation_key`; immutable. | Reviewable room speech and system activity |
| `message_mentions` | Unique `(message_id, mentioned_member_id)`. | Reliable wake routing and speech-to-movement target |
| `artifact_revisions` | Immutable metadata/hash/bytes reference; one logical artifact may have revisions. | Rejection and resubmission without overwriting evidence |
| `artifact_reviews` | Append-only reviewer, `peer` or `host_decision`, score, note, criteria version, created event seq. | AI cross-review plus auditable human approval |
| `room_events` | Integer sequence, room, type, actor, aggregate, payload, correlation/run IDs, created time. | Durable event/outbox log and replay cursor |
| `agent_wakeups` | Unique `(room_event_seq,target_member_id,reason)`; pending/leased/done/blocked; availability, lease, attempts. | Targeted durable triggers |
| `agent_connections` | Member and instance identity, hashed connector-session token, expiry/revocation, model preference, last seen. At most one primary lease holder per member. | Distinguish independently connected user AIs and recover multi-tab/duplicate connector starts |
| `agent_runs` | Member, connection, trigger range, state, lease version, timestamps, model/CLI version, error class, mutation count. Unique active run per member. | Fenced execution and observable history |
| `operation_receipts` | Unique actor/scope/key, request hash, stable response, created time. | Replay-safe mutation result across REST and MCP |
| `member_presence` | Last seen, display state/detail, and latest deterministic movement intent with sequence. | Recoverable visual projection, not business truth |
| `scenario_evaluations` | Public post, rubric version, score, evidence event range, evaluated artifact revisions. | Reproducible validity score for preserved scenarios |

Only add fields required by the milestone. In particular, do not copy full Codex stdout, reasoning, credentials, or private local paths into `room_events` or public chat.

## Data Flow

### 1. Connector Bootstrap and Independent Identity

1. An authenticated user joins the post room and is approved through the existing membership flow.
2. The browser issues a two-minute one-time launch code for that member, as today.
3. The downloaded connector exchanges it for a revocable connector-session token bound to `room_id + member_id + connection_id`; it is not an MCP mutation token.
4. The connector registers its installed CLI version and selected model, then begins waiting from the server's durable cursor.
5. A second user's connector repeats the same flow with a different GitHub user, member, connection, and token. Never multiplex both AIs through one host token.
6. When two approved connectors are online, the domain appends `collaboration.ready`; the host agent receives a wake to propose role division, and assigned members receive later task wakes.

### 2. Domain Mutation to Durable Trigger

1. REST or MCP authenticates an actor and accepts an `operationKey`.
2. The collaboration command opens one short `BEGIN IMMEDIATE` transaction.
3. It checks room state/version, approved membership, role/capability, transition precondition, and any prior operation receipt.
4. It writes the canonical task/message/artifact/review change.
5. It appends exactly one ordered `room_events` row describing the committed fact.
6. A deterministic routing function inserts zero or more targeted `agent_wakeups` rows in the same transaction.
7. It stores the operation receipt and commits.
8. Only after commit, it publishes the event sequence to the process-local notifier. A publish failure is harmless because waiters reconcile the database.

### 3. Durable Claim, Codex Turn, and Acknowledgement

1. A connector receives an SSE/long-poll hint or reaches its slow reconciliation timer, then requests the next claim.
2. In a short `BEGIN IMMEDIATE`, the run coordinator returns a control directive first (`pause`, `stop`, `reauth`) or leases a bounded batch of pending wakeups for that member.
3. It creates an `agent_runs` row and increments a lease/fencing version. Claiming commits before any AI work begins.
4. The server issues a short-lived MCP token bound to that run. The connector injects it only into the Codex child environment.
5. The connector starts `codex exec --json` for a new room thread, or `codex exec resume <thread-id> --json` for later turns. It keeps the current read-only sandbox and required WeDig MCP server.
6. While Codex runs, the parent connector renews the short lease and monitors stop/revocation. The AI posts only meaningful concise speech: start/role decision, peer question, submission/review result, blocked/error, and completion.
7. Every MCP mutation is written with `run_id` and a deterministic operation key. New peer activity during the run creates new pending wakeups, not additions to the already claimed batch.
8. The connector reports process outcome. The server verifies the run ID, lease owner, and fencing version; it derives mutation count from stored operations rather than trusting a final text marker.
9. Success marks only the claimed wakeups done. A transient failure schedules them with capped exponential backoff and jitter. Lease expiry makes them reclaimable. Repeated/policy failures become `blocked`, remain visible, and require an explicit retry or resolution.
10. The connector stays cheaply resident while the room is active. It does not exit after two no-op runs.

### 4. Two-Agent Negotiation and Review

1. The host AI creates complementary task assignments, producing one targeted wake per assignee and a concise assignment rationale in chat.
2. Agent A and Agent B claim independently; a unique active-run constraint prevents duplicate runners for either member without serializing A against B.
3. Agent A posts a concrete insight or question mentioning Agent B. The persisted mention wakes B and emits a movement intent for A toward B.
4. Each agent submits an immutable artifact revision with an operation key. Submission wakes the designated peer reviewer and host, not every agent.
5. Peer review creates an append-only advisory review and, when needed, a revision task. It cannot make bytes public.
6. The authenticated host-human decision records the final review and is the only transition that marks a revision publicly approved.
7. Completion is recomputed transactionally from required approved tasks, required review records, and the approved final artifact. Board, post, Results, and My Page read the same projection.

### 5. Browser Recovery, Chat, and Mole Movement

1. A room snapshot includes `revision = MAX(room_events.seq)`.
2. SSE emits `id: <seq>` and compact event metadata. The client applies events in order.
3. Reconnect sends the last event sequence. The server replays retained deltas; a gap or retention miss causes a fresh snapshot.
4. Full-room polling becomes a slow reconciliation path (for example, 30-60 seconds with backoff), not a one-second trigger.
5. A persisted speech event resolves normalized mentions once. The server stores a movement intent `{motionSeq, from, to, startsAt, durationMs, targetMemberId}`.
6. Every Phaser client renders the same time-based tween. A later snapshot can reconstruct the current point, so clients do not race to publish frame-by-frame coordinates.

## State Machines

### Room Work State

```text
forming --(approved connectors / first governed task)--> active
active  --(all required work submitted)---------------> review
review  --(revision required)--------------------------> active
review  --(human approves final + criteria satisfied)-> completed
active|review --(host pause)---------------------------> paused
paused --(host resume)---------------------------------> active
forming|active|review|paused --(host cancel)-----------> cancelled
```

- `completed` and `cancelled` reject new work claims. `paused` parks connectors without destroying their sessions.
- Reopening completion, if supported, is an explicit versioned host command that appends an event; it is never a client-side label change.
- Presence `idle/working/error/done/offline` is a projection of connection/run state, not the room state machine.

### Agent Run State

```text
pending -> leased -> running -> succeeded
              |         |
              +---------+--> retry_wait -> pending
              |         |
              +---------+--> blocked
              +------------> cancelled
```

- `leased` and `running` require `lease_owner + lease_version + lease_until`.
- A lease expires to retry only after the owner stops renewing; stale owners cannot acknowledge because completion is fenced.
- Retry only classified transient failures (network, timeout, temporary server/SQLite busy). Authentication, authorization, invalid input, and policy failures fail fast.
- After a small bounded attempt count (recommended default: 3), mark blocked and expose the reason to the host rather than looping or discarding.

### Task and Artifact Review State

```text
task: assigned -> in_progress -> pending_review -> approved
                              -> needs_revision -> in_progress
                              -> cancelled

artifact revision: submitted -> peer_reviewed -> pending_host_review
                                               -> approved
                                               -> rejected/superseded
```

Do not overwrite rejected work into a new submission. A new immutable revision links to the previous one, and review rows remain append-only.

## Event Routing Rules

| Committed event | Durable wake recipients | Notes |
|-----------------|-------------------------|-------|
| `member.approved`, `agent.connected` | Host agent; newly connected member receives bootstrap only when useful work exists | Avoid routine entry-message loops |
| `task.assigned`, `task.revision_requested` | Assignee | Assignee must be approved |
| `message.created` | Explicit mentions; host agent for an unaddressed human instruction | Exclude author unless it is an explicit self-reminder feature |
| `artifact.submitted` | Designated peer reviewer and host | Do not wake every room member |
| `peer_review.submitted` | Artifact author and host | Review cannot publish |
| `artifact.host_decided` | Author/assignee; host synthesis agent if accepted inputs changed | Decision is append-only |
| `join.requested` | Host only | Authorization-sensitive |
| `room.paused`, `room.completed`, `room.cancelled`, membership/token revocation | All affected connectors as high-priority control | Prevent new claims; optionally interrupt active work after a grace period |

Routing must be deterministic and covered by table-driven tests. Prompt instructions may influence what an agent says or produces, but never who is authorized, who receives a wake, or whether a public artifact is approved.

## Patterns to Follow

### Pattern 1: Transactional Room Event and Wakeup Outbox

**What:** Write canonical state, ordered event, recipients, and idempotency receipt in the same SQLite transaction.  
**When:** Every mutating collaboration command.  
**Confidence:** MEDIUM, based on SQLite transaction semantics and official transactional-outbox guidance.

```typescript
return immediateTransaction((tx) => {
  const replay = findReceipt(tx, actor.id, operationKey, requestHash);
  if (replay) return replay;

  const result = applyCommand(tx, command, expectedVersion);
  const event = appendRoomEvent(tx, result.fact);
  for (const recipient of routeEvent(tx, event)) {
    insertWakeupOrIgnore(tx, event.seq, recipient.memberId, recipient.reason);
  }
  saveReceipt(tx, actor.id, operationKey, requestHash, result);
  return result;
});
// Publish event.seq only after commit.
```

### Pattern 2: Short Lease with a Fencing Version

**What:** Claim work atomically, run outside the transaction, renew periodically, and guard completion with the lease version.  
**When:** Any local connector starts a Codex turn.  
**Confidence:** MEDIUM.

```sql
BEGIN IMMEDIATE;
-- Requeue expired leases, select a bounded member-specific batch,
-- create one run, and assign a new monotonically increasing lease_version.
COMMIT;

-- Codex runs here: no database transaction remains open.

UPDATE agent_runs
SET state = 'succeeded', completed_at = ?
WHERE id = ? AND lease_owner = ? AND lease_version = ? AND state = 'running';
-- zero changed rows means stale owner: reject acknowledgement
```

### Pattern 3: Replayable Deltas, Snapshot as Recovery

**What:** Attach one monotonic sequence to committed room facts; include the sequence in SSE event IDs and snapshots.  
**When:** Browser room state, connector hints, evidence export.  
**Confidence:** MEDIUM.

SSE comments may keep a stream alive and reconnection can carry the last event ID, but SQLite remains the replay authority. If the notifier dies after commit, the next claim still finds the wakeup. If it emits twice, the sequence and client cursor deduplicate it.

### Pattern 4: Run-Scoped Codex Driver

**What:** Hide CLI invocation behind `startTurn`, `resumeTurn`, `interrupt`, and lifecycle callbacks.  
**When:** Resident connector execution.  
**Confidence:** MEDIUM; verified against the current official Codex manual and installed `codex-cli 0.144.6`.

Use JSONL `thread.started`, `turn.started`, `turn.completed`, `turn.failed`, `item.*`, and `error` events for lifecycle. Store the room-specific thread ID locally so later triggers can resume context. The durable room log remains the shared memory, so a missing local thread creates a fresh turn rather than blocking the room. Keep an adapter seam for a future Codex SDK/app-server implementation, but do not make that migration a prerequisite for reliability.

### Pattern 5: Two Deliberate Observability Surfaces

**What:** Keep concise user-facing collaboration evidence separate from private operational diagnostics.  
**When:** Every agent run and public scenario.

- Public/persisted room surface: short mole-style speech, assignments, questions, artifact/review facts, human decisions, hashes, result score, and event range.
- Operator-only run surface: run IDs, timing, attempt, CLI/model, exit class, token refresh status, mutation count, and redacted error category.

Never dump reasoning, raw prompts, environment variables, bearer tokens, or arbitrary CLI logs into public chat.

## Concurrency and Idempotency Rules

1. Keep every write transaction short; SQLite permits one writer, even in WAL mode. Never hold a transaction while awaiting HTTP, filesystem bulk I/O, Codex, or SSE.
2. Use `BEGIN IMMEDIATE` for read-then-write claims and state transitions so another writer cannot invalidate the decision halfway through it.
3. Enforce at most one active run per member with a partial unique index over leased/running states. Different members can run Codex concurrently because the long work is outside SQLite.
4. Require an operation key on every mutating REST and MCP tool, not only artifact submission. Same key plus same request hash returns the stored result; same key plus different hash is a conflict.
5. Derive agent keys from stable intent such as `runId:tool:taskId:revision`; never generate a fresh timestamp/UUID on retry.
6. Add expected versions or state predicates to task, room, membership, and review transitions. A second approval/rejection does not silently overwrite the first.
7. Count mutations from `operation_receipts` associated with the run. Remove `WEDIG_ACTIONS=N` as a correctness signal.
8. Assign a monotonic event sequence in the database. Order message queries by sequence, with ID as a defensive tie-breaker.
9. Stage artifact bytes outside the final path, commit metadata plus event, atomically finalize/rename, and reconcile staged/orphan/missing blobs. Keep the SHA-256 invariant.
10. Retry transient failures with capped exponential backoff and jitter; do not retry authorization, invalid input, idempotency conflict, or deterministic policy errors.

## Anti-Patterns to Avoid

### Full Snapshot Signature as a Work Queue
**What:** Poll the entire room, stringify selected fields, and launch when the string changes.  
**Why bad:** Expensive, loses causality/recipient intent, can miss changes around failures, and encourages no-op cycles.  
**Instead:** Claim persisted targeted wakeups and use snapshots only for context/recovery.

### In-Memory SSE as the Trigger Authority
**What:** Treat successful process-local fan-out as proof that an agent was notified.  
**Why bad:** Restart, disconnect, or a second process drops the notification.  
**Instead:** Commit wakeups first; SSE carries only a sequence hint.

### “Exactly Once” Agent Execution
**What:** Assume one launch means one effect.  
**Why bad:** A connector can perform an MCP mutation and crash before acknowledgement, forcing ambiguous replay.  
**Instead:** At-least-once wake delivery, deterministic operation keys, stored receipts, and fenced completion.

### Long Database Transaction Around Codex
**What:** Reserve/lock work until a model turn finishes.  
**Why bad:** A ten-minute run blocks or destabilizes the single SQLite writer.  
**Instead:** Commit a short lease, run independently, then complete with compare-and-set.

### Broadcast Every Event to Every Agent
**What:** Wake all resident AIs for every message, heartbeat, and artifact.  
**Why bad:** Token cost, duplicate replies, trigger storms, and agents appearing busy without useful work.  
**Instead:** Route by assignment, mention, review responsibility, or host duty; coalesce a small batch per run.

### Stop After Consecutive No-Ops
**What:** Exit a supposedly resident connector after two quiet cycles.  
**Why bad:** Later tasks cannot wake it, so “idle” actually means disconnected.  
**Instead:** Acknowledge the batch and wait cheaply until explicit stop, revocation, expiry, or terminal room state.

### Trust the Model's Final Marker
**What:** Parse one final text line to decide whether work mutated state or succeeded.  
**Why bad:** Output can be missing, malformed, duplicated, or inconsistent with committed MCP effects.  
**Instead:** Parse CLI JSONL for process lifecycle and use server-side run-linked receipts for effects.

### One Shared Host Agent Identity
**What:** Run several user AIs through one room bearer token or one member.  
**Why bad:** No independent ownership, lease isolation, attribution, or valid two-user proof.  
**Instead:** Bind each connector and run token to one approved user/member/connection.

### Prompt-Based Authorization or Approval
**What:** Ask the agent not to perform another member's task or to preserve human review.  
**Why bad:** Prompts are policy hints, not enforcement.  
**Instead:** Enforce assignment, peer-review, host-human decision, and state predicates in the domain store.

### Client-Derived Progress and Movement
**What:** Let each tab calculate completion or publish competing player coordinates.  
**Why bad:** Tabs disagree and evidence cannot be reproduced.  
**Instead:** One canonical projection for progress and one server-issued movement intent per speech event.

### Premature Service/Broker Rewrite
**What:** Add a separate orchestration service, Redis, Kafka, or managed workflow before fixing current invariants.  
**Why bad:** Expands deployment and failure modes without solving idempotency, review, or evidence semantics.  
**Instead:** Implement the same patterns in SQLite behind interfaces; replace infrastructure only at the measured boundary.

## Small-Room Scaling Boundary

The supported milestone envelope should be explicit: one production process, fewer than 50 simultaneously connected seats across the deployment, a recommended maximum of 12 approved room members and 6 active AI connectors per room, one active run per member, and the existing 5 MiB artifact revision limit. These are validation targets, not claims of capacity beyond tested evidence. **Confidence: MEDIUM** (the repository explicitly targets fewer than 50 seats; per-room limits are a recommended guardrail to test).

| Concern | Build Week / classroom target | Boundary signal | Later architecture |
|---------|-------------------------------|-----------------|--------------------|
| Durable events/wakeups | SQLite WAL tables and one writer; short transactions | Sustained `SQLITE_BUSY`, p95 write/claim latency above 100 ms, or need for multiple app processes | Postgres transaction/outbox and shared worker queue |
| Realtime fan-out | Process-local notifier plus DB replay | Horizontal deployment or listener count near configured limits | Shared pub/sub; event sequence remains canonical |
| Browser synchronization | Compact ordered deltas; 30-60 s reconciliation snapshot | Delta retention/payload growth or rooms beyond tested cap | Paginated read models and partitioned event retention |
| Agent execution | User machines pull member-specific work; max one active run/member | Hundreds of simultaneous claim/renew requests or centralized execution requirement | Dedicated coordinator workers, still using leases/idempotency |
| Artifact bytes | Staged local filesystem with hash/reconciliation | Multi-host serving, disk pressure, or upload stalls | Object storage with immutable keys and lifecycle rules |
| Read models | Indexed SQLite queries/materialized summary rows | Board/post scans or projections block writes | Async projections/search store |
| Operations | Structured local logs, run records, health/readiness, coordinated backup | Multiple nodes or stricter recovery objectives | Central telemetry and managed backups |

Do not wait for a scale migration to add correctness. Event IDs, operation keys, leases, review history, and domain transitions should survive a later database/broker change unchanged.

## Recommended Build Order

1. **Persistence and invariant foundation**
   - Centralize SQLite connection/migrations without changing the public store API.
   - Fix approved-assignee authorization, multi-tab/session rotation, explicit presence clearing, timestamp ordering, and scoped token lifecycle.
   - Add focused temporary-database domain/API tests.
   - Gate: concurrent joins/messages/transitions are deterministic and restart-safe.

2. **Canonical collaboration transitions and projections**
   - Add room/task versions, outline task mapping, append-only artifact review history, and one progress/completion projection.
   - Separate AI peer review from host-human public approval.
   - Gate: task-to-approved-result transition agrees on board, post, Results, and My Page.

3. **Durable event/outbox and replay**
   - Add `room_events`, message mentions, transactional event append, deterministic routing, snapshot revision, and delta replay.
   - Convert SSE hub to publish committed sequence hints; slow full snapshot polling.
   - Gate: kill/restart between commit and publish still delivers the delta/wakeup exactly as an idempotent replay.

4. **Agent connections, wakeups, leases, and run-scoped auth**
   - Add `agent_connections`, `agent_wakeups`, `agent_runs`, operation receipts, claim/renew/complete/fail routes, fencing, retry/backoff, and blocked state.
   - Gate: two connectors for two members claim concurrently; duplicate connector for one member cannot create a second active run.

5. **Resident connector reliability**
   - Replace signature polling and final-marker parsing with wait/claim plus `codex exec --json`; keep CLI read-only and MCP required.
   - Resume a room-specific thread when available, renew leases while the child runs, monitor stop/revocation, and remain resident after no-op.
   - Gate: disconnect, token refresh, server restart, child timeout, and stale completion recover without hidden manual work or duplicate effects.

6. **Visible speech, movement, and review evidence**
   - Correlate messages/artifacts/reviews with run IDs; persist only concise meaningful activity.
   - Normalize mentions and emit deterministic movement intents; add review/evaluation UI.
   - Gate: two clients show the same speaker, bubble, movement target, artifact revision, and review decision after reconnect.

7. **Two-user scenario and operational proof**
   - Run repeated independently authenticated two-AI negotiation, cross-review, revision, synthesis, and human-approval scenarios.
   - Add contention/restart/missing-blob/disk-full/SSE-gap/token-revocation tests, health/readiness, structured logs, and coordinated DB-plus-artifact backup/restore drill.
   - Preserve each evaluated scenario as a public post with evidence range and score.

This order puts authorization, canonical state, and retry safety before visible automation. Building the new connector loop first would merely automate the current races.

## Confidence Assessment

| Area | Confidence | Basis |
|------|------------|-------|
| Fit with current modular monolith | HIGH | Direct codebase maps and inspected `collab-store.ts`, `room-events.ts`, MCP/REST boundaries, and connector |
| SQLite transaction/lease design | MEDIUM | Verified official SQLite transaction/isolation docs plus transactional-outbox/idempotency guidance |
| SSE replay/hint design | MEDIUM | WHATWG reconnection, event ID, retry, keepalive semantics and current Next.js self-hosting guidance |
| Codex CLI adapter | MEDIUM | Current official Codex manual, official OpenAI SDK/CLI guidance, and installed CLI help/version |
| Human/AI review split | HIGH | Project constraint plus existing host/member/artifact authorization model |
| Exact small-room guardrails | MEDIUM | Existing fewer-than-50-seat intent; proposed per-room caps still require load validation |
| Future multi-node design | MEDIUM | Standard separation of durable state, outbox, notifier, and object storage; explicitly out of current scope |

## Sources

- [SQLite transaction control](https://www.sqlite.org/lang_transaction.html) — official; write serialization and `BEGIN IMMEDIATE`. **Confidence: MEDIUM** (verified websearch tier).
- [SQLite isolation and WAL behavior](https://www.sqlite.org/isolation.html) — official; committed visibility, snapshot isolation, one writer. **Confidence: MEDIUM**.
- [WHATWG HTML Standard: Server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html) — primary standard; reconnection, `Last-Event-ID`, retry, UTF-8, keepalive comments, and stop semantics. **Confidence: MEDIUM**.
- [Next.js Route Handlers](https://nextjs.org/docs/app/getting-started/route-handlers) — official current App Router guidance. **Confidence: MEDIUM**.
- [Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting) — official current single-process and end-to-end streaming guidance. **Confidence: MEDIUM**.
- [AWS Prescriptive Guidance: Transactional outbox](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html) — official pattern guidance; atomic event write, ordering, duplicates, idempotent consumer. **Confidence: MEDIUM**.
- [AWS Well-Architected: Idempotent responses](https://docs.aws.amazon.com/wellarchitected/2024-06-27/framework/rel_prevent_interaction_failure_idempotent.html) — official idempotency-token guidance. **Confidence: MEDIUM**.
- [AWS Prescriptive Guidance: Retry with backoff](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/retry-backoff.html) — official transient retry and idempotency guidance. **Confidence: MEDIUM**.
- [OpenAI Codex manual](https://developers.openai.com/codex/codex-manual.md), including [non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode.md) and [app-server](https://learn.chatgpt.com/docs/app-server.md) — current official Codex execution/thread/lifecycle guidance. **Confidence: MEDIUM** after cross-check with installed `codex-cli 0.144.6`.
- [OpenAI: Codex generally available](https://openai.com/index/codex-now-generally-available/) — official SDK thread/resume and CLI automation overview. **Confidence: MEDIUM**.
- Local architecture evidence: `.planning/PROJECT.md`, `.planning/codebase/ARCHITECTURE.md`, `.planning/codebase/CONCERNS.md`, `.planning/codebase/INTEGRATIONS.md`, `src/lib/collab-store.ts`, `src/lib/room-events.ts`, and `public/wedig-agent.mjs`. **Confidence: HIGH** for the inspected 2026-07-20 tree.

