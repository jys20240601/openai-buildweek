import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";
import { createPhase6Fixture } from "./fixtures/phase6/dossier-fixture";

type Json = Record<string, unknown>;
type Result = SpawnSyncReturns<string>;

const root = path.resolve(".");
const validator = path.join(root, "scripts", "phase6-evidence-validator.mjs");
const outputRoot = mkdtempSync(path.join(root, "test-results", "phase6-r4-"));
const fixture = createPhase6Fixture({
  root,
  outputRoot,
  templatePath: path.join(root, "tests", "fixtures", "phase6", "valid-dossier-template.json"),
  scenariosPath: path.join(root, "evaluation", "scenarios-v1.json"),
  rubricPath: path.join(root, "evaluation", "rubric-v1.json"),
}) as ReturnType<typeof createPhase6Fixture> & Record<string, string>;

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
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
  return file;
}

function run(args: string[]): Result {
  return spawnSync(process.execPath, [validator, ...args], { cwd: root, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
}

function releaseArgs() {
  const basic = [
    "--release-manifest", fixture.releasePath,
    "--release-digest", fixture.releaseDigestPath,
    "--freeze-transaction", fixture.freezeTransactionPath,
  ];
  if (!fixture.externalUatPath) return basic;
  return [...basic,
    "--external-uat", fixture.externalUatPath,
    "--staged-uat", fixture.stagedUatPath,
    "--staged-candidate", fixture.stagedCandidatePath,
    "--staged-candidate-digest", fixture.stagedCandidateDigestPath,
    "--staged-frozen", fixture.stagedFrozenPath,
    "--staged-frozen-digest", fixture.stagedFrozenDigestPath,
    "--settings", fixture.settingsPath,
    "--ci-evidence", fixture.ciEvidencePath,
    "--task-proof-before", fixture.taskProofBeforePath,
    "--task-proof-after", fixture.taskProofAfterPath,
    "--candidate-readiness", fixture.candidateReadinessPath,
    "--trace", fixture.tracePath,
    "--footage", `main-demo=${fixture.footagePath}`,
    "--frozen-readiness", fixture.frozenReadinessPath,
    "--candidate-git-path", fixture.candidateGitPath,
  ];
}

function issuedArgs() {
  return fixture.issuedCommit ? ["--issued-commit", fixture.issuedCommit] : [];
}

function dossierArgs(input: string) {
  return ["dossier", "--input", input, "--issued", fixture.issuedPath, ...issuedArgs(), ...releaseArgs()];
}

function expectRejected(result: Result, code: string) {
  expect(result.status).not.toBe(0);
  expect(result.stderr.trim()).toBe(`PHASE6_EVIDENCE_INVALID:${code}`);
}

function addEvidence(value: Json, ref: string, kind: string, name: string, payload: unknown) {
  const file = path.join(outputRoot, "evidence", name);
  const bytes = Buffer.from(`${JSON.stringify(payload)}\n`);
  writeFileSync(file, bytes);
  (value.evidenceIndex as Json[]).push({
    ref, kind, sha256: digest(bytes), byteSize: bytes.byteLength, revision: 1,
    source: { type: "local", path: relative(file) },
  });
}

test.afterAll(() => rmSync(outputRoot, { recursive: true, force: true }));

test("uses the exact Phase 5 R4 transaction schema and all staged proof bytes", () => {
  const transaction = JSON.parse(readFileSync(fixture.freezeTransactionPath, "utf8")) as Json;
  expect(Object.keys(transaction).sort()).toEqual([
    "afterUatSha256", "beforeUatSha256", "candidateManifestSha256", "candidateReadinessPathSha256",
    "candidateReadinessSha256", "ciEvidenceSha256", "ciReceiptSha256", "ciSelectorSha256", "evidenceCommit",
    "footage", "frozenAt", "frozenManifestSha256", "frozenReadiness", "nodeExecutableSha256",
    "proofBindingSha256", "releaseId", "schemaVersion", "settingsPathSha256", "settingsSha256", "sourceCommit",
    "status", "taskProofAfterPathSha256", "taskProofAfterSha256", "taskProofBeforePathSha256",
    "taskProofBeforeSha256", "tracePathSha256", "traceSha256",
  ].sort());
  expect(transaction.frozenReadiness).not.toBeNull();
  const result = run(["issued", "--input", fixture.issuedPath, ...issuedArgs(), ...releaseArgs()]);
  expect(result.status, result.stderr).toBe(0);

  const stripped = structuredClone(transaction);
  delete stripped.ciSelectorSha256;
  expectRejected(run([
    "issued", "--input", fixture.issuedPath, ...issuedArgs(), ...releaseArgs().map((entry, index, all) =>
      all[index - 1] === "--freeze-transaction" ? write("stripped-transaction", stripped) : entry),
  ]), "FREEZE_TRANSACTION_KEYS");
});

test("issued contract is anchored to an ancestor commit and immutable digest archive", () => {
  expect(fixture.issuedCommit).toMatch(/^[a-f0-9]{40}$/);
  expect(path.basename(fixture.issuedPath)).toBe(`${digest(readFileSync(fixture.issuedPath))}.json`);
  const pointer = JSON.parse(readFileSync(fixture.issuedCurrentPath, "utf8")) as Json;
  expect(pointer).toEqual({
    schemaVersion: "wedig.phase6.issued-pointer.v1",
    sha256: digest(readFileSync(fixture.issuedPath)),
    archive: path.basename(fixture.issuedPath),
  });
  const valid = run(["issued", "--input", fixture.issuedPath, "--issued-commit", fixture.issuedCommit, ...releaseArgs()]);
  expect(valid.status, valid.stderr).toBe(0);
  expectRejected(run(["issued", "--input", fixture.issuedPath, ...releaseArgs()]), "USAGE");
});

test("outputs invokes full dossier validation for every required issued scenario", () => {
  const scenarios = (fixture.issued.scenarios as Json[]).slice(0, 7);
  const dossiers = scenarios.map((scenario, index) => {
    const fake = {
      schemaVersion: "wedig.phase6.dossier.v1", scenarioId: scenario.id,
      claimStatus: "approved", attempts: { denominator: 1 },
    };
    const file = write(`shallow-dossier-${index}`, fake);
    const bytes = readFileSync(file);
    return { scenarioId: scenario.id, path: relative(file), sha256: digest(bytes), byteSize: bytes.byteLength, claimStatus: "approved", attemptDenominator: 1 };
  });
  const issuedSha256 = digest(readFileSync(fixture.issuedPath));
  const outputFile = write("shallow-typical-edge", {
    schemaVersion: "wedig.phase6.output.v1", role: "typical-edge-report",
    issuedContractSha256: issuedSha256, releaseManifestSha256: fixture.releaseSha256,
    payload: { reportId: "typical-edge-v1", dossierCount: 7, dossiers },
  });
  const outputBytes = readFileSync(outputFile);
  const index = write("shallow-index", {
    schemaVersion: "wedig.phase6.outputs.v1", issuedContractSha256: issuedSha256,
    releaseManifestSha256: fixture.releaseSha256,
    entries: [{ role: "typical-edge-report", path: relative(outputFile), sha256: digest(outputBytes), byteSize: outputBytes.byteLength }],
  });
  expectRejected(run([
    "outputs", "--index", index, "--stage", "typical-edge", "--issued", fixture.issuedPath,
    ...issuedArgs(), ...releaseArgs(),
  ]), "OUTPUT_DOSSIER_INVALID");
});

test("baseline ledger requires preregistry bindings, digest chain, and evidence references", () => {
  const value = fixture.dossier();
  addEvidence(value, "ledger:baseline-sw", "attempt-ledger", "r4-baseline-ledger.json", {
    schemaVersion: "wedig.phase6.baseline-attempt-ledger.v1", baselineArmId: "BASE-SW-MANUAL",
    matchedPairId: "PAIR-SOFTWARE-01", registeredDenominator: 1,
    records: [{ attemptId: "baseline-attempt-001", status: "succeeded", elapsedMs: 1320000 }],
  });
  addEvidence(value, "metric:baseline-sw", "baseline-metric", "r4-baseline-metric.json", {
    schemaVersion: "wedig.phase6.baseline-metric.v1", matchedPairId: "PAIR-SOFTWARE-01", armId: "BASE-SW-MANUAL",
    metric: "elapsedMs", unit: "milliseconds", value: 1320000, attemptDenominator: 1, attemptLedgerRef: "ledger:baseline-sw",
  });
  const claim = (value.claims as Json[])[0];
  claim.kind = "multiplier";
  claim.statement = "2x observed baseline-to-WeDig elapsed-time ratio for PAIR-SOFTWARE-01.";
  claim.evidenceRefs = ["metric:baseline-sw", "ledger:baseline-sw", "event:terminal-001"];
  claim.observed = {
    matchedPairId: "PAIR-SOFTWARE-01", baselineArmId: "BASE-SW-MANUAL", wedigScenarioId: "TYP-SW-WEDIG",
    numeratorMetric: "elapsedMs", denominatorMetric: "elapsedMs", numerator: 1320000, denominator: 660000,
    ratio: 2, unit: "milliseconds", baselineAttemptDenominator: 1, wedigAttemptDenominator: 1,
    baselineEvidenceRef: "metric:baseline-sw", wedigEvidenceRef: "event:terminal-001",
  };
  expectRejected(run(dossierArgs(write("unbound-baseline", value))), "UNSUPPORTED_MULTIPLIER_LEDGER");

  const bound = fixture.dossier();
  const issuedSha256 = digest(readFileSync(fixture.issuedPath));
  const rubricSha256 = digest(readFileSync(path.join(root, "evaluation", "rubric-v1.json")));
  const baselineArm = (fixture.issued.baselineArms as Json[]).find((arm) => arm.id === "BASE-SW-MANUAL") as Json;
  const baselineArmSha256 = digest(canonical(baselineArm));
  addEvidence(bound, "handoff:baseline-sw-001", "task", "r4-bound-handoff.json", {
    attemptId: "baseline-sw-attempt-001", producerPersonAlias: "person-baseline-producer-001",
    manualHandoffs: 2, events: ["copy-task", "copy-result"],
  });
  addEvidence(bound, "review:baseline-sw-001", "review", "r4-bound-review.json", {
    attemptId: "baseline-sw-attempt-001", independentReviews: 1, reviewerPersonAliases: ["person-reviewer-001"],
  });
  const record: Json = {
    sequence: 1, attemptId: "baseline-sw-attempt-001", status: "succeeded", elapsedMs: 1320000,
    manualHandoffs: 2, independentReviews: 1, handoffEvidenceRef: "handoff:baseline-sw-001",
    reviewEvidenceRef: "review:baseline-sw-001", previousDigest: "0".repeat(64), recordDigest: "",
  };
  const digestable = { ...record };
  delete digestable.recordDigest;
  record.recordDigest = digest(canonical(digestable));
  const ledger = {
    schemaVersion: "wedig.phase6.baseline-attempt-ledger.v1", issuedContractSha256: issuedSha256,
    releaseManifestSha256: fixture.releaseSha256, rubricSha256, baselineArmSha256,
    baselineArmId: "BASE-SW-MANUAL", matchedPairId: "PAIR-SOFTWARE-01", pairedScenarioId: "TYP-SW-WEDIG",
    identities: {
      producer: { personAlias: "person-baseline-producer-001", githubAlias: "github-baseline-producer-001", agentAlias: "agent-baseline-producer-001" },
      reviewer: { personAlias: "person-reviewer-001", githubAlias: "github-reviewer-001", agentAlias: "agent-reviewer-001" },
    },
    registeredAttemptIds: ["baseline-sw-attempt-001"], registeredDenominator: 1, records: [record], headDigest: record.recordDigest,
  };
  const ledgerBytes = Buffer.from(`${JSON.stringify(ledger)}\n`);
  addEvidence(bound, "ledger:baseline-sw-bound", "attempt-ledger", "r4-bound-ledger.json", ledger);
  addEvidence(bound, "metric:baseline-sw-bound", "baseline-metric", "r4-bound-metric.json", {
    schemaVersion: "wedig.phase6.baseline-metric.v1", issuedContractSha256: issuedSha256,
    releaseManifestSha256: fixture.releaseSha256, rubricSha256, baselineArmSha256,
    matchedPairId: "PAIR-SOFTWARE-01", armId: "BASE-SW-MANUAL", metric: "elapsedMs", unit: "milliseconds",
    value: 1320000, attemptDenominator: 1, attemptLedgerRef: "ledger:baseline-sw-bound", attemptLedgerSha256: digest(ledgerBytes),
  });
  const boundClaim = (bound.claims as Json[])[0];
  boundClaim.kind = "multiplier";
  boundClaim.statement = "2x observed baseline-to-WeDig elapsed-time ratio for PAIR-SOFTWARE-01.";
  boundClaim.evidenceRefs = ["metric:baseline-sw-bound", "ledger:baseline-sw-bound", "handoff:baseline-sw-001", "review:baseline-sw-001", "event:terminal-001"];
  boundClaim.observed = {
    matchedPairId: "PAIR-SOFTWARE-01", baselineArmId: "BASE-SW-MANUAL", wedigScenarioId: "TYP-SW-WEDIG",
    numeratorMetric: "elapsedMs", denominatorMetric: "elapsedMs", numerator: 1320000, denominator: 660000,
    ratio: 2, unit: "milliseconds", baselineAttemptDenominator: 1, wedigAttemptDenominator: 1,
    baselineEvidenceRef: "metric:baseline-sw-bound", wedigEvidenceRef: "event:terminal-001",
  };
  const accepted = run(dossierArgs(write("bound-baseline", bound)));
  expect(accepted.status, accepted.stderr).toBe(0);

  const legacyLedgerFile = write("legacy-output-ledger", {
    schemaVersion: "wedig.phase6.baseline-attempt-ledger.v1", baselineArmId: "BASE-SW-MANUAL",
    matchedPairId: "PAIR-SOFTWARE-01", registeredDenominator: 1,
    records: [{ attemptId: "baseline-sw-attempt-001", status: "succeeded", elapsedMs: 1320000 }],
  });
  const legacyLedgerBytes = readFileSync(legacyLedgerFile);
  const baselineOutput = write("legacy-baseline-output", {
    schemaVersion: "wedig.phase6.output.v1", role: "baseline-software",
    issuedContractSha256: issuedSha256, releaseManifestSha256: fixture.releaseSha256,
    payload: {
      baselineArmId: "BASE-SW-MANUAL", matchedPairId: "PAIR-SOFTWARE-01",
      attemptLedger: { path: relative(legacyLedgerFile), sha256: digest(legacyLedgerBytes), byteSize: legacyLedgerBytes.byteLength },
      metric: { elapsedMedianMs: 1320000, attemptDenominator: 1 },
    },
  });
  const baselineOutputBytes = readFileSync(baselineOutput);
  const baselineIndex = write("legacy-baseline-index", {
    schemaVersion: "wedig.phase6.outputs.v1", issuedContractSha256: issuedSha256,
    releaseManifestSha256: fixture.releaseSha256,
    entries: [{ role: "baseline-software", path: relative(baselineOutput), sha256: digest(baselineOutputBytes), byteSize: baselineOutputBytes.byteLength }],
  });
  expectRejected(run([
    "outputs", "--index", baselineIndex, "--stage", "baseline", "--issued", fixture.issuedPath,
    ...issuedArgs(), ...releaseArgs(),
  ]), "OUTPUT_BASELINE_IDENTITY");
});

test("privacy scanning rejects all WeDig production capability prefixes", () => {
  for (const prefix of ["oc_", "oca_", "ocl_", "oas_", "ocu_"]) {
    const value = fixture.dossier();
    const artifact = value.artifact as Json;
    const item = (value.evidenceIndex as Json[]).find((entry) => entry.ref === artifact.evidenceRef) as Json;
    const file = path.resolve(root, (item.source as Json).path as string);
    const bytes = Buffer.from(`# artifact\n${prefix}${"a1B2c3D4e5F6g7H8i9J0kLmNoPqRsTuV"}\n`);
    writeFileSync(file, bytes);
    item.sha256 = digest(bytes);
    item.byteSize = bytes.byteLength;
    artifact.sha256 = item.sha256;
    artifact.byteSize = bytes.byteLength;
    fixture.syncTerminalEvidence(value);
    expectRejected(run(dossierArgs(write(`privacy-${prefix}`, value))), "DOSSIER_EVIDENCE_PRIVACY");
  }
});

test("stable reader rejects an ancestor junction swap even when the file identity is unchanged", () => {
  const storeA = path.join(outputRoot, "ancestor-a");
  const storeB = path.join(outputRoot, "ancestor-b");
  const junction = path.join(outputRoot, "ancestor-current");
  mkdirSync(storeA);
  mkdirSync(storeB);
  const script = [
    `import { linkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";`,
    `import path from "node:path";`,
    `import { readStableFile } from ${JSON.stringify(pathToFileURL(validator).href)};`,
    `const storeA=${JSON.stringify(storeA)}, storeB=${JSON.stringify(storeB)}, junction=${JSON.stringify(junction)};`,
    `writeFileSync(path.join(storeA,"proof.txt"),"same bytes\\n");`,
    `linkSync(path.join(storeA,"proof.txt"),path.join(storeB,"proof.txt"));`,
    `symlinkSync(storeA,junction,"junction");`,
    `try { readStableFile(path.join(junction,"proof.txt"),"ANCESTOR_TOCTOU",()=>{rmSync(junction);symlinkSync(storeB,junction,"junction");}); }`,
    `catch (cause) { process.stdout.write(String(cause.code)); }`,
  ].join("\n");
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], { cwd: root, encoding: "utf8" });
  expect(result.stdout).toBe("ANCESTOR_TOCTOU");
});

