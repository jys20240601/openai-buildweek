import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHmac } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const controllerPath = path.join(root, "scripts", "phase5-release.mjs");
const dispatcherPath = path.join(root, "scripts", "phase5-ops-fixtures.cjs");
const safetyTestPath = path.join(root, "tests", "phase5-release-safety.test.mjs");
const fixtureRoot = path.join(root, "test-results", `phase5-release-core-${process.pid}`);
const require = createRequire(import.meta.url);

function dispatcherProvenance() {
  return {
    schemaVersion: 1,
    runId: "phase5-readiness-dispatcher-contract",
    suite: "readiness",
    spec: "tests/phase5-readiness.spec.ts",
    grep: null,
    grepInvert: null,
    origin: "http://127.0.0.1:49152",
    nodeVersion: process.version,
    playwrightVersion: "1.61.1",
    browser: { name: "chromium", version: "140.0.7339.16" },
    server: { service: "wedig", schemaVersion: 14, buildId: "phase5-dispatcher-build" },
    configPath: path.join(fixtureRoot, "phase5-playwright.config.ts"),
    rootDir: path.join(root, "tests"),
    outputPath: path.join(fixtureRoot, "playwright-output"),
    secret: "dispatcher-private-proof-secret-x",
  };
}

function reportMetadata(provenance) {
  const { configPath, rootDir, outputPath, secret, ...sourceFacts } = provenance;
  void configPath;
  void rootDir;
  void outputPath;
  const publicFacts = JSON.parse(JSON.stringify(sourceFacts));
  return {
    ...publicFacts,
    proof: createHmac("sha256", secret).update(JSON.stringify(publicFacts)).digest("hex"),
  };
}

function completeReport(provenance = dispatcherProvenance(), entries = [{
  specId: "phase5-readiness-spec-01",
  file: "phase5-readiness.spec.ts",
  line: 203,
  title: "dispatcher provenance fixture",
  project: "chromium",
}]) {
  const metadata = reportMetadata(provenance);
  const specFile = path.basename(provenance.spec);
  return {
    config: {
      argv: [process.execPath, "playwright-cli", "test", provenance.spec, "--project=chromium", "--workers=1", "--reporter=line,json"],
      configFile: provenance.configPath.replaceAll("\\", "/"),
      rootDir: provenance.rootDir.replaceAll("\\", "/"),
      workers: 1,
      forbidOnly: true,
      grep: {},
      grepInvert: null,
      maxFailures: 0,
      shard: null,
      reporter: [["line"], ["json"]],
      metadata: { ...metadata, actualWorkers: 1 },
      projects: [{
        id: "chromium",
        name: "chromium",
        testDir: provenance.rootDir.replaceAll("\\", "/"),
        outputDir: provenance.outputPath.replaceAll("\\", "/"),
        retries: 0,
        repeatEach: 1,
        metadata: { ...metadata, actualWorkers: 1 },
      }],
      version: provenance.playwrightVersion,
      webServer: null,
    },
    suites: [{
      title: specFile,
      file: specFile,
      specs: entries.map((entry) => ({
        id: entry.specId,
        title: entry.title,
        file: entry.file,
        line: entry.line,
        ok: true,
        tests: [{
          expectedStatus: "passed",
          projectId: entry.project,
          projectName: entry.project,
          status: "expected",
          annotations: [],
          results: [{ status: "passed", retry: 0 }],
        }],
      })),
    }],
    errors: [],
    stats: { expected: entries.length, skipped: 0, unexpected: 0, flaky: 0 },
  };
}

