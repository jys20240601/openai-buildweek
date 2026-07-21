import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";

type Json = Record<string, unknown>;

function digest(bytes: Buffer | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

function relative(root: string, file: string) {
  return path.relative(root, file).replaceAll(path.sep, "/");
}

function recordDigest(record: Json) {
  const digestable = { ...record };
  delete digestable.recordDigest;
  return digest(`${JSON.stringify(digestable)}\n`);
}

function canonical(value: unknown) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function pathDigest(file: string) {
  const canonicalPath = realpathSync(file);
  return digest(process.platform === "win32" ? canonicalPath.toLowerCase() : canonicalPath);
}

export function createPhase6Fixture({
  root,
  outputRoot,
  templatePath,
  scenariosPath,
  rubricPath,
}: {
  root: string;
  outputRoot: string;
  templatePath: string;
  scenariosPath: string;
  rubricPath: string;
}) {
  mkdirSync(outputRoot, { recursive: true });
  const evidenceRoot = path.join(outputRoot, "evidence");
  mkdirSync(evidenceRoot, { recursive: true });

  const provenancePath = "tests/fixtures/phase6/provenance/wedig-release-r4.json";
  const evidenceCommit = execFileSync("git", ["log", "-1", "--format=%H", "--", provenancePath], { cwd: root, encoding: "utf8" }).trim();
  const provenanceBytes = Buffer.from(execFileSync("git", ["show", `${evidenceCommit}:${provenancePath}`], { cwd: root }));
  const provenance = JSON.parse(provenanceBytes.toString("utf8")) as Json;
  const sourceCommit = provenance.sourceCommit as string;
  const versions = provenance.versions as Json;
  const releaseId = provenance.releaseId as string;
  const buildId = provenance.buildId as string;
  const frozenAt = "2026-07-22T00:00:00.000Z";
  const releaseBytes = Buffer.from(canonical({ ...provenance, frozen: true, frozenAt }));
  const releasePath = path.join(outputRoot, "wedig-release.json");
  writeFileSync(releasePath, releaseBytes);
  const releaseSha256 = digest(releaseBytes);
  const releaseDigestPath = path.join(outputRoot, "wedig-release.json.sha256");
  writeFileSync(releaseDigestPath, `${releaseSha256}\n`);
  const freezeRoot = path.join(outputRoot, "phase5-freeze");
  mkdirSync(freezeRoot, { recursive: true });
  const candidateSha256 = digest(provenanceBytes);
  const stagedCandidatePath = path.join(freezeRoot, "candidate.json");
  const stagedCandidateDigestPath = path.join(freezeRoot, "candidate.json.sha256");
  const stagedFrozenPath = path.join(freezeRoot, "frozen.json");
  const stagedFrozenDigestPath = path.join(freezeRoot, "frozen.json.sha256");
  writeFileSync(stagedCandidatePath, provenanceBytes);
  writeFileSync(stagedCandidateDigestPath, `${candidateSha256}\n`);
  writeFileSync(stagedFrozenPath, releaseBytes);
  writeFileSync(stagedFrozenDigestPath, `${releaseSha256}\n`);

  const externalUatPath = path.join(outputRoot, "05-EXTERNAL-UAT.md");
  const stagedUatPath = path.join(freezeRoot, "external-uat.md");
  const uatBytes = Buffer.from(`# Phase 5 R4 External UAT\n\n\`\`\`json\n${JSON.stringify({
    schemaVersion: 1,
    candidate: { manifestSha256: candidateSha256, frozenManifestSha256: releaseSha256 },
    timing: { endedAt: "2026-07-21T23:58:00.000Z", rebootEndedAt: "2026-07-21T23:59:00.000Z" },
    result: "passed",
  }, null, 2)}\n\`\`\`\n`);
  writeFileSync(externalUatPath, uatBytes);
  writeFileSync(stagedUatPath, uatBytes);

  const nodeExecutableSha256 = digest(readFileSync(process.execPath));
  const settingsPath = path.join(outputRoot, "production-settings.json");
  writeFileSync(settingsPath, canonical({
    projectRoot: root,
    outputDir: path.join(root, "02. output"),
    port: 3108,
    databasePath: path.join(outputRoot, "fixture.sqlite"),
    artifactRoot: path.join(outputRoot, "artifacts"),
    skipOAuthCheck: false,
    startupTimeoutSeconds: 30,
    expectedBuildId: buildId,
    expectedSchemaVersion: Number(versions.schema),
    localOrigin: "http://127.0.0.1:3108",
    publicOrigin: "https://wedig.dev",
    nodeExecutableSha256,
    server: { executable: process.execPath, arguments: ["next", "start", "--hostname", "0.0.0.0", "--port", "3108"] },
    tunnel: { executable: "cloudflared.exe", configPath: "config.yml", name: "wedig-prod", arguments: ["tunnel", "run", "wedig-prod"], metricsUrl: "http://127.0.0.1:20242/metrics" },
  }));
  const settingsSha256 = digest(readFileSync(settingsPath));
  const taskIdentitySha256 = digest("phase5-r4-task-identity");
  const taskProofBeforePath = path.join(outputRoot, "task-proof-before.json");
  const taskProofAfterPath = path.join(outputRoot, "task-proof-after.json");
  const taskProof = (observedAt: string, bootSessionId: string, lastBootAt: string) => ({
    schemaVersion: 1, observedAt, releaseId, buildId, settingsSha256, taskIdentitySha256,
    serverNodeVersion: "v22.23.1", nodeExecutableSha256,
    taskXmlSha256: digest("phase5-r4-task-xml"), actionSha256: digest("phase5-r4-task-action"),
    bootSessionId, lastBootAt, lastRunAt: observedAt, lastTaskResult: 0, status: "exact",
  });
  writeFileSync(taskProofBeforePath, canonical(taskProof("2026-07-21T23:57:00.000Z", digest("boot-before"), "2026-07-21T20:00:00.000Z")));
  writeFileSync(taskProofAfterPath, canonical(taskProof("2026-07-21T23:59:30.000Z", digest("boot-after"), "2026-07-21T23:58:30.000Z")));

  const checks = ["application", "database", "artifactStorage", "connectorCompatibility", "publicOrigin"];
  const candidateReadinessPath = path.join(outputRoot, "wedig-readiness.candidate");
  writeFileSync(candidateReadinessPath, canonical({
    schemaVersion: 1, releaseId, observedAt: "2026-07-21T23:59:35.000Z", mode: "candidate", ready: true,
    rows: checks.map((key) => ({ key, state: "ready" })),
  }));
  const tracePath = path.join(outputRoot, "phase5-trace.json");
  const footagePath = path.join(outputRoot, "phase5-footage.mp4");
  writeFileSync(tracePath, canonical({ schemaVersion: 1, releaseId, result: "passed" }));
  writeFileSync(footagePath, Buffer.from("sanitized phase5 fixture footage bytes\n"));
  const frozenReadinessPath = path.join(outputRoot, "wedig-readiness.json");
  const collectedAt = "2026-07-22T00:00:10.000Z";
  writeFileSync(frozenReadinessPath, canonical({
    schemaVersion: 1, releaseId, observedAt: collectedAt,
    checks: Object.fromEntries(checks.map((key) => [key, { state: "ready" }])),
  }));

  const ciReceipt = {
    schemaVersion: 1,
    artifactName: "phase5-node22-evidence",
    workflowPath: ".github/workflows/ci.yml",
    eventName: "push",
    branch: `phase5-candidate/${sourceCommit.slice(0, 12)}`,
    headSha: sourceCommit,
    runId: 6001,
    runAttempt: 1,
    conclusion: "success",
    runner: { os: "Windows", architecture: "X64" },
    nodeVersion: "v22.23.1",
    nodeExecutableSha256,
    steps: { npmCi: "passed", dependencyTree: "passed", chromiumInstall: "passed", testRelease: "passed", schedulerRoundTrip: "passed" },
    completedAt: "2026-07-21T23:55:00.000Z",
  };
  const ciEvidence = {
    ...ciReceipt,
    repository: "fixture/wedig",
    artifactId: 6002,
    artifactExpiresAt: "2026-08-21T23:55:00.000Z",
    ciReceiptSha256: digest(canonical(ciReceipt)),
  };
  const ciEvidencePath = path.join(outputRoot, "05-CI-EVIDENCE.json");
  writeFileSync(ciEvidencePath, canonical(ciEvidence));
  const ciSelectorSha256 = digest(canonical({
    repository: ciEvidence.repository,
    runId: ciEvidence.runId,
    runAttempt: ciEvidence.runAttempt,
    artifactId: ciEvidence.artifactId,
    headSha: ciEvidence.headSha,
    artifactExpiresAt: ciEvidence.artifactExpiresAt,
    nodeExecutableSha256: ciEvidence.nodeExecutableSha256,
  }));
  const footage = [{ alias: "main-demo", pathSha256: pathDigest(footagePath), sha256: digest(readFileSync(footagePath)) }];
  const proofFields = {
    settingsPathSha256: pathDigest(settingsPath),
    settingsSha256,
    nodeExecutableSha256,
    ciEvidenceSha256: digest(canonical(ciEvidence)),
    ciReceiptSha256: ciEvidence.ciReceiptSha256,
    ciSelectorSha256,
    taskProofBeforePathSha256: pathDigest(taskProofBeforePath),
    taskProofBeforeSha256: digest(readFileSync(taskProofBeforePath)),
    taskProofAfterPathSha256: pathDigest(taskProofAfterPath),
    taskProofAfterSha256: digest(readFileSync(taskProofAfterPath)),
    candidateReadinessPathSha256: pathDigest(candidateReadinessPath),
    candidateReadinessSha256: digest(readFileSync(candidateReadinessPath)),
    tracePathSha256: pathDigest(tracePath),
    traceSha256: digest(readFileSync(tracePath)),
    footage,
  };
  const freezeTransactionPath = path.join(freezeRoot, "transaction.json");
  writeFileSync(freezeTransactionPath, canonical({
    schemaVersion: 1,
    status: "published",
    sourceCommit,
    evidenceCommit,
    releaseId,
    candidateManifestSha256: candidateSha256,
    frozenManifestSha256: releaseSha256,
    beforeUatSha256: digest("phase5-r4-before-uat"),
    afterUatSha256: digest(uatBytes),
    frozenAt,
    ...proofFields,
    proofBindingSha256: digest(canonical(proofFields)),
    frozenReadiness: {
      pathSha256: pathDigest(frozenReadinessPath),
      sha256: digest(readFileSync(frozenReadinessPath)),
      settingsSha256,
      nodeExecutableSha256,
      collectedAt,
    },
  }));

  const draftBytes = readFileSync(scenariosPath);
  const rubricBytes = readFileSync(rubricPath);
  const draft = JSON.parse(draftBytes.toString("utf8")) as Json;
  const issuedFixtureRoot = path.join(root, "tests", "fixtures", "phase6", "issued");
  const issuedCurrentPath = path.join(issuedFixtureRoot, "current.json");
  const issuedPointer = JSON.parse(readFileSync(issuedCurrentPath, "utf8")) as Json;
  const issuedPath = path.join(issuedFixtureRoot, issuedPointer.archive as string);
  const issuedBytes = readFileSync(issuedPath);
  const issued = JSON.parse(issuedBytes.toString("utf8")) as Json;
  const issuedSha256 = digest(issuedBytes);
  if (issuedSha256 !== issuedPointer.sha256 || (issued.binding as Json).manifestSha256 !== releaseSha256) {
    throw new Error("invalid committed Phase 6 issued fixture");
  }
  const issuedCommit = execFileSync("git", ["log", "-1", "--format=%H", "--", relative(root, issuedPath)], { cwd: root, encoding: "utf8" }).trim();
  const binding = issued.binding as Json;

  function fileEvidence(ref: string, kind: string, revision: number | null, file: string) {
    const bytes = readFileSync(file);
    return {
      ref,
      kind,
      sha256: digest(bytes),
      byteSize: bytes.byteLength,
      revision,
      source: { type: "local", path: relative(root, file) },
    };
  }

  function bytesEvidence(ref: string, kind: string, revision: number | null, fileName: string, bytes: Buffer | string) {
    const file = path.join(evidenceRoot, fileName);
    writeFileSync(file, bytes);
    return fileEvidence(ref, kind, revision, file);
  }

  function dossier() {
    const value = JSON.parse(
      readFileSync(templatePath, "utf8")
        .replaceAll("__SCENARIO_SHA256__", digest(draftBytes))
        .replaceAll("__RUBRIC_SHA256__", digest(rubricBytes))
        .replaceAll("release:release-phase5-001", `release:${releaseId}`),
    ) as Json;
    value.issuedContractSha256 = issuedSha256;
    value.claimStatus = "approved";
    value.versionBinding = structuredClone(binding);
    value.injections = { seededDefect: null, permission: null, forgery: null, recovery: null };

    const terminal = value.terminalOutcome as Json;
    terminal.stopCondition = "published";
    terminal.humanDecisionRef = "publication:publication-001";

    const attempts = value.attempts as Json;
    const record = (attempts.records as Json[])[0];
    record.sequence = 1;
    record.stopCondition = "published";
    record.previousDigest = "0".repeat(64);
    record.taskAlias = "task-001";
    record.runAlias = "run-001";
    record.recordDigest = recordDigest(record);
    attempts.registeredDenominator = 1;
    attempts.blocked = 0;
    attempts.interrupted = 0;
    attempts.rejected = 0;
    attempts.ledgerEvidenceRef = "ledger:TYP-SW-WEDIG";

    const artifactBytes = Buffer.from("# Fixture artifact\n\nReviewed Phase 6 fixture output.\n");
    const artifact = value.artifact as Json;
    artifact.sha256 = digest(artifactBytes);
    artifact.byteSize = artifactBytes.byteLength;

    const publicationBytes = Buffer.from(`${JSON.stringify({
      decision: "publish",
      humanPersonAlias: "person-host-001",
      artifactAlias: "artifact-001",
      revision: 1,
      eventRef: "event:terminal-001",
    })}\n`);
    const ledgerBytes = Buffer.from(`${JSON.stringify({
      schemaVersion: "wedig.phase6.attempt-ledger.v1",
      scenarioId: "TYP-SW-WEDIG",
      issuedContractSha256: issuedSha256,
      registeredDenominator: 1,
      records: attempts.records,
      headDigest: record.recordDigest,
    })}\n`);
    attempts.ledgerSha256 = digest(ledgerBytes);

    value.evidenceIndex = [
      fileEvidence("scenario:TYP-SW-WEDIG", "scenario", 1, scenariosPath),
      fileEvidence("rubric:buildweek-evidence-v1", "rubric", 1, rubricPath),
      fileEvidence(`issued:${issuedSha256}`, "issued-contract", 1, issuedPath),
      fileEvidence(`release:${releaseId}`, "release", 1, releasePath),
      bytesEvidence("event:terminal-001", "event", 42, "terminal-event.json", `${JSON.stringify({
        eventType: "artifact.publication_decided", sequence: 42, artifactAlias: "artifact-001", revision: 1,
        sha256: artifact.sha256, publicationRef: "publication:publication-001", ledgerSha256: attempts.ledgerSha256,
      })}\n`),
      bytesEvidence("task:task-001", "task", 1, "task.json", `${JSON.stringify({ taskAlias: "task-001", runAlias: "run-001", attemptId: "attempt-001" })}\n`),
      bytesEvidence("artifact:artifact-001:r1", "artifact", 1, "artifact.md", artifactBytes),
      bytesEvidence("review:review-001", "review", 1, "review.json", `${JSON.stringify({
        reviewerPersonAlias: "person-reviewer-001", artifactAlias: "artifact-001", revision: 1, decision: "approved",
        seededDefectDetected: null, publicationBlockedBeforeFix: null,
      })}\n`),
      bytesEvidence("publication:publication-001", "publication", 1, "publication.json", publicationBytes),
      bytesEvidence("ledger:TYP-SW-WEDIG", "attempt-ledger", 1, "attempt-ledger.json", ledgerBytes),
    ];
    return value;
  }

  function syncAttemptLedger(value: Json) {
    const attempts = value.attempts as Json;
    let previousDigest = "0".repeat(64);
    for (const [index, record] of (attempts.records as Json[]).entries()) {
      record.sequence = index + 1;
      record.previousDigest = previousDigest;
      record.recordDigest = recordDigest(record);
      previousDigest = record.recordDigest as string;
    }
    const ledgerBytes = Buffer.from(`${JSON.stringify({
      schemaVersion: "wedig.phase6.attempt-ledger.v1",
      scenarioId: value.scenarioId,
      issuedContractSha256: value.issuedContractSha256,
      registeredDenominator: attempts.registeredDenominator,
      records: attempts.records,
      headDigest: previousDigest,
    })}\n`);
    const evidence = (value.evidenceIndex as Json[]).find((entry) => entry.ref === attempts.ledgerEvidenceRef);
    if (!evidence) throw new Error("missing fixture ledger evidence");
    const source = evidence.source as Json;
    const file = path.resolve(root, source.path as string);
    writeFileSync(file, ledgerBytes);
    evidence.sha256 = digest(ledgerBytes);
    evidence.byteSize = ledgerBytes.byteLength;
    attempts.ledgerSha256 = evidence.sha256;
  }

  function syncTerminalEvidence(value: Json) {
    const terminal = value.terminalOutcome as Json;
    const attempts = value.attempts as Json;
    const artifact = value.artifact as Json;
    const evidence = (value.evidenceIndex as Json[]).find((entry) => entry.ref === terminal.eventRef);
    if (!evidence) throw new Error("missing fixture terminal evidence");
    const source = evidence.source as Json;
    const bytes = Buffer.from(`${JSON.stringify({
      eventType: terminal.eventType,
      sequence: terminal.eventSequence,
      artifactAlias: artifact.artifactAlias,
      revision: artifact.revision,
      sha256: artifact.sha256,
      publicationRef: terminal.humanDecisionRef,
      ledgerSha256: attempts.ledgerSha256,
    })}\n`);
    writeFileSync(path.resolve(root, source.path as string), bytes);
    evidence.sha256 = digest(bytes);
    evidence.byteSize = bytes.byteLength;
  }

  function syncIssuedEvidence(value: Json, file = issuedPath) {
    const bytes = readFileSync(file);
    const sha256 = digest(bytes);
    const evidence = (value.evidenceIndex as Json[]).find((entry) => entry.kind === "issued-contract");
    if (!evidence) throw new Error("missing fixture issued evidence");
    evidence.ref = `issued:${sha256}`;
    evidence.sha256 = sha256;
    evidence.byteSize = bytes.byteLength;
    evidence.source = { type: "local", path: relative(root, file) };
  }

  function releaseArgs(overrides: {
    releasePath?: string;
    releaseDigestPath?: string;
    freezeTransactionPath?: string;
    issuedCommit?: string;
    stagedFrozenPath?: string;
  } = {}) {
    return [
      "--release-manifest", overrides.releasePath ?? releasePath,
      "--release-digest", overrides.releaseDigestPath ?? releaseDigestPath,
      "--freeze-transaction", overrides.freezeTransactionPath ?? freezeTransactionPath,
      "--external-uat", externalUatPath,
      "--staged-uat", stagedUatPath,
      "--staged-candidate", stagedCandidatePath,
      "--staged-candidate-digest", stagedCandidateDigestPath,
      "--staged-frozen", overrides.stagedFrozenPath ?? stagedFrozenPath,
      "--staged-frozen-digest", stagedFrozenDigestPath,
      "--settings", settingsPath,
      "--ci-evidence", ciEvidencePath,
      "--task-proof-before", taskProofBeforePath,
      "--task-proof-after", taskProofAfterPath,
      "--candidate-readiness", candidateReadinessPath,
      "--trace", tracePath,
      "--footage", `main-demo=${footagePath}`,
      "--frozen-readiness", frozenReadinessPath,
      "--candidate-git-path", provenancePath,
      "--issued-commit", overrides.issuedCommit ?? issuedCommit,
    ];
  }

  return {
    dossier,
    syncAttemptLedger,
    syncTerminalEvidence,
    syncIssuedEvidence,
    issued,
    issuedPath,
    issuedSha256,
    releasePath,
    releaseDigestPath,
    freezeTransactionPath,
    releaseSha256,
    sourceCommit,
    evidenceCommit,
    candidateGitPath: provenancePath,
    issuedCommit,
    issuedCurrentPath,
    externalUatPath,
    stagedUatPath,
    stagedCandidatePath,
    stagedCandidateDigestPath,
    stagedFrozenPath,
    stagedFrozenDigestPath,
    settingsPath,
    ciEvidencePath,
    taskProofBeforePath,
    taskProofAfterPath,
    candidateReadinessPath,
    tracePath,
    footagePath,
    frozenReadinessPath,
    releaseArgs,
  };
}
