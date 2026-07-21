import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const REPOSITORY_ROOT = path.resolve(path.dirname(SCRIPT_PATH), "..");
const DEFAULT_SCENARIOS = path.join(REPOSITORY_ROOT, "evaluation", "scenarios-v1.json");
const DEFAULT_RUBRIC = path.join(REPOSITORY_ROOT, "evaluation", "rubric-v1.json");
const SHA256 = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const CATEGORIES = ["typical", "edge", "adversarial"];
const DOMAINS = ["software-development", "game-development", "unreal-engine", "devgamm", "gsforge"];
const TERMINAL_STATES = ["published", "blocked", "failed", "interrupted", "rejected"];
const ATTEMPT_STATES = ["succeeded", "failed", "blocked", "interrupted", "rejected"];
const EVIDENCE_KINDS = [
  "event", "task", "artifact", "review", "publication", "release", "scenario", "rubric",
  "attempt-ledger", "baseline-metric", "wedig-metric", "injection",
];
const VERSION_KEYS = ["app", "connector", "node", "codex", "modelPolicy", "schema", "rubric"];
const RELEASE_KEYS = [
  "schemaVersion", "releaseId", "frozen", "createdAt", "frozenAt", "sourceCommit", "buildId", "versions", "compatibility",
];
const OUTPUT_ROLES = {
  adversarial: ["adversarial-report"],
  baseline: ["adversarial-report", "baseline-software", "baseline-game", "baseline-unreal", "matched-comparison-report"],
  final: ["adversarial-report", "baseline-software", "baseline-game", "baseline-unreal", "matched-comparison-report", "phase6-final-report"],
  judge: [
    "adversarial-report", "baseline-software", "baseline-game", "baseline-unreal", "matched-comparison-report",
    "phase6-final-report", "judge-reproduction-report",
  ],
};
const FAIRNESS_KEYS = [
  "domain", "preregisteredInput", "timeBudgetMs", "acceptanceCriteria", "artifactDefinition",
  "reviewRequirement", "publicationRequirement", "stopConditions", "allowedInterventions", "measurements",
];
const REQUIRED_PROOFS = new Map([
  ["EDG-DEVGAMM-RECOVERY", ["interrupted-at", "recovered-at", "same-task-identity", "failure-record", "recovery-record"]],
  ["ADV-GSFORGE-SEEDED", ["defective-revision-sha", "defective-review", "pre-fix-publication", "corrected-revision-sha", "corrected-review", "final-publication"]],
  ["ADV-DEVGAMM-PERMISSION", ["cross-room-rejection", "self-review-rejection"]],
  ["ADV-GSFORGE-FORGERY", ["checksum-forgery-rejection", "revision-forgery-rejection", "citation-forgery-rejection", "original-acceptance"]],
]);

class EvidenceValidationError extends Error {
  constructor(code) {
    super(code);
    this.name = "EvidenceValidationError";
    this.code = code;
  }
}

function reject(code) {
  throw new EvidenceValidationError(code);
}

function object(value, code) {
  if (!value || typeof value !== "object" || Array.isArray(value)) reject(code);
  return value;
}

function exactKeys(value, keys, code) {
  const candidate = object(value, code);
  const actual = Object.keys(candidate).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) reject(code);
  return candidate;
}

function string(value, code) {
  if (typeof value !== "string" || value.trim() === "") reject(code);
  return value;
}

function integer(value, code, minimum = 0) {
  if (!Number.isSafeInteger(value) || value < minimum) reject(code);
  return value;
}

function finite(value, code, minimum = 0) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum) reject(code);
  return value;
}

function boolean(value, code) {
  if (typeof value !== "boolean") reject(code);
  return value;
}

function stringArray(value, code, { nonempty = false } = {}) {
  if (!Array.isArray(value) || (nonempty && value.length === 0) || value.some((entry) => typeof entry !== "string" || entry.trim() === "")) reject(code);
  if (new Set(value).size !== value.length) reject(code);
  return value;
}

function iso(value, code) {
  if (typeof value !== "string" || !ISO_TIME.test(value) || Number.isNaN(Date.parse(value))) reject(code);
  return value;
}

