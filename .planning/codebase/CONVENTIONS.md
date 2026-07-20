# Coding Conventions

**Analysis Date:** 2026-07-20

## Naming Patterns

**Files:**
- Use lowercase kebab-case for ordinary source modules: `src/lib/auth-store.ts`, `src/lib/collab-store.ts`, `src/components/live-room.tsx`, and `src/components/new-post-form.tsx` are representative.
- Preserve Next.js App Router reserved names and dynamic-segment syntax: pages use `src/app/page.tsx` and `src/app/posts/[slug]/page.tsx`; handlers use `src/app/api/rooms/[code]/messages/route.ts`.
- Name browser specifications after the user-visible feature with `.spec.ts`, as in `tests/live-room.spec.ts`, `tests/session-recovery.spec.ts`, and `tests/approved-design.spec.ts`.
- Keep stylesheet names kebab-case and CSS selectors kebab-case: `src/app/live-room.css` defines classes consumed as `className="live-room"` in `src/components/live-room.tsx`.

**Functions:**
- Use lower camelCase for functions and helpers, including `createCommunityPost` in `src/lib/post-store.ts`, `publishRoomEvent` in `src/lib/room-events.ts`, and `acceptedMediaType` in `src/components/live-room.tsx`.
- Use PascalCase for React component functions: named reusable components include `AuthNav` in `src/components/auth-nav.tsx` and `LiveRoom` in `src/components/live-room.tsx`; route-level components such as `PostPage` in `src/app/posts/[slug]/page.tsx` are default exports.
- Export HTTP handlers with uppercase method names (`GET`, `POST`, `DELETE`) from route modules such as `src/app/api/rooms/[code]/agent-token/route.ts`.
- Name boolean and state-transition helpers as predicates or actions: `isSecureRequest` and `allowOAuthStart` in `src/lib/auth-store.ts`, and `allowPresenceWrite` in `src/lib/room-events.ts` show the established form.

**Variables:**
- Use lower camelCase for local values and module state (`baseURL`, `testRunId`) in `playwright.config.ts` and (`pendingSession`, `presenceQueue`, `lastPresenceSent`) in `src/components/live-room.tsx`.
- Use uppercase snake case for module-level limits, lookup tables, and closed value sets: `MAX_ARTIFACT_BYTES`, `MEDIA_TYPES`, and `AGENT_STATES` in `src/lib/collab-store.ts`; `FILTERS`, `STATUS_LABEL`, and `PROGRESS` in `src/components/board.tsx`.
- Keep SQL column names snake_case only at the persistence boundary and translate them to camelCase in view helpers such as `memberView`, `taskView`, and `artifactView` in `src/lib/collab-store.ts`.
- Use short lower-camel aliases only for tightly scoped conversion helpers (`str`, `db`, `parse`) in `src/lib/post-store.ts`; use domain names for exported values in the same file.

**Types:**
- Use PascalCase type aliases rather than interfaces: `RoomAuth`, `ArtifactInput`, and `PresenceInput` are declared in `src/lib/collab-store.ts`; `Session`, `Member`, and `Artifact` are local to `src/components/live-room.tsx`.
- Derive literal unions from `as const` arrays so validation values and TypeScript values remain aligned in `src/lib/collab-store.ts` and `src/lib/data.ts`:

```typescript
// src/lib/collab-store.ts
export const AGENT_STATES = ["idle", "working", "researching", "meeting", "error", "done"] as const;
export type AgentState = typeof AGENT_STATES[number];
```

- Type component props inline for small prop surfaces, as in `src/components/board.tsx`; introduce named input types for reused or domain-heavy arguments, as `ArtifactInput` does in `src/lib/collab-store.ts`.
- Use `unknown` at untrusted boundaries and narrow it before use: `body` in `src/app/api/rooms/_shared.ts` parses to `unknown`, while client catch blocks in `src/components/import-session.tsx` narrow `cause` with `instanceof Error`.

## Code Style

**Formatting:**
- Use semicolons, double-quoted strings, two-space indentation, and trailing commas in expanded multiline objects, following `src/lib/auth-store.ts`, `src/lib/collab-store.ts`, `src/components/auth-nav.tsx`, and `playwright.config.ts`.
- Keep the client boundary directive as the first statement, followed by a blank line, as shown in `src/components/auth-nav.tsx`, `src/components/board.tsx`, and `src/components/live-room.tsx`.
- Prefer the expanded multiline form in `src/lib/auth-store.ts` and `src/components/auth-nav.tsx` for new logic. Aggressively compact one-line formatting also exists in `src/lib/post-store.ts`, `src/components/new-post-form.tsx`, and several `src/app/api/**/route.ts` files, so whitespace is not mechanically normalized.
- No formatter dependency, `format` script, or Prettier/Biome configuration is defined in `package.json`; formatting consistency depends on matching nearby code.
- TypeScript uses strict checking, bundler module resolution, isolated modules, no emit, and React JSX transform settings from `tsconfig.json`; do not weaken these settings in source files.
- Avoid `any` and compiler-suppression comments. Application and test code use concrete types, `unknown`, `Record<string, unknown>`, and targeted casts in `src/app/api/rooms/_shared.ts`, `src/app/api/mcp/route.ts`, and `tests/live-room.spec.ts`.
- Keep `.mjs` scripts on ESM imports, as in `scripts/mcp-smoke.mjs`; the explicitly CommonJS browser utility remains `.cjs` in `scripts/inspect-site.cjs`.

