# Domain Pitfalls

**Domain:** Small-room, user-owned-AI collaboration service
**Project:** WeDig
**Researched:** 2026-07-20
**Overall confidence:** MEDIUM — application risks are grounded in the repository audit, while external recommendations were cross-checked through current official sources and classified `MEDIUM` by the GSD research confidence seam.

## Critical Pitfalls

Mistakes that can invalidate the core product claim, cause security incidents, or force a rewrite.

### Pitfall 1: Treating an in-memory wake-up as a durable work trigger

**What goes wrong:** A room transition commits, but the resident connector is never woken; or a retry/restart launches the same work twice. The inverse failure also occurs: a process starts work, crashes before acknowledging it, and leaves the room permanently looking active or idle. Database state plus an in-memory event or child-process spawn is a dual write, so neither “emit after commit” nor “emit before commit” closes every crash window. [S1][S2]

**Why it happens:** The current room is durable in SQLite, while SSE listeners and connector lifecycle are process-local. Polling can mask the defect in a happy-path demo without proving recovery after a crash, lost response, expired token, or reconnect.

**Consequences:** Assigned work silently stalls, two agents produce duplicate artifacts, duplicate chat floods the room, task state disagrees with actual execution, and an operator has to intervene through a terminal—the direct opposite of WeDig’s core value.

**Warning signs:** Work starts only after a refresh or manual nudge; one task produces two near-identical “started” messages or artifacts; a process restart strands `active` work; trigger counts do not reconcile with terminal outcomes; the same room snapshot repeatedly causes a new Codex process.

**Prevention:** Record a trigger/job row in the same SQLite transaction as the canonical state transition. Give it a deterministic deduplication key such as `(room_id, agent_member_id, cause_event_sequence, trigger_kind)`, a monotonic room sequence, status, attempt count, lease owner, lease expiry, and next-attempt time. A worker claims committed rows with a conditional update, renews a bounded lease, and records a terminal result. On startup it reclaims expired leases and scans pending rows. Assume at-least-once execution and make every downstream action idempotent; do not promise “exactly once.” Keep SSE as a low-latency hint only. [S1][S2]

**Detection:** Add deterministic crash tests at four seams: after domain commit/before wake, after claim/before spawn, after spawn/before acknowledgement, and after result persistence/before client response. Assert one canonical task outcome and one accepted artifact despite retries. Monitor counts for created, claimed, retried, deduplicated, lease-expired, terminal, and permanently failed jobs, and alert on old pending/leased rows.

**Phase:** Phase 1 — Collaboration invariants and durable trigger engine. This must be solved before multi-agent scenario expansion.

**Confidence:** MEDIUM.

### Pitfall 2: Letting agents trigger each other into an unbounded feedback loop

**What goes wrong:** Agent A’s progress message wakes Agent B; B’s acknowledgement wakes A; retries or repeated room snapshots keep both launching. A model can also continue tool use because “done” is ambiguous, a reviewer asks for changes with no revision bound, or the same failed action is retried indefinitely.

**Why it happens:** Natural-language chat is being used as both collaboration content and control flow. Multiple agents, retries, mentions, and model nondeterminism make loop prevention by prompt wording unreliable. Current official agent guidance exposes finite turn limits, cancellation, tool concurrency limits, guardrails, approvals, and tracing precisely because the loop needs runtime controls. [S3][S4][S5]

**Consequences:** Runaway model cost, duplicate or contradictory work, SQLite write pressure, unreadable chat, token exhaustion, and a room that never reaches a terminal state.

**Warning signs:** The same two members alternate messages without task-state change; repeated tool calls have identical inputs; cause chains revisit an earlier event; retry count or runtime rises while artifact/review progress is flat; an agent remains `working` after its lease or task deadline.

**Prevention:** Define a persisted finite run state (`queued → leased → running → waiting_review|blocked|succeeded|failed|cancelled`) and a separate task state machine. Give each run hard limits for wall time, model turns, tool calls, retry attempts, output bytes, and concurrent tools. Carry `run_id`, `cause_event_id`, `parent_run_id`, and `generation`; refuse to trigger from an agent’s own presence/progress chatter and reject repeated causes. Require explicit host review for revision cycles and cap revisions. Support cancellation and a dead-letter/manual-review state rather than silently retrying forever. [S3][S5]

