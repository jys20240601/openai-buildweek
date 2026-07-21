import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { createPhase6Fixture } from "./fixtures/phase6/dossier-fixture";

test.describe.configure({ mode: "serial" });

const root = path.resolve(".");
const validator = path.join(root, "scripts", "phase6-evidence-validator.mjs");
const scenariosFile = path.join(root, "evaluation", "scenarios-v1.json");
const rubricFile = path.join(root, "evaluation", "rubric-v1.json");
const dossierTemplate = path.join(root, "tests", "fixtures", "phase6", "valid-dossier-template.json");
mkdirSync(path.join(root, "test-results"), { recursive: true });
const outputRoot = mkdtempSync(path.join(root, "test-results", "phase6-remediation-"));

type Json = Record<string, unknown>;
type Result = SpawnSyncReturns<string>;

function hash(file: string) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function json(file: string) {
  return JSON.parse(readFileSync(file, "utf8")) as Json;
}

function write(name: string, value: unknown) {
  const file = path.join(outputRoot, `${name}.json`);
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  return file;
}

function run(args: string[]): Result {
  const resolved = args[0] === "dossier" && !args.includes("--issued") ? [...args, "--issued", fixture.issuedPath] : args;
  return spawnSync(process.execPath, [validator, ...resolved], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 2 * 1024 * 1024,
  });
}

const fixture = createPhase6Fixture({
  root,
  outputRoot,
  templatePath: dossierTemplate,
  scenariosPath: scenariosFile,
  rubricPath: rubricFile,
});

function dossier() {
  return fixture.dossier();
}

function nested(value: Json, key: string) {
  return value[key] as Json;
}

function list(value: Json, key: string) {
  return value[key] as Json[];
}

function expectRejected(result: Result, code: string) {
  expect(result.status).not.toBe(0);
  expect(result.stderr.trim()).toBe(`PHASE6_EVIDENCE_INVALID:${code}`);
}

test.afterAll(() => rmSync(outputRoot, { recursive: true, force: true }));

test("issued contract mode binds an exact frozen release and draft digest", () => {
  const issued = structuredClone(json(scenariosFile));
  issued.schemaVersion = "wedig.phase6.scenarios-issued.v1";
  issued.status = "issued";
  issued.draftSha256 = hash(scenariosFile);
  issued.binding = {
    state: "issued",
    issuedAt: "2026-07-22T01:00:00.000Z",
    releaseId: "release-phase5-001",
    sourceCommit: "1".repeat(40),
    evidenceCommit: "2".repeat(40),
    manifestSha256: "c".repeat(64),
    frozenAt: "2026-07-22T00:00:00.000Z",
    versions: {
      app: "1.0.0", connector: "1.0.0", node: "22.16.0", codex: "0.144.6",
      modelPolicy: "codex-room-policy-v1", schema: "14", rubric: "buildweek-evidence-v1",
    },
  };
  const result = run(["issued", "--input", write("issued", issued)]);
  expect(result.status, result.stderr).toBe(0);
});

test("matched fairness rejects stop-condition drift and requires executable fairness fields", () => {
  const manifest = json(scenariosFile);
  const scenarios = list(manifest, "scenarios");
  for (const scenario of scenarios) {
    expect(scenario).toEqual(expect.objectContaining({
      timeBudgetMs: expect.any(Number),
      acceptanceCriteria: expect.any(Array),
      artifactDefinition: expect.any(Object),
      reviewRequirement: "independent-person-github-agent",
      publicationRequirement: "human-host-decision",
    }));
  }
  const baseline = list(manifest, "baselineArms")[0];
  baseline.stopConditions = ["silently-changed-stop"];
  expectRejected(run(["contract", "--scenarios", write("fairness-drift", manifest)]), "CONTRACT_MATCHED_PAIR_DRIFT");
});

test("dossier rejects self-reported evidence and simultaneous failed-record denominator deletion", () => {
  const selfReported = dossier();
  nested(selfReported, "artifact").sha256 = "9".repeat(64);
  const artifactEntry = list(selfReported, "evidenceIndex").find((entry) => entry.kind === "artifact");
  expect(artifactEntry).toBeDefined();
  artifactEntry!.sha256 = "9".repeat(64);
  expectRejected(run(["dossier", "--input", write("self-reported", selfReported)]), "DOSSIER_EVIDENCE_SOURCE");

  const simultaneousForge = dossier();
  const forgedArtifact = nested(simultaneousForge, "artifact");
  const forgedEntry = list(simultaneousForge, "evidenceIndex").find((entry) => entry.kind === "artifact");
  expect(forgedEntry).toBeDefined();
  const forgedPath = path.resolve(root, nested(forgedEntry!, "source").path as string);
  const forgedBytes = Buffer.from("forged artifact bytes\n");
  writeFileSync(forgedPath, forgedBytes);
  forgedArtifact.sha256 = hash(forgedPath);
  forgedArtifact.byteSize = forgedBytes.byteLength;
  forgedEntry!.sha256 = forgedArtifact.sha256;
  forgedEntry!.byteSize = forgedBytes.byteLength;
  expectRejected(run(["dossier", "--input", write("simultaneous-forge", simultaneousForge)]), "DOSSIER_TERMINAL_EVENT");

  const fakeCitation = dossier();
  const fakeTaskPath = path.join(outputRoot, "evidence", "fake-task.json");
  const fakeTaskBytes = Buffer.from("{\"unrelated\":true}\n");
  writeFileSync(fakeTaskPath, fakeTaskBytes);
  list(fakeCitation, "evidenceIndex").push({
    ref: "task:unrelated",
    kind: "task",
    sha256: hash(fakeTaskPath),
    byteSize: fakeTaskBytes.byteLength,
    revision: 1,
    source: { type: "local", path: path.relative(root, fakeTaskPath).replaceAll(path.sep, "/") },
  });
  const processCriterion = (nested(fakeCitation, "evaluation").criteria as Json[])[0];
  const taskCitation = (processCriterion.citations as Json[]).find((citation) => citation.kind === "task");
  expect(taskCitation).toBeDefined();
  taskCitation!.ref = "task:unrelated";
  expectRejected(run(["dossier", "--input", write("fake-citation", fakeCitation)]), "DOSSIER_CITATION_SEMANTICS");

  const deletedFailure = dossier();
  const attempts = nested(deletedFailure, "attempts");
  (attempts.records as Json[]).push({
    attemptId: "attempt-002",
    sequence: 2,
    status: "failed",
    startedAt: "2026-07-22T00:13:00.000Z",
    endedAt: "2026-07-22T00:14:00.000Z",
    terminalEventType: "run.failed",
    stopCondition: "failed",
    allowedHumanInterventions: [],
    failureClass: "preregistered-stop",
    previousDigest: "0".repeat(64),
    recordDigest: "0".repeat(64),
    taskAlias: "task-001",
    runAlias: "run-002",
  });
  attempts.denominator = 2;
  attempts.registeredDenominator = 2;
  attempts.failed = 1;
  fixture.syncAttemptLedger(deletedFailure);
  (attempts.records as Json[]).pop();
  attempts.denominator = 1;
  attempts.registeredDenominator = 1;
  attempts.succeeded = 1;
  attempts.failed = 0;
  expectRejected(run(["dossier", "--input", write("deleted-failure", deletedFailure)]), "DOSSIER_ATTEMPT_LEDGER");
});

