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

function completeReport(provenance = dispatcherProvenance()) {
  const metadata = reportMetadata(provenance);
  const specFile = path.basename(provenance.spec);
  return {
    config: {
      argv: [process.execPath, "playwright-cli", "test", provenance.spec, "--project=chromium", "--workers=1", "--reporter=line,json"],
      configFile: provenance.configPath.replaceAll("\\", "/"),
      rootDir: provenance.rootDir.replaceAll("\\", "/"),
      metadata: { ...metadata, actualWorkers: 1 },
      projects: [{
        id: "chromium",
        name: "chromium",
        testDir: provenance.rootDir.replaceAll("\\", "/"),
        outputDir: provenance.outputPath.replaceAll("\\", "/"),
        metadata: { ...metadata, actualWorkers: 1 },
      }],
      version: provenance.playwrightVersion,
      webServer: null,
    },
    suites: [{
      title: specFile,
      file: specFile,
      specs: [{
        title: "dispatcher provenance fixture",
        file: specFile,
        ok: true,
        tests: [{
          expectedStatus: "passed",
          projectId: "chromium",
          projectName: "chromium",
          status: "expected",
          annotations: [],
          results: [{ status: "passed", retry: 0 }],
        }],
      }],
    }],
    errors: [],
    stats: { expected: 1, skipped: 0, unexpected: 0, flaky: 0 },
  };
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

test("dispatcher rejects forged or partial Playwright provenance", () => {
  const provenance = dispatcherProvenance();
  const reportPath = path.join(fixtureRoot, "bound-report.json");
  const dispatcher = require(dispatcherPath);
  assert.equal(typeof dispatcher.validateReport, "function");
  const validate = (report) => {
    writeJson(reportPath, report);
    return dispatcher.validateReport("readiness", reportPath, provenance);
  };
  assert.deepEqual(validate(completeReport(provenance)), {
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
    assert.throws(() => validate({ ...completeReport(provenance), stats }));
  }

  const partial = completeReport(provenance);
  partial.stats.expected = 2;
  assert.throws(() => validate(partial), /report-test-count-mismatch/);

  const empty = completeReport(provenance);
  empty.suites = [];
  assert.throws(() => validate(empty), /missing-report-spec/);

  const wrongSpec = completeReport(provenance);
  wrongSpec.suites[0].file = "standalone.spec.ts";
  assert.throws(() => validate(wrongSpec), /report-spec-mismatch/);

  const wrongProject = completeReport(provenance);
  wrongProject.config.projects[0].name = "firefox";
  assert.throws(() => validate(wrongProject), /report-project-mismatch/);

  const forged = completeReport(provenance);
  forged.config.metadata.server.buildId = "forged-build";
  assert.throws(() => validate(forged), /report-provenance-mismatch/);
});

test("controller requires authenticated CI, strict task proof, resumable final freeze, and public artifact SHA", () => {
  assert.equal(existsSync(controllerPath), true, "PHASE5_RED_RELEASE_CONTROLLER_MISSING");
  const standaloneEnv = { ...process.env };
  delete standaloneEnv.NODE_TEST_CONTEXT;
  const safety = spawnSync(process.execPath, ["--test", safetyTestPath], {
    cwd: root,
    env: standaloneEnv,
    encoding: "utf8",
    timeout: 30_000,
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
  const workflow = readFileSync(path.join(root, ".github", "workflows", "ci.yml"), "utf8");
  for (const value of ["windows-latest", "22.23.1", "phase5-candidate/", "npm ci", "npm ls --all", "playwright install chromium", "npm run test:release", "wedig-scheduler-roundtrip.ps1", "WEDIG_REQUIRE_SCHEDULER_PROOF", "phase5-node22-evidence"])
    assert.ok(workflow.includes(value), `missing CI contract: ${value}`);
  assert.equal(workflow.match(/node-version: 22\.23\.1/g)?.length, 2);
  assert.equal(workflow.match(/Verify exact Node runtime/g)?.length, 2);
  assert.match(workflow, /WEDIG_EXACT_NODE_VERSION: v22\.23\.1/);
  for (const metadata of ["workflowPath", "eventName", "branch", "headSha", "runId", "runAttempt", "artifactExpiresAt", "completedAt"])
    assert.ok(workflow.includes(metadata), `missing API-verifiable run metadata: ${metadata}`);
  const source = readFileSync(controllerPath, "utf8");
  for (const value of ["prepare", "ingest-ci-evidence", "verify-ci-evidence", "verify-candidate", "record-evidence-commit", "capture-task-proof", "freeze", "verify-frozen", "public-smoke", "validate-candidate", "frozenManifestSha256", "SettingsPath", "--trace-file", "--footage-file"])
    assert.ok(source.includes(value), `missing controller contract: ${value}`);
});
