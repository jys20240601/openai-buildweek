import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHash, randomUUID } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const controllerPath = path.join(root, "scripts", "phase5-release.mjs");
const validatorPath = path.join(root, "scripts", "phase5-external-uat.mjs");
const fixtureRoot = path.join(root, "test-results", `phase5-release-safety-${process.pid}`);
const ciRelative = ".planning/phases/05-durable-deployment-onboarding-and-release-freeze/05-CI-EVIDENCE.json";
const reportRelative = ciRelative.replace("05-CI-EVIDENCE.json", "05-RELEASE.md");
const uatRelative = ciRelative.replace("05-CI-EVIDENCE.json", "05-EXTERNAL-UAT.md");
const manifestRelative = "release/wedig-release.json";
const sourceFiles = [
  "scripts/phase5-release.mjs",
  "scripts/phase5-ops-fixtures.cjs",
  "scripts/classroom-status.ps1",
  "scripts/wedig-production-task.ps1",
  "scripts/phase5-external-uat.mjs",
  "scripts/wedig-scheduler-roundtrip.ps1",
  "scripts/phase5-backup-restore.mjs",
  "scripts/phase5-trace-export.mjs",
  "scripts/phase5-load.mjs",
];

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function writeJson(target, value) {
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function run(executable, args, cwd, env = {}) {
  return spawnSync(executable, args, {
    cwd,
    env: { ...process.env, ...env },
    encoding: "utf8",
    timeout: 30_000,
  });
}

function git(cwd, ...args) {
  const result = run("git", args, cwd);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}

function controller(cwd, command, args = [], env = {}) {
  return run(process.execPath, [controllerPath, command, ...args], cwd, env);
}

function initializeRepository() {
  const cwd = path.join(fixtureRoot, `repo-${randomUUID()}`);
  mkdirSync(path.join(cwd, "scripts"), { recursive: true });
  for (const relative of sourceFiles) {
    const target = path.join(cwd, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    if (relative === "scripts/phase5-release.mjs") copyFileSync(controllerPath, target);
    else if (relative === "scripts/phase5-external-uat.mjs") copyFileSync(validatorPath, target);
    else writeFileSync(target, `fixture ${relative}\n`, "utf8");
  }
  writeJson(path.join(cwd, "package.json"), { name: "phase5-release-safety", version: "1.0.0" });
  mkdirSync(path.join(cwd, ".github", "workflows"), { recursive: true });
  writeFileSync(path.join(cwd, ".github", "workflows", "ci.yml"), "name: CI\n", "utf8");
  git(cwd, "init", "--initial-branch=worktree-agent-phase5-safety-fixture");
  git(cwd, "config", "user.email", "phase5-safety@example.invalid");
  git(cwd, "config", "user.name", "Phase 5 Safety Fixture");
  git(cwd, "remote", "add", "origin", "https://github.com/example/wedig.git");
  git(cwd, "add", ".github/workflows/ci.yml", "package.json", "scripts");
  git(cwd, "commit", "-m", "fixture source");
  return cwd;
}

function prepare(cwd) {
  const sourceCommit = git(cwd, "rev-parse", "HEAD");
  const result = controller(cwd, "prepare", [
    "--source-commit", sourceCommit,
    "--release-id", `wedig-${sourceCommit.slice(0, 12)}`,
    "--build-id", "phase5-build-safe",
    "--app-version", "1.0.0",
    "--connector-version", "1.0.0",
    "--node-version", "22.23.1",
    "--codex-version", "0.144.6",
    "--model-policy-version", "codex-room-policy-v1",
    "--schema-version", "14",
    "--rubric-version", "buildweek-evidence-v1",
    "--created-at", "2026-07-22T00:00:00.000Z",
  ]);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const manifestPath = path.join(cwd, manifestRelative);
  const manifestBytes = readFileSync(manifestPath, "utf8");
  return {
    sourceCommit,
    manifestPath,
    digestPath: `${manifestPath}.sha256`,
    manifestBytes,
    manifest: JSON.parse(manifestBytes),
    candidateDigest: sha256(manifestBytes),
  };
}

function ciEvidence(sourceCommit, overrides = {}) {
  const completedAt = new Date(Date.now() - 60_000).toISOString();
  return {
    schemaVersion: 1,
    artifactName: "phase5-node22-evidence",
    workflowPath: ".github/workflows/ci.yml",
    eventName: "push",
    branch: `phase5-candidate/${sourceCommit.slice(0, 12)}`,
    headSha: sourceCommit,
    runId: 987654,
    runAttempt: 2,
    conclusion: "success",
    artifactExpiresAt: new Date(Date.now() + 6 * 24 * 60 * 60_000).toISOString(),
    runner: { os: "Windows", architecture: "X64" },
    nodeVersion: "v22.23.1",
    steps: {
      npmCi: "passed",
      dependencyTree: "passed",
      chromiumInstall: "passed",
      testRelease: "passed",
      schedulerRoundTrip: "passed",
    },
    completedAt,
    ...overrides,
  };
}

function fakeGh(cwd) {
  const script = path.join(fixtureRoot, `fake-gh-${randomUUID()}.mjs`);
  writeFileSync(script, `
import { mkdirSync, writeFileSync } from "node:fs";
const args=process.argv.slice(2), evidence=JSON.parse(process.env.WEDIG_FAKE_GH_EVIDENCE);
if(args[0]==="api"&&args[1].endsWith("/actions/runs/"+evidence.runId)){
  process.stdout.write(JSON.stringify({id:evidence.runId,run_attempt:evidence.runAttempt,event:evidence.eventName,head_branch:evidence.branch,head_sha:evidence.headSha,status:"completed",conclusion:evidence.conclusion,path:evidence.workflowPath}));
}else if(args[0]==="api"&&args[1].endsWith("/actions/runs/"+evidence.runId+"/artifacts")){
  process.stdout.write(JSON.stringify({total_count:1,artifacts:[{id:44,name:evidence.artifactName,expired:false,expires_at:evidence.artifactExpiresAt,workflow_run:{id:evidence.runId,head_sha:evidence.headSha}}]}));
}else if(args[0]==="run"&&args[1]==="download"){
  const directory=args[args.indexOf("--dir")+1];mkdirSync(directory,{recursive:true});writeFileSync(directory+"/phase5-node22-evidence.json",JSON.stringify(evidence,null,2)+"\\n");
}else process.exitCode=2;
`, "utf8");
  return script;
}

function ghEnvironment(script, evidence) {
  return {
    WEDIG_GH_EXECUTABLE: process.execPath,
    WEDIG_GH_PREFIX: script,
    WEDIG_FAKE_GH_EVIDENCE: JSON.stringify(evidence),
  };
}

function commitEvidence(cwd, prepared) {
  writeJson(path.join(cwd, ciRelative), ciEvidence(prepared.sourceCommit));
  git(cwd, "add", "-f", manifestRelative, `${manifestRelative}.sha256`, ciRelative);
  git(cwd, "commit", "-m", "fixture candidate evidence");
  const evidenceCommit = git(cwd, "rev-parse", "HEAD");
  const recorded = controller(cwd, "record-evidence-commit", ["--evidence-commit", evidenceCommit]);
  assert.equal(recorded.status, 0, recorded.stderr || recorded.stdout);
  assert.equal(existsSync(path.join(cwd, reportRelative)), true);
  return evidenceCommit;
}

function externalEvidence(prepared, tracePath, footagePath, artifactBytes) {
  const traceBytes = readFileSync(tracePath), footageBytes = readFileSync(footagePath);
  const now = Date.now(), startedAt = new Date(now - 180_000).toISOString();
  const endedAt = new Date(now - 120_000).toISOString(), rebootEndedAt = new Date(now - 60_000).toISOString();
  return {
    schemaVersion: 1,
    executionMode: "external",
    candidate: {
      manifestSha256: prepared.candidateDigest,
      frozenManifestSha256: null,
      releaseId: prepared.manifest.releaseId,
      sourceCommit: prepared.sourceCommit,
      buildId: prepared.manifest.buildId,
      schemaVersion: Number(prepared.manifest.versions.schema),
      versions: { ...prepared.manifest.versions },
    },
    timing: {
      startedAt,
      endedAt,
      rebootEndedAt,
      elapsedMs: Date.parse(endedAt) - Date.parse(startedAt),
    },
    actors: {
      hostAccountAlias: "account-01",
      producerAccountAlias: "account-02",
      reviewerAccountAlias: "account-03",
      hostMachineAlias: "machine-01",
      producerMachineAlias: "machine-02",
      reviewerMachineAlias: "machine-03",
    },
    separation: {
      independentAccounts: true,
      independentMachines: true,
      cleanBrowserAndMachine: true,
      githubIdentityNeverSeenBefore: true,
      reviewerIsNotProducer: true,
      machineSeparationAttestation: "human-attested",
      freshIdentityAttestation: "human-attested",
    },
    journey: {
      requestOrInviteSubmitted: true,
      hostApproved: true,
      connectorDownloaded: true,
      connectorPreflightPassed: true,
      persistedCodexSpeechVisibleToHost: true,
      persistedCodexSpeechVisibleToProducer: true,
      taskAssigned: true,
      runCompleted: true,
      artifactSubmitted: true,
      exactRevisionReviewed: true,
      hostBrowserPublished: true,
      cleanPublicView: true,
      publicDownloadVerified: true,
    },
    result: {
      releaseId: prepared.manifest.releaseId,
      artifactAlias: "artifact-01",
      artifactRevision: 1,
      artifactSha256: sha256(artifactBytes),
      publicDownloadSha256: sha256(artifactBytes),
    },
    attempts: { total: 1, failed: 0, retries: 0, blockedSteps: 0, humanInterventions: 0, terminalDebugging: false },
    trace: {
      proofStatus: "verified",
      claimable: true,
      fileAlias: "trace-01",
      sha256: sha256(traceBytes),
      byteSize: traceBytes.length,
      exportPassed: true,
      correlationComplete: true,
    },
    footage: {
      proofStatus: "verified",
      claimable: true,
      references: [{
        fileAlias: "recording-01",
        sha256: sha256(footageBytes),
        byteSize: footageBytes.length,
        timestamps: [{ label: "journey", startSeconds: 0, endSeconds: 180 }],
      }],
    },
    limitations: { rehearsalOnly: false, physicalMachineProofPending: false, githubOAuthProofPending: false },
  };
}

function machineSettings(cwd, prepared) {
  const machineRoot = path.join(fixtureRoot, `machine-${randomUUID()}`);
  mkdirSync(machineRoot, { recursive: true });
  const databasePath = path.join(machineRoot, "opencollab.sqlite");
  const artifactRoot = path.join(machineRoot, "artifacts");
  const tunnelExecutable = path.join(machineRoot, "cloudflared.exe");
  const tunnelConfig = path.join(machineRoot, "config.yml");
  writeFileSync(databasePath, "fixture-db");
  mkdirSync(artifactRoot, { recursive: true });
  writeFileSync(tunnelExecutable, "fixture-cloudflared");
  writeFileSync(tunnelConfig, "tunnel: fixture\n");
  const nextCli = path.join(cwd, "node_modules", "next", "dist", "bin", "next");
  const settingsPath = path.join(machineRoot, "production-settings.json");
  writeJson(settingsPath, {
    projectRoot: cwd,
    outputDir: path.join(cwd, "02. output"),
    port: 3108,
    databasePath,
    artifactRoot,
    skipOAuthCheck: false,
    startupTimeoutSeconds: 30,
    expectedBuildId: prepared.manifest.buildId,
    expectedSchemaVersion: Number(prepared.manifest.versions.schema),
    localOrigin: "http://127.0.0.1:3108",
    publicOrigin: "https://wedig.dev",
    server: {
      executable: process.execPath,
      arguments: [nextCli, "start", "--hostname", "0.0.0.0", "--port", "3108"],
    },
    tunnel: {
      executable: tunnelExecutable,
      configPath: tunnelConfig,
      name: "wedig-prod",
      arguments: ["tunnel", "--config", tunnelConfig, "--metrics", "127.0.0.1:20242", "run", "wedig-prod"],
      metricsUrl: "http://127.0.0.1:20242/metrics",
    },
  });
  return { machineRoot, settingsPath };
}

function fakePowerShell(cwd) {
  const script = path.join(fixtureRoot, `fake-powershell-${randomUUID()}.mjs`);
  writeFileSync(script, `
const args=process.argv.slice(2);
if(!args.includes("Status")||!args.includes("-SettingsPath")||!args.includes("-Json"))process.exitCode=2;
else process.stdout.write(JSON.stringify({mode:"status",taskName:"WeDig Production",exact:true,changed:false})+"\\n");
`, "utf8");
  return {
    WEDIG_POWERSHELL_EXECUTABLE: process.execPath,
    WEDIG_POWERSHELL_PREFIX: script,
  };
}

function proofArgs(tracePath, footagePath) {
  return ["--trace-file", tracePath, "--footage-file", `recording-01=${footagePath}`];
}

function readyOutput(target, mode, releaseId) {
  writeJson(target, {
    mode,
    schemaVersion: 1,
    releaseId,
    observedAt: new Date().toISOString(),
    ready: true,
    versions: {
      app: "1.0.0", connector: "1.0.0", node: "22.23.1", codex: "0.144.6",
      modelPolicy: "codex-room-policy-v1", schema: "14", rubric: "buildweek-evidence-v1",
    },
    rows: ["application", "database", "artifactStorage", "connectorCompatibility", "publicOrigin"].map((key) => ({ key, state: "ready" })),
  });
}

async function asyncController(cwd, command, args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [controllerPath, command, ...args], { cwd, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.once("close", (status) => resolve({ status, stdout, stderr }));
  });
}

before(() => mkdirSync(fixtureRoot, { recursive: true }));
after(() => rmSync(fixtureRoot, { recursive: true, force: true }));

test("phase5 core gate always includes release safety contracts", () => {
  const scripts = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).scripts;
  assert.match(scripts["test:phase5-core"] ?? "", /tests\/phase5-release-safety\.test\.mjs/);
});

