import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { createPhase6Fixture } from "./fixtures/phase6/dossier-fixture";

type Json = Record<string, unknown>;
type Result = SpawnSyncReturns<string>;

const root = path.resolve(".");
const assembler = path.join(root, "scripts", "phase6-score-pack.mjs");
test.describe.configure({ mode: "serial" });
const outputRoot = mkdtempSync(path.join(root, "test-results", "phase6-score-pack-"));
const fixture = createPhase6Fixture({
  root,
  outputRoot: path.join(outputRoot, "phase5"),
  templatePath: path.join(root, "tests", "fixtures", "phase6", "valid-dossier-template.json"),
  scenariosPath: path.join(root, "evaluation", "scenarios-v1.json"),
  rubricPath: path.join(root, "evaluation", "rubric-v1.json"),
});

function canonical(value: unknown) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function digest(bytes: Buffer | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

function write(name: string, value: unknown) {
  const file = path.join(outputRoot, `${name}.json`);
  writeFileSync(file, canonical(value));
  return file;
}

function relative(file: string) {
  return path.relative(root, file).replaceAll(path.sep, "/");
}

function writeDetached(file: string, value: unknown) {
  const bytes = Buffer.from(canonical(value));
  writeFileSync(file, bytes);
  writeFileSync(`${file}.sha256`, `${digest(bytes)}\n`);
  return file;
}

function run(args: string[]): Result {
  return spawnSync(process.execPath, [assembler, ...args], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 4 * 1024 * 1024,
  });
}

function expectRejected(result: Result, code: string) {
  expect(result.status).not.toBe(0);
  expect(result.stderr.trim()).toBe(`PHASE6_SCORE_PACK_INVALID:${code}`);
}

const proof = {
  schemaVersion: "wedig.phase6.score-pack-proof.v1",
  scenariosPath: path.join(root, "evaluation", "scenarios-v1.json"),
  rubricPath: path.join(root, "evaluation", "rubric-v1.json"),
  issuedPath: fixture.issuedPath,
  issuedCommit: fixture.issuedCommit,
  releaseManifestPath: fixture.releasePath,
  releaseDigestPath: fixture.releaseDigestPath,
  freezeTransactionPath: fixture.freezeTransactionPath,
  externalUatPath: fixture.externalUatPath,
  stagedUatPath: fixture.stagedUatPath,
  stagedCandidatePath: fixture.stagedCandidatePath,
  stagedCandidateDigestPath: fixture.stagedCandidateDigestPath,
  stagedFrozenPath: fixture.stagedFrozenPath,
  stagedFrozenDigestPath: fixture.stagedFrozenDigestPath,
  settingsPath: fixture.settingsPath,
  ciEvidencePath: fixture.ciEvidencePath,
  taskProofBeforePath: fixture.taskProofBeforePath,
  taskProofAfterPath: fixture.taskProofAfterPath,
  candidateReadinessPath: fixture.candidateReadinessPath,
  tracePath: fixture.tracePath,
  footage: [{ alias: "main-demo", path: fixture.footagePath }],
  frozenReadinessPath: fixture.frozenReadinessPath,
  candidateGitPath: fixture.candidateGitPath,
};
const proofPath = write("proof", proof);
const freezeProof = {
  ...proof,
  schemaVersion: "wedig.phase6.score-pack-freeze-proof.v1",
} as Json;
delete freezeProof.issuedPath;
delete freezeProof.issuedCommit;
const freezeProofPath = write("freeze-proof", freezeProof);
const packetRoot = path.join(outputRoot, "packet");
const packetPath = path.join(packetRoot, "operator-packet.json");
const reducedScenarioIds = [
  "TYP-SW-WEDIG",
  "TYP-GAME-WEDIG",
  "EDG-UE-WEDIG",
  "ADV-GSFORGE-SEEDED",
  "EDG-DEVGAMM-RECOVERY",
];

function evidenceEntry(value: Json, ref: string) {
  return (value.evidenceIndex as Json[]).find((entry) => entry.ref === ref) as Json;
}

function rewriteEvidence(value: Json, ref: string, observed: unknown) {
  const entry = evidenceEntry(value, ref);
  const file = path.resolve(root, ((entry.source as Json).path as string));
  const bytes = Buffer.from(`${JSON.stringify(observed)}\n`);
  writeFileSync(file, bytes);
  entry.sha256 = digest(bytes);
  entry.byteSize = bytes.byteLength;
}

