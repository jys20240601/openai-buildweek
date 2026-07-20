# Codebase Concerns
**Analysis Date:** 2026-07-20

## Tech Debt

### Runtime schema creation substitutes for migrations
- **Issue:** Three store modules independently open the same database and execute `CREATE TABLE`, `ALTER TABLE`, and index statements during ordinary request handling.
- **Files:** `src/lib/auth-store.ts`, `src/lib/collab-store.ts`, `src/lib/post-store.ts`
- **Impact/Cause:** Schema history is not versioned, rollback is unavailable, and a cold request can perform production DDL. The duplicated module-level `DatabaseSync` singletons also make connection lifecycle and test reset behavior implicit.
- **Fix approach:** Introduce numbered, transactional migrations run before serving traffic; centralize connection ownership and schema version checks in one persistence module.

### Two collaboration products coexist
- **Issue:** The central room workflow is implemented beside a browser-only demo workflow whose submissions, approvals, results, and forks live in `localStorage` and only resolve seeded posts.
- **Files:** `src/components/solution-room.tsx`, `src/components/result-view.tsx`, `src/components/fork-form.tsx`, `src/components/fork-detail.tsx`, `src/app/posts/[slug]/solve/page.tsx`, `src/app/posts/[slug]/result/page.tsx`, `src/app/posts/[slug]/fork/page.tsx`
- **Impact/Cause:** Similar product concepts have incompatible trust and persistence models; community posts can be opened by `src/app/posts/[slug]/page.tsx` but not by the legacy solve/result/fork routes.
- **Fix approach:** Remove or clearly isolate the demo routes, then implement lineage and result views over the central tasks/artifacts/reviews tables for both seeded and community posts.

### Business state is derived in multiple places
- **Issue:** Post status, room phase, outline progress, and task status are calculated separately instead of sharing one server-side state model.
- **Files:** `src/lib/post-store.ts`, `src/lib/collab-store.ts`, `src/components/post-detail.tsx`, `src/components/board.tsx`, `src/app/me/page.tsx`
- **Impact/Cause:** The home board, detail progress tab, and My Page can disagree about whether the same collaboration is open, active, or complete.
- **Fix approach:** Define one transition model and persist authoritative post/room state; derive all UI labels from that state.

## Known Bugs

### Detail progress never advances from real work
- **Problem:** `PostDetail` passes `completeNext`, but `Office` renames the callback to `_onTaskDone` and never calls it; the progress tab therefore remains at its stored initial value regardless of approved tasks or artifacts.
- **Files:** `src/components/post-detail.tsx`, `src/components/office.tsx`, `src/components/live-room.tsx`
- **Impact/Trigger:** Completing and approving a room task does not update the displayed outline percentage. Any old value is browser-local and can differ by device or user.
- **Fix approach:** Delete the local counter and calculate progress from server task approvals mapped to outline items, or wire a verified approval event to a server mutation.

### Community posts remain `open` after completion
- **Problem:** New rows rely on the `community_posts.status` default, while task/artifact approval never updates that column.
- **Files:** `src/lib/post-store.ts`, `src/lib/collab-store.ts`, `src/components/board.tsx`, `src/app/page.tsx`
- **Impact/Trigger:** Even when `getPostCollaborationSummary()` reports `협업 완료`, the home card and open-work count continue to classify the post as open.
- **Fix approach:** Update post status transactionally when collaboration completion criteria change, or derive board status from the same collaboration query.

### Pending or rejected members can receive tasks through the API
- **Problem:** `createTask()` verifies only that a member ID belongs to the room; it does not require `membership_status='approved'`.
- **Files:** `src/lib/collab-store.ts`, `src/app/api/rooms/[code]/tasks/route.ts`, `src/app/api/mcp/route.ts`
- **Impact/Trigger:** A host or host-scoped MCP client can assign work to a pending/rejected member who cannot authenticate to read or complete it.
- **Fix approach:** Add the approved-status predicate and a regression test for both REST and MCP task creation.

### Rejoining rotates the only browser room token
- **Problem:** Every `joinPostRoom()` call overwrites an existing member's `token_hash`; another tab's pending-status poll or active room request immediately loses authorization.
- **Files:** `src/lib/collab-store.ts`, `src/components/live-room.tsx`, `tests/session-recovery.spec.ts`
- **Impact/Trigger:** Opening/rejoining the same post in another tab can force the first tab into repeated recovery, and a pending tab cannot recover through the approved-session path.
- **Fix approach:** Store multiple expiring room sessions per member or make rejoin idempotently reuse a valid browser session; add a pending-member multi-tab test.

