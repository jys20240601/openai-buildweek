<!-- refreshed: 2026-07-20 -->
# Architecture

**Analysis Date:** 2026-07-20

## System Overview

```text
+-----------------------------------------------------------------------+
| Browser / Next.js presentation                                       |
| `src/app/**/page.tsx` -> `src/components/*.tsx` -> Phaser office      |
+-------------------------------+---------------------------------------+
                                |
                    fetch / cookies / bearer tokens
                                v
+-----------------------------------------------------------------------+
| Next.js App Router transport                                         |
| REST handlers `src/app/api/**/route.ts` | MCP `src/app/api/mcp/route.ts` |
+--------------------+---------------------------+----------------------+
                     |                           |
                     v                           v
+----------------------------------+  +---------------------------------+
| Domain and persistence services  |  | In-process realtime hub         |
| `src/lib/auth-store.ts`          |  | `src/lib/room-events.ts`        |
| `src/lib/post-store.ts`          |  +---------------------------------+
| `src/lib/collab-store.ts`        |
+--------------------+-------------+
                     |
          +----------+-------------------------------+
          v                                          v
+-------------------------------+       +-------------------------------+
| SQLite `OPENCOLLAB_DB_PATH`   |       | Artifact files                |
| default `.data/opencollab.sqlite`     | default `.data/artifacts/`    |
+-------------------------------+       +-------------------------------+

External loop:
`src/components/live-room.tsx` -> `public/wedig-agent.mjs` -> Codex CLI
-> `/api/mcp` -> the same domain and persistence services above.
```

## Component Responsibilities

| Component | Responsibility | File |
|-----------|----------------|------|
| App Router pages | Select server-rendered page data and compose client components for the board, post, profile, import, fork, solve, and result screens. | `src/app/page.tsx`, `src/app/posts/[slug]/page.tsx`, `src/app/me/page.tsx` |
| Shared layout | Own global metadata, navigation, authentication navigation, and global styles. | `src/app/layout.tsx` |
| Board and post UI | Render public posts, detail tabs, progress, and approved artifact views. | `src/components/board.tsx`, `src/components/post-detail.tsx`, `src/components/post-artifacts.tsx` |
| Live collaboration client | Own browser session recovery, join approval polling, room snapshot polling, SSE presence consumption, chat/task actions, and resident-agent connector generation. | `src/components/live-room.tsx` |
| Office visualization | Project room members into a Phaser scene and publish normalized player positions back to the live-room client. | `src/components/office.tsx`, `src/components/pixel-office-game.tsx` |
| Room REST adapter | Validate HTTP input and bearer authorization, then delegate room operations to the collaboration store. | `src/app/api/rooms/_shared.ts`, `src/app/api/rooms/**/route.ts` |
| MCP adapter | Expose public post tools, account draft import, and authenticated room collaboration tools over MCP. | `src/app/api/mcp/route.ts` |
| Authentication service | Manage GitHub OAuth/PKCE, browser sessions, account agent tokens, cookies, and OAuth start throttling. | `src/lib/auth-store.ts` |
| Post service | Validate, persist, list, and retrieve community posts and private 24-hour draft imports. | `src/lib/post-store.ts` |
| Collaboration service | Own rooms, governed six-state task commands, messages, artifacts, credentials, audit effects, and transaction-consistent room snapshots. | `src/lib/collab-store.ts` |
| Collaboration projection | Derive exact integer task progress and explicit task/artifact/review/publication completion gates. | `src/lib/collab-projection.ts` |
| Presence event hub | Fan out process-local presence events to SSE listeners and rate-limit position writes. | `src/lib/room-events.ts` |
| Resident Codex runner | Exchange a one-time launch code, watch room state, run finite Codex MCP cycles, refresh/revoke tokens, and stop after repeated no-op cycles. | `public/wedig-agent.mjs` |
| Persistence outputs | Store relational state in one SQLite file and artifact bytes in room-scoped filesystem paths. | `src/lib/auth-store.ts`, `src/lib/post-store.ts`, `src/lib/collab-store.ts` |

## Pattern Overview

**Overall:** Next.js modular monolith with server-rendered entry pages, client-side collaboration views, thin REST/MCP adapters, and SQLite-backed domain modules.