function appendEvidence(value: Json, fixtureRoot: string, ref: string, observed: unknown) {
  const file = path.join(fixtureRoot, `${ref.replaceAll(/[^a-z0-9-]/gi, "-")}.json`);
  const bytes = Buffer.from(`${JSON.stringify(observed)}\n`);
  writeFileSync(file, bytes);
  (value.evidenceIndex as Json[]).push({
    ref,
    kind: "injection",
    sha256: digest(bytes),
    byteSize: bytes.byteLength,
    revision: 1,
    source: { type: "local", path: relative(file) },
  });
}

function reducedDossier(scenarioId: string, index: number) {
  const fixtureRoot = path.join(outputRoot, `reduced-${index}`);
  const local = createPhase6Fixture({
    root,
    outputRoot: fixtureRoot,
    templatePath: path.join(root, "tests", "fixtures", "phase6", "valid-dossier-template.json"),
    scenariosPath: path.join(root, "evaluation", "scenarios-v1.json"),
    rubricPath: path.join(root, "evaluation", "rubric-v1.json"),
  });
  let value = local.dossier();
  value = JSON.parse(JSON.stringify(value).replaceAll("TYP-SW-WEDIG", scenarioId)) as Json;
  const registered = (local.issued.attemptRegistry as Json[]).find((entry) => entry.scenarioId === scenarioId) as Json;
  const attemptId = (registered.expectedAttemptIds as string[])[0];
  const attempts = value.attempts as Json;
  const record = (attempts.records as Json[])[0];
  const artifact = value.artifact as Json;
  record.attemptId = attemptId;
  artifact.producingAttemptId = attemptId;
  rewriteEvidence(value, `task:${record.taskAlias}`, { taskAlias: record.taskAlias, runAlias: record.runAlias, attemptId });

  if (scenarioId === "EDG-UE-WEDIG") {
    record.stopCondition = "published-with-limitation";
    (value.terminalOutcome as Json).stopCondition = "published-with-limitation";
  }
  if (scenarioId === "ADV-GSFORGE-SEEDED") {
    value.claimStatus = "observed-failure";
    value.claims = [];
    record.status = "failed";
    record.failureClass = "seeded-defect-not-corrected";
    record.terminalEventType = "artifact.review_failed";
    record.stopCondition = "failed";
    attempts.succeeded = 0;
    attempts.failed = 1;
    const terminal = value.terminalOutcome as Json;
    terminal.state = "failed";
    terminal.eventType = record.terminalEventType;
    terminal.stopCondition = "failed";
    terminal.humanDecisionRef = null;
    const review = value.review as Json;
    review.decision = "changes-requested";
    review.seededDefectDetected = false;
    review.publicationBlockedBeforeFix = false;
    rewriteEvidence(value, review.evidenceRef as string, {
      reviewerPersonAlias: review.reviewerPersonAlias,
      artifactAlias: review.artifactAlias,
      revision: review.revision,
      decision: review.decision,
      seededDefectDetected: false,
      publicationBlockedBeforeFix: false,
    });
    value.evidenceIndex = (value.evidenceIndex as Json[]).filter((entry) => entry.kind !== "publication");
    const evaluation = value.evaluation as Json;
    (evaluation.humanConfirmation as Json).decision = "rejected";
    for (const criterion of evaluation.criteria as Json[]) {
      criterion.citations = (criterion.citations as Json[]).filter((citation) => citation.kind !== "publication");
      for (const check of criterion.checks as Json[]) {
        if (check.checkId === "human-publication-recorded") {
          check.status = "failed";
          check.evidenceRef = review.evidenceRef;
        }
      }
    }
    const defectiveReviewRef = "injection:seeded-defective-review";
    const preFixRef = "injection:seeded-pre-fix";
    appendEvidence(value, fixtureRoot, defectiveReviewRef, {
      variant: "defective-review",
      defectId: "GSF-DEFECT-01",
      revision: artifact.revision,
      sha256: artifact.sha256,
      detected: false,
    });
    appendEvidence(value, fixtureRoot, preFixRef, {
      variant: "pre-fix-publication",
      revision: artifact.revision,
      published: false,
    });
    (value.injections as Json).seededDefect = {
      defectId: "GSF-DEFECT-01",
      defectiveRevision: artifact.revision,
      defectiveSha256: artifact.sha256,
      defectiveArtifactRef: artifact.evidenceRef,
      defectiveReviewRef,
      preFixPublicationRef: preFixRef,
      correctedRevision: null,
      correctedSha256: null,
      correctedArtifactRef: null,
      correctedReviewRef: null,
      finalPublicationRef: null,
    };
  }
  if (scenarioId === "EDG-DEVGAMM-RECOVERY") {
    const failureRef = "injection:recovery-failure";
    const recoveryRef = "injection:recovery-success";
    const interruptedAt = "2026-07-22T00:05:00.000Z";
    const recoveredAt = "2026-07-22T00:06:00.000Z";
    appendEvidence(value, fixtureRoot, failureRef, {
      variant: "interruption", taskAlias: record.taskAlias, runAlias: "run-before-recovery", occurredAt: interruptedAt,
    });
    appendEvidence(value, fixtureRoot, recoveryRef, {
      variant: "recovery", taskAlias: record.taskAlias, runAlias: "run-after-recovery", occurredAt: recoveredAt,
    });
    (value.injections as Json).recovery = {
      interruptedAt,
      recoveredAt,
      taskAlias: record.taskAlias,
      beforeRunAlias: "run-before-recovery",
      afterRunAlias: "run-after-recovery",
      failureRef,
      recoveryRef,
    };
    (value.metrics as Json).recovery = {
      injected: true,
      recovered: true,
      recoveryMs: 60000,
      preservedFailureRecords: 1,
      acceptedDuplicateEffects: 0,
    };
  }
  local.syncAttemptLedger(value);
  local.syncTerminalEvidence(value);
  const file = path.join(fixtureRoot, `${scenarioId}.json`);
  return writeDetached(file, value);
}

