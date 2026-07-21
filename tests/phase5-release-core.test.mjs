import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const controllerPath = path.join(root, "scripts", "phase5-release.mjs");
const dispatcherPath = path.join(root, "scripts", "phase5-ops-fixtures.cjs");
const fixtureRoot = path.join(root, "test-results", `phase5-release-core-${process.pid}`);
const evidenceRelative = ".planning/phases/05-durable-deployment-onboarding-and-release-freeze/05-CI-EVIDENCE.json";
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

function git(cwd, ...args) {
  const result = run("git", args, cwd);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}

function controller(cwd, command, ...args) {
  return run(process.execPath, [controllerPath, command, ...args], cwd);
}

function writeJson(target, value) {
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function initRepository() {
  const cwd = path.join(fixtureRoot, randomUUID());
  mkdirSync(path.join(cwd, "scripts"), { recursive: true });
  copyFileSync(controllerPath, path.join(cwd, "scripts", "phase5-release.mjs"));
  for (const name of ["phase5-ops-fixtures.cjs", "classroom-status.ps1", "wedig-production-task.ps1", "phase5-external-uat.mjs", "wedig-scheduler-roundtrip.ps1", "phase5-backup-restore.mjs", "phase5-trace-export.mjs", "phase5-load.mjs"])
    writeFileSync(path.join(cwd, "scripts", name), `fixture ${name}\n`, "utf8");
  writeFileSync(path.join(cwd, "scripts", "phase5-external-uat.mjs"), "if (process.argv[2] !== 'validate-candidate') process.exitCode = 1;\n", "utf8");
  writeJson(path.join(cwd, "package.json"), { name: "fixture", version: "1.0.0" });
  mkdirSync(path.join(cwd, ".github", "workflows"), { recursive: true });
  writeFileSync(path.join(cwd, ".github", "workflows", "ci.yml"), "name: CI\n", "utf8");
  git(cwd, "init", "--initial-branch=worktree-agent-phase5-fixture");
  git(cwd, "config", "user.email", "phase5@example.invalid");
  git(cwd, "config", "user.name", "Phase 5 Fixture");
  git(cwd, "add", ".github/workflows/ci.yml", "package.json", "scripts");
  git(cwd, "commit", "-m", "fixture source");
  return cwd;
}

function evidence(sourceCommit, overrides = {}) {
  return {
    schemaVersion: 1,
    artifactName: "phase5-node22-evidence",
    workflowPath: ".github/workflows/ci.yml",
    eventName: "push",
    branch: `phase5-candidate/${sourceCommit.slice(0, 12)}`,
    headSha: sourceCommit,
    runId: 123456,
    runAttempt: 1,
    conclusion: "success",
    artifactExpiresAt: "2099-07-29T00:30:00.000Z",
    runner: { os: "Windows", architecture: "X64" },
    nodeVersion: "v22.23.1",
    steps: { npmCi: "passed", dependencyTree: "passed", chromiumInstall: "passed", testRelease: "passed", schedulerRoundTrip: "passed" },
    completedAt: "2026-07-22T00:30:00.000Z",
    ...overrides,
  };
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

test("controller separates source/evidence commits and requires exact Windows Node 22 proof", () => {
  assert.equal(existsSync(controllerPath), true, "PHASE5_RED_RELEASE_CONTROLLER_MISSING");
  const cwd = initRepository();
  const sourceCommit = git(cwd, "rev-parse", "HEAD");
  const prepare = controller(cwd, "prepare", "--source-commit", "HEAD", "--release-id", `wedig-${sourceCommit.slice(0, 12)}`, "--build-id", "phase5-build-01", "--app-version", "1.0.0", "--connector-version", "1.0.0", "--node-version", "22.23.1", "--codex-version", "0.144.6", "--model-policy-version", "codex-room-policy-v1", "--schema-version", "14", "--rubric-version", "buildweek-evidence-v1", "--created-at", "2026-07-22T00:00:00.000Z");
  assert.equal(prepare.status, 0, prepare.stderr || prepare.stdout);
  const manifestPath = path.join(cwd, "release", "wedig-release.json");
  const bytes = readFileSync(manifestPath, "utf8"), manifest = JSON.parse(bytes);
  assert.deepEqual({ sourceCommit: manifest.sourceCommit, frozen: manifest.frozen, frozenAt: manifest.frozenAt }, { sourceCommit, frozen: false, frozenAt: null });
  assert.equal(readFileSync(`${manifestPath}.sha256`, "utf8").trim(), createHash("sha256").update(bytes).digest("hex"));
  assert.equal(controller(cwd, "verify-candidate").status, 0);
  mkdirSync(path.join(cwd, "src"));
  writeFileSync(path.join(cwd, "src", "dirty.ts"), "dirty\n");
  const dirty = controller(cwd, "verify-candidate");
  assert.notEqual(dirty.status, 0);
  assert.match(dirty.stderr, /dirty-source/);
  rmSync(path.join(cwd, "src"), { recursive: true, force: true });

  const download = path.join(cwd, "download"), input = path.join(download, "phase5-node22-evidence.json");
  writeJson(input, evidence(sourceCommit));
  const ingest = controller(cwd, "ingest-ci-evidence", "--download-dir", download, "--source-commit", sourceCommit, "--branch", `phase5-candidate/${sourceCommit.slice(0, 12)}`, "--run-id", "123456", "--run-attempt", "1");
  assert.equal(ingest.status, 0, ingest.stderr || ingest.stdout);
  const fixed = path.join(cwd, evidenceRelative);
  assert.equal(controller(cwd, "verify-ci-evidence", "--source-commit", sourceCommit, "--input", fixed).status, 0);
  const bad = path.join(cwd, "bad.json");
  writeJson(bad, evidence(sourceCommit, { runner: { os: "Linux", architecture: "X64" } }));
  assert.notEqual(controller(cwd, "verify-ci-evidence", "--source-commit", sourceCommit, "--input", bad).status, 0);
  rmSync(download, { recursive: true, force: true });
  rmSync(bad, { force: true });

  git(cwd, "add", "-f", "release/wedig-release.json", "release/wedig-release.json.sha256", evidenceRelative);
  git(cwd, "commit", "-m", "fixture evidence");
  const evidenceCommit = git(cwd, "rev-parse", "HEAD");
  const record = controller(cwd, "record-evidence-commit", "--evidence-commit", evidenceCommit);
  assert.equal(record.status, 0, record.stderr || record.stdout);
  assert.deepEqual(JSON.parse(record.stdout), { sourceCommit, evidenceCommit });

  const uat = path.join(cwd, evidenceRelative.replace("05-CI-EVIDENCE.json", "05-EXTERNAL-UAT.md"));
  writeJson(uat, {
    candidate: { manifestSha256: createHash("sha256").update(bytes).digest("hex"), frozenManifestSha256: null },
    timing: { endedAt: "2026-07-22T00:10:00.000Z", rebootEndedAt: "2026-07-22T00:20:00.000Z" },
  });
  const settings = path.join(fixtureRoot, `${randomUUID()}-settings.json`);
  const readiness = path.join(fixtureRoot, `${randomUUID()}-readiness.json`);
  writeJson(settings, { external: true });
  writeJson(readiness, {
    mode: "candidate",
    releaseId: manifest.releaseId,
    observedAt: new Date().toISOString(),
    ready: true,
    rows: ["application", "database", "artifactStorage", "connectorCompatibility", "publicOrigin"].map((key) => ({ key, state: "ready" })),
  });
  const freezeArgs = ["--input", uat, "--manifest-sha256", `${manifestPath}.sha256`, "--candidate-readiness", readiness, "--SettingsPath", settings, "--frozen-at"];
  const tooEarly = controller(cwd, "freeze", ...freezeArgs, "2026-07-22T00:15:00.000Z");
  assert.notEqual(tooEarly.status, 0);
  assert.match(tooEarly.stderr, /freeze-before-uat/);
  assert.equal(JSON.parse(readFileSync(manifestPath, "utf8")).frozen, false);
  assert.equal(JSON.parse(readFileSync(uat, "utf8")).candidate.frozenManifestSha256, null);
  const candidateReadiness = JSON.parse(readFileSync(readiness, "utf8"));
  writeJson(readiness, { ...candidateReadiness, mode: "frozen" });
  const wrongMode = controller(cwd, "freeze", ...freezeArgs, "2026-07-22T00:20:00.000Z");
  assert.notEqual(wrongMode.status, 0);
  assert.match(wrongMode.stderr, /candidate-readiness-invalid/);
  assert.equal(JSON.parse(readFileSync(manifestPath, "utf8")).frozen, false);
  writeJson(readiness, candidateReadiness);
  const frozen = controller(cwd, "freeze", ...freezeArgs, "2026-07-22T00:20:00.000Z");
  assert.equal(frozen.status, 0, frozen.stderr || frozen.stdout);
  assert.equal(JSON.parse(readFileSync(manifestPath, "utf8")).frozen, true);
  assert.match(JSON.parse(readFileSync(uat, "utf8")).candidate.frozenManifestSha256, /^[a-f0-9]{64}$/);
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
  for (const value of ["prepare", "ingest-ci-evidence", "verify-ci-evidence", "verify-candidate", "record-evidence-commit", "freeze", "verify-frozen", "public-smoke", "validate-candidate", "frozenManifestSha256", "SettingsPath"])
    assert.ok(source.includes(value), `missing controller contract: ${value}`);
});