test("standalone fresh judge attempt is release-bound and fail-closed", () => {
  const evidenceFile = write("fresh-judge-evidence", {
    observer: "person-judge-001", result: "first independently reproduced result", roomAlias: "room-public-001",
  });
  const evidenceBytes = readFileSync(evidenceFile);
  const attemptFile = write("fresh-judge-attempt", {
    schemaVersion: "wedig.phase6.judge-attempt.v1",
    attemptId: "judge-attempt-001",
    issuedContractSha256: digest(readFileSync(fixture.issuedPath)),
    releaseManifestSha256: fixture.releaseSha256,
    rubricSha256: digest(readFileSync(path.join(root, "evaluation", "rubric-v1.json"))),
    startedAt: "2026-07-22T00:02:00.000Z",
    completedAt: "2026-07-22T00:07:00.000Z",
    status: "succeeded",
    elapsedMs: 300000,
    identity: { personAlias: "person-judge-001", githubAlias: "github-judge-001", agentAlias: "agent-judge-001" },
    steps: ["open-site", "join-room", "connect-codex", "execute-task", "review-result", "inspect-evidence"].map((action, index) => ({
      sequence: index + 1, action, status: "passed", evidenceRef: "judge:evidence-001",
    })),
    evidenceIndex: [{
      ref: "judge:evidence-001", path: relative(evidenceFile), sha256: digest(evidenceBytes), byteSize: evidenceBytes.byteLength,
    }],
    limitations: ["One fresh judge account on the frozen release; not a population-level usability claim."],
  });
  const attemptDigest = `${attemptFile}.sha256`;
  writeFileSync(attemptDigest, `${digest(readFileSync(attemptFile))}\n`);
  const args = [
    "judge-attempt", "--input", attemptFile, "--attempt-digest", attemptDigest,
    "--issued", fixture.issuedPath, ...issuedArgs(), ...releaseArgs(),
  ];
  const valid = run(args);
  expect(valid.status, valid.stderr).toBe(0);

  writeFileSync(attemptDigest, `${"f".repeat(64)}\n`);
  expectRejected(run(args), "JUDGE_ATTEMPT_DIGEST");

  writeFileSync(attemptDigest, `${digest(readFileSync(attemptFile))}\n`);
  writeFileSync(evidenceFile, "tampered judge evidence\n");
  expectRejected(run(args), "JUDGE_ATTEMPT_EVIDENCE");
});
