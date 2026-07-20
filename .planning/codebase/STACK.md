# Technology Stack

**Analysis Date:** 2026-07-20

## Languages

**Primary:**
- TypeScript 5.9.3 - Strict application, API-route, and browser-component code under `src/`; the compiler contract and `@/*` alias are defined in `tsconfig.json`.
- TypeScript/TSX - Next.js App Router pages and route handlers live in `src/app/`, while React client components live in `src/components/`.

**Secondary:**
- JavaScript (ECMAScript modules) - The downloadable resident-agent connector is `public/wedig-agent.mjs`; operational and evidence scripts use `.mjs`/`.cjs` under `scripts/`.
- CSS - Global, game, live-room, and page-specific styles are plain CSS in `src/app/globals.css`, `src/app/game.css`, `src/app/live-room.css`, and `src/app/me/my-page.css`.
- PowerShell - Windows production startup, LAN status checks, and supporting asset operations are implemented in `scripts/start-wedig-production.ps1`, `scripts/classroom-status.ps1`, and other `scripts/*.ps1` files.
- Markdown - Product documentation and operating instructions are maintained in `README.md` and `01. docs/`.

## Runtime

**Environment:**
- Node.js 22 is the repository's CI runtime in `.github/workflows/ci.yml`; `next` 16.2.10 requires Node.js >=20.9.0 according to the locked package metadata in `package-lock.json`.
- Next.js route handlers explicitly select the Node.js runtime because they use Node built-ins such as `node:sqlite`, `node:fs`, and `node:crypto`; examples are `src/app/api/mcp/route.ts` and `src/app/api/auth/github/callback/route.ts`.
- Browser execution uses React client components in `src/components/`; Phaser is loaded only in the browser through a dynamic import in `src/components/pixel-office-game.tsx`.
- No Node version file or root `engines` declaration is present; use the CI baseline from `.github/workflows/ci.yml` when standardizing development environments, and keep compatibility with `package.json`/`package-lock.json`.

**Package Manager:**
- npm - Commands use `npm run`, CI installs with `npm ci`, and no npm version is pinned in `package.json` or `.github/workflows/ci.yml`.
- Lockfile: present at `package-lock.json` using lockfile version 3.

## Frameworks

**Core:**
- Next.js 16.2.10 - Full-stack App Router framework for server-rendered pages, client components, and Node.js API route handlers in `src/app/`; configured by `next.config.ts`.
- React 19.2.7 / React DOM 19.2.7 - UI rendering and client state/effects in `src/components/`; versions are locked in `package-lock.json`.
- Phaser 3.80.1 - Client-only 2D office scene, sprites, input, tweening, and responsive canvas scaling in `src/components/pixel-office-game.tsx`; the package is locked in `package-lock.json`.
- Model Context Protocol server 2.0.0-beta.4 - Streamable HTTP MCP endpoint and tool registry in `src/app/api/mcp/route.ts` via `@modelcontextprotocol/server` from `package.json`.

**Testing:**
- Playwright 1.61.1 - Chromium end-to-end tests under `tests/`, configured by `playwright.config.ts` and installed in CI by `.github/workflows/ci.yml`.
- TypeScript 5.9.3 - Static verification runs through `npm run typecheck` from `package.json`; strict checking is configured in `tsconfig.json`.

**Build/Dev:**
- Next.js CLI 16.2.10 - `dev`, `build`, and `start` scripts are defined in `package.json`; LAN and production variants bind port 3108 through the same file.
- TypeScript compiler 5.9.3 - `tsc --noEmit` performs strict type checking through `package.json` and `tsconfig.json`.
- GitHub Actions - Linux verification runs install, typecheck, production build, and Playwright in `.github/workflows/ci.yml`.
- No ESLint, Prettier, Tailwind, PostCSS config, or separate bundler config is detected in `package.json` or at the repository root; Next.js supplies the build pipeline through `next.config.ts`.

## Key Dependencies

**Critical:**
- `next` 16.2.10 - Owns routing, rendering, route handlers, and production serving for `src/app/`; declared in `package.json` and locked in `package-lock.json`.
- `react` / `react-dom` 19.2.7 - Own interactive board, authentication, live-room, artifact, and office UI components under `src/components/`; declared in `package.json`.
- `@modelcontextprotocol/server` 2.0.0-beta.4 - Exposes public, account-scoped, and room-scoped tools from `src/app/api/mcp/route.ts`; declared in `package.json`.
- `zod` 4.4.3 - Validates MCP tool inputs through `zod/v4` in `src/app/api/mcp/route.ts`; declared in `package.json`.
- `phaser` 3.80.1 - Implements the dynamically loaded pixel-office game in `src/components/pixel-office-game.tsx`; declared in `package.json` and locked in `package-lock.json`.