function readinessInventory(count = 5) {
  return Array.from({ length: count }, (_, index) => ({
    specId: `phase5-readiness-spec-${String(index + 1).padStart(2, "0")}`,
    file: "phase5-readiness.spec.ts",
    line: 203 + index * 100,
    title: `readiness contract ${index + 1}`,
    project: "chromium",
  }));
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function run(executable, args, cwd = root) {
  return spawnSync(executable, args, { cwd, env: process.env, encoding: "utf8", timeout: 30_000 });
}

function writeJson(target, value) {
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

before(() => mkdirSync(fixtureRoot, { recursive: true }));
after(() => rmSync(fixtureRoot, { recursive: true, force: true }));

test("dispatcher rejects standalone reports and requires exact zero-failure counts", () => {
  assert.equal(existsSync(dispatcherPath), true, "PHASE5_RED_DISPATCHER_MISSING");
  const report = path.join(fixtureRoot, "report.json");
  const validate = () => run(process.execPath, [dispatcherPath, "validate-report", "readiness", report]);
  assert.notEqual(validate().status, 0);
  writeJson(report, completeReport());
  assert.notEqual(validate().status, 0, "standalone report validation must remain unavailable");
});

test("dispatcher isolates release and readiness files from prepared workspace evidence", () => {
  const dispatcher = require(dispatcherPath);
  const paths = dispatcher.pathsFor("onboarding");
  for (const target of [paths.releaseManifestPath, paths.readinessPath]) {
    const relative = path.relative(path.join(root, "test-results"), target);
    assert.equal(path.isAbsolute(target), true);
    assert.equal(relative.startsWith("..") || path.isAbsolute(relative), false);
  }
  assert.notEqual(paths.releaseManifestPath, path.join(root, "release", "wedig-release.json"));
  assert.notEqual(paths.readinessPath, path.join(root, ".data", "wedig-readiness.json"));
  const source = {
    WEDIG_RELEASE_MANIFEST_PATH: path.join(root, "release", "wedig-release.json"),
    WEDIG_READINESS_PATH: path.join(root, ".data", "wedig-readiness.json"),
    SENTINEL: "preserved",
  };
  const environment = dispatcher.fixtureEnvironment(paths, "http://127.0.0.1:49152", source);
  assert.equal(environment.WEDIG_RELEASE_MANIFEST_PATH, paths.releaseManifestPath);
  assert.equal(environment.WEDIG_READINESS_PATH, paths.readinessPath);
  assert.equal(environment.SENTINEL, "preserved");
  assert.equal(source.WEDIG_RELEASE_MANIFEST_PATH, path.join(root, "release", "wedig-release.json"));
  assert.equal(source.WEDIG_READINESS_PATH, path.join(root, ".data", "wedig-readiness.json"));
});

test("dispatcher rejects forged or partial Playwright provenance", () => {
  const provenance = dispatcherProvenance();
  const reportPath = path.join(fixtureRoot, "bound-report.json");
  const dispatcher = require(dispatcherPath);
  assert.equal(typeof dispatcher.validateReport, "function");
  const one = readinessInventory(1);
  const validate = (report, inventory = one) => {
    writeJson(reportPath, report);
    return dispatcher.validateReport("readiness", reportPath, provenance, inventory);
  };
  assert.deepEqual(validate(completeReport(provenance, one)), {
    suite: "readiness",
    expected: 1,
    skipped: 0,
    unexpected: 0,
    flaky: 0,
  });

  for (const stats of [
    { expected: 0, skipped: 0, unexpected: 0, flaky: 0 },
    { expected: 1, skipped: 1, unexpected: 0, flaky: 0 },
    { expected: 1, skipped: 0, unexpected: 1, flaky: 0 },
    { expected: 1, skipped: 0, unexpected: 0, flaky: 1 },
  ]) {
    assert.throws(() => validate({ ...completeReport(provenance, one), stats }));
  }

  const fullInventory = readinessInventory(5);
  const partial = completeReport(provenance, [fullInventory[0]]);
  assert.throws(() => validate(partial, fullInventory), /report-inventory-mismatch/);

  const duplicateInventory = readinessInventory(2);
  const duplicate = completeReport(provenance, [duplicateInventory[0], duplicateInventory[0]]);
  assert.throws(() => validate(duplicate, duplicateInventory), /duplicate-report-test/);

  const empty = completeReport(provenance, one);
  empty.suites = [];
  assert.throws(() => validate(empty), /missing-report-spec/);

  const wrongSpec = completeReport(provenance, one);
  wrongSpec.suites[0].file = "standalone.spec.ts";
  assert.throws(() => validate(wrongSpec), /report-spec-mismatch/);

  const wrongProject = completeReport(provenance, one);
  wrongProject.config.projects[0].name = "firefox";
  assert.throws(() => validate(wrongProject), /report-project-mismatch/);

  const copiedMetadataForgery = completeReport(provenance, [{ ...one[0], specId: "forged-current-run-spec" }]);
  assert.throws(() => validate(copiedMetadataForgery, one), /report-inventory-mismatch/);

  const baseline = completeReport(provenance, one);
  const drifts = [
    (report) => { report.config.workers = 99; },
    (report) => { report.config.forbidOnly = false; },
    (report) => { report.config.grep = { source: "forged" }; },
    (report) => { report.config.grepInvert = {}; },
    (report) => { report.config.projects[0].retries = 9; },
    (report) => { report.config.shard = { current: 1, total: 2 }; },
    (report) => { report.config.projects[0].repeatEach = 2; },
    (report) => { report.config.maxFailures = 1; },
    (report) => { report.config.reporter = [["dot"], ["json"]]; },
  ];
  for (const drift of drifts) {
    const report = clone(baseline);
    drift(report);
    assert.throws(() => validate(report), /report-config-mismatch/);
  }
});

test("dispatcher cleanup attempts stop restore and every removal before failing", async () => {
  const dispatcher = require(dispatcherPath);
  assert.equal(typeof dispatcher.settleCleanup, "function", "PHASE5_RED_CLEANUP_SETTLEMENT_MISSING");
  const attempts = [];
  await assert.rejects(dispatcher.settleCleanup([
    { label: "stop", run: async () => { attempts.push("stop"); throw new Error("stop-failed"); } },
    { label: "restore", run: () => { attempts.push("restore"); throw new Error("restore-failed"); } },
    { label: "remove-a", run: () => { attempts.push("remove-a"); throw new Error("remove-a-failed"); } },
    { label: "remove-b", run: () => { attempts.push("remove-b"); } },
  ]), /phase5-cleanup-failed.*stop.*restore.*remove-a/);
  assert.deepEqual(attempts, ["stop", "restore", "remove-a", "remove-b"]);
});

test("dispatcher accepts a child terminated by signal as fully stopped", async () => {
  const dispatcher = require(dispatcherPath);
  assert.equal(typeof dispatcher.childExited, "function", "PHASE5_RED_SIGNAL_EXIT_MISSING");
  assert.equal(dispatcher.childExited({ exitCode: null, signalCode: "SIGKILL" }), true);
  assert.equal(dispatcher.childExited({ exitCode: 0, signalCode: null }), true);
  assert.equal(dispatcher.childExited({ exitCode: null, signalCode: null }), false);
});

test("dispatcher keeps Playwright report metadata independent of CI provider decoration", () => {
  const dispatcher = require(dispatcherPath);
  assert.equal(typeof dispatcher.playwrightEnvironment, "function", "PHASE5_RED_CI_METADATA_ISOLATION_MISSING");
  const source = {
    CI: "1",
    GITHUB_ACTIONS: "true",
    GITLAB_CI: "true",
    JENKINS_URL: "https://jenkins.invalid",
    BUILD_URL: "https://jenkins.invalid/build/1",
    GITHUB_SHA: "abc123",
    KEEP: "value",
  };
  const isolated = dispatcher.playwrightEnvironment(source);
  assert.equal(isolated.CI, "1");
  assert.equal(isolated.GITHUB_SHA, "abc123");
  assert.equal(isolated.KEEP, "value");
  for (const key of ["GITHUB_ACTIONS", "GITLAB_CI", "JENKINS_URL", "BUILD_URL"])
    assert.equal(isolated[key], undefined);
  assert.equal(source.GITHUB_ACTIONS, "true", "source environment was mutated");
});

test("controller requires authenticated CI, strict task proof, resumable final freeze, and public artifact SHA", () => {
  assert.equal(existsSync(controllerPath), true, "PHASE5_RED_RELEASE_CONTROLLER_MISSING");
  const standaloneEnv = { ...process.env };
  delete standaloneEnv.NODE_TEST_CONTEXT;
  const safety = spawnSync(process.execPath, ["--test", safetyTestPath], {
    cwd: root,
    env: standaloneEnv,
    encoding: "utf8",
    timeout: 180_000,
  });
  assert.equal(safety.status, 0, safety.stderr || safety.stdout);
  for (const contract of [
    "authenticated CI ingest downloads one exact nonexpired Windows artifact",
    "evidenceCommit rejects every descendant source path",
    "real validator stages and resumes freeze, verifies task identity, and public-smokes representative SHA",
  ]) assert.match(safety.stdout, new RegExp(contract));
});

test("package graph and candidate-only Windows CI contain every release blocker", () => {
  const scripts = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).scripts;
  for (const name of ["test:phase5-ops", "test:phase5-ui", "test:phase5-load", "test:phase5"]) assert.match(scripts[name] ?? "", /&&|phase5-ops-fixtures/);
  assert.ok(scripts["test:release"].indexOf("test:phase5") < scripts["test:release"].indexOf("test:regression"));
  assert.match(scripts["test:phase1"] ?? "", /--workers=1(?:\s|$)/, "PHASE5_RED_WINDOWS_BROWSER_CONCURRENCY_UNBOUNDED");
  const workflow = readFileSync(path.join(root, ".github", "workflows", "ci.yml"), "utf8");
  for (const value of ["windows-latest", "22.23.1", "phase5-candidate/", "npm ci", "npm ls --all", "playwright install chromium", "npm run test:release", "wedig-scheduler-roundtrip.ps1", "WEDIG_REQUIRE_SCHEDULER_PROOF", "phase5-node22-evidence"])
    assert.ok(workflow.includes(value), `missing CI contract: ${value}`);
  assert.equal(workflow.match(/node-version: 22\.23\.1/g)?.length, 2);
  assert.equal(workflow.match(/Verify exact Node runtime/g)?.length, 2);
  assert.match(workflow, /WEDIG_EXACT_NODE_VERSION: v22\.23\.1/);
  assert.match(workflow, /^\s{2}CI: "1"$/m, "PHASE5_RED_CI_MODE_NOT_EXPLICIT");
  assert.doesNotMatch(
    workflow,
    /\$LASTEXITCODE\s+-ne\s+0\s+-or\s+\$proof\.status/,
    "PowerShell script success is rejected when the caller has no native LASTEXITCODE",
  );
  for (const metadata of ["workflowPath", "eventName", "branch", "headSha", "runId", "runAttempt", "completedAt"])
    assert.ok(workflow.includes(metadata), `missing API-verifiable run metadata: ${metadata}`);
  const source = readFileSync(controllerPath, "utf8");
  assert.equal(workflow.includes("artifactExpiresAt"), false, "raw CI receipt self-asserts artifact expiry");
  for (const metadata of ["artifactId", "artifactExpiresAt", "artifact.expires_at", "actions/artifacts/"])
    assert.ok(source.includes(metadata), `missing canonical artifact API metadata: ${metadata}`);
  for (const value of ["prepare", "ingest-ci-evidence", "verify-ci-evidence", "verify-candidate", "record-evidence-commit", "capture-task-proof", "freeze", "verify-frozen", "public-smoke", "validate-candidate", "frozenManifestSha256", "SettingsPath", "--trace-file", "--footage-file"])
    assert.ok(source.includes(value), `missing controller contract: ${value}`);
});