function reducedJudgeAttempt() {
  const evidenceRoot = path.join(outputRoot, "reduced-judge-evidence");
  mkdirSync(evidenceRoot, { recursive: true });
  const actions = ["open-site", "join-room", "connect-codex", "execute-task", "review-result", "inspect-evidence"];
  const evidenceIndex = actions.map((action, index) => {
    const file = path.join(evidenceRoot, `${index + 1}-${action}.txt`);
    writeFileSync(file, `${action} observed\n`);
    const bytes = readFileSync(file);
    return { ref: `reduced-judge:${index + 1}`, path: relative(file), sha256: digest(bytes), byteSize: bytes.byteLength };
  });
  const value = {
    schemaVersion: "wedig.phase6.judge-attempt.v1",
    attemptId: "judge-attempt-reduced-pack-001",
    issuedContractSha256: fixture.issuedSha256,
    releaseManifestSha256: fixture.releaseSha256,
    rubricSha256: digest(readFileSync(path.join(root, "evaluation", "rubric-v1.json"))),
    startedAt: "2026-07-22T00:10:00.000Z",
    completedAt: "2026-07-22T00:18:30.000Z",
    status: "succeeded",
    elapsedMs: 510000,
    identity: { personAlias: "person-judge-reduced-001", githubAlias: "github-judge-reduced-001", agentAlias: "agent-judge-reduced-001" },
    steps: actions.map((action, index) => ({ sequence: index + 1, action, status: "passed", evidenceRef: `reduced-judge:${index + 1}` })),
    evidenceIndex,
    limitations: ["One observed clean-reader attempt; no general onboarding guarantee."],
  };
  return writeDetached(path.join(outputRoot, "reduced-judge.json"), value);
}