**Key Characteristics:**
- Keep transport concerns in `src/app/api/` and domain/storage behavior in `src/lib/`; room handlers already share parsing and error translation through `src/app/api/rooms/_shared.ts`.
- Use the same collaboration operations from both HTTP and MCP adapters; `src/app/api/mcp/route.ts` and `src/app/api/rooms/**/route.ts` converge on `src/lib/collab-store.ts`.
- Treat the central SQLite database and artifact directory as canonical collaboration state; browser-only prototype state remains isolated in `src/components/fork-form.tsx`, `src/components/solution-room.tsx`, and `src/components/result-view.tsx`.
- Keep real-time presence as a fast in-process overlay while full room snapshots remain recoverable from SQLite through `src/lib/collab-store.ts` and `src/components/live-room.tsx`.

## Layers

**Presentation Layer:**
- Purpose: Render routes, forms, board views, room controls, and the pixel office.
- Location: `src/app/`, `src/components/`
- Contains: Server components, client components, CSS, React state, Phaser scene code, and browser storage adapters.
- Depends on: Next.js/React, Phaser, JSON REST endpoints under `src/app/api/`, and public assets under `public/assets/`.
- Used by: Browser users entering through `src/app/layout.tsx` and route pages such as `src/app/page.tsx`.

**Transport Layer:**
- Purpose: Translate REST or MCP requests into validated domain calls and serialize responses.
- Location: `src/app/api/`
- Contains: Next.js route handlers, shared room request parsing, GitHub OAuth callbacks, SSE streaming, and MCP tool registrations.
- Depends on: `src/lib/auth-store.ts`, `src/lib/post-store.ts`, `src/lib/collab-store.ts`, and `src/lib/room-events.ts`.
- Used by: Client components in `src/components/`, external MCP clients, `public/wedig-agent.mjs`, and smoke scripts in `scripts/`.

**Domain and Persistence Layer:**
- Purpose: Enforce identity, membership, task, message, artifact, post, and draft invariants while persisting state.
- Location: `src/lib/auth-store.ts`, `src/lib/post-store.ts`, `src/lib/collab-store.ts`
- Contains: Domain types, input guards, SQL schema creation/migrations, queries, transactions, token hashing, and artifact filesystem access.
- Depends on: Node `crypto`, `fs`, `path`, and `node:sqlite`; `src/lib/post-store.ts` also imports post types from `src/lib/data.ts`.
- Used by: Route handlers under `src/app/api/` and server-rendered pages such as `src/app/page.tsx` and `src/app/me/page.tsx`.

**Realtime Coordination Layer:**
- Purpose: Broadcast transient presence changes without making the browser wait for the next full snapshot.
- Location: `src/lib/room-events.ts`, `src/app/api/rooms/[code]/events/route.ts`
- Contains: Global listener maps, per-member write buckets, SSE subscription lifecycle, and keepalive pings.
- Depends on: `AgentState` from `src/lib/collab-store.ts` and authenticated room context from `src/app/api/rooms/_shared.ts`.
- Used by: Heartbeat handlers in `src/app/api/rooms/[code]/heartbeat/route.ts` and the SSE reader in `src/components/live-room.tsx`.

**Resident Agent Layer:**
- Purpose: Bridge a user's local Codex CLI into one room without embedding a durable room token in the downloaded connector.
- Location: `public/wedig-agent.mjs`, `src/components/live-room.tsx`
- Contains: One-time code exchange, short-lived token rotation, room change detection, finite Codex execution, and MCP configuration.
- Depends on: `src/app/api/agent-launch/exchange/route.ts`, `src/app/api/rooms/[code]/agent-token/route.ts`, `src/app/api/mcp/route.ts`, and the local Codex CLI.
- Used by: The generated `WeDig-AI-connect.cmd` assembled in `src/components/live-room.tsx`.

**Operational Evidence Layer:**
- Purpose: Exercise collaboration scenarios and export reproducible evidence without participating in application request handling.
- Location: `scripts/`, `02. output/`
- Contains: Multi-post scenario runners, MCP smoke clients, database evidence exporters, loop summaries, and committed evidence artifacts.
- Depends on: The public API surface in `src/app/api/`, SQLite schemas from `src/lib/`, and the runtime data directory `.data/`.
- Used by: Package scripts in `package.json` and CI verification in `.github/workflows/ci.yml`.

## Data Flow

### Primary Request Path

