import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { createPhase6Fixture } from "./fixtures/phase6/dossier-fixture";

test.describe.configure({ mode: "serial" });

const repositoryRoot = path.resolve(".");
const validatorPath = path.join(repositoryRoot, "scripts", "phase6-evidence-validator.mjs");
const scenariosPath = path.join(repositoryRoot, "evaluation", "scenarios-v1.json");
const rubricPath = path.join(repositoryRoot, "evaluation", "rubric-v1.json");
const dossierTemplatePath = path.join(repositoryRoot, "tests", "fixtures", "phase6", "valid-dossier-template.json");
mkdirSync(path.join(repositoryRoot, "test-results"), { recursive: true });
const testRoot = mkdtempSync(path.join(repositoryRoot, "test-results", "wedig-phase6-validator-"));

type RunResult = SpawnSyncReturns<string>;
type Scenario = {
  id: string;
  category: string;
  domain: string;
  executionMode: string;
  matchedPairId: string | null;
  attack: { kind: string } | null;
};
type ScenarioManifest = {
  binding: { releaseId: string | null };
  distribution: { total: number; wedigRuns: number; manualBaselineArms: number };
  baselineArms: Array<{ pairedScenarioId: string; preregisteredInput: string }>;
  scenarios: Scenario[];
};
type Dossier = {
  identities: Record<string, { personAlias: string; githubAlias: string; agentAlias: string }>;
  terminalOutcome: { eventRef: string };
  attempts: { denominator: number; succeeded: number; failed: number; records: unknown[] };
  artifact: { sha256: string; revision: number };
  review: { reviewerPersonAlias: string; revision: number };
  versionBinding: { state: string; versions: { rubric: string } };
  evaluation: {
    criteria: Array<{ uncertainty: { level: string; reason: string } }>;
    humanConfirmation: { personAlias: string; decision: string; confirmedAt: string; limitations: string[] };
  };
  claims: Array<{ kind: string; statement: string; observed: unknown }>;
};

const fixture = createPhase6Fixture({
  root: repositoryRoot,
  outputRoot: testRoot,
  templatePath: dossierTemplatePath,
  scenariosPath,
  rubricPath,
});

function run(args: string[]): RunResult {
  let resolved = args[0] === "dossier" && !args.includes("--issued") ? [...args, "--issued", fixture.issuedPath] : args;
  if (["issued", "dossier"].includes(args[0]) && !args.includes("--release-manifest")) {
    resolved = [...resolved, "--release-manifest", fixture.releasePath, "--release-digest", fixture.releaseDigestPath, "--freeze-transaction", fixture.freezeTransactionPath];
  }
  return spawnSync(process.execPath, [validatorPath, ...resolved], {
    cwd: repositoryRoot,
    encoding: "utf8",
    maxBuffer: 2 * 1024 * 1024,
  });
}

function writeJson(name: string, value: unknown) {
  const file = path.join(testRoot, `${name}.json`);
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  return file;
}

function scenarioManifest() {
  return JSON.parse(readFileSync(scenariosPath, "utf8")) as ScenarioManifest;
}

function dossier() {
  return fixture.dossier() as unknown as Dossier;
}

function expectRejected(result: RunResult, code: string) {
  expect(result.status).not.toBe(0);
  expect(result.stdout).toBe("");
  expect(result.stderr.trim()).toBe(`PHASE6_EVIDENCE_INVALID:${code}`);
}

test.afterAll(() => rmSync(testRoot, { recursive: true, force: true }));

test("contract fixes ten WeDig scenarios, three external baselines, 4/3/3, five domains, and explicit attacks", () => {
  const result = run(["contract"]);
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({ status: "ok", mode: "contract", scenarios: 10, matchedPairs: 3 });
  const manifest = scenarioManifest();
  expect(manifest.distribution).toMatchObject({ total: 10, wedigRuns: 10, manualBaselineArms: 3 });
  expect(manifest.scenarios).toHaveLength(10);
  expect(manifest.scenarios.every((scenario) => scenario.executionMode === "wedig")).toBe(true);
  expect(manifest.baselineArms).toHaveLength(3);
  expect(manifest.scenarios.filter((scenario) => scenario.matchedPairId !== null)).toHaveLength(3);
  expect(new Set(manifest.scenarios.map((scenario) => scenario.domain))).toEqual(new Set([
    "software-development", "game-development", "unreal-engine", "devgamm", "gsforge",
  ]));
  expect(manifest.scenarios.filter((scenario) => scenario.category === "typical")).toHaveLength(4);
  expect(manifest.scenarios.filter((scenario) => scenario.category === "edge")).toHaveLength(3);
  expect(manifest.scenarios.filter((scenario) => scenario.category === "adversarial")).toHaveLength(3);
  expect(manifest.scenarios.some((scenario) => scenario.attack?.kind === "permission")).toBe(true);
  expect(manifest.scenarios.some((scenario) => scenario.attack?.kind === "forgery")).toBe(true);
});