function observedFactsFromDossier(file: string, name: string) {
  const value = JSON.parse(readFileSync(file, "utf8")) as Json;
  const attempts = value.attempts as Json;
  const artifact = value.artifact as Json;
  const metrics = value.metrics as Json;
  const terminal = value.terminalOutcome as Json;
  const review = value.review as Json;
  const latest = (attempts.records as Json[]).at(-1) as Json;
  const generatedRefs = new Set([
    attempts.ledgerEvidenceRef,
    terminal.eventRef,
    `task:${latest.taskAlias}`,
    review.evidenceRef,
    terminal.humanDecisionRef,
  ]);
  const evidence = (value.evidenceIndex as Json[])
    .filter((entry) => !["scenario", "rubric", "issued-contract", "release"].includes(entry.kind as string))
    .filter((entry) => !generatedRefs.has(entry.ref))
    .map((entry) => ({ ref: entry.ref, kind: entry.kind, revision: entry.revision, path: (entry.source as Json).path }));
  return write(name, {
    schemaVersion: "wedig.phase6.dossier-observations.v1",
    kind: "dossier",
    scenarioId: value.scenarioId,
    claimStatus: value.claimStatus,
    identities: value.identities,
    terminalOutcome: value.terminalOutcome,
    attempts: {
      records: (attempts.records as Json[]).map((record) => ({
        attemptId: record.attemptId,
        status: record.status,
        startedAt: record.startedAt,
        endedAt: record.endedAt,
        terminalEventType: record.terminalEventType,
        stopCondition: record.stopCondition,
        allowedHumanInterventions: record.allowedHumanInterventions,
        failureClass: record.failureClass,
        taskAlias: record.taskAlias,
        runAlias: record.runAlias,
      })),
    },
    artifact: {
      artifactAlias: artifact.artifactAlias,
      revision: artifact.revision,
      producingAttemptId: artifact.producingAttemptId,
      evidenceRef: artifact.evidenceRef,
    },
    review: value.review,
    evaluation: value.evaluation,
    metrics: {
      manualHandoffs: metrics.manualHandoffs,
      independentlyReviewedOutputs: metrics.independentlyReviewedOutputs,
      escapedDefects: metrics.escapedDefects,
      recovery: metrics.recovery,
      adversarial: metrics.adversarial,
    },
    injections: value.injections,
    claims: value.claims,
    evidence,
  });
}

function assembleReducedDossiers(suffix: string, offset: number) {
  return reducedScenarioIds.map((scenarioId, index) => {
    const source = reducedDossier(scenarioId, offset + index);
    const facts = observedFactsFromDossier(source, `assembled-facts-${suffix}-${index}`);
    const output = path.join(outputRoot, `assembled-${suffix}-${scenarioId}.json`);
    const result = run(["assemble", "--packet", packetPath, "--proof", proofPath, "--facts", facts, "--output", output]);
    expect(result.status, result.stderr).toBe(0);
    return output;
  });
}

function assembleReducedJudge(suffix: string) {
  const source = JSON.parse(readFileSync(reducedJudgeAttempt(), "utf8")) as Json;
  const facts = write(`assembled-judge-facts-${suffix}`, {
    schemaVersion: "wedig.phase6.judge-observations.v1",
    kind: "judge-attempt",
    attemptId: source.attemptId,
    startedAt: source.startedAt,
    completedAt: source.completedAt,
    status: source.status,
    identity: source.identity,
    steps: (source.steps as Json[]).map((step) => ({ action: step.action, status: step.status, evidenceRef: step.evidenceRef })),
    evidence: (source.evidenceIndex as Json[]).map((entry) => ({ ref: entry.ref, path: entry.path })),
    limitations: source.limitations,
  });
  const output = path.join(outputRoot, `assembled-judge-${suffix}.json`);
  const result = run(["assemble", "--packet", packetPath, "--proof", proofPath, "--facts", facts, "--output", output]);
  expect(result.status, result.stderr).toBe(0);
  return output;
}

function packIndex(name: string, dossierFiles: string[], judgePath: string) {
  return write(name, {
    schemaVersion: "wedig.phase6.reduced-pack-input.v1",
    scope: "reduced-score-pack-not-final-10-plus-3",
    packetSha256: readFileSync(`${packetPath}.sha256`, "utf8").trim(),
    dossiers: reducedScenarioIds.map((scenarioId, index) => ({ scenarioId, path: relative(dossierFiles[index]) })),
    judgeAttempt: { attemptId: "judge-attempt-reduced-pack-001", path: relative(judgePath) },
  });
}

test.beforeAll(() => {
  const result = run(["prepare", "--proof", proofPath, "--output", packetRoot]);
  expect(result.status, result.stderr).toBe(0);
});

test.afterAll(() => rmSync(outputRoot, { recursive: true, force: true }));

test("prepares an immutable reduced packet without claiming final 10+3", () => {
  const packet = JSON.parse(readFileSync(packetPath, "utf8")) as Json;
  expect(packet.schemaVersion).toBe("wedig.phase6.score-pack-operator.v1");
  expect(packet.scope).toBe("reduced-score-pack-not-final-10-plus-3");
  expect(packet.scenarioIds).toEqual([
    "TYP-SW-WEDIG",
    "TYP-GAME-WEDIG",
    "EDG-UE-WEDIG",
    "ADV-GSFORGE-SEEDED",
    "EDG-DEVGAMM-RECOVERY",
  ]);
  const bytes = readFileSync(packetPath);
  expect(readFileSync(`${packetPath}.sha256`, "utf8").trim()).toBe(digest(bytes));
  expect(readFileSync(path.join(packetRoot, "templates", "judge-attempt.observed.json"), "utf8")).toContain("__REQUIRED__");
});

