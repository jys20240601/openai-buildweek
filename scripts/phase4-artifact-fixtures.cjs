const { existsSync, mkdirSync, readFileSync, rmSync } = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { prepareLegacyDatabase } = require("./phase1-db-fixtures.cjs");

const root = path.resolve(__dirname, "..");
const testRoot = path.resolve(root, "test-results");
const SUITES = ["schema", "artifacts", "review", "causal", "ui", "results", "backstop"];

function assertTestPath(target) {
  if (target !== testRoot && !target.startsWith(`${testRoot}${path.sep}`)) {
    throw new Error(`Refusing fixture operation outside test-results: ${target}`);
  }
}

function suitePaths(suite) {
  if (!SUITES.includes(suite)) {
    throw new Error(`Unknown Phase 4 suite: ${suite}. Expected one of ${SUITES.join(", ")}`);
  }
  const runId = `phase4-${suite}`;
  const paths = {
    suite,
    runId,
    spec: path.resolve(root, "tests", `phase4-${suite}.spec.ts`),
    databasePath: path.resolve(testRoot, `classroom-e2e-${runId}.db`),
    artifactPath: path.resolve(testRoot, `classroom-artifacts-${runId}`),
    outputPath: path.resolve(testRoot, `playwright-${runId}`),
    reportPath: path.resolve(testRoot, `playwright-${runId}-report.json`),
    distPath: path.resolve(testRoot, `next-${runId}`),
  };
  for (const target of [paths.databasePath, paths.artifactPath, paths.outputPath, paths.reportPath, paths.distPath]) {
    assertTestPath(target);
  }
  return paths;
}

function clean(target) {
  assertTestPath(target);
  if (existsSync(target)) rmSync(target, { recursive: true, force: true });
}

function prepare(suite) {
  const paths = suitePaths(suite);
  mkdirSync(testRoot, { recursive: true });
  for (const target of [paths.databasePath, `${paths.databasePath}-wal`, `${paths.databasePath}-shm`, paths.artifactPath, paths.outputPath, paths.reportPath, paths.distPath]) {
    clean(target);
  }
  mkdirSync(paths.artifactPath, { recursive: true });
  return { ...paths, ...prepareLegacyDatabase(paths.databasePath) };
}

function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((error) => error ? reject(error) : resolvePort(port));
    });
  });
}