test("contract rejects premature binding, non-WeDig runs, baseline drift, distribution drift, and missing attacks", () => {
  const cases: Array<{ name: string; code: string; mutate: (manifest: ScenarioManifest) => void }> = [
    { name: "premature-binding", code: "CONTRACT_BINDING_PREMATURE", mutate: (manifest) => { manifest.binding.releaseId = "release-too-early"; } },
    { name: "manual-inside-ten", code: "SCENARIO_EXECUTION_MODE", mutate: (manifest) => { manifest.scenarios[0].executionMode = "manual-copy-paste"; } },
    { name: "baseline-drift", code: "CONTRACT_MATCHED_PAIR_DRIFT", mutate: (manifest) => { manifest.baselineArms[0].preregisteredInput = "changed after pairing"; } },
    { name: "wedig-count", code: "CONTRACT_DISTRIBUTION_DECLARATION", mutate: (manifest) => { manifest.distribution.wedigRuns = 7; } },
    { name: "missing-permission", code: "CONTRACT_PERMISSION_ATTACK_MISSING", mutate: (manifest) => {
      const target = manifest.scenarios.find((scenario) => scenario.attack?.kind === "permission");
      if (target) target.attack = null;
    } },
    { name: "missing-forgery", code: "CONTRACT_FORGERY_ATTACK_MISSING", mutate: (manifest) => {
      const target = manifest.scenarios.find((scenario) => scenario.attack?.kind === "forgery");
      if (target) target.attack = null;
    } },
  ];
  for (const entry of cases) {
    const manifest = scenarioManifest();
    entry.mutate(manifest);
    const result = run(["contract", "--scenarios", writeJson(`contract-${entry.name}`, manifest)]);
    expectRejected(result, entry.code);
  }
});

test("complete dossier passes strict identity, artifact, review, version, rubric, and human gates", () => {
  const file = writeJson("valid-dossier", dossier());
  const result = run(["dossier", "--input", file]);
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({ status: "ok", mode: "dossier", scenarioId: "TYP-SW-WEDIG" });
});

test("dossier rejects missing identities, terminal outcome, artifact identity, and reviewer separation", () => {
  const cases: Array<{ name: string; code: string; mutate: (value: Dossier) => void }> = [
    { name: "identity", code: "DOSSIER_IDENTITY_KEYS", mutate: (value) => { delete value.identities.reviewer; } },
    { name: "terminal", code: "DOSSIER_TERMINAL_EVENT", mutate: (value) => { value.terminalOutcome.eventRef = "event:missing"; } },
    { name: "artifact-sha", code: "DOSSIER_ARTIFACT_EVIDENCE", mutate: (value) => { value.artifact.sha256 = "9".repeat(64); } },
    { name: "artifact-revision", code: "DOSSIER_ARTIFACT_EVIDENCE", mutate: (value) => { value.artifact.revision = 2; } },
    { name: "reviewer", code: "DOSSIER_IDENTITY_SEPARATION", mutate: (value) => {
      value.identities.reviewer = structuredClone(value.identities.producer);
      value.review.reviewerPersonAlias = value.identities.producer.personAlias;
    } },
  ];
  for (const entry of cases) {
    const value = dossier();
    entry.mutate(value);
    expectRejected(run(["dossier", "--input", writeJson(`dossier-${entry.name}`, value)]), entry.code);
  }
});

test("dossier rejects unfrozen versions, incomplete denominator, missing uncertainty, and missing human confirmation", () => {
  const cases: Array<{ name: string; code: string; mutate: (value: Dossier) => void }> = [
    { name: "not-frozen", code: "DOSSIER_VERSION_STATE", mutate: (value) => { value.versionBinding.state = "candidate"; } },
    { name: "rubric-drift", code: "DOSSIER_RUBRIC_BINDING", mutate: (value) => { value.versionBinding.versions.rubric = "post-hoc-rubric"; } },
    { name: "attempt-denominator", code: "DOSSIER_ATTEMPT_LEDGER", mutate: (value) => { value.attempts.denominator = 2; } },
    { name: "uncertainty", code: "DOSSIER_UNCERTAINTY_REASON", mutate: (value) => { value.evaluation.criteria[0].uncertainty.reason = ""; } },
    { name: "confirmation", code: "DOSSIER_HUMAN_CONFIRMATION", mutate: (value) => { value.evaluation.humanConfirmation.decision = "rejected"; } },
    { name: "limitations", code: "DOSSIER_LIMITATIONS", mutate: (value) => { value.evaluation.humanConfirmation.limitations = []; } },
  ];
  for (const entry of cases) {
    const value = dossier();
    entry.mutate(value);
    expectRejected(run(["dossier", "--input", writeJson(`dossier-${entry.name}`, value)]), entry.code);
  }
});