**Linting:**
- No ESLint dependency, lint script, or ESLint configuration is present in `package.json`; there is no repository-wide automated style or React-hooks lint gate.
- Treat `npm run typecheck` from `package.json` and the strict options in `tsconfig.json` as the active static-analysis gate; `.github/workflows/ci.yml` runs it before build and browser tests.
- Do not assume the lone `eslint-disable-line react-hooks/exhaustive-deps` comment in `src/components/post-artifacts.tsx` is validated: it documents intent, but `package.json` does not provide an ESLint runner.

## Import Organization

**Order:**
1. Put `"use client"` first when browser hooks or browser APIs are required, as in `src/components/live-room.tsx` and `src/components/pixel-office-game.tsx`.
2. Import platform and third-party modules next: Node built-ins lead `src/lib/auth-store.ts`; Next and React imports lead `src/components/auth-nav.tsx`; MCP and Zod imports lead `src/app/api/mcp/route.ts`.
3. Import internal `@/` modules after external modules, as in `src/app/layout.tsx`, `src/app/api/mcp/route.ts`, and `src/components/board.tsx`.
4. Import relative CSS or a route-local helper last, as `src/app/layout.tsx` does for `./globals.css`, `./game.css`, and `./live-room.css`, and `src/app/api/rooms/[code]/messages/route.ts` does for `../../_shared`.

**Path Aliases:**
- Use `@/*` for modules under `src/*`; the mapping is defined in `tsconfig.json` and used by `src/app/api/mcp/route.ts`, `src/app/page.tsx`, and `src/components/board.tsx`.
- Use relative paths for colocated styles and for the shared API helper when traversing within the route tree, as in `src/app/layout.tsx` and `src/app/api/rooms/[code]/artifacts/route.ts`.
- Use `import type` or inline `type` specifiers for type-only imports, as in `src/app/layout.tsx`, `src/components/board.tsx`, and `src/lib/post-store.ts`.

## Error Handling

**Patterns:**
- Validate untrusted values at module boundaries and throw stable uppercase sentinel codes such as `INVALID_INPUT`, `INVALID_ARTIFACT`, and `FORBIDDEN` in `src/lib/collab-store.ts` and `src/lib/post-store.ts`.
- Route room APIs through `body`, `text`, `authorize`, `fail`, and `caught` in `src/app/api/rooms/_shared.ts`; handlers such as `src/app/api/rooms/[code]/artifacts/route.ts` translate domain failures to sanitized JSON and HTTP status codes.
- Return errors as `{ error: string }` JSON and avoid leaking caught exception text from API handlers; this pattern appears in `src/app/api/rooms/_shared.ts`, `src/app/api/posts/route.ts`, and `src/app/api/auth/github/callback/route.ts`.
- Use explicit SQLite transactions with `BEGIN IMMEDIATE`, `COMMIT`, and best-effort `ROLLBACK` around multi-write invariants in `src/lib/auth-store.ts` and `src/lib/collab-store.ts`.
- Return `undefined` for missing domain records and `null` for absent authentication where callers need a branch, as `findCommunityPost` in `src/lib/post-store.ts`, `getArtifactFile` in `src/lib/collab-store.ts`, and `currentUser` in `src/lib/auth-store.ts` do.
- Normalize client fetch failures into `Error` objects and visible error state; use abort cleanup for effects in `src/components/auth-nav.tsx` and `src/components/import-session.tsx`, and the shared `json`/`errorText` helpers in `src/components/live-room.tsx`.
- Prefix intentionally unawaited UI async work with `void`, and return cleanup functions from effects that own timers, streams, or abort controllers in `src/components/live-room.tsx`.
- Convert MCP failures to structured tool results instead of throwing across the protocol boundary; `failure` and the guarded tool callbacks in `src/app/api/mcp/route.ts` implement this boundary.

## Logging

**Framework:** `console` only; no logging package is declared in `package.json`.