1. A dynamic post page resolves a seeded or persisted post and renders `PostDetail` (`src/app/posts/[slug]/page.tsx:8`).
2. `PostDetail` mounts `Office`, which composes the Phaser view and live-room client (`src/components/post-detail.tsx:35`).
3. `LiveRoom` verifies the GitHub session and restores a matching room token from browser storage (`src/components/live-room.tsx:80`).
4. Joining posts to `POST /api/posts/[slug]/room/join` validates the authenticated user and delegates membership creation or recovery (`src/app/api/posts/[slug]/room/join/route.ts:8`).
5. `joinPostRoom` creates or finds the post room, assigns host/member status, records pending approval where required, and returns a snapshot plus bearer token (`src/lib/collab-store.ts:145`).
6. Approved clients poll `GET /api/rooms/[code]` for canonical snapshots and consume `/events` for presence deltas (`src/components/live-room.tsx:172`, `src/components/live-room.tsx:214`).
7. `Office` projects the normalized snapshot into `LiveRoomView`, and `PixelOfficeGame` renders/moves the corresponding moles (`src/components/office.tsx:9`, `src/components/pixel-office-game.tsx:86`).

### Human-to-Agent Collaboration Flow

1. A host chat message is persisted through the messages route; an `@member` command also creates a task through the tasks route (`src/components/live-room.tsx:289`).
2. The room adapters validate the bearer token and delegate to `createMessage` or `createTask` (`src/app/api/rooms/[code]/messages/route.ts:5`, `src/app/api/rooms/[code]/tasks/route.ts:5`).
3. The owner or host advances the task only through the expected-version transition route and the explicit server state matrix (`src/app/api/rooms/[code]/tasks/[taskId]/route.ts`, `src/lib/collab-store.ts`).
4. An AI or browser submits real bytes with an idempotency key; `submitArtifact` writes the file and transactionally inserts its metadata without changing task state.
5. A host reviews artifact status independently; task approval remains a separate audited task command and publication remains a separate completion gate.
6. Public post artifact endpoints expose only approved files unless the request carries room membership authorization.

### Resident Codex MCP Flow

1. `LiveRoom` requests a two-minute one-time launch code and builds a self-deleting Windows connector without embedding a room token (`src/components/live-room.tsx:333`).
2. The downloaded connector starts `public/wedig-agent.mjs`, which exchanges the launch code for a 15-minute room agent token (`public/wedig-agent.mjs:26`).
3. The runner compares room signatures and invokes one ephemeral, read-only-sandboxed Codex cycle when messages, tasks, artifacts, or join requests change (`public/wedig-agent.mjs:88`).
4. Codex calls the MCP endpoint, whose server registers public, account, and room-scoped tools according to the supplied bearer token (`src/app/api/mcp/route.ts:16`).
5. MCP tools reuse `src/lib/collab-store.ts`, publish heartbeat events through `src/lib/room-events.ts`, and return structured MCP content (`src/app/api/mcp/route.ts:34`).
6. The runner refreshes the short-lived token before expiry and revokes the final token when the process stops (`public/wedig-agent.mjs:32`, `public/wedig-agent.mjs:116`).

### GitHub Login and Private Draft Import

1. The OAuth start route creates a PKCE attempt and state cookie, then redirects to GitHub (`src/app/api/auth/github/start/route.ts:5`).
2. The callback validates state, exchanges the code, fetches the GitHub profile, and creates a hashed server session (`src/app/api/auth/github/callback/route.ts:11`).
3. An authenticated browser can mint an account-scoped agent token from `src/app/api/auth/agent-token/route.ts`.
4. MCP exposes `create_post_draft` only for that account token and stores a 24-hour private draft (`src/app/api/mcp/route.ts:32`, `src/lib/post-store.ts:57`).
5. `NewPostForm` loads the owner-scoped draft, lets the human review it, and publishes through `POST /api/posts` (`src/components/new-post-form.tsx:10`).

**State Management:**
- Canonical relational state is synchronous SQLite accessed from `src/lib/auth-store.ts`, `src/lib/post-store.ts`, and `src/lib/collab-store.ts` through `OPENCOLLAB_DB_PATH` or `.data/opencollab.sqlite`.
- Canonical artifact bytes are stored under `OPENCOLLAB_ARTIFACT_DIR` or `.data/artifacts/` by `src/lib/collab-store.ts`.
- Transient SSE listeners, presence throttles, and OAuth-start throttles are process-global maps in `src/lib/room-events.ts` and `src/lib/auth-store.ts`.
- Room bearer tokens and legacy prototype state are browser-local in `src/components/live-room.tsx`, `src/components/fork-form.tsx`, and `src/components/solution-room.tsx`; React component state drives current UI projections.

