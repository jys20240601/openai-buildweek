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
const powershellExecutable = process.platform === "win32" ? "powershell.exe" : "pwsh";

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
    timeout: 90_000,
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
    runner: { os: "Windows", architecture: "X64" },
    nodeVersion: "v22.23.1",
    nodeExecutableSha256: sha256(readFileSync(process.execPath)),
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
import { appendFileSync, existsSync, readFileSync } from "node:fs";
const args=process.argv.slice(2), evidence=JSON.parse(process.env.WEDIG_FAKE_GH_EVIDENCE), expiresAt=process.env.WEDIG_FAKE_GH_EXPIRES_AT;
appendFileSync(process.env.WEDIG_FAKE_GH_LOG,JSON.stringify(args)+"\\n");
if(args[0]==="api"&&args[1].endsWith("/actions/runs/"+evidence.runId)){
  process.stdout.write(JSON.stringify({id:evidence.runId,run_attempt:evidence.runAttempt,event:evidence.eventName,head_branch:evidence.branch,head_sha:evidence.headSha,status:"completed",conclusion:evidence.conclusion,path:evidence.workflowPath}));
}else if(args[0]==="api"&&args[1].endsWith("/actions/runs/"+evidence.runId+"/artifacts")){
  process.stdout.write(JSON.stringify({total_count:1,artifacts:[{id:44,name:evidence.artifactName,expired:false,expires_at:expiresAt,workflow_run:{id:evidence.runId,head_sha:evidence.headSha}}]}));
}else if(args[0]==="api"&&args[1].endsWith("/actions/artifacts/44")){
  process.stdout.write(JSON.stringify({id:44,name:evidence.artifactName,expired:false,expires_at:expiresAt,workflow_run:{id:evidence.runId,head_sha:evidence.headSha}}));
}else if(args[0]==="api"&&args[1].endsWith("/actions/artifacts/44/zip")){
  try{appendFileSync(process.env.WEDIG_FAKE_GH_LOG,"archive="+process.env.WEDIG_FAKE_GH_ARCHIVE+";exists="+existsSync(process.env.WEDIG_FAKE_GH_ARCHIVE)+"\\n");process.stdout.write(readFileSync(process.env.WEDIG_FAKE_GH_ARCHIVE));}catch(error){appendFileSync(process.env.WEDIG_FAKE_GH_LOG,String(error)+"\\n");process.exitCode=4;}
}else process.exitCode=2;
`, "utf8");
  return script;
}

function ghEnvironment(script, evidence, expiresAt) {
  const packDirectory = path.join(fixtureRoot, `phase5-node22-pack-${randomUUID()}`);
  mkdirSync(packDirectory, { recursive: true });
  const source = path.join(packDirectory, "phase5-node22-evidence.json");
  const archive = path.join(fixtureRoot, `phase5-node22-evidence-${randomUUID()}.zip`);
  writeJson(source, evidence);
  const packed = run(powershellExecutable, ["-NoProfile", "-NonInteractive", "-Command",
    "Compress-Archive -LiteralPath $env:WEDIG_PACK_SOURCE -DestinationPath $env:WEDIG_PACK_ARCHIVE -Force"], root, {
    WEDIG_PACK_SOURCE: source,
    WEDIG_PACK_ARCHIVE: archive,
  });
  assert.equal(packed.status, 0, packed.stderr || packed.stdout);
  const log = path.join(fixtureRoot, `fake-gh-${randomUUID()}.log`);
  return {
    WEDIG_GH_EXECUTABLE: process.execPath,
    WEDIG_GH_PREFIX: script,
    WEDIG_FAKE_GH_EVIDENCE: JSON.stringify(evidence),
    WEDIG_FAKE_GH_EXPIRES_AT: expiresAt,
    WEDIG_FAKE_GH_ARCHIVE: archive,
    WEDIG_FAKE_GH_LOG: log,
  };
}

function ingestEvidence(cwd, prepared, evidence = ciEvidence(prepared.sourceCommit)) {
  const ghScript = fakeGh(cwd), expiresAt = new Date(Date.now() + 6 * 24 * 60 * 60_000).toISOString();
  const ghEnv = ghEnvironment(ghScript, evidence, expiresAt);
  const download = path.join(fixtureRoot, `commit-download-${randomUUID()}`);
  mkdirSync(download);
  const ingested = controller(cwd, "ingest-ci-evidence", [
    "--download-dir", download,
    "--source-commit", prepared.sourceCommit,
    "--branch", evidence.branch,
    "--run-id", String(evidence.runId),
    "--run-attempt", String(evidence.runAttempt),
  ], ghEnv);
  assert.equal(ingested.status, 0, ingested.stderr || ingested.stdout);
  return { ghEnv, value: JSON.parse(readFileSync(path.join(cwd, ciRelative), "utf8")) };
}

function commitEvidence(cwd, prepared) {
  const ingested = ingestEvidence(cwd, prepared);
  git(cwd, "add", "-f", manifestRelative, `${manifestRelative}.sha256`, ciRelative);
  git(cwd, "commit", "-m", "fixture candidate evidence");
  const evidenceCommit = git(cwd, "rev-parse", "HEAD");
  const recorded = controller(cwd, "record-evidence-commit", ["--evidence-commit", evidenceCommit], ingested.ghEnv);
  assert.equal(recorded.status, 0, recorded.stderr || recorded.stdout);
  assert.equal(existsSync(path.join(cwd, reportRelative)), true);
  return { evidenceCommit, ...ingested };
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

function traceEvidence(artifactBytes) {
  const base = Date.now() - 175_000;
  const times = Array.from({ length: 7 }, (_, index) => new Date(base + (index * 8_000)).toISOString());
  const checksum = sha256(artifactBytes);
  return {
    schemaVersion: "wedig.phase5.trace.v1",
    window: { publicationSequence: 7, firstSequence: 1, lastSequence: 7, firstTimestamp: times[0], lastTimestamp: times[6] },
    actors: [{ alias: "actor-001", role: "host" }, { alias: "actor-002", role: "member" }, { alias: "actor-003", role: "member" }],
    requests: [
      { alias: "request-001", timestamp: times[0] },
      { alias: "request-002", timestamp: times[5] },
      { alias: "request-003", timestamp: times[6] },
    ],
    receipts: [
      { alias: "receipt-001", capability: "task.create", firstSequence: 1, lastSequence: 1, timestamp: times[0] },
      { alias: "receipt-002", capability: "run.claim", firstSequence: 2, lastSequence: 2, timestamp: times[1] },
      { alias: "receipt-003", capability: "run.transition", firstSequence: 3, lastSequence: 3, timestamp: times[2] },
      { alias: "receipt-004", capability: "artifact.submit", firstSequence: 4, lastSequence: 5, timestamp: times[3] },
      { alias: "receipt-005", capability: "artifact.review", firstSequence: 6, lastSequence: 6, timestamp: times[5] },
      { alias: "receipt-006", capability: "artifact.publish", firstSequence: 7, lastSequence: 7, timestamp: times[6] },
    ],
    correlations: [{ alias: "correlation-001" }, { alias: "correlation-002" }, { alias: "correlation-003" }],
    audits: [
      { alias: "audit-001", request: "request-001", actor: "actor-001", action: "task.create", targetType: "task", target: "task-001", outcome: "accepted", sequence: 1, timestamp: times[0] },
      { alias: "audit-002", request: "request-002", actor: "actor-003", action: "artifact.review", targetType: "artifact", target: "artifact-001", outcome: "accepted", sequence: 6, timestamp: times[5] },
      { alias: "audit-003", request: "request-003", actor: "actor-001", action: "artifact.publish", targetType: "artifact", target: "artifact-001", outcome: "accepted", sequence: 7, timestamp: times[6] },
    ],
    events: [
      { alias: "event-001", type: "task.created", sequence: 1, timestamp: times[0], actor: "actor-001", targetType: "task", target: "task-001", cause: null, correlation: "correlation-001", receipt: "receipt-001", audit: "audit-001" },
      { alias: "event-002", type: "agent.run.claimed", sequence: 2, timestamp: times[1], actor: "actor-002", targetType: "agent-run", target: "run-001", cause: "event-001", correlation: "correlation-002", receipt: "receipt-002", audit: null },
      { alias: "event-003", type: "agent.run.transitioned", sequence: 3, timestamp: times[2], actor: "actor-002", targetType: "agent-run", target: "run-001", cause: "event-001", correlation: "correlation-002", receipt: "receipt-003", audit: null },
      { alias: "event-004", type: "artifact.submitted", sequence: 4, timestamp: times[3], actor: "actor-002", targetType: "artifact", target: "artifact-001", cause: null, correlation: "correlation-003", receipt: "receipt-004", audit: null },
      { alias: "event-005", type: "artifact.revision_submitted", sequence: 5, timestamp: times[4], actor: "actor-002", targetType: "artifact", target: "artifact-001", cause: "event-004", correlation: "correlation-003", receipt: "receipt-004", audit: null },
      { alias: "event-006", type: "artifact.review_recorded", sequence: 6, timestamp: times[5], actor: "actor-003", targetType: "artifact", target: "artifact-001", cause: null, correlation: "correlation-003", receipt: "receipt-005", audit: "audit-002" },
      { alias: "event-007", type: "artifact.publication_decided", sequence: 7, timestamp: times[6], actor: "actor-001", targetType: "artifact", target: "artifact-001", cause: null, correlation: "correlation-003", receipt: "receipt-006", audit: "audit-003" },
    ],
    runs: [{ alias: "run-001", actor: "actor-002", task: "task-001", trigger: "event-001", cause: "event-001", state: "done", version: 2, timestamp: times[1], outcomeTimestamp: times[2] }],
    tasks: [{ alias: "task-001", assignee: "actor-002", creator: "actor-001", receipt: "receipt-001", state: "done", version: 2, timestamp: times[2] }],
    lineages: [{ alias: "lineage-001" }],
    artifacts: [{ alias: "artifact-001", producer: "actor-002", task: "task-001", run: "run-001", lineage: "lineage-001", receipt: "receipt-004", revision: 1, version: 1, state: "pending_review", checksum, timestamp: times[4] }],
    reviews: [{ alias: "review-001", artifact: "artifact-001", reviewer: "actor-003", producer: "actor-002", receipt: "receipt-005", decision: "approved", version: 1, sequence: 6, timestamp: times[5] }],
    publications: [{ alias: "publication-001", artifact: "artifact-001", host: "actor-001", receipt: "receipt-006", decision: "publish", version: 1, sequence: 7, timestamp: times[6] }],
    outcome: { state: "published", artifact: "artifact-001", publication: "publication-001", checksum, sequence: 7, timestamp: times[6] },
  };
}

function ebmlSize(value) {
  for (let width = 1; width <= 4; width += 1) {
    if (value >= (2 ** (7 * width)) - 1) continue;
    const bytes = Buffer.alloc(width);
    let remaining = value;
    for (let index = width - 1; index >= 0; index -= 1) {
      bytes[index] = remaining & 0xff;
      remaining = Math.floor(remaining / 256);
    }
    bytes[0] |= 1 << (8 - width);
    return bytes;
  }
  throw new Error("Fixture EBML payload is too large");
}

function ebmlElement(id, payload) {
  return Buffer.concat([Buffer.from(id, "hex"), ebmlSize(payload.length), payload]);
}

function webmBytes() {
  const duration = Buffer.alloc(8);
  duration.writeDoubleBE(720_000, 0);
  const header = ebmlElement("1a45dfa3", Buffer.concat([
    ebmlElement("4286", Buffer.from([1])),
    ebmlElement("42f7", Buffer.from([1])),
    ebmlElement("42f2", Buffer.from([4])),
    ebmlElement("42f3", Buffer.from([8])),
    ebmlElement("4282", Buffer.from("webm", "ascii")),
    ebmlElement("4287", Buffer.from([4])),
    ebmlElement("4285", Buffer.from([2])),
  ]));
  const info = ebmlElement("1549a966", Buffer.concat([
    ebmlElement("2ad7b1", Buffer.from([0x0f, 0x42, 0x40])),
    ebmlElement("4489", duration),
  ]));
  const tracks = ebmlElement("1654ae6b", ebmlElement("ae", Buffer.concat([
    ebmlElement("d7", Buffer.from([1])),
    ebmlElement("73c5", Buffer.from([1])),
    ebmlElement("83", Buffer.from([1])),
    ebmlElement("86", Buffer.from("V_VP9", "ascii")),
  ])));
  const cluster = ebmlElement("1f43b675", Buffer.concat([
    ebmlElement("e7", Buffer.from([0])),
    ebmlElement("a3", Buffer.from([0x81, 0, 0, 0x80, 0])),
  ]));
  return Buffer.concat([header, ebmlElement("18538067", Buffer.concat([info, tracks, cluster]))]);
}

function machineSettings(cwd, prepared, nodeExecutable = process.execPath) {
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
    nodeExecutableSha256: sha256(readFileSync(nodeExecutable)),
    server: {
      executable: nodeExecutable,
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

function fakePowerShell(cwd, taskFacts, readiness) {
  const script = path.join(fixtureRoot, `fake-powershell-${randomUUID()}.mjs`);
  writeFileSync(script, `
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
const args=process.argv.slice(2);
if(args.some((entry)=>entry.includes("Get-ScheduledTaskInfo")))process.stdout.write(process.env.WEDIG_FAKE_TASK_FACTS+"\\n");
else if(args.some((entry)=>entry.endsWith("classroom-status.ps1"))){
  const value=JSON.parse(process.env.WEDIG_FAKE_READINESS),snapshotPath=path.join(process.cwd(),".data","wedig-readiness.json");
  mkdirSync(path.dirname(snapshotPath),{recursive:true});
  writeFileSync(snapshotPath,JSON.stringify({schemaVersion:1,releaseId:value.releaseId,observedAt:value.observedAt,checks:Object.fromEntries(value.rows.map((row)=>[row.key,{state:row.state}]))})+"\\n");
  process.stdout.write(JSON.stringify(value)+"\\n");
}
else if(!args.includes("Status")||!args.includes("-SettingsPath")||!args.includes("-Json"))process.exitCode=2;
else process.stdout.write(JSON.stringify({mode:"status",taskName:"WeDig Production",exact:true,changed:false})+"\\n");
`, "utf8");
  return {
    WEDIG_POWERSHELL_EXECUTABLE: process.execPath,
    WEDIG_POWERSHELL_PREFIX: script,
    WEDIG_FAKE_TASK_FACTS: JSON.stringify(taskFacts),
    WEDIG_FAKE_READINESS: JSON.stringify(readiness),
  };
}

function taskFacts(bootSessionId, lastBootAt, lastRunAt) {
  return {
    taskXmlBase64: Buffer.from("<Task version=\"1.4\"><Actions><Exec>wedig</Exec></Actions></Task>").toString("base64"),
    actionBase64: Buffer.from("powershell.exe|start-wedig-production.ps1|production-settings.json").toString("base64"),
    bootSessionId,
    lastBootAt,
    lastRunAt,
    lastTaskResult: 0,
  };
}

function proofArgs(tracePath, footagePath) {
  return ["--trace-file", tracePath, "--footage-file", `recording-01=${footagePath}`];
}

function readyOutput(target, mode, releaseId) {
  const value = {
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
  };
  writeJson(target, value);
  return value;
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
  const workflow = readFileSync(path.join(root, ".github", "workflows", "ci.yml"), "utf8");
  assert.doesNotMatch(workflow, /artifactExpiresAt\s*=/, "raw CI receipt must not self-assert GitHub retention expiry");
  assert.match(workflow, /nodeExecutableSha256/, "raw Windows CI receipt must bind the setup-node executable bytes");
  const controllerSource = readFileSync(controllerPath, "utf8");
  assert.match(controllerSource, /ciReceiptSha256/, "canonical ingest must retain a receipt binding for later authentication");
  assert.match(controllerSource, /actions\/artifacts\/.*\/zip/, "controller must download the verified artifact ID via the artifact API");
  assert.doesNotMatch(controllerSource, /\["run",\s*"download"/, "controller must not reselect a same-name artifact at download time");
});

test("authenticated CI ingest downloads one exact nonexpired Windows artifact into a clean directory", () => {
  const cwd = initializeRepository(), prepared = prepare(cwd);
  const evidence = ciEvidence(prepared.sourceCommit), ghScript = fakeGh(cwd);
  const expiresAt = new Date(Date.now() + 5 * 24 * 60 * 60_000).toISOString();
  const ghEnv = ghEnvironment(ghScript, evidence, expiresAt);
  const download = path.join(fixtureRoot, `download-${randomUUID()}`);
  mkdirSync(download);
  const ingested = controller(cwd, "ingest-ci-evidence", [
    "--download-dir", download,
    "--source-commit", prepared.sourceCommit,
    "--branch", evidence.branch,
    "--run-id", String(evidence.runId),
    "--run-attempt", String(evidence.runAttempt),
  ], ghEnv);
  assert.equal(ingested.status, 0, `${ingested.stderr || ingested.stdout}\n${existsSync(ghEnv.WEDIG_FAKE_GH_LOG) ? readFileSync(ghEnv.WEDIG_FAKE_GH_LOG, "utf8") : "no-gh-log"}`);
  assert.deepEqual(JSON.parse(readFileSync(path.join(cwd, ciRelative), "utf8")), {
    ...evidence,
    repository: "example/wedig",
    artifactId: 44,
    artifactExpiresAt: expiresAt,
    ciReceiptSha256: sha256(`${JSON.stringify(evidence, null, 2)}\n`),
  });

  const wrongNodeDir = path.join(fixtureRoot, `download-${randomUUID()}`);
  mkdirSync(wrongNodeDir);
  const wrongNode = { ...evidence, nodeVersion: "v22.22.0" };
  const rejected = controller(cwd, "ingest-ci-evidence", [
    "--download-dir", wrongNodeDir,
    "--source-commit", prepared.sourceCommit,
    "--branch", wrongNode.branch,
    "--run-id", String(wrongNode.runId),
    "--run-attempt", String(wrongNode.runAttempt),
  ], ghEnvironment(ghScript, wrongNode, expiresAt));
  assert.notEqual(rejected.status, 0, "non-exact Node evidence passed");
});

test("self-authored canonical-shape CI evidence cannot become a release evidence commit", () => {
  const cwd = initializeRepository(), prepared = prepare(cwd);
  const authenticReceipt = ciEvidence(prepared.sourceCommit);
  const forgedReceipt = { ...authenticReceipt, nodeExecutableSha256: "f".repeat(64) };
  const expiresAt = new Date(Date.now() + 6 * 24 * 60 * 60_000).toISOString();
  const ghEnv = ghEnvironment(fakeGh(cwd), authenticReceipt, expiresAt);
  writeJson(path.join(cwd, ciRelative), {
    ...forgedReceipt,
    repository: "example/wedig",
    artifactId: 44,
    artifactExpiresAt: expiresAt,
    ciReceiptSha256: sha256(`${JSON.stringify(forgedReceipt, null, 2)}\n`),
  });
  git(cwd, "add", "-f", manifestRelative, `${manifestRelative}.sha256`, ciRelative);
  git(cwd, "commit", "-m", "self-authored candidate evidence");
  const forged = controller(cwd, "record-evidence-commit", ["--evidence-commit", git(cwd, "rev-parse", "HEAD")], ghEnv);
  assert.notEqual(forged.status, 0, "locally forged valid-shape CI evidence passed without authenticated API ingest");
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

test("SettingsPath executes exact Node 22 and task receipts bind live boot/XML/action facts", () => {
  const cwd = initializeRepository(), prepared = prepare(cwd);
  const ingested = ingestEvidence(cwd, prepared);
  const observedAt = new Date().toISOString();
  const readiness = readyOutput(path.join(fixtureRoot, `task-readiness-${randomUUID()}.json`), "candidate", prepared.manifest.releaseId);
  const environment = {
    ...ingested.ghEnv,
    ...fakePowerShell(cwd, taskFacts("c".repeat(64), "2026-07-22T00:00:00.000Z", observedAt), readiness),
    WEDIG_RELEASE_TEST_NOW: observedAt,
  };
  const settingsPath = machineSettings(cwd, prepared).settingsPath;
  const output = path.join(fixtureRoot, `task-proof-${randomUUID()}.json`);
  const captured = controller(cwd, "capture-task-proof", ["--SettingsPath", settingsPath, "--output", output], environment);
  assert.equal(captured.status, 0, captured.stderr || captured.stdout);
  const receipt = JSON.parse(readFileSync(output, "utf8"));
  for (const key of ["taskXmlSha256", "actionSha256", "bootSessionId"]) assert.match(receipt[key], /^[a-f0-9]{64}$/);
  assert.equal(receipt.serverNodeVersion, "v22.23.1");
  assert.equal(receipt.nodeExecutableSha256, ingested.value.nodeExecutableSha256);
  assert.equal(receipt.lastTaskResult, 0);

  const relativeSettings = JSON.parse(readFileSync(settingsPath, "utf8"));
  relativeSettings.server.executable = "node";
  const relativeSettingsPath = path.join(fixtureRoot, `relative-node-${randomUUID()}.json`);
  writeJson(relativeSettingsPath, relativeSettings);
  const relativeNode = controller(cwd, "capture-task-proof", ["--SettingsPath", relativeSettingsPath, "--output", `${output}.relative`], environment);
  assert.notEqual(relativeNode.status, 0, "SettingsPath resolved Node through PATH instead of requiring a canonical absolute executable");

  const mismatchedSettings = JSON.parse(readFileSync(settingsPath, "utf8"));
  mismatchedSettings.nodeExecutableSha256 = "f".repeat(64);
  const mismatchedSettingsPath = path.join(fixtureRoot, `same-version-node-hash-${randomUUID()}.json`);
  writeJson(mismatchedSettingsPath, mismatchedSettings);
  const mismatchedNode = controller(cwd, "capture-task-proof", ["--SettingsPath", mismatchedSettingsPath, "--output", `${output}.hash`], environment);
  assert.notEqual(mismatchedNode.status, 0, "same-version Node executable passed with a hash that differs from authenticated CI");

  const systemNode24 = "C:\\Program Files\\nodejs\\node.exe";
  if (existsSync(systemNode24) && run(systemNode24, ["--version"], cwd).stdout.trim().startsWith("v24.")) {
    const wrongSettings = machineSettings(cwd, prepared, systemNode24).settingsPath;
    const rejected = controller(cwd, "capture-task-proof", ["--SettingsPath", wrongSettings, "--output", `${output}.wrong`], environment);
    assert.notEqual(rejected.status, 0, "real Node 24 executable passed exact Node 22 SettingsPath validation");
  }
});

test("real validator stages and resumes freeze, verifies task identity, and public-smokes representative SHA", async () => {
  const cwd = initializeRepository(), prepared = prepare(cwd);
  const committed = commitEvidence(cwd, prepared);
  const artifactBytes = Buffer.from("phase5 representative public artifact", "utf8");
  const tracePath = path.join(fixtureRoot, `trace-${randomUUID()}.json`);
  const footagePath = path.join(fixtureRoot, `footage-${randomUUID()}.webm`);
  writeJson(tracePath, traceEvidence(artifactBytes));
  writeFileSync(footagePath, webmBytes());
  const uatPath = path.join(cwd, uatRelative);
  const uat = externalEvidence(prepared, tracePath, footagePath, artifactBytes);
  writeJson(uatPath, uat);

  const fakeTracePath = path.join(fixtureRoot, `fake-trace-${randomUUID()}.json`);
  writeFileSync(fakeTracePath, "{\"trace\":\"complete\"}\n");
  const fakeTraceUat = path.join(fixtureRoot, `fake-trace-uat-${randomUUID()}.json`);
  writeJson(fakeTraceUat, externalEvidence(prepared, fakeTracePath, footagePath, artifactBytes));
  const fakeTrace = run(process.execPath, [validatorPath, "validate-candidate", "--input", fakeTraceUat, "--manifest", prepared.manifestPath,
    "--manifest-sha256", prepared.digestPath, "--trace-file", fakeTracePath, "--footage-file", `recording-01=${footagePath}`], cwd);
  assert.notEqual(fakeTrace.status, 0, "arbitrary trace JSON passed external UAT");
  const fakeFootagePath = path.join(fixtureRoot, `fake-footage-${randomUUID()}.webm`);
  writeFileSync(fakeFootagePath, Buffer.alloc(4096, 1));
  const fakeFootageUat = path.join(fixtureRoot, `fake-footage-uat-${randomUUID()}.json`);
  writeJson(fakeFootageUat, externalEvidence(prepared, tracePath, fakeFootagePath, artifactBytes));
  const fakeFootage = run(process.execPath, [validatorPath, "validate-candidate", "--input", fakeFootageUat, "--manifest", prepared.manifestPath,
    "--manifest-sha256", prepared.digestPath, "--trace-file", tracePath, "--footage-file", `recording-01=${fakeFootagePath}`], cwd);
  assert.notEqual(fakeFootage.status, 0, "arbitrary footage bytes passed external UAT");
  const { settingsPath } = machineSettings(cwd, prepared);
  const candidateReadiness = path.join(fixtureRoot, `readiness-${randomUUID()}.candidate`);
  readyOutput(candidateReadiness, "candidate", prepared.manifest.releaseId);
  const beforeObservedAt = new Date(Date.parse(uat.timing.endedAt) - 10_000).toISOString();
  const beforeBootAt = new Date(Date.parse(uat.timing.startedAt) - 60_000).toISOString();
  const postBootAt = new Date(Date.parse(uat.timing.endedAt) + 20_000).toISOString();
  const afterObservedAt = new Date(Date.parse(uat.timing.rebootEndedAt) + 10_000).toISOString();
  const frozenAt = new Date(Date.parse(afterObservedAt) + 1_000).toISOString();
  const frozenReadinessValue = {
    ...readyOutput(path.join(fixtureRoot, `collector-template-${randomUUID()}.json`), "frozen", prepared.manifest.releaseId),
    observedAt: afterObservedAt,
  };
  const beforeEnv = {
    ...committed.ghEnv,
    ...fakePowerShell(cwd, taskFacts("a".repeat(64), beforeBootAt, beforeObservedAt), frozenReadinessValue),
    WEDIG_RELEASE_TEST_NOW: beforeObservedAt,
  };
  const afterEnv = {
    ...committed.ghEnv,
    ...fakePowerShell(cwd, taskFacts("b".repeat(64), postBootAt, uat.timing.rebootEndedAt), frozenReadinessValue),
    WEDIG_RELEASE_TEST_NOW: afterObservedAt,
  };
  const systemNode24 = "C:\\Program Files\\nodejs\\node.exe";
  if (existsSync(systemNode24) && run(systemNode24, ["--version"], cwd).stdout.trim().startsWith("v24.")) {
    const wrongSettings = machineSettings(cwd, prepared, systemNode24).settingsPath;
    const wrongNodeProof = path.join(fixtureRoot, `wrong-node-proof-${randomUUID()}.json`);
    const wrongNode = controller(cwd, "capture-task-proof", ["--SettingsPath", wrongSettings, "--output", wrongNodeProof], beforeEnv);
    assert.notEqual(wrongNode.status, 0, "SettingsPath accepted a real Node 24 server executable for a Node 22.23.1 manifest");
  }
  const beforeProof = path.join(fixtureRoot, `task-before-${randomUUID()}.json`);
  const afterProof = path.join(fixtureRoot, `task-after-${randomUUID()}.json`);
  const capturedBefore = controller(cwd, "capture-task-proof", ["--SettingsPath", settingsPath, "--output", beforeProof], beforeEnv);
  assert.equal(capturedBefore.status, 0, capturedBefore.stderr || capturedBefore.stdout);
  const capturedAfter = controller(cwd, "capture-task-proof", ["--SettingsPath", settingsPath, "--output", afterProof], afterEnv);
  assert.equal(capturedAfter.status, 0, capturedAfter.stderr || capturedAfter.stdout);
  const before = JSON.parse(readFileSync(beforeProof, "utf8"));
  const after = JSON.parse(readFileSync(afterProof, "utf8"));
  assert.notEqual(before.bootSessionId, after.bootSessionId, "task proof omitted real boot-session identity");
  assert.equal(before.taskXmlSha256, after.taskXmlSha256);
  assert.equal(before.actionSha256, after.actionSha256);
  assert.equal(after.lastTaskResult, 0);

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
  const interrupted = controller(cwd, "freeze", freezeArgs, { ...afterEnv, WEDIG_FREEZE_INTERRUPT_AFTER: "manifest" });
  assert.notEqual(interrupted.status, 0);
  assert.match(interrupted.stderr, /freeze-interrupted/);
  const stagedTransactionPath = path.join(cwd, ".data", "phase5-freeze", "transaction.json");
  assert.equal(existsSync(stagedTransactionPath), true);
  const stagedTransaction = JSON.parse(readFileSync(stagedTransactionPath, "utf8"));
  assert.match(stagedTransaction.proofBindingSha256, /^[a-f0-9]{64}$/);
  assert.match(stagedTransaction.settingsPathSha256, /^[a-f0-9]{64}$/);
  assert.equal(stagedTransaction.nodeExecutableSha256, committed.value.nodeExecutableSha256);
  assert.match(stagedTransaction.ciEvidenceSha256, /^[a-f0-9]{64}$/);
  assert.equal(stagedTransaction.ciReceiptSha256, committed.value.ciReceiptSha256);
  assert.match(stagedTransaction.ciSelectorSha256, /^[a-f0-9]{64}$/);
  assert.match(stagedTransaction.taskProofBeforePathSha256, /^[a-f0-9]{64}$/);
  assert.match(stagedTransaction.taskProofAfterPathSha256, /^[a-f0-9]{64}$/);
  assert.match(stagedTransaction.traceSha256, /^[a-f0-9]{64}$/);
  assert.equal(stagedTransaction.footage[0].alias, "recording-01");
  const resumed = controller(cwd, "freeze", freezeArgs, afterEnv);
  assert.equal(resumed.status, 0, `${resumed.stderr || resumed.stdout}\n${git(cwd, "status", "--short")}`);
  const frozenManifest = JSON.parse(readFileSync(prepared.manifestPath, "utf8"));
  assert.equal(frozenManifest.frozen, true);
  assert.equal(frozenManifest.frozenAt, frozenAt);
  assert.match(JSON.parse(readFileSync(uatPath, "utf8")).candidate.frozenManifestSha256, /^[a-f0-9]{64}$/);

  const transactionPath = path.join(cwd, ".data", "phase5-freeze", "transaction.json");
  const transactionBytes = readFileSync(transactionPath);
  rmSync(transactionPath);
  const manualReadiness = path.join(fixtureRoot, `manual-readiness-${randomUUID()}.frozen`);
  readyOutput(manualReadiness, "frozen", prepared.manifest.releaseId);
  const manualFreeze = controller(cwd, "verify-frozen", ["--SettingsPath", settingsPath, "--frozen-readiness", manualReadiness, ...proofArgs(tracePath, footagePath)], afterEnv);
  assert.notEqual(manualFreeze.status, 0, "manual manifest/UAT/readiness passed without a published freeze transaction");
  assert.match(manualFreeze.stderr, /freeze-transaction-missing/);
  writeFileSync(transactionPath, transactionBytes);
  const frozenReadiness = path.join(cwd, ".data", "wedig-readiness.json");
  const candidateReuse = controller(cwd, "verify-frozen", ["--SettingsPath", settingsPath, "--frozen-readiness", candidateReadiness, ...proofArgs(tracePath, footagePath)], afterEnv);
  assert.notEqual(candidateReuse.status, 0, "candidate readiness was reused as frozen Ready");
  const verified = controller(cwd, "verify-frozen", ["--SettingsPath", settingsPath, "--frozen-readiness", frozenReadiness, ...proofArgs(tracePath, footagePath)], afterEnv);
  assert.equal(verified.status, 0, verified.stderr || verified.stdout);
  const verifiedTransaction = JSON.parse(readFileSync(transactionPath, "utf8"));
  assert.equal(verifiedTransaction.status, "published");
  assert.match(verifiedTransaction.frozenReadiness.sha256, /^[a-f0-9]{64}$/);
  assert.equal(verifiedTransaction.frozenReadiness.settingsSha256, verifiedTransaction.settingsSha256);
  assert.equal(verifiedTransaction.frozenReadiness.nodeExecutableSha256, verifiedTransaction.nodeExecutableSha256);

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