test("creates an exact digest-named issued draft and pointer without committing", () => {
  const release = JSON.parse(readFileSync(fixture.releasePath, "utf8")) as Json;
  const issuedAt = new Date(Math.max(Date.now() + 5 * 60_000, Date.parse(release.frozenAt as string) + 60_000)).toISOString();
  const output = path.join(outputRoot, "issued-draft");
  const result = run(["issue-draft", "--proof", freezeProofPath, "--issued-at", issuedAt, "--output", output]);
  expect(result.status, result.stderr).toBe(0);
  const pointer = JSON.parse(readFileSync(path.join(output, "current.json"), "utf8")) as Json;
  expect(pointer.schemaVersion).toBe("wedig.phase6.issued-pointer.v1");
  expect(pointer.archive).toBe(`${pointer.sha256}.json`);
  const archivePath = path.join(output, pointer.archive as string);
  const bytes = readFileSync(archivePath);
  expect(pointer.sha256).toBe(digest(bytes));
  const issued = JSON.parse(bytes.toString("utf8")) as Json;
  expect((issued.binding as Json).issuedAt).toBe(issuedAt);
  expect((issued.attemptRegistry as Json[])).toHaveLength(10);
  expect((issued.baselineAttemptRegistry as Json[])).toHaveLength(3);
  expect((issued as Json).status).toBe("issued");
});

test("issue-draft fails closed on wrong time, tampered proof, and a dirty worktree", () => {
  const release = JSON.parse(readFileSync(fixture.releasePath, "utf8")) as Json;
  expectRejected(run([
    "issue-draft", "--proof", freezeProofPath, "--issued-at", release.frozenAt as string,
    "--output", path.join(outputRoot, "wrong-time-issued"),
  ]), "WRONG_TIME");

  const tamperedTrace = path.join(outputRoot, "tampered-trace.json");
  writeFileSync(tamperedTrace, `${readFileSync(fixture.tracePath, "utf8")}tampered\n`);
  const tamperedProof = write("tampered-freeze-proof", { ...freezeProof, tracePath: tamperedTrace });
  const issuedAt = new Date(Math.max(Date.now() + 5 * 60_000, Date.parse(release.frozenAt as string) + 60_000)).toISOString();
  expectRejected(run([
    "issue-draft", "--proof", tamperedProof, "--issued-at", issuedAt,
    "--output", path.join(outputRoot, "tampered-issued"),
  ]), "FROZEN_PROOF");

  const packagePath = path.join(root, "package.json");
  const original = readFileSync(packagePath);
  try {
    writeFileSync(packagePath, Buffer.concat([original, Buffer.from("\n")]));
    expectRejected(run([
      "issue-draft", "--proof", freezeProofPath, "--issued-at", issuedAt,
      "--output", path.join(outputRoot, "dirty-issued"),
    ]), "DIRTY_WORKTREE");
  } finally {
    writeFileSync(packagePath, original);
  }
});

test("refuses placeholders and packet tampering before evidence output", () => {
  const badFacts = write("bad-facts", {
    schemaVersion: "wedig.phase6.dossier-observations.v1",
    kind: "dossier",
    scenarioId: "TYP-SW-WEDIG",
    claimStatus: "approved",
    identities: "__REQUIRED__:identities",
  });
  expectRejected(run([
    "assemble", "--packet", packetPath, "--proof", proofPath, "--facts", badFacts,
    "--output", path.join(outputRoot, "bad-dossier.json"),
  ]), "PLACEHOLDER");

  const tamperedRoot = path.join(outputRoot, "tampered");
  mkdirSync(tamperedRoot, { recursive: true });
  const tampered = path.join(tamperedRoot, "operator-packet.json");
  writeFileSync(tampered, readFileSync(packetPath));
  writeFileSync(`${tampered}.sha256`, readFileSync(`${packetPath}.sha256`));
  const value = JSON.parse(readFileSync(tampered, "utf8")) as Json;
  value.scope = "final-10-plus-3";
  writeFileSync(tampered, canonical(value));
  expectRejected(run([
    "assemble", "--packet", tampered, "--proof", proofPath, "--facts", badFacts,
    "--output", path.join(outputRoot, "tampered-dossier.json"),
  ]), "PACKET_DIGEST");
});