### Presence detail cannot be cleared
- **Problem:** `heartbeat()` uses `COALESCE` for `agent_detail`, while request parsing converts an empty detail to `undefined`; once set, stale detail survives later state changes.
- **Files:** `src/lib/collab-store.ts`, `src/app/api/rooms/[code]/heartbeat/route.ts`, `src/components/live-room.tsx`
- **Impact/Trigger:** A mole may show an old task description after becoming idle, done, or starting unrelated work.
- **Fix approach:** Distinguish omitted fields from explicit null/clear operations and clear detail on defined state transitions.

## Security Considerations

### Anonymous legacy room APIs provide approved write access
- **Risk:** Anyone can create a room or join an existing six-character room as an immediately approved member; both endpoints lack account checks and rate limits.
- **Files:** `src/app/api/rooms/route.ts`, `src/app/api/rooms/[code]/join/route.ts`, `src/lib/collab-store.ts`
- **Impact/Trigger:** Automated callers can allocate unlimited database rows, obtain bearer tokens, post chat, and upload repeated 5 MiB artifacts, enabling spam and disk exhaustion outside the governed post membership flow.
- **Recommendation:** Remove the legacy endpoints from production or require authenticated ownership, pending approval, quotas, and durable rate limits.

### Primary room tokens are non-expiring and browser-readable
- **Risk:** `oc_` tokens have no expiry/revocation record and are persisted in `localStorage`.
- **Files:** `src/lib/collab-store.ts`, `src/components/live-room.tsx`, `src/components/post-artifacts.tsx`
- **Impact/Trigger:** A token exposed by browser compromise, extension access, copied storage, or a future XSS remains valid until a rejoin happens to rotate it.
- **Recommendation:** Use short-lived, revocable server-side sessions in HttpOnly cookies or tightly scoped expiring tokens; add leave/revoke-all controls.

### Account agent tokens lack user-visible revocation
- **Risk:** `ocu_` tokens last 30 days and up to five remain active, but the UI/API only issues tokens and cannot list or revoke them.
- **Files:** `src/lib/auth-store.ts`, `src/app/api/auth/agent-token/route.ts`, `src/components/import-session.tsx`
- **Impact/Trigger:** A copied prompt contains a bearer credential that continues to create private drafts after the user closes the page.
- **Recommendation:** Add token inventory, last-used display, immediate revoke/revoke-all, narrower scopes, and a shorter default lifetime.

### Proxy headers are trusted without an allowlisted proxy boundary
- **Risk:** OAuth origin construction and login throttling accept `x-forwarded-host`, `x-forwarded-proto`, `x-forwarded-for`, and `x-real-ip` directly.
- **Files:** `src/lib/auth-store.ts`, `src/app/api/auth/github/start/route.ts`, `src/app/api/auth/github/callback/route.ts`
- **Impact/Trigger:** If the front proxy does not overwrite these headers, a client can influence OAuth redirect origins/cookie security decisions and spoof IPs to bypass throttling.
- **Recommendation:** Configure one canonical public origin, strip inbound forwarding headers at the edge, and consume only proxy-authenticated client IP metadata.

### Security headers and external asset pinning are absent
- **Risk:** No CSP, HSTS, frame-ancestor, referrer, or permissions policy is configured, while the root layout loads an unversioned third-party stylesheet.
- **Files:** `next.config.ts`, `src/app/layout.tsx`
- **Impact/Trigger:** The browser has fewer containment layers around bearer-bearing pages, and a CDN change/outage can alter or break the UI.
- **Recommendation:** Add tested response headers, self-host or version-and-integrity-pin the font CSS, and keep `X-Content-Type-Options` coverage consistent beyond artifact routes.

## Performance Bottlenecks

