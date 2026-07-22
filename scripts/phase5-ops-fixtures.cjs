const { createHmac, randomBytes } = require("node:crypto");
const { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const testRoot = path.join(root, "test-results");
const SUITES = {
  readiness: { spec: "tests/phase5-readiness.spec.ts" },
  recovery: { spec: "tests/phase5-readiness.spec.ts", grep: "task|Scheduler|listener|recovery" },
  "backup-restore": { spec: "tests/phase5-backup-restore.spec.ts" },
  trace: { spec: "tests/phase5-ops-evidence.spec.ts" },
  ui: { spec: "tests/phase5-release-panel.spec.ts" },
  load: { spec: "tests/phase5-classroom-load.spec.ts" },
  onboarding: { spec: "tests/phase5-external-uat.spec.ts" },
};
const GROUPS = { ops: ["readiness", "backup-restore", "trace"] };

function fail(code) {
  throw new Error(code);
}

function assertInsideTestRoot(target) {
  const relative = path.relative(testRoot, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) fail("unsafe-fixture-path");
}

function pathsFor(suite) {
  if (!SUITES[suite]) fail("unknown-phase5-suite");
  const runId = `phase5-${suite}-${process.pid}-${randomBytes(6).toString("hex")}`;
  const paths = {
    runId,
    databasePath: path.join(testRoot, `${runId}.sqlite`),
    artifactPath: path.join(testRoot, `${runId}-artifacts`),
    distPath: path.join(testRoot, `${runId}-next`),
    outputPath: path.join(testRoot, `${runId}-playwright`),
    reportPath: path.join(testRoot, `${runId}-report.json`),
    inventoryOutputPath: path.join(testRoot, `${runId}-inventory-playwright`),
    inventoryPath: path.join(testRoot, `${runId}-inventory.json`),
    configPath: path.join(testRoot, `${runId}-playwright.config.ts`),
    releaseManifestPath: path.join(testRoot, `${runId}-release`, "wedig-release.json"),
    readinessPath: path.join(testRoot, `${runId}-readiness`, "wedig-readiness.json"),
  };
  Object.values(paths).filter((value) => typeof value === "string" && path.isAbsolute(value)).forEach(assertInsideTestRoot);
  return paths;
}

function fixtureEnvironment(paths, origin, source = process.env) {
  return {
    ...source,
    CI: "1",
    NEXT_DIST_DIR: path.relative(root, paths.distPath).split(path.sep).join("/"),
    OPENCOLLAB_TEST_AUTH: "1",
    OPENCOLLAB_TEST_RUN_ID: paths.runId,
    OPENCOLLAB_DB_PATH: paths.databasePath,
    OPENCOLLAB_ARTIFACT_DIR: paths.artifactPath,
    PLAYWRIGHT_BASE_URL: origin,
    PLAYWRIGHT_JSON_OUTPUT_FILE: paths.reportPath,
    WEDIG_RELEASE_MANIFEST_PATH: paths.releaseManifestPath,
    WEDIG_READINESS_PATH: paths.readinessPath,
  };
}

function containsAnnotation(value, type) {
  if (Array.isArray(value)) return value.some((entry) => containsAnnotation(entry, type));
  if (!value || typeof value !== "object") return false;
  if (value.type === type) return true;
  return Object.values(value).some((entry) => containsAnnotation(entry, type));
}

function portable(target) {
  return target.replaceAll("\\", "/");
}

function samePath(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const resolvedLeft = path.resolve(left);
  const resolvedRight = path.resolve(right);
  return process.platform === "win32" ? resolvedLeft.toLowerCase() === resolvedRight.toLowerCase() : resolvedLeft === resolvedRight;
}

function publicProvenance(provenance) {
  const { configPath, rootDir, outputPath, secret, ...publicFacts } = provenance;
  void configPath;
  void rootDir;
  void outputPath;
  void secret;
  return publicFacts;
}

function signedMetadata(provenance) {
  const publicFacts = publicProvenance(provenance);
  return {
    ...publicFacts,
    proof: createHmac("sha256", provenance.secret).update(JSON.stringify(publicFacts)).digest("hex"),
  };
}

function exactMetadata(value, expected, requireWorkers) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      (requireWorkers && value.actualWorkers !== 1) || (!requireWorkers && value.actualWorkers !== undefined && value.actualWorkers !== 1)) return false;
  const { actualWorkers, ...facts } = value;
  void actualWorkers;
  return JSON.stringify(facts) === JSON.stringify(expected);
}

