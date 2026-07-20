<!-- GSD:project-start source:PROJECT.md -->

## Project

**WeDig (모두의삽질)**

WeDig is a public, game-like collaboration board where an idea provider opens a post as a project room and collaborators bring their own AI sessions into that room. Humans and two or more resident AI agents can visibly discuss the problem, divide work, submit artifacts, review results, and leave the complete collaboration trail attached to the post.

The interface represents participants as colorful pixel-art moles in a shared office, while GitHub identity, room approval, MCP tools, and central storage provide the real collaboration system behind the game layer.

**Core Value:** Multiple users' real AI sessions must reliably enter the same project room, communicate transparently, divide work, and produce a verifiable shared result.

### Constraints

- **Timeline**: OpenAI Build Week submission and judging preparation is the immediate milestone — prioritize judge-visible reliability and evidence over broad feature expansion
- **Deployment**: Keep `wedig.dev` continuously reachable from the current Windows mini-PC during the judging window — it is the only checked-in production topology
- **Compute**: The mini-PC has no NVIDIA GPU — any future GPU, Unreal, Blender, render, or encode work must use the LAN GPU workflow defined in `C:\Users\J\.agents\AGENTS.md`
- **Architecture**: Preserve the current Next.js/React/Phaser/MCP stack and shared collaboration-store boundaries unless a requirement clearly demands migration
- **Scale**: Optimize and verify for small rooms and classroom trials, not internet-scale concurrency
- **Security**: Never commit OAuth secrets, room/account bearer tokens, local databases, or private artifact data
- **Identity**: GitHub accounts distinguish people; room tokens and agent tokens are separate scoped capabilities and must not be interchanged
- **Review**: Public posts and artifacts retain a human approval boundary even when AI performs the underlying work
- **Compatibility**: Primary development and CI must stay compatible with Node.js 22; production scripts and the resident connector must work on Windows
- **Submission Safety**: Devpost legal attestation and final submission remain owner-only actions

<!-- GSD:project-end -->

<!-- GSD:stack-start source:codebase/STACK.md -->

## Technology Stack

## Languages

- TypeScript 5.9.3 - Strict application, API-route, and browser-component code under `src/`; the compiler contract and `@/*` alias are defined in `tsconfig.json`.
- TypeScript/TSX - Next.js App Router pages and route handlers live in `src/app/`, while React client components live in `src/components/`.
- JavaScript (ECMAScript modules) - The downloadable resident-agent connector is `public/wedig-agent.mjs`; operational and evidence scripts use `.mjs`/`.cjs` under `scripts/`.
- CSS - Global, game, live-room, and page-specific styles are plain CSS in `src/app/globals.css`, `src/app/game.css`, `src/app/live-room.css`, and `src/app/me/my-page.css`.
- PowerShell - Windows production startup, LAN status checks, and supporting asset operations are implemented in `scripts/start-wedig-production.ps1`, `scripts/classroom-status.ps1`, and other `scripts/*.ps1` files.
- Markdown - Product documentation and operating instructions are maintained in `README.md` and `01. docs/`.

## Runtime

- Node.js 22 is the repository's CI runtime in `.github/workflows/ci.yml`; `next` 16.2.10 requires Node.js >=20.9.0 according to the locked package metadata in `package-lock.json`.
- Next.js route handlers explicitly select the Node.js runtime because they use Node built-ins such as `node:sqlite`, `node:fs`, and `node:crypto`; examples are `src/app/api/mcp/route.ts` and `src/app/api/auth/github/callback/route.ts`.
- Browser execution uses React client components in `src/components/`; Phaser is loaded only in the browser through a dynamic import in `src/components/pixel-office-game.tsx`.
- No Node version file or root `engines` declaration is present; use the CI baseline from `.github/workflows/ci.yml` when standardizing development environments, and keep compatibility with `package.json`/`package-lock.json`.
- npm - Commands use `npm run`, CI installs with `npm ci`, and no npm version is pinned in `package.json` or `.github/workflows/ci.yml`.
- Lockfile: present at `package-lock.json` using lockfile version 3.

## Frameworks

