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
const scenariosFile = path.join(root, "evaluation", "scenarios-v1.json");
const rubricFile = path.join(root, "evaluation", "rubric-v1.json");
const dossierTemplate = path.join(root, "tests", "fixtures", "phase6", "valid-dossier-template.json");
mkdirSync(path.join(root, "test-results"), { recursive: true });
const outputRoot = mkdtempSync(path.join(root, "test-results", "phase6-r3-"));
const fixture = createPhase6Fixture({ root, outputRoot, templatePath: dossierTemplate, scenariosPath: scenariosFile, rubricPath: rubricFile });

function digest(bytes: Buffer | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

function write(name: string, value: unknown) {
  const file = path.join(outputRoot, `${name}.json`);
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
  return file;
}

function run(args: string[]): Result {
  return spawnSync(process.execPath, [validator, ...args], { cwd: root, encoding: "utf8", maxBuffer: 2 * 1024 * 1024 });
}

function releaseArgs({ transaction = true, digestPath = fixture.releaseDigestPath } = {}) {
  return [
    "--release-manifest", fixture.releasePath,
    "--release-digest", digestPath,
    ...(transaction ? ["--freeze-transaction", fixture.freezeTransactionPath] : []),
  ];
}

function dossierArgs(input: string, issued = fixture.issuedPath) {
  return ["dossier", "--input", input, "--issued", issued, ...releaseArgs()];
}

function expectRejected(result: Result, code: string) {
  expect(result.status).not.toBe(0);
  expect(result.stderr.trim()).toBe(`PHASE6_EVIDENCE_INVALID:${code}`);
}

function evidence(value: Json, ref: string) {
  const item = (value.evidenceIndex as Json[]).find((candidate) => candidate.ref === ref);
  if (!item) throw new Error(`missing evidence ${ref}`);
  return { item, file: path.resolve(root, (item.source as Json).path as string) };
}

function addEvidence(value: Json, ref: string, kind: string, name: string, payload: unknown) {
  const file = path.join(outputRoot, "evidence", name);
  const bytes = Buffer.from(`${JSON.stringify(payload)}\n`);
  writeFileSync(file, bytes);
  (value.evidenceIndex as Json[]).push({
    ref, kind, sha256: digest(bytes), byteSize: bytes.byteLength, revision: 1,
    source: { type: "local", path: path.relative(root, file).replaceAll(path.sep, "/") },
  });
}

test.afterAll(() => rmSync(outputRoot, { recursive: true, force: true }));

test("release digest requires the actual .json.sha256 path", () => {
  expect(path.basename(fixture.releaseDigestPath)).toBe("wedig-release.json.sha256");
  const wrongPath = path.join(outputRoot, "wedig-release.sha256");
  writeFileSync(wrongPath, readFileSync(fixture.releaseDigestPath));
  expectRejected(run(["issued", "--input", fixture.issuedPath, ...releaseArgs({ digestPath: wrongPath })]), "RELEASE_DIGEST_PATH");
});

test("published Phase 5 freeze transaction is mandatory and rejects a runtime self-attestation", () => {
  expectRejected(run(["issued", "--input", fixture.issuedPath, ...releaseArgs({ transaction: false })]), "USAGE");
  const transaction = JSON.parse(readFileSync(fixture.freezeTransactionPath, "utf8")) as Json;
  transaction.evidenceCommit = fixture.sourceCommit;
  expectRejected(run([
    "issued", "--input", fixture.issuedPath,
    "--release-manifest", fixture.releasePath,
    "--release-digest", fixture.releaseDigestPath,
    "--freeze-transaction", write("self-attested-freeze", transaction),
  ]), "FREEZE_TRANSACTION_BINDING");

  const tamperedStage = path.join(outputRoot, "tampered-freeze");
  mkdirSync(tamperedStage, { recursive: true });
  for (const name of ["candidate.json", "candidate.json.sha256", "frozen.json", "frozen.json.sha256", "transaction.json"]) {
    writeFileSync(path.join(tamperedStage, name), readFileSync(path.join(path.dirname(fixture.freezeTransactionPath), name)));
  }
  writeFileSync(path.join(tamperedStage, "frozen.json"), "self-generated runtime freeze\n");
  expectRejected(run([
    "issued", "--input", fixture.issuedPath,
    "--release-manifest", fixture.releasePath,
    "--release-digest", fixture.releaseDigestPath,
    "--freeze-transaction", path.join(tamperedStage, "transaction.json"),
  ]), "FREEZE_STAGED_BYTES");
});

test("issued contract must predate every dossier attempt", () => {
  const issued = structuredClone(fixture.issued);
  (issued.binding as Json).issuedAt = "2026-07-22T00:02:00.000Z";
  const issuedPath = write("posthoc-issued", issued);
  const value = fixture.dossier();
  value.issuedContractSha256 = digest(readFileSync(issuedPath));
  value.versionBinding = structuredClone(issued.binding);
  fixture.syncIssuedEvidence(value, issuedPath);
  fixture.syncAttemptLedger(value);
  fixture.syncTerminalEvidence(value);
  expectRejected(run(dossierArgs(write("posthoc-dossier", value), issuedPath)), "DOSSIER_ISSUED_TIME");
});

test("typical-edge stage exists and generic observed payloads are rejected", () => {
  const issuedSha256 = digest(readFileSync(fixture.issuedPath));
  const file = path.join(outputRoot, "generic-output.json");
  const bytes = Buffer.from(`${JSON.stringify({
    schemaVersion: "wedig.phase6.output.v1",
    role: "typical-edge-report",
    issuedContractSha256: issuedSha256,
    releaseManifestSha256: fixture.releaseSha256,
    payload: { observed: true },
  })}\n`);
  writeFileSync(file, bytes);
  const index = {
    schemaVersion: "wedig.phase6.outputs.v1",
    issuedContractSha256: issuedSha256,
    releaseManifestSha256: fixture.releaseSha256,
    entries: [{
      role: "typical-edge-report",
      path: path.relative(root, file).replaceAll(path.sep, "/"),
      sha256: digest(bytes),
      byteSize: bytes.byteLength,
    }],
  };
  expectRejected(run([
    "outputs", "--index", write("generic-output-index", index), "--stage", "typical-edge",
    "--issued", fixture.issuedPath, ...releaseArgs(),
  ]), "OUTPUT_PAYLOAD_SCHEMA");
});

test("multiplier claims reject arbitrary metric names without a verified baseline attempt ledger", () => {
  const value = fixture.dossier();
  const claims = value.claims as Json[];
  claims[0] = {
    claimId: "claim-arbitrary-ratio",
    kind: "multiplier",
    statement: "2x observed ratio.",
    evidenceRefs: ["metric:baseline-arbitrary", "metric:wedig-arbitrary"],
    observed: {
      matchedPairId: "PAIR-SOFTWARE-01", baselineArmId: "BASE-SW-MANUAL", wedigScenarioId: "TYP-SW-WEDIG",
      numeratorMetric: "inventedScore", denominatorMetric: "inventedScore", numerator: 200, denominator: 100,
      ratio: 2, unit: "points", baselineAttemptDenominator: 1, wedigAttemptDenominator: 1,
      baselineEvidenceRef: "metric:baseline-arbitrary", wedigEvidenceRef: "metric:wedig-arbitrary",
    },
  };
  addEvidence(value, "metric:baseline-arbitrary", "baseline-metric", "baseline-arbitrary.json", {
    matchedPairId: "PAIR-SOFTWARE-01", armId: "BASE-SW-MANUAL", metric: "inventedScore",
    unit: "points", value: 200, attemptDenominator: 1,
  });
  addEvidence(value, "metric:wedig-arbitrary", "wedig-metric", "wedig-arbitrary.json", {
    matchedPairId: "PAIR-SOFTWARE-01", scenarioId: "TYP-SW-WEDIG", metric: "inventedScore",
    unit: "points", value: 100, attemptDenominator: 1,
  });
  expectRejected(run(dossierArgs(write("arbitrary-multiplier", value))), "UNSUPPORTED_MULTIPLIER_LEDGER");
});

test("privacy scanning rejects GitHub and room capability secret forms", () => {
  for (const [name, secret] of [
    ["github-oauth", "gho_1234567890abcdefghijkl"],
    ["github-pat", "ghp_1234567890abcdefghijkl"],
    ["room-capability", "wedig_room_capability_1234567890abcdef"],
    ["agent-capability", "wedig_agent_capability_1234567890abcdef"],
  ]) {
    const value = fixture.dossier();
    const artifact = evidence(value, (value.artifact as Json).evidenceRef as string);
    const bytes = Buffer.from(`# artifact\n${secret}\n`);
    writeFileSync(artifact.file, bytes);
    artifact.item.sha256 = digest(bytes);
    artifact.item.byteSize = bytes.byteLength;
    (value.artifact as Json).sha256 = artifact.item.sha256;
    (value.artifact as Json).byteSize = bytes.byteLength;
    fixture.syncTerminalEvidence(value);
    expectRejected(run(dossierArgs(write(`privacy-${name}`, value))), "DOSSIER_EVIDENCE_PRIVACY");
  }
});

test("stable reader detects a path swap after opening the original file descriptor", () => {
  const original = path.join(outputRoot, "toctou-original.txt");
  const replacement = path.join(outputRoot, "toctou-replacement.txt");
  const displaced = path.join(outputRoot, "toctou-displaced.txt");
  writeFileSync(original, "original bytes\n");
  writeFileSync(replacement, "replacement bytes\n");
  const script = [
    `import { renameSync } from "node:fs";`,
    `import { readStableFile } from ${JSON.stringify(pathToFileURL(path.join(root, "scripts", "phase6-evidence-validator.mjs")).href)};`,
    `try { readStableFile(${JSON.stringify(original)}, "TOCTOU_SWAP", () => { renameSync(${JSON.stringify(original)}, ${JSON.stringify(displaced)}); renameSync(${JSON.stringify(replacement)}, ${JSON.stringify(original)}); }); }`,
    `catch (cause) { process.stdout.write(String(cause.code)); }`,
  ].join("\n");
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], { cwd: root, encoding: "utf8" });
  expect(result.stdout).toBe("TOCTOU_SWAP");
});
