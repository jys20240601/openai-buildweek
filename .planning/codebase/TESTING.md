# Testing Patterns

**Analysis Date:** 2026-07-20

## Test Framework

**Runner:**
- Playwright Test 1.61.1 is the only installed test runner; the exact locked version is recorded in `package-lock.json` and the dependency is declared in `package.json`.
- Config: `playwright.config.ts` points Playwright at `tests/`, enables full parallelism, uses Chromium with the Desktop Chrome device profile, and starts the Next.js development server when no external base URL is supplied.
- Local runs use 4 workers, no retries, and may reuse an existing server; CI uses 1 worker, 2 retries, and forbids committed `test.only`, all from `playwright.config.ts`.
- Failure diagnostics use the list reporter, trace on first retry, and screenshots only on failure in `playwright.config.ts`.
- The TypeScript compiler is a separate quality gate rather than a test runner; strict, no-emit checking includes `src/**/*.ts`, `src/**/*.tsx`, and `tests/**/*.ts` through `tsconfig.json`.

**Assertion Library:**
- Use Playwright's built-in `expect` from `@playwright/test`; locator assertions, response assertions, generic value assertions, and `expect.poll` are used throughout `tests/*.spec.ts`.

**Run Commands:**
The checked-in commands come from `package.json`; `README.md` also identifies `npm test`, the production build, and the MCP smoke command as the verification set.

```bash
npm test                       # Typecheck, then run all Playwright tests
npm run test:e2e               # Run all Playwright specs
npm run test:classroom         # Run tests/live-room.spec.ts only
npm run test:phase1-governance # Membership migration/policy request-domain suite
npm run test:phase1-credentials-audit # Credential and audit suite, one worker
npm run test:phase1-workflow   # Task workflow and projection suite, one worker
npm run typecheck              # Strict TypeScript check without browser tests
npm run mcp:smoke -- <url>     # Manual MCP integration smoke against a running server
```

- No watch-mode script is defined in `package.json`; Playwright is run as a finite suite through `npm run test:e2e`.
- CI additionally runs `npm run build` between typechecking and E2E in `.github/workflows/ci.yml`; local `npm test` does not include the production build according to `package.json`.

## Test File Organization

**Location:**
- Keep browser tests in the separate top-level `tests/` directory configured by `testDir: "./tests"` in `playwright.config.ts`; tests are not colocated with `src/` modules.
- The suite contains 10 spec files and 31 top-level scenarios, including focused Phase 1 governance, credential/audit, and workflow/projection contracts alongside the original browser journeys.
- Keep generated databases, artifacts, traces, downloads, and screenshots under ignored `test-results/` paths configured in `playwright.config.ts` and `.gitignore`.

**Naming:**
- Name files `<feature>.spec.ts`, as in `tests/live-room.spec.ts` and `tests/results-tab.spec.ts`.
- Name each top-level `test(...)` in Korean as an observable behavior, such as “회전된 방 토큰을 로그인 세션으로 자동 복구한다” in `tests/session-recovery.spec.ts`.
- Use stable `data-testid` selectors for collaboration/game entities in `tests/live-room.spec.ts`; use roles and accessible names for user actions in `tests/opencollab.spec.ts` and `tests/my-page.spec.ts`.

**Structure:**
```text
tests/                              # playwright.config.ts testDir
├── approved-design.spec.ts         # desktop/mobile visual contracts
├── live-room.spec.ts               # two-user governed collaboration flow
├── my-page.spec.ts                 # authenticated ownership summary
├── office-movement.spec.ts         # keyboard, pointer, fullscreen game behavior
├── opencollab.spec.ts              # core board, publishing, and MCP-draft flows
├── phase1-governance.spec.ts       # membership policy, migration, replay, parity
├── phase1-credentials-audit.spec.ts # credential lifecycle and immutable audit
├── phase1-workflow-projection.spec.ts # six-state tasks and canonical completion
├── results-tab.spec.ts             # artifact visibility, review, preview, download
└── session-recovery.spec.ts        # stale room-token recovery
```

- No shared test fixture, global setup, or test utility directory is configured in `playwright.config.ts`; small helpers remain inside the owning spec, such as `login` in `tests/opencollab.spec.ts`.

## Test Structure

**Suite Organization:**
Use module-level constants/helpers followed by top-level behavior tests. `tests/opencollab.spec.ts` provides the representative shape:

```typescript
// tests/opencollab.spec.ts
import { expect, test, type Page } from "@playwright/test";

const postPath = "/posts/repair-public-notice-summary";
async function login(page: Page, login: string, displayName: string) {
  expect(await page.request.post("/api/auth/test-login", {
    data: { login, displayName },
  })).toBeOK();
}

test("홈 게시판에서 공개 작업을 탐색한다", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".brand")).toContainText("WeDig");
});
```

