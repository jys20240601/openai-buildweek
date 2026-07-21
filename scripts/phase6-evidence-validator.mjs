import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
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
const TERMINAL_STATES = ["published", "blocked", "failed"];
const ATTEMPT_STATES = ["succeeded", "failed"];
const EVIDENCE_KINDS = ["event", "task", "artifact", "review", "publication", "release", "scenario", "rubric"];
const VERSION_KEYS = ["app", "connector", "node", "codex", "modelPolicy", "schema", "rubric"];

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

function nullReleaseBinding(value) {
  const binding = exactKeys(value, ["state", "issuedAt", "releaseId", "sourceCommit", "evidenceCommit", "manifestSha256", "frozenAt", "versions"], "CONTRACT_BINDING_KEYS");
  if (binding.state !== "unissued") reject("CONTRACT_BINDING_STATE");
  for (const key of ["issuedAt", "releaseId", "sourceCommit", "evidenceCommit", "manifestSha256", "frozenAt"]) {
    if (binding[key] !== null) reject("CONTRACT_BINDING_PREMATURE");
  }
  const versions = exactKeys(binding.versions, VERSION_KEYS, "CONTRACT_BINDING_VERSION_KEYS");
  if (VERSION_KEYS.some((key) => versions[key] !== null)) reject("CONTRACT_BINDING_PREMATURE");
}

function validateScenarioShape(value) {
  const scenario = exactKeys(value, [
    "id", "version", "category", "domain", "title", "intent", "executionMode", "matchedPairId",
    "preregisteredInput", "stopConditions", "allowedInterventions", "expectedEvidence", "attack",
    "seededDefect", "interruption", "measurements", "claimBoundary",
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
  stringArray(scenario.stopConditions, "SCENARIO_STOP_CONDITIONS", { nonempty: true });
  stringArray(scenario.allowedInterventions, "SCENARIO_INTERVENTIONS", { nonempty: true });
  stringArray(scenario.expectedEvidence, "SCENARIO_EXPECTED_EVIDENCE", { nonempty: true });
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
    "stopConditions", "allowedInterventions", "measurements", "claimBoundary",
  ], "BASELINE_ARM_KEYS");
  string(arm.id, "BASELINE_ARM_ID");
  string(arm.matchedPairId, "BASELINE_PAIR_ID");
  string(arm.pairedScenarioId, "BASELINE_SCENARIO_ID");
  if (!DOMAINS.includes(arm.domain) || arm.executionMode !== "manual-copy-paste") reject("BASELINE_ARM_IDENTITY");
  string(arm.preregisteredInput, "BASELINE_INPUT");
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
    if (scenario.domain !== arm.domain || scenario.preregisteredInput !== arm.preregisteredInput ||
      JSON.stringify(scenario.measurements) !== JSON.stringify(arm.measurements)) reject("CONTRACT_MATCHED_PAIR_DRIFT");
  }
  if (!scenarios.some((scenario) => scenario.seededDefect !== null)) reject("CONTRACT_SEEDED_DEFECT_MISSING");
  if (!scenarios.some((scenario) => scenario.interruption !== null)) reject("CONTRACT_INTERRUPTION_MISSING");
  for (const kind of ["permission", "forgery"]) {
    if (!scenarios.some((scenario) => scenario.category === "adversarial" && scenario.attack?.kind === kind)) reject(`CONTRACT_${kind.toUpperCase()}_ATTACK_MISSING`);
  }
  return { manifest, scenarios, baselineArms };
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

function frozenVersionBinding(value, rubricId) {
  const binding = exactKeys(value, ["state", "releaseId", "sourceCommit", "evidenceCommit", "manifestSha256", "frozenAt", "versions"], "DOSSIER_VERSION_KEYS");
  if (binding.state !== "frozen") reject("DOSSIER_VERSION_STATE");
  string(binding.releaseId, "DOSSIER_RELEASE_ID");
  if (!COMMIT.test(binding.sourceCommit) || !COMMIT.test(binding.evidenceCommit)) reject("DOSSIER_COMMIT_BINDING");
  if (!SHA256.test(binding.manifestSha256)) reject("DOSSIER_MANIFEST_DIGEST");
  iso(binding.frozenAt, "DOSSIER_FROZEN_AT");
  const versions = exactKeys(binding.versions, VERSION_KEYS, "DOSSIER_VERSION_FACT_KEYS");
  VERSION_KEYS.forEach((key) => string(versions[key], "DOSSIER_VERSION_FACT"));
  if (versions.rubric !== rubricId) reject("DOSSIER_RUBRIC_BINDING");
  return binding;
}