function playwrightEnvironment(source) {
  const value = { ...source };
  for (const key of ["GITHUB_ACTIONS", "GITLAB_CI", "JENKINS_URL", "BUILD_URL"]) delete value[key];
  return value;
}

function validateProvenance(suite, provenance) {
  const definition = SUITES[suite];
  if (!provenance || typeof provenance !== "object" || provenance.schemaVersion !== 1 || provenance.suite !== suite ||
      provenance.spec !== definition.spec || provenance.nodeVersion !== process.version ||
      provenance.grep !== (definition.grep ?? null) || provenance.grepInvert !== null ||
      typeof provenance.runId !== "string" || !provenance.runId.startsWith(`phase5-${suite}-`) ||
      typeof provenance.secret !== "string" || provenance.secret.length < 32 ||
      typeof provenance.playwrightVersion !== "string" || !/^\d+\.\d+\.\d+$/.test(provenance.playwrightVersion) ||
      provenance.browser?.name !== "chromium" || typeof provenance.browser?.version !== "string" || !/^\d+(?:\.\d+){2,3}$/.test(provenance.browser.version) ||
      provenance.server?.service !== "wedig" || !Number.isInteger(provenance.server?.schemaVersion) || provenance.server.schemaVersion < 1 ||
      typeof provenance.server?.buildId !== "string" || !/^[A-Za-z0-9_-]{1,200}$/.test(provenance.server.buildId) ||
      !samePath(provenance.rootDir, path.join(root, "tests"))) fail("invalid-report-provenance");
  for (const target of [provenance.configPath, provenance.outputPath]) {
    if (typeof target !== "string" || !path.isAbsolute(target)) fail("invalid-report-provenance");
    assertInsideTestRoot(target);
  }
  let origin;
  try { origin = new URL(provenance.origin); } catch { fail("invalid-report-provenance"); }
  if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1" || !origin.port || origin.pathname !== "/") fail("invalid-report-provenance");
}

function reportJson(reportPath, missingCode) {
  if (!existsSync(reportPath)) fail(missingCode);
  let report;
  try {
    report = JSON.parse(readFileSync(reportPath, "utf8"));
  } catch {
    fail("invalid-json-report");
  }
  if (!report || typeof report !== "object" || Array.isArray(report) ||
      JSON.stringify(Object.keys(report).sort()) !== JSON.stringify(["config", "errors", "stats", "suites"])) fail("invalid-json-report");
  return report;
}

function exactConfig(suite, report, provenance, expectedOutputPath, listMode) {
  if (!Array.isArray(report.errors) || report.errors.length !== 0) fail("report-errors");
  const config = report.config;
  const expectedMetadata = signedMetadata(provenance);
  const exactReporter = JSON.stringify(config?.reporter) === JSON.stringify([["line"], ["json"]]);
  const exactGrep = config?.grep && typeof config.grep === "object" && !Array.isArray(config.grep) && Object.keys(config.grep).length === 0;
  if (!config || typeof config !== "object" || !samePath(config.configFile, provenance.configPath) ||
      !samePath(config.rootDir, provenance.rootDir) || config.version !== provenance.playwrightVersion || config.webServer !== null) {
    fail("report-config-provenance-mismatch");
  }
  if (config.workers !== 1 || config.forbidOnly !== true || !exactGrep || config.grepInvert !== null || config.maxFailures !== 0 ||
      config.shard !== null || !exactReporter) fail("report-config-mismatch");
  if (!exactMetadata(config.metadata, expectedMetadata, !listMode)) fail("report-config-metadata-mismatch");
  if (!Array.isArray(config.argv) || !config.argv.includes(provenance.spec) || !config.argv.includes("--project=chromium") ||
      !config.argv.includes("--workers=1") || !config.argv.includes("--reporter=line,json") ||
      config.argv.includes("--list") !== listMode || config.argv.some((entry) => entry === "--grep-invert" || entry.startsWith?.("--grep-invert=")) ||
      config.argv.filter((entry) => typeof entry === "string" && /(?:^|[\\/])[^\\/]+\.spec\.ts$/.test(entry)).some((entry) => portable(entry) !== provenance.spec)) {
    fail("report-config-argv-mismatch");
  }
  if (!Array.isArray(config.projects) || config.projects.length !== 1) fail("report-project-mismatch");
  const project = config.projects[0];
  if (project?.id !== "chromium" || project?.name !== "chromium") fail("report-project-mismatch");
  if (!samePath(project.testDir, provenance.rootDir) || !samePath(project.outputDir, expectedOutputPath)) fail("report-project-path-mismatch");
  if (project.retries !== 0 || project.repeatEach !== 1) fail("report-config-mismatch");
  if (!exactMetadata(project.metadata, expectedMetadata, false)) fail("report-project-provenance-mismatch");
}