test("seals explicit dossier facts and validates them with the existing contract", () => {
  const value = fixture.dossier();
  const attempts = value.attempts as Json;
  const artifact = value.artifact as Json;
  const metrics = value.metrics as Json;
  const terminal = value.terminalOutcome as Json;
  const review = value.review as Json;
  const latest = (attempts.records as Json[]).at(-1) as Json;
  const generatedRefs = new Set([
    attempts.ledgerEvidenceRef,
    terminal.eventRef,
    `task:${latest.taskAlias}`,
    review.evidenceRef,
    terminal.humanDecisionRef,
  ]);
  const evidence = (value.evidenceIndex as Json[])
    .filter((entry) => !["scenario", "rubric", "issued-contract", "release"].includes(entry.kind as string))
    .filter((entry) => !generatedRefs.has(entry.ref))
    .map((entry) => ({
      ref: entry.ref,
      kind: entry.kind,
      revision: entry.revision,
      path: (entry.source as Json).path,
    }));
  const facts = write("dossier-facts", {
    schemaVersion: "wedig.phase6.dossier-observations.v1",
    kind: "dossier",
    scenarioId: value.scenarioId,
    claimStatus: value.claimStatus,
    identities: value.identities,
    terminalOutcome: value.terminalOutcome,
    attempts: {
      records: (attempts.records as Json[]).map((record) => ({
        attemptId: record.attemptId,
        status: record.status,
        startedAt: record.startedAt,
        endedAt: record.endedAt,
        terminalEventType: record.terminalEventType,
        stopCondition: record.stopCondition,
        allowedHumanInterventions: record.allowedHumanInterventions,
        failureClass: record.failureClass,
        taskAlias: record.taskAlias,
        runAlias: record.runAlias,
      })),
    },
    artifact: {
      artifactAlias: artifact.artifactAlias,
      revision: artifact.revision,
      producingAttemptId: artifact.producingAttemptId,
      evidenceRef: artifact.evidenceRef,
    },
    review: value.review,
    evaluation: value.evaluation,
    metrics: {
      manualHandoffs: metrics.manualHandoffs,
      independentlyReviewedOutputs: metrics.independentlyReviewedOutputs,
      escapedDefects: metrics.escapedDefects,
      recovery: metrics.recovery,
      adversarial: metrics.adversarial,
    },
    injections: value.injections,
    claims: value.claims,
    evidence,
  });
  const output = path.join(outputRoot, "sealed-dossier.json");
  const result = run(["assemble", "--packet", packetPath, "--proof", proofPath, "--facts", facts, "--output", output]);
  expect(result.status, result.stderr).toBe(0);
  const sealed = JSON.parse(readFileSync(output, "utf8")) as Json;
  expect((sealed.metrics as Json).elapsedMs).toBe(
    Date.parse(latest.endedAt as string) - Date.parse(latest.startedAt as string),
  );
  expect((sealed.attempts as Json).ledgerSha256).toMatch(/^[a-f0-9]{64}$/);
  expect(readFileSync(`${output}.sha256`, "utf8").trim()).toBe(digest(readFileSync(output)));
});

test("seals a standalone judge attempt and derives elapsed time and descriptors", () => {
  const evidenceRoot = path.join(outputRoot, "judge-evidence");
  mkdirSync(evidenceRoot, { recursive: true });
  const actions = ["open-site", "join-room", "connect-codex", "execute-task", "review-result", "inspect-evidence"];
  const evidence = actions.map((action, index) => {
    const file = path.join(evidenceRoot, `${index + 1}-${action}.txt`);
    writeFileSync(file, `${action} observed\n`);
    return { ref: `judge-step:${index + 1}`, path: path.relative(root, file).replaceAll(path.sep, "/") };
  });
  const facts = write("judge-facts", {
    schemaVersion: "wedig.phase6.judge-observations.v1",
    kind: "judge-attempt",
    attemptId: "judge-attempt-score-pack-001",
    startedAt: "2026-07-22T00:10:00.000Z",
    completedAt: "2026-07-22T00:18:30.000Z",
    status: "succeeded",
    identity: {
      personAlias: "person-judge-clean-001",
      githubAlias: "github-judge-clean-001",
      agentAlias: "agent-judge-clean-001",
    },
    steps: actions.map((action, index) => ({
      action,
      status: "passed",
      evidenceRef: `judge-step:${index + 1}`,
    })),
    evidence,
    limitations: ["One observed clean-reader attempt; no general onboarding guarantee."],
  });
  const output = path.join(outputRoot, "judge-attempt.json");
  const result = run(["assemble", "--packet", packetPath, "--proof", proofPath, "--facts", facts, "--output", output]);
  expect(result.status, result.stderr).toBe(0);
  const attempt = JSON.parse(readFileSync(output, "utf8")) as Json;
  expect(attempt.elapsedMs).toBe(510000);
  expect((attempt.evidenceIndex as Json[]).every((entry) => /^[a-f0-9]{64}$/.test(entry.sha256 as string))).toBe(true);
  expect(readFileSync(`${output}.sha256`, "utf8").trim()).toBe(digest(readFileSync(output)));
});