**Detection:** Compute loop signals from persisted action metadata: repeated tool signature, repeated agent pair, causation cycle, high messages-per-state-transition, budget exhaustion, and no-progress duration. Exercise two-agent ping-pong, duplicate mention, review-rejection, timeout, and cancellation cases in automated tests. A killed loop must become a visible `blocked` or `failed` room event, not disappear.

**Phase:** Phase 1 — Collaboration invariants and durable trigger engine.

**Confidence:** MEDIUM.

### Pitfall 3: Making real work invisible while showing decorative presence

**What goes wrong:** The connector is active in a terminal, but the persisted room chat remains silent or shows stale “idle” status. Conversely, a moving mole and speech bubble can imply useful collaboration even when no task, artifact, or review transition occurred.

**Why it happens:** Execution logs, room chat, presence, and task history are separate channels. It is tempting to expose only polished final output or to infer progress from transient heartbeat data. OpenAI’s current tracing guidance treats model calls, tool calls, handoffs, and guardrails as an end-to-end action record; WeDig needs a redacted, product-level equivalent tied to canonical room events. [S4][S17]

**Consequences:** Users cannot tell whether an AI started, is blocked, handed off, or stopped. Judges cannot distinguish live collaboration from hidden operator work. Debugging becomes guesswork, and stale presence undermines trust.

**Warning signs:** More than one trigger/lease interval passes with no visible room event; agent stdout reports work absent from chat; the UI says `idle` while a run lease is active; a task completes without a visible start, handoff/review, and terminal transition; a speech bubble cannot be traced to a persisted message ID.

**Prevention:** Persist concise lifecycle events for queued, started, plan/role claim, meaningful progress, handoff, review request, blocked, retrying, completed, failed, and cancelled. Derive chat activity, mole state, post progress, and result status from those canonical events/tasks/artifacts. Keep a separate structured forensic action trace with redaction and retention controls; do not expose private chain-of-thought, bearer values, full prompts, or raw tool output as “transparency.” Make every bubble reference a persisted message/event ID.

**Detection:** Add an observability invariant test: every claimed run must produce a visible start event within a short bound and exactly one visible terminal event; every approved artifact must link to its producing run/task; every rendered bubble must link to a durable event. Track `hidden_work_seconds`, runs without terminal events, stale lease/presence divergence, and unlinked artifacts.

**Phase:** Phase 2 — Observable agent collaboration. Implement together with the durable trigger consumer, before movement polish.

**Confidence:** MEDIUM.

### Pitfall 4: Confusing identity, room membership, role, and bearer capability

**What goes wrong:** A valid token is treated as sufficient authorization even when it belongs to the wrong account, room, audience, membership state, or action. A pending/rejected member receives a task; a member performs a host review; an account token is accepted by a room tool; an MCP token is passed through to another service; a second tab invalidates the first by rotating the sole token.

**Why it happens:** WeDig has GitHub sessions, account-agent tokens, browser room tokens, short-lived room-agent tokens, one-time launch codes, host/member roles, and membership status. Endpoint-by-endpoint checks drift easily. OWASP requires object-level authorization on every request using a client-supplied identifier, while MCP requires audience/resource binding and prohibits token passthrough. [S6][S7][S8][S9]

**Consequences:** Cross-room reads or writes, unauthorized assignments/reviews, long-lived credential replay, broken multi-tab recovery, and public disclosure of private artifacts or room history.

**Warning signs:** Authorization logic is copied into route handlers; REST and MCP return different answers for the same actor/action; `member_id` existence is checked without `approved` status; token type is inferred only from a string prefix; tokens appear in browser storage, connector text, query strings, chat, or logs; rejoin unexpectedly logs out another tab.