function validateEvidenceIndex(value) {
  if (!Array.isArray(value) || value.length === 0) reject("DOSSIER_EVIDENCE_INDEX");
  const refs = new Map();
  for (const entry of value) {
    const item = exactKeys(entry, ["ref", "kind", "sha256", "revision"], "DOSSIER_EVIDENCE_KEYS");
    string(item.ref, "DOSSIER_EVIDENCE_REF");
    if (!EVIDENCE_KINDS.includes(item.kind) || !SHA256.test(item.sha256)) reject("DOSSIER_EVIDENCE_VALUE");
    if (item.revision !== null) integer(item.revision, "DOSSIER_EVIDENCE_REVISION", 1);
    if (refs.has(item.ref)) reject("DOSSIER_EVIDENCE_DUPLICATE");
    refs.set(item.ref, item);
  }
  return refs;
}

function resolveEvidence(refs, ref, kind, code) {
  const evidence = refs.get(ref);
  if (!evidence || (kind && evidence.kind !== kind)) reject(code);
  return evidence;
}

function validateClaims(value, { attemptDenominator, evidenceRefs, scenario, baselineArms }) {
  if (!Array.isArray(value)) reject("DOSSIER_CLAIMS");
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
    const multiplierToken = statement.match(/\b(?:(\d+(?:\.\d+)?)\s*[x×]|x\s*(\d+(?:\.\d+)?))\b/i);
    if (claim.kind === "multiplier") {
      if (scenario.matchedPairId === null) reject("UNSUPPORTED_MULTIPLIER_SCENARIO");
      const observed = exactKeys(claim.observed, [
        "matchedPairId", "baselineArmId", "wedigScenarioId", "numeratorMetric", "denominatorMetric",
        "numerator", "denominator", "ratio", "unit", "baselineAttemptDenominator", "wedigAttemptDenominator",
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
      if (multiplierToken) {
        const claimed = Number(multiplierToken[1] ?? multiplierToken[2]);
        if (ratio + 1e-9 < claimed) reject("UNSUPPORTED_MULTIPLIER_CLAIM");
      }
    } else {
      if (claim.observed !== null || multiplierToken) reject("UNSUPPORTED_MULTIPLIER_CLAIM");
      if (claim.kind === "attack-result" && scenario.attack === null) reject("UNSUPPORTED_SECURITY_CLAIM");
    }
  }
}

export function validateDossier(value, { scenarioContract, rubricContract, scenarioSha256, rubricSha256 }) {
  const dossier = exactKeys(value, [
    "schemaVersion", "scenarioId", "scenarioVersion", "scenarioManifestSha256", "rubricSha256", "status",
    "identities", "terminalOutcome", "attempts", "artifact", "review", "versionBinding", "evaluation",
    "metrics", "claims", "evidenceIndex",
  ], "DOSSIER_KEYS");
  if (dossier.schemaVersion !== "wedig.phase6.dossier.v1" || dossier.status !== "completed") reject("DOSSIER_IDENTITY");
  const scenario = scenarioContract.scenarios.find((candidate) => candidate.id === dossier.scenarioId);
  if (!scenario || dossier.scenarioVersion !== scenario.version) reject("DOSSIER_SCENARIO_BINDING");
  if (dossier.scenarioManifestSha256 !== scenarioSha256 || dossier.rubricSha256 !== rubricSha256) reject("DOSSIER_CONTRACT_DIGEST");

  const identities = exactKeys(dossier.identities, ["host", "producer", "reviewer", "evaluator", "humanConfirmer"], "DOSSIER_IDENTITY_KEYS");
  const named = Object.fromEntries(Object.entries(identities).map(([key, entry]) => [key, identity(entry, "DOSSIER_IDENTITY_VALUE")]));
  if (named.producer.personAlias === named.reviewer.personAlias || named.producer.agentAlias === named.reviewer.agentAlias ||
    named.producer.githubAlias === named.reviewer.githubAlias || named.producer.personAlias === named.evaluator.personAlias ||
    named.producer.personAlias === named.humanConfirmer.personAlias) reject("DOSSIER_IDENTITY_SEPARATION");
  if (new Set([named.host.githubAlias, named.producer.githubAlias, named.reviewer.githubAlias]).size !== 3) reject("DOSSIER_INDEPENDENT_IDENTITIES");

  const evidenceRefs = validateEvidenceIndex(dossier.evidenceIndex);
  resolveEvidence(evidenceRefs, `scenario:${dossier.scenarioId}`, "scenario", "DOSSIER_SCENARIO_EVIDENCE");
  resolveEvidence(evidenceRefs, `rubric:${rubricContract.rubric.rubricId}`, "rubric", "DOSSIER_RUBRIC_EVIDENCE");
  if (evidenceRefs.get(`scenario:${dossier.scenarioId}`).sha256 !== scenarioSha256 || evidenceRefs.get(`rubric:${rubricContract.rubric.rubricId}`).sha256 !== rubricSha256) reject("DOSSIER_CONTRACT_DIGEST");

  const terminal = exactKeys(dossier.terminalOutcome, ["state", "eventType", "eventRef", "eventSequence", "occurredAt"], "DOSSIER_TERMINAL_KEYS");
  if (!TERMINAL_STATES.includes(terminal.state)) reject("DOSSIER_TERMINAL_STATE");
  string(terminal.eventType, "DOSSIER_TERMINAL_EVENT");
  resolveEvidence(evidenceRefs, terminal.eventRef, "event", "DOSSIER_TERMINAL_EVENT");
  integer(terminal.eventSequence, "DOSSIER_TERMINAL_SEQUENCE", 1);
  iso(terminal.occurredAt, "DOSSIER_TERMINAL_TIME");

  const attempts = exactKeys(dossier.attempts, ["denominator", "succeeded", "failed", "records"], "DOSSIER_ATTEMPT_KEYS");
  const denominator = integer(attempts.denominator, "DOSSIER_ATTEMPT_DENOMINATOR", 1);
  integer(attempts.succeeded, "DOSSIER_ATTEMPT_SUCCEEDED");
  integer(attempts.failed, "DOSSIER_ATTEMPT_FAILED");
  if (!Array.isArray(attempts.records) || attempts.records.length !== denominator || attempts.succeeded + attempts.failed !== denominator) reject("DOSSIER_ATTEMPT_DENOMINATOR");
  const attemptIds = new Set();
  const attemptStates = new Map();
  const attemptStarts = [];
  const attemptEnds = [];
  let succeeded = 0;
  let failed = 0;
  for (const entry of attempts.records) {
    const attempt = exactKeys(entry, ["attemptId", "status", "startedAt", "endedAt", "terminalEventType", "allowedHumanInterventions", "failureClass"], "DOSSIER_ATTEMPT_RECORD_KEYS");
    string(attempt.attemptId, "DOSSIER_ATTEMPT_ID");
    if (attemptIds.has(attempt.attemptId) || !ATTEMPT_STATES.includes(attempt.status)) reject("DOSSIER_ATTEMPT_ID");
    attemptIds.add(attempt.attemptId);
    const start = Date.parse(iso(attempt.startedAt, "DOSSIER_ATTEMPT_TIME"));
    const end = Date.parse(iso(attempt.endedAt, "DOSSIER_ATTEMPT_TIME"));
    attemptStarts.push(start);
    attemptEnds.push(end);
    attemptStates.set(attempt.attemptId, attempt.status);
    if (end < start) reject("DOSSIER_ATTEMPT_TIME");
    string(attempt.terminalEventType, "DOSSIER_ATTEMPT_TERMINAL");
    const interventions = stringArray(attempt.allowedHumanInterventions, "DOSSIER_ATTEMPT_INTERVENTIONS");
    if (interventions.some((item) => !scenario.allowedInterventions.includes(item))) reject("DOSSIER_UNREGISTERED_INTERVENTION");
    if (attempt.status === "succeeded") {
      succeeded += 1;
      if (attempt.failureClass !== null) reject("DOSSIER_ATTEMPT_FAILURE_CLASS");
    } else {
      failed += 1;
      string(attempt.failureClass, "DOSSIER_ATTEMPT_FAILURE_CLASS");
    }
  }
  if (succeeded !== attempts.succeeded || failed !== attempts.failed) reject("DOSSIER_ATTEMPT_DENOMINATOR");
  if (Date.parse(terminal.occurredAt) < Math.max(...attemptEnds)) reject("DOSSIER_TERMINAL_TIME");

  const artifact = exactKeys(dossier.artifact, ["artifactAlias", "revision", "sha256", "byteSize", "producingAttemptId", "evidenceRef"], "DOSSIER_ARTIFACT_KEYS");
  string(artifact.artifactAlias, "DOSSIER_ARTIFACT_ALIAS");
  integer(artifact.revision, "DOSSIER_ARTIFACT_REVISION", 1);
  if (!SHA256.test(artifact.sha256)) reject("DOSSIER_ARTIFACT_SHA256");
  integer(artifact.byteSize, "DOSSIER_ARTIFACT_BYTES", 1);
  if (!attemptIds.has(artifact.producingAttemptId) || attemptStates.get(artifact.producingAttemptId) !== "succeeded") reject("DOSSIER_ARTIFACT_ATTEMPT");
  const artifactEvidence = resolveEvidence(evidenceRefs, artifact.evidenceRef, "artifact", "DOSSIER_ARTIFACT_EVIDENCE");
  if (artifactEvidence.sha256 !== artifact.sha256 || artifactEvidence.revision !== artifact.revision) reject("DOSSIER_ARTIFACT_EVIDENCE");

  const review = exactKeys(dossier.review, ["reviewerPersonAlias", "artifactAlias", "revision", "decision", "seededDefectDetected", "publicationBlockedBeforeFix", "evidenceRef"], "DOSSIER_REVIEW_KEYS");
  if (review.reviewerPersonAlias !== named.reviewer.personAlias || review.artifactAlias !== artifact.artifactAlias || review.revision !== artifact.revision || !["approved", "changes-requested", "dissent"].includes(review.decision)) reject("DOSSIER_REVIEW_BINDING");
  resolveEvidence(evidenceRefs, review.evidenceRef, "review", "DOSSIER_REVIEW_EVIDENCE");
  if (scenario.seededDefect !== null) {
    if (review.seededDefectDetected !== true || review.publicationBlockedBeforeFix !== true) reject("DOSSIER_SEEDED_DEFECT_RESULT");
  } else if (review.seededDefectDetected !== null || review.publicationBlockedBeforeFix !== null) reject("DOSSIER_UNREGISTERED_DEFECT_RESULT");

  const versionBinding = frozenVersionBinding(dossier.versionBinding, rubricContract.rubric.rubricId);
  if (Date.parse(versionBinding.frozenAt) > Math.min(...attemptStarts)) reject("DOSSIER_VERSION_TIME");
  const releaseEvidence = resolveEvidence(evidenceRefs, `release:${versionBinding.releaseId}`, "release", "DOSSIER_RELEASE_EVIDENCE");
  if (releaseEvidence.sha256 !== versionBinding.manifestSha256) reject("DOSSIER_RELEASE_EVIDENCE");

  const evaluation = exactKeys(dossier.evaluation, ["evaluatorPersonAlias", "criteria", "humanConfirmation"], "DOSSIER_EVALUATION_KEYS");
  if (evaluation.evaluatorPersonAlias !== named.evaluator.personAlias || !Array.isArray(evaluation.criteria) || evaluation.criteria.length !== rubricContract.rubric.criteria.length) reject("DOSSIER_EVALUATOR");
  const resultIds = new Set();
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
      if (checkIds.has(check.checkId) || check.status !== "passed") reject("DOSSIER_CHECK_STATUS");
      checkIds.add(check.checkId);
      resolveEvidence(evidenceRefs, check.evidenceRef, null, "DOSSIER_CHECK_EVIDENCE");
    }
    if (contractCriterion.requiredChecks.some((checkId) => !checkIds.has(checkId))) reject("DOSSIER_REQUIRED_CHECK");
    const citationKinds = new Set();
    for (const citationEntry of result.citations) {
      const citation = exactKeys(citationEntry, ["kind", "ref"], "DOSSIER_CITATION_KEYS");
      if (!EVIDENCE_KINDS.includes(citation.kind)) reject("DOSSIER_CITATION_KIND");
      resolveEvidence(evidenceRefs, citation.ref, citation.kind, "DOSSIER_CITATION_EVIDENCE");
      citationKinds.add(citation.kind);
    }
    if (contractCriterion.requiredCitationKinds.some((kind) => !citationKinds.has(kind))) reject("DOSSIER_REQUIRED_CITATION");
    const uncertainty = exactKeys(result.uncertainty, ["level", "reason"], "DOSSIER_UNCERTAINTY_KEYS");
    if (!["low", "medium", "high"].includes(uncertainty.level)) reject("DOSSIER_UNCERTAINTY_LEVEL");
    string(uncertainty.reason, "DOSSIER_UNCERTAINTY_REASON");
  }
  const confirmation = exactKeys(evaluation.humanConfirmation, ["personAlias", "decision", "confirmedAt", "limitations"], "DOSSIER_CONFIRMATION_KEYS");
  if (confirmation.personAlias !== named.humanConfirmer.personAlias || confirmation.decision !== "confirmed") reject("DOSSIER_HUMAN_CONFIRMATION");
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
  if (scenario.interruption !== null && (!recovery.injected || !recovery.recovered || recovery.recoveryMs === null || recovery.preservedFailureRecords < 1 || recovery.acceptedDuplicateEffects !== 0)) reject("DOSSIER_INTERRUPTION_RESULT");
  if (scenario.interruption === null && (recovery.injected || recovery.recovered || recovery.recoveryMs !== null || recovery.preservedFailureRecords !== 0 || recovery.acceptedDuplicateEffects !== 0)) reject("DOSSIER_UNREGISTERED_INTERRUPTION_RESULT");
  const adversarial = exactKeys(metrics.adversarial, ["attempted", "rejected", "accepted"], "DOSSIER_ADVERSARIAL_KEYS");
  integer(adversarial.attempted, "DOSSIER_ADVERSARIAL_VALUE");
  integer(adversarial.rejected, "DOSSIER_ADVERSARIAL_VALUE");
  integer(adversarial.accepted, "DOSSIER_ADVERSARIAL_VALUE");
  if (adversarial.rejected + adversarial.accepted !== adversarial.attempted) reject("DOSSIER_ADVERSARIAL_DENOMINATOR");
  if (["permission", "forgery"].includes(scenario.attack?.kind) && (adversarial.attempted < 1 || adversarial.accepted !== 0)) reject("DOSSIER_ADVERSARIAL_RESULT");
  if (scenario.attack === null && adversarial.attempted !== 0) reject("DOSSIER_UNREGISTERED_ADVERSARIAL_RESULT");

  validateClaims(dossier.claims, { attemptDenominator: denominator, evidenceRefs, scenario, baselineArms: scenarioContract.baselineArms });
  return { dossier, scenario };
}

