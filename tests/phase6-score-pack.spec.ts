import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { createPhase6Fixture } from "./fixtures/phase6/dossier-fixture";

type Json = Record<string, unknown>;
type Result = SpawnSyncReturns<string>;

const root = path.resolve(".");
const assembler = path.join(root, "scripts", "phase6-score-pack.mjs");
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