**Patterns:**
- Do not rely on `test.describe`, `beforeEach`, `afterEach`, global setup, or global teardown; none are used in `tests/*.spec.ts`. Each scenario owns its arrange/act/assert flow.
- Arrange authenticated state through real HTTP requests to `/api/auth/test-login` and seed posts/rooms through real API endpoints before navigating the UI in `tests/live-room.spec.ts`, `tests/my-page.spec.ts`, `tests/office-movement.spec.ts`, and `tests/results-tab.spec.ts`.
- Generate a unique suffix from `Date.now()` and, where parallel collisions matter, `testInfo.workerIndex` in `tests/opencollab.spec.ts` and `tests/office-movement.spec.ts`.
- Use separate `browser.newContext({ baseURL })` instances to model independently authenticated host, member, other-user, and public viewers in `tests/live-room.spec.ts`, `tests/my-page.spec.ts`, and `tests/results-tab.spec.ts`.
- Close manually created browser contexts in `finally` blocks, as required by `tests/live-room.spec.ts`, `tests/my-page.spec.ts`, and `tests/results-tab.spec.ts`; the built-in `page` fixture needs no manual cleanup.
- Increase timeout only for long governed flows with `test.setTimeout(80_000)` in `tests/live-room.spec.ts` and `test.setTimeout(60_000)` in `tests/results-tab.spec.ts`.
- Assert synchronous UI contracts with Playwright locator matchers and asynchronous state propagation with `expect.poll`, as in `tests/approved-design.spec.ts`, `tests/office-movement.spec.ts`, and `tests/live-room.spec.ts`.
- Prefer role, label, and test-id locators for interaction in `tests/live-room.spec.ts`; reserve CSS selectors for explicit layout/design assertions in `tests/approved-design.spec.ts` and `tests/office-movement.spec.ts`.
- Capture downloads with `Promise.all([page.waitForEvent("download"), click])`, then verify filename or bytes with `node:fs/promises` in `tests/live-room.spec.ts` and `tests/results-tab.spec.ts`.

## Mocking

**Framework:** No module-mocking framework is installed in `package.json`; no Jest, Vitest, Sinon, `page.route`, or `route.fulfill` use exists in `tests/*.spec.ts`.

**Patterns:**
Use real process boundaries and test-only authentication rather than mocking application modules. `tests/live-room.spec.ts` shows the established context/API setup:

```typescript
// tests/live-room.spec.ts
const hostContext = await browser.newContext({ baseURL });
const memberContext = await browser.newContext({ baseURL });
expect(await hostContext.request.post("/api/auth/test-login", {
  data: { login: `host-${suffix}`, displayName: hostName },
})).toBeOK();
```

- The one capability shim uses `browserContext.addInitScript` to remove `Crypto.prototype.randomUUID` and exercise the fallback client-ID path in `tests/live-room.spec.ts`; it does not replace server or store modules.
- The test-only login route is enabled by `OPENCOLLAB_TEST_AUTH=1` in `playwright.config.ts` and guarded in `src/app/api/auth/test-login/route.ts`.

**What to Mock:**
- Mock only browser capabilities when the feature explicitly has a fallback path, following the `Crypto.prototype.randomUUID` init-script shim in `tests/live-room.spec.ts`.
- Avoid live GitHub OAuth during E2E; use the test-only session endpoint from `src/app/api/auth/test-login/route.ts` while still exercising cookies, authorization, API handlers, SQLite, and pages in `tests/opencollab.spec.ts`.

**What NOT to Mock:**
- Do not mock the Next.js server, route handlers, SQLite stores, SSE presence stream, or artifact filesystem; `playwright.config.ts` starts the real app with an isolated database and artifact directory, and `tests/live-room.spec.ts` exercises those boundaries end to end.
- Do not mock DOM rendering or Phaser canvas behavior; `tests/office-movement.spec.ts` drives the real canvas, keyboard, pointer, focus, and fullscreen APIs.
- Do not replace protocol responses with fixtures when testing MCP; `tests/opencollab.spec.ts` calls `/api/mcp` through the real JSON-RPC handler in `src/app/api/mcp/route.ts`.

## Fixtures and Factories

**Test Data:**
Inline factories are scenario-local and generate unique users and records. The pattern from `tests/office-movement.spec.ts` is:

```typescript
// tests/office-movement.spec.ts
const suffix = `${testInfo.workerIndex}-${Date.now().toString(36)}`;
expect(await page.request.post("/api/auth/test-login", {
  data: { login: `mover-${suffix}`, displayName: "이동 검증자" },
})).toBeOK();
const created = await page.request.post("/api/posts", { data: { /* scenario fields */ } });
```

- Use the static seeded post `/posts/repair-public-notice-summary` from `src/lib/data.ts` for read-only board, tab, and design assertions in `tests/opencollab.spec.ts` and `tests/approved-design.spec.ts`.
- Use API-created posts with unique titles for mutation-heavy tests so parallel runs do not share business records in `tests/live-room.spec.ts`, `tests/my-page.spec.ts`, `tests/office-movement.spec.ts`, and `tests/results-tab.spec.ts`.
- Use separate physical persistence per run: `playwright.config.ts` derives `OPENCOLLAB_DB_PATH` and `OPENCOLLAB_ARTIFACT_DIR` from `OPENCOLLAB_TEST_RUN_ID` or the runner process ID.