async function waitForServer(baseURL, child) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Phase 4 fixture server exited with ${child.exitCode}`);
    try {
      const response = await fetch(baseURL, { redirect: "manual" });
      if (response.status > 0) return;
    } catch {}
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  }
  throw new Error(`Timed out waiting for ${baseURL}`);
}

function signalServerTree(child, signal = "SIGTERM") {
  if (!child.pid || child.exitCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {}
  }
}

async function stopServer(child) {
  if (child.exitCode !== null) return;
  signalServerTree(child);
  await Promise.race([
    new Promise((resolveExit) => child.once("exit", resolveExit)),
    new Promise((resolveWait) => setTimeout(resolveWait, 5_000)),
  ]);
  if (child.exitCode === null) {
    signalServerTree(child, "SIGKILL");
    await Promise.race([
      new Promise((resolveExit) => child.once("exit", resolveExit)),
      new Promise((resolveWait) => setTimeout(resolveWait, 2_000)),
    ]);
  }
}

function installServerCleanup(child) {
  const onExit = () => signalServerTree(child, "SIGKILL");
  const onInterrupt = () => {
    onExit();
    process.exit(130);
  };
  const onTerminate = () => {
    onExit();
    process.exit(143);
  };
  process.once("exit", onExit);
  process.once("SIGINT", onInterrupt);
  process.once("SIGTERM", onTerminate);
  return () => {
    process.removeListener("exit", onExit);
    process.removeListener("SIGINT", onInterrupt);
    process.removeListener("SIGTERM", onTerminate);
  };
}

function assertExecutedTests(paths) {
  if (!existsSync(paths.reportPath)) {
    throw new Error(`Phase 4 suite "${paths.suite}" did not produce a Playwright JSON report`);
  }
  let report;
  try {
    report = JSON.parse(readFileSync(paths.reportPath, "utf8"));
  } catch (error) {
    throw new Error(`Phase 4 suite "${paths.suite}" produced an invalid Playwright JSON report: ${error.message}`);
  }
  const names = ["expected", "skipped", "unexpected", "flaky"];
  const counts = Object.fromEntries(names.map((name) => [name, report?.stats?.[name]]));
  if (names.some((name) => !Number.isInteger(counts[name]) || counts[name] < 0)) {
    throw new Error(`Phase 4 suite "${paths.suite}" report is missing valid test counts`);
  }
  const total = names.reduce((sum, name) => sum + counts[name], 0);
  const executed = counts.expected + counts.unexpected + counts.flaky;
  if (total === 0) throw new Error(`Phase 4 suite "${paths.suite}" discovered zero tests`);
  if (executed === 0) throw new Error(`Phase 4 suite "${paths.suite}" skipped all ${total} discovered tests`);
  console.log(`Phase 4 ${paths.suite}: ${executed} executed, ${counts.skipped} skipped`);
}

async function runTests(suite, extraArgs) {
  const paths = prepare(suite);
  if (!existsSync(paths.spec)) {
    console.error(`Missing Phase 4 spec for suite "${suite}": ${paths.spec}`);
    process.exitCode = 2;
    return;
  }
  const port = await freePort();
  const baseURL = `http://127.0.0.1:${port}`;
  const distDir = path.relative(root, paths.distPath).split(path.sep).join("/");
  const env = {
    ...process.env,
    CI: "1",
    NEXT_DIST_DIR: distDir,
    OPENCOLLAB_TEST_AUTH: "1",
    OPENCOLLAB_TEST_RUN_ID: paths.runId,
    OPENCOLLAB_DB_PATH: paths.databasePath,
    OPENCOLLAB_ARTIFACT_DIR: paths.artifactPath,
    PLAYWRIGHT_BASE_URL: baseURL,
    PLAYWRIGHT_JSON_OUTPUT_FILE: paths.reportPath,
  };
  const npmCli = process.env.npm_execpath || path.resolve(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
  const build = spawnSync(process.execPath, [npmCli, "run", "build"], { cwd: root, env, stdio: "inherit" });
  if (build.status !== 0) {
    if (build.error) console.error(build.error);
    process.exitCode = build.status ?? 1;
    return;
  }
  const nextCli = path.resolve(root, "node_modules", "next", "dist", "bin", "next");
  const server = spawn(process.execPath, [nextCli, "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: root,
    env,
    stdio: ["ignore", "inherit", "inherit"],
    detached: process.platform !== "win32",
  });
  const removeServerCleanup = installServerCleanup(server);
  try {
    await waitForServer(baseURL, server);
    const cli = path.resolve(root, "node_modules", "@playwright", "test", "cli.js");
    const result = spawnSync(process.execPath, [cli, "test", path.relative(root, paths.spec).split(path.sep).join("/"), "--workers=1", `--output=${path.relative(root, paths.outputPath).split(path.sep).join("/")}`, ...extraArgs, "--reporter=line,json"], {
      cwd: root,
      env,
      stdio: "inherit",
    });
    if (result.error) console.error(result.error);
    let status = result.status ?? 1;
    try {
      assertExecutedTests(paths);
    } catch (error) {
      console.error(error);
      status = 1;
    }
    process.exitCode = status;
  } finally {
    await stopServer(server);
    removeServerCleanup();
  }
}

if (require.main === module) {
  const [command, suite, ...extraArgs] = process.argv.slice(2);
  if (command === "prepare" && suite) console.log(JSON.stringify(prepare(suite)));
  else if (command === "test" && suite) runTests(suite, extraArgs).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
  else {
    console.error(`Usage: node scripts/phase4-artifact-fixtures.cjs <prepare|test> <${SUITES.join("|")}> [playwright args]`);
    process.exitCode = 2;
  }
}

module.exports = { SUITES, prepare, suitePaths, testRoot };