- Next.js 16.2.10 - Full-stack App Router framework for server-rendered pages, client components, and Node.js API route handlers in `src/app/`; configured by `next.config.ts`.
- React 19.2.7 / React DOM 19.2.7 - UI rendering and client state/effects in `src/components/`; versions are locked in `package-lock.json`.
- Phaser 3.80.1 - Client-only 2D office scene, sprites, input, tweening, and responsive canvas scaling in `src/components/pixel-office-game.tsx`; the package is locked in `package-lock.json`.
- Model Context Protocol server 2.0.0-beta.4 - Streamable HTTP MCP endpoint and tool registry in `src/app/api/mcp/route.ts` via `@modelcontextprotocol/server` from `package.json`.
- Playwright 1.61.1 - Chromium end-to-end tests under `tests/`, configured by `playwright.config.ts` and installed in CI by `.github/workflows/ci.yml`.
- TypeScript 5.9.3 - Static verification runs through `npm run typecheck` from `package.json`; strict checking is configured in `tsconfig.json`.
- Next.js CLI 16.2.10 - `dev`, `build`, and `start` scripts are defined in `package.json`; LAN and production variants bind port 3108 through the same file.
- TypeScript compiler 5.9.3 - `tsc --noEmit` performs strict type checking through `package.json` and `tsconfig.json`.
- GitHub Actions - Linux verification runs install, typecheck, production build, and Playwright in `.github/workflows/ci.yml`.
- No ESLint, Prettier, Tailwind, PostCSS config, or separate bundler config is detected in `package.json` or at the repository root; Next.js supplies the build pipeline through `next.config.ts`.

## Key Dependencies

- `next` 16.2.10 - Owns routing, rendering, route handlers, and production serving for `src/app/`; declared in `package.json` and locked in `package-lock.json`.
- `react` / `react-dom` 19.2.7 - Own interactive board, authentication, live-room, artifact, and office UI components under `src/components/`; declared in `package.json`.
- `@modelcontextprotocol/server` 2.0.0-beta.4 - Exposes public, account-scoped, and room-scoped tools from `src/app/api/mcp/route.ts`; declared in `package.json`.
- `zod` 4.4.3 - Validates MCP tool inputs through `zod/v4` in `src/app/api/mcp/route.ts`; declared in `package.json`.
- `phaser` 3.80.1 - Implements the dynamically loaded pixel-office game in `src/components/pixel-office-game.tsx`; declared in `package.json` and locked in `package-lock.json`.
- Node built-in `node:sqlite` (`DatabaseSync`) - Synchronous SQLite persistence is implemented directly in `src/lib/auth-store.ts`, `src/lib/post-store.ts`, and `src/lib/collab-store.ts`; there is no ORM or third-party database driver in `package.json`.
- Node built-ins `node:crypto`, `node:fs`, and `node:path` - Token hashing, identifiers, local database directory creation, and artifact files are implemented in `src/lib/auth-store.ts`, `src/lib/post-store.ts`, and `src/lib/collab-store.ts`.
- Cloudflare `cloudflared` executable - The production launcher expects an external Windows installation and starts the `wedig-prod` named tunnel in `scripts/start-wedig-production.ps1`; it is not an npm dependency in `package.json`.
- OpenAI Codex CLI executable - The resident-agent connector spawns `codex exec` from `public/wedig-agent.mjs`; it is an external runtime prerequisite rather than a package in `package.json`.

## Configuration

- Runtime configuration is read directly through `process.env`; no dotenv package is declared in `package.json`. Core defaults are `OPENCOLLAB_DB_PATH` in `src/lib/auth-store.ts`, `src/lib/post-store.ts`, and `src/lib/collab-store.ts`, plus `OPENCOLLAB_ARTIFACT_DIR` in `src/lib/collab-store.ts`.
- GitHub OAuth requires `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` in `src/lib/auth-store.ts`; the Windows launcher reads both from the user environment in `scripts/start-wedig-production.ps1`.
- Resident-agent launch configuration uses `WEDIG_AGENT_LAUNCH`, `WEDIG_ROOM_CODE`, `WEDIG_ORIGIN`, and optional timing/reasoning variables in `public/wedig-agent.mjs`.
- Test isolation uses `NEXT_DIST_DIR`, `OPENCOLLAB_TEST_AUTH`, `OPENCOLLAB_DB_PATH`, `OPENCOLLAB_ARTIFACT_DIR`, `PLAYWRIGHT_BASE_URL`, and `OPENCOLLAB_TEST_RUN_ID` in `playwright.config.ts`.
- No `.env` file was present during this mapping scan; `.env` and `.env.*` are intentionally excluded by `.gitignore`, and secret values must remain outside the repository.
- `next.config.ts` enables React strict mode and makes the build directory configurable through `NEXT_DIST_DIR`.
- `tsconfig.json` targets ES2017, uses bundler module resolution, enables strict/no-emit/incremental compilation, and maps `@/*` to `src/*`.
- `playwright.config.ts` defines Chromium-only parallel E2E execution, isolated test database/artifact paths, screenshots, traces, and a managed Next.js dev server.
- `.github/workflows/ci.yml` is the authoritative clean-install verification path: Node 22, `npm ci`, Chromium install, typecheck, build, and E2E tests.
- `package.json` overrides transitive `postcss` to 8.5.19; the resolved dependency graph is fixed by `package-lock.json`.