function collectReportEntries(suites, expectedFile, requireResults, output = []) {
  if (!Array.isArray(suites)) fail("invalid-report-suites");
  for (const suite of suites) {
    if (!suite || typeof suite !== "object" || Array.isArray(suite)) fail("invalid-report-suite");
    if (suite.file !== undefined && suite.file !== expectedFile) fail("report-spec-mismatch");
    if (suite.specs !== undefined) {
      if (!Array.isArray(suite.specs)) fail("invalid-report-specs");
      for (const spec of suite.specs) {
        if (!spec || typeof spec !== "object" || spec.file !== expectedFile) fail("report-spec-mismatch");
        if (typeof spec.id !== "string" || spec.id.length < 1 || !Number.isInteger(spec.line) || spec.line < 1 ||
            typeof spec.title !== "string" || spec.title.length < 1 || !Array.isArray(spec.tests) || spec.tests.length !== 1) fail("invalid-report-spec");
        const test = spec.tests[0];
        if (!test || test.projectId !== "chromium" || test.projectName !== "chromium") fail("report-test-provenance-mismatch");
        if (requireResults) {
          if (spec.ok !== true || test.expectedStatus !== "passed" || test.status !== "expected" ||
              !Array.isArray(test.results) || test.results.length !== 1) fail("report-test-failed");
          const result = test.results[0];
          if (!result || result.status !== "passed" || result.retry !== 0 || result.error ||
              (Array.isArray(result.errors) && result.errors.length > 0)) fail("report-test-failed");
        }
        output.push({ specId: spec.id, file: spec.file, line: spec.line, title: spec.title, project: test.projectName });
      }
    }
    if (suite.suites !== undefined) collectReportEntries(suite.suites, expectedFile, requireResults, output);
  }
  return output;
}

function inventoryKey(entry) {
  return JSON.stringify([entry.specId, entry.file, entry.line, entry.title, entry.project]);
}

function exactInventory(value, expectedFile, duplicateCode) {
  if (!Array.isArray(value) || value.length < 1) fail("missing-report-spec");
  const keys = value.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry) ||
        JSON.stringify(Object.keys(entry).sort()) !== JSON.stringify(["file", "line", "project", "specId", "title"]) ||
        typeof entry.specId !== "string" || entry.specId.length < 1 || entry.file !== expectedFile ||
        !Number.isInteger(entry.line) || entry.line < 1 || typeof entry.title !== "string" || entry.title.length < 1 || entry.project !== "chromium") {
      fail("invalid-report-inventory");
    }
    return inventoryKey(entry);
  });
  if (new Set(keys).size !== keys.length) fail(duplicateCode);
  return keys.sort();
}

function captureInventory(suite, inventoryPath, provenance, expectedOutputPath) {
  if (!SUITES[suite]) fail("unknown-phase5-suite");
  validateProvenance(suite, provenance);
  const report = reportJson(inventoryPath, "missing-inventory-report");
  exactConfig(suite, report, provenance, expectedOutputPath, true);
  const expectedFile = portable(path.relative(provenance.rootDir, path.join(root, SUITES[suite].spec)));
  const inventory = collectReportEntries(report.suites, expectedFile, false);
  exactInventory(inventory, expectedFile, "duplicate-inventory-test");
  return inventory;
}

function validateReport(suite, reportPath, provenance, inventory) {
  if (!SUITES[suite]) fail("unknown-phase5-suite");
  validateProvenance(suite, provenance);
  const report = reportJson(reportPath, "missing-json-report");
  const names = ["expected", "skipped", "unexpected", "flaky"];
  const counts = Object.fromEntries(names.map((name) => [name, report.stats?.[name]]));
  if (!Number.isInteger(counts.expected) || counts.expected < 1 || counts.skipped !== 0 || counts.unexpected !== 0 || counts.flaky !== 0) {
    fail("non-passing-test-counts");
  }
  exactConfig(suite, report, provenance, provenance.outputPath, false);
  const expectedFile = portable(path.relative(provenance.rootDir, path.join(root, SUITES[suite].spec)));
  const tests = collectReportEntries(report.suites, expectedFile, true);
  if (tests.length === 0) fail("missing-report-spec");
  if (tests.length !== counts.expected) fail("report-test-count-mismatch");
  const expectedKeys = exactInventory(inventory, expectedFile, "duplicate-inventory-test");
  const actualKeys = exactInventory(tests, expectedFile, "duplicate-report-test");
  if (JSON.stringify(actualKeys) !== JSON.stringify(expectedKeys)) fail("report-inventory-mismatch");
  if (process.env.WEDIG_REQUIRE_SCHEDULER_PROOF === "1" && containsAnnotation(report, "scheduler-roundtrip-skipped")) {
    fail("scheduler-proof-skipped");
  }
  return { suite, ...counts };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

async function waitForServer(origin, child) {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) fail("fixture-server-exited");
    try {
      const response = await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(2_000) });
      const value = response.ok ? await response.json() : null;
      if (value?.service === "wedig" && Number.isInteger(value.schemaVersion) && value.schemaVersion > 0 &&
          typeof value.buildId === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(value.buildId)) return value;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  fail("fixture-server-timeout");
}