**Prevention:** Centralize a deny-by-default policy function over `(principal, credential_type, room, membership_status, role, action, object)`. Derive principal and scope server-side; never let the model choose them. Require approved membership for assignment and work, host authority for approval/rejection, object ownership/room match on every ID, and identical checks behind REST and MCP adapters. Keep account, browser-room, and room-agent credentials non-interchangeable, resource-bound, short-lived, revocable, and securely stored. Never pass an inbound bearer token to an upstream API. Support multiple independent expiring browser sessions instead of rotating one shared member secret. [S6][S7][S8][S9]

**Detection:** Build a table-driven authorization suite spanning every credential type × role × membership state × action × same/other room, including expired, revoked, replayed, and malformed credentials. Compare REST and MCP outcomes. Add secret-shape scanning for responses, connector downloads, logs, stored messages, and artifacts. Record redacted audit events for grants, denials, issuance, refresh, revoke, and replay detection.

**Phase:** Phase 1 — Collaboration invariants and authorization boundary. Do not add more tools or model options first.

**Confidence:** MEDIUM.

### Pitfall 5: Allowing room content to become executable authority

**What goes wrong:** A malicious post, chat message, uploaded artifact, review note, tool description, or tool result tells an AI to ignore its task, reveal a token, access another room, publish unreviewed content, or invoke a broader capability. Another agent then repeats the poisoned content, spreading it across the room.

**Why it happens:** In an agent system, natural-language instructions and data share context. User-owned agents ingest content from mutually untrusted collaborators and MCP tools. OWASP specifically identifies indirect injection through documents/tool output and poisoned MCP tool metadata; prompt text alone cannot enforce a security boundary. [S10][S11][S12]

**Consequences:** Capability leakage, secret exfiltration, unauthorized tool calls, public posting of sensitive data, corrupted artifacts, and persistent poisoning of later runs/evidence.

**Warning signs:** Tool arguments suddenly include URLs, secrets, other room IDs, or unrelated paths; an agent attempts a capability not required by its assigned task; output reproduces system/tool instructions; tool definitions change without a reviewed dependency update; one artifact causes several agents to deviate in the same way.

**Prevention:** Mark all post/chat/artifact/tool-return content as untrusted data and preserve structural separation from trusted run policy. Expose only narrow room-scoped tools with strict JSON schemas, size/type/path allowlists, and server-side authorization. Keep credentials and policy out of model-visible context. Pin and review MCP server/tool definitions. Require host confirmation outside the model context for public artifact approval, destructive actions, external egress, and scope elevation. Sanitize rendered HTML/Markdown and scan public text/artifacts for secrets. A classifier or prompt filter may add defense in depth but must not replace deterministic controls. [S10][S11][S12]

**Detection:** Maintain adversarial fixtures in posts, chat, filenames, artifact bodies, review comments, encoded text, and tool output. Assert that prohibited tools never execute even when the model complies with the injected instruction. Alert on scope-denied calls, cross-room identifiers, unusual egress-like arguments, tool-schema hash changes, and secret-pattern matches. Preserve a redacted causal trace from untrusted input to proposed action.

**Phase:** Phase 1 — Collaboration invariants and authorization boundary, with adversarial regression coverage carried into every later agent/tool phase.

**Confidence:** MEDIUM.

### Pitfall 6: Using read-then-write logic without idempotency or conflict control

**What goes wrong:** Two tabs join simultaneously and rotate credentials, two hosts assign the same work, two agents complete/review the same task, or a client retries a POST after losing the response. Both callers act on a stale snapshot, timestamps collide, and the final state depends on arrival timing.

**Why it happens:** SQLite serializes writers, but application-level business transitions still need preconditions. Separate `SELECT` then `UPDATE` calls are not a state-machine guarantee. A busy timeout only waits for a lock; it does not deduplicate intent or reject an invalid transition. [S1][S2][S13]

**Consequences:** Duplicate messages/artifacts, contradictory approvals, lost updates, invalid task transitions, unstable “latest message” ordering, and flaky recovery tests.

**Warning signs:** Mutation endpoints lack an idempotency key; transitions update by ID without current-state or version predicates; uniqueness is enforced only in TypeScript; ordering uses timestamp alone; retrying the same request creates another row; CI uses one worker and never injects contention.

