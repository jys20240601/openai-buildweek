import { defineConfig, devices } from "@playwright/test";
import path from "node:path";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3107";
const testRunId = process.env.OPENCOLLAB_TEST_RUN_ID ?? String(process.pid);
const isCI = Boolean(process.env.CI);
const testDistDir = isCI ? ".next" : ".next-test";

// tests/phase2-events.spec.ts reads the prepared fixture database directly, so it is only
// meaningful under scripts/phase2-db-fixtures.cjs, which pins OPENCOLLAB_TEST_RUN_ID. A bare
// `playwright test` would point the server at a pid-named database the spec never inspects.
const fixtureBoundSpecs = ["**/phase2-events.spec.ts"];

export default defineConfig({
  testDir: "./tests",
  testIgnore: process.env.OPENCOLLAB_TEST_RUN_ID ? [] : fixtureBoundSpecs,
  fullyParallel: true,
  workers: process.env.CI ? 1 : 4,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    permissions: ["clipboard-read", "clipboard-write"],
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: process.env.PLAYWRIGHT_BASE_URL ? undefined : {
    command: isCI ? "npm run start -- --hostname 127.0.0.1 --port 3107" : "npm run build && npm run start -- --hostname 127.0.0.1 --port 3107",
    url: "http://127.0.0.1:3107",
    env: {
      NEXT_DIST_DIR: testDistDir,
      OPENCOLLAB_TEST_AUTH: "1",
      OPENCOLLAB_DB_PATH: path.join(process.cwd(), "test-results", `classroom-e2e-${testRunId}.db`),
      OPENCOLLAB_ARTIFACT_DIR: path.join(process.cwd(), "test-results", `classroom-artifacts-${testRunId}`),
    },
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