async function proveChromium() {
  let browser;
  try {
    const { chromium } = require("playwright");
    browser = await chromium.launch({ headless: true });
    const version = browser.version();
    if (!/^\d+(?:\.\d+){2,3}$/.test(version)) fail("chromium-provenance-invalid");
    return { name: "chromium", version };
  } catch {
    fail("chromium-provenance-unavailable");
  } finally {
    if (browser) await browser.close();
  }
}

function writePlaywrightConfig(paths, definition, metadata, origin) {
  const grep = definition.grep ? `new RegExp(${JSON.stringify(definition.grep)})` : "undefined";
  const source = `import { defineConfig, devices } from "@playwright/test";

const phase5 = ${JSON.stringify(metadata)};

export default defineConfig({
  testDir: ${JSON.stringify(path.join(root, "tests"))},
  fullyParallel: true,
  workers: 1,
  forbidOnly: true,
  retries: 0,
  grep: ${grep},
  metadata: { ...phase5 },
  use: {
    baseURL: ${JSON.stringify(origin)},
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    permissions: ["clipboard-read", "clipboard-write"],
  },
  projects: [{
    name: "chromium",
    metadata: { ...phase5 },
    use: { ...devices["Desktop Chrome"], browserName: "chromium" },
  }],
});
`;
  writeFileSync(paths.configPath, source, "utf8");
}

async function settleCleanup(actions) {
  const failures = [];
  for (const action of actions) {
    try {
      await action.run();
    } catch {
      failures.push(action.label);
    }
  }
  if (failures.length) throw new Error(`phase5-cleanup-failed:${failures.join(",")}`);
}

function childExited(child) {
  return child?.exitCode !== null || child?.signalCode !== null;
}

function stopTree(child) {
  if (!child?.pid || childExited(child)) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
  else {
    try { process.kill(-child.pid, "SIGKILL"); } catch { try { child.kill("SIGKILL"); } catch {} }
  }
}

async function stopChild(child) {
  if (!child || childExited(child)) return;
  await new Promise((resolve) => {
    let settled = false;
    let timer;
    const settle = () => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve();
    };
    child.once("exit", settle);
    stopTree(child);
    if (childExited(child)) settle();
    if (!settled) timer = setTimeout(settle, 5_000);
  });
  if (!childExited(child)) fail("fixture-server-cleanup-timeout");
}

function snapshotMetadata() {
  return ["next-env.d.ts", "tsconfig.json"].map((relative) => {
    const target = path.join(root, relative);
    return { target, existed: existsSync(target), bytes: existsSync(target) ? readFileSync(target) : undefined };
  });
}

function restoreMetadata(snapshots) {
  for (const snapshot of snapshots) {
    if (snapshot.existed) {
      const temporary = `${snapshot.target}.phase5-${process.pid}.tmp`;
      writeFileSync(temporary, snapshot.bytes);
      renameSync(temporary, snapshot.target);
    } else if (existsSync(snapshot.target)) rmSync(snapshot.target, { force: true });
  }
}