**Infrastructure:**
- Node built-in `node:sqlite` (`DatabaseSync`) - Synchronous SQLite persistence is implemented directly in `src/lib/auth-store.ts`, `src/lib/post-store.ts`, and `src/lib/collab-store.ts`; there is no ORM or third-party database driver in `package.json`.
- Node built-ins `node:crypto`, `node:fs`, and `node:path` - Token hashing, identifiers, local database directory creation, and artifact files are implemented in `src/lib/auth-store.ts`, `src/lib/post-store.ts`, and `src/lib/collab-store.ts`.
- Cloudflare `cloudflared` executable - The production launcher expects an external Windows installation and starts the `wedig-prod` named tunnel in `scripts/start-wedig-production.ps1`; it is not an npm dependency in `package.json`.
- OpenAI Codex CLI executable - The resident-agent connector spawns `codex exec` from `public/wedig-agent.mjs`; it is an external runtime prerequisite rather than a package in `package.json`.

## Configuration

**Environment:**
- Runtime configuration is read directly through `process.env`; no dotenv package is declared in `package.json`. Core defaults are `OPENCOLLAB_DB_PATH` in `src/lib/auth-store.ts`, `src/lib/post-store.ts`, and `src/lib/collab-store.ts`, plus `OPENCOLLAB_ARTIFACT_DIR` in `src/lib/collab-store.ts`.
- GitHub OAuth requires `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` in `src/lib/auth-store.ts`; the Windows launcher reads both from the user environment in `scripts/start-wedig-production.ps1`.
- Resident-agent launch configuration uses `WEDIG_AGENT_LAUNCH`, `WEDIG_ROOM_CODE`, `WEDIG_ORIGIN`, and optional timing/reasoning variables in `public/wedig-agent.mjs`.
- Test isolation uses `NEXT_DIST_DIR`, `OPENCOLLAB_TEST_AUTH`, `OPENCOLLAB_DB_PATH`, `OPENCOLLAB_ARTIFACT_DIR`, `PLAYWRIGHT_BASE_URL`, and `OPENCOLLAB_TEST_RUN_ID` in `playwright.config.ts`.
- No `.env` file was present during this mapping scan; `.env` and `.env.*` are intentionally excluded by `.gitignore`, and secret values must remain outside the repository.

**Build:**
- `next.config.ts` enables React strict mode and makes the build directory configurable through `NEXT_DIST_DIR`.
- `tsconfig.json` targets ES2017, uses bundler module resolution, enables strict/no-emit/incremental compilation, and maps `@/*` to `src/*`.
- `playwright.config.ts` defines Chromium-only parallel E2E execution, isolated test database/artifact paths, screenshots, traces, and a managed Next.js dev server.
- `.github/workflows/ci.yml` is the authoritative clean-install verification path: Node 22, `npm ci`, Chromium install, typecheck, build, and E2E tests.
- `package.json` overrides transitive `postcss` to 8.5.19; the resolved dependency graph is fixed by `package-lock.json`.

## Platform Requirements

**Development:**
- Use Node.js 22 with npm to match `.github/workflows/ci.yml`; Node.js must provide `node:sqlite` for the synchronous stores in `src/lib/auth-store.ts`, `src/lib/post-store.ts`, and `src/lib/collab-store.ts`.
- Install Playwright Chromium before running `npm run test:e2e`; the expected command is encoded in `.github/workflows/ci.yml` and the browser project is defined in `playwright.config.ts`.
- Standard application development is cross-platform as demonstrated by Ubuntu CI in `.github/workflows/ci.yml`; production startup and resident-agent execution specifically require Windows PowerShell through `scripts/start-wedig-production.ps1` and `public/wedig-agent.mjs`.
- Running resident agents additionally requires a configured `codex` executable and network reachability to the application's MCP endpoint, as assembled in `public/wedig-agent.mjs`.

**Production:**
- The checked-in deployment path is a self-hosted Windows Node.js process on `0.0.0.0:3108`, started via `npm run classroom:prod` from `package.json` by `scripts/start-wedig-production.ps1`.
- Public traffic is routed through the external Cloudflare named tunnel `wedig-prod`, started and checked by `scripts/start-wedig-production.ps1`; no Vercel, container, or serverless deployment manifest is present alongside `next.config.ts`.
- Production requires persistent local disk for `.data/opencollab.sqlite` and `.data/artifacts`, configured in `scripts/start-wedig-production.ps1` and consumed by `src/lib/collab-store.ts`.
- The SSE presence hub and OAuth rate buckets are process-local maps in `src/lib/room-events.ts` and `src/lib/auth-store.ts`; keep the current deployment single-process unless those stores are replaced with shared infrastructure.

---

*Stack analysis: 2026-07-20*
