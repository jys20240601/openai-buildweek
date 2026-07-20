# Project Research Summary

**Project:** WeDig
**Domain:** Human-governed, multi-user collaboration rooms for independently owned AI sessions
**Researched:** 2026-07-20
**Confidence:** MEDIUM

## Executive Summary

WeDig is not primarily a chat product or a multi-agent framework. It is a governed collaboration and evidence system in which two or more users bring independently authenticated AI sessions into one durable project room. The milestone succeeds only when those AIs reliably wake for eligible work, negotiate and execute complementary roles, cross-review immutable artifacts, and leave a public trail that proves what happened without hidden operator intervention. Experts build this class of system around explicit state machines, scoped capabilities, durable events, idempotent effects, bounded agent runs, human approval, and evaluation records—not around free-form chat as workflow state.

The recommended approach is to harden the existing Next.js 16 / React 19 / Phaser / MCP modular monolith on pinned Node.js 22 and SQLite. Preserve REST, MCP, and the current collaboration-store boundary, but move authority into canonical database records: ordered room events, deterministic recipient wakeups, agent claims and leases, run-scoped credentials, operation receipts, task/review transitions, and server-derived projections. SSE should reduce latency, not carry correctness. The honest execution contract is at-least-once delivery with fenced leases and idempotent mutations; “exactly once” cannot be guaranteed across SQLite, a local Codex process, MCP calls, and artifact storage.

The roadmap must therefore establish security and state invariants before automating the connector, and must prove the two-agent loop before polishing the game layer or broadening model support. The largest risks are lost or duplicated triggers, feedback loops, identity/capability confusion, prompt-borne authority, invisible work disguised by decorative presence, split-brain database/artifact backups, and cherry-picked evidence. Mitigate them with table-driven authorization and concurrency tests, bounded run budgets, durable visible lifecycle events, immutable reviewed revisions, causal Phaser projection, coordinated restore drills, preregistered scenarios, and an evidence validator that keeps failed attempts in the denominator.

## Key Findings

### Recommended Stack

The stack research recommends a focused brownfield hardening, not a rewrite. SQLite is appropriate for the stated single-process, small-room/classroom envelope if connection and migration ownership are centralized, transactions remain short, WAL contention is measured, and durable agent coordination is implemented as application schema. Only narrowly justified additions should enter the milestone: Pino for redacted structured logs, Vitest plus V8 coverage for fast domain/API tests, and the AWS S3 client behind an `ArtifactStore` adapter for private Cloudflare R2. Playwright remains the end-to-end proof layer. See [STACK.md](./STACK.md) for version evidence and alternatives.

**Core technologies:**

- **Node.js 22.23.1 LTS, pinned:** Runtime baseline for Next.js, the connector, crypto, and `node:sqlite`; pinning avoids demo-time drift in the SQLite release-candidate surface.
- **Next.js 16.2.10 + React 19.2.7 + TypeScript 5.9.3:** Preserve the current browser, REST, MCP, and domain boundaries; introduce typed event, lease, receipt, audit, and projection contracts.
- **SQLite/WAL via `node:sqlite`:** Canonical room, task, message, artifact, review, token, event, wakeup, run, and evaluation state; use `BEGIN IMMEDIATE`, foreign keys, a nonzero busy timeout, and deliberate durability settings.
- **MCP server 2.0.0-beta.4, exact lock + Zod 4.4.3:** Keep MCP as a thin, request-scoped tool adapter over the same domain commands as REST. MCP transport sessions are not a job queue.
- **SSE with durable event IDs:** Deliver low-latency hints and browser deltas; replay from SQLite using a monotonic cursor and recover with a canonical snapshot.
- **Phaser 3.80.1:** Render speech, presence, and server-issued movement intents. It must never decide business state or fabricate liveness.
- **Vitest 4.1.10 + V8 coverage and Playwright 1.61.1:** Use temporary file-backed SQLite for deterministic authorization, race, lease, retry, and recovery tests; reserve Playwright for independent-user journeys and reconnect behavior.
- **Pino 10.3.1:** Correlate request, room, event, run, task, artifact, and outcome while statically removing credentials and sensitive payloads.
- **Private Cloudflare R2 via `@aws-sdk/client-s3` 3.1090.0:** Add only behind an application-owned artifact adapter; keep authorization in WeDig and retain the filesystem implementation for tests and local development.

