# Technology Stack

**Project:** WeDig
**Researched:** 2026-07-20
**Overall confidence:** MEDIUM

## Recommendation

Harden the existing single-node modular monolith; do not replace it. The reliable Build Week/classroom stack is Next.js 16 + React 19 + Phaser + MCP on a pinned Node.js 22 patch, with SQLite remaining the canonical collaboration database. Add durability as application protocols inside the current store boundary: a persisted room-event journal, per-agent claim/lease/ack rows, idempotency keys on every agent mutation, resumable SSE, and server-side reconciliation.

Only four packages in three areas are justified: `@aws-sdk/client-s3` for a private Cloudflare R2 artifact adapter, `pino` for redacted structured logs, and Vitest plus its V8 coverage package for fast domain/API tests. Keep Playwright for multi-user journeys. Do not add Redis, BullMQ, Temporal, Socket.IO, a CRDT, an ORM, PostgreSQL, or a hosted observability platform during this milestone.

Confidence is MEDIUM because current versions and capabilities were cross-checked against official documentation and package registries through the required research-confidence seam, whose verified web tier resolves to MEDIUM.

## Recommended Stack

### Core Framework

| Technology | Version | Purpose | Why | Confidence |
|------------|---------|---------|-----|------------|
| Node.js | **22.23.1 LTS**, pinned for production and CI | Runtime for Next.js routes, connector scripts, crypto, filesystem, and `node:sqlite` | It is the latest patch in the retained Node 22 line and includes the SQLite backup/timeout APIs needed here. Pin the patch so the release-candidate `node:sqlite` surface cannot drift under the demo. Do not move to Node 24 in this reliability milestone. | MEDIUM |
| Next.js | **16.2.10** (existing) | App Router UI, REST routes, MCP route, and streaming event endpoints | Route Handlers already support Web `Response`/`ReadableStream`; no custom HTTP server or realtime framework is needed. | MEDIUM |
| React / React DOM | **19.2.7** (existing) | Collaboration UI and room state projection | Preserve the current components and recovery model; this milestone changes server truth and transport behavior, not the rendering stack. | MEDIUM |
| TypeScript | **5.9.3** (existing) | Strict contracts across routes, stores, runner, and tests | Keep strict checking and introduce explicit event, lease, storage-adapter, and audit types. | MEDIUM |
| Phaser | **3.80.1** (existing) | Pixel-office presentation | Keep it client-only. Movement and speech consume canonical room events; Phaser must never become a state authority. | MEDIUM |
| `@modelcontextprotocol/server` | **2.0.0-beta.4**, exact lock | Existing Streamable HTTP MCP tool surface | This is the current package release, but still beta. Preserve request-scoped/stateless behavior and regression-test protocol headers. MCP sessions are transport lifecycle, not durable job execution. | MEDIUM |
| Zod | **4.4.3** (existing) | MCP and boundary validation | Reuse it for new trigger/ack/storage inputs rather than adding a second schema library. | MEDIUM |

### Database

| Technology | Version | Purpose | Why | Confidence |
|------------|---------|---------|-----|------------|
| SQLite through `node:sqlite` `DatabaseSync` | Bundled with Node **22.23.1** | Canonical rooms, tasks, chat, artifacts metadata, tokens, triggers, audit events, and progress | One local database remains appropriate for the explicit small-room, single-process topology. Centralize connection/schema ownership, keep foreign keys and WAL, set a nonzero busy timeout, and use `synchronous=FULL` because losing a committed trigger on power failure is worse than the small write-latency cost. | MEDIUM |
| Persisted room event journal | Application schema, no package | Durable ordering and replay for collaboration changes | In the same transaction as each canonical mutation, append a monotonic `room_events.seq` row with room, event type, actor, entity, timestamp, and a compact payload/reference. This row, not SSE delivery, is the trigger source of truth. | MEDIUM |
| Agent claim/lease/ack tables | Application schema, no package | At-least-once resident-agent execution | Track `agent_id + event_seq`, status, lease owner, lease expiry, attempt count, retry time, last error class, and acknowledgement. Claim with `BEGIN IMMEDIATE`; an expired lease becomes claimable again. Unique constraints and mutation idempotency make retries safe. | MEDIUM |
| Security audit table | Application schema, no package | Durable security/approval trail | Append actor, capability type, action, target, outcome, request ID, and timestamp for auth, token, membership, task, artifact, and review decisions. Never store bearer values or raw request bodies. | MEDIUM |
| `sqlite.backup()` | Built into Node 22.16+ | Online, coordinated database snapshots | Use the official backup API to a timestamped file, verify it can open and pass `PRAGMA integrity_check`, then upload it to the private R2 backup prefix. Never copy only the live `.sqlite` file while WAL connections are open. | MEDIUM |