### One-second full-room polling amplifies synchronous database work
- **Problem:** Every connected browser fetches a complete snapshot every second even while an SSE stream is also open; each snapshot performs multiple synchronous queries and the poll writes a heartbeat.
- **Files:** `src/components/live-room.tsx`, `src/lib/collab-store.ts`, `src/app/api/rooms/[code]/route.ts`, `src/app/api/rooms/[code]/events/route.ts`
- **Impact/Trigger:** Client count multiplies event-loop blocking, SQLite writes, and response payload size; idle rooms still generate constant work.
- **Improvement path:** Use SSE/WebSocket events for all room deltas, reduce polling to a slow reconciliation interval with backoff, and add snapshot versioning.

### Synchronous SQLite and filesystem calls block the Node process
- **Problem:** Request paths use `DatabaseSync`, `readFileSync`, and `writeFileSync`, with three synchronous database connections targeting one file.
- **Files:** `src/lib/auth-store.ts`, `src/lib/collab-store.ts`, `src/lib/post-store.ts`
- **Impact/Trigger:** OAuth, polling, messages, artifact upload/download, and page rendering serialize on the event loop during I/O or lock waits.
- **Improvement path:** Move to an async database driver/service and streaming artifact storage; at minimum isolate blocking work in workers and instrument query/lock duration.

### Artifact upload buffers several copies in memory
- **Problem:** REST upload reads the entire JSON body as text, holds base64, decodes to a `Buffer`, hashes it, and synchronously writes it; the accepted request-body ceiling is far above the 5 MiB artifact limit.
- **Files:** `src/app/api/rooms/_shared.ts`, `src/app/api/rooms/[code]/artifacts/route.ts`, `src/lib/collab-store.ts`
- **Impact/Trigger:** Concurrent uploads create high transient memory and event-loop stalls before size rejection.
- **Improvement path:** Accept streaming multipart/binary uploads with early byte limits and incremental hashing, preferably to object storage.

### Public post queries are unbounded
- **Problem:** Home, My Page, REST listing, and MCP search load complete result sets; search then filters them in application memory.
- **Files:** `src/lib/post-store.ts`, `src/app/page.tsx`, `src/app/me/page.tsx`, `src/app/api/posts/route.ts`, `src/app/api/mcp/route.ts`
- **Impact/Trigger:** Database time, server memory, serialized JSON, and page render time grow linearly with posts.
- **Improvement path:** Add indexed pagination/cursors and database-side search/filtering with explicit result limits.

## Fragile Areas

### Artifact metadata and bytes are only partially atomic
- **Risk:** A blob is written before the database transaction begins; a process crash between those operations leaves an orphan, while a missing/corrupt blob makes metadata-backed reads throw.
- **Files:** `src/lib/collab-store.ts`, `src/app/api/rooms/[code]/artifacts/[artifactId]/download/route.ts`, `src/app/api/posts/[slug]/artifacts/[artifactId]/route.ts`
- **Impact/Trigger:** Power loss, disk errors, manual file movement, or restore mismatch can desynchronize approved evidence from its metadata.
- **Recommendation:** Add a staged-object state, reconciliation/garbage-collection job, checksum verification, and atomic backup/restore procedure spanning DB plus artifact directory.

### Process-local coordination silently fails across replicas
- **Risk:** SSE subscriptions, presence rate limits, and OAuth rate limits are global in-memory maps.
- **Files:** `src/lib/room-events.ts`, `src/lib/auth-store.ts`, `src/app/api/rooms/[code]/events/route.ts`
- **Impact/Trigger:** Restarts erase limits, and requests routed to different processes do not share presence events or throttling state.
- **Recommendation:** Put pub/sub and rate-limit state in a shared service with TTLs and stable client identity.

### Startup automation can leave a partial deployment
- **Risk:** The server is started before cloudflared prerequisites are validated, and an existing listener on port 3108 is accepted without proving it is WeDig or healthy.
- **Files:** `scripts/start-wedig-production.ps1`, `scripts/classroom-status.ps1`, `package.json`
- **Impact/Trigger:** Missing tunnel configuration can throw after leaving the app process running; an unrelated/stale listener suppresses restart and is logged as success.
- **Recommendation:** Preflight all dependencies first, then use a process supervisor and authenticated health/readiness endpoint; roll back partial starts.

### Time-only ordering is ambiguous under concurrency
- **Risk:** Messages and several other lists order only by ISO timestamp; concurrent writes can share the same millisecond without a secondary key.
- **Files:** `src/lib/collab-store.ts`, `src/lib/room-events.ts`
- **Impact/Trigger:** Clients can disagree about the newest speech/message, affecting mention-driven movement and recovery evidence.
- **Recommendation:** Add a monotonic sequence or order by `(created_at, id)` consistently and expose a cursor.