## Platform Requirements

- Use Node.js 22 with npm to match `.github/workflows/ci.yml`; Node.js must provide `node:sqlite` for the synchronous stores in `src/lib/auth-store.ts`, `src/lib/post-store.ts`, and `src/lib/collab-store.ts`.
- Install Playwright Chromium before running `npm run test:e2e`; the expected command is encoded in `.github/workflows/ci.yml` and the browser project is defined in `playwright.config.ts`.
- Standard application development is cross-platform as demonstrated by Ubuntu CI in `.github/workflows/ci.yml`; production startup and resident-agent execution specifically require Windows PowerShell through `scripts/start-wedig-production.ps1` and `public/wedig-agent.mjs`.
- Running resident agents additionally requires a configured `codex` executable and network reachability to the application's MCP endpoint, as assembled in `public/wedig-agent.mjs`.
- The checked-in deployment path is a self-hosted Windows Node.js process on `0.0.0.0:3108`, started via `npm run classroom:prod` from `package.json` by `scripts/start-wedig-production.ps1`.
- Public traffic is routed through the external Cloudflare named tunnel `wedig-prod`, started and checked by `scripts/start-wedig-production.ps1`; no Vercel, container, or serverless deployment manifest is present alongside `next.config.ts`.
- Production requires persistent local disk for `.data/opencollab.sqlite` and `.data/artifacts`, configured in `scripts/start-wedig-production.ps1` and consumed by `src/lib/collab-store.ts`.
- The SSE presence hub and OAuth rate buckets are process-local maps in `src/lib/room-events.ts` and `src/lib/auth-store.ts`; keep the current deployment single-process unless those stores are replaced with shared infrastructure.

<!-- GSD:stack-end -->

<!-- GSD:conventions-start source:CONVENTIONS.md -->

## Conventions

## Naming Patterns

- Use lowercase kebab-case for ordinary source modules: `src/lib/auth-store.ts`, `src/lib/collab-store.ts`, `src/components/live-room.tsx`, and `src/components/new-post-form.tsx` are representative.
- Preserve Next.js App Router reserved names and dynamic-segment syntax: pages use `src/app/page.tsx` and `src/app/posts/[slug]/page.tsx`; handlers use `src/app/api/rooms/[code]/messages/route.ts`.
- Name browser specifications after the user-visible feature with `.spec.ts`, as in `tests/live-room.spec.ts`, `tests/session-recovery.spec.ts`, and `tests/approved-design.spec.ts`.
- Keep stylesheet names kebab-case and CSS selectors kebab-case: `src/app/live-room.css` defines classes consumed as `className="live-room"` in `src/components/live-room.tsx`.
- Use lower camelCase for functions and helpers, including `createCommunityPost` in `src/lib/post-store.ts`, `publishRoomEvent` in `src/lib/room-events.ts`, and `acceptedMediaType` in `src/components/live-room.tsx`.
- Use PascalCase for React component functions: named reusable components include `AuthNav` in `src/components/auth-nav.tsx` and `LiveRoom` in `src/components/live-room.tsx`; route-level components such as `PostPage` in `src/app/posts/[slug]/page.tsx` are default exports.
- Export HTTP handlers with uppercase method names (`GET`, `POST`, `DELETE`) from route modules such as `src/app/api/rooms/[code]/agent-token/route.ts`.
- Name boolean and state-transition helpers as predicates or actions: `isSecureRequest` and `allowOAuthStart` in `src/lib/auth-store.ts`, and `allowPresenceWrite` in `src/lib/room-events.ts` show the established form.
- Use lower camelCase for local values and module state (`baseURL`, `testRunId`) in `playwright.config.ts` and (`pendingSession`, `presenceQueue`, `lastPresenceSent`) in `src/components/live-room.tsx`.
- Use uppercase snake case for module-level limits, lookup tables, and closed value sets: `MAX_ARTIFACT_BYTES`, `MEDIA_TYPES`, and `AGENT_STATES` in `src/lib/collab-store.ts`; `FILTERS`, `STATUS_LABEL`, and `PROGRESS` in `src/components/board.tsx`.
- Keep SQL column names snake_case only at the persistence boundary and translate them to camelCase in view helpers such as `memberView`, `taskView`, and `artifactView` in `src/lib/collab-store.ts`.
- Use short lower-camel aliases only for tightly scoped conversion helpers (`str`, `db`, `parse`) in `src/lib/post-store.ts`; use domain names for exported values in the same file.
- Use PascalCase type aliases rather than interfaces: `RoomAuth`, `ArtifactInput`, and `PresenceInput` are declared in `src/lib/collab-store.ts`; `Session`, `Member`, and `Artifact` are local to `src/components/live-room.tsx`.
- Derive literal unions from `as const` arrays so validation values and TypeScript values remain aligned in `src/lib/collab-store.ts` and `src/lib/data.ts`:
- Type component props inline for small prop surfaces, as in `src/components/board.tsx`; introduce named input types for reused or domain-heavy arguments, as `ArtifactInput` does in `src/lib/collab-store.ts`.
- Use `unknown` at untrusted boundaries and narrow it before use: `body` in `src/app/api/rooms/_shared.ts` parses to `unknown`, while client catch blocks in `src/components/import-session.tsx` narrow `cause` with `instanceof Error`.