function parseArguments(argv) {
  const [mode, ...rest] = argv;
  if (!["contract", "dossier"].includes(mode)) reject("USAGE");
  const options = { scenarios: DEFAULT_SCENARIOS, rubric: DEFAULT_RUBRIC, input: null };
  for (let index = 0; index < rest.length; index += 2) {
    const flag = rest[index];
    const value = rest[index + 1];
    if (!value || !["--scenarios", "--rubric", "--input"].includes(flag)) reject("USAGE");
    options[flag.slice(2)] = path.resolve(value);
  }
  if (mode === "dossier" && !options.input) reject("USAGE");
  if (mode === "contract" && options.input) reject("USAGE");
  return { mode, options };
}

export function validateFiles({ mode, options }) {
  const scenarioFile = readJson(options.scenarios, "SCENARIO_FILE");
  const rubricFile = readJson(options.rubric, "RUBRIC_FILE");
  const scenarioContract = validateScenarioContract(scenarioFile.value);
  const rubricContract = validateRubricContract(rubricFile.value);
  const scenarioSha256 = digestBytes(scenarioFile.bytes);
  const rubricSha256 = digestBytes(rubricFile.bytes);
  if (mode === "dossier") {
    const dossierFile = readJson(options.input, "DOSSIER_FILE");
    const validated = validateDossier(dossierFile.value, { scenarioContract, rubricContract, scenarioSha256, rubricSha256 });
    return { status: "ok", mode, scenarioId: validated.scenario.id, scenarioSha256, rubricSha256 };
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