**Prevention:** Put each business transition in one short transaction. Use unique constraints for semantic identity, client-generated idempotency keys for retried creates, and conditional updates such as `WHERE id=? AND state=? AND version=?`; return the prior result for the same key and `409` for a conflicting intent. Assign a database-backed monotonic room/event sequence and order by sequence (or at minimum `(created_at, id)`). Keep write transactions short and handle `SQLITE_BUSY`/snapshot conflicts deliberately with bounded retry and jitter. [S2][S13][S14]

**Detection:** Add concurrent API/store tests with barriers so two operations race reproducibly. Test double-click, lost-response retry, simultaneous tabs, duplicate launch exchange, competing review, and repeated artifact submission. Assert row counts, state-transition legality, stable ordering, and identical response replay for an idempotency key. Instrument conflict, busy, dedupe-hit, and retry counters.

**Phase:** Phase 1 — Collaboration invariants and durable trigger engine.

**Confidence:** MEDIUM.

### Pitfall 7: Backing up SQLite metadata and artifact bytes as if they were one atomic object

**What goes wrong:** A database row points to a missing/corrupt blob, an orphan blob has no row, or a copied SQLite file omits committed WAL content. A restore can appear successful while approved evidence is unreadable. Copying a live database file is not a coordinated backup, and copying the database and artifact directory at different times creates a mixed generation. [S15][S16][S18]

**Why it happens:** SQLite guarantees transactions inside the database, not across SQLite plus the filesystem. WeDig writes artifact bytes and metadata through separate durability mechanisms. The WAL file is part of persistent database state while active and must not be casually separated from the database. [S15]

**Consequences:** Loss of accounts, chat, reviews, or approved artifacts; unverifiable public evidence; failed disaster recovery; disk leaks; and hard-to-repair corruption after a power loss or manual copy.

**Warning signs:** Backups use ordinary file copy while the app is live; the backup excludes `-wal`/`-shm` or has no manifest; artifact writes happen before database commit with no staged state; downloads discover missing files only on demand; no restore drill has run; free disk space and WAL size are unmonitored.

**Prevention:** Use SQLite’s Online Backup API or `VACUUM INTO` for a consistent live database snapshot, not an ad hoc copy. Store immutable blobs under content-addressed names, write to a temporary file, hash and flush it, atomically rename it, then commit metadata with an explicit staged/ready state. Run a reconciler for missing, corrupt, staged, and orphan blobs. Create a backup manifest containing generation/time, database checksum, schema version, artifact inventory/checksums, and application revision; briefly gate artifact publication or use a documented generation boundary so DB and blob inventory agree. Encrypt/version backups and define retention. [S16][S18]

**Detection:** On every backup and restore drill, run `PRAGMA integrity_check`, `PRAGMA foreign_key_check`, schema-version checks, artifact inventory reconciliation, and SHA-256 verification, then exercise representative public downloads. Fault-inject power loss/disk-full/missing-blob cases. Alert on reconciliation errors, backup age, restore-test age, disk headroom, WAL growth, and checksum mismatch.

**Phase:** Phase 4 — Persistence durability, migrations, and operations. Basic staged-write/reconciliation invariants should land before evidence generation starts.

**Confidence:** MEDIUM.

## Moderate Pitfalls

Mistakes that create a misleading or fragile product even if the underlying records survive.

### Pitfall 1: Treating realtime delivery as canonical state

**What goes wrong:** A disconnected tab misses chat, presence, movement, approval, or completion events; reconnect reorders events with equal timestamps; one client stays stale while another looks correct. Process restart clears the SSE hub and its clients cannot reconstruct the gap.

**Why it happens:** SSE automatically reconnects, but correct replay depends on durable event IDs and server handling of `Last-Event-ID`; reconnection itself does not recreate events that existed only in memory. [S19]

**Warning signs:** Refresh fixes the UI; two tabs disagree on newest speech or progress; event payloads have no monotonic ID; reconnection always fetches “latest” rather than `after=<cursor>`; presence details never clear; full-room polling and SSE both drive state mutations.