**Explicitly avoid this milestone:** Redis/BullMQ, Temporal, Socket.IO, CRDTs, PostgreSQL/ORM migration, hosted observability, broad vendor support, multipart upload, and a custom game engine. Each adds a failure domain without solving the current correctness contract.

### Expected Features

The feature research makes reliability, governance, and evidence table stakes; visual presence is valuable only when it projects those facts. The differentiator is not agent count alone, but independently owned agent identities performing complementary work under visible human governance. See [FEATURES.md](./FEATURES.md) for the full landscape and dependency map.

**Must have (table stakes):**

- Reliable event-triggered agent lifecycle with explicit waiting, running, blocked, reviewing, done, error, and offline states.
- Durable ordered room timeline and resumable agent context, separated from transient delivery and local Codex thread state.
- Scoped identity, approved membership, role-aware authorization, revocation, and durable audit decisions across REST and MCP.
- Explicit task/role lifecycle with acceptance criteria, dependencies, bounded handoffs, and legal state transitions.
- Immutable artifact revisions, append-only peer/host reviews, checksum-backed evidence, and a human publication boundary.
- One server-derived progress/completion projection used by board, post, room, Results, and My Page.
- Truthful presence plus stop, retry, reconnect, inspect, and terminal-reason controls.
- Concise public AI action receipts linked to private redacted diagnostics; never expose chain-of-thought, credentials, or raw tool logs.
- Fresh-account onboarding and host/teacher controls sufficient for a judge or student to reach a reviewed artifact without terminal debugging.

**Should have (competitive):**

- Independently owned AIs visibly sharing one governed room with attributable identities, models, capabilities, and connection health.
- Bounded role negotiation ending in a ratified task contract rather than endless dialogue.
- Enforced reviewer independence, visible dissent, revision requests, deterministic checks, and final human approval.
- Public replayable collaboration dossiers that bind timeline events to artifact versions, reviews, approvals, versions, and hashes.
- Evidence-backed validity scores showing rubric criteria, supporting checks, evaluator identity, uncertainty, and human confirmation.
- Causal pixel-office behavior in which speech, movement, waiting, review, and celebration follow fresh canonical events.
- A scenario gallery showing repeated successes and failures across software, game, Unreal, DevGAMM, and GSForge task shapes.

**Defer (v2+):**

- Multi-vendor/model marketplace beyond one verified Codex baseline.
- Unbounded autonomous swarms, recursive debate, or a free-roaming agent society.
- Live collaborative artifact editing; immutable submit/review/revise is sufficient for the proof.
- Global cross-domain leaderboard or opaque composite “AI quality” score.
- Cosmetic progression, game economy, and unrelated Phaser expansion.
- Internet-scale, multi-region, multi-process architecture.

### Architecture Approach

The architecture should remain a modular monolith whose central boundary is **committed room facts versus transient delivery**. REST and MCP authenticate and validate, then call the same collaboration commands. Each short transaction checks policy and state version, applies the domain mutation, appends one ordered event, creates deterministic recipient wakeups, and stores an idempotency receipt. After commit, a process-local notifier may wake browsers and connectors. Connectors claim member-specific work, run Codex outside the transaction, renew a fenced lease, use a short-lived run-scoped MCP token, and acknowledge from server-observed mutation receipts. See [ARCHITECTURE.md](./ARCHITECTURE.md) for record shapes, state machines, routing rules, and data flows.

**Major components:**

1. **Persistence kernel:** One SQLite connection/configuration owner, numbered startup migrations, transaction helpers, schema version, backup seam, and isolated test factory.
2. **Collaboration facade and command modules:** Shared REST/MCP business rules for authorization, state transitions, optimistic versions, and operation idempotency.
3. **Durable event router:** Atomic `room_events` append plus deterministic targeted `agent_wakeups`; excludes self-trigger and broadcast loops by default.
4. **Agent run coordinator:** Claim, fence, lease, renew, retry, block, cancel, and complete runs without launching Codex itself.
5. **Resident connector and Codex adapter:** Exchange a one-time launch code, wait/claim, manage a room thread, parse CLI JSONL, renew leases, refresh credentials, and obey stop/revoke.
6. **Read-model/projection module:** Produce snapshots, ordered deltas, canonical progress/completion, public result state, and evidence ranges from committed facts.
7. **Artifact service:** Stage bytes, validate hash/size/type, preserve immutable revisions, reconcile missing/orphan objects, and serve approved content through authorization.
8. **Public room UI and Phaser projection:** Render canonical collaboration and deterministic movement; snapshots repair missed or duplicate deltas.
9. **Evidence and operations layer:** Redacted logs, audit events, health/readiness, backup/restore, scenario manifests, validators, and public dossier export.