**Location:**
- No fixture/factory files are present; test data lives inside each `tests/*.spec.ts` file, while static application demo data lives in `src/lib/data.ts`.
- Downloaded files and the isolated database/artifact trees live under `test-results/` as configured by `playwright.config.ts` and excluded by `.gitignore`.

## Coverage

**Requirements:** None enforced. `package.json` contains no coverage dependency or script, `playwright.config.ts` contains no coverage reporter, and `.github/workflows/ci.yml` has no percentage gate.

**View Coverage:**
```bash
# Not configured in package.json or playwright.config.ts
```

- Treat the 14 scenario inventory in `tests/*.spec.ts` as behavioral coverage, not line/branch/function coverage; no instrumented coverage artifact is produced by the current commands in `package.json`.

## Test Types

**Unit Tests:**
- No unit-test framework or isolated unit suite is present in `package.json` or `tests/`; there are no `*.test.*` files and every `*.spec.ts` file is a Playwright browser spec.
- Small import-time invariants use `console.assert` in `src/lib/collab-store.ts`, `src/lib/room-events.ts`, `src/lib/client-id.ts`, `src/components/office.tsx`, `src/components/live-room.tsx`, and `src/components/pixel-office-game.tsx`; these are runtime guards, not discoverable runner tests.

**Integration Tests:**
- Playwright scenarios combine direct HTTP setup with browser verification against the real Next.js app in `tests/live-room.spec.ts`, `tests/results-tab.spec.ts`, `tests/my-page.spec.ts`, and `tests/opencollab.spec.ts`.
- `scripts/mcp-smoke.mjs` is a manual protocol smoke for initialize, tool listing, room presence, and account-draft behavior; it is exposed as `npm run mcp:smoke` in `package.json` but is not part of `npm test` or `.github/workflows/ci.yml`.
- `scripts/inspect-site.cjs` is a manual deployed-site inspection that captures route metadata, console errors, links, and a screenshot; it is exposed as `npm run inspect:site` in `package.json` but is not part of CI in `.github/workflows/ci.yml`.

**E2E Tests:**
- Playwright/Chromium is the primary suite in `tests/*.spec.ts`; `playwright.config.ts` has one `chromium` project and no Firefox, WebKit, or mobile-device project.
- The scenarios cover public board discovery, responsive design, GitHub-session stand-ins, post creation, governed room membership, multi-user chat/tasks/artifacts, MCP draft creation, token exchange/revocation, office movement/fullscreen, result visibility, downloads, and session recovery across the 7 `tests/*.spec.ts` files.
- `.github/workflows/ci.yml` installs Chromium and its OS dependencies before running `npm run test:e2e` on Ubuntu with Node 22.

## Common Patterns

**Async Testing:**
Use `expect.poll` for values that cross timers, SSE, polling, Phaser state, or separate browser contexts. `tests/live-room.spec.ts` contains the representative shape:

```typescript
// tests/live-room.spec.ts
await expect.poll(async () =>
  Number(await memberGame.getAttribute("data-player-x")),
  { timeout: 5_000 },
).not.toBe(0.5);
```

- Use `Promise.all` when an event must be subscribed before the action, especially downloads in `tests/live-room.spec.ts` and `tests/results-tab.spec.ts`.
- Use Playwright auto-waiting locator assertions before explicit sleeps; fixed `waitForTimeout` is limited to deterministic key-hold duration in `tests/office-movement.spec.ts` and `tests/live-room.spec.ts`.
- Use explicit polling timeouts for cross-context propagation and long server transitions in `tests/live-room.spec.ts` and `tests/session-recovery.spec.ts`.

**Error Testing:**
```typescript
// tests/live-room.spec.ts
expect((await host.request.get(`/api/rooms/${code}/events`)).status()).toBe(401);
expect((await member.request.post("/api/agent-launch/exchange", {
  data: { launchCode },
})).status()).toBe(410);
```

- Assert exact HTTP status for expected rejection (`401`, `404`, `410`) and use `toBeOK()` for successful requests in `tests/live-room.spec.ts`, `tests/results-tab.spec.ts`, and `tests/opencollab.spec.ts`.
- Assert that sensitive token-shaped strings are absent from UI/downloaded connector text in `tests/my-page.spec.ts` and `tests/live-room.spec.ts`.
- Verify both authorization and public-visibility boundaries: `tests/results-tab.spec.ts` confirms rejected artifacts return `404` publicly while approved artifacts download successfully.
- Throw immediately when a required browser artifact such as a download path or bounding box is absent in `tests/live-room.spec.ts`, `tests/results-tab.spec.ts`, and `tests/office-movement.spec.ts`.

---

*Testing analysis: 2026-07-20*
