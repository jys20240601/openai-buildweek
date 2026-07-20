# Codebase Structure

**Analysis Date:** 2026-07-20

## Directory Layout

```text
openai-buildweek/
├── .github/workflows/       # GitHub Actions verification pipeline
├── .planning/codebase/      # Generated GSD codebase reference documents
├── 01. docs/                # Product decisions, specifications, logs, and run guides
├── 02. output/              # Curated release reviews and collaboration evidence
├── public/
│   ├── assets/              # Runtime mole and office artwork
│   └── wedig-agent.mjs      # Downloaded resident Codex room runner
├── scripts/                 # Curated operations, smoke, evidence, and scenario tools
├── src/
│   ├── app/                 # Next.js App Router pages, layouts, styles, and route handlers
│   │   ├── api/             # REST, OAuth, SSE, room, artifact, and MCP endpoints
│   │   ├── me/              # Authenticated personal dashboard route
│   │   └── posts/           # Post detail, create, import, fork, solve, and result routes
│   ├── components/          # Reusable client/server-facing feature components
│   └── lib/                 # Domain models, SQLite stores, auth, and event coordination
├── tests/                   # Playwright end-to-end and browser/API integration specs
├── package.json             # Commands and dependency manifest
├── next.config.ts           # Next.js runtime/build configuration
├── playwright.config.ts     # E2E server and browser configuration
├── tsconfig.json            # Strict TypeScript and `@/*` path alias configuration
├── README.md                # Product overview and developer startup guide
└── remote-collab-runbook.md # Remote two-person collaboration operating procedure
```

Ignored/generated directories present in the working tree include `.data/`, `.next*`, `node_modules/`, `test-results/`, `.design-import-*`, `.design-office-import-*`, and `03. prototype/`; the untracked `graphify-out/` directory contains a generated code graph.

## Directory Purposes

**`src/app/`:**
- Purpose: Define the Next.js routing tree and the server/client boundary for the web application.
- Contains: `layout.tsx`, page modules, route-local CSS, dynamic segments, and the complete `src/app/api/` HTTP surface.
- Key files: `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/posts/[slug]/page.tsx`, `src/app/me/page.tsx`

**`src/app/api/`:**
- Purpose: Adapt HTTP and MCP requests to domain operations.
- Contains: GitHub OAuth/session routes, post/draft routes, room membership and collaboration routes, artifact download/review routes, SSE, agent token exchange, and MCP tool registration.
- Key files: `src/app/api/mcp/route.ts`, `src/app/api/rooms/_shared.ts`, `src/app/api/posts/[slug]/room/join/route.ts`, `src/app/api/rooms/[code]/events/route.ts`

**`src/components/`:**
- Purpose: Implement interactive feature UI shared by route pages.
- Contains: Board filtering, auth navigation, post authoring/import, live room state, Phaser office rendering, artifact browsing, and local prototype flows.
- Key files: `src/components/live-room.tsx`, `src/components/pixel-office-game.tsx`, `src/components/post-detail.tsx`, `src/components/new-post-form.tsx`

**`src/lib/`:**
- Purpose: Hold framework-light domain logic, persistence, shared data shapes, and transient event coordination.
- Contains: GitHub/session storage, community post/draft storage, room/task/message/artifact storage, seeded post data, browser ID generation, and the SSE event hub.
- Key files: `src/lib/auth-store.ts`, `src/lib/post-store.ts`, `src/lib/collab-store.ts`, `src/lib/room-events.ts`, `src/lib/data.ts`

**`public/`:**
- Purpose: Serve static runtime files directly from the application origin.
- Contains: The resident agent module and the committed artwork used by the application.
- Key files: `public/wedig-agent.mjs`, `public/assets/office/mine-office-v1.png`, `public/assets/agents/wedig-office-moles-v1/sprites.json`

**`scripts/`:**
- Purpose: Provide explicit operational and evidence workflows outside the request-serving application.
- Contains: LAN startup/status helpers, MCP clients, multi-post scenario runners, SQLite evidence export, and loop report summarization.
- Key files: `scripts/start-wedig-production.ps1`, `scripts/classroom-status.ps1`, `scripts/mcp-smoke.mjs`, `scripts/buildweek-multi-post-loop.mjs`, `scripts/export-buildweek-evidence.mjs`

**`tests/`:**
- Purpose: Verify user flows and API behavior against a real Next.js test server and isolated SQLite/artifact paths.
- Contains: Playwright specs covering design, board/post authoring, live rooms, agent connector/token behavior, office movement, session recovery, profile summaries, and artifact visibility.
- Key files: `tests/opencollab.spec.ts`, `tests/live-room.spec.ts`, `tests/office-movement.spec.ts`, `tests/results-tab.spec.ts`

**`01. docs/`:**
- Purpose: Preserve product intent, security decisions, implementation decomposition, handoff context, and classroom procedures.
- Contains: Numbered Korean Markdown documents with stable topic ordering.
- Key files: `01. docs/03. 제품 정의.md`, `01. docs/08. 커뮤니티 Fork MCP 보안 설계.md`, `01. docs/09. 구현 기술 및 작업 분해.md`, `01. docs/13. 월요일 다중 AI 테스트 가이드.md`

**`02. output/`:**
- Purpose: Store curated submission artifacts, independent reviews, loop summaries, screenshots, and exported collaboration evidence.
- Contains: Top-level release reports plus post-scoped transcripts, tasks, reviews, artifacts, and metadata under `02. output/collaboration-evidence/`.
- Key files: `02. output/buildweek-final-verification-v2.md`, `02. output/collaboration-evidence/INDEX.md`, `02. output/repo-submission-readiness.md`

**`.github/workflows/`:**
- Purpose: Define repository verification in GitHub Actions.
- Contains: One CI workflow that installs Node dependencies and Chromium, then runs typecheck, build, and E2E tests.
- Key files: `.github/workflows/ci.yml`

**`.planning/codebase/`:**
- Purpose: Hold generated GSD maps used by planning and execution workflows.
- Contains: Architecture, stack, quality, testing, integration, concern, and structure references when a full map is complete.
- Key files: `.planning/codebase/ARCHITECTURE.md`, `.planning/codebase/STRUCTURE.md`

## Key File Locations

**Entry Points:**
- `src/app/layout.tsx`: Global HTML shell, metadata, navigation, auth navigation, and global CSS imports.
- `src/app/page.tsx`: Dynamic public board home page combining persisted and seeded posts.
- `src/app/posts/[slug]/page.tsx`: Dynamic post detail route and live collaboration entry.
- `src/app/api/mcp/route.ts`: MCP server factory and request handler for public, account, and room tools.
- `src/app/api/**/route.ts`: Next.js REST/OAuth/SSE route entry points.
- `public/wedig-agent.mjs`: Local resident Codex process launched by the downloaded connector.
- `scripts/buildweek-multi-post-loop.mjs`: Multi-scenario collaboration/evidence runner.

**Configuration:**
- `package.json`: Runtime dependencies and developer, build, test, classroom, inspection, and MCP smoke commands.
- `package-lock.json`: Exact npm dependency resolution.
- `next.config.ts`: Strict React mode and configurable Next.js distribution directory.
- `tsconfig.json`: Strict TypeScript, bundler module resolution, incremental checking, and the `@/*` to `src/*` alias.
- `playwright.config.ts`: Chromium project, isolated test server, temporary database/artifact paths, retries, and failure evidence.
- `.github/workflows/ci.yml`: Node 22 CI sequence for install, typecheck, build, and E2E.
- `.gitignore`: Excludes runtime data, builds, test output, local design imports, prototypes, and non-curated script/output files.

**Core Logic:**
- `src/lib/auth-store.ts`: Identity, GitHub OAuth, sessions, cookies, and account-scoped agent tokens.
- `src/lib/post-store.ts`: Persisted posts, private import drafts, validation, and post queries.
- `src/lib/db.ts`: One SQLite connection, pragmas, and ordered cross-domain schema migrations.
- `src/lib/collab-store.ts`: Rooms, membership, versioned task commands, transaction-consistent snapshots, messages, artifacts, reviews, credentials, and audit effects.
- `src/lib/collab-projection.ts`: Pure exact weighted progress and ordered four-gate completion projection.
- `src/lib/room-events.ts`: Process-local presence fan-out and write rate limiting.
- `src/lib/data.ts`: Shared post types, taxonomy, seeded posts, and seeded result evidence.
- `src/components/live-room.tsx`: Browser-side collaboration orchestration and connector generation.
- `src/components/pixel-office-game.tsx`: Phaser bridge, member projection, movement, calls, and speech bubbles.

**Testing:**
- `tests/opencollab.spec.ts`: Board, post creation, collaboration gate, and account draft MCP coverage.
- `tests/live-room.spec.ts`: Two-browser room flow, approval, connector security, room tokens, MCP, chat, tasks, and presence coverage.
- `tests/office-movement.spec.ts`: Keyboard/pointer movement and fullscreen layout coverage.
- `tests/results-tab.spec.ts`: Artifact review visibility, preview, and download authorization coverage.
- `tests/session-recovery.spec.ts`: Browser session-to-room-token recovery coverage.
- `tests/my-page.spec.ts`: Account ownership and personal collaboration summary coverage.
- `tests/approved-design.spec.ts`: Desktop/mobile visual contract coverage.
- `tests/phase1-governance.spec.ts`: Membership policy, migration, REST/MCP parity, replay, and race coverage.
- `tests/phase1-credentials-audit.spec.ts`: Credential lifecycle, revocation, audit immutability, redaction, and causality coverage.
- `tests/phase1-workflow-projection.spec.ts`: Six-state task, dependency, optimistic-version, completion-gate, and transport projection coverage.

## Naming Conventions

**Files:**
- Next.js route conventions: use `page.tsx`, `layout.tsx`, and `route.ts` under `src/app/`; examples are `src/app/posts/[slug]/page.tsx` and `src/app/api/rooms/[code]/route.ts`.
- Dynamic route parameters: use bracketed directory names such as `src/app/posts/[slug]/`, `src/app/api/rooms/[code]/`, and `src/app/api/post-drafts/[draftId]/`.
- React components: use kebab-case filenames with PascalCase named exports, as in `src/components/live-room.tsx` exporting `LiveRoom` and `src/components/post-artifacts.tsx` exporting `PostArtifacts`.
- Domain modules: use kebab-case role names, commonly `*-store.ts` for SQLite-backed domains; examples are `src/lib/auth-store.ts`, `src/lib/post-store.ts`, and `src/lib/collab-store.ts`.
- Tests: use feature-oriented kebab-case `*.spec.ts` names in `tests/`, such as `tests/session-recovery.spec.ts`.
- Operational scripts: use action-oriented kebab-case names and `.mjs`, `.cjs`, or `.ps1` according to runtime; examples are `scripts/mcp-smoke.mjs` and `scripts/classroom-status.ps1`.
- Product documents: keep the ordered `NN. Korean title.md` pattern in `01. docs/`, as in `01. docs/09. 구현 기술 및 작업 분해.md`.

**Directories:**
- Route directories mirror public URL segments under `src/app/`; use nouns for stable resources and bracketed folders for identifiers, as in `src/app/api/rooms/[code]/artifacts/[artifactId]/`.
- Reusable UI remains flat in `src/components/`; closely coupled subcomponents currently stay in the same file, as in `src/components/post-detail.tsx`.
- Domain and infrastructure helpers remain flat in `src/lib/`; use a descriptive module name instead of a generic `utils.ts`, as shown by `src/lib/room-events.ts` and `src/lib/client-id.ts`.
- Evidence subtrees use the post slug as the directory name under `02. output/collaboration-evidence/`.

## Where to Add New Code

**New Feature:**
- Primary code: Add the route page under `src/app/<feature>/page.tsx`, interactive UI under `src/components/<feature>.tsx`, and server-side domain behavior under a focused module in `src/lib/`.
- Tests: Add or extend `tests/<feature>.spec.ts` and drive the public UI/API against the Playwright server configured in `playwright.config.ts`.

**New Component/Module:**
- Implementation: Put reusable React UI in `src/components/<descriptive-name>.tsx`; put framework-light domain logic in `src/lib/<descriptive-name>.ts`.
- API adapter: Put resource handlers in `src/app/api/<resource>/route.ts`; nested identifiers follow `src/app/api/<resource>/[id]/route.ts`.
- Room operation: Reuse request parsing and authorization from `src/app/api/rooms/_shared.ts`, add the invariant/persistence operation to `src/lib/collab-store.ts`, and keep the route handler thin beside existing `src/app/api/rooms/[code]/**/route.ts` files.
- Canonical projection: Put framework-free calculation in `src/lib/collab-projection.ts`, collect facts inside a store read transaction, and return the same JSON value from every adapter.
- Authentication operation: Add session/token behavior to `src/lib/auth-store.ts` and expose it through a focused route under `src/app/api/auth/`.
- Post operation: Add validation/query behavior to `src/lib/post-store.ts` and expose it through `src/app/api/posts/` or `src/app/api/post-drafts/`.
- MCP tool: Register the schema and adapter in `src/app/api/mcp/route.ts`, but place reusable domain work in the matching `src/lib/` store so REST and MCP share it.

**Utilities:**
- Shared helpers: Use `src/lib/<purpose>.ts` for cross-feature helpers such as `src/lib/client-id.ts`; keep route-only HTTP helpers in the nearest route subtree, following `src/app/api/rooms/_shared.ts`.
- Static assets: Put runtime-served images or metadata under a named subtree of `public/assets/` and reference them with root-relative URLs, following `public/assets/agents/wedig-office-moles-v1/`.
- Operational automation: Put repeatable non-request workflows in `scripts/`; because `.gitignore` ignores `scripts/*` by default, explicitly allowlist any script intended for version control beside the current entries in `.gitignore`.
- Product decisions: Add the next numbered Markdown record under `01. docs/`; derived, review, screenshot, or evidence outputs belong under a curated subtree of `02. output/`.

## Special Directories

**`.data/`:**
- Purpose: Default runtime home for `opencollab.sqlite`, WAL sidecars, and room artifact files used by `src/lib/*-store.ts`.
- Generated: Yes.
- Committed: No; excluded by `.gitignore`.

**`.next/` and `.next-*/`:**
- Purpose: Next.js development, build, test, auth-check, and release outputs selected by `next.config.ts` and test/operations commands.
- Generated: Yes.
- Committed: No; excluded by `.gitignore`.

**`node_modules/`:**
- Purpose: Installed npm dependencies resolved by `package-lock.json`.
- Generated: Yes.
- Committed: No; excluded by `.gitignore`.

**`test-results/`:**
- Purpose: Playwright traces, screenshots, temporary SQLite databases, and temporary artifact directories configured by `playwright.config.ts`.
- Generated: Yes.
- Committed: No; excluded by `.gitignore`.

**`public/assets/`:**
- Purpose: Runtime artwork consumed by `src/app/layout.tsx` and `src/components/pixel-office-game.tsx`.
- Generated: No for the curated files referenced by the application.
- Committed: Yes, but `.gitignore` allowlists only the active mole and office asset subtrees.

**`02. output/collaboration-evidence/`:**
- Purpose: Curated, post-scoped transcripts, task logs, reviews, artifacts, metadata, and the corpus index exported by `scripts/export-buildweek-evidence.mjs`.
- Generated: Yes, then curated.
- Committed: Yes for allowlisted evidence paths in `.gitignore`.

**`03. prototype/`, `.design-import-*/`, and `.design-office-import-*/`:**
- Purpose: Local prototypes and design-import intermediates kept outside the production source tree.
- Generated: Mixed local working material.
- Committed: No; excluded by `.gitignore`.

**`graphify-out/`:**
- Purpose: Generated codebase graph/cache used for read-only architecture cross-checks.
- Generated: Yes.
- Committed: No in the current worktree; `git status` reports it as untracked.

**`.planning/codebase/`:**
- Purpose: Generated architecture and engineering reference maps consumed by GSD planning/execution workflows.
- Generated: Yes.
- Committed: Not determined by the mapper; commit ownership remains with the orchestrator.

---

*Structure analysis: 2026-07-20*