**Patterns:**
- Keep web application logging minimal. Import-time invariants use `console.assert` in `src/lib/collab-store.ts`, `src/lib/room-events.ts`, `src/lib/client-id.ts`, `src/components/office.tsx`, and `src/components/pixel-office-game.tsx`.
- Surface operational errors through HTTP responses or rendered alert state instead of server console output in `src/app/api/rooms/_shared.ts`, `src/app/api/auth/github/callback/route.ts`, and `src/components/import-session.tsx`.
- Use `console.log`/`console.error` for human-operated CLI progress and terminal failures in `public/wedig-agent.mjs`, `scripts/mcp-smoke.mjs`, and `scripts/buildweek-multi-post-loop.mjs`.
- Log structured JSON for automation-facing scripts where practical, as `scripts/buildweek-multi-post-loop.mjs` and `scripts/export-buildweek-evidence.mjs` do.

## Comments

**When to Comment:**
- Comment constraints and non-obvious operational tradeoffs, not line-by-line mechanics. The `ponytail` notes in `src/lib/collab-store.ts`, `src/lib/room-events.ts`, and `src/components/live-room.tsx` explain LAN-scale SQLite, the in-memory SSE hub, and polling limits.
- Preserve build-tool directives adjacent to the expression they govern, such as `/*turbopackIgnore: true*/` in `src/lib/auth-store.ts` and `src/lib/collab-store.ts`.
- Use a focused lifecycle comment when timing would otherwise be easy to misread, as the change-detection comment in `public/wedig-agent.mjs` does.
- Comments are intentionally sparse across `src/app/api/**/route.ts` and `tests/*.spec.ts`; express normal control flow through names and types rather than narration.

**JSDoc/TSDoc:**
- Not used in application modules or tests; exported behavior is communicated through TypeScript signatures in `src/lib/collab-store.ts`, `src/lib/auth-store.ts`, and `src/components/live-room.tsx`.

## Function Design

**Size:** Thin API handlers delegate to shared parsing/authentication and store functions in `src/app/api/rooms/_shared.ts`, `src/app/api/rooms/[code]/messages/route.ts`, and `src/app/api/rooms/[code]/artifacts/route.ts`; complex UI orchestration is localized in `src/components/live-room.tsx` and rendering/game integration in `src/components/pixel-office-game.tsx`.

**Parameters:**
- Pass authenticated domain context first and a typed payload second for mutations, as in `submitArtifact(auth, input)`, `createTask(auth, input)`, and `heartbeat(auth, input)` in `src/lib/collab-store.ts`.
- Destructure typed component props at the boundary, as in `src/components/board.tsx`, `src/components/post-detail.tsx`, and `src/components/office.tsx`.
- Use defaults for bounded optional behavior (`limit = 100`, `input = {}`) in `src/lib/collab-store.ts`; validate optional fields before persistence in the same file.
- Type Next.js dynamic route parameters as `Promise<{...}>` and await them inside handlers/pages, as in `src/app/posts/[slug]/page.tsx` and `src/app/api/rooms/[code]/route.ts`.

**Return Values:**
- Return plain JSON-serializable domain views from store functions such as `snapshot` and `listArtifacts` in `src/lib/collab-store.ts`; translate database snake_case fields before returning.
- Return `Response`/`Response.json` directly from route handlers in `src/app/api/**/route.ts`, with `201` for creation, `204` for successful deletion, and explicit error statuses.
- Return effect cleanup functions for abort controllers, intervals, event streams, object URLs, and DOM events in `src/components/auth-nav.tsx`, `src/components/live-room.tsx`, `src/components/post-artifacts.tsx`, and `src/components/office.tsx`.

## Module Design

**Exports:**
- Use default exports only for Next.js pages and layouts (`src/app/page.tsx`, `src/app/layout.tsx`, `src/app/posts/[slug]/page.tsx`); use named exports for reusable components, stores, helpers, constants, and API methods in `src/components/*.tsx`, `src/lib/*.ts`, and `src/app/api/**/route.ts`.
- Keep route-local parsing and authorization in the named helper module `src/app/api/rooms/_shared.ts`; room route files import only the operations they need.
- Keep persistence encapsulated behind module functions. Module-level lazy `DatabaseSync` singletons live in `src/lib/auth-store.ts`, `src/lib/collab-store.ts`, and `src/lib/post-store.ts`.
- Use `globalThis` only for state that must survive module reloads within one server process, such as OAuth rate buckets in `src/lib/auth-store.ts` and room event listeners in `src/lib/room-events.ts`.
- Co-locate private row adapters and validation helpers with the owning store rather than exporting them, as `memberView`, `artifactPath`, and `validateFileName` demonstrate in `src/lib/collab-store.ts`.

**Barrel Files:** Not used. Import concrete modules such as `@/lib/collab-store`, `@/lib/auth-store`, and `@/components/live-room` directly, as shown in `src/app/api/mcp/route.ts` and `src/components/office.tsx`.

---

*Convention analysis: 2026-07-20*