## Key Abstractions

**Post:**
- Purpose: Represent a public work item with status, taxonomy, license, roles, and a weighted outline.
- Examples: `src/lib/data.ts`, `src/lib/post-store.ts`
- Pattern: Shared TypeScript domain shape backed by both seeded in-memory data and persisted `community_posts` rows.

**RoomAuth:**
- Purpose: Carry the authenticated member, room, display name, code, and host/member role after bearer validation.
- Examples: `src/lib/collab-store.ts`, `src/app/api/rooms/_shared.ts`
- Pattern: Capability context passed explicitly into all protected collaboration operations.

**Room Snapshot:**
- Purpose: Return one role-filtered aggregate containing room metadata, members, join requests, versioned tasks, messages, artifacts, legal actions, and canonical completion projection.
- Examples: `src/lib/collab-store.ts`, `src/components/live-room.tsx`
- Pattern: Server-side aggregate read model projected into the narrower `LiveRoomView` client model.

**CollaborationProjection:**
- Purpose: Return exact weighted task progress plus ordered task, artifact, independent-review, and host-publication gates.
- Examples: `src/lib/collab-projection.ts`, `src/lib/collab-store.ts`
- Pattern: Pure canonical-ID projection populated from one committed SQLite read snapshot and serialized unchanged by REST/MCP/post consumers.

**Artifact:**
- Purpose: Couple reviewed metadata in SQLite to immutable room-scoped bytes on disk.
- Examples: `src/lib/collab-store.ts`, `src/components/post-artifacts.tsx`
- Pattern: Metadata/blob split with SHA-256 digest, allowlisted media types, idempotent submission, and host review state.

**MCP Server Factory:**
- Purpose: Build a request-scoped tool surface based on public access, account-token identity, or room-token membership.
- Examples: `src/app/api/mcp/route.ts`
- Pattern: Adapter/factory around the same domain functions used by REST routes.

**LiveRoomView:**
- Purpose: Decouple collaboration API payloads from Phaser-facing member, call, and speech state.
- Examples: `src/components/live-room.tsx`, `src/components/office.tsx`, `src/components/pixel-office-game.tsx`
- Pattern: Client-side projection/bridge between React networking state and an imperative game scene.

## Entry Points

**Web Application:**
- Location: `src/app/layout.tsx`, `src/app/page.tsx`
- Triggers: Next.js navigation or an HTTP request to `/` and nested App Router pages.
- Responsibilities: Apply the site shell, load persisted plus seeded posts, and route into feature components.

**REST API:**
- Location: `src/app/api/**/route.ts`
- Triggers: Browser/client HTTP requests for auth, posts, rooms, tasks, messages, artifacts, presence, and agent tokens.
- Responsibilities: Authenticate, validate, call domain modules, and format HTTP responses.

**MCP API:**
- Location: `src/app/api/mcp/route.ts`
- Triggers: MCP `GET`, `POST`, or `DELETE` requests from Codex or smoke clients.
- Responsibilities: Construct the authorization-sensitive tool set and translate domain results into MCP content.

**Resident Agent:**
- Location: `public/wedig-agent.mjs`
- Triggers: The connector generated by `src/components/live-room.tsx` starts it with a one-time launch code.
- Responsibilities: Watch one room and run bounded Codex MCP cycles until stopped, expired, or repeatedly idle.

**Verification and Evidence Scripts:**
- Location: `scripts/buildweek-multi-post-loop.mjs`, `scripts/mcp-smoke.mjs`, `scripts/export-buildweek-evidence.mjs`, `scripts/summarize-buildweek-loops.mjs`
- Triggers: Explicit `node` commands or package scripts from `package.json`.
- Responsibilities: Exercise real API paths, verify MCP behavior, and derive committed evidence from runtime state.

## Architectural Constraints