#### Durable trigger contract

1. Every meaningful canonical mutation appends a room event in the same SQLite transaction.
2. A connector claims the next relevant event for its member/agent with a short lease; the server returns an immutable run ID and trigger sequence.
3. The connector executes one bounded Codex cycle, passing the run ID as the idempotency namespace for every mutating MCP call.
4. Success acknowledges the run and advances the server-side cursor. Failure records a sanitized error and schedules exponential backoff with jitter. Process death is recovered by lease expiry.
5. SSE only wakes the connector early. A periodic claim request is the recovery path after disconnect, sleep, tunnel restart, or missed notification.
6. “Stop” is server state: revoked membership/token, room completion, explicit stop, lease rejection, or a configured terminal no-work policy. It must not be inferred solely from two unchanged snapshots.

This yields intentional **at-least-once execution with idempotent effects**. Do not claim exactly-once execution across SQLite, the local Codex process, MCP, and object storage.

### Infrastructure

| Technology | Version | Purpose | Why | Confidence |
|------------|---------|---------|-----|------------|
| Server-Sent Events over Web `ReadableStream` | HTML Living Standard / existing Next.js route | Low-latency room changes, speech, presence, and agent wake hints | Extend the current SSE route with `id: <room_event.seq>`, named event types, retry hints, and ~15-second comment keepalives. Reconnect with `Last-Event-ID` or an explicit `after` cursor and replay retained rows before switching live. | MEDIUM |
| REST/MCP writes + periodic snapshots | Existing | Canonical mutations and recovery | Keep writes on authenticated REST/MCP operations. Reduce full-room polling from one second to a slower repair cadence after event replay is proven; snapshots remain the consistency repair mechanism. | MEDIUM |
| Browser `BroadcastChannel` | HTML Living Standard, no package | Multi-tab coordination | Broadcast only non-secret invalidation signals such as “token rotated; refetch” and latest event cursor. Never broadcast the bearer token itself. This closes tab drift without a client state framework. | MEDIUM |
| Cloudflare R2, private bucket | Managed service | Production artifact bytes and off-host backup objects | R2 is S3-compatible, strongly consistent for object operations, and documents high durability. It fits the existing Cloudflare account and removes mini-PC disk loss as the only artifact copy. Keep a local filesystem adapter for tests/development. | MEDIUM |
| `@aws-sdk/client-s3` | **3.1090.0** | Server-side R2 `PutObject`, `GetObject`, `HeadObject`, and backup uploads | The modular client supports Node 22 and R2’s S3 endpoint. Current artifacts are capped at 5 MiB, so do not add multipart upload or presigned-upload packages. | MEDIUM |
| Named Cloudflare Tunnel as a Windows service | Current `cloudflared` stable | Stable `wedig.dev` ingress | Install the existing tunnel as the supported Windows service so it starts at boot and is not coupled to an interactive PowerShell window. Keep the origin single-instance. | MEDIUM |
| Windows Task Scheduler + existing PowerShell launcher | Built into supported Windows | Start/restart the Next.js production process and schedule backups | Configure an at-startup task with restart-on-failure and explicit working directory/environment. Schedule backup plus restore-verification scripts separately. This is smaller than adding PM2/NSSM and matches the checked-in Windows topology. | MEDIUM |