async function runSuite(suite, extraArgs = []) {
  const definition = SUITES[suite];
  if (!definition) fail("unknown-phase5-suite");
  if (extraArgs.length) fail("unexpected-suite-arguments");
  const specPath = path.join(root, definition.spec);
  if (!existsSync(specPath)) fail("missing-phase5-spec");
  mkdirSync(testRoot, { recursive: true });
  const paths = pathsFor(suite);
  mkdirSync(paths.artifactPath, { recursive: true });
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const env = fixtureEnvironment(paths, origin);
  const metadata = snapshotMetadata();
  let server;
  try {
    const npmCli = process.env.npm_execpath || path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
    const build = spawnSync(process.execPath, [npmCli, "run", "build"], { cwd: root, env, stdio: "inherit", timeout: 300_000 });
    if (build.status !== 0) fail("phase5-build-failed");
    const nextCli = path.join(root, "node_modules", "next", "dist", "bin", "next");
    server = spawn(process.execPath, [nextCli, "start", "--hostname", "127.0.0.1", "--port", String(port)], {
      cwd: root,
      env,
      stdio: ["ignore", "inherit", "inherit"],
      detached: process.platform !== "win32",
    });
    const serverHealth = await waitForServer(origin, server);
    const buildId = readFileSync(path.join(paths.distPath, "BUILD_ID"), "utf8").trim();
    if (serverHealth.buildId !== buildId) fail("fixture-server-build-mismatch");
    const provenance = {
      schemaVersion: 1,
      runId: paths.runId,
      suite,
      spec: definition.spec,
      grep: definition.grep ?? null,
      grepInvert: null,
      origin,
      nodeVersion: process.version,
      playwrightVersion: require("@playwright/test/package.json").version,
      browser: await proveChromium(),
      server: serverHealth,
      configPath: paths.configPath,
      rootDir: path.join(root, "tests"),
      outputPath: paths.outputPath,
      secret: randomBytes(32).toString("hex"),
    };
    writePlaywrightConfig(paths, definition, signedMetadata(provenance), origin);
    const cli = path.join(root, "node_modules", "@playwright", "test", "cli.js");
    const commonArgs = [cli, "test", definition.spec, "--config", paths.configPath, "--project=chromium", "--workers=1"];
    const inventoryArgs = [...commonArgs, `--output=${portable(path.relative(root, paths.inventoryOutputPath))}`, "--list", "--reporter=line,json"];
    const playwrightEnv = playwrightEnvironment(env);
    const inventoryResult = spawnSync(process.execPath, inventoryArgs, {
      cwd: root,
      env: { ...playwrightEnv, PLAYWRIGHT_JSON_OUTPUT_FILE: paths.inventoryPath },
      stdio: "inherit",
      timeout: 120_000,
    });
    if (inventoryResult.status !== 0) fail("phase5-inventory-failed");
    const inventory = captureInventory(suite, paths.inventoryPath, provenance, paths.inventoryOutputPath);
    const args = [...commonArgs, `--output=${portable(path.relative(root, paths.outputPath))}`, "--reporter=line,json"];
    const result = spawnSync(process.execPath, args, { cwd: root, env: playwrightEnv, stdio: "inherit", timeout: 600_000 });
    const finalHealth = await waitForServer(origin, server);
    if (JSON.stringify(finalHealth) !== JSON.stringify(serverHealth)) fail("fixture-server-provenance-drift");
    const summary = validateReport(suite, paths.reportPath, provenance, inventory);
    if (result.status !== 0) fail("phase5-suite-failed");
    process.stdout.write(`${JSON.stringify(summary)}\n`);
  } finally {
    const cleanupTargets = [paths.databasePath, `${paths.databasePath}-wal`, `${paths.databasePath}-shm`, paths.artifactPath, paths.distPath,
      paths.outputPath, paths.reportPath, paths.inventoryOutputPath, paths.inventoryPath, paths.configPath,
      path.dirname(paths.releaseManifestPath), path.dirname(paths.readinessPath)];
    await settleCleanup([
      { label: "stop-server", run: () => stopChild(server) },
      ...metadata.map((snapshot) => ({ label: `restore-${path.basename(snapshot.target)}`, run: () => restoreMetadata([snapshot]) })),
      ...cleanupTargets.map((target) => ({
        label: `remove-${path.basename(target)}`,
        run: () => {
          assertInsideTestRoot(target);
          rmSync(target, { recursive: true, force: true });
        },
      })),
    ]);
  }
}

async function main() {
  const [command, suite, ...args] = process.argv.slice(2);
  if (command === "validate-report") {
    fail("standalone-report-rejected");
  }
  if (command === "prepare") {
    process.stdout.write(`${JSON.stringify(pathsFor(suite), null, 2)}\n`);
    return;
  }
  if (command !== "test") fail("usage");
  if (GROUPS[suite]) {
    for (const childSuite of GROUPS[suite]) await runSuite(childSuite, args);
    return;
  }
  await runSuite(suite, args);
}

if (require.main === module) main().catch((error) => {
  process.stderr.write(`Phase 5 fixture rejected: ${error instanceof Error ? error.message : "failure"}\n`);
  process.exitCode = 1;
});

module.exports = { GROUPS, SUITES, captureInventory, childExited, fixtureEnvironment, pathsFor, playwrightEnvironment, settleCleanup, validateReport };