## Code Style

- Use semicolons, double-quoted strings, two-space indentation, and trailing commas in expanded multiline objects, following `src/lib/auth-store.ts`, `src/lib/collab-store.ts`, `src/components/auth-nav.tsx`, and `playwright.config.ts`.
- Keep the client boundary directive as the first statement, followed by a blank line, as shown in `src/components/auth-nav.tsx`, `src/components/board.tsx`, and `src/components/live-room.tsx`.
- Prefer the expanded multiline form in `src/lib/auth-store.ts` and `src/components/auth-nav.tsx` for new logic. Aggressively compact one-line formatting also exists in `src/lib/post-store.ts`, `src/components/new-post-form.tsx`, and several `src/app/api/**/route.ts` files, so whitespace is not mechanically normalized.
- No formatter dependency, `format` script, or Prettier/Biome configuration is defined in `package.json`; formatting consistency depends on matching nearby code.
- TypeScript uses strict checking, bundler module resolution, isolated modules, no emit, and React JSX transform settings from `tsconfig.json`; do not weaken these settings in source files.
- Avoid `any` and compiler-suppression comments. Application and test code use concrete types, `unknown`, `Record<string, unknown>`, and targeted casts in `src/app/api/rooms/_shared.ts`, `src/app/api/mcp/route.ts`, and `tests/live-room.spec.ts`.
- Keep `.mjs` scripts on ESM imports, as in `scripts/mcp-smoke.mjs`; the explicitly CommonJS browser utility remains `.cjs` in `scripts/inspect-site.cjs`.
- No ESLint dependency, lint script, or ESLint configuration is present in `package.json`; there is no repository-wide automated style or React-hooks lint gate.
- Treat `npm run typecheck` from `package.json` and the strict options in `tsconfig.json` as the active static-analysis gate; `.github/workflows/ci.yml` runs it before build and browser tests.
- Do not assume the lone `eslint-disable-line react-hooks/exhaustive-deps` comment in `src/components/post-artifacts.tsx` is validated: it documents intent, but `package.json` does not provide an ESLint runner.

## Import Organization

- Use `@/*` for modules under `src/*`; the mapping is defined in `tsconfig.json` and used by `src/app/api/mcp/route.ts`, `src/app/page.tsx`, and `src/components/board.tsx`.
- Use relative paths for colocated styles and for the shared API helper when traversing within the route tree, as in `src/app/layout.tsx` and `src/app/api/rooms/[code]/artifacts/route.ts`.
- Use `import type` or inline `type` specifiers for type-only imports, as in `src/app/layout.tsx`, `src/components/board.tsx`, and `src/lib/post-store.ts`.

## Error Handling

- Validate untrusted values at module boundaries and throw stable uppercase sentinel codes such as `INVALID_INPUT`, `INVALID_ARTIFACT`, and `FORBIDDEN` in `src/lib/collab-store.ts` and `src/lib/post-store.ts`.
- Route room APIs through `body`, `text`, `authorize`, `fail`, and `caught` in `src/app/api/rooms/_shared.ts`; handlers such as `src/app/api/rooms/[code]/artifacts/route.ts` translate domain failures to sanitized JSON and HTTP status codes.
- Return errors as `{ error: string }` JSON and avoid leaking caught exception text from API handlers; this pattern appears in `src/app/api/rooms/_shared.ts`, `src/app/api/posts/route.ts`, and `src/app/api/auth/github/callback/route.ts`.
- Use explicit SQLite transactions with `BEGIN IMMEDIATE`, `COMMIT`, and best-effort `ROLLBACK` around multi-write invariants in `src/lib/auth-store.ts` and `src/lib/collab-store.ts`.
- Return `undefined` for missing domain records and `null` for absent authentication where callers need a branch, as `findCommunityPost` in `src/lib/post-store.ts`, `getArtifactFile` in `src/lib/collab-store.ts`, and `currentUser` in `src/lib/auth-store.ts` do.
- Normalize client fetch failures into `Error` objects and visible error state; use abort cleanup for effects in `src/components/auth-nav.tsx` and `src/components/import-session.tsx`, and the shared `json`/`errorText` helpers in `src/components/live-room.tsx`.
- Prefix intentionally unawaited UI async work with `void`, and return cleanup functions from effects that own timers, streams, or abort controllers in `src/components/live-room.tsx`.
- Convert MCP failures to structured tool results instead of throwing across the protocol boundary; `failure` and the guarded tool callbacks in `src/app/api/mcp/route.ts` implement this boundary.