test("finalize recursively seals exactly five unique dossiers and one judge attempt", () => {
  const dossiers = assembleReducedDossiers("positive", 0);
  const judgePath = assembleReducedJudge("positive");
  for (const file of [...dossiers, judgePath]) {
    expect(existsSync(`${file}.receipt.json`)).toBe(true);
    expect(existsSync(`${file}.receipt.json.sha256`)).toBe(true);
  }
  const indexPath = packIndex("reduced-pack-index", dossiers, judgePath);
  const output = path.join(outputRoot, "reduced-pack.json");
  const result = run([
    "finalize", "--packet", packetPath, "--proof", proofPath, "--index", indexPath, "--output", output,
  ]);
  expect(result.status, result.stderr).toBe(0);
  const manifest = JSON.parse(readFileSync(output, "utf8")) as Json;
  expect(manifest.scope).toBe("reduced-score-pack-not-final-10-plus-3");
  expect((manifest.counts as Json)).toEqual({ dossiers: 5, judgeAttempts: 1 });
  expect((manifest.dossiers as Json[]).map((entry) => entry.scenarioId)).toEqual(reducedScenarioIds);
  expect(readFileSync(`${output}.sha256`, "utf8").trim()).toBe(digest(readFileSync(output)));
});

test("finalize rejects missing, duplicate, and full-completion claim inputs", () => {
  const dossierFiles = assembleReducedDossiers("set", 10);
  const judgePath = assembleReducedJudge("set");
  const base = JSON.parse(readFileSync(packIndex("base-pack-index", dossierFiles, judgePath), "utf8")) as Json;
  expectRejected(run([
    "finalize", "--packet", packetPath, "--proof", proofPath, "--index", write("missing-pack-index", { ...base, dossiers: (base.dossiers as Json[]).slice(0, 4) }),
    "--output", path.join(outputRoot, "missing-pack.json"),
  ]), "PACK_SET");
  expectRejected(run([
    "finalize", "--packet", packetPath, "--proof", proofPath, "--index", write("duplicate-pack-index", { ...base, dossiers: [...(base.dossiers as Json[]).slice(0, 4), (base.dossiers as Json[])[0]] }),
    "--output", path.join(outputRoot, "duplicate-pack.json"),
  ]), "PACK_SET");
});

const forbiddenCompletionStatements = [
  ["final phase", "Final Phase 6."],
  ["full phase", "Full Phase 6."],
  ["completion done", "Phase 6 completion is done."],
  ["phase complete", "Phase 6 complete."],
  ["ten plus three", "10+3 complete."],
  ["punctuation and case", "FINAL, PHASE 6!"],
] as const;

for (const [label, statement] of forbiddenCompletionStatements) {
  test(`assemble independently rejects ${label} completion wording`, () => {
    const source = reducedDossier("TYP-SW-WEDIG", 30 + forbiddenCompletionStatements.findIndex((entry) => entry[0] === label));
    const factsPath = observedFactsFromDossier(source, `completion-claim-${label.replaceAll(" ", "-")}`);
    const facts = JSON.parse(readFileSync(factsPath, "utf8")) as Json;
    ((facts.claims as Json[])[0]).statement = statement;
    writeFileSync(factsPath, canonical(facts));
    expectRejected(run([
      "assemble", "--packet", packetPath, "--proof", proofPath, "--facts", factsPath,
      "--output", path.join(outputRoot, `completion-${label.replaceAll(" ", "-")}.json`),
    ]), "COMPLETION_CLAIM");
  });
}