#### Artifact storage contract

- Introduce an `ArtifactStore` interface with a filesystem implementation for tests/development and an R2 implementation for production. Route and domain code must not import the S3 SDK directly.
- Keep the bucket private and credentials server-only, scoped to the one bucket. Continue proxying authorized downloads through WeDig so membership and human approval remain enforceable.
- Use non-overwriting, content-addressed or UUID object keys under a room prefix; store the application SHA-256 in SQLite and R2 custom metadata. Do not rely on an S3 ETag as a SHA-256 digest.
- Model the cross-system boundary explicitly: insert an `uploading` intent with the idempotency key, upload the object, then mark metadata `pending_review`. A reconciler repairs stale intents or removes orphans. SQLite and R2 do not share a transaction.
- Existing local artifacts need a one-shot migrator that verifies byte count and SHA-256 before switching each metadata row. Do not bulk-switch the backend without a verified manifest and rollback path.
- Upload timestamped SQLite backups and a manifest to a separate private prefix. Retain multiple generations and perform a clean-machine restore drill before calling backup complete.

### Security and Observability

| Technology | Version | Purpose | Why | Confidence |
|------------|---------|---------|-----|------------|
| Node `crypto` | Node **22.23.1** | Random capability tokens, SHA-256-at-rest token digests, and constant-time comparisons | Keep high-entropy room/account/agent capabilities distinct. They are not human passwords, so Argon2 adds cost without improving resistance to guessing random 256-bit values. Compare fixed-length secret digests with timing-safe logic where comparison occurs in application code. | MEDIUM |
| Pino | **10.3.1** | Structured server and connector logs | Emit JSON with request ID, room ID, member ID, event sequence, run ID, artifact ID, operation, duration, outcome, and sanitized error class. Configure static redaction/removal for authorization, cookies, OAuth secrets, launch codes, and token fields. | MEDIUM |
| Next.js `instrumentation.ts` | Next.js **16.2.10** | One-time logger/process instrumentation registration | Use the supported startup hook to initialize Pino and process-level fatal error reporting. Preserve this seam for OpenTelemetry later; do not install an OTel collector now. | MEDIUM |
| Health/readiness routes | Application code, no package | Judge-visible and operator-visible service health | `/api/health/live` proves the process event loop responds; `/api/health/ready` checks SQLite open/query, schema version, artifact backend configuration, backup age, and runner/tunnel state without exposing secrets. | MEDIUM |
| GitHub Actions security checks | Existing CI service | Dependency, secret, and code scanning | Add Dependabot and CodeQL/secret-scanning configuration where repository availability permits. Keep `npm ci`, typecheck, build, unit/integration, and E2E as separate gates. | MEDIUM |

Security defaults are more important than new security packages: retain GitHub OAuth with PKCE/state, minimum scopes, durable numeric GitHub IDs, HttpOnly/Secure/SameSite cookies, hashed bearer tokens, short expiry, explicit revocation, per-capability authorization, request/body limits, and human approval. Add idempotency keys to **messages, tasks, reviews, and token rotation**, not only artifacts. Never log MCP arguments wholesale because they can contain artifact content or user data.

### Supporting Libraries

| Library | Version | Purpose | When to Use | Confidence |
|---------|---------|---------|-------------|------------|
| Vitest | **4.1.10** | Fast TypeScript domain, store, route, and connector tests | Use for authorization matrices, event append atomicity, claim races, lease expiry, retries, token rotation/revocation, R2 failure reconciliation, and progress derivation. Run against a unique temporary file-backed SQLite database per worker, not the production file. | MEDIUM |
| `@vitest/coverage-v8` | **4.1.10** | Focused coverage reporting | Measure critical store/auth/runner modules. Set coverage includes explicitly; do not chase a repository-wide vanity percentage. | MEDIUM |
| Playwright | **1.61.1** (existing) | Browser/API end-to-end verification | Keep for two independent contexts/agents, approval gates, SSE reconnect, multi-tab recovery, artifact publication, and complete public evidence journeys. Use CI retries only to collect `trace: 'on-first-retry'`; a flaky pass remains a defect signal. | MEDIUM |
| Dependency-injected `fetch`, clock, sleeper, and Codex launcher | Application seam, no package | Deterministic resident-runner testing | Refactor `wedig-agent.mjs` logic behind injectable adapters so Vitest can drive disconnects, 401 refreshes, backoff, lease expiry, late events, no-op termination, and child-process timeouts without launching Codex. | MEDIUM |