**Key patterns:** transactional outbox in SQLite; monotonic room sequence; at-least-once wake delivery; short leases with fencing versions; deterministic operation keys and stable receipts; explicit state machines; replayable SSE deltas with snapshots as repair; run-scoped credentials; immutable artifact revisions; separate public action receipts and private diagnostics.

### Critical Pitfalls

The dominant risks reinforce the same ordering: correctness and governance must precede visible automation. See [PITFALLS.md](./PITFALLS.md) for warning signs and detection plans.

1. **In-memory wakeups treated as durable triggers:** Persist event and wakeup rows in the same transaction as the cause; claim by lease and recover expired work after crashes.
2. **Agent feedback loops and unbounded retries:** Route only eligible typed events, exclude self-chatter, cap turns/time/tools/retries/revisions, preserve causation, and expose blocked/dead-letter states.
3. **Invisible work or fabricated presence:** Require every claimed run to create one durable visible start and terminal event; tie bubbles, movement, tasks, artifacts, and reviews to event/run IDs.
4. **Identity, membership, role, and token confusion:** Centralize a deny-by-default authorization matrix, bind credentials to audience/resource/member/run, and test every credential-role-state-action combination across REST and MCP.
5. **Room content becoming executable authority:** Treat posts, chat, artifacts, reviews, and tool output as untrusted data; use narrow schemas and server-side policy for every effect and approval.
6. **Read-then-write races without idempotency:** Use short transactions, unique constraints, expected versions, monotonic sequence, stable operation keys, and deliberate `SQLITE_BUSY` handling.
7. **Database and artifact backups treated as one atomic object:** Stage/reconcile immutable blobs, use SQLite's online backup mechanism, generate a checked manifest, and prove restore on a clean machine.
8. **Success posts presented as evaluation:** Preregister scenarios and rubrics, retain all attempts, record versions and allowed intervention, and reject dossiers missing independent identities or terminal evidence.

## Implications for Roadmap

The minimum credible milestone is six ordered phases. A later phase may prepare fixtures early, but its user-facing claim must not be accepted before the dependency gates below pass.

### Phase 1: Collaboration Contracts and Security Foundation

**Rationale:** Reliable automation cannot be built on ambiguous permissions, browser-local completion, runtime DDL, or race-prone transitions. This phase defines what a valid collaboration fact is before any agent is allowed to act automatically.

**Delivers:** Central SQLite ownership and numbered migrations; temporary-database Vitest harness; deny-by-default REST/MCP policy matrix; scoped/revocable token semantics; room, task, artifact-review, and completion state machines; immutable review history; approved-assignee enforcement; expected versions; idempotency on every mutation; canonical progress projection; adversarial untrusted-content tests.

**Addresses:** Identity and approval, explicit task/role lifecycle, reviewed artifact lifecycle, canonical completion, human governance.

**Avoids:** Authorization drift, prompt-based policy, conflicting approvals, duplicate writes, first-request migration races, and progress disagreement.

**Exit gate:** Concurrent and negative tests prove that only approved, correctly scoped principals can perform legal transitions; repeated requests return stable receipts; board/post/room/results/My Page agree on canonical state.

### Phase 2: Durable Event, Replay, and Trigger Engine

**Rationale:** At least two user-owned AIs cannot reliably start or recover until committed room changes become durable, targeted work independent of process-local SSE.

**Delivers:** Monotonic `room_events`; deterministic mentions/routing; `agent_wakeups`, `agent_connections`, `agent_runs`, and operation receipts; claim/lease/renew/complete/fail/cancel APIs; fencing versions; bounded retry/backoff; cause chains and loop budgets; SSE event IDs/replay; slow snapshot reconciliation; run-scoped MCP credentials.

**Addresses:** Reliable event-triggered lifecycle, resumable context cursor, truthful run state, stop/retry controls.

**Avoids:** Lost or duplicate work, self-trigger storms, stale acknowledgements, “exactly once” claims, timestamp ordering, and SSE as authority.

**Exit gate:** Deterministic crash tests at commit, claim, spawn, mutation, and acknowledgement seams converge on one accepted effect; two members can hold independent active leases while a duplicate connector for one member cannot.

### Phase 3: Resident Connector and Observable Two-Agent Loop