## Scaling Limits

### The persistence design is explicitly single-node and small-room
- **Problem:** The implementation comments target fewer than 50 seats, uses one local SQLite/WAL database and local artifact directory, and caps one process at 100 SSE listeners per room.
- **Files:** `src/lib/collab-store.ts`, `src/lib/room-events.ts`, `scripts/start-wedig-production.ps1`
- **Impact/Trigger:** Horizontal replicas cannot share state correctly, and a host failure takes database, files, and collaboration traffic offline together.
- **Improvement path:** Move durable data to a managed relational database/object store, introduce shared pub/sub, and define tested room/user/upload quotas.

### Presence and snapshots scale with users squared in practice
- **Problem:** Each user publishes frequent position updates while every user also polls a room snapshot containing every approved member and recent room data.
- **Files:** `src/components/pixel-office-game.tsx`, `src/components/live-room.tsx`, `src/app/api/rooms/[code]/heartbeat/route.ts`
- **Impact/Trigger:** Larger rooms produce rapidly increasing writes, fan-out, and repeated full-member payloads.
- **Improvement path:** Batch/coalesce presence, broadcast compact deltas, cap update frequency by room capacity, and load chat/tasks/artifacts separately.

### Retention is opportunistic rather than managed
- **Problem:** Expired drafts, sessions, agent tokens, launch rows, messages, rooms, and artifacts do not share a scheduled retention/cleanup policy.
- **Files:** `src/lib/auth-store.ts`, `src/lib/post-store.ts`, `src/lib/collab-store.ts`
- **Impact/Trigger:** Long-running deployments accumulate rows and files even when credentials are no longer usable.
- **Improvement path:** Define retention per entity, run observable cleanup jobs, and provide export/delete controls before enforcing deletion.

## Dependencies at Risk

### MCP server dependency is a beta release
- **Risk:** Production routing imports `@modelcontextprotocol/server` version `2.0.0-beta.4` directly into the public MCP endpoint.
- **Files:** `package.json`, `package-lock.json`, `src/app/api/mcp/route.ts`
- **Impact/Trigger:** Beta API or protocol behavior can change, forcing endpoint rewrites or interoperability regressions.
- **Recommendation:** Pin an exact reviewed version, wrap the library behind a local adapter, and add protocol contract tests before upgrades.

### Runtime compatibility is not declared
- **Risk:** Core persistence depends on `node:sqlite`, but no `engines` field or repository runtime-version file constrains Node; CI chooses Node 22 while local type packages target Node 26.
- **Files:** `package.json`, `package-lock.json`, `.github/workflows/ci.yml`, `src/lib/collab-store.ts`
- **Impact/Trigger:** Install/build/runtime behavior can differ between CI, the Windows deployment, and contributors' machines.
- **Recommendation:** Pin and document one supported Node line, enforce it in package metadata and startup checks, and test upgrades deliberately.

### Delivery dependencies float outside the npm lockfile
- **Risk:** CI actions use moving major tags and the font stylesheet URL has no package version or integrity hash.
- **Files:** `.github/workflows/ci.yml`, `src/app/layout.tsx`
- **Impact/Trigger:** Upstream releases can change CI behavior or production rendering without a repository diff.
- **Recommendation:** Pin actions by reviewed commit SHA and self-host/pin external frontend assets with automated update review.

## Missing Critical Features

### No backup, restore, or disaster-recovery path
- **Problem:** Production stores the only database and artifact evidence under local `.data`, but deployment automation has no coordinated backup, restore validation, or point-in-time recovery.
- **Files:** `scripts/start-wedig-production.ps1`, `src/lib/collab-store.ts`, `src/lib/post-store.ts`, `src/lib/auth-store.ts`, `.gitignore`
- **Impact:** Host disk loss or SQLite corruption can remove accounts, review history, and approved files that the product presents as durable evidence.
- **Fix approach:** Implement encrypted, versioned DB-plus-artifact backups, periodic restore drills, and documented recovery objectives.