test("authenticated CI ingest downloads one exact nonexpired Windows artifact into a clean directory", () => {
  const cwd = initializeRepository(), prepared = prepare(cwd);
  const evidence = ciEvidence(prepared.sourceCommit), ghScript = fakeGh(cwd);
  const download = path.join(fixtureRoot, `download-${randomUUID()}`);
  mkdirSync(download);
  const ingested = controller(cwd, "ingest-ci-evidence", [
    "--download-dir", download,
    "--source-commit", prepared.sourceCommit,
    "--branch", evidence.branch,
    "--run-id", String(evidence.runId),
    "--run-attempt", String(evidence.runAttempt),
  ], ghEnvironment(ghScript, evidence));
  assert.equal(ingested.status, 0, ingested.stderr || ingested.stdout);
  assert.deepEqual(JSON.parse(readFileSync(path.join(cwd, ciRelative), "utf8")), evidence);

  const wrongNodeDir = path.join(fixtureRoot, `download-${randomUUID()}`);
  mkdirSync(wrongNodeDir);
  const wrongNode = { ...evidence, nodeVersion: "v22.22.0" };
  const rejected = controller(cwd, "ingest-ci-evidence", [
    "--download-dir", wrongNodeDir,
    "--source-commit", prepared.sourceCommit,
    "--branch", wrongNode.branch,
    "--run-id", String(wrongNode.runId),
    "--run-attempt", String(wrongNode.runAttempt),
  ], ghEnvironment(ghScript, wrongNode));
  assert.notEqual(rejected.status, 0, "non-exact Node evidence passed");
});