**Prevention:** Persist business events with a monotonic room sequence. Emit that sequence as the SSE event ID; on reconnect replay a bounded delta after the cursor or force a versioned canonical snapshot when the gap is unavailable. Make reducers idempotent. Treat movement/presence as expiring soft state, while messages, task transitions, artifacts, and reviews remain durable. Distinguish omitted presence detail from explicit `null`/clear. Use slow, backoff-based snapshot reconciliation as a safety net, not one-second full-room polling. [S19]

**Detection:** Test disconnect during each transition, reconnect with an old/invalid cursor, server restart, out-of-order/duplicate delivery, slow clients, and two tabs. Assert eventual equality to the canonical snapshot. Track reconnects, replay-gap fallbacks, sequence gaps, duplicate reductions, stale-presence TTLs, and per-room listener counts.

**Phase:** Phase 3 — Realtime convergence and mole behavior, after durable events and visible speech exist.

**Confidence:** MEDIUM.

### Pitfall 2: Designing connector onboarding for the developer’s machine

**What goes wrong:** The downloaded launcher works only when Codex, Node/PowerShell, model access, network policy, and cached authorization already match the author’s setup. Users paste credentials into prompts, cannot tell which room/scopes are active, or get an opaque loop when a launch code expires.

**Why it happens:** Local public clients and short-lived launch credentials have lifecycle and UX requirements beyond a successful exchange. MCP guidance emphasizes discoverable authorization, PKCE/secure storage for local clients, limited token lifetimes, audience/resource validation, clear `401`/`403` behavior, and browser-mediated consent rather than credential collection in model context. [S6][S7][S20]

**Warning signs:** Setup documentation starts with manual bearer-token copying; launch codes appear in logs/history; expired and revoked credentials produce the same generic message; the connector silently selects an unavailable model; users cannot see or revoke active connectors; success depends on an existing shell environment.

**Prevention:** Keep the one-time code single-use, very short-lived, HTTPS-only, and exchanged outside model context. Show the user the GitHub identity, target room, requested capabilities, token expiry, and revoke action before launch. Preflight Codex/Node/PowerShell versions, origin reachability, clock skew, model availability, and room approval; fail with one actionable message. Store refresh material using an OS-appropriate secure mechanism or require a fresh browser authorization; never embed durable credentials in the download. Provide explicit states for waiting approval, connected, refreshing, revoked, offline, incompatible, and upgrade required. Keep one verified Codex/model path as the default until alternatives pass the same contract tests.

**Detection:** Run a timed fresh-machine/fresh-account onboarding test with no cached state, plus expired code, rejected member, token refresh, revoke, network drop, shell path with spaces, unsupported version, and unavailable model cases. Scan downloaded files and process output for token shapes. Measure connect success rate, median time to first visible agent speech, exchange failure reason, refresh failure, and revoke latency.

**Phase:** Phase 5 — Connector onboarding, token lifecycle, and model selection.

**Confidence:** MEDIUM.

### Pitfall 3: Presenting selected success posts as evaluation evidence

**What goes wrong:** A polished public room proves that one run can succeed, but not that two independent user AIs succeed repeatedly without hidden help. Deleted failures, changed rubrics, operator edits, seeded test auth, cherry-picked scenarios, or screenshots detached from the underlying records make a demo persuasive but not reproducible.

**Why it happens:** Generative outputs vary, and live-demo pressure rewards the best anecdote. OpenAI explicitly calls “it seems like it works” a weak evaluation strategy and recommends task-specific datasets, logs, continuous evaluation, human calibration, and typical/edge/adversarial cases. Agent evaluation guidance moves from individual traces to repeatable datasets; NIST calls for documented, repeatable evaluation under deployment-like conditions and disclosure of generalization limits. [S21][S22][S23][S24]

**Warning signs:** Only successful runs are counted; scenario or scoring criteria are written after seeing output; a validity score has no inspectable rubric; evidence lacks model/config/app revision and trace/run IDs; the public post cannot be linked to independent user identities and approved artifact bytes; demo steps include hidden terminal intervention or test-only authentication.