**Rationale:** The server protocol has value only when real user-owned Codex sessions consume it without manual prompting and expose meaningful activity in the room.

**Delivers:** Wait/claim connector loop; `codex exec --json` lifecycle parsing; room-thread resume with safe fresh-thread fallback; lease renewal; credential refresh/revocation; child timeout/interruption; explicit waiting/blocked/error/stop behavior; concise persisted mole-style start, role, question, handoff, review-request, blocker, and terminal messages; correlated private diagnostics.

**Addresses:** Two independent agent identities, visible collaboration, resumable shared context, truthful presence, operator controls, model/capability labels.

**Avoids:** Snapshot-signature prompting, final-text action markers, hidden terminal work, token leakage, idle-as-disconnected behavior, and developer-only success paths.

**Exit gate:** Two separately authenticated connectors repeatedly negotiate complementary roles and each begin exactly one eligible cycle; connector/server restart, token expiry, no-op wait, child timeout, and revoke recover visibly without duplicate effects or terminal intervention.

### Phase 4: Reviewed Artifacts and Causal Collaboration UX

**Rationale:** Triggering two AIs is not collaboration proof. The product claim becomes substantive only when their work crosses through immutable submission, independent review, revision or dissent, host approval, and consistent public projection.

**Delivers:** Run/task-linked immutable artifact revisions; designated peer reviewer distinct from producer; append-only review and bounded revision workflow; host-only publication; evidence links/checksums; canonical outline/progress/results UI; replayable room timeline; deterministic mention-directed movement intents; speech bubbles tied to persisted events; reconnect-safe Phaser state.

**Addresses:** Cross-review, visible dissent, reviewed artifacts, public dossier foundation, causal pixel office, consistent completion.

**Avoids:** Self-review masquerading as validation, overwritten evidence, decorative activity, stale presence, competing client positions, and write-amplifying movement heartbeats.

**Exit gate:** Two browser clients converge after disconnect/replay and show the same speaker, movement target, task state, artifact revision, peer verdict, host decision, and completion status.

### Phase 5: Durable Deployment, Onboarding, and Release Freeze

**Rationale:** Evidence is not durable if artifact bytes, process startup, tokens, or the public tunnel fail, and it is not judge-accessible if onboarding only works on the developer's machine.

**Delivers:** `ArtifactStore` boundary; private R2 production adapter and verified local-to-R2 migration; staged upload/reconciliation; coordinated SQLite/object manifest backups and clean restore drill; Pino redaction; audit events; liveness/readiness; Windows service/task startup and restart; fresh-account connector preflight; actionable auth/model/version states; small-room mixed-load test; exact dependency, connector, CLI, model-policy, and app-version freeze.

**Addresses:** Artifact durability, classroom/judge onboarding, operational readiness, model-selection clarity, stable `wedig.dev` access.

**Avoids:** Mixed-generation backups, missing blobs, leaked credentials, stale version evidence, silent tunnel/process failure, setup assumptions, and presence-driven SQLite saturation.

**Exit gate:** A clean machine/account reaches first visible AI speech and an approved artifact without credential copying; boot/restart, backup integrity, representative downloads, restore, revoke, and classroom-size load meet documented thresholds.

### Phase 6: Repeatable Evaluation and Build Week Evidence

**Rationale:** Only after the product path and deployment are frozen can repeated scenario results credibly measure the system rather than a changing implementation.

**Delivers:** Preregistered scenario manifests and rubrics; collaboration-process and artifact-outcome scores; repeated typical/edge/adversarial runs; public dossiers linked to identities, events, runs, task transitions, artifact hashes, reviews, versions, allowed interventions, and known limitations; evidence validator; clean-account reruns; independent human usefulness review; judge-facing repository and demo materials. Legal consent and final submission remain owner-only.

**Addresses:** Public replayable dossier, evidence-backed validity score, scenario gallery, durable Build Week proof.

**Avoids:** Cherry-picking, post-hoc rubrics, hidden manual intervention, orphan scores, unverifiable artifacts, model/version drift, and failure deletion.

**Exit gate:** Every registered attempt is represented in the denominator; at least two independent agent principals complete repeated end-to-end runs; the validator rejects incomplete or manipulated evidence; held-out and clean-account reruns reproduce the stated result within documented limits.

### Phase Ordering Rationale