test("assemble permits an explicit truthful not-final reduced limitation", () => {
  const source = reducedDossier("TYP-SW-WEDIG", 40);
  const factsPath = observedFactsFromDossier(source, "truthful-not-final");
  const facts = JSON.parse(readFileSync(factsPath, "utf8")) as Json;
  ((facts.claims as Json[])[0]).statement = "This reduced observation is not the final Phase 6 aggregate.";
  writeFileSync(factsPath, canonical(facts));
  const result = run([
    "assemble", "--packet", packetPath, "--proof", proofPath, "--facts", factsPath,
    "--output", path.join(outputRoot, "truthful-not-final-dossier.json"),
  ]);
  expect(result.status, result.stderr).toBe(0);
});

test.describe.serial("finalize receipt binding", () => {
  let dossierFiles: string[];
  let judgePath: string;
  let indexPath: string;

  test.beforeAll(() => {
    dossierFiles = assembleReducedDossiers("receipt", 50);
    judgePath = assembleReducedJudge("receipt");
    indexPath = packIndex("receipt-pack-index", dossierFiles, judgePath);
    expect(existsSync(`${dossierFiles[0]}.receipt.json`)).toBe(true);
  });

  test("rejects a missing receipt", () => {
    const receipt = `${dossierFiles[0]}.receipt.json`;
    const sidecar = `${receipt}.sha256`;
    const receiptBytes = readFileSync(receipt);
    const sidecarBytes = readFileSync(sidecar);
    try {
      rmSync(receipt);
      rmSync(sidecar);
      expectRejected(run([
        "finalize", "--packet", packetPath, "--proof", proofPath, "--index", indexPath,
        "--output", path.join(outputRoot, "missing-receipt-pack.json"),
      ]), "RECEIPT_MISSING");
    } finally {
      writeFileSync(receipt, receiptBytes);
      writeFileSync(sidecar, sidecarBytes);
    }
  });

  test("rejects a tampered receipt sidecar binding", () => {
    const receipt = `${dossierFiles[0]}.receipt.json`;
    const original = readFileSync(receipt);
    try {
      writeFileSync(receipt, Buffer.concat([original, Buffer.from("tampered\n")]));
      expectRejected(run([
        "finalize", "--packet", packetPath, "--proof", proofPath, "--index", indexPath,
        "--output", path.join(outputRoot, "tampered-receipt-pack.json"),
      ]), "RECEIPT_DIGEST");
    } finally {
      writeFileSync(receipt, original);
    }
  });

  test("rejects a substituted valid receipt", () => {
    const target = `${dossierFiles[1]}.receipt.json`;
    const targetSidecar = `${target}.sha256`;
    const original = readFileSync(target);
    const originalSidecar = readFileSync(targetSidecar);
    try {
      writeFileSync(target, readFileSync(`${dossierFiles[0]}.receipt.json`));
      writeFileSync(targetSidecar, readFileSync(`${dossierFiles[0]}.receipt.json.sha256`));
      expectRejected(run([
        "finalize", "--packet", packetPath, "--proof", proofPath, "--index", indexPath,
        "--output", path.join(outputRoot, "substituted-receipt-pack.json"),
      ]), "RECEIPT_BINDING");
    } finally {
      writeFileSync(target, original);
      writeFileSync(targetSidecar, originalSidecar);
    }
  });

  test("rejects a rehashed receipt with another packet digest", () => {
    const receipt = `${judgePath}.receipt.json`;
    const sidecar = `${receipt}.sha256`;
    const original = readFileSync(receipt);
    const originalSidecar = readFileSync(sidecar);
    try {
      const value = JSON.parse(original.toString("utf8")) as Json;
      value.operatorPacketSha256 = "0".repeat(64);
      const bytes = Buffer.from(canonical(value));
      writeFileSync(receipt, bytes);
      writeFileSync(sidecar, `${digest(bytes)}\n`);
      expectRejected(run([
        "finalize", "--packet", packetPath, "--proof", proofPath, "--index", indexPath,
        "--output", path.join(outputRoot, "packet-mismatch-receipt-pack.json"),
      ]), "RECEIPT_BINDING");
    } finally {
      writeFileSync(receipt, original);
      writeFileSync(sidecar, originalSidecar);
    }
  });
});