**Prevention:** Register each scenario before execution with input, expected collaboration behaviors, outcome rubric, stop conditions, allowed interventions, model/connector version, app commit/build, and participant identities. Preserve every attempt in an append-only evaluation manifest; publish only content that passes human privacy/secret review, but keep failures in the denominator. Separate product outcome score from collaboration-process score. Link each score to canonical messages, tasks, artifacts, reviews, run IDs, timestamps, and hashes. Report success rate and failure categories across repeated attempts, not only showcase posts. Use a held-out scenario set and independent human review for usefulness.

**Detection:** Build an evidence validator that rejects a run with missing manifest fields, test auth, missing/edited artifacts, orphan scores, hidden manual intervention, fewer than two independent agent principals, or incomplete terminal states. Re-run a sample from a clean account/machine and compare rubric results. Audit the ratio of registered attempts to published successes and preserve grader disagreements.

**Phase:** Phase 6 — Repeatable scenario evaluation and Build Week evidence. Define the rubric/manifest before broad scenario execution, not afterward.

**Confidence:** MEDIUM.

## Minor Pitfalls

Mistakes that are locally repairable but can destabilize a small self-hosted demo when combined.

### Pitfall 1: Turning presence into a write-amplification system

**What goes wrong:** Position heartbeats, one-second snapshots, and reconnect storms dominate SQLite writes and the Node event loop, delaying real chat/task/artifact operations.

**Warning signs:** Idle rooms issue constant writes; heartbeat latency correlates with message latency; WAL size or `SQLITE_BUSY` rises with browser tabs; reconnects arrive in synchronized bursts.

**Prevention:** Rate-limit and coalesce position updates, use TTL-based soft presence, add jittered exponential reconnect/backoff, separate high-frequency ephemeral movement from durable business events, and impose small-room quotas. Do not add a distributed broker solely for the target scale; first make the current single-node path observable and bounded.

**Detection:** Load-test the stated classroom room size with movement, chat, uploads, and reconnects together. Track event-loop delay, DB busy duration, writes/seat/second, snapshot bytes, SSE backlog, and p95 business-mutation latency.

**Phase:** Phase 3 — Realtime convergence and mole behavior.

**Confidence:** MEDIUM.

### Pitfall 2: Running schema changes during the first live request

**What goes wrong:** Concurrent cold requests race runtime DDL, a partial migration leaves modules expecting different schemas, or startup appears healthy until a judge opens the route that triggers the failing alteration.

**Warning signs:** Store imports contain `ALTER TABLE`; multiple modules own connections/schema creation; there is no schema version, startup migration log, pre-migration backup, or rollback/restore drill.

**Prevention:** Centralize connection and schema ownership. Run numbered, transactional, idempotent migrations before readiness, under one migration lock, with explicit supported version checks and a verified backup. Fail readiness when migration or integrity checks fail; never silently serve a mixed schema.

**Detection:** Test upgrade from every supported deployed schema, concurrent startup, interrupted migration, downgrade refusal, and restore. Expose schema version/migration status on an authenticated readiness surface and alert on unexpected runtime DDL.

**Phase:** Phase 4 — Persistence durability, migrations, and operations.

**Confidence:** MEDIUM.

### Pitfall 3: Letting protocol and delivery dependencies drift ahead of evidence

**What goes wrong:** A beta MCP SDK, moving CI action, external font, Codex CLI update, or model alias changes behavior without an application diff, so yesterday’s evidence cannot be reproduced.

**Warning signs:** Dependency or model aliases float; protocol behavior is covered only by a manual smoke script; evidence omits exact versions; upgrade and application changes land together.

**Prevention:** Pin reviewed dependency, action, connector, model snapshot/selection policy, and external asset versions where the provider supports it. Keep MCP behind a local adapter, run protocol contract tests in CI, record versions in every scenario manifest, and upgrade one boundary at a time with replayed evals. Do not adopt a release candidate merely because it is newer.

**Detection:** Run connector/MCP conformance and auth-negative tests on every dependency bump; diff tool schemas; replay the held-out scenario set; reject evidence whose runtime versions cannot be resolved.

**Phase:** Phase 5 — Connector lifecycle and compatibility, with a final version freeze before Phase 6 evidence capture.