- **Threading:** Protected API routes opt into the Node.js runtime under `src/app/api/**/route.ts`; synchronous `DatabaseSync` and filesystem calls in `src/lib/*-store.ts` block the serving process and are sized for the documented small LAN deployment.
- **Global state:** The database handle and numbered migrations are owned by `src/lib/db.ts`; listener/rate-limit maps remain on `globalThis` in `src/lib/room-events.ts` and `src/lib/auth-store.ts` to survive development reloads.
- **Single-process realtime:** SSE presence only reaches listeners in the same process because `src/lib/room-events.ts` has no external broker; multi-instance deployment requires a shared pub/sub layer.
- **Shared database file:** `src/lib/db.ts` owns the one SQLite connection, WAL/foreign-key/busy-timeout setup, and ordered migrations used by all stores.
- **Filesystem affinity:** Artifact metadata in `src/lib/collab-store.ts` assumes the corresponding file exists on the same host filesystem, so stateless or multi-host deployment requires shared object storage.
- **Authentication scopes:** Browser session cookies, account agent tokens, room membership tokens, room agent tokens, and one-time launch codes are distinct capabilities implemented across `src/lib/auth-store.ts` and `src/lib/collab-store.ts`; do not interchange them.
- **Circular imports:** No circular chain is detected among the current `src/app/`, `src/components/`, and `src/lib/` imports; preserve the direction from transport/presentation into `src/lib/`, with only shared types flowing outward.
- **Client boundary:** Phaser is loaded dynamically inside the client-only `src/components/pixel-office-game.tsx`; do not import it into server components or Node route handlers.

## Anti-Patterns

### Bypassing Central Database Ownership

**What happens:** A feature opens or migrates the collaboration SQLite file outside `src/lib/db.ts`.
**Why it's wrong:** Connection behavior, schema order, and cross-domain transaction assumptions can drift.
**Do this instead:** Add numbered schema work to `src/lib/db.ts` and keep domain commands behind the owning store boundary.

### Parallel Browser-Only Collaboration Models

**What happens:** Fork lineage and the older blind solution/result flow persist only in `localStorage` through `src/components/fork-form.tsx`, `src/components/solution-room.tsx`, and `src/components/result-view.tsx`, while live rooms use central persistence.
**Why it's wrong:** Browser-only records cannot be shared, authorized, recovered on another device, or included in the canonical evidence pipeline rooted in `src/lib/collab-store.ts`.
**Do this instead:** Build new collaborative features on route handlers under `src/app/api/` and the canonical stores in `src/lib/`; treat those localStorage components as isolated prototype behavior.

### Extending Full-Snapshot Polling for Realtime Events

**What happens:** `src/components/live-room.tsx` polls the entire room snapshot every second while also maintaining SSE for presence changes.
**Why it's wrong:** Adding more high-frequency behavior to the polling path multiplies synchronous SQLite reads and payload size even though `src/lib/room-events.ts` already provides an event channel.
**Do this instead:** Keep polling as recovery/consistency behavior and add transient realtime event types beside presence in `src/lib/room-events.ts` and `src/app/api/rooms/[code]/events/route.ts`, with canonical writes still going through `src/lib/collab-store.ts`.

## Error Handling

**Strategy:** Validate at transport and domain boundaries, map expected domain errors to stable client responses, and avoid exposing internal exception details.

**Patterns:**
- Room routes call `body`, `text`, `authorize`, and `caught` in `src/app/api/rooms/_shared.ts` for payload limits, JSON shape checks, bearer validation, and 400/403/409/413/500 mapping.
- Authentication routes in `src/app/api/auth/` return explicit 400/401/429/502/503 responses and clear OAuth cookies on callback failure.
- Store modules in `src/lib/auth-store.ts` and `src/lib/collab-store.ts` wrap multi-write operations in `BEGIN IMMEDIATE` with rollback-on-error.
- MCP tools in `src/app/api/mcp/route.ts` convert rejected operations into MCP `isError` results rather than returning raw exceptions.
- Client components such as `src/components/live-room.tsx` normalize non-OK JSON responses into displayable error state and retry recoverable snapshot/SSE failures.

## Cross-Cutting Concerns

**Logging:** Application request code has no centralized logger; operational progress is written with `console.log`/`console.error` in `public/wedig-agent.mjs`, while verification scripts under `scripts/` generate durable reports in `02. output/`.
**Validation:** HTTP payload sizes and scalar constraints are enforced in `src/app/api/rooms/_shared.ts`; domain invariants and path/media guards live in `src/lib/*-store.ts`; MCP inputs use Zod schemas in `src/app/api/mcp/route.ts`.
**Authentication:** GitHub OAuth creates HttpOnly browser sessions in `src/lib/auth-store.ts`; REST room access uses hashed member/agent bearer tokens from `src/lib/collab-store.ts`; MCP conditionally exposes account or room tools in `src/app/api/mcp/route.ts`.

---

*Architecture analysis: 2026-07-20*