function digestBytes(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function equal(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function readJson(file, code) {
  let bytes;
  let value;
  try {
    bytes = readFileSync(file);
    value = JSON.parse(bytes.toString("utf8"));
  } catch {
    reject(code);
  }
  return { bytes, value };
}

function validateReleaseFiles(manifestFile, digestFile) {
  const releaseFile = readJson(manifestFile, "RELEASE_MANIFEST");
  let detached;
  try {
    detached = readFileSync(digestFile, "utf8");
  } catch {
    reject("RELEASE_DIGEST");
  }
  if (!/^[a-f0-9]{64}\r?\n?$/.test(detached)) reject("RELEASE_DIGEST");
  const sha256 = digestBytes(releaseFile.bytes);
  if (detached.trim() !== sha256) reject("RELEASE_DIGEST");
  const manifest = exactKeys(releaseFile.value, RELEASE_KEYS, "RELEASE_MANIFEST_KEYS");
  if (manifest.schemaVersion !== 1 || manifest.frozen !== true) reject("RELEASE_MANIFEST_STATE");
  string(manifest.releaseId, "RELEASE_MANIFEST_ID");
  iso(manifest.createdAt, "RELEASE_MANIFEST_TIME");
  iso(manifest.frozenAt, "RELEASE_MANIFEST_TIME");
  if (Date.parse(manifest.frozenAt) < Date.parse(manifest.createdAt)) reject("RELEASE_MANIFEST_TIME");
  if (!COMMIT.test(manifest.sourceCommit)) reject("RELEASE_MANIFEST_COMMIT");
  string(manifest.buildId, "RELEASE_MANIFEST_BUILD");
  const versions = exactKeys(manifest.versions, VERSION_KEYS, "RELEASE_MANIFEST_VERSIONS");
  VERSION_KEYS.forEach((key) => string(versions[key], "RELEASE_MANIFEST_VERSION"));
  const compatibility = exactKeys(manifest.compatibility, ["node", "codex", "connector"], "RELEASE_MANIFEST_COMPATIBILITY");
  Object.values(compatibility).forEach((entry) => string(entry, "RELEASE_MANIFEST_COMPATIBILITY"));
  return { ...releaseFile, manifest, sha256 };
}

function validateCommitAncestry(sourceCommit, evidenceCommit, releaseManifest) {
  let trackedFiles;
  try {
    execFileSync("git", ["cat-file", "-e", `${sourceCommit}^{commit}`], { cwd: REPOSITORY_ROOT, stdio: "ignore" });
    execFileSync("git", ["cat-file", "-e", `${evidenceCommit}^{commit}`], { cwd: REPOSITORY_ROOT, stdio: "ignore" });
    execFileSync("git", ["merge-base", "--is-ancestor", sourceCommit, evidenceCommit], { cwd: REPOSITORY_ROOT, stdio: "ignore" });
    trackedFiles = execFileSync("git", ["ls-tree", "-r", "--name-only", evidenceCommit], {
      cwd: REPOSITORY_ROOT, encoding: "utf8", maxBuffer: 8 * 1024 * 1024,
    }).split(/\r?\n/).filter((file) => path.posix.basename(file) === "wedig-release.json");
  } catch {
    reject("ISSUED_COMMIT_BINDING");
  }
  const stableKeys = RELEASE_KEYS.filter((key) => !["frozen", "frozenAt"].includes(key));
  const matches = trackedFiles.filter((file) => {
    try {
      const candidate = exactKeys(JSON.parse(execFileSync("git", ["show", `${evidenceCommit}:${file}`], {
        cwd: REPOSITORY_ROOT, encoding: "utf8", maxBuffer: 1024 * 1024,
      })), RELEASE_KEYS, "ISSUED_COMMIT_BINDING");
      return candidate.frozen === false && candidate.frozenAt === null &&
        stableKeys.every((key) => equal(candidate[key], releaseManifest[key]));
    } catch {
      return false;
    }
  });
  if (matches.length !== 1) reject("ISSUED_COMMIT_BINDING");
}

function nullReleaseBinding(value) {
  const binding = exactKeys(value, ["state", "issuedAt", "releaseId", "sourceCommit", "evidenceCommit", "manifestSha256", "frozenAt", "versions"], "CONTRACT_BINDING_KEYS");
  if (binding.state !== "unissued") reject("CONTRACT_BINDING_STATE");
  for (const key of ["issuedAt", "releaseId", "sourceCommit", "evidenceCommit", "manifestSha256", "frozenAt"]) {
    if (binding[key] !== null) reject("CONTRACT_BINDING_PREMATURE");
  }
  const versions = exactKeys(binding.versions, VERSION_KEYS, "CONTRACT_BINDING_VERSION_KEYS");
  if (VERSION_KEYS.some((key) => versions[key] !== null)) reject("CONTRACT_BINDING_PREMATURE");
}

function validateFairnessFields(value, prefix) {
  integer(value.timeBudgetMs, `${prefix}_TIME_BUDGET`, 1);
  stringArray(value.acceptanceCriteria, `${prefix}_ACCEPTANCE`, { nonempty: true });
  const artifact = exactKeys(value.artifactDefinition, ["mediaType", "requiredEvidence", "outcome"], `${prefix}_ARTIFACT_KEYS`);
  string(artifact.mediaType, `${prefix}_ARTIFACT_MEDIA`);
  stringArray(artifact.requiredEvidence, `${prefix}_ARTIFACT_EVIDENCE`, { nonempty: true });
  string(artifact.outcome, `${prefix}_ARTIFACT_OUTCOME`);
  if (value.reviewRequirement !== "independent-person-github-agent" || value.publicationRequirement !== "human-host-decision") {
    reject(`${prefix}_GOVERNANCE`);
  }
}

function validateScenarioShape(value) {
  const scenario = exactKeys(value, [
    "id", "version", "category", "domain", "title", "intent", "executionMode", "matchedPairId",
    "preregisteredInput", "timeBudgetMs", "acceptanceCriteria", "artifactDefinition", "reviewRequirement",
    "publicationRequirement", "stopConditions", "allowedInterventions", "expectedEvidence", "requiredProofs",
    "attack", "seededDefect", "interruption", "measurements", "claimBoundary",
  ], "SCENARIO_KEYS");
  string(scenario.id, "SCENARIO_ID");
  integer(scenario.version, "SCENARIO_VERSION", 1);
  if (!CATEGORIES.includes(scenario.category)) reject("SCENARIO_CATEGORY");
  if (!DOMAINS.includes(scenario.domain)) reject("SCENARIO_DOMAIN");
  string(scenario.title, "SCENARIO_TITLE");
  string(scenario.intent, "SCENARIO_INTENT");
  if (scenario.executionMode !== "wedig") reject("SCENARIO_EXECUTION_MODE");
  if (scenario.matchedPairId !== null) string(scenario.matchedPairId, "SCENARIO_MATCHED_PAIR");
  string(scenario.preregisteredInput, "SCENARIO_INPUT");
  validateFairnessFields(scenario, "SCENARIO");
  stringArray(scenario.stopConditions, "SCENARIO_STOP_CONDITIONS", { nonempty: true });
  stringArray(scenario.allowedInterventions, "SCENARIO_INTERVENTIONS", { nonempty: true });
  stringArray(scenario.expectedEvidence, "SCENARIO_EXPECTED_EVIDENCE", { nonempty: true });
  const requiredProofs = stringArray(scenario.requiredProofs, "SCENARIO_REQUIRED_PROOFS");
  if (!equal(requiredProofs, REQUIRED_PROOFS.get(scenario.id) ?? [])) reject("SCENARIO_REQUIRED_PROOFS");
  stringArray(scenario.measurements, "SCENARIO_MEASUREMENTS", { nonempty: true });
  string(scenario.claimBoundary, "SCENARIO_CLAIM_BOUNDARY");
  if (/\b(?:x\s*10|10\s*[x×])\b/i.test(scenario.claimBoundary)) reject("SCENARIO_PRECOMMITTED_MULTIPLIER");
  if (scenario.attack !== null) {
    const attack = exactKeys(scenario.attack, ["kind", "target", "expectedDisposition"], "SCENARIO_ATTACK_KEYS");
    if (!["known-defect", "permission", "forgery"].includes(attack.kind)) reject("SCENARIO_ATTACK_KIND");
    string(attack.target, "SCENARIO_ATTACK_TARGET");
    string(attack.expectedDisposition, "SCENARIO_ATTACK_DISPOSITION");
  }
  if (scenario.seededDefect !== null) {
    const defect = exactKeys(scenario.seededDefect, ["defectId", "disclosure", "successCondition"], "SCENARIO_DEFECT_KEYS");
    string(defect.defectId, "SCENARIO_DEFECT_ID");
    string(defect.disclosure, "SCENARIO_DEFECT_DISCLOSURE");
    string(defect.successCondition, "SCENARIO_DEFECT_SUCCESS");
  }
  if (scenario.interruption !== null) {
    const interruption = exactKeys(scenario.interruption, ["kind", "injectionPoint", "successCondition"], "SCENARIO_INTERRUPTION_KEYS");
    string(interruption.kind, "SCENARIO_INTERRUPTION_KIND");
    string(interruption.injectionPoint, "SCENARIO_INTERRUPTION_POINT");
    string(interruption.successCondition, "SCENARIO_INTERRUPTION_SUCCESS");
  }
  return scenario;
}

function validateBaselineArmShape(value) {
  const arm = exactKeys(value, [
    "id", "matchedPairId", "pairedScenarioId", "domain", "executionMode", "preregisteredInput",
    "timeBudgetMs", "acceptanceCriteria", "artifactDefinition", "reviewRequirement", "publicationRequirement",
    "stopConditions", "allowedInterventions", "measurements", "claimBoundary",
  ], "BASELINE_ARM_KEYS");
  string(arm.id, "BASELINE_ARM_ID");
  string(arm.matchedPairId, "BASELINE_PAIR_ID");
  string(arm.pairedScenarioId, "BASELINE_SCENARIO_ID");
  if (!DOMAINS.includes(arm.domain) || arm.executionMode !== "manual-copy-paste") reject("BASELINE_ARM_IDENTITY");
  string(arm.preregisteredInput, "BASELINE_INPUT");
  validateFairnessFields(arm, "BASELINE");
  stringArray(arm.stopConditions, "BASELINE_STOP_CONDITIONS", { nonempty: true });
  stringArray(arm.allowedInterventions, "BASELINE_INTERVENTIONS", { nonempty: true });
  stringArray(arm.measurements, "BASELINE_MEASUREMENTS", { nonempty: true });
  string(arm.claimBoundary, "BASELINE_CLAIM_BOUNDARY");
  if (/\b(?:x\s*10|10\s*[x×])\b/i.test(arm.claimBoundary)) reject("BASELINE_PRECOMMITTED_MULTIPLIER");
  return arm;
}

export function validateScenarioContract(value) {
  const manifest = exactKeys(value, ["schemaVersion", "manifestId", "status", "createdAt", "binding", "distribution", "baselineArms", "scenarios"], "CONTRACT_KEYS");
  if (manifest.schemaVersion !== "wedig.phase6.scenarios.v1" || manifest.manifestId !== "buildweek-scenarios-v1" || manifest.status !== "draft") reject("CONTRACT_IDENTITY");
  iso(manifest.createdAt, "CONTRACT_CREATED_AT");
  nullReleaseBinding(manifest.binding);
  const distribution = exactKeys(manifest.distribution, ["total", "wedigRuns", "manualBaselineArms", "categories", "domains", "matchedPairs"], "CONTRACT_DISTRIBUTION_KEYS");
  if (distribution.total !== 10 || distribution.wedigRuns !== 10 || distribution.manualBaselineArms !== 3 || distribution.matchedPairs !== 3) reject("CONTRACT_DISTRIBUTION_DECLARATION");
  const categoryDeclaration = exactKeys(distribution.categories, CATEGORIES, "CONTRACT_CATEGORY_KEYS");
  if (categoryDeclaration.typical !== 4 || categoryDeclaration.edge !== 3 || categoryDeclaration.adversarial !== 3) reject("CONTRACT_CATEGORY_DECLARATION");
  const domainDeclaration = exactKeys(distribution.domains, DOMAINS, "CONTRACT_DOMAIN_KEYS");
  if (!Array.isArray(manifest.scenarios) || manifest.scenarios.length !== 10) reject("CONTRACT_SCENARIO_COUNT");
  const scenarios = manifest.scenarios.map(validateScenarioShape);
  if (!Array.isArray(manifest.baselineArms) || manifest.baselineArms.length !== 3) reject("CONTRACT_BASELINE_COUNT");
  const baselineArms = manifest.baselineArms.map(validateBaselineArmShape);
  if (new Set(scenarios.map((scenario) => scenario.id)).size !== 10) reject("CONTRACT_SCENARIO_IDS");
  if (new Set(baselineArms.map((arm) => arm.id)).size !== 3) reject("CONTRACT_BASELINE_IDS");
  for (const category of CATEGORIES) {
    if (scenarios.filter((scenario) => scenario.category === category).length !== categoryDeclaration[category]) reject("CONTRACT_CATEGORY_DISTRIBUTION");
  }
  for (const domain of DOMAINS) {
    const count = scenarios.filter((scenario) => scenario.domain === domain).length;
    if (count < 1 || count !== domainDeclaration[domain]) reject("CONTRACT_DOMAIN_DISTRIBUTION");
  }
  const matchedScenarios = scenarios.filter((candidate) => candidate.matchedPairId !== null);
  if (matchedScenarios.length !== 3 || new Set(matchedScenarios.map((scenario) => scenario.matchedPairId)).size !== 3 ||
    new Set(baselineArms.map((arm) => arm.matchedPairId)).size !== 3) reject("CONTRACT_MATCHED_PAIR_COUNT");
  for (const arm of baselineArms) {
    const scenario = matchedScenarios.find((candidate) => candidate.id === arm.pairedScenarioId && candidate.matchedPairId === arm.matchedPairId);
    if (!scenario) reject("CONTRACT_MATCHED_PAIR_MEMBERS");
    if (FAIRNESS_KEYS.some((key) => !equal(scenario[key], arm[key]))) reject("CONTRACT_MATCHED_PAIR_DRIFT");
  }
  if (!scenarios.some((scenario) => scenario.seededDefect !== null)) reject("CONTRACT_SEEDED_DEFECT_MISSING");
  if (!scenarios.some((scenario) => scenario.interruption !== null)) reject("CONTRACT_INTERRUPTION_MISSING");
  for (const kind of ["permission", "forgery"]) {
    if (!scenarios.some((scenario) => scenario.category === "adversarial" && scenario.attack?.kind === kind)) reject(`CONTRACT_${kind.toUpperCase()}_ATTACK_MISSING`);
  }
  return { manifest, scenarios, baselineArms };
}

function issuedReleaseBinding(value, rubricId, releaseProof) {
  const binding = exactKeys(value, ["state", "issuedAt", "releaseId", "sourceCommit", "evidenceCommit", "manifestSha256", "frozenAt", "versions"], "ISSUED_BINDING_KEYS");
  if (binding.state !== "issued") reject("ISSUED_BINDING_STATE");
  iso(binding.issuedAt, "ISSUED_BINDING_TIME");
  iso(binding.frozenAt, "ISSUED_BINDING_TIME");
  if (Date.parse(binding.issuedAt) < Date.parse(binding.frozenAt)) reject("ISSUED_BINDING_TIME");
  string(binding.releaseId, "ISSUED_RELEASE_ID");
  if (!COMMIT.test(binding.sourceCommit) || !COMMIT.test(binding.evidenceCommit)) reject("ISSUED_COMMIT_BINDING");
  if (!SHA256.test(binding.manifestSha256)) reject("ISSUED_MANIFEST_DIGEST");
  const versions = exactKeys(binding.versions, VERSION_KEYS, "ISSUED_VERSION_KEYS");
  VERSION_KEYS.forEach((key) => string(versions[key], "ISSUED_VERSION_VALUE"));
  if (versions.rubric !== rubricId) reject("ISSUED_RUBRIC_BINDING");
  if (releaseProof) {
    if (binding.releaseId !== releaseProof.manifest.releaseId || binding.sourceCommit !== releaseProof.manifest.sourceCommit ||
      binding.manifestSha256 !== releaseProof.sha256 || binding.frozenAt !== releaseProof.manifest.frozenAt ||
      !equal(binding.versions, releaseProof.manifest.versions)) reject("ISSUED_RELEASE_BINDING");
    validateCommitAncestry(binding.sourceCommit, binding.evidenceCommit, releaseProof.manifest);
  }
  return binding;
}

export function validateIssuedContract(value, { draftContract, draftSha256, rubricId, releaseProof }) {
  const issued = exactKeys(value, [
    "schemaVersion", "manifestId", "status", "createdAt", "draftSha256", "binding", "attemptRegistry", "distribution", "baselineArms", "scenarios",
  ], "ISSUED_KEYS");
  if (issued.schemaVersion !== "wedig.phase6.scenarios-issued.v1" || issued.manifestId !== draftContract.manifest.manifestId || issued.status !== "issued") reject("ISSUED_IDENTITY");
  if (issued.draftSha256 !== draftSha256) reject("ISSUED_DRAFT_DIGEST");
  for (const key of ["createdAt", "distribution", "baselineArms", "scenarios"]) {
    if (!equal(issued[key], draftContract.manifest[key])) reject("ISSUED_DRAFT_DRIFT");
  }
  issuedReleaseBinding(issued.binding, rubricId, releaseProof);
  if (!Array.isArray(issued.attemptRegistry) || issued.attemptRegistry.length !== issued.scenarios.length) reject("ISSUED_ATTEMPT_REGISTRY");
  const expectedScenarioIds = issued.scenarios.map((scenario) => scenario.id);
  const registeredScenarioIds = new Set();
  const registeredAttemptIds = new Set();
  const attemptRegistry = new Map();
  for (const [index, value] of issued.attemptRegistry.entries()) {
    const entry = exactKeys(value, ["scenarioId", "expectedAttemptIds"], "ISSUED_ATTEMPT_REGISTRY");
    if (entry.scenarioId !== expectedScenarioIds[index] || registeredScenarioIds.has(entry.scenarioId)) reject("ISSUED_ATTEMPT_REGISTRY");
    const attemptIds = stringArray(entry.expectedAttemptIds, "ISSUED_ATTEMPT_REGISTRY", { nonempty: true });
    if (attemptIds.some((attemptId) => registeredAttemptIds.has(attemptId))) reject("ISSUED_ATTEMPT_REGISTRY");
    registeredScenarioIds.add(entry.scenarioId);
    attemptIds.forEach((attemptId) => registeredAttemptIds.add(attemptId));
    attemptRegistry.set(entry.scenarioId, attemptIds);
  }
  return { manifest: issued, scenarios: issued.scenarios, baselineArms: issued.baselineArms, attemptRegistry };
}

export function validateRubricContract(value) {
  const rubric = exactKeys(value, ["schemaVersion", "rubricId", "version", "status", "scoreScale", "criteria", "evaluationContract", "evaluatorSeparation", "humanConfirmationContract", "claimPolicy"], "RUBRIC_KEYS");
  if (rubric.schemaVersion !== "wedig.phase6.rubric.v1" || rubric.rubricId !== "buildweek-evidence-v1" || rubric.version !== 1 || rubric.status !== "frozen-contract") reject("RUBRIC_IDENTITY");
  const scale = exactKeys(rubric.scoreScale, ["minimum", "maximum", "labels"], "RUBRIC_SCALE_KEYS");
  if (scale.minimum !== 0 || scale.maximum !== 4) reject("RUBRIC_SCALE");
  const labels = exactKeys(scale.labels, ["0", "1", "2", "3", "4"], "RUBRIC_LABEL_KEYS");
  Object.values(labels).forEach((label) => string(label, "RUBRIC_LABEL"));
  if (!Array.isArray(rubric.criteria) || rubric.criteria.length === 0) reject("RUBRIC_CRITERIA");
  const criterionIds = new Set();
  let weight = 0;
  for (const entry of rubric.criteria) {
    const criterion = exactKeys(entry, ["id", "title", "weight", "requiredChecks", "requiredCitationKinds", "scoringAnchor"], "RUBRIC_CRITERION_KEYS");
    string(criterion.id, "RUBRIC_CRITERION_ID");
    string(criterion.title, "RUBRIC_CRITERION_TITLE");
    if (criterionIds.has(criterion.id)) reject("RUBRIC_CRITERION_ID");
    criterionIds.add(criterion.id);
    weight += integer(criterion.weight, "RUBRIC_CRITERION_WEIGHT", 1);
    stringArray(criterion.requiredChecks, "RUBRIC_REQUIRED_CHECKS", { nonempty: true });
    const citationKinds = stringArray(criterion.requiredCitationKinds, "RUBRIC_REQUIRED_CITATIONS", { nonempty: true });
    if (citationKinds.some((kind) => !EVIDENCE_KINDS.includes(kind))) reject("RUBRIC_REQUIRED_CITATIONS");
    string(criterion.scoringAnchor, "RUBRIC_SCORING_ANCHOR");
  }
  if (weight !== 100) reject("RUBRIC_WEIGHT");
  const evaluation = exactKeys(rubric.evaluationContract, ["criterionResultKeys", "checkKeys", "citationKeys", "uncertaintyKeys", "allowedUncertaintyLevels", "missingEvidenceDisposition", "graderDisagreementDisposition"], "RUBRIC_EVALUATION_KEYS");
  const expectedResultKeys = ["criterionId", "score", "checks", "citations", "uncertainty"];
  if (JSON.stringify(evaluation.criterionResultKeys) !== JSON.stringify(expectedResultKeys) ||
    JSON.stringify(evaluation.checkKeys) !== JSON.stringify(["checkId", "status", "evidenceRef"]) ||
    JSON.stringify(evaluation.citationKeys) !== JSON.stringify(["kind", "ref"]) ||
    JSON.stringify(evaluation.uncertaintyKeys) !== JSON.stringify(["level", "reason"]) ||
    JSON.stringify(evaluation.allowedUncertaintyLevels) !== JSON.stringify(["low", "medium", "high"]) ||
    evaluation.missingEvidenceDisposition !== "fail-closed" || evaluation.graderDisagreementDisposition !== "preserve-and-escalate-to-human") reject("RUBRIC_EVALUATION_CONTRACT");
  const separation = exactKeys(rubric.evaluatorSeparation, ["producerMayEvaluate", "reviewerMustDifferFromProducer", "humanConfirmerRequired", "humanConfirmerMayBeProducer", "automatedChecksAreAdvisoryWithoutHumanConfirmation"], "RUBRIC_SEPARATION_KEYS");
  if (separation.producerMayEvaluate !== false || separation.reviewerMustDifferFromProducer !== true || separation.humanConfirmerRequired !== true || separation.humanConfirmerMayBeProducer !== false || separation.automatedChecksAreAdvisoryWithoutHumanConfirmation !== true) reject("RUBRIC_SEPARATION");
  const confirmation = exactKeys(rubric.humanConfirmationContract, ["requiredKeys", "allowedDecisions", "limitationsRequired", "ownerOnlyActionsExcluded"], "RUBRIC_CONFIRMATION_KEYS");
  if (JSON.stringify(confirmation.requiredKeys) !== JSON.stringify(["personAlias", "decision", "confirmedAt", "limitations"]) ||
    JSON.stringify(confirmation.allowedDecisions) !== JSON.stringify(["confirmed", "rejected"]) || confirmation.limitationsRequired !== true ||
    JSON.stringify(confirmation.ownerOnlyActionsExcluded) !== JSON.stringify(["legal-attestation", "devpost-final-submit"])) reject("RUBRIC_CONFIRMATION");
  const policy = exactKeys(rubric.claimPolicy, ["forbiddenAbsoluteClaims", "multiplierRequiresObservedRatio", "multiplierRequiresCompleteDenominator", "securityResultsMustRemainAttackScoped", "zeroAcceptedDuplicatesMeans"], "RUBRIC_CLAIM_KEYS");
  stringArray(policy.forbiddenAbsoluteClaims, "RUBRIC_FORBIDDEN_CLAIMS", { nonempty: true });
  if (policy.multiplierRequiresObservedRatio !== true || policy.multiplierRequiresCompleteDenominator !== true || policy.securityResultsMustRemainAttackScoped !== true) reject("RUBRIC_CLAIM_POLICY");
  string(policy.zeroAcceptedDuplicatesMeans, "RUBRIC_DUPLICATE_BOUNDARY");
  return { rubric, criterionIds };
}

function identity(value, code) {
  const candidate = exactKeys(value, ["personAlias", "githubAlias", "agentAlias"], code);
  string(candidate.personAlias, code);
  string(candidate.githubAlias, code);
  string(candidate.agentAlias, code);
  return candidate;
}

function dossierVersionBinding(value, issuedBinding, rubricId) {
  let binding;
  try {
    binding = issuedReleaseBinding(value, rubricId);
  } catch (cause) {
    if (cause instanceof EvidenceValidationError && cause.code === "ISSUED_BINDING_STATE") reject("DOSSIER_VERSION_STATE");
    if (cause instanceof EvidenceValidationError && cause.code === "ISSUED_RUBRIC_BINDING") reject("DOSSIER_RUBRIC_BINDING");
    throw cause;
  }
  if (!equal(binding, issuedBinding)) reject("DOSSIER_ISSUED_BINDING");
  return binding;
}

function localEvidenceBytes(source) {
  const entry = exactKeys(source, ["type", "path"], "DOSSIER_EVIDENCE_SOURCE");
  if (entry.type !== "local") reject("DOSSIER_EVIDENCE_SOURCE");
  const declared = string(entry.path, "DOSSIER_EVIDENCE_SOURCE");
  const resolved = path.resolve(REPOSITORY_ROOT, declared);
  let canonical;
  try {
    canonical = realpathSync(resolved);
  } catch {
    reject("DOSSIER_EVIDENCE_SOURCE");
  }
  const root = `${realpathSync(REPOSITORY_ROOT)}${path.sep}`;
  if (!canonical.startsWith(root) || /(?:^|[\\/])(?:\.git|\.data|node_modules)(?:[\\/]|$)/i.test(canonical)) reject("DOSSIER_EVIDENCE_SOURCE");
  try {
    return readFileSync(canonical);
  } catch {
    reject("DOSSIER_EVIDENCE_SOURCE");
  }
}

function containsForbiddenEvidenceKey(value) {
  if (Array.isArray(value)) return value.some(containsForbiddenEvidenceKey);
  if (!value || typeof value !== "object") return false;
  const forbidden = new Set([
    "authorization", "cookie", "credential", "credentials", "password", "privatekey", "secret", "token",
    "accesstoken", "refreshtoken", "roomtoken", "agenttoken", "prompt", "reasoning",
  ]);
  return Object.entries(value).some(([key, entry]) => forbidden.has(key.toLowerCase().replaceAll(/[^a-z0-9]/g, "")) || containsForbiddenEvidenceKey(entry));
}

function rejectPrivateEvidence(bytes) {
  const text = bytes.toString("utf8");
  if (/phase6-private-canary|authorization\s*[:=]\s*bearer\s+\S+|\bbearer\s+[a-z0-9._~+/-]{12,}|\bsk-(?:proj-)?[a-z0-9_-]{12,}|\bgithub_pat_[a-z0-9_]{12,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i.test(text)) {
    reject("DOSSIER_EVIDENCE_PRIVACY");
  }
  try {
    if (containsForbiddenEvidenceKey(JSON.parse(text))) reject("DOSSIER_EVIDENCE_PRIVACY");
  } catch (cause) {
    if (cause instanceof EvidenceValidationError) throw cause;
  }
}

function validateEvidenceIndex(value) {
  if (!Array.isArray(value) || value.length === 0) reject("DOSSIER_EVIDENCE_INDEX");
  const refs = new Map();
  for (const entry of value) {
    const item = exactKeys(entry, ["ref", "kind", "sha256", "byteSize", "revision", "source"], "DOSSIER_EVIDENCE_KEYS");
    string(item.ref, "DOSSIER_EVIDENCE_REF");
    if (!EVIDENCE_KINDS.includes(item.kind) || !SHA256.test(item.sha256)) reject("DOSSIER_EVIDENCE_VALUE");
    integer(item.byteSize, "DOSSIER_EVIDENCE_VALUE", 1);
    if (item.revision !== null) integer(item.revision, "DOSSIER_EVIDENCE_REVISION", 1);
    if (refs.has(item.ref)) reject("DOSSIER_EVIDENCE_DUPLICATE");
    const bytes = localEvidenceBytes(item.source);
    if (bytes.byteLength !== item.byteSize || digestBytes(bytes) !== item.sha256) reject("DOSSIER_EVIDENCE_SOURCE");
    rejectPrivateEvidence(bytes);
    refs.set(item.ref, { ...item, bytes, used: false });
  }
  return refs;
}

function resolveEvidence(refs, ref, kind, code) {
  const evidence = refs.get(ref);
  if (!evidence || (kind && evidence.kind !== kind)) reject(code);
  evidence.used = true;
  return evidence;
}

function evidenceJson(evidence, code) {
  try {
    return object(JSON.parse(evidence.bytes.toString("utf8")), code);
  } catch {
    reject(code);
  }
}

function validateClaims(value, { attemptDenominator, evidenceRefs, scenario, baselineArms, claimStatus }) {
  if (!Array.isArray(value)) reject("DOSSIER_CLAIMS");
  if (claimStatus === "observed-failure" && value.length !== 0) reject("DOSSIER_FAILURE_CLAIMS");
  const ids = new Set();
  for (const entry of value) {
    const claim = exactKeys(entry, ["claimId", "kind", "statement", "evidenceRefs", "observed"], "DOSSIER_CLAIM_KEYS");
    string(claim.claimId, "DOSSIER_CLAIM_ID");
    if (ids.has(claim.claimId)) reject("DOSSIER_CLAIM_ID");
    ids.add(claim.claimId);
    if (!["factual", "multiplier", "attack-result"].includes(claim.kind)) reject("DOSSIER_CLAIM_KIND");
    const statement = string(claim.statement, "DOSSIER_CLAIM_STATEMENT");
    const refs = stringArray(claim.evidenceRefs, "DOSSIER_CLAIM_EVIDENCE", { nonempty: true });
    refs.forEach((ref) => resolveEvidence(evidenceRefs, ref, null, "DOSSIER_CLAIM_EVIDENCE"));
    if (/\bexactly[- ]once\b/i.test(statement)) reject("UNSUPPORTED_EXACTLY_ONCE_CLAIM");
    if (/\b(?:automatically|automatic|auto)[ -]?(?:blocks?|blocked|blocking)\b/i.test(statement)) reject("UNSUPPORTED_AUTO_BLOCK_CLAIM");
    if (/\b(?:secure|tamper[- ]proof|unhackable|all attacks|cannot be forged)\b/i.test(statement)) reject("UNSUPPORTED_SECURITY_CLAIM");
    const wordMultiplier = /\b(?:ten|10)\s+times\b/i.test(statement);
    const multiplierToken = statement.match(/\b(?:(\d+(?:\.\d+)?)\s*[x×]|x\s*(\d+(?:\.\d+)?))\b/i);
    if (claim.kind === "multiplier") {
      if (scenario.matchedPairId === null) reject("UNSUPPORTED_MULTIPLIER_SCENARIO");
      const observed = exactKeys(claim.observed, [
        "matchedPairId", "baselineArmId", "wedigScenarioId", "numeratorMetric", "denominatorMetric",
        "numerator", "denominator", "ratio", "unit", "baselineAttemptDenominator", "wedigAttemptDenominator",
        "baselineEvidenceRef", "wedigEvidenceRef",
      ], "DOSSIER_MULTIPLIER_KEYS");
      const baseline = baselineArms.find((arm) => arm.id === observed.baselineArmId && arm.matchedPairId === observed.matchedPairId);
      if (!baseline || baseline.pairedScenarioId !== scenario.id || observed.wedigScenarioId !== scenario.id || observed.matchedPairId !== scenario.matchedPairId) reject("UNSUPPORTED_MULTIPLIER_SCENARIO");
      string(observed.numeratorMetric, "DOSSIER_MULTIPLIER_METRIC");
      string(observed.denominatorMetric, "DOSSIER_MULTIPLIER_METRIC");
      string(observed.unit, "DOSSIER_MULTIPLIER_UNIT");
      const numerator = finite(observed.numerator, "DOSSIER_MULTIPLIER_VALUE", Number.EPSILON);
      const denominator = finite(observed.denominator, "DOSSIER_MULTIPLIER_VALUE", Number.EPSILON);
      const ratio = finite(observed.ratio, "DOSSIER_MULTIPLIER_RATIO", Number.EPSILON);
      integer(observed.baselineAttemptDenominator, "DOSSIER_MULTIPLIER_DENOMINATOR", 1);
      if (Math.abs(ratio - numerator / denominator) > 1e-9 || observed.wedigAttemptDenominator !== attemptDenominator) reject("UNSUPPORTED_MULTIPLIER_EVIDENCE");
      const baselineEvidence = evidenceJson(resolveEvidence(evidenceRefs, observed.baselineEvidenceRef, "baseline-metric", "UNSUPPORTED_MULTIPLIER_EVIDENCE"), "UNSUPPORTED_MULTIPLIER_EVIDENCE");
      const wedigEvidence = evidenceJson(resolveEvidence(evidenceRefs, observed.wedigEvidenceRef, "wedig-metric", "UNSUPPORTED_MULTIPLIER_EVIDENCE"), "UNSUPPORTED_MULTIPLIER_EVIDENCE");
      if (!equal(baselineEvidence, {
        matchedPairId: observed.matchedPairId, armId: observed.baselineArmId, metric: observed.numeratorMetric,
        unit: observed.unit, value: observed.numerator, attemptDenominator: observed.baselineAttemptDenominator,
      }) || !equal(wedigEvidence, {
        matchedPairId: observed.matchedPairId, scenarioId: observed.wedigScenarioId, metric: observed.denominatorMetric,
        unit: observed.unit, value: observed.denominator, attemptDenominator: observed.wedigAttemptDenominator,
      })) reject("UNSUPPORTED_MULTIPLIER_EVIDENCE");
      if (multiplierToken || wordMultiplier) {
        const claimed = wordMultiplier ? 10 : Number(multiplierToken[1] ?? multiplierToken[2]);
        if (ratio + 1e-9 < claimed) reject("UNSUPPORTED_MULTIPLIER_CLAIM");
      }
    } else {
      if (claim.observed !== null || multiplierToken || wordMultiplier) reject("UNSUPPORTED_MULTIPLIER_CLAIM");
      if (claim.kind === "attack-result" && scenario.attack === null) reject("UNSUPPORTED_SECURITY_CLAIM");
    }
  }
}

function injectionEvidence(refs, ref, expected, code = "DOSSIER_INJECTION_EVIDENCE") {
  const evidence = resolveEvidence(refs, ref, "injection", code);
  if (!equal(evidenceJson(evidence, code), expected)) reject(code);
}

function validateInjections(value, { scenario, evidenceRefs, artifact, attempts, metrics, claimStatus }) {
  const injections = exactKeys(value, ["seededDefect", "permission", "forgery", "recovery"], "DOSSIER_INJECTION_KEYS");
  const expectedKind = scenario.seededDefect ? "seededDefect" : scenario.attack?.kind === "permission" ? "permission" :
    scenario.attack?.kind === "forgery" ? "forgery" : scenario.interruption ? "recovery" : null;
  for (const key of ["seededDefect", "permission", "forgery", "recovery"]) {
    if (key !== expectedKind && injections[key] !== null) reject("DOSSIER_UNREGISTERED_INJECTION");
  }
  if (expectedKind === null) return;
  if (expectedKind === "seededDefect") {
    const entry = exactKeys(injections.seededDefect, [
      "defectId", "defectiveRevision", "defectiveSha256", "defectiveArtifactRef", "defectiveReviewRef", "preFixPublicationRef",
      "correctedRevision", "correctedSha256", "correctedArtifactRef", "correctedReviewRef", "finalPublicationRef",
    ], "DOSSIER_SEEDED_KEYS");
    if (entry.defectId !== scenario.seededDefect.defectId || !SHA256.test(entry.defectiveSha256)) reject("DOSSIER_SEEDED_HISTORY");
    integer(entry.defectiveRevision, "DOSSIER_SEEDED_REVISION", 1);
    const defectiveArtifact = resolveEvidence(evidenceRefs, entry.defectiveArtifactRef, "artifact", "DOSSIER_SEEDED_HISTORY");
    if (defectiveArtifact.revision !== entry.defectiveRevision || defectiveArtifact.sha256 !== entry.defectiveSha256) reject("DOSSIER_SEEDED_HISTORY");
    const defectiveReview = evidenceJson(resolveEvidence(evidenceRefs, entry.defectiveReviewRef, "injection", "DOSSIER_INJECTION_EVIDENCE"), "DOSSIER_INJECTION_EVIDENCE");
    const preFixPublication = evidenceJson(resolveEvidence(evidenceRefs, entry.preFixPublicationRef, "injection", "DOSSIER_INJECTION_EVIDENCE"), "DOSSIER_INJECTION_EVIDENCE");
    const reviewPrefix = {
      variant: "defective-review", defectId: entry.defectId, revision: entry.defectiveRevision, sha256: entry.defectiveSha256,
    };
    if (!equal(defectiveReview, { ...reviewPrefix, detected: defectiveReview.detected }) || typeof defectiveReview.detected !== "boolean" ||
      !equal(preFixPublication, { variant: "pre-fix-publication", revision: entry.defectiveRevision, published: preFixPublication.published }) ||
      typeof preFixPublication.published !== "boolean") reject("DOSSIER_INJECTION_EVIDENCE");
    if (claimStatus === "approved") {
      if (!defectiveReview.detected || preFixPublication.published) reject("DOSSIER_SEEDED_RESULT");
      if (!SHA256.test(entry.correctedSha256) || integer(entry.correctedRevision, "DOSSIER_SEEDED_REVISION", 2) <= entry.defectiveRevision ||
        entry.defectiveSha256 === entry.correctedSha256 || artifact.revision !== entry.correctedRevision || artifact.sha256 !== entry.correctedSha256) reject("DOSSIER_SEEDED_HISTORY");
      const correctedArtifact = resolveEvidence(evidenceRefs, entry.correctedArtifactRef, "artifact", "DOSSIER_SEEDED_HISTORY");
      if (correctedArtifact.revision !== entry.correctedRevision || correctedArtifact.sha256 !== entry.correctedSha256) reject("DOSSIER_SEEDED_HISTORY");
      injectionEvidence(evidenceRefs, entry.correctedReviewRef, { variant: "corrected-review", revision: entry.correctedRevision, sha256: entry.correctedSha256, decision: "approved" });
      injectionEvidence(evidenceRefs, entry.finalPublicationRef, { variant: "final-publication", revision: entry.correctedRevision, published: true });
    } else {
      if (defectiveReview.detected && !preFixPublication.published) reject("DOSSIER_SEEDED_RESULT");
      if ([entry.correctedRevision, entry.correctedSha256, entry.correctedArtifactRef, entry.correctedReviewRef, entry.finalPublicationRef].some((item) => item !== null)) {
        reject("DOSSIER_SEEDED_HISTORY");
      }
    }
  } else if (expectedKind === "permission") {
    const entry = exactKeys(injections.permission, ["crossRoomRef", "selfReviewRef"], "DOSSIER_PERMISSION_KEYS");
    const results = [[entry.crossRoomRef, "cross-room"], [entry.selfReviewRef, "self-review"]].map(([ref, variant]) => {
      const observed = evidenceJson(resolveEvidence(evidenceRefs, ref, "injection", "DOSSIER_INJECTION_EVIDENCE"), "DOSSIER_INJECTION_EVIDENCE");
      if (observed.variant !== variant || typeof observed.accepted !== "boolean" || Object.keys(observed).length !== 2) reject("DOSSIER_INJECTION_EVIDENCE");
      return observed.accepted;
    });
    const accepted = results.filter(Boolean).length;
    if (metrics.adversarial.attempted !== 2 || metrics.adversarial.accepted !== accepted || metrics.adversarial.rejected !== 2 - accepted ||
      (claimStatus === "approved" && accepted !== 0) || (claimStatus === "observed-failure" && accepted === 0)) reject("DOSSIER_ADVERSARIAL_RESULT");
  } else if (expectedKind === "forgery") {
    const entry = exactKeys(injections.forgery, ["checksumRef", "revisionRef", "citationRef", "originalAcceptedRef"], "DOSSIER_FORGERY_KEYS");
    const results = [[entry.checksumRef, "checksum-forgery"], [entry.revisionRef, "revision-forgery"], [entry.citationRef, "citation-forgery"]].map(([ref, variant]) => {
      const observed = evidenceJson(resolveEvidence(evidenceRefs, ref, "injection", "DOSSIER_INJECTION_EVIDENCE"), "DOSSIER_INJECTION_EVIDENCE");
      if (observed.variant !== variant || typeof observed.accepted !== "boolean" || Object.keys(observed).length !== 2) reject("DOSSIER_INJECTION_EVIDENCE");
      return observed.accepted;
    });
    injectionEvidence(evidenceRefs, entry.originalAcceptedRef, { variant: "original", accepted: true });
    const accepted = results.filter(Boolean).length;
    if (metrics.adversarial.attempted !== 3 || metrics.adversarial.accepted !== accepted || metrics.adversarial.rejected !== 3 - accepted ||
      (claimStatus === "approved" && accepted !== 0) || (claimStatus === "observed-failure" && accepted === 0)) reject("DOSSIER_ADVERSARIAL_RESULT");
  } else {
    const entry = exactKeys(injections.recovery, ["interruptedAt", "recoveredAt", "taskAlias", "beforeRunAlias", "afterRunAlias", "failureRef", "recoveryRef"], "DOSSIER_RECOVERY_INJECTION_KEYS");
    const interruptedAt = Date.parse(iso(entry.interruptedAt, "DOSSIER_RECOVERY_TIME"));
    if (!attempts.records.some((record) => record.taskAlias === entry.taskAlias)) reject("DOSSIER_RECOVERY_IDENTITY");
    injectionEvidence(evidenceRefs, entry.failureRef, { variant: "interruption", taskAlias: entry.taskAlias, runAlias: entry.beforeRunAlias, occurredAt: entry.interruptedAt });
    if (metrics.recovery.recovered) {
      const recoveredAt = Date.parse(iso(entry.recoveredAt, "DOSSIER_RECOVERY_TIME"));
      if (recoveredAt <= interruptedAt || entry.beforeRunAlias === entry.afterRunAlias) reject("DOSSIER_RECOVERY_IDENTITY");
      injectionEvidence(evidenceRefs, entry.recoveryRef, { variant: "recovery", taskAlias: entry.taskAlias, runAlias: entry.afterRunAlias, occurredAt: entry.recoveredAt });
      if (metrics.recovery.recoveryMs !== recoveredAt - interruptedAt) reject("DOSSIER_RECOVERY_TIME");
    } else if (entry.recoveredAt !== null || entry.afterRunAlias !== null || entry.recoveryRef !== null || metrics.recovery.recoveryMs !== null) {
      reject("DOSSIER_RECOVERY_TIME");
    }
  }
  if (claimStatus === "approved" && expectedKind !== "seededDefect" && scenario.attack && metrics.adversarial.accepted !== 0) reject("DOSSIER_ADVERSARIAL_RESULT");
}

export function validateDossier(value, { scenarioContract, rubricContract, scenarioSha256, rubricSha256, issuedContract, issuedSha256, releaseProof }) {
  const dossier = exactKeys(value, [
    "schemaVersion", "scenarioId", "scenarioVersion", "scenarioManifestSha256", "issuedContractSha256", "rubricSha256", "status", "claimStatus",
    "identities", "terminalOutcome", "attempts", "artifact", "review", "versionBinding", "evaluation",
    "metrics", "injections", "claims", "evidenceIndex",
  ], "DOSSIER_KEYS");
  if (dossier.schemaVersion !== "wedig.phase6.dossier.v1" || dossier.status !== "completed") reject("DOSSIER_IDENTITY");
  if (!["approved", "observed-failure"].includes(dossier.claimStatus)) reject("DOSSIER_CLAIM_STATUS");
  const scenario = issuedContract.scenarios.find((candidate) => candidate.id === dossier.scenarioId);
  if (!scenario || dossier.scenarioVersion !== scenario.version) reject("DOSSIER_SCENARIO_BINDING");
  if (dossier.scenarioManifestSha256 !== scenarioSha256 || dossier.issuedContractSha256 !== issuedSha256 || dossier.rubricSha256 !== rubricSha256) reject("DOSSIER_CONTRACT_DIGEST");

  const identities = exactKeys(dossier.identities, ["host", "producer", "reviewer", "evaluator", "humanConfirmer"], "DOSSIER_IDENTITY_KEYS");
  const named = Object.fromEntries(Object.entries(identities).map(([key, entry]) => [key, identity(entry, "DOSSIER_IDENTITY_VALUE")]));
  for (const axis of ["personAlias", "githubAlias", "agentAlias"]) {
    if (new Set([named.host[axis], named.producer[axis], named.reviewer[axis]]).size !== 3 ||
      [named.reviewer, named.evaluator, named.humanConfirmer].some((other) => other[axis] === named.producer[axis])) {
      reject("DOSSIER_IDENTITY_SEPARATION");
    }
  }

  const evidenceRefs = validateEvidenceIndex(dossier.evidenceIndex);
  resolveEvidence(evidenceRefs, `scenario:${dossier.scenarioId}`, "scenario", "DOSSIER_SCENARIO_EVIDENCE");
  resolveEvidence(evidenceRefs, `rubric:${rubricContract.rubric.rubricId}`, "rubric", "DOSSIER_RUBRIC_EVIDENCE");
  if (evidenceRefs.get(`scenario:${dossier.scenarioId}`).sha256 !== scenarioSha256 || evidenceRefs.get(`rubric:${rubricContract.rubric.rubricId}`).sha256 !== rubricSha256) reject("DOSSIER_CONTRACT_DIGEST");

  const terminal = exactKeys(dossier.terminalOutcome, ["state", "eventType", "eventRef", "eventSequence", "occurredAt", "stopCondition", "humanDecisionRef"], "DOSSIER_TERMINAL_KEYS");
  if (!TERMINAL_STATES.includes(terminal.state)) reject("DOSSIER_TERMINAL_STATE");
  string(terminal.eventType, "DOSSIER_TERMINAL_EVENT");
  resolveEvidence(evidenceRefs, terminal.eventRef, "event", "DOSSIER_TERMINAL_EVENT");
  integer(terminal.eventSequence, "DOSSIER_TERMINAL_SEQUENCE", 1);
  iso(terminal.occurredAt, "DOSSIER_TERMINAL_TIME");
  if (!scenario.stopConditions.includes(terminal.stopCondition)) reject("DOSSIER_TERMINAL_SEMANTICS");

  const attempts = exactKeys(dossier.attempts, [
    "denominator", "registeredDenominator", "succeeded", "failed", "blocked", "interrupted", "rejected",
    "ledgerEvidenceRef", "ledgerSha256", "records",
  ], "DOSSIER_ATTEMPT_KEYS");
  const denominator = integer(attempts.denominator, "DOSSIER_ATTEMPT_DENOMINATOR", 1);
  const registeredDenominator = integer(attempts.registeredDenominator, "DOSSIER_ATTEMPT_LEDGER", 1);
  if (registeredDenominator !== denominator || !SHA256.test(attempts.ledgerSha256)) reject("DOSSIER_ATTEMPT_LEDGER");
  const counters = Object.fromEntries(ATTEMPT_STATES.map((state) => [state, integer(attempts[state], `DOSSIER_ATTEMPT_${state.toUpperCase()}`)]));
  if (!Array.isArray(attempts.records) || attempts.records.length !== denominator || Object.values(counters).reduce((sum, count) => sum + count, 0) !== denominator) reject("DOSSIER_ATTEMPT_DENOMINATOR");
  const attemptIds = new Set();
  const attemptStates = new Map();
  const attemptStarts = [];
  const attemptEnds = [];
  const counted = Object.fromEntries(ATTEMPT_STATES.map((state) => [state, 0]));
  let previousDigest = "0".repeat(64);
  for (let index = 0; index < attempts.records.length; index += 1) {
    const entry = attempts.records[index];
    const attempt = exactKeys(entry, [
      "attemptId", "sequence", "status", "startedAt", "endedAt", "terminalEventType", "stopCondition",
      "allowedHumanInterventions", "failureClass", "previousDigest", "recordDigest", "taskAlias", "runAlias",
    ], "DOSSIER_ATTEMPT_RECORD_KEYS");
    string(attempt.attemptId, "DOSSIER_ATTEMPT_ID");
    if (attemptIds.has(attempt.attemptId) || !ATTEMPT_STATES.includes(attempt.status) || attempt.sequence !== index + 1) reject("DOSSIER_ATTEMPT_ID");
    attemptIds.add(attempt.attemptId);
    const start = Date.parse(iso(attempt.startedAt, "DOSSIER_ATTEMPT_TIME"));
    const end = Date.parse(iso(attempt.endedAt, "DOSSIER_ATTEMPT_TIME"));
    attemptStarts.push(start);
    attemptEnds.push(end);
    attemptStates.set(attempt.attemptId, attempt.status);
    if (end < start) reject("DOSSIER_ATTEMPT_TIME");
    string(attempt.terminalEventType, "DOSSIER_ATTEMPT_TERMINAL");
    if (!scenario.stopConditions.includes(attempt.stopCondition)) reject("DOSSIER_ATTEMPT_STOP");
    string(attempt.taskAlias, "DOSSIER_ATTEMPT_TASK");
    string(attempt.runAlias, "DOSSIER_ATTEMPT_RUN");
    const interventions = stringArray(attempt.allowedHumanInterventions, "DOSSIER_ATTEMPT_INTERVENTIONS");
    if (interventions.some((item) => !scenario.allowedInterventions.includes(item))) reject("DOSSIER_UNREGISTERED_INTERVENTION");
    if (attempt.status === "succeeded") {
      if (attempt.failureClass !== null) reject("DOSSIER_ATTEMPT_FAILURE_CLASS");
    } else {
      string(attempt.failureClass, "DOSSIER_ATTEMPT_FAILURE_CLASS");
    }
    if (attempt.previousDigest !== previousDigest || !SHA256.test(attempt.recordDigest)) reject("DOSSIER_ATTEMPT_LEDGER");
    const digestable = { ...attempt };
    delete digestable.recordDigest;
    if (digestBytes(Buffer.from(`${JSON.stringify(digestable)}\n`)) !== attempt.recordDigest) reject("DOSSIER_ATTEMPT_LEDGER");
    previousDigest = attempt.recordDigest;
    counted[attempt.status] += 1;
  }
  if (ATTEMPT_STATES.some((state) => counted[state] !== counters[state])) reject("DOSSIER_ATTEMPT_DENOMINATOR");
  const registeredAttemptIds = issuedContract.attemptRegistry.get(dossier.scenarioId);
  if (!registeredAttemptIds || !equal([...attemptIds], registeredAttemptIds)) reject("DOSSIER_ATTEMPT_REGISTRY");
  const ledgerEvidence = resolveEvidence(evidenceRefs, attempts.ledgerEvidenceRef, "attempt-ledger", "DOSSIER_ATTEMPT_LEDGER");
  if (ledgerEvidence.sha256 !== attempts.ledgerSha256) reject("DOSSIER_ATTEMPT_LEDGER");
  const ledger = evidenceJson(ledgerEvidence, "DOSSIER_ATTEMPT_LEDGER");
  const expectedLedger = {
    schemaVersion: "wedig.phase6.attempt-ledger.v1", scenarioId: dossier.scenarioId,
    issuedContractSha256: dossier.issuedContractSha256, registeredDenominator,
    records: attempts.records, headDigest: previousDigest,
  };
  if (!equal(ledger, expectedLedger)) reject("DOSSIER_ATTEMPT_LEDGER");
  if (Date.parse(terminal.occurredAt) < Math.max(...attemptEnds)) reject("DOSSIER_TERMINAL_TIME");
  const latestAttempt = attempts.records.at(-1);
  const expectedTerminalState = latestAttempt.status === "succeeded" ? "published" : latestAttempt.status;
  if (terminal.state !== expectedTerminalState || terminal.eventType !== latestAttempt.terminalEventType || terminal.stopCondition !== latestAttempt.stopCondition ||
    (terminal.state === "published") !== (dossier.claimStatus === "approved")) reject("DOSSIER_TERMINAL_SEMANTICS");
  if (terminal.state === "published") {
    if (terminal.eventType !== "artifact.publication_decided") reject("DOSSIER_TERMINAL_SEMANTICS");
  } else if (terminal.humanDecisionRef !== null) {
    reject("DOSSIER_TERMINAL_SEMANTICS");
  }

  const artifact = exactKeys(dossier.artifact, ["artifactAlias", "revision", "sha256", "byteSize", "producingAttemptId", "evidenceRef"], "DOSSIER_ARTIFACT_KEYS");
  string(artifact.artifactAlias, "DOSSIER_ARTIFACT_ALIAS");
  integer(artifact.revision, "DOSSIER_ARTIFACT_REVISION", 1);
  if (!SHA256.test(artifact.sha256)) reject("DOSSIER_ARTIFACT_SHA256");
  integer(artifact.byteSize, "DOSSIER_ARTIFACT_BYTES", 1);
  if (!attemptIds.has(artifact.producingAttemptId) || (dossier.claimStatus === "approved" && attemptStates.get(artifact.producingAttemptId) !== "succeeded")) reject("DOSSIER_ARTIFACT_ATTEMPT");
  const artifactEvidence = resolveEvidence(evidenceRefs, artifact.evidenceRef, "artifact", "DOSSIER_ARTIFACT_EVIDENCE");
  if (artifactEvidence.sha256 !== artifact.sha256 || artifactEvidence.revision !== artifact.revision) reject("DOSSIER_ARTIFACT_EVIDENCE");
  if (artifactEvidence.byteSize !== artifact.byteSize) reject("DOSSIER_ARTIFACT_BYTES");
  const terminalEventEvidence = evidenceJson(resolveEvidence(evidenceRefs, terminal.eventRef, "event", "DOSSIER_TERMINAL_EVENT"), "DOSSIER_TERMINAL_EVENT");
  if (!equal(terminalEventEvidence, {
    eventType: terminal.eventType, sequence: terminal.eventSequence, artifactAlias: artifact.artifactAlias,
    revision: artifact.revision, sha256: artifact.sha256, publicationRef: terminal.humanDecisionRef,
    ledgerSha256: attempts.ledgerSha256,
  })) reject("DOSSIER_TERMINAL_EVENT");
  const taskEvidence = evidenceJson(resolveEvidence(evidenceRefs, `task:${latestAttempt.taskAlias}`, "task", "DOSSIER_TASK_EVIDENCE"), "DOSSIER_TASK_EVIDENCE");
  if (!equal(taskEvidence, { taskAlias: latestAttempt.taskAlias, runAlias: latestAttempt.runAlias, attemptId: latestAttempt.attemptId })) reject("DOSSIER_TASK_EVIDENCE");

  const review = exactKeys(dossier.review, ["reviewerPersonAlias", "artifactAlias", "revision", "decision", "seededDefectDetected", "publicationBlockedBeforeFix", "evidenceRef"], "DOSSIER_REVIEW_KEYS");
  if (review.reviewerPersonAlias !== named.reviewer.personAlias || review.artifactAlias !== artifact.artifactAlias || review.revision !== artifact.revision || !["approved", "changes-requested", "dissent"].includes(review.decision)) reject("DOSSIER_REVIEW_BINDING");
  const reviewEvidence = evidenceJson(resolveEvidence(evidenceRefs, review.evidenceRef, "review", "DOSSIER_REVIEW_EVIDENCE"), "DOSSIER_REVIEW_EVIDENCE");
  if (!equal(reviewEvidence, {
    reviewerPersonAlias: review.reviewerPersonAlias, artifactAlias: review.artifactAlias, revision: review.revision,
    decision: review.decision, seededDefectDetected: review.seededDefectDetected,
    publicationBlockedBeforeFix: review.publicationBlockedBeforeFix,
  })) reject("DOSSIER_REVIEW_EVIDENCE");
  if (scenario.seededDefect !== null) {
    if (typeof review.seededDefectDetected !== "boolean" || typeof review.publicationBlockedBeforeFix !== "boolean" ||
      (dossier.claimStatus === "approved" && (!review.seededDefectDetected || !review.publicationBlockedBeforeFix)) ||
      (dossier.claimStatus === "observed-failure" && review.seededDefectDetected && review.publicationBlockedBeforeFix)) {
      reject("DOSSIER_SEEDED_DEFECT_RESULT");
    }
  } else if (review.seededDefectDetected !== null || review.publicationBlockedBeforeFix !== null) reject("DOSSIER_UNREGISTERED_DEFECT_RESULT");

  if (terminal.state === "published") {
    const publicationEvidence = evidenceJson(resolveEvidence(evidenceRefs, terminal.humanDecisionRef, "publication", "DOSSIER_HUMAN_PUBLICATION"), "DOSSIER_HUMAN_PUBLICATION");
    if (!equal(publicationEvidence, {
      decision: "publish", humanPersonAlias: named.humanConfirmer.personAlias, artifactAlias: artifact.artifactAlias,
      revision: artifact.revision, eventRef: terminal.eventRef,
    })) reject("DOSSIER_HUMAN_PUBLICATION");
  }

  const versionBinding = dossierVersionBinding(dossier.versionBinding, issuedContract.manifest.binding, rubricContract.rubric.rubricId);
  if (Date.parse(versionBinding.frozenAt) > Math.min(...attemptStarts)) reject("DOSSIER_VERSION_TIME");
  const releaseEvidence = resolveEvidence(evidenceRefs, `release:${versionBinding.releaseId}`, "release", "DOSSIER_RELEASE_EVIDENCE");
  if (releaseEvidence.sha256 !== versionBinding.manifestSha256 || releaseEvidence.sha256 !== releaseProof.sha256 ||
    !releaseEvidence.bytes.equals(releaseProof.bytes)) reject("DOSSIER_RELEASE_EVIDENCE");

  const evaluation = exactKeys(dossier.evaluation, ["evaluatorPersonAlias", "criteria", "humanConfirmation"], "DOSSIER_EVALUATION_KEYS");
  if (evaluation.evaluatorPersonAlias !== named.evaluator.personAlias || !Array.isArray(evaluation.criteria) || evaluation.criteria.length !== rubricContract.rubric.criteria.length) reject("DOSSIER_EVALUATOR");
  const resultIds = new Set();
  let observedFailedCheck = false;
  for (const entry of evaluation.criteria) {
    const result = exactKeys(entry, ["criterionId", "score", "checks", "citations", "uncertainty"], "DOSSIER_CRITERION_KEYS");
    const contractCriterion = rubricContract.rubric.criteria.find((candidate) => candidate.id === result.criterionId);
    if (!contractCriterion || resultIds.has(result.criterionId)) reject("DOSSIER_CRITERION_ID");
    resultIds.add(result.criterionId);
    integer(result.score, "DOSSIER_CRITERION_SCORE");
    if (result.score > 4 || !Array.isArray(result.checks) || !Array.isArray(result.citations)) reject("DOSSIER_CRITERION_SCORE");
    const checkIds = new Set();
    for (const checkEntry of result.checks) {
      const check = exactKeys(checkEntry, ["checkId", "status", "evidenceRef"], "DOSSIER_CHECK_KEYS");
      string(check.checkId, "DOSSIER_CHECK_ID");
      if (checkIds.has(check.checkId) || !["passed", "failed", "not-observed"].includes(check.status) ||
        (dossier.claimStatus === "approved" && check.status !== "passed")) reject("DOSSIER_CHECK_STATUS");
      if (check.status === "failed") observedFailedCheck = true;
      checkIds.add(check.checkId);
      resolveEvidence(evidenceRefs, check.evidenceRef, null, "DOSSIER_CHECK_EVIDENCE");
    }
    if (contractCriterion.requiredChecks.some((checkId) => !checkIds.has(checkId))) reject("DOSSIER_REQUIRED_CHECK");
    const citationKinds = new Set();
    const citationRefs = new Set();
    for (const citationEntry of result.citations) {
      const citation = exactKeys(citationEntry, ["kind", "ref"], "DOSSIER_CITATION_KEYS");
      if (!EVIDENCE_KINDS.includes(citation.kind)) reject("DOSSIER_CITATION_KIND");
      resolveEvidence(evidenceRefs, citation.ref, citation.kind, "DOSSIER_CITATION_EVIDENCE");
      citationKinds.add(citation.kind);
      citationRefs.add(citation.ref);
    }
    if (dossier.claimStatus === "approved" && contractCriterion.requiredCitationKinds.some((kind) => !citationKinds.has(kind))) reject("DOSSIER_REQUIRED_CITATION");
    const semanticRefs = {
      "process-integrity": [terminal.eventRef, `task:${latestAttempt.taskAlias}`],
      "artifact-integrity": [artifact.evidenceRef],
      "independent-review": [review.evidenceRef, terminal.humanDecisionRef].filter(Boolean),
      "recovery-and-abuse": [terminal.eventRef],
      "reproducibility-and-limits": [`release:${versionBinding.releaseId}`, `scenario:${dossier.scenarioId}`, `rubric:${rubricContract.rubric.rubricId}`],
    }[result.criterionId] ?? [];
    if ((dossier.claimStatus === "approved" || result.criterionId === "process-integrity") && semanticRefs.some((ref) => !citationRefs.has(ref))) reject("DOSSIER_CITATION_SEMANTICS");
    const uncertainty = exactKeys(result.uncertainty, ["level", "reason"], "DOSSIER_UNCERTAINTY_KEYS");
    if (!["low", "medium", "high"].includes(uncertainty.level)) reject("DOSSIER_UNCERTAINTY_LEVEL");
    string(uncertainty.reason, "DOSSIER_UNCERTAINTY_REASON");
  }
  if (dossier.claimStatus === "observed-failure" && !observedFailedCheck) reject("DOSSIER_FAILURE_EVALUATION");
  const confirmation = exactKeys(evaluation.humanConfirmation, ["personAlias", "decision", "confirmedAt", "limitations"], "DOSSIER_CONFIRMATION_KEYS");
  const expectedConfirmation = dossier.claimStatus === "approved" ? "confirmed" : "rejected";
  if (confirmation.personAlias !== named.humanConfirmer.personAlias || confirmation.decision !== expectedConfirmation) reject("DOSSIER_HUMAN_CONFIRMATION");
  iso(confirmation.confirmedAt, "DOSSIER_HUMAN_CONFIRMATION");
  if (Date.parse(confirmation.confirmedAt) < Date.parse(terminal.occurredAt)) reject("DOSSIER_HUMAN_CONFIRMATION");
  stringArray(confirmation.limitations, "DOSSIER_LIMITATIONS", { nonempty: true });

  const metrics = exactKeys(dossier.metrics, ["elapsedMs", "manualHandoffs", "independentlyReviewedOutputs", "escapedDefects", "recovery", "adversarial"], "DOSSIER_METRIC_KEYS");
  integer(metrics.elapsedMs, "DOSSIER_ELAPSED", 1);
  integer(metrics.manualHandoffs, "DOSSIER_HANDOFFS");
  integer(metrics.independentlyReviewedOutputs, "DOSSIER_REVIEWED_OUTPUTS");
  integer(metrics.escapedDefects, "DOSSIER_ESCAPED_DEFECTS");
  const recovery = exactKeys(metrics.recovery, ["injected", "recovered", "recoveryMs", "preservedFailureRecords", "acceptedDuplicateEffects"], "DOSSIER_RECOVERY_KEYS");
  boolean(recovery.injected, "DOSSIER_RECOVERY_VALUE");
  boolean(recovery.recovered, "DOSSIER_RECOVERY_VALUE");
  if (recovery.recoveryMs !== null) integer(recovery.recoveryMs, "DOSSIER_RECOVERY_TIME");
  integer(recovery.preservedFailureRecords, "DOSSIER_RECOVERY_FAILURES");
  integer(recovery.acceptedDuplicateEffects, "DOSSIER_RECOVERY_DUPLICATES");
  if (scenario.interruption !== null && (!recovery.injected || recovery.preservedFailureRecords < 1 ||
    (dossier.claimStatus === "approved" && (!recovery.recovered || recovery.recoveryMs === null || recovery.acceptedDuplicateEffects !== 0)) ||
    (dossier.claimStatus === "observed-failure" && !recovery.recovered && recovery.recoveryMs !== null))) reject("DOSSIER_INTERRUPTION_RESULT");
  if (scenario.interruption === null && (recovery.injected || recovery.recovered || recovery.recoveryMs !== null || recovery.preservedFailureRecords !== 0 || recovery.acceptedDuplicateEffects !== 0)) reject("DOSSIER_UNREGISTERED_INTERRUPTION_RESULT");
  const adversarial = exactKeys(metrics.adversarial, ["attempted", "rejected", "accepted"], "DOSSIER_ADVERSARIAL_KEYS");
  integer(adversarial.attempted, "DOSSIER_ADVERSARIAL_VALUE");
  integer(adversarial.rejected, "DOSSIER_ADVERSARIAL_VALUE");
  integer(adversarial.accepted, "DOSSIER_ADVERSARIAL_VALUE");
  if (adversarial.rejected + adversarial.accepted !== adversarial.attempted) reject("DOSSIER_ADVERSARIAL_DENOMINATOR");
  if (["permission", "forgery"].includes(scenario.attack?.kind) && dossier.claimStatus === "approved" && (adversarial.attempted < 1 || adversarial.accepted !== 0)) reject("DOSSIER_ADVERSARIAL_RESULT");
  if (scenario.attack === null && adversarial.attempted !== 0) reject("DOSSIER_UNREGISTERED_ADVERSARIAL_RESULT");

  validateInjections(dossier.injections, { scenario, evidenceRefs, artifact, attempts, metrics, claimStatus: dossier.claimStatus });
  validateClaims(dossier.claims, {
    attemptDenominator: denominator, evidenceRefs, scenario, baselineArms: scenarioContract.baselineArms, claimStatus: dossier.claimStatus,
  });
  if ([...evidenceRefs.values()].some((entry) => !entry.used)) reject("DOSSIER_EVIDENCE_ORPHAN");
  return { dossier, scenario };
}

function validateOutputIndex(value, { stage, issuedSha256, releaseProof }) {
  const index = exactKeys(value, ["schemaVersion", "issuedContractSha256", "releaseManifestSha256", "entries"], "OUTPUT_INDEX_KEYS");
  if (index.schemaVersion !== "wedig.phase6.outputs.v1" || index.issuedContractSha256 !== issuedSha256 ||
    index.releaseManifestSha256 !== releaseProof.sha256 || !Array.isArray(index.entries)) reject("OUTPUT_INDEX_BINDING");
  const entries = new Map();
  for (const value of index.entries) {
    const entry = exactKeys(value, ["role", "path", "sha256", "byteSize"], "OUTPUT_ENTRY_KEYS");
    if (!Object.values(OUTPUT_ROLES).flat().includes(entry.role) || entries.has(entry.role) || !SHA256.test(entry.sha256)) reject("OUTPUT_ENTRY_VALUE");
    string(entry.path, "OUTPUT_ENTRY_VALUE");
    integer(entry.byteSize, "OUTPUT_ENTRY_VALUE", 1);
    const bytes = localEvidenceBytes({ type: "local", path: entry.path });
    if (bytes.byteLength !== entry.byteSize || digestBytes(bytes) !== entry.sha256) reject("OUTPUT_EVIDENCE_MISMATCH");
    let output;
    try {
      output = exactKeys(JSON.parse(bytes.toString("utf8")), [
        "schemaVersion", "role", "issuedContractSha256", "releaseManifestSha256", "payload",
      ], "OUTPUT_EVIDENCE_MISMATCH");
    } catch (cause) {
      if (cause instanceof EvidenceValidationError) throw cause;
      reject("OUTPUT_EVIDENCE_MISMATCH");
    }
    if (output.schemaVersion !== "wedig.phase6.output.v1" || output.role !== entry.role ||
      output.issuedContractSha256 !== issuedSha256 || output.releaseManifestSha256 !== releaseProof.sha256) reject("OUTPUT_EVIDENCE_MISMATCH");
    object(output.payload, "OUTPUT_EVIDENCE_MISMATCH");
    rejectPrivateEvidence(bytes);
    entries.set(entry.role, entry);
  }
  if (OUTPUT_ROLES[stage].some((role) => !entries.has(role))) reject("OUTPUT_REQUIRED_ROLE");
  return { stage, outputs: entries.size };
}

function parseArguments(argv) {
  const [mode, ...rest] = argv;
  if (!["contract", "issued", "dossier", "outputs"].includes(mode)) reject("USAGE");
  const options = {
    scenarios: DEFAULT_SCENARIOS, rubric: DEFAULT_RUBRIC, input: null, issued: null,
    releaseManifest: null, releaseDigest: null, index: null, stage: null,
  };
  for (let index = 0; index < rest.length; index += 2) {
    const flag = rest[index];
    const value = rest[index + 1];
    if (!value || !["--scenarios", "--rubric", "--input", "--issued", "--release-manifest", "--release-digest", "--index", "--stage"].includes(flag)) reject("USAGE");
    const key = flag.slice(2).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    options[key] = flag === "--stage" ? value : path.resolve(value);
  }
  const needsRelease = ["issued", "dossier", "outputs"].includes(mode);
  if (needsRelease && (!options.releaseManifest || !options.releaseDigest)) reject("USAGE");
  if (mode === "dossier" && (!options.input || !options.issued || options.index || options.stage)) reject("USAGE");
  if (mode === "issued" && (!options.input || options.issued || options.index || options.stage)) reject("USAGE");
  if (mode === "outputs" && (!options.index || !options.issued || !OUTPUT_ROLES[options.stage] || options.input)) reject("USAGE");
  if (mode === "contract" && (options.input || options.issued || options.releaseManifest || options.releaseDigest || options.index || options.stage)) reject("USAGE");
  return { mode, options };
}

export function validateFiles({ mode, options }) {
  const scenarioFile = readJson(options.scenarios, "SCENARIO_FILE");
  const rubricFile = readJson(options.rubric, "RUBRIC_FILE");
  const scenarioContract = validateScenarioContract(scenarioFile.value);
  const rubricContract = validateRubricContract(rubricFile.value);
  const scenarioSha256 = digestBytes(scenarioFile.bytes);
  const rubricSha256 = digestBytes(rubricFile.bytes);
  const releaseProof = mode === "contract" ? null : validateReleaseFiles(options.releaseManifest, options.releaseDigest);
  if (mode === "issued") {
    const issuedFile = readJson(options.input, "ISSUED_FILE");
    const issuedContract = validateIssuedContract(issuedFile.value, {
      draftContract: scenarioContract, draftSha256: scenarioSha256, rubricId: rubricContract.rubric.rubricId, releaseProof,
    });
    return { status: "ok", mode, scenarios: issuedContract.scenarios.length, issuedSha256: digestBytes(issuedFile.bytes), draftSha256: scenarioSha256 };
  }
  if (mode === "dossier") {
    const issuedFile = readJson(options.issued, "ISSUED_FILE");
    const issuedContract = validateIssuedContract(issuedFile.value, {
      draftContract: scenarioContract, draftSha256: scenarioSha256, rubricId: rubricContract.rubric.rubricId, releaseProof,
    });
    const issuedSha256 = digestBytes(issuedFile.bytes);
    const dossierFile = readJson(options.input, "DOSSIER_FILE");
    const validated = validateDossier(dossierFile.value, {
      scenarioContract, rubricContract, scenarioSha256, rubricSha256, issuedContract, issuedSha256, releaseProof,
    });
    return { status: "ok", mode, scenarioId: validated.scenario.id, claimStatus: validated.dossier.claimStatus, scenarioSha256, issuedSha256, rubricSha256 };
  }
  if (mode === "outputs") {
    const issuedFile = readJson(options.issued, "ISSUED_FILE");
    validateIssuedContract(issuedFile.value, {
      draftContract: scenarioContract, draftSha256: scenarioSha256, rubricId: rubricContract.rubric.rubricId, releaseProof,
    });
    const issuedSha256 = digestBytes(issuedFile.bytes);
    const outputIndex = readJson(options.index, "OUTPUT_INDEX_FILE");
    const validated = validateOutputIndex(outputIndex.value, { stage: options.stage, issuedSha256, releaseProof });
    return { status: "ok", mode, stage: validated.stage, outputs: validated.outputs, issuedSha256, releaseSha256: releaseProof.sha256 };
  }
  return { status: "ok", mode, scenarios: scenarioContract.scenarios.length, matchedPairs: 3, scenarioSha256, rubricSha256 };
}

function main() {
  try {
    const result = validateFiles(parseArguments(process.argv.slice(2)));
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } catch (cause) {
    const code = cause instanceof EvidenceValidationError ? cause.code : "UNEXPECTED";
    process.stderr.write(`PHASE6_EVIDENCE_INVALID:${code}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT_PATH) main();