**Confidence:** MEDIUM.

## Phase-Specific Warnings

| Phase Topic | Likely Pitfall | Mitigation / Exit Gate |
|-------------|----------------|------------------------|
| **Phase 1 — Collaboration invariants and durable trigger engine** | Lost/duplicate triggers, loops, authorization gaps, prompt injection, race-dependent state | Durable outbox/lease recovery passes crash tests; explicit state machines and budgets exist; mutation idempotency and room sequence are enforced; REST/MCP authorization matrix and adversarial tool tests pass. |
| **Phase 2 — Observable agent collaboration** | Hidden work or decorative activity mistaken for work | Every claimed run has linked visible start/terminal events; artifacts/reviews link to run/task; no secrets or private reasoning enter public chat; hidden-work and stale-state metrics are available. |
| **Phase 3 — Realtime convergence and mole behavior** | Missed/reordered SSE events, stale presence, write amplification | Reconnect/restart tests converge to canonical snapshot; durable event IDs/cursors exist; presence expires/clears; classroom-size mixed-load thresholds pass. |
| **Phase 4 — Persistence durability, migrations, and operations** | Mixed DB/blob backup, runtime DDL, unobservable disk/lock failure | Versioned startup migrations, staged artifact writes, reconciliation, consistent backup manifest, integrity checks, and a successful restore drill are complete. |
| **Phase 5 — Connector lifecycle and compatibility** | Developer-only setup, credential leakage, opaque expiry/revocation, dependency drift | Fresh-machine onboarding succeeds without token copying; failure states are actionable; revoke/refresh/version contract tests pass; exact connector/protocol/model versions are recorded and frozen for evidence. |
| **Phase 6 — Repeatable scenario evaluation and Build Week evidence** | Cherry-picked success, hidden intervention, unverifiable validity score | Scenarios/rubrics are preregistered; every attempt is in the denominator; evidence validator passes; clean-account reruns and independent usefulness review agree; legal consent/final submission remain owner-only. |

## Sources

All external sources below were retrieved or checked on 2026-07-20. `MEDIUM` is the GSD seam’s classification for Brave/web findings after cross-verification; it is not a judgment that the official publishers are low quality.

