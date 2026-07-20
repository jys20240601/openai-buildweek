# External Integrations

**Analysis Date:** 2026-07-20

## APIs & External Services

**Identity:**
- GitHub OAuth - Authenticates human users with OAuth 2.0 authorization code flow plus PKCE in `src/app/api/auth/github/start/route.ts` and `src/app/api/auth/github/callback/route.ts`.
  - SDK/Client: Native `fetch` calls GitHub's authorization, access-token, and `/user` endpoints from `src/app/api/auth/github/callback/route.ts`; no GitHub SDK is declared in `package.json`.
  - Auth: `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` are read by `src/lib/auth-store.ts` and required by `scripts/start-wedig-production.ps1`.
  - Scope: The login request asks only for `read:user` in `src/app/api/auth/github/start/route.ts`.
  - Callback: Register `/api/auth/github/callback` at the public origin handled by `src/app/api/auth/github/callback/route.ts`; the production example is documented in `README.md`.

**AI Agent Runtime:**
- OpenAI Codex CLI - A downloaded/local connector launches finite `codex exec --ephemeral --model gpt-5.6-sol` cycles from `public/wedig-agent.mjs`.
  - SDK/Client: External `codex` executable spawned through Windows PowerShell by `public/wedig-agent.mjs`; no OpenAI SDK is declared in `package.json`.
  - Protocol: Each Codex process receives the application MCP endpoint as the required `wedig_room` server in `public/wedig-agent.mjs`.
  - Auth: Room bearer tokens are passed through `WEDIG_ROOM_TOKEN` and named as an MCP bearer-token environment variable in `public/wedig-agent.mjs`; the application does not declare an OpenAI API-key environment variable in `package.json` or `src/`.
  - Lifecycle: One-time launch codes exchange for 15-minute agent tokens through `src/app/api/agent-launch/exchange/route.ts` and `src/lib/collab-store.ts`, with refresh/revocation performed by `public/wedig-agent.mjs`.

**Agent Protocol:**
- Model Context Protocol Streamable HTTP - Public, account, and room tools are served by the Next.js route `src/app/api/mcp/route.ts`.
  - SDK/Client: `@modelcontextprotocol/server` 2.0.0-beta.4 and `zod` 4.4.3 are declared in `package.json`; client smoke/call utilities are `scripts/mcp-smoke.mjs` and `scripts/mcp-call.mjs`.
  - Auth: Public tools need no token; account tools use `ocu_` bearer tokens from `src/lib/auth-store.ts`; room tools use member or short-lived agent bearer tokens from `src/lib/collab-store.ts`.
  - Methods: The endpoint exports GET, POST, and DELETE from `src/app/api/mcp/route.ts` and validates MCP protocol behavior in `scripts/mcp-smoke.mjs`.

**Hosting & Edge:**
- Cloudflare Tunnel - The production service is published through a named `wedig-prod` tunnel started by `scripts/start-wedig-production.ps1`.
  - SDK/Client: External `cloudflared.exe` is discovered and spawned by `scripts/start-wedig-production.ps1`; it is not included in `package.json`.
  - Auth: Tunnel credentials/configuration are external to the repository at the user-level config path constructed in `scripts/start-wedig-production.ps1`; the config contents are not part of this map.
- jsDelivr CDN - The browser loads the Galmuri font stylesheet from jsDelivr in `src/app/layout.tsx`.
  - SDK/Client: Browser `<link rel="stylesheet">` in `src/app/layout.tsx`.
  - Auth: None in `src/app/layout.tsx`.

## Data Storage

**Databases:**
- SQLite on the local filesystem - Authentication, posts/drafts, rooms, membership, tasks, messages, artifacts, and token metadata share one database initialized by `src/lib/auth-store.ts`, `src/lib/post-store.ts`, and `src/lib/collab-store.ts`.
  - Connection: `OPENCOLLAB_DB_PATH`, defaulting to `.data/opencollab.sqlite`, is read independently by `src/lib/auth-store.ts`, `src/lib/post-store.ts`, and `src/lib/collab-store.ts`.
  - Client: Node's built-in synchronous `DatabaseSync` from `node:sqlite`; no ORM/database client dependency exists in `package.json`.
  - Durability: Foreign keys, WAL mode, and a 5-second busy timeout are enabled by each store in `src/lib/auth-store.ts`, `src/lib/post-store.ts`, and `src/lib/collab-store.ts`.
  - Schema ownership: User/session tables are in `src/lib/auth-store.ts`, post/draft tables are in `src/lib/post-store.ts`, and collaboration/artifact tables are in `src/lib/collab-store.ts`.