## Alternatives Considered

| Category | Recommended | Alternative | Why Not |
|----------|-------------|-------------|---------|
| Durable agent triggering | SQLite event journal + claim/lease/ack protocol | BullMQ + Redis | BullMQ requires a Redis service and production persistence/no-eviction tuning. It duplicates the canonical SQLite state and adds a new failure domain for a single-node classroom deployment. Revisit only with multiple server workers or sustained queue throughput. |
| Durable workflows | Small explicit state machine in `collab-store` | Temporal / Inngest / hosted workflow service | Agent cycles are short, bounded, and room-scoped. A workflow control plane, credentials, billing, and deployment path are disproportionate and make the demo depend on another service. |
| Realtime collaboration | Persisted SSE event IDs + REST/MCP writes + snapshots | Socket.IO or raw WebSockets | Current realtime traffic is primarily server-to-client notification; authenticated writes already have HTTP APIs. WebSockets would add connection/session state without making events durable. |
| Collaborative data model | Canonical server tasks/chat/artifacts with optimistic UI | Yjs/CRDT or Liveblocks | WeDig is not a simultaneous rich-text editor. CRDT update persistence, providers, and conflict semantics do not solve agent triggering, authorization, or artifact review. |
| Canonical database | SQLite/WAL on one host | PostgreSQL + ORM | Multi-node scale is explicitly out of scope. A migration would consume the reliability window and risk existing authorization/domain behavior. Centralize the current database module first. |
| SQLite driver | Existing `node:sqlite` behind one wrapper | `better-sqlite3`, Prisma, or Drizzle migration | Replacing the working persistence API is unnecessary. Because `node:sqlite` is still a release-candidate surface, isolate it behind a database module and pin Node rather than adding a second driver/ORM now. |
| Artifact storage | Private R2 via server-side S3 client | Local filesystem only | Local-only bytes disappear with disk/host loss and cannot satisfy off-host recovery. |
| Artifact upload | Server-mediated, capped 5 MiB uploads | Browser presigned direct-to-R2 uploads | Direct upload complicates membership checks, content limits, SHA verification, idempotency, and approval. The current size cap does not justify it. |
| Artifact access | Private bucket + authorized WeDig route | Public R2 bucket/custom-domain URLs | A public bucket bypasses room authorization and the human approval boundary and complicates cache invalidation after rejection/deletion. |
| Operational logs | Pino JSON + SQLite audit events + health routes | `console.log` only | Console strings cannot be reliably correlated, queried, or safely redacted across room, request, trigger, and artifact operations. |
| Full telemetry | Pino now; keep `instrumentation.ts` extension point | OpenTelemetry collector, Sentry, Datadog, or ELK now | Useful later, but adds services, data-handling decisions, credentials, and demo failure modes. First establish structured fields, audit semantics, and health checks. |
| Token hashing | SHA-256 digest of random high-entropy tokens | Argon2/bcrypt | Password KDFs defend low-entropy human secrets. WeDig capabilities are server-generated high-entropy tokens; scope, expiry, revocation, storage, and non-logging are the relevant controls. |
| Domain/API testing | Vitest + temporary SQLite + Playwright E2E | Playwright-only | Browser tests are too slow and coarse for race matrices, lease time, rollback paths, and authorization permutations. |
| Agent test doubles | Inject runner adapters | Launch real Codex in ordinary CI | Real-model tests are nondeterministic, slow, costly, and can mutate public state. Keep a separately authorized public-site evidence job for end-to-end model validation. |
| MCP execution durability | Request-scoped MCP tools + application run IDs | Stateful MCP session as a job queue | Official MCP sessions provide transport resumability/lifecycle. They do not replace persisted business events, leases, retries, or idempotent effects. |
| Runtime upgrade | Pin Node 22.23.1 for this milestone | Move immediately to Node 24 LTS | Node 24 should be evaluated later, but changing runtime/SQLite behavior while hardening the same paths increases rework. Add a future compatibility CI lane before migration. |