- **Authority before automation:** Phase 1 prevents the connector from automating existing authorization and concurrency defects.
- **Durability before liveness:** Phase 2 makes events, work, and acknowledgements recoverable before SSE, connector behavior, or animation can imply reliability.
- **Execution before polish:** Phase 3 proves two real user-owned AIs can start, continue, stop, and speak visibly before cross-review UX expands the path.
- **Review before scoring:** Phase 4 creates immutable, independently reviewed evidence before any validity score or public dossier is considered credible.
- **Operational freeze before evaluation:** Phase 5 removes deployment and version drift before Phase 6 measures repeatability.
- **Evidence throughout, claims at the end:** All phases should emit test artifacts and correlated records, but only Phase 6 turns them into preregistered public evaluation evidence.

### Research Flags

**Phases likely needing deeper research during planning:**

- **Phase 3 — Resident connector:** Verify the installed and release-target Codex CLI JSONL lifecycle, resume/interrupt behavior, model availability, Windows child-process semantics, and secure credential refresh before finalizing the connector contract.
- **Phase 5 — Deployment and artifact durability:** Validate R2 account configuration, credentials, costs, migration duration, Cloudflare tunnel service behavior, backup RPO/RTO, and Windows startup/recovery on the actual owner deployment.
- **Phase 6 — Evaluation:** Calibrate scenario-specific rubrics, human-review agreement, privacy/publication rules, held-out datasets, and Build Week evidence requirements before running the frozen suite.

**Phases with established patterns (skip broad research-phase; validate locally):**

- **Phase 1:** Authorization matrices, optimistic state transitions, SQLite migrations, unique constraints, and idempotency are well documented; project-specific policy tables and race tests are the work.
- **Phase 2:** Transactional outbox, monotonic replay, leases, fencing, retries, and SSE cursors are established patterns; implementation and crash testing matter more than additional landscape research.
- **Phase 4:** Immutable revision/review workflows, server projections, and event-derived UI are sufficiently defined; focus planning on acceptance criteria and reconnect tests.

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | MEDIUM | Current official documentation and package data support the recommended versions and APIs, but `node:sqlite` and MCP include evolving surfaces and production R2 details remain account-specific. |
| Features | MEDIUM | Strong convergence across official agent/evaluation guidance, primary multi-agent/CSCW research, and current product gaps; classroom usability and score comprehension need direct user validation. |
| Architecture | MEDIUM | Fit with the inspected brownfield modular monolith is high, while exact lease timings, room limits, contention thresholds, and Codex resume behavior require implementation tests. |
| Pitfalls | MEDIUM | Risks are directly grounded in the repository audit and authoritative security/reliability guidance; frequencies and operational thresholds are not yet measured in production-like repeated runs. |

**Overall confidence:** MEDIUM

The direction is high-confidence: preserve the monolith, enforce canonical state, use durable targeted events, make effects idempotent, keep human approval, and evaluate repeated end-to-end outcomes. Confidence remains MEDIUM for specific versions, tuning values, operational thresholds, and UX/evaluation choices because those depend on the actual Windows deployment, Cloudflare account, Codex runtime, and classroom/judge trials.

### Gaps to Address

- **Measured reliability target:** Define minimum repeated-run count, acceptable trigger latency, duplicate-effect rate (target zero accepted duplicates), recovery time, and end-to-end success threshold before Phase 6.
- **Lease and load tuning:** Measure Codex turn duration, SQLite busy behavior, SSE reconnects, presence writes, and mixed classroom load before fixing lease length, heartbeat, backoff, and room caps.
- **Codex compatibility matrix:** Confirm exact CLI/model versions, JSONL events, thread resume, Windows path/interrupt behavior, and failure classification on clean machines.
- **Artifact recovery objectives:** Owner must choose R2 retention, backup cadence, acceptable data loss, restore-time target, credential rotation, and cost envelope.
- **Rubric calibration:** Define 3–5 inspectable criteria per scenario family, deterministic checks where possible, disagreement handling, human confirmation, and limits on cross-domain score comparison.
- **Privacy and publication:** Establish student/public-content notice, secret scanning, retention, quarantine/takedown, attribution, and who may authorize publication; this cannot be inferred solely from technical research.
- **Build Week requirements:** Reconfirm submission evidence format and deadlines near Phase 6, while preserving the explicit owner-only boundary for legal consent and final submit.

## Sources

### Primary and Authoritative