**File Storage:**
- Local filesystem only - Artifact bytes are stored as per-room `.blob` files under `OPENCOLLAB_ARTIFACT_DIR` (default `.data/artifacts`) by `src/lib/collab-store.ts`.
- Artifact metadata and SHA-256 digests remain in SQLite while files use exclusive creation and restrictive mode settings in `src/lib/collab-store.ts`.
- Production paths are set to project-local `.data/opencollab.sqlite` and `.data/artifacts` by `scripts/start-wedig-production.ps1`; `.data/` is excluded from version control by `.gitignore`.

**Caching:**
- No external cache service is present in `package.json`; OAuth rate buckets and live-room listeners are in-memory process globals in `src/lib/auth-store.ts` and `src/lib/room-events.ts`.
- GitHub OAuth fetches explicitly use `cache: "no-store"` in `src/app/api/auth/github/callback/route.ts`, and authentication responses set no-store headers in `src/app/api/auth/github/start/route.ts` and `src/app/api/auth/github/callback/route.ts`.

## Authentication & Identity

**Auth Provider:**
- GitHub OAuth plus custom first-party sessions - OAuth profile retrieval is in `src/app/api/auth/github/callback/route.ts`; user/session persistence and cookie serialization are in `src/lib/auth-store.ts`.
  - Implementation: PKCE verifier/state is stored in a short-lived HttpOnly SameSite=Lax cookie, and successful login creates a seven-day hashed session token cookie in `src/lib/auth-store.ts`.
  - Implementation: Session tokens, account-agent tokens, room member tokens, room-agent tokens, and one-time launch codes are stored only as SHA-256 hashes by `src/lib/auth-store.ts` and `src/lib/collab-store.ts`.
  - Implementation: Account MCP tokens last 30 days and are capped to five per user in `src/lib/auth-store.ts`; room-agent tokens last 15 minutes and launch codes last two minutes in `src/lib/collab-store.ts`.
  - Implementation: Test-only login is disabled unless `OPENCOLLAB_TEST_AUTH=1` in `src/lib/auth-store.ts` and `src/app/api/auth/test-login/route.ts`; Playwright enables it only in `playwright.config.ts`.
  - Authorization: Host/member roles and approved membership status gate tasks, artifacts, joins, and reviews in `src/lib/collab-store.ts` and the handlers under `src/app/api/rooms/`.

## Monitoring & Observability

**Error Tracking:**
- None detected - No Sentry, OpenTelemetry, APM, or error-tracking dependency appears in `package.json`, and route handlers use local error responses such as `src/app/api/auth/github/callback/route.ts`.

**Logs:**
- Production startup, server stdout/stderr, and tunnel stdout/stderr are written under `02. output/` by `scripts/start-wedig-production.ps1`.
- Resident-agent lifecycle and failures are emitted to stdout/stderr by `public/wedig-agent.mjs`; no centralized log transport is configured in `package.json`.
- Service reachability, LAN URLs, and optional room counts are checked interactively by `scripts/classroom-status.ps1`.
- CI build and test output is retained by the GitHub Actions job defined in `.github/workflows/ci.yml`; Playwright traces and screenshots are configured in `playwright.config.ts`.

## CI/CD & Deployment

**Hosting:**
- Self-hosted Windows Node.js - `scripts/start-wedig-production.ps1` starts `npm run classroom:prod`, which binds Next.js to `0.0.0.0:3108` through `package.json`.
- Cloudflare named tunnel - `scripts/start-wedig-production.ps1` connects the local service to the public `wedig.dev` deployment described in `README.md`.
- Persistent storage is local to the host under `.data/`, as set by `scripts/start-wedig-production.ps1` and ignored by `.gitignore`; the deployment is not stateless.

**CI Pipeline:**
- GitHub Actions - Pushes and pull requests run `npm ci`, Playwright Chromium installation, `npm run typecheck`, `npm run build`, and `npm run test:e2e` on Ubuntu/Node 22 in `.github/workflows/ci.yml`.
- No automated deployment job is defined in `.github/workflows/ci.yml`; production startup is an operational PowerShell flow in `scripts/start-wedig-production.ps1`.

## Environment Configuration