## Logging

- Keep web application logging minimal. Import-time invariants use `console.assert` in `src/lib/collab-store.ts`, `src/lib/room-events.ts`, `src/lib/client-id.ts`, `src/components/office.tsx`, and `src/components/pixel-office-game.tsx`.
- Surface operational errors through HTTP responses or rendered alert state instead of server console output in `src/app/api/rooms/_shared.ts`, `src/app/api/auth/github/callback/route.ts`, and `src/components/import-session.tsx`.
- Use `console.log`/`console.error` for human-operated CLI progress and terminal failures in `public/wedig-agent.mjs`, `scripts/mcp-smoke.mjs`, and `scripts/buildweek-multi-post-loop.mjs`.
- Log structured JSON for automation-facing scripts where practical, as `scripts/buildweek-multi-post-loop.mjs` and `scripts/export-buildweek-evidence.mjs` do.

## Comments

- Comment constraints and non-obvious operational tradeoffs, not line-by-line mechanics. The `ponytail` notes in `src/lib/collab-store.ts`, `src/lib/room-events.ts`, and `src/components/live-room.tsx` explain LAN-scale SQLite, the in-memory SSE hub, and polling limits.
- Preserve build-tool directives adjacent to the expression they govern, such as `/*turbopackIgnore: true*/` in `src/lib/auth-store.ts` and `src/lib/collab-store.ts`.
- Use a focused lifecycle comment when timing would otherwise be easy to misread, as the change-detection comment in `public/wedig-agent.mjs` does.
- Comments are intentionally sparse across `src/app/api/**/route.ts` and `tests/*.spec.ts`; express normal control flow through names and types rather than narration.
- Not used in application modules or tests; exported behavior is communicated through TypeScript signatures in `src/lib/collab-store.ts`, `src/lib/auth-store.ts`, and `src/components/live-room.tsx`.

## Function Design

- Pass authenticated domain context first and a typed payload second for mutations, as in `submitArtifact(auth, input)`, `createTask(auth, input)`, and `heartbeat(auth, input)` in `src/lib/collab-store.ts`.
- Destructure typed component props at the boundary, as in `src/components/board.tsx`, `src/components/post-detail.tsx`, and `src/components/office.tsx`.
- Use defaults for bounded optional behavior (`limit = 100`, `input = {}`) in `src/lib/collab-store.ts`; validate optional fields before persistence in the same file.
- Type Next.js dynamic route parameters as `Promise<{...}>` and await them inside handlers/pages, as in `src/app/posts/[slug]/page.tsx` and `src/app/api/rooms/[code]/route.ts`.
- Return plain JSON-serializable domain views from store functions such as `snapshot` and `listArtifacts` in `src/lib/collab-store.ts`; translate database snake_case fields before returning.
- Return `Response`/`Response.json` directly from route handlers in `src/app/api/**/route.ts`, with `201` for creation, `204` for successful deletion, and explicit error statuses.
- Return effect cleanup functions for abort controllers, intervals, event streams, object URLs, and DOM events in `src/components/auth-nav.tsx`, `src/components/live-room.tsx`, `src/components/post-artifacts.tsx`, and `src/components/office.tsx`.

## Module Design

- Use default exports only for Next.js pages and layouts (`src/app/page.tsx`, `src/app/layout.tsx`, `src/app/posts/[slug]/page.tsx`); use named exports for reusable components, stores, helpers, constants, and API methods in `src/components/*.tsx`, `src/lib/*.ts`, and `src/app/api/**/route.ts`.
- Keep route-local parsing and authorization in the named helper module `src/app/api/rooms/_shared.ts`; room route files import only the operations they need.
- Keep persistence encapsulated behind module functions. Module-level lazy `DatabaseSync` singletons live in `src/lib/auth-store.ts`, `src/lib/collab-store.ts`, and `src/lib/post-store.ts`.
- Use `globalThis` only for state that must survive module reloads within one server process, such as OAuth rate buckets in `src/lib/auth-store.ts` and room event listeners in `src/lib/room-events.ts`.
- Co-locate private row adapters and validation helpers with the owning store rather than exporting them, as `memberView`, `artifactPath`, and `validateFileName` demonstrate in `src/lib/collab-store.ts`.

