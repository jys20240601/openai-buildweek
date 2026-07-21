const { randomBytes } = require("node:crypto");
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
  };
  Object.values(paths).filter((value) => typeof value === "string" && path.isAbsolute(value)).forEach(assertInsideTestRoot);
  return paths;
}

function containsAnnotation(value, type) {
  if (Array.isArray(value)) return value.some((entry) => containsAnnotation(entry, type));
  if (!value || typeof value !== "object") return false;
  if (value.type === type) return true;
  return Object.values(value).some((entry) => containsAnnotation(entry, type));
}

function validateReport(suite, reportPath) {
  if (!SUITES[suite]) fail("unknown-phase5-suite");
  if (!existsSync(reportPath)) fail("missing-json-report");
  let report;
  try {
    report = JSON.parse(readFileSync(reportPath, "utf8"));
  } catch {
    fail("invalid-json-report");
  }
  const names = ["expected", "skipped", "unexpected", "flaky"];
  const counts = Object.fromEntries(names.map((name) => [name, report?.stats?.[name]]));
  if (names.some((name) => !Number.isInteger(counts[name]) || counts[name] < 0)) fail("invalid-test-counts");
  const total = names.reduce((sum, name) => sum + counts[name], 0);
  const executed = counts.expected + counts.unexpected + counts.flaky;
  if (total === 0) fail("zero-tests");
  if (executed === 0) fail("all-tests-skipped");
  if (process.env.WEDIG_REQUIRE_SCHEDULER_PROOF === "1" && containsAnnotation(report, "scheduler-roundtrip-skipped")) {
    fail("scheduler-proof-skipped");
  }
  return { suite, total, executed, skipped: counts.skipped, failed: counts.unexpected };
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
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  fail("fixture-server-timeout");
}

function stopTree(child) {
  if (!child?.pid || child.exitCode !== null) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
  else {
    try { process.kill(-child.pid, "SIGKILL"); } catch { try { child.kill("SIGKILL"); } catch {} }
  }
}

async function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  stopTree(child);
  await Promise.race([
    new Promise((resolve) => child.once("exit", resolve)),
    new Promise((resolve) => setTimeout(resolve, 5_000)),
  ]);
  if (child.exitCode === null) fail("fixture-server-cleanup-timeout");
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
  const specPath = path.join(root, definition.spec);
  if (!existsSync(specPath)) fail("missing-phase5-spec");
  mkdirSync(testRoot, { recursive: true });
  const paths = pathsFor(suite);
  mkdirSync(paths.artifactPath, { recursive: true });
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const env = {
    ...process.env,
    CI: "1",
    NEXT_DIST_DIR: path.relative(root, paths.distPath).split(path.sep).join("/"),
    OPENCOLLAB_TEST_AUTH: "1",
    OPENCOLLAB_TEST_RUN_ID: paths.runId,
    OPENCOLLAB_DB_PATH: paths.databasePath,
    OPENCOLLAB_ARTIFACT_DIR: paths.artifactPath,
    PLAYWRIGHT_BASE_URL: origin,
    PLAYWRIGHT_JSON_OUTPUT_FILE: paths.reportPath,
  };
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
    await waitForServer(origin, server);
    const cli = path.join(root, "node_modules", "@playwright", "test", "cli.js");
    const args = [cli, "test", definition.spec, "--workers=1", `--output=${path.relative(root, paths.outputPath).split(path.sep).join("/")}`];
    if (definition.grep) args.push("--grep", definition.grep);
    args.push(...extraArgs, "--reporter=line,json");
    const result = spawnSync(process.execPath, args, { cwd: root, env, stdio: "inherit", timeout: 600_000 });
    const summary = validateReport(suite, paths.reportPath);
    if (result.status !== 0 || summary.failed !== 0) fail("phase5-suite-failed");
    process.stdout.write(`${JSON.stringify(summary)}\n`);
  } finally {
    await stopChild(server);
    restoreMetadata(metadata);
    for (const target of [paths.databasePath, `${paths.databasePath}-wal`, `${paths.databasePath}-shm`, paths.artifactPath, paths.distPath]) {
      assertInsideTestRoot(target);
      rmSync(target, { recursive: true, force: true });
    }
  }
}

async function main() {
  const [command, suite, ...args] = process.argv.slice(2);
  if (command === "validate-report") {
    process.stdout.write(`${JSON.stringify(validateReport(suite, path.resolve(args[0] || "")))}\n`);
    return;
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

module.exports = { GROUPS, SUITES, pathsFor, validateReport };