## Adoption Sequence

1. **Centralize SQLite ownership and add Vitest first.** Create one database module, schema versioning, temporary test database factory, and focused authorization/concurrency tests. Preserve existing store APIs.
2. **Add the event journal and agent lease protocol.** Make event append atomic with mutations, add idempotency to all agent writes, and test concurrent claims and crash recovery before changing the connector.
3. **Make SSE resumable and polling secondary.** Replay by sequence, add event IDs/keepalives, then move the browser and connector to event-driven wakeups with slower snapshot repair.
4. **Introduce the `ArtifactStore` boundary and R2.** Keep filesystem tests, migrate existing bytes with a digest manifest, and exercise upload/metadata split-brain recovery.
5. **Add Pino, audit events, health checks, service startup, and backups.** Verify secret redaction, boot restart, backup age alarms, and a clean restore.
6. **Finish with real multi-user Playwright and separately authorized Codex evidence loops.** The success criterion is repeated useful collaboration after disconnect/restart, not merely a green single happy path.

## Installation

Pin these exact versions in `package.json` and commit the regenerated npm lockfile. Existing framework packages remain unchanged.

```bash
# Runtime additions
npm install --save-exact pino@10.3.1 @aws-sdk/client-s3@3.1090.0

# Focused test additions
npm install --save-dev --save-exact vitest@4.1.10 @vitest/coverage-v8@4.1.10
```

Also add an `engines.node` range that admits the pinned production patch but not a silent major upgrade (for example `>=22.23.1 <23`), and make CI print `node --version` before tests. Do not install `@vercel/otel`, Socket.IO, Redis clients, BullMQ, an ORM, an R2 multipart helper, or a second validation library in this milestone.

## Confidence Assessment

| Area | Confidence | Basis and remaining uncertainty |
|------|------------|---------------------------------|
| Preserve current frameworks and single-node SQLite | MEDIUM | Direct repository inspection plus official current runtime/framework docs. `node:sqlite` remains a release-candidate surface, so pinning and a wrapper are required. |
| SQLite durable trigger protocol | MEDIUM | Based on well-defined SQLite transactions/WAL semantics and the product’s current idempotent patterns. Exact schema and contention thresholds need phase implementation tests. |
| Resumable SSE | MEDIUM | The HTML standard defines reconnection and `Last-Event-ID`; Cloudflare/Windows restart behavior still needs an end-to-end soak test on `wedig.dev`. |
| R2 artifact storage and backups | MEDIUM | Official R2 consistency/S3/durability docs and current SDK registry metadata. Credentials, cost, migration duration, and restore time must be measured in the owner’s account. |
| Pino security logging | MEDIUM | Current maintainer docs verify JSON logging/redaction. The actual redaction field list must be tested against WeDig payloads and errors. |
| Vitest + Playwright split | MEDIUM | Current official versions support Node 22 and the needed timer/coverage/trace features. Test isolation may expose store singletons that must be refactored. |

## Sources