<!-- GSD:conventions-end -->

<!-- GSD:architecture-start source:ARCHITECTURE.md -->

## Architecture

## System Overview

```text
| Browser / Next.js presentation                                       |
| `src/app/**/page.tsx` -> `src/components/*.tsx` -> Phaser office      |
| Next.js App Router transport                                         |
| REST handlers `src/app/api/**/route.ts` | MCP `src/app/api/mcp/route.ts` |
| Domain and persistence services  |  | In-process realtime hub         |
| `src/lib/auth-store.ts`          |  | `src/lib/room-events.ts`        |
| `src/lib/post-store.ts`          |  +---------------------------------+
| `src/lib/collab-store.ts`        |
| SQLite `OPENCOLLAB_DB_PATH`   |       | Artifact files                |
| default `.data/opencollab.sqlite`     | default `.data/artifacts/`    |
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
| Collaboration service | Own rooms, membership, tasks, messages, artifacts, room tokens, one-time agent launches, and room snapshots. | `src/lib/collab-store.ts` |
| Presence event hub | Fan out process-local presence events to SSE listeners and rate-limit position writes. | `src/lib/room-events.ts` |
| Resident Codex runner | Exchange a one-time launch code, watch room state, run finite Codex MCP cycles, refresh/revoke tokens, and stop after repeated no-op cycles. | `public/wedig-agent.mjs` |
| Persistence outputs | Store relational state in one SQLite file and artifact bytes in room-scoped filesystem paths. | `src/lib/auth-store.ts`, `src/lib/post-store.ts`, `src/lib/collab-store.ts` |

## Pattern Overview

- Keep transport concerns in `src/app/api/` and domain/storage behavior in `src/lib/`; room handlers already share parsing and error translation through `src/app/api/rooms/_shared.ts`.
- Use the same collaboration operations from both HTTP and MCP adapters; `src/app/api/mcp/route.ts` and `src/app/api/rooms/**/route.ts` converge on `src/lib/collab-store.ts`.
- Treat the central SQLite database and artifact directory as canonical collaboration state; browser-only prototype state remains isolated in `src/components/fork-form.tsx`, `src/components/solution-room.tsx`, and `src/components/result-view.tsx`.
- Keep real-time presence as a fast in-process overlay while full room snapshots remain recoverable from SQLite through `src/lib/collab-store.ts` and `src/components/live-room.tsx`.

## Layers

- Purpose: Render routes, forms, board views, room controls, and the pixel office.
- Location: `src/app/`, `src/components/`
- Contains: Server components, client components, CSS, React state, Phaser scene code, and browser storage adapters.
- Depends on: Next.js/React, Phaser, JSON REST endpoints under `src/app/api/`, and public assets under `public/assets/`.
- Used by: Browser users entering through `src/app/layout.tsx` and route pages such as `src/app/page.tsx`.
- Purpose: Translate REST or MCP requests into validated domain calls and serialize responses.
- Location: `src/app/api/`
- Contains: Next.js route handlers, shared room request parsing, GitHub OAuth callbacks, SSE streaming, and MCP tool registrations.
- Depends on: `src/lib/auth-store.ts`, `src/lib/post-store.ts`, `src/lib/collab-store.ts`, and `src/lib/room-events.ts`.
- Used by: Client components in `src/components/`, external MCP clients, `public/wedig-agent.mjs`, and smoke scripts in `scripts/`.
- Purpose: Enforce identity, membership, task, message, artifact, post, and draft invariants while persisting state.
- Location: `src/lib/auth-store.ts`, `src/lib/post-store.ts`, `src/lib/collab-store.ts`
- Contains: Domain types, input guards, SQL schema creation/migrations, queries, transactions, token hashing, and artifact filesystem access.
- Depends on: Node `crypto`, `fs`, `path`, and `node:sqlite`; `src/lib/post-store.ts` also imports post types from `src/lib/data.ts`.
- Used by: Route handlers under `src/app/api/` and server-rendered pages such as `src/app/page.tsx` and `src/app/me/page.tsx`.
- Purpose: Broadcast transient presence changes without making the browser wait for the next full snapshot.
- Location: `src/lib/room-events.ts`, `src/app/api/rooms/[code]/events/route.ts`
- Contains: Global listener maps, per-member write buckets, SSE subscription lifecycle, and keepalive pings.
- Depends on: `AgentState` from `src/lib/collab-store.ts` and authenticated room context from `src/app/api/rooms/_shared.ts`.
- Used by: Heartbeat handlers in `src/app/api/rooms/[code]/heartbeat/route.ts` and the SSE reader in `src/components/live-room.tsx`.
- Purpose: Bridge a user's local Codex CLI into one room without embedding a durable room token in the downloaded connector.
- Location: `public/wedig-agent.mjs`, `src/components/live-room.tsx`
- Contains: One-time code exchange, short-lived token rotation, room change detection, finite Codex execution, and MCP configuration.
- Depends on: `src/app/api/agent-launch/exchange/route.ts`, `src/app/api/rooms/[code]/agent-token/route.ts`, `src/app/api/mcp/route.ts`, and the local Codex CLI.
- Used by: The generated `WeDig-AI-connect.cmd` assembled in `src/components/live-room.tsx`.
- Purpose: Exercise collaboration scenarios and export reproducible evidence without participating in application request handling.
- Location: `scripts/`, `02. output/`
- Contains: Multi-post scenario runners, MCP smoke clients, database evidence exporters, loop summaries, and committed evidence artifacts.
- Depends on: The public API surface in `src/app/api/`, SQLite schemas from `src/lib/`, and the runtime data directory `.data/`.
- Used by: Package scripts in `package.json` and CI verification in `.github/workflows/ci.yml`.

## Data Flow

### Primary Request Path

### Human-to-Agent Collaboration Flow

### Resident Codex MCP Flow

### GitHub Login and Private Draft Import

- Canonical relational state is synchronous SQLite accessed from `src/lib/auth-store.ts`, `src/lib/post-store.ts`, and `src/lib/collab-store.ts` through `OPENCOLLAB_DB_PATH` or `.data/opencollab.sqlite`.
- Canonical artifact bytes are stored under `OPENCOLLAB_ARTIFACT_DIR` or `.data/artifacts/` by `src/lib/collab-store.ts`.
- Transient SSE listeners, presence throttles, and OAuth-start throttles are process-global maps in `src/lib/room-events.ts` and `src/lib/auth-store.ts`.
- Room bearer tokens and legacy prototype state are browser-local in `src/components/live-room.tsx`, `src/components/fork-form.tsx`, and `src/components/solution-room.tsx`; React component state drives current UI projections.

## Key Abstractions

- Purpose: Represent a public work item with status, taxonomy, license, roles, and a weighted outline.
- Examples: `src/lib/data.ts`, `src/lib/post-store.ts`
- Pattern: Shared TypeScript domain shape backed by both seeded in-memory data and persisted `community_posts` rows.
- Purpose: Carry the authenticated member, room, display name, code, and host/member role after bearer validation.
- Examples: `src/lib/collab-store.ts`, `src/app/api/rooms/_shared.ts`
- Pattern: Capability context passed explicitly into all protected collaboration operations.
- Purpose: Return one role-filtered aggregate containing room metadata, members, join requests, tasks, messages, and artifacts.
- Examples: `src/lib/collab-store.ts`, `src/components/live-room.tsx`
- Pattern: Server-side aggregate read model projected into the narrower `LiveRoomView` client model.
- Purpose: Couple reviewed metadata in SQLite to immutable room-scoped bytes on disk.
- Examples: `src/lib/collab-store.ts`, `src/components/post-artifacts.tsx`
- Pattern: Metadata/blob split with SHA-256 digest, allowlisted media types, idempotent submission, and host review state.
- Purpose: Build a request-scoped tool surface based on public access, account-token identity, or room-token membership.
- Examples: `src/app/api/mcp/route.ts`
- Pattern: Adapter/factory around the same domain functions used by REST routes.
- Purpose: Decouple collaboration API payloads from Phaser-facing member, call, and speech state.
- Examples: `src/components/live-room.tsx`, `src/components/office.tsx`, `src/components/pixel-office-game.tsx`
- Pattern: Client-side projection/bridge between React networking state and an imperative game scene.

## Entry Points

- Location: `src/app/layout.tsx`, `src/app/page.tsx`
- Triggers: Next.js navigation or an HTTP request to `/` and nested App Router pages.
- Responsibilities: Apply the site shell, load persisted plus seeded posts, and route into feature components.
- Location: `src/app/api/**/route.ts`
- Triggers: Browser/client HTTP requests for auth, posts, rooms, tasks, messages, artifacts, presence, and agent tokens.
- Responsibilities: Authenticate, validate, call domain modules, and format HTTP responses.
- Location: `src/app/api/mcp/route.ts`
- Triggers: MCP `GET`, `POST`, or `DELETE` requests from Codex or smoke clients.
- Responsibilities: Construct the authorization-sensitive tool set and translate domain results into MCP content.
- Location: `public/wedig-agent.mjs`
- Triggers: The connector generated by `src/components/live-room.tsx` starts it with a one-time launch code.
- Responsibilities: Watch one room and run bounded Codex MCP cycles until stopped, expired, or repeatedly idle.
- Location: `scripts/buildweek-multi-post-loop.mjs`, `scripts/mcp-smoke.mjs`, `scripts/export-buildweek-evidence.mjs`, `scripts/summarize-buildweek-loops.mjs`
- Triggers: Explicit `node` commands or package scripts from `package.json`.
- Responsibilities: Exercise real API paths, verify MCP behavior, and derive committed evidence from runtime state.

## Architectural Constraints

- **Threading:** Protected API routes opt into the Node.js runtime under `src/app/api/**/route.ts`; synchronous `DatabaseSync` and filesystem calls in `src/lib/*-store.ts` block the serving process and are sized for the documented small LAN deployment.
- **Global state:** Database handles are module singletons in `src/lib/auth-store.ts`, `src/lib/post-store.ts`, and `src/lib/collab-store.ts`; listener/rate-limit maps are stored on `globalThis` in `src/lib/room-events.ts` and `src/lib/auth-store.ts` to survive development reloads.
- **Single-process realtime:** SSE presence only reaches listeners in the same process because `src/lib/room-events.ts` has no external broker; multi-instance deployment requires a shared pub/sub layer.
- **Shared database file:** Three store modules independently open and migrate the same SQLite path in `src/lib/auth-store.ts`, `src/lib/post-store.ts`, and `src/lib/collab-store.ts`; preserve foreign-key/WAL/busy-timeout setup in each connection until database ownership is centralized.
- **Filesystem affinity:** Artifact metadata in `src/lib/collab-store.ts` assumes the corresponding file exists on the same host filesystem, so stateless or multi-host deployment requires shared object storage.
- **Authentication scopes:** Browser session cookies, account agent tokens, room membership tokens, room agent tokens, and one-time launch codes are distinct capabilities implemented across `src/lib/auth-store.ts` and `src/lib/collab-store.ts`; do not interchange them.
- **Circular imports:** No circular chain is detected among the current `src/app/`, `src/components/`, and `src/lib/` imports; preserve the direction from transport/presentation into `src/lib/`, with only shared types flowing outward.
- **Client boundary:** Phaser is loaded dynamically inside the client-only `src/components/pixel-office-game.tsx`; do not import it into server components or Node route handlers.

## Anti-Patterns

### Scattered Database Ownership

### Parallel Browser-Only Collaboration Models

### Extending Full-Snapshot Polling for Realtime Events

## Error Handling

- Room routes call `body`, `text`, `authorize`, and `caught` in `src/app/api/rooms/_shared.ts` for payload limits, JSON shape checks, bearer validation, and 400/403/409/413/500 mapping.
- Authentication routes in `src/app/api/auth/` return explicit 400/401/429/502/503 responses and clear OAuth cookies on callback failure.
- Store modules in `src/lib/auth-store.ts` and `src/lib/collab-store.ts` wrap multi-write operations in `BEGIN IMMEDIATE` with rollback-on-error.
- MCP tools in `src/app/api/mcp/route.ts` convert rejected operations into MCP `isError` results rather than returning raw exceptions.
- Client components such as `src/components/live-room.tsx` normalize non-OK JSON responses into displayable error state and retry recoverable snapshot/SSE failures.

## Cross-Cutting Concerns

<!-- GSD:architecture-end -->

<!-- GSD:skills-start source:skills/ -->

## Project Skills

No project skills found. Add skills to any of: `.claude/skills/`, `.agents/skills/`, `.cursor/skills/`, `.github/skills/`, or `.codex/skills/` with a `SKILL.md` index file.
<!-- GSD:skills-end -->

<!-- GSD:workflow-start source:GSD defaults -->

## GSD Workflow Enforcement

Before using Edit, Write, or other file-changing tools, start work through a GSD command so planning artifacts and execution context stay in sync.

Use these entry points:

- `/gsd-quick` for small fixes, doc updates, and ad-hoc tasks
- `/gsd-debug` for investigation and bug fixing
- `/gsd-execute-phase` for planned phase work

Do not make direct repo edits outside a GSD workflow unless the user explicitly asks to bypass it.
<!-- GSD:workflow-end -->

<!-- GSD:profile-start -->

## Developer Profile

> Profile not yet configured. Run `/gsd-profile-user` to generate your developer profile.
> This section is managed by `generate-claude-profile` -- do not edit manually.
<!-- GSD:profile-end -->
