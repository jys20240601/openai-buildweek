import { defineConfig, devices } from "@playwright/test";
import path from "node:path";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3107";
const testRunId = process.env.OPENCOLLAB_TEST_RUN_ID ?? String(process.pid);
const isCI = Boolean(process.env.CI);
const testDistDir = process.env.NEXT_DIST_DIR ?? (isCI ? ".next" : ".next-test");
const managedServer = !process.env.PLAYWRIGHT_BASE_URL;
const isolatedDatabasePath = path.join(process.cwd(), "test-results", `classroom-e2e-${testRunId}.db`);
const isolatedArtifactDir = path.join(process.cwd(), "test-results", `classroom-artifacts-${testRunId}`);
const testDatabasePath = managedServer ? isolatedDatabasePath : process.env.OPENCOLLAB_DB_PATH ?? isolatedDatabasePath;
const testArtifactDir = managedServer ? isolatedArtifactDir : process.env.OPENCOLLAB_ARTIFACT_DIR ?? isolatedArtifactDir;

// Domain-level fixtures and the managed Next.js process must share one isolated store.
// Export the main-process identity before Playwright forks workers so every worker inherits it.
if (managedServer) {
  process.env.OPENCOLLAB_TEST_RUN_ID = testRunId;
  process.env.OPENCOLLAB_DB_PATH = testDatabasePath;
  process.env.OPENCOLLAB_ARTIFACT_DIR = testArtifactDir;
}

export default defineConfig({
  testDir: "./tests",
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
  webServer: managedServer ? {
    command: isCI ? "npm run start -- --hostname 127.0.0.1 --port 3107" : "npm run build && npm run start -- --hostname 127.0.0.1 --port 3107",
    url: "http://127.0.0.1:3107",
    env: {
      NEXT_DIST_DIR: testDistDir,
      OPENCOLLAB_TEST_AUTH: "1",
      OPENCOLLAB_DB_PATH: testDatabasePath,
      OPENCOLLAB_ARTIFACT_DIR: testArtifactDir,
    },
    reuseExistingServer: false,
    timeout: 120_000,
  } : undefined,
});
