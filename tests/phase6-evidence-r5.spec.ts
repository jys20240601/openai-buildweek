import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { createPhase6Fixture } from "./fixtures/phase6/dossier-fixture";

type Json = Record<string, unknown>;
type Result = SpawnSyncReturns<string>;

const root = path.resolve(".");
const validator = path.join(root, "scripts", "phase6-evidence-validator.mjs");
const outputRoot = mkdtempSync(path.join(root, "test-results", "phase6-r5-"));
const fixture = createPhase6Fixture({
  root,
  outputRoot,
  templatePath: path.join(root, "tests", "fixtures", "phase6", "valid-dossier-template.json"),
  scenariosPath: path.join(root, "evaluation", "scenarios-v1.json"),
  rubricPath: path.join(root, "evaluation", "rubric-v1.json"),
});

function digest(bytes: Buffer | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

function canonical(value: unknown) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function relative(file: string) {
  return path.relative(root, file).replaceAll(path.sep, "/");
}

function write(name: string, value: unknown) {
  const file = path.join(outputRoot, `${name}.json`);
  writeFileSync(file, canonical(value));
  return file;
}

function descriptor(file: string) {
  const bytes = readFileSync(file);
  return { path: relative(file), sha256: digest(bytes), byteSize: bytes.byteLength };
}

function run(args: string[]): Result {
  return spawnSync(process.execPath, [validator, ...args], { cwd: root, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
}

function expectRejected(result: Result, code: string) {
  expect(result.status).not.toBe(0);
  expect(result.stderr.trim()).toBe(`PHASE6_EVIDENCE_INVALID:${code}`);
}

function outputIndex(role: string, payload: unknown) {
  const output = write(`output-${role}-${Math.random()}`, {
    schemaVersion: "wedig.phase6.output.v1", role,
    issuedContractSha256: fixture.issuedSha256, releaseManifestSha256: fixture.releaseSha256, payload,
  });
  return write(`index-${role}-${Math.random()}`, {
    schemaVersion: "wedig.phase6.outputs.v1", issuedContractSha256: fixture.issuedSha256,
    releaseManifestSha256: fixture.releaseSha256, entries: [{ role, ...descriptor(output) }],
  });
}

function outputArgs(index: string, stage: string) {
  return ["outputs", "--index", index, "--stage", stage, "--issued", fixture.issuedPath, ...fixture.releaseArgs()];
}

test.afterAll(() => rmSync(outputRoot, { recursive: true, force: true }));

test("WeDig elapsedMs is derived from authoritative attempt ledger timestamps", () => {
  const value = fixture.dossier();
  (value.metrics as Json).elapsedMs = 1;
  expectRejected(run([
    "dossier", "--input", write("self-reported-elapsed", value), "--issued", fixture.issuedPath, ...fixture.releaseArgs(),
  ]), "DOSSIER_ELAPSED_LEDGER");
});

test("judge output recursively validates the exact standalone judge attempt", () => {
  const fake = write("fake-judge-attempt", { completed: true });
  const index = outputIndex("judge-reproduction-report", {
    reportId: "judge-reproduction-v1", attemptCount: 1,
    attempts: [{ attemptId: "judge-attempt-001", status: "succeeded", elapsedMs: 1, evidenceFile: descriptor(fake) }],
  });
  expectRejected(run(outputArgs(index, "judge")), "OUTPUT_JUDGE_ATTEMPT_INVALID");
});

test("matched baseline descriptors recursively validate exact baseline role and pair", () => {
  const fakeBaseline = write("fake-baseline-output", { observed: true });
  const pairs = ["PAIR-SOFTWARE-01", "PAIR-GAME-01", "PAIR-UNREAL-01"].map((matchedPairId, index) => {
    const dossier = write(`fake-pair-dossier-${index}`, {
      schemaVersion: "wedig.phase6.dossier.v1", scenarioId: `FAKE-${index}`, claimStatus: "approved", attempts: { denominator: 1 },
    });
    return {
      matchedPairId, baselineFile: descriptor(fakeBaseline),
      wedigDossier: { scenarioId: `FAKE-${index}`, claimStatus: "approved", attemptDenominator: 1, ...descriptor(dossier) },
    };
  });
  const index = outputIndex("matched-comparison-report", { reportId: "matched-comparison-v1", pairCount: 3, pairs });
  expectRejected(run(outputArgs(index, "baseline")), "OUTPUT_BASELINE_INVALID");
});

test("baseline output requires separated producer and reviewer identities", () => {
  const arm = (fixture.issued.baselineArms as Json[]).find((entry) => entry.id === "BASE-SW-MANUAL") as Json;
  const rubricSha256 = digest(readFileSync(path.join(root, "evaluation", "rubric-v1.json")));
  const handoff = write("baseline-handoff", {
    attemptId: "baseline-sw-attempt-001", producerPersonAlias: "person-baseline-producer-001",
    manualHandoffs: 2, events: ["copy-task", "copy-result"],
  });
  const review = write("baseline-review", { attemptId: "baseline-sw-attempt-001", independentReviews: 1, reviewerPersonAliases: ["person-reviewer-001"] });
  const record: Json = {
    sequence: 1, attemptId: "baseline-sw-attempt-001", status: "succeeded", elapsedMs: 1320000,
    manualHandoffs: 2, independentReviews: 1, handoffEvidenceRef: "handoff:baseline-sw-001",
    reviewEvidenceRef: "review:baseline-sw-001", previousDigest: "0".repeat(64), recordDigest: "",
  };
  const digestable = { ...record };
  delete digestable.recordDigest;
  record.recordDigest = digest(canonical(digestable));
  const ledger = write("baseline-ledger", {
    schemaVersion: "wedig.phase6.baseline-attempt-ledger.v1", issuedContractSha256: fixture.issuedSha256,
    releaseManifestSha256: fixture.releaseSha256, rubricSha256, baselineArmSha256: digest(canonical(arm)),
    baselineArmId: "BASE-SW-MANUAL", matchedPairId: "PAIR-SOFTWARE-01", pairedScenarioId: "TYP-SW-WEDIG",
    identities: {
      producer: { personAlias: "person-baseline-producer-001", githubAlias: "github-baseline-producer-001", agentAlias: "agent-baseline-producer-001" },
      reviewer: { personAlias: "person-reviewer-001", githubAlias: "github-reviewer-001", agentAlias: "agent-reviewer-001" },
    },
    registeredAttemptIds: ["baseline-sw-attempt-001"], registeredDenominator: 1, records: [record], headDigest: record.recordDigest,
  });
  const metric = write("baseline-metric", {
    schemaVersion: "wedig.phase6.baseline-metric.v1", issuedContractSha256: fixture.issuedSha256,
    releaseManifestSha256: fixture.releaseSha256, rubricSha256, baselineArmSha256: digest(canonical(arm)),
    matchedPairId: "PAIR-SOFTWARE-01", armId: "BASE-SW-MANUAL", metric: "elapsedMs", unit: "milliseconds",
    value: 1320000, attemptDenominator: 1, attemptLedgerRef: "ledger:baseline-sw", attemptLedgerSha256: descriptor(ledger).sha256,
  });
  const evidenceIndex = [
    { ref: "metric:baseline-sw", kind: "baseline-metric", ...descriptor(metric) },
    { ref: "ledger:baseline-sw", kind: "attempt-ledger", ...descriptor(ledger) },
    { ref: "handoff:baseline-sw-001", kind: "task", ...descriptor(handoff) },
    { ref: "review:baseline-sw-001", kind: "review", ...descriptor(review) },
  ];
  const index = outputIndex("baseline-software", {
    baselineArmId: "BASE-SW-MANUAL", matchedPairId: "PAIR-SOFTWARE-01", metricRef: "metric:baseline-sw", evidenceIndex,
  });
  expectRejected(run(outputArgs(index, "baseline")), "OUTPUT_BASELINE_IDENTITY");
});

test("final report recursively rejects unvalidated or duplicate baseline descriptors", () => {
  const fakeBaseline = write("fake-final-baseline", { observed: true });
  const dossiers = Array.from({ length: 10 }, (_, index) => {
    const file = write(`fake-final-dossier-${index}`, {
      schemaVersion: "wedig.phase6.dossier.v1", scenarioId: `FAKE-FINAL-${index}`,
      claimStatus: "approved", attempts: { denominator: 1 },
    });
    return { scenarioId: `FAKE-FINAL-${index}`, claimStatus: "approved", attemptDenominator: 1, ...descriptor(file) };
  });
  const index = outputIndex("phase6-final-report", {
    reportId: "phase6-final-v1", dossierCount: 10, dossiers, baselineCount: 3,
    baselines: [descriptor(fakeBaseline), descriptor(fakeBaseline), descriptor(fakeBaseline)],
  });
  expectRejected(run(outputArgs(index, "final")), "OUTPUT_BASELINE_INVALID");
});
