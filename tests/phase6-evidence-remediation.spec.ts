import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";

test.describe.configure({ mode: "serial" });

const root = path.resolve(".");
const validator = path.join(root, "scripts", "phase6-evidence-validator.mjs");
const scenariosFile = path.join(root, "evaluation", "scenarios-v1.json");
const rubricFile = path.join(root, "evaluation", "rubric-v1.json");
const dossierTemplate = path.join(root, "tests", "fixtures", "phase6", "valid-dossier-template.json");
const outputRoot = mkdtempSync(path.join(tmpdir(), "phase6-remediation-red-"));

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
  return spawnSync(process.execPath, [validator, ...args], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 2 * 1024 * 1024,
  });
}

function dossier() {
  return JSON.parse(
    readFileSync(dossierTemplate, "utf8")
      .replaceAll("__SCENARIO_SHA256__", hash(scenariosFile))
      .replaceAll("__RUBRIC_SHA256__", hash(rubricFile)),
  ) as Json;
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

test("RED issued contract mode binds an exact frozen release and draft digest", () => {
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

test("RED matched fairness rejects stop-condition drift and requires executable fairness fields", () => {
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

test("RED dossier rejects self-reported evidence and simultaneous failed-record denominator deletion", () => {
  const selfReported = dossier();
  nested(selfReported, "artifact").sha256 = "9".repeat(64);
  const artifactEntry = list(selfReported, "evidenceIndex").find((entry) => entry.kind === "artifact");
  expect(artifactEntry).toBeDefined();
  artifactEntry!.sha256 = "9".repeat(64);
  expectRejected(run(["dossier", "--input", write("self-reported", selfReported)]), "DOSSIER_EVIDENCE_SOURCE");

  const deletedFailure = dossier();
  const attempts = nested(deletedFailure, "attempts");
  attempts.denominator = 1;
  attempts.succeeded = 1;
  attempts.failed = 0;
  expectRejected(run(["dossier", "--input", write("deleted-failure", deletedFailure)]), "DOSSIER_ATTEMPT_LEDGER");
});

test("RED failure observations remain valid but are not claim-approved", () => {
  const value = dossier();
  nested(value, "terminalOutcome").state = "failed";
  nested(value, "terminalOutcome").eventType = "run.failed";
  value.claimStatus = "observed-failure";
  const attempts = nested(value, "attempts");
  attempts.succeeded = 0;
  attempts.failed = 1;
  const record = (attempts.records as Json[])[0];
  record.status = "failed";
  record.terminalEventType = "run.failed";
  record.failureClass = "preregistered-stop";
  const result = run(["dossier", "--input", write("failure-observation", value)]);
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({ claimStatus: "observed-failure" });
});

test("RED role axes, terminal semantics, human publication, and ten-times wording fail closed", () => {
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

test("RED adversarial and recovery contracts require exact proof variants", () => {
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

test("RED Phase 6 is part of test:release and adversarial plan waits for interruption evidence", () => {
  const packageJson = json(path.join(root, "package.json"));
  const scripts = nested(packageJson, "scripts");
  expect(scripts["test:phase6"]).toContain("phase6-evidence");
  expect(scripts["test:release"]).toContain("test:phase6");
  const plan = readFileSync(path.join(root, ".planning", "phases", "06-repeatable-evaluation-and-build-week-evidence", "06-04-PLAN.md"), "utf8");
  expect(plan).toMatch(/depends_on:\s*\[[^\]]*"06-03"[^\]]*\]/);
});