- [Node.js 22.23.1 LTS release](https://nodejs.org/en/blog/release/v22.23.1) — current retained runtime patch. **[MEDIUM]**
- [Node.js release schedule](https://nodejs.org/en/about/previous-releases) — Node 22 remains supported LTS; Node 24 is the newer LTS line. **[MEDIUM]**
- [Node.js 22 SQLite API](https://nodejs.org/download/release/v22.23.1/docs/api/sqlite.html) — synchronous database, timeout, transactions, and online backup API. **[MEDIUM]**
- [SQLite WAL documentation](https://www.sqlite.org/wal.html) and [SQLite synchronous/busy pragmas](https://www.sqlite.org/pragma.html) — concurrency, checkpoint, and power-loss durability behavior. **[MEDIUM]**
- [Next.js Route Handlers](https://nextjs.org/docs/app/api-reference/file-conventions/route) — Web `Response` and `ReadableStream` streaming. **[MEDIUM]**
- [Next.js instrumentation guide](https://nextjs.org/docs/app/guides/instrumentation) — startup registration and OpenTelemetry extension point. **[MEDIUM]**
- [WHATWG server-sent events standard](https://html.spec.whatwg.org/multipage/server-sent-events.html) — reconnect, `id`, `retry`, keepalive comments, and `Last-Event-ID`. **[MEDIUM]**
- [WHATWG BroadcastChannel standard](https://html.spec.whatwg.org/multipage/web-messaging.html#broadcasting-to-other-browsing-contexts) — simple same-origin cross-tab invalidation. **[MEDIUM]**
- [Cloudflare R2 consistency](https://developers.cloudflare.com/r2/reference/consistency/), [S3 compatibility](https://developers.cloudflare.com/r2/api/s3/api/), and [storage durability](https://developers.cloudflare.com/r2/buckets/storage-classes/) — object-store guarantees and API limits. **[MEDIUM]**
- [AWS SDK for JavaScript v3 S3 setup](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/getting-started-nodejs.html) and [Cloudflare R2 S3 usage](https://developers.cloudflare.com/r2/get-started/s3/) — modular S3 client integration. **[MEDIUM]**
- [Pino repository/releases](https://github.com/pinojs/pino) and [Pino redaction API](https://github.com/pinojs/pino/blob/main/docs/api.md#redact-array--object) — current version, JSON logging, and redaction. **[MEDIUM]**
- [Vitest 4 migration requirements](https://vitest.dev/guide/migration.html), [fake timers](https://vitest.dev/api/vi.html#vi-usefaketimers), and [coverage](https://vitest.dev/guide/coverage.html) — Node support and deterministic test facilities. **[MEDIUM]**
- [Playwright retries](https://playwright.dev/docs/test-retries), [trace viewer](https://playwright.dev/docs/trace-viewer-intro), and [API testing](https://playwright.dev/docs/api-testing) — E2E failure diagnostics and request testing. **[MEDIUM]**
- [GitHub OAuth app security practices](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/best-practices-for-creating-an-oauth-app) and [Node crypto timing-safe comparison](https://nodejs.org/api/crypto.html#cryptotimingsafeequala-b) — identity, scope, PKCE, secure storage, monitoring, and digest comparison. **[MEDIUM]**
- [Official MCP TypeScript server guide](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/server.md) — Streamable HTTP stateful/stateless lifecycle. **[MEDIUM]**
- [BullMQ connection requirements](https://docs.bullmq.io/guide/connections) and [production persistence requirements](https://docs.bullmq.io/guide/going-to-production) — evidence for not adding Redis/BullMQ at this scale. **[MEDIUM]**
- [Yjs introduction](https://docs.yjs.dev/) — CRDT scope is collaborative shared data/editing, not WeDig’s trigger durability problem. **[MEDIUM]**
- [Cloudflare Tunnel as a Windows service](https://developers.cloudflare.com/tunnel/advanced/local-management/as-a-service/windows/) and [Windows Task Scheduler restart-on-failure](https://learn.microsoft.com/en-us/windows/win32/taskschd/taskschedulerschema-restartonfailure-settingstype-element) — boot availability and restart support. **[MEDIUM]**

---
*Stack research: 2026-07-20. Scope limited to hardening the existing WeDig stack for Build Week and classroom use.*
