import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { createPhase6Fixture } from "./fixtures/phase6/dossier-fixture";

test.describe.configure({ mode: "serial" });

type Json = Record<string, unknown>;
type Result = SpawnSyncReturns<string>;

const root = path.resolve(".");
const validator = path.join(root, "scripts", "phase6-evidence-validator.mjs");
const scenariosFile = path.join(root, "evaluation", "scenarios-v1.json");
const rubricFile = path.join(root, "evaluation", "rubric-v1.json");
const dossierTemplate = path.join(root, "tests", "fixtures", "phase6", "valid-dossier-template.json");
mkdirSync(path.join(root, "test-results"), { recursive: true });
const outputRoot = mkdtempSync(path.join(root, "test-results", "phase6-r2-"));
const fixture = createPhase6Fixture({ root, outputRoot, templatePath: dossierTemplate, scenariosPath: scenariosFile, rubricPath: rubricFile });

function digest(bytes: Buffer | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

function relative(file: string) {
  return path.relative(root, file).replaceAll(path.sep, "/");
}

function write(name: string, value: unknown) {
  const file = path.join(outputRoot, `${name}.json`);
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
  return file;
}

function run(args: string[]): Result {
  return spawnSync(process.execPath, [validator, ...args], { cwd: root, encoding: "utf8", maxBuffer: 2 * 1024 * 1024 });
}

function releaseArgs() {
  return [
    "--release-manifest", fixture.releasePath,
    "--release-digest", fixture.releaseDigestPath,
    "--freeze-transaction", fixture.freezeTransactionPath,
  ];
}

function dossierArgs(input: string, issued = fixture.issuedPath) {
  return ["dossier", "--input", input, "--issued", issued, ...releaseArgs()];
}

function expectRejected(result: Result, code: string) {
  expect(result.status).not.toBe(0);
  expect(result.stderr.trim()).toBe(`PHASE6_EVIDENCE_INVALID:${code}`);
}

function evidenceFile(value: Json, ref: string) {
  const item = (value.evidenceIndex as Json[]).find((candidate) => candidate.ref === ref);
  if (!item) throw new Error(`missing evidence ${ref}`);
  return { item, file: path.resolve(root, (item.source as Json).path as string) };
}

function replaceEvidence(value: Json, ref: string, bytes: Buffer | string) {
  const evidence = evidenceFile(value, ref);
  writeFileSync(evidence.file, bytes);
  evidence.item.sha256 = digest(bytes);
  evidence.item.byteSize = Buffer.byteLength(bytes);
}

function addEvidence(value: Json, ref: string, kind: string, revision: number, fileName: string, payload: unknown) {
  const bytes = Buffer.from(`${typeof payload === "string" ? payload : JSON.stringify(payload)}\n`);
  const file = path.join(outputRoot, "evidence", fileName);
  writeFileSync(file, bytes);
  (value.evidenceIndex as Json[]).push({
    ref, kind, sha256: digest(bytes), byteSize: bytes.byteLength, revision,
    source: { type: "local", path: relative(file) },
  });
}

test.afterAll(() => rmSync(outputRoot, { recursive: true, force: true }));

test("issued contract requires and authenticates the exact Phase 5 frozen manifest and detached digest", () => {
  expectRejected(run(["issued", "--input", fixture.issuedPath]), "USAGE");

  const invented = structuredClone(fixture.issued);
  (invented.binding as Json).releaseId = "invented-release";
  expectRejected(run(["issued", "--input", write("invented-issued", invented), ...releaseArgs()]), "ISSUED_RELEASE_BINDING");

  const inventedEvidenceCommit = structuredClone(fixture.issued);
  (inventedEvidenceCommit.binding as Json).evidenceCommit = fixture.sourceCommit;
  expectRejected(run(["issued", "--input", write("invented-evidence-commit", inventedEvidenceCommit), ...releaseArgs()]), "ISSUED_RELEASE_BINDING");

  const badManifest = path.join(outputRoot, "bad-release.json");
  writeFileSync(badManifest, readFileSync(fixture.releasePath));
  const badDigest = `${badManifest}.sha256`;
  writeFileSync(badDigest, `${"f".repeat(64)}\n`);
  expectRejected(run([
    "issued", "--input", fixture.issuedPath,
    "--release-manifest", badManifest,
    "--release-digest", badDigest,
    "--freeze-transaction", fixture.freezeTransactionPath,
  ]), "RELEASE_DIGEST");
});

test("issued attempt slots prevent synchronized ledger and evidence rewrites from deleting a failed attempt", () => {
  const issued = structuredClone(fixture.issued);
  const slot = (issued.attemptRegistry as Json[]).find((candidate) => candidate.scenarioId === "TYP-SW-WEDIG");
  if (!slot) throw new Error("missing attempt registry slot");
  slot.expectedAttemptIds = ["attempt-001", "attempt-002"];
  const issuedPath = write("two-slot-issued", issued);
  const value = fixture.dossier();
  value.issuedContractSha256 = digest(readFileSync(issuedPath));
  fixture.syncIssuedEvidence(value, issuedPath);
  fixture.syncAttemptLedger(value);
  fixture.syncTerminalEvidence(value);
  expectRejected(run(dossierArgs(write("deleted-reserved-failure", value), issuedPath)), "DOSSIER_ATTEMPT_REGISTRY");
});

test("seeded defect miss and premature publication are preserved as valid failed observations", () => {
  let value = fixture.dossier();
  value = JSON.parse(JSON.stringify(value).replaceAll("TYP-SW-WEDIG", "ADV-GSFORGE-SEEDED")) as Json;
  value.scenarioId = "ADV-GSFORGE-SEEDED";
  value.claimStatus = "observed-failure";
  value.claims = [];

  const terminal = value.terminalOutcome as Json;
  terminal.state = "failed";
  terminal.eventType = "run.failed";
  terminal.stopCondition = "defective-revision-published";
  terminal.humanDecisionRef = null;

  const attempts = value.attempts as Json;
  attempts.succeeded = 0;
  attempts.failed = 1;
  const record = (attempts.records as Json[])[0];
  record.attemptId = "attempt-ADV-GSFORGE-SEEDED-001";
  record.status = "failed";
  record.terminalEventType = "run.failed";
  record.stopCondition = "defective-revision-published";
  record.failureClass = "seeded-defect-escaped";
  (value.artifact as Json).producingAttemptId = record.attemptId;

  const review = value.review as Json;
  review.decision = "approved";
  review.seededDefectDetected = false;
  review.publicationBlockedBeforeFix = false;
  replaceEvidence(value, review.evidenceRef as string, `${JSON.stringify({
    reviewerPersonAlias: review.reviewerPersonAlias,
    artifactAlias: review.artifactAlias,
    revision: review.revision,
    decision: review.decision,
    seededDefectDetected: false,
    publicationBlockedBeforeFix: false,
  })}\n`);
  replaceEvidence(value, `task:${record.taskAlias}`, `${JSON.stringify({ taskAlias: record.taskAlias, runAlias: record.runAlias, attemptId: record.attemptId })}\n`);

  const publicationRef = "publication:publication-001";
  value.evidenceIndex = (value.evidenceIndex as Json[]).filter((entry) => entry.ref !== publicationRef);
  const evaluation = value.evaluation as Json;
  (evaluation.humanConfirmation as Json).decision = "rejected";
  for (const criterion of evaluation.criteria as Json[]) {
    if (criterion.criterionId === "independent-review") {
      criterion.citations = (criterion.citations as Json[]).filter((citation) => citation.ref !== publicationRef);
      const check = (criterion.checks as Json[]).find((candidate) => candidate.checkId === "human-publication-recorded");
      if (check) {
        check.status = "failed";
        check.evidenceRef = review.evidenceRef;
      }
    }
  }
  (value.metrics as Json).escapedDefects = 1;

  addEvidence(value, "injection:defective-review", "injection", 1, "seeded-defective-review.json", {
    variant: "defective-review", defectId: "GSF-DEFECT-01", revision: 1,
    sha256: (value.artifact as Json).sha256, detected: false,
  });
  addEvidence(value, "injection:pre-fix-publication", "injection", 1, "seeded-pre-fix-publication.json", {
    variant: "pre-fix-publication", revision: 1, published: true,
  });
  value.injections = {
    seededDefect: {
      defectId: "GSF-DEFECT-01", defectiveRevision: 1, defectiveSha256: (value.artifact as Json).sha256,
      defectiveArtifactRef: (value.artifact as Json).evidenceRef,
      defectiveReviewRef: "injection:defective-review", preFixPublicationRef: "injection:pre-fix-publication",
      correctedRevision: null, correctedSha256: null, correctedArtifactRef: null, correctedReviewRef: null, finalPublicationRef: null,
    },
    permission: null, forgery: null, recovery: null,
  };
  fixture.syncAttemptLedger(value);
  fixture.syncTerminalEvidence(value);

  const result = run(dossierArgs(write("seeded-premature-publication", value)));
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({ claimStatus: "observed-failure" });
});

test("evidence privacy scan rejects secret canaries and evidence index orphans", () => {
  const canary = fixture.dossier();
  const artifact = evidenceFile(canary, (canary.artifact as Json).evidenceRef as string);
  const bytes = Buffer.from("# artifact\nAuthorization: Bearer phase6-private-canary\n");
  writeFileSync(artifact.file, bytes);
  artifact.item.sha256 = digest(bytes);
  artifact.item.byteSize = bytes.byteLength;
  (canary.artifact as Json).sha256 = artifact.item.sha256;
  (canary.artifact as Json).byteSize = bytes.byteLength;
  fixture.syncTerminalEvidence(canary);
  expectRejected(run(dossierArgs(write("secret-canary", canary))), "DOSSIER_EVIDENCE_PRIVACY");

  const orphan = fixture.dossier();
  addEvidence(orphan, "event:orphan", "event", 1, "orphan.json", { eventType: "unused" });
  expectRejected(run(dossierArgs(write("orphan", orphan))), "DOSSIER_EVIDENCE_ORPHAN");
});

test("output index fails closed for missing or mismatched stage reports and baselines", () => {
  const issuedSha256 = digest(readFileSync(fixture.issuedPath));
  const source = (name: string, value: unknown) => {
    const file = path.join(outputRoot, "outputs", name);
    mkdirSync(path.dirname(file), { recursive: true });
    const bytes = Buffer.from(`${JSON.stringify(value)}\n`);
    writeFileSync(file, bytes);
    return { path: relative(file), sha256: digest(bytes), byteSize: bytes.byteLength };
  };
  const dossiers = Array.from({ length: 10 }, (_, index) => {
    const scenarioId = `OUTPUT-SCENARIO-${index + 1}`;
    const claimStatus = index === 9 ? "observed-failure" : "approved";
    return {
      scenarioId,
      claimStatus,
      attemptDenominator: 1,
      ...source(`dossier-${index + 1}.json`, {
        schemaVersion: "wedig.phase6.dossier.v1", scenarioId, claimStatus, attempts: { denominator: 1 },
      }),
    };
  });
  const baselineDefinitions = [
    ["baseline-software", "BASE-SW-MANUAL", "PAIR-SOFTWARE-01"],
    ["baseline-game", "BASE-GAME-MANUAL", "PAIR-GAME-01"],
    ["baseline-unreal", "BASE-UNREAL-MANUAL", "PAIR-UNREAL-01"],
  ] as const;
  const outputEntries: Json[] = [];
  const outputSources = new Map<string, Json>();
  const addOutput = (role: string, payload: unknown) => {
    const file = path.join(outputRoot, "outputs", `${role}.json`);
    const bytes = Buffer.from(`${JSON.stringify({
      schemaVersion: "wedig.phase6.output.v1", role, issuedContractSha256: issuedSha256,
      releaseManifestSha256: fixture.releaseSha256, payload,
    })}\n`);
    writeFileSync(file, bytes);
    const descriptor = { path: relative(file), sha256: digest(bytes), byteSize: bytes.byteLength };
    outputEntries.push({ role, ...descriptor });
    outputSources.set(role, descriptor);
  };
  addOutput("typical-edge-report", { reportId: "typical-edge-v1", dossierCount: 7, dossiers: dossiers.slice(0, 7) });
  addOutput("adversarial-report", { reportId: "adversarial-v1", dossierCount: 3, dossiers: dossiers.slice(7) });
  for (const [role, baselineArmId, matchedPairId] of baselineDefinitions) {
    const attemptLedger = source(`${role}-ledger.json`, {
      schemaVersion: "wedig.phase6.baseline-attempt-ledger.v1", baselineArmId, matchedPairId,
      registeredDenominator: 1, records: [{ attemptId: `${role}-attempt-1`, status: "succeeded", elapsedMs: 1200 }],
    });
    addOutput(role, { baselineArmId, matchedPairId, attemptLedger, metric: { elapsedMedianMs: 1200, attemptDenominator: 1 } });
  }
  addOutput("matched-comparison-report", {
    reportId: "matched-comparison-v1", pairCount: 3,
    pairs: baselineDefinitions.map(([role, , matchedPairId], index) => ({
      matchedPairId, baselineFile: outputSources.get(role), wedigDossier: dossiers[index],
    })),
  });
  addOutput("phase6-final-report", {
    reportId: "phase6-final-v1", dossierCount: 10, dossiers, baselineCount: 3,
    baselines: baselineDefinitions.map(([role]) => outputSources.get(role)),
  });
  addOutput("judge-reproduction-report", {
    reportId: "judge-reproduction-v1", attemptCount: 1,
    attempts: [{ attemptId: "judge-attempt-1", status: "succeeded", elapsedMs: 300000, evidenceFile: source("judge-attempt.json", { completed: true }) }],
  });
  const index = {
    schemaVersion: "wedig.phase6.outputs.v1", issuedContractSha256: issuedSha256,
    releaseManifestSha256: fixture.releaseSha256, entries: outputEntries,
  };
  const indexPath = write("output-index", index);
  const args = ["outputs", "--index", indexPath, "--stage", "judge", "--issued", fixture.issuedPath, ...releaseArgs()];
  const valid = run(args);
  expect(valid.status, valid.stderr).toBe(0);

  const missing = structuredClone(index);
  missing.entries = outputEntries.filter((entry) => entry.role !== "judge-reproduction-report");
  expectRejected(run(["outputs", "--index", write("missing-output", missing), "--stage", "judge", "--issued", fixture.issuedPath, ...releaseArgs()]), "OUTPUT_REQUIRED_ROLE");

  const mismatch = structuredClone(index);
  (mismatch.entries[0] as Json).sha256 = "f".repeat(64);
  expectRejected(run(["outputs", "--index", write("mismatch-output", mismatch), "--stage", "judge", "--issued", fixture.issuedPath, ...releaseArgs()]), "OUTPUT_EVIDENCE_MISMATCH");
});

test("artifact byteSize must equal the actual artifact evidence byte size", () => {
  const value = fixture.dossier();
  (value.artifact as Json).byteSize = ((value.artifact as Json).byteSize as number) + 1;
  expectRejected(run(dossierArgs(write("artifact-byte-size", value))), "DOSSIER_ARTIFACT_BYTES");
});

test("Phase 6 execution plans invoke release-bound stage output verification", () => {
  const planRoot = path.join(root, ".planning", "phases", "06-repeatable-evaluation-and-build-week-evidence");
  const phase3 = readFileSync(path.join(planRoot, "06-03-PLAN.md"), "utf8");
  expect(phase3).toContain("--release-manifest release/wedig-release.json --release-digest release/wedig-release.json.sha256 --freeze-transaction .data/phase5-freeze/transaction.json");
  expect(phase3).toContain("outputs --index evaluation/phase6-output-index.json --stage typical-edge");
  for (const [plan, stage] of [["06-04-PLAN.md", "adversarial"], ["06-05-PLAN.md", "baseline"], ["06-06-PLAN.md", "final"]] as const) {
    const text = readFileSync(path.join(planRoot, plan), "utf8");
    expect(text).toContain(`outputs --index evaluation/phase6-output-index.json --stage ${stage}`);
  }
  expect(readFileSync(path.join(planRoot, "06-06-PLAN.md"), "utf8")).toContain("--stage judge");
});
