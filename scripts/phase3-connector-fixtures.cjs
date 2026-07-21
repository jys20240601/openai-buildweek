const { existsSync, mkdirSync, rmSync } = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { prepareLegacyDatabase } = require("./phase1-db-fixtures.cjs");

const root = path.resolve(__dirname, "..");
const testRoot = path.resolve(root, "test-results");
// Every Phase 3 suite gets its own database, artifact directory, output directory, and argv log.
// Sharing any of them would let one suite's fixture state decide another suite's result.
const SUITES = ["connector", "identity", "consent", "contract", "speech", "ui", "backstop"];
// The fake CLI is a .mjs, so a consumer resolving this variable spawns it through process.execPath.
// Production connector runs never set WEDIG_CODEX_EXECUTABLE and keep the doctor-resolved binary.
const fakeCodexPath = path.resolve(root, "scripts", "phase3-fake-codex.mjs");

function assertTestPath(target) {
  if (target !== testRoot && !target.startsWith(`${testRoot}${path.sep}`)) {
    throw new Error(`Refusing fixture operation outside test-results: ${target}`);
  }
}

function suitePaths(suite) {
  if (!SUITES.includes(suite)) {
    throw new Error(`Unknown Phase 3 suite: ${suite}. Expected one of ${SUITES.join(", ")}`);
  }
  const runId = `phase3-${suite}`;
  const paths = {
    suite,
    runId,
    spec: path.resolve(root, "tests", `phase3-${suite}.spec.ts`),
    databasePath: path.resolve(testRoot, `classroom-e2e-${runId}.db`),
    artifactPath: path.resolve(testRoot, `classroom-artifacts-${runId}`),
    outputPath: path.resolve(testRoot, `playwright-${runId}`),
    argvLogPath: path.resolve(testRoot, `${runId}-codex-argv.log`),
    alphaArgvLogPath: path.resolve(testRoot, `${runId}-alpha-codex-argv.log`),
    betaArgvLogPath: path.resolve(testRoot, `${runId}-beta-codex-argv.log`),
  };
  for (const target of [paths.databasePath, paths.artifactPath, paths.outputPath, paths.argvLogPath, paths.alphaArgvLogPath, paths.betaArgvLogPath]) {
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
  clean(paths.artifactPath);
  clean(paths.argvLogPath);
  clean(paths.alphaArgvLogPath);
  clean(paths.betaArgvLogPath);
  return { ...paths, ...prepareLegacyDatabase(paths.databasePath) };
}

function runTests(suite, extraArgs) {
  const paths = prepare(suite);
  // Fail loudly on a suite whose spec a later plan has not written yet. A silent skip here would
  // report green for requirements that nothing actually exercises.
  if (!existsSync(paths.spec)) {
    console.error(`Missing Phase 3 spec for suite "${suite}": ${paths.spec}`);
    console.error("The plan that owns this suite has not landed its spec file yet.");
    process.exitCode = 2;
    return;
  }
  const npmCli = process.env.npm_execpath || path.resolve(root, "node_modules", "npm", "bin", "npm-cli.js");
  const build = spawnSync(process.execPath, [npmCli, "run", "build"], { cwd: root, env: { ...process.env, NEXT_DIST_DIR: ".next-test" }, stdio: "inherit" });
  if (build.status !== 0) {
    if (build.error) console.error(build.error);
    process.exitCode = build.status ?? 1;
    return;
  }
  const cli = path.resolve(root, "node_modules", "@playwright", "test", "cli.js");
  const result = spawnSync(process.execPath, [cli, "test", path.relative(root, paths.spec).split(path.sep).join("/"), "--workers=1", `--output=${path.relative(root, paths.outputPath).split(path.sep).join("/")}`, ...extraArgs], {
    cwd: root,
    env: {
      ...process.env,
      CI: "1",
      NEXT_DIST_DIR: ".next-test",
      OPENCOLLAB_TEST_RUN_ID: paths.runId,
      WEDIG_CODEX_EXECUTABLE: fakeCodexPath,
      WEDIG_FAKE_CODEX_ARGV_LOG: paths.argvLogPath,
      WEDIG_FAKE_CODEX_ALPHA_ARGV_LOG: paths.alphaArgvLogPath,
      WEDIG_FAKE_CODEX_BETA_ARGV_LOG: paths.betaArgvLogPath,
    },
    stdio: "inherit",
  });
  process.exitCode = result.status ?? 1;
}

if (require.main === module) {
  const [command, suite, ...extraArgs] = process.argv.slice(2);
  if (command === "prepare" && suite) console.log(JSON.stringify(prepare(suite)));
  else if (command === "test" && suite) runTests(suite, extraArgs);
  else {
    console.error(`Usage: node scripts/phase3-connector-fixtures.cjs <prepare|test> <${SUITES.join("|")}> [playwright args]`);
    process.exitCode = 2;
  }
}

module.exports = { SUITES, fakeCodexPath, prepare, suitePaths, testRoot };