test("claim gate rejects unsupported x10, exactly-once, automatic-block, and blanket-security language", () => {
  const cases = [
    ["x10", "10x faster than manual coordination", "UNSUPPORTED_MULTIPLIER_CLAIM"],
    ["exactly-once", "Exactly-once execution was proven", "UNSUPPORTED_EXACTLY_ONCE_CLAIM"],
    ["automatic", "The system automatically blocks errors", "UNSUPPORTED_AUTO_BLOCK_CLAIM"],
    ["security", "The system is secure against all attacks", "UNSUPPORTED_SECURITY_CLAIM"],
  ] as const;
  for (const [name, statement, code] of cases) {
    const value = dossier();
    value.claims[0].statement = statement;
    expectRejected(run(["dossier", "--input", writeJson(`claim-${name}`, value)]), code);
  }
});

test("multiplier gate accepts only the exact matched baseline with both attempt denominators", () => {
  const value = dossier();
  const evidenceRoot = path.join(testRoot, "evidence");
  const addMetric = (ref: string, kind: string, name: string, payload: unknown) => {
    const file = path.join(evidenceRoot, name);
    const bytes = Buffer.from(`${JSON.stringify(payload)}\n`);
    writeFileSync(file, bytes);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    (value as unknown as { evidenceIndex: unknown[] }).evidenceIndex.push({
      ref, kind, sha256, byteSize: bytes.byteLength, revision: 1,
      source: { type: "local", path: path.relative(repositoryRoot, file).replaceAll(path.sep, "/") },
    });
  };
  addMetric("ledger:baseline-sw", "attempt-ledger", "baseline-attempt-ledger.json", {
    schemaVersion: "wedig.phase6.baseline-attempt-ledger.v1",
    baselineArmId: "BASE-SW-MANUAL",
    matchedPairId: "PAIR-SOFTWARE-01",
    registeredDenominator: 1,
    records: [{ attemptId: "baseline-attempt-001", status: "succeeded", elapsedMs: 1320000 }],
  });
  addMetric("metric:baseline-sw", "baseline-metric", "baseline-metric.json", {
    schemaVersion: "wedig.phase6.baseline-metric.v1",
    matchedPairId: "PAIR-SOFTWARE-01", armId: "BASE-SW-MANUAL", metric: "elapsedMs",
    unit: "milliseconds", value: 1320000, attemptDenominator: 1, attemptLedgerRef: "ledger:baseline-sw",
  });
  value.claims[0].kind = "multiplier";
  value.claims[0].statement = "2x observed baseline-to-WeDig elapsed-time ratio for PAIR-SOFTWARE-01.";
  (value.claims[0] as unknown as Record<string, unknown>).evidenceRefs = ["metric:baseline-sw", "ledger:baseline-sw", "event:terminal-001"];
  value.claims[0].observed = {
    matchedPairId: "PAIR-SOFTWARE-01",
    baselineArmId: "BASE-SW-MANUAL",
    wedigScenarioId: "TYP-SW-WEDIG",
    numeratorMetric: "elapsedMs",
    denominatorMetric: "elapsedMs",
    numerator: 1320000,
    denominator: 660000,
    ratio: 2,
    unit: "milliseconds",
    baselineAttemptDenominator: 1,
    wedigAttemptDenominator: 1,
    baselineEvidenceRef: "metric:baseline-sw",
    wedigEvidenceRef: "event:terminal-001",
  };
  const accepted = run(["dossier", "--input", writeJson("claim-supported-multiplier", value)]);
  expect(accepted.status, accepted.stderr).toBe(0);

  value.claims[0].statement = "10x observed baseline-to-WeDig elapsed-time ratio.";
  expectRejected(
    run(["dossier", "--input", writeJson("claim-unsupported-multiplier", value)]),
    "UNSUPPORTED_MULTIPLIER_CLAIM",
  );
});