test("evidenceCommit rejects every descendant source path outside the exact evidence allowlist", () => {
  const cwd = initializeRepository(), prepared = prepare(cwd);
  writeJson(path.join(cwd, ciRelative), ciEvidence(prepared.sourceCommit));
  writeFileSync(path.join(cwd, "scripts", "classroom-status.ps1"), "tampered source\n", "utf8");
  git(cwd, "add", "-f", manifestRelative, `${manifestRelative}.sha256`, ciRelative, "scripts/classroom-status.ps1");
  git(cwd, "commit", "-m", "mixed source and evidence");
  const result = controller(cwd, "record-evidence-commit", ["--evidence-commit", git(cwd, "rev-parse", "HEAD")]);
  assert.notEqual(result.status, 0, "mixed source/evidence commit passed");
  assert.match(result.stderr, /evidence-commit-paths/);
});

test("real validator stages and resumes freeze, verifies task identity, and public-smokes representative SHA", async () => {
  const cwd = initializeRepository(), prepared = prepare(cwd);
  commitEvidence(cwd, prepared);
  const artifactBytes = Buffer.from("phase5 representative public artifact", "utf8");
  const tracePath = path.join(fixtureRoot, `trace-${randomUUID()}.json`);
  const footagePath = path.join(fixtureRoot, `footage-${randomUUID()}.webm`);
  writeFileSync(tracePath, "{\"trace\":\"complete\"}\n");
  writeFileSync(footagePath, "phase5-footage-proof");
  const uatPath = path.join(cwd, uatRelative);
  const uat = externalEvidence(prepared, tracePath, footagePath, artifactBytes);
  writeJson(uatPath, uat);
  const { settingsPath } = machineSettings(cwd, prepared);
  const powershellEnv = fakePowerShell(cwd);
  const beforeProof = path.join(fixtureRoot, `task-before-${randomUUID()}.json`);
  const afterProof = path.join(fixtureRoot, `task-after-${randomUUID()}.json`);
  for (const output of [beforeProof, afterProof]) {
    const captured = controller(cwd, "capture-task-proof", ["--SettingsPath", settingsPath, "--output", output], powershellEnv);
    assert.equal(captured.status, 0, captured.stderr || captured.stdout);
  }
  const before = JSON.parse(readFileSync(beforeProof, "utf8"));
  before.observedAt = new Date(Date.parse(uat.timing.rebootEndedAt) - 30_000).toISOString();
  writeJson(beforeProof, before);
  const after = JSON.parse(readFileSync(afterProof, "utf8"));

  const candidateReadiness = path.join(fixtureRoot, `readiness-${randomUUID()}.candidate`);
  readyOutput(candidateReadiness, "candidate", prepared.manifest.releaseId);
  const frozenAt = new Date(Math.max(Date.now(), Date.parse(after.observedAt)) + 1_000).toISOString();
  const freezeArgs = [
    "--input", uatPath,
    "--manifest-sha256", prepared.digestPath,
    "--candidate-readiness", candidateReadiness,
    "--SettingsPath", settingsPath,
    "--task-proof-before", beforeProof,
    "--task-proof-after", afterProof,
    "--frozen-at", frozenAt,
    ...proofArgs(tracePath, footagePath),
  ];
  const interrupted = controller(cwd, "freeze", freezeArgs, { ...powershellEnv, WEDIG_FREEZE_INTERRUPT_AFTER: "manifest" });
  assert.notEqual(interrupted.status, 0);
  assert.match(interrupted.stderr, /freeze-interrupted/);
  assert.equal(existsSync(path.join(cwd, ".data", "phase5-freeze", "transaction.json")), true);
  readyOutput(candidateReadiness, "candidate", prepared.manifest.releaseId);
  const staleReadiness = JSON.parse(readFileSync(candidateReadiness, "utf8"));
  staleReadiness.observedAt = "2020-01-01T00:00:00.000Z";
  writeJson(candidateReadiness, staleReadiness);

  const resumed = controller(cwd, "freeze", freezeArgs, powershellEnv);
  assert.equal(resumed.status, 0, `${resumed.stderr || resumed.stdout}\n${git(cwd, "status", "--short")}`);
  const frozenManifest = JSON.parse(readFileSync(prepared.manifestPath, "utf8"));
  assert.equal(frozenManifest.frozen, true);
  assert.equal(frozenManifest.frozenAt, frozenAt);
  assert.match(JSON.parse(readFileSync(uatPath, "utf8")).candidate.frozenManifestSha256, /^[a-f0-9]{64}$/);

  const frozenReadiness = path.join(fixtureRoot, `readiness-${randomUUID()}.frozen`);
  readyOutput(frozenReadiness, "frozen", prepared.manifest.releaseId);
  const candidateReuse = controller(cwd, "verify-frozen", ["--frozen-readiness", candidateReadiness, ...proofArgs(tracePath, footagePath)]);
  assert.notEqual(candidateReuse.status, 0, "candidate readiness was reused as frozen Ready");
  const verified = controller(cwd, "verify-frozen", ["--frozen-readiness", frozenReadiness, ...proofArgs(tracePath, footagePath)]);
  assert.equal(verified.status, 0, verified.stderr || verified.stdout);

  let corruptDownload = false;
  const server = http.createServer((request, response) => {
    response.setHeader("content-type", "application/json");
    const url = new URL(request.url, "http://127.0.0.1");
    if (url.pathname === "/api/health") response.end(JSON.stringify({ service: "wedig", schemaVersion: 14, buildId: prepared.manifest.buildId }));
    else if (url.pathname === "/api/posts") response.end(JSON.stringify({ posts: [{ slug: "release-proof" }] }));
    else if (url.pathname === "/api/release") response.end(JSON.stringify({ state: "ready", releaseId: prepared.manifest.releaseId }));
    else if (url.pathname === "/api/posts/release-proof/artifacts") response.end(JSON.stringify({ artifacts: [{ id: "artifact-real-id", sha256: sha256(artifactBytes), revisionNumber: 1 }] }));
    else if (url.pathname === "/api/posts/release-proof/artifacts/artifact-real-id") {
      response.setHeader("content-type", "application/octet-stream");
      response.end(corruptDownload ? Buffer.from("corrupt") : artifactBytes);
    } else { response.statusCode = 404; response.end(JSON.stringify({ error: "missing" })); }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    assert.equal(typeof address, "object");
    const origin = `http://127.0.0.1:${address.port}`;
    const smoke = await asyncController(cwd, "public-smoke", ["--origin", origin]);
    assert.equal(smoke.status, 0, smoke.stderr || smoke.stdout);
    corruptDownload = true;
    const mismatch = await asyncController(cwd, "public-smoke", ["--origin", origin]);
    assert.notEqual(mismatch.status, 0, "public byte mismatch passed");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