**Required env vars:**
- `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` - Required for GitHub sign-in by `src/lib/auth-store.ts`; the production launcher fails closed when the user-scoped variables are missing in `scripts/start-wedig-production.ps1`.
- `WEDIG_AGENT_LAUNCH`, `WEDIG_ROOM_CODE`, `WEDIG_ORIGIN` - Required to start the resident connector in `public/wedig-agent.mjs`; launch codes are issued by `src/lib/collab-store.ts`.
- `WEDIG_ROOM_TOKEN` - Injected internally into each Codex child process as the MCP bearer token by `public/wedig-agent.mjs`; do not persist or expose it.

**Optional/runtime env vars:**
- `OPENCOLLAB_DB_PATH` - Overrides the SQLite file used by `src/lib/auth-store.ts`, `src/lib/post-store.ts`, and `src/lib/collab-store.ts`; defaults to `.data/opencollab.sqlite`.
- `OPENCOLLAB_ARTIFACT_DIR` - Overrides artifact storage in `src/lib/collab-store.ts`; defaults to `.data/artifacts`.
- `NEXT_DIST_DIR` - Isolates Next.js build directories in `next.config.ts`; Playwright sets it in `playwright.config.ts`.
- `OPENCOLLAB_TEST_AUTH`, `PLAYWRIGHT_BASE_URL`, `OPENCOLLAB_TEST_RUN_ID`, and `CI` - Control test authentication, server reuse, test data isolation, worker count, and retries in `playwright.config.ts`.
- `WEDIG_AGENT_MAX_MS` and `WEDIG_AGENT_REASONING` - Tune connector lifetime and Codex reasoning effort in `public/wedig-agent.mjs`.
- `OPENCOLLAB_MCP_URL`, `OPENCOLLAB_ROOM_TOKEN`, `OPENCOLLAB_ACCOUNT_TOKEN`, and `OPENCOLLAB_TOKEN` - Configure command-line MCP clients in `scripts/mcp-call.mjs` and `scripts/mcp-smoke.mjs`.

**Secrets location:**
- GitHub OAuth credentials are read from the Windows user environment and copied only into the launched server process by `scripts/start-wedig-production.ps1`.
- Cloudflare tunnel configuration is stored outside the repository at the user-level path referenced by `scripts/start-wedig-production.ps1`; its contents must remain external.
- `.env` and `.env.*` are excluded by `.gitignore`, and no `.env` file was present during this mapping scan; keep all secret-bearing files outside tracked paths.
- Database, artifact, and log outputs are excluded through `.gitignore`; do not treat `.data/` or `02. output/` as a secret manager.

## Webhooks & Callbacks

**Incoming:**
- GitHub OAuth callback - `GET /api/auth/github/callback` validates state, exchanges the authorization code, fetches the GitHub profile, and establishes a session in `src/app/api/auth/github/callback/route.ts`.
- MCP requests - `GET`, `POST`, and `DELETE /api/mcp` are accepted by `src/app/api/mcp/route.ts`; room/account authorization is selected from the bearer token.
- Server-Sent Events - Authenticated clients subscribe to `/api/rooms/[code]/events` in `src/app/api/rooms/[code]/events/route.ts`, backed by the process-local hub in `src/lib/room-events.ts`.
- Resident-agent launch exchange - A one-time code is accepted by `/api/agent-launch/exchange` in `src/app/api/agent-launch/exchange/route.ts`; token issue/consumption rules live in `src/lib/collab-store.ts`.
- No webhook-specific third-party event receiver is detected under `src/app/api/`; the GitHub endpoint is an interactive OAuth callback in `src/app/api/auth/github/callback/route.ts`.

**Outgoing:**
- GitHub HTTPS requests - Authorization redirects target `github.com` in `src/app/api/auth/github/start/route.ts`; token exchange and profile lookup target GitHub endpoints in `src/app/api/auth/github/callback/route.ts`.
- Codex subprocess execution - `public/wedig-agent.mjs` launches the external Codex CLI and points it back to the application's MCP endpoint; the Next.js server does not call an OpenAI HTTP API directly from `src/`.
- Browser CDN request - `src/app/layout.tsx` causes clients to fetch the Galmuri stylesheet from jsDelivr.
- No outbound webhook delivery implementation is detected in `src/`; external calls are limited to the OAuth flow in `src/app/api/auth/github/callback/route.ts`, while agent coordination occurs through `src/app/api/mcp/route.ts`.

---

*Integration audit: 2026-07-20*