test("failure observations remain valid but are not claim-approved", () => {
  const value = dossier();
  nested(value, "terminalOutcome").state = "failed";
  nested(value, "terminalOutcome").eventType = "run.failed";
  nested(value, "terminalOutcome").stopCondition = "failed";
  nested(value, "terminalOutcome").humanDecisionRef = null;
  value.claimStatus = "observed-failure";
  value.claims = [];
  const attempts = nested(value, "attempts");
  attempts.succeeded = 0;
  attempts.failed = 1;
  const record = (attempts.records as Json[])[0];
  record.status = "failed";
  record.terminalEventType = "run.failed";
  record.stopCondition = "failed";
  record.failureClass = "preregistered-stop";
  const evaluation = nested(value, "evaluation");
  nested(evaluation, "humanConfirmation").decision = "rejected";
  const firstCriterion = (evaluation.criteria as Json[])[0];
  ((firstCriterion.checks as Json[])[0]).status = "failed";
  fixture.syncAttemptLedger(value);
  fixture.syncTerminalEvidence(value);
  const result = run(["dossier", "--input", write("failure-observation", value)]);
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({ claimStatus: "observed-failure" });
});

test("role axes, terminal semantics, human publication, and ten-times wording fail closed", () => {
  const role = dossier();
  const identities = nested(role, "identities");
  nested(identities, "evaluator").githubAlias = nested(identities, "producer").githubAlias;
  nested(identities, "evaluator").agentAlias = nested(identities, "producer").agentAlias;
  expectRejected(run(["dossier", "--input", write("role-axis", role)]), "DOSSIER_IDENTITY_SEPARATION");

  const terminal = dossier();
  nested(terminal, "terminalOutcome").state = "blocked";
  expectRejected(run(["dossier", "--input", write("terminal-mismatch", terminal)]), "DOSSIER_TERMINAL_SEMANTICS");

  const wording = dossier();
  list(wording, "claims")[0].statement = "Ten times faster than manual coordination.";
  expectRejected(run(["dossier", "--input", write("ten-times", wording)]), "UNSUPPORTED_MULTIPLIER_CLAIM");
});

test("adversarial and recovery contracts require exact proof variants", () => {
  const manifest = json(scenariosFile);
  const scenarios = list(manifest, "scenarios");
  const seeded = scenarios.find((scenario) => scenario.id === "ADV-GSFORGE-SEEDED");
  const permission = scenarios.find((scenario) => scenario.id === "ADV-DEVGAMM-PERMISSION");
  const forgery = scenarios.find((scenario) => scenario.id === "ADV-GSFORGE-FORGERY");
  const recovery = scenarios.find((scenario) => scenario.id === "EDG-DEVGAMM-RECOVERY");
  expect(seeded).toEqual(expect.objectContaining({ requiredProofs: [
    "defective-revision-sha", "defective-review", "pre-fix-publication", "corrected-revision-sha", "corrected-review", "final-publication",
  ] }));
  expect(permission).toEqual(expect.objectContaining({ requiredProofs: ["cross-room-rejection", "self-review-rejection"] }));
  expect(forgery).toEqual(expect.objectContaining({ requiredProofs: ["checksum-forgery-rejection", "revision-forgery-rejection", "citation-forgery-rejection", "original-acceptance"] }));
  expect(recovery).toEqual(expect.objectContaining({ requiredProofs: ["interrupted-at", "recovered-at", "same-task-identity", "failure-record", "recovery-record"] }));
});

test("Phase 6 is part of test:release and adversarial plan waits for interruption evidence", () => {
  const packageJson = json(path.join(root, "package.json"));
  const scripts = nested(packageJson, "scripts");
  expect(scripts["test:phase6"]).toContain("phase6-evidence");
  expect(scripts["test:release"]).toContain("test:phase6");
  const plan = readFileSync(path.join(root, ".planning", "phases", "06-repeatable-evaluation-and-build-week-evidence", "06-04-PLAN.md"), "utf8");
  expect(plan).toMatch(/depends_on:\s*\[[^\]]*"06-03"[^\]]*\]/);
});