### No operational health or observability surface
- **Problem:** The status script probes a page and port, while application errors are collapsed to generic responses and no metrics/structured audit pipeline is present.
- **Files:** `scripts/classroom-status.ps1`, `src/app/api/rooms/_shared.ts`, `scripts/start-wedig-production.ps1`
- **Impact:** Operators cannot distinguish database lock, disk capacity, artifact corruption, OAuth failure, or SSE saturation before users report it.
- **Fix approach:** Add liveness/readiness checks, structured logs with request IDs, storage/latency/error metrics, disk alerts, and security audit events.

### User content has no moderation or secret-scanning control
- **Problem:** Posts, chat, draft imports, review notes, and text artifacts rely on user warnings; there is no report/quarantine workflow or automated sensitive-data screening.
- **Files:** `src/components/new-post-form.tsx`, `src/components/import-session.tsx`, `src/app/api/posts/route.ts`, `src/lib/collab-store.ts`
- **Impact:** Public approved artifacts or posts can expose credentials, personal data, abuse, or prohibited content, and operators lack a removal trail.
- **Fix approach:** Add pre-publication scanning, report/quarantine/takedown workflows, immutable moderation audit records, and owner deletion/export controls.

### Stars and progress are presentation-only
- **Problem:** Star changes and outline completion are client-local state with no authenticated API or durable ownership model.
- **Files:** `src/components/board.tsx`, `src/components/post-detail.tsx`, `src/lib/post-store.ts`
- **Impact:** Counts are not trustworthy, vanish on refresh/device changes, and cannot support ranking or collaboration accountability.
- **Fix approach:** Implement authenticated, idempotent server mutations with uniqueness constraints and derive counts/progress from durable records.

## Test Coverage Gaps

### Core domain and security logic has no direct tests
- **Problem:** The suite is browser E2E only; there are no focused tests for schema migration, authorization predicates, token expiry/revocation, filename/base64 validation, idempotency conflicts, proxy-origin handling, or rate-limit behavior.
- **Files:** `tests/opencollab.spec.ts`, `tests/live-room.spec.ts`, `tests/results-tab.spec.ts`, `src/lib/auth-store.ts`, `src/lib/collab-store.ts`, `src/app/api/rooms/_shared.ts`
- **Risk:** Edge cases require expensive browser setup and several critical branches remain unexercised.
- **Recommendation:** Add isolated store/API tests with temporary databases/filesystems and table-driven negative authorization/input cases.

### CI does not exercise the real OAuth and deployment boundary
- **Problem:** Tests enable `OPENCOLLAB_TEST_AUTH` and run on Ubuntu, while production authentication is GitHub OAuth behind Cloudflare and startup is Windows PowerShell.
- **Files:** `playwright.config.ts`, `src/app/api/auth/test-login/route.ts`, `.github/workflows/ci.yml`, `scripts/start-wedig-production.ps1`
- **Risk:** Cookie flags, forwarded headers, OAuth redirects, PowerShell process handling, and tunnel preflight can regress while CI remains green.
- **Recommendation:** Add mocked GitHub OAuth contract tests, canonical-origin tests, and a Windows deployment-script job or Pester suite.

### Completion/status behavior is asserted only structurally
- **Problem:** The progress test checks that three cards render, but never completes a task and verifies post status/progress transitions.
- **Files:** `tests/approved-design.spec.ts`, `tests/my-page.spec.ts`, `src/components/office.tsx`, `src/components/post-detail.tsx`
- **Risk:** The currently disconnected `onTaskDone` callback and open-vs-complete disagreement are not detected.
- **Recommendation:** Add an end-to-end transition test from task creation through artifact approval to board, detail, and My Page consistency.

### Concurrency and failure recovery are untested
- **Problem:** CI forces one Playwright worker and does not simulate SQLite lock contention, simultaneous joins/messages, process restart, WAL recovery, missing blobs, SSE reconnection across processes, or disk-full writes.
- **Files:** `playwright.config.ts`, `.github/workflows/ci.yml`, `src/lib/collab-store.ts`, `src/lib/room-events.ts`, `tests/session-recovery.spec.ts`
- **Risk:** The test configuration hides the contention and multi-instance modes most likely to break the synchronous/local design.
- **Recommendation:** Add deterministic concurrent API tests, restart/recovery fixtures, storage fault injection, and a separate multi-worker stress job.

---
*Concerns audit: 2026-07-20*