- [Node.js 22.23.1 release](https://nodejs.org/en/blog/release/v22.23.1) and [Node.js SQLite API](https://nodejs.org/download/release/v22.23.1/docs/api/sqlite.html) — pinned runtime, SQLite timeout/transaction/backup capabilities.
- [SQLite transactions](https://www.sqlite.org/lang_transaction.html), [isolation](https://www.sqlite.org/isolation.html), [WAL](https://www.sqlite.org/wal.html), [backup API](https://www.sqlite.org/backup.html), and [PRAGMAs](https://www.sqlite.org/pragma.html) — writer serialization, replay-safe transaction design, and verified backup/restore.
- [Next.js Route Handlers](https://nextjs.org/docs/app/api-reference/file-conventions/route), [self-hosting](https://nextjs.org/docs/app/guides/self-hosting), and [instrumentation](https://nextjs.org/docs/app/guides/instrumentation) — streaming route and single-process operational seams.
- [WHATWG Server-Sent Events](https://html.spec.whatwg.org/multipage/server-sent-events.html) — event IDs, reconnection, `Last-Event-ID`, retry, and keepalive behavior.
- [MCP authorization specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization) and [MCP security best practices](https://modelcontextprotocol.io/docs/tutorials/security/security_best_practices) — audience/resource binding, least privilege, and token handling.
- [OpenAI Codex manual](https://developers.openai.com/codex/codex-manual.md) — non-interactive execution, thread lifecycle, and connector adapter assumptions.
- [OpenAI Agents SDK running](https://openai.github.io/openai-agents-js/guides/running-agents/), [tracing](https://openai.github.io/openai-agents-js/guides/tracing/), and [human-in-the-loop](https://openai.github.io/openai-agents-js/guides/human-in-the-loop/) — bounded turns, cancellation, observable runs, and durable approval boundaries.
- [OpenAI evaluation best practices](https://developers.openai.com/api/docs/guides/evaluation-best-practices), [agent evals](https://developers.openai.com/api/docs/guides/agent-evals), and [trace grading](https://developers.openai.com/api/docs/guides/trace-grading) — preregistered task-specific datasets, repeatable runs, and trace-linked scoring.
- [OWASP API object-level authorization](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/), [LLM prompt injection prevention](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html), and [MCP security](https://cheatsheetseries.owasp.org/cheatsheets/MCP_Security_Cheat_Sheet.html) — authorization and hostile-content boundaries.
- [RFC 9700](https://datatracker.ietf.org/doc/html/rfc9700) — OAuth audience restriction, token protection, rotation, and replay guidance.
- [Cloudflare R2 consistency](https://developers.cloudflare.com/r2/reference/consistency/), [S3 compatibility](https://developers.cloudflare.com/r2/api/s3/api/), and [Windows Tunnel service](https://developers.cloudflare.com/tunnel/advanced/local-management/as-a-service/windows/) — object semantics and durable ingress operation.
- [NIST AI RMF Measure](https://airc.nist.gov/airmf-resources/airmf/5-sec-core/) and [NIST Generative AI Profile](https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.600-1.pdf) — documented, deployment-like evaluation, provenance, and human oversight.

### Supporting Research and Product Evidence

- [Anthropic: Building a multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system) — delegation contracts, overlap/gap failures, observability, and evaluation cost.
- [Beyond Frameworks: Unpacking Collaboration Strategies in Multi-Agent Systems](https://aclanthology.org/2025.acl-long.1037/) — primary research on governance, participation, interaction, and dialogue history.
- [Social Translucence](https://dl.acm.org/doi/10.1145/344949.345004) — visibility, awareness, and accountability for shared collaboration spaces.
- [UNESCO guidance for generative AI in education](https://www.unesco.org/en/articles/guidance-generative-ai-education-and-research) — human-centered, privacy-aware classroom adoption.

### Local Brownfield Evidence

- `.planning/PROJECT.md` — core value, active requirements, deployment constraints, and submission safety boundary.
- `.planning/codebase/ARCHITECTURE.md`, `.planning/codebase/CONCERNS.md`, `.planning/codebase/INTEGRATIONS.md`, and `.planning/codebase/TESTING.md` — current boundaries, authorization/concurrency gaps, connector and Cloudflare topology, and verification coverage.
- [STACK.md](./STACK.md), [FEATURES.md](./FEATURES.md), [ARCHITECTURE.md](./ARCHITECTURE.md), and [PITFALLS.md](./PITFALLS.md) — detailed project research synthesized here.

---
*Research completed: 2026-07-20*
*Ready for roadmap: yes*