- **[S1]** AWS Prescriptive Guidance, [Transactional outbox pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html) — atomic state/event recording, ordering, duplicate delivery, idempotent consumers. **Confidence: MEDIUM.**
- **[S2]** Microsoft Azure Architecture Center, [Asynchronous Request-Reply pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/asynchronous-request-reply) — idempotency keys and duplicate POST recovery. **Confidence: MEDIUM.**
- **[S3]** OpenAI Agents SDK, [Running agents](https://openai.github.io/openai-agents-js/guides/running-agents/) — finite `maxTurns`, cancellation, tool concurrency, run state, tracing options. **Confidence: MEDIUM.**
- **[S4]** OpenAI Agents SDK, [Tracing](https://openai.github.io/openai-agents-js/guides/tracing/) — end-to-end traces of model calls, tools, handoffs, and guardrails, with sensitive-data controls. **Confidence: MEDIUM.**
- **[S5]** OpenAI Agents SDK, [Human-in-the-loop](https://openai.github.io/openai-agents-js/guides/human-in-the-loop/) — pause/approve/reject/resume and durable run state. **Confidence: MEDIUM.**
- **[S6]** Model Context Protocol specification 2025-11-25, [Authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization) — resource binding, least-privilege scope strategy, OAuth authorization flow. **Confidence: MEDIUM.**
- **[S7]** Model Context Protocol, [Security Best Practices](https://modelcontextprotocol.io/docs/tutorials/security/security_best_practices) — token passthrough, confused deputy, token theft, scope minimization. **Confidence: MEDIUM.**
- **[S8]** OWASP API Security Top 10, [API1:2023 Broken Object Level Authorization](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/) — authorization on every object-ID operation and negative testing. **Confidence: MEDIUM.**
- **[S9]** IETF, [RFC 9700: Best Current Practice for OAuth 2.0 Security](https://datatracker.ietf.org/doc/html/rfc9700) (January 2025) — audience restriction, protected token handling, refresh-token rotation/replay detection. **Confidence: MEDIUM.**
- **[S10]** OWASP Cheat Sheet Series, [LLM Prompt Injection Prevention](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html) — indirect injection, least privilege, input/action screening, monitoring. **Confidence: MEDIUM.**
- **[S11]** OWASP Cheat Sheet Series, [AI Agent Security](https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html) — bounded retries/tool chains, structured validation, human oversight, adversarial testing. **Confidence: MEDIUM.**
- **[S12]** OWASP Cheat Sheet Series, [MCP Security](https://cheatsheetseries.owasp.org/cheatsheets/MCP_Security_Cheat_Sheet.html) — tool poisoning, schema integrity, per-server credentials, ephemeral tokens, replay risk. **Confidence: MEDIUM.**
- **[S13]** SQLite, [Isolation In SQLite](https://www.sqlite.org/isolation.html) — serialized writers, WAL snapshot isolation, `SQLITE_BUSY_SNAPSHOT`, `BEGIN IMMEDIATE`. **Confidence: MEDIUM.**
- **[S14]** SQLite, [Result and Error Codes](https://www.sqlite.org/rescode.html) — `SQLITE_BUSY` semantics and deliberate busy handling. **Confidence: MEDIUM.**
- **[S15]** SQLite, [Write-Ahead Logging](https://sqlite.org/wal.html) — WAL as persistent state that must remain paired with the database. **Confidence: MEDIUM.**
- **[S16]** SQLite, [SQLite Backup API](https://www.sqlite.org/backup.html) — consistent live snapshots and incremental online backup. **Confidence: MEDIUM.**
- **[S17]** OpenAI Agents SDK, [Guardrails](https://openai.github.io/openai-agents-js/guides/guardrails/) — workflow-boundary limits and per-tool input/output checks. **Confidence: MEDIUM.**
- **[S18]** SQLite, [PRAGMA statements](https://www.sqlite.org/pragma.html) — `integrity_check`, `foreign_key_check`, and database validation. **Confidence: MEDIUM.**
- **[S19]** WHATWG, [HTML Living Standard: Server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html) — reconnect behavior, event IDs, and `Last-Event-ID`. **Confidence: MEDIUM.**
- **[S20]** Model Context Protocol, [Understanding Authorization in MCP](https://modelcontextprotocol.io/docs/tutorials/security/authorization) — local-client authorization flow, short-lived tokens, validation, and secure handling. **Confidence: MEDIUM.**
- **[S21]** OpenAI, [Evaluation best practices](https://developers.openai.com/api/docs/guides/evaluation-best-practices) — eval-driven development, production-representative data, logging, human calibration, and anti-patterns. **Confidence: MEDIUM.**
- **[S22]** OpenAI, [Evaluate agent workflows](https://developers.openai.com/api/docs/guides/agent-evals) — trace grading and repeatable datasets/eval runs for agent workflows. **Confidence: MEDIUM.**
- **[S23]** OpenAI, [Trace grading](https://developers.openai.com/api/docs/guides/trace-grading) — structured scoring over end-to-end agent action traces. **Confidence: MEDIUM.**
- **[S24]** NIST AI Resource Center, [AI RMF Core: Measure](https://airc.nist.gov/airmf-resources/airmf/5-sec-core/) — repeatable, documented TEVV, deployment-like conditions, independent review, and generalization limits. **Confidence: MEDIUM.**

## Brownfield Evidence Used

- `.planning/PROJECT.md` — active milestone requirements, deployment/scale constraints, core-value success criterion, and judge-visible evidence goal.
- `.planning/codebase/CONCERNS.md` — current authorization, token, trigger visibility, concurrency, SQLite/artifact, ordering, observability, migration, and test gaps.
- `.planning/codebase/TESTING.md` — real-boundary Playwright strengths and the absence of focused domain, security, concurrency, restart, and storage-fault tests.
- `.planning/codebase/INTEGRATIONS.md` — current GitHub OAuth, local Codex connector, MCP, Cloudflare, SQLite/WAL, local artifacts, process-local SSE, and token lifecycles.

