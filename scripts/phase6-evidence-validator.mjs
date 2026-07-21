import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from "node:fs";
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
  "issued-contract", "attempt-ledger", "baseline-metric", "wedig-metric", "injection",
];
const VERSION_KEYS = ["app", "connector", "node", "codex", "modelPolicy", "schema", "rubric"];
const RELEASE_KEYS = [
  "schemaVersion", "releaseId", "frozen", "createdAt", "frozenAt", "sourceCommit", "buildId", "versions", "compatibility",
];
const FREEZE_TRANSACTION_KEYS = [
  "schemaVersion", "status", "sourceCommit", "evidenceCommit", "releaseId", "candidateManifestSha256",
  "frozenManifestSha256", "beforeUatSha256", "afterUatSha256", "frozenAt", "proofBindingSha256",
  "settingsPathSha256", "settingsSha256", "nodeExecutableSha256", "ciEvidenceSha256", "ciReceiptSha256",
  "ciSelectorSha256", "taskProofBeforePathSha256", "taskProofBeforeSha256", "taskProofAfterPathSha256",
  "taskProofAfterSha256", "candidateReadinessPathSha256", "candidateReadinessSha256", "tracePathSha256",
  "traceSha256", "footage", "frozenReadiness",
];
const PHASE5_PROOF_KEYS = [
  "settingsPathSha256", "settingsSha256", "nodeExecutableSha256", "ciEvidenceSha256", "ciReceiptSha256",
  "ciSelectorSha256", "taskProofBeforePathSha256", "taskProofBeforeSha256", "taskProofAfterPathSha256",
  "taskProofAfterSha256", "candidateReadinessPathSha256", "candidateReadinessSha256", "tracePathSha256",
  "traceSha256", "footage",
];
const PHASE5_CHECK_KEYS = ["application", "database", "artifactStorage", "connectorCompatibility", "publicOrigin"];
const JUDGE_ACTIONS = ["open-site", "join-room", "connect-codex", "execute-task", "review-result", "inspect-evidence"];
const OUTPUT_ROLES = {
  "typical-edge": ["typical-edge-report"],
  adversarial: ["typical-edge-report", "adversarial-report"],
  baseline: ["typical-edge-report", "adversarial-report", "baseline-software", "baseline-game", "baseline-unreal", "matched-comparison-report"],
  final: ["typical-edge-report", "adversarial-report", "baseline-software", "baseline-game", "baseline-unreal", "matched-comparison-report", "phase6-final-report"],
  judge: [
    "typical-edge-report", "adversarial-report", "baseline-software", "baseline-game", "baseline-unreal", "matched-comparison-report",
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

function canonical(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function equal(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function sameFileIdentity(left, right) {
  return left.dev === right.dev && left.ino === right.ino && left.size === right.size && left.mtimeNs === right.mtimeNs;
}

function ancestorIdentities(file) {
  const values = [];
  let current = path.dirname(path.resolve(file));
  for (;;) {
    const stat = lstatSync(current, { bigint: true });
    values.push({ path: current, dev: stat.dev, ino: stat.ino, size: stat.size, mtimeNs: stat.mtimeNs, mode: stat.mode });
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return values;
}

function sameAncestorIdentities(left, right) {
  return left.length === right.length && left.every((entry, index) => {
    const other = right[index];
    return other && entry.path === other.path && entry.dev === other.dev && entry.ino === other.ino &&
      entry.size === other.size && entry.mtimeNs === other.mtimeNs && entry.mode === other.mode;
  });
}

export function readStableFile(file, code, afterOpen = null) {
  let descriptor;
  try {
    const beforeRealpath = realpathSync(file);
    const beforeAncestors = ancestorIdentities(file);
    const beforePath = lstatSync(file, { bigint: true });
    if (!beforePath.isFile() || beforePath.isSymbolicLink()) reject(code);
    descriptor = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    const before = fstatSync(descriptor, { bigint: true });
    if (!before.isFile() || !sameFileIdentity(beforePath, before)) reject(code);
    if (afterOpen) afterOpen();
    const bytes = readFileSync(descriptor);
    const after = fstatSync(descriptor, { bigint: true });
    const afterPath = lstatSync(file, { bigint: true });
    const afterRealpath = realpathSync(file);
    const afterAncestors = ancestorIdentities(file);
    if (beforeRealpath !== afterRealpath || !sameAncestorIdentities(beforeAncestors, afterAncestors) ||
      !sameFileIdentity(before, after) || !sameFileIdentity(after, afterPath) || BigInt(bytes.byteLength) !== after.size) reject(code);
    return bytes;
  } catch (cause) {
    if (cause instanceof EvidenceValidationError) throw cause;
    reject(code);
  } finally {
    if (descriptor !== undefined) {
      try { closeSync(descriptor); } catch { /* best-effort descriptor cleanup */ }
    }
  }
}

function readJson(file, code) {
  let bytes;
  let value;
  try {
    bytes = readStableFile(file, code);
    value = JSON.parse(bytes.toString("utf8"));
  } catch {
    reject(code);
  }
  return { bytes, value };
}

function repositoryRelative(file, code) {
  const relative = path.relative(REPOSITORY_ROOT, path.resolve(file)).replaceAll(path.sep, "/");
  if (!relative || relative.startsWith("../") || path.isAbsolute(relative) || relative.split("/").includes("..")) reject(code);
  return relative;
}

function gitCommit(value, code) {
  if (!COMMIT.test(value)) reject(code);
  try {
    execFileSync("git", ["cat-file", "-e", `${value}^{commit}`], { cwd: REPOSITORY_ROOT, stdio: "ignore" });
  } catch { reject(code); }
  return value;
}

function gitBlob(commit, file, code) {
  try {
    return Buffer.from(execFileSync("git", ["show", `${commit}:${file}`], {
      cwd: REPOSITORY_ROOT, maxBuffer: 4 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"],
    }));
  } catch { reject(code); }
}

function archivedReleaseCandidate(sourceCommit, evidenceCommit, gitPath, releaseManifest) {
  gitCommit(sourceCommit, "FREEZE_TRANSACTION_BINDING");
  gitCommit(evidenceCommit, "FREEZE_TRANSACTION_BINDING");
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", sourceCommit, evidenceCommit], { cwd: REPOSITORY_ROOT, stdio: "ignore" });
  } catch { reject("FREEZE_TRANSACTION_BINDING"); }
  if (typeof gitPath !== "string" || path.isAbsolute(gitPath) || gitPath.split(/[\\/]/).includes("..")) reject("FREEZE_CANDIDATE_GIT_PATH");
  const normalized = gitPath.replaceAll("\\", "/");
  const bytes = gitBlob(evidenceCommit, normalized, "FREEZE_TRANSACTION_BINDING");
  let candidate;
  try { candidate = exactKeys(JSON.parse(bytes.toString("utf8")), RELEASE_KEYS, "FREEZE_TRANSACTION_BINDING"); } catch { reject("FREEZE_TRANSACTION_BINDING"); }
  const stableKeys = RELEASE_KEYS.filter((key) => !["frozen", "frozenAt"].includes(key));
  if (candidate.frozen !== false || candidate.frozenAt !== null ||
    stableKeys.some((key) => !equal(candidate[key], releaseManifest[key]))) reject("FREEZE_TRANSACTION_BINDING");
  return { bytes, candidate };
}

function normalizedPathSha256(file) {
  const canonicalPath = realpathSync(file);
  return digestBytes(process.platform === "win32" ? canonicalPath.toLowerCase() : canonicalPath);
}

function boundProofFile(file, pathSha256, sha256, code) {
  const bytes = readStableFile(file, code);
  if (normalizedPathSha256(file) !== pathSha256 || digestBytes(bytes) !== sha256) reject(code);
  return bytes;
}

function validatePhase5TaskProof(value, transaction, releaseFile, settings, code) {
  const proof = exactKeys(value, [
    "schemaVersion", "observedAt", "releaseId", "buildId", "settingsSha256", "taskIdentitySha256",
    "serverNodeVersion", "nodeExecutableSha256", "taskXmlSha256", "actionSha256", "bootSessionId",
    "lastBootAt", "lastRunAt", "lastTaskResult", "status",
  ], code);
  if (proof.schemaVersion !== 1 || proof.releaseId !== transaction.releaseId || proof.buildId !== releaseFile.manifest.buildId ||
    proof.settingsSha256 !== transaction.settingsSha256 || proof.nodeExecutableSha256 !== transaction.nodeExecutableSha256 ||
    proof.serverNodeVersion !== `v${releaseFile.manifest.versions.node}` || proof.status !== "exact" || proof.lastTaskResult !== 0 ||
    !iso(proof.observedAt, code) || !iso(proof.lastBootAt, code) || !iso(proof.lastRunAt, code) ||
    ["taskIdentitySha256", "taskXmlSha256", "actionSha256", "bootSessionId"].some((key) => !SHA256.test(proof[key])) ||
    settings.nodeExecutableSha256 !== proof.nodeExecutableSha256) reject(code);
  return proof;
}

function validatePhase5Readiness(value, transaction, mode, code) {
  const readiness = exactKeys(value, ["schemaVersion", "releaseId", "observedAt", "mode", "ready", "rows"], code);
  if (readiness.schemaVersion !== 1 || readiness.releaseId !== transaction.releaseId || readiness.mode !== mode || readiness.ready !== true ||
    !iso(readiness.observedAt, code) || !Array.isArray(readiness.rows) || readiness.rows.length !== PHASE5_CHECK_KEYS.length ||
    PHASE5_CHECK_KEYS.some((key) => !readiness.rows.some((row) => equal(row, { key, state: "ready" })))) reject(code);
}

function validatePhase5Ci(bytes, transaction, releaseFile) {
  let ci;
  try { ci = exactKeys(JSON.parse(bytes.toString("utf8")), [
    "schemaVersion", "artifactName", "workflowPath", "eventName", "branch", "headSha", "runId", "runAttempt",
    "conclusion", "runner", "nodeVersion", "nodeExecutableSha256", "steps", "completedAt", "repository", "artifactId",
    "artifactExpiresAt", "ciReceiptSha256",
  ], "FREEZE_CI_EVIDENCE"); } catch { reject("FREEZE_CI_EVIDENCE"); }
  const { repository, artifactId, artifactExpiresAt, ciReceiptSha256, ...receipt } = ci;
  if (ci.schemaVersion !== 1 || ci.artifactName !== "phase5-node22-evidence" || ci.workflowPath !== ".github/workflows/ci.yml" ||
    ci.eventName !== "push" || ci.conclusion !== "success" || ci.headSha !== transaction.sourceCommit ||
    ci.nodeVersion !== `v${releaseFile.manifest.versions.node}` || ci.nodeExecutableSha256 !== transaction.nodeExecutableSha256 ||
    !Number.isSafeInteger(ci.runId) || ci.runId < 1 || !Number.isSafeInteger(ci.runAttempt) || ci.runAttempt < 1 ||
    !Number.isSafeInteger(artifactId) || artifactId < 1 || !iso(ci.completedAt, "FREEZE_CI_EVIDENCE") ||
    !iso(artifactExpiresAt, "FREEZE_CI_EVIDENCE") || !SHA256.test(ciReceiptSha256) ||
    ciReceiptSha256 !== digestBytes(canonical(receipt)) || ciReceiptSha256 !== transaction.ciReceiptSha256 ||
    digestBytes(canonical(ci)) !== transaction.ciEvidenceSha256) reject("FREEZE_CI_EVIDENCE");
  const selector = { repository, runId: ci.runId, runAttempt: ci.runAttempt, artifactId, headSha: ci.headSha, artifactExpiresAt, nodeExecutableSha256: ci.nodeExecutableSha256 };
  if (digestBytes(canonical(selector)) !== transaction.ciSelectorSha256) reject("FREEZE_CI_SELECTOR");
  return ci;
}

function validateFreezeTransaction(transactionFile, releaseFile, options) {
  const transactionJson = readJson(transactionFile, "FREEZE_TRANSACTION_FILE");
  const transaction = exactKeys(transactionJson.value, FREEZE_TRANSACTION_KEYS, "FREEZE_TRANSACTION_KEYS");
  if (transaction.schemaVersion !== 1 || transaction.status !== "published" || !COMMIT.test(transaction.sourceCommit) ||
    !COMMIT.test(transaction.evidenceCommit) || string(transaction.releaseId, "FREEZE_TRANSACTION_BINDING") !== releaseFile.manifest.releaseId ||
    ["candidateManifestSha256", "frozenManifestSha256", "beforeUatSha256", "afterUatSha256"].some((key) => !SHA256.test(transaction[key])) ||
    iso(transaction.frozenAt, "FREEZE_TRANSACTION_BINDING") !== releaseFile.manifest.frozenAt ||
    transaction.sourceCommit !== releaseFile.manifest.sourceCommit || transaction.frozenManifestSha256 !== releaseFile.sha256) {
    reject("FREEZE_TRANSACTION_BINDING");
  }
  if (PHASE5_PROOF_KEYS.filter((key) => key !== "footage").some((key) => !SHA256.test(transaction[key])) ||
    !Array.isArray(transaction.footage) || transaction.footage.length < 1 || transaction.frozenReadiness === null) reject("FREEZE_TRANSACTION_KEYS");
  const archived = archivedReleaseCandidate(transaction.sourceCommit, transaction.evidenceCommit, options.candidateGitPath, releaseFile.manifest);
  if (digestBytes(archived.bytes) !== transaction.candidateManifestSha256) reject("FREEZE_TRANSACTION_BINDING");

  const candidateBytes = readStableFile(options.stagedCandidate, "FREEZE_STAGED_BYTES");
  const candidateDigest = readStableFile(options.stagedCandidateDigest, "FREEZE_STAGED_BYTES").toString("utf8");
  const frozenBytes = readStableFile(options.stagedFrozen, "FREEZE_STAGED_BYTES");
  const frozenDigest = readStableFile(options.stagedFrozenDigest, "FREEZE_STAGED_BYTES").toString("utf8");
  const externalUat = readStableFile(options.externalUat, "FREEZE_UAT_BYTES");
  const stagedUat = readStableFile(options.stagedUat, "FREEZE_UAT_BYTES");
  if (!/^[a-f0-9]{64}\r?\n?$/.test(candidateDigest) || !/^[a-f0-9]{64}\r?\n?$/.test(frozenDigest) ||
    !candidateBytes.equals(archived.bytes) || candidateDigest.trim() !== transaction.candidateManifestSha256 ||
    digestBytes(candidateBytes) !== candidateDigest.trim() || !frozenBytes.equals(releaseFile.bytes) ||
    frozenDigest.trim() !== transaction.frozenManifestSha256 || digestBytes(frozenBytes) !== frozenDigest.trim() ||
    !externalUat.equals(stagedUat) || digestBytes(externalUat) !== transaction.afterUatSha256) reject("FREEZE_STAGED_BYTES");

  const settingsBytes = boundProofFile(options.settings, transaction.settingsPathSha256, transaction.settingsSha256, "FREEZE_SETTINGS");
  let settings;
  try { settings = exactKeys(JSON.parse(settingsBytes.toString("utf8")), [
    "projectRoot", "outputDir", "port", "databasePath", "artifactRoot", "skipOAuthCheck", "startupTimeoutSeconds",
    "expectedBuildId", "expectedSchemaVersion", "localOrigin", "publicOrigin", "nodeExecutableSha256", "server", "tunnel",
  ], "FREEZE_SETTINGS"); } catch { reject("FREEZE_SETTINGS"); }
  if (settings.nodeExecutableSha256 !== transaction.nodeExecutableSha256 || releaseFile.manifest.versions.node !== "22.23.1") reject("FREEZE_NODE_BINDING");
  const ciBytes = readStableFile(options.ciEvidence, "FREEZE_CI_EVIDENCE");
  validatePhase5Ci(ciBytes, transaction, releaseFile);
  const beforeBytes = boundProofFile(options.taskProofBefore, transaction.taskProofBeforePathSha256, transaction.taskProofBeforeSha256, "FREEZE_TASK_PROOF");
  const afterBytes = boundProofFile(options.taskProofAfter, transaction.taskProofAfterPathSha256, transaction.taskProofAfterSha256, "FREEZE_TASK_PROOF");
  const before = validatePhase5TaskProof(JSON.parse(beforeBytes.toString("utf8")), transaction, releaseFile, settings, "FREEZE_TASK_PROOF");
  const after = validatePhase5TaskProof(JSON.parse(afterBytes.toString("utf8")), transaction, releaseFile, settings, "FREEZE_TASK_PROOF");
  if (before.taskIdentitySha256 !== after.taskIdentitySha256 || before.taskXmlSha256 !== after.taskXmlSha256 || before.actionSha256 !== after.actionSha256 || before.bootSessionId === after.bootSessionId) reject("FREEZE_TASK_PROOF");
  const readinessBytes = boundProofFile(options.candidateReadiness, transaction.candidateReadinessPathSha256, transaction.candidateReadinessSha256, "FREEZE_CANDIDATE_READINESS");
  validatePhase5Readiness(JSON.parse(readinessBytes.toString("utf8")), transaction, "candidate", "FREEZE_CANDIDATE_READINESS");
  boundProofFile(options.trace, transaction.tracePathSha256, transaction.traceSha256, "FREEZE_TRACE");
  const footage = options.footage.map((entry) => {
    const separator = entry.indexOf("=");
    if (separator < 1) reject("FREEZE_FOOTAGE");
    const alias = entry.slice(0, separator), file = entry.slice(separator + 1);
    if (!/^[a-z0-9][a-z0-9-]{2,40}$/.test(alias)) reject("FREEZE_FOOTAGE");
    const expected = transaction.footage.find((item) => item.alias === alias);
    if (!expected || !exactKeys(expected, ["alias", "pathSha256", "sha256"], "FREEZE_FOOTAGE")) reject("FREEZE_FOOTAGE");
    boundProofFile(file, expected.pathSha256, expected.sha256, "FREEZE_FOOTAGE");
    return expected;
  }).sort((left, right) => left.alias.localeCompare(right.alias, "en"));
  if (!equal(footage, transaction.footage) || new Set(footage.map((entry) => entry.alias)).size !== footage.length) reject("FREEZE_FOOTAGE");
  const binding = Object.fromEntries(PHASE5_PROOF_KEYS.map((key) => [key, transaction[key]]));
  if (digestBytes(canonical(binding)) !== transaction.proofBindingSha256) reject("FREEZE_PROOF_BINDING");
  const frozenReadiness = exactKeys(transaction.frozenReadiness, ["pathSha256", "sha256", "settingsSha256", "nodeExecutableSha256", "collectedAt"], "FREEZE_READINESS");
  if (frozenReadiness.settingsSha256 !== transaction.settingsSha256 || frozenReadiness.nodeExecutableSha256 !== transaction.nodeExecutableSha256 || !iso(frozenReadiness.collectedAt, "FREEZE_READINESS")) reject("FREEZE_READINESS");
  const frozenReadinessBytes = boundProofFile(options.frozenReadiness, frozenReadiness.pathSha256, frozenReadiness.sha256, "FREEZE_READINESS");
  let readiness;
  try { readiness = exactKeys(JSON.parse(frozenReadinessBytes.toString("utf8")), ["schemaVersion", "releaseId", "observedAt", "checks"], "FREEZE_READINESS"); } catch { reject("FREEZE_READINESS"); }
  if (readiness.schemaVersion !== 1 || readiness.releaseId !== transaction.releaseId || readiness.observedAt !== frozenReadiness.collectedAt ||
    !equal(Object.keys(readiness.checks).sort(), [...PHASE5_CHECK_KEYS].sort()) || PHASE5_CHECK_KEYS.some((key) => !equal(readiness.checks[key], { state: "ready" }))) reject("FREEZE_READINESS");
  return { transaction, archivedCandidate: archived.candidate, transactionBytes: transactionJson.bytes };
}

function validateReleaseFiles(manifestFile, digestFile, transactionFile, options) {
  if (path.resolve(digestFile) !== `${path.resolve(manifestFile)}.sha256`) reject("RELEASE_DIGEST_PATH");
  const releaseFile = readJson(manifestFile, "RELEASE_MANIFEST");
  let detached;
  try {
    detached = readStableFile(digestFile, "RELEASE_DIGEST").toString("utf8");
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
  const proof = { ...releaseFile, manifest, sha256 };
  return { ...proof, ...validateFreezeTransaction(transactionFile, proof, options) };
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
      binding.evidenceCommit !== releaseProof.transaction.evidenceCommit || !equal(binding.versions, releaseProof.manifest.versions)) {
      reject("ISSUED_RELEASE_BINDING");
    }
  }
  return binding;
}

export function validateIssuedContract(value, { draftContract, draftSha256, rubricId, releaseProof }) {
  const issued = exactKeys(value, [
    "schemaVersion", "manifestId", "status", "createdAt", "draftSha256", "binding", "attemptRegistry", "baselineAttemptRegistry", "distribution", "baselineArms", "scenarios",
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
  if (!Array.isArray(issued.baselineAttemptRegistry) || issued.baselineAttemptRegistry.length !== issued.baselineArms.length) reject("ISSUED_BASELINE_ATTEMPT_REGISTRY");
  const baselineAttemptRegistry = new Map();
  for (const [index, value] of issued.baselineAttemptRegistry.entries()) {
    const entry = exactKeys(value, ["baselineArmId", "expectedAttemptIds"], "ISSUED_BASELINE_ATTEMPT_REGISTRY");
    if (entry.baselineArmId !== issued.baselineArms[index].id || baselineAttemptRegistry.has(entry.baselineArmId)) reject("ISSUED_BASELINE_ATTEMPT_REGISTRY");
    const attemptIds = stringArray(entry.expectedAttemptIds, "ISSUED_BASELINE_ATTEMPT_REGISTRY", { nonempty: true });
    if (attemptIds.some((attemptId) => registeredAttemptIds.has(attemptId))) reject("ISSUED_BASELINE_ATTEMPT_REGISTRY");
    attemptIds.forEach((attemptId) => registeredAttemptIds.add(attemptId));
    baselineAttemptRegistry.set(entry.baselineArmId, attemptIds);
  }
  return { manifest: issued, scenarios: issued.scenarios, baselineArms: issued.baselineArms, attemptRegistry, baselineAttemptRegistry };
}

function validateIssuedAnchor(inputFile, issuedCommit) {
  gitCommit(issuedCommit, "ISSUED_COMMIT_ANCHOR");
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", issuedCommit, "HEAD"], { cwd: REPOSITORY_ROOT, stdio: "ignore" });
  } catch { reject("ISSUED_COMMIT_ANCESTOR"); }
  const input = readJson(inputFile, "ISSUED_FILE");
  let archiveFile = path.resolve(inputFile);
  let archive = input;
  let declaredSha256;
  if (input.value?.schemaVersion === "wedig.phase6.issued-pointer.v1") {
    const pointer = exactKeys(input.value, ["schemaVersion", "sha256", "archive"], "ISSUED_POINTER");
    if (!SHA256.test(pointer.sha256) || pointer.archive !== `${pointer.sha256}.json` || path.basename(inputFile) !== "current.json") reject("ISSUED_POINTER");
    archiveFile = path.join(path.dirname(inputFile), pointer.archive);
    archive = readJson(archiveFile, "ISSUED_FILE");
    declaredSha256 = pointer.sha256;
  }
  const archiveSha256 = digestBytes(archive.bytes);
  if (path.basename(archiveFile) !== `${archiveSha256}.json` || (declaredSha256 && declaredSha256 !== archiveSha256)) reject("ISSUED_ARCHIVE_PATH");
  const pointerFile = path.join(path.dirname(archiveFile), "current.json");
  const pointer = readJson(pointerFile, "ISSUED_POINTER");
  const pointerValue = exactKeys(pointer.value, ["schemaVersion", "sha256", "archive"], "ISSUED_POINTER");
  if (pointerValue.schemaVersion !== "wedig.phase6.issued-pointer.v1" || pointerValue.sha256 !== archiveSha256 || pointerValue.archive !== path.basename(archiveFile)) reject("ISSUED_POINTER");
  const archivePath = repositoryRelative(archiveFile, "ISSUED_ARCHIVE_PATH");
  const pointerPath = repositoryRelative(pointerFile, "ISSUED_POINTER");
  if (!gitBlob(issuedCommit, archivePath, "ISSUED_COMMIT_BLOB").equals(archive.bytes) ||
    !gitBlob(issuedCommit, pointerPath, "ISSUED_COMMIT_BLOB").equals(pointer.bytes)) reject("ISSUED_COMMIT_BLOB");
  let commitTime;
  try {
    commitTime = execFileSync("git", ["show", "-s", "--format=%cI", issuedCommit], { cwd: REPOSITORY_ROOT, encoding: "utf8" }).trim();
  } catch { reject("ISSUED_COMMIT_ANCHOR"); }
  return { ...archive, archiveFile, archiveSha256, issuedCommit, commitTime };
}

function validateIssuedCommitTime(anchor, issuedContract) {
  const issuedAt = issuedContract.manifest.binding.issuedAt;
  if (Number.isNaN(Date.parse(anchor.commitTime)) || Date.parse(anchor.commitTime) > Date.parse(issuedAt)) reject("ISSUED_COMMIT_TIME");
  for (const commit of [issuedContract.manifest.binding.sourceCommit, issuedContract.manifest.binding.evidenceCommit]) {
    try { execFileSync("git", ["merge-base", "--is-ancestor", commit, anchor.issuedCommit], { cwd: REPOSITORY_ROOT, stdio: "ignore" }); }
    catch { reject("ISSUED_COMMIT_ANCESTOR"); }
  }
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
  if (path.isAbsolute(declared) || declared.split(/[\\/]/).includes("..")) reject("DOSSIER_EVIDENCE_SOURCE");
  const resolved = path.resolve(REPOSITORY_ROOT, declared);
  let canonical;
  try {
    canonical = realpathSync(resolved);
  } catch {
    reject("DOSSIER_EVIDENCE_SOURCE");
  }
  const root = `${realpathSync(REPOSITORY_ROOT)}${path.sep}`;
  if (!canonical.startsWith(root) || /(?:^|[\\/])(?:\.git|\.data|node_modules)(?:[\\/]|$)/i.test(canonical)) reject("DOSSIER_EVIDENCE_SOURCE");
  return readStableFile(canonical, "DOSSIER_EVIDENCE_SOURCE");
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
  if (/phase6-private-canary|(?:private|secret)[-_ ]?canary|authorization\s*[:=]\s*bearer\s+\S+|\bbearer\s+[a-z0-9._~+/-]{12,}|\bsk-(?:proj-)?[a-z0-9_-]{12,}|\b(?:github_pat_|gh[op]_)[a-z0-9_]{12,}|\b(?:oca|ocl|oas|ocu|oc)_[a-z0-9_-]{24,}\b|\bwedig_(?:room|account|agent)_(?:token|capability|credential)_[a-z0-9_-]{12,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i.test(text)) {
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

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

function validateBaselineMultiplierEvidence(observed, evidenceRefs, context) {
  if (observed.numeratorMetric !== "elapsedMs" || observed.denominatorMetric !== "elapsedMs" || observed.unit !== "milliseconds") {
    reject("UNSUPPORTED_MULTIPLIER_LEDGER");
  }
  const baselineMetric = evidenceJson(resolveEvidence(
    evidenceRefs, observed.baselineEvidenceRef, "baseline-metric", "UNSUPPORTED_MULTIPLIER_LEDGER",
  ), "UNSUPPORTED_MULTIPLIER_LEDGER");
  const metric = exactKeys(baselineMetric, [
    "schemaVersion", "issuedContractSha256", "releaseManifestSha256", "rubricSha256", "baselineArmSha256",
    "matchedPairId", "armId", "metric", "unit", "value", "attemptDenominator", "attemptLedgerRef", "attemptLedgerSha256",
  ], "UNSUPPORTED_MULTIPLIER_LEDGER");
  const baselineArm = context.issuedContract.baselineArms.find((arm) => arm.id === observed.baselineArmId);
  const baselineArmSha256 = baselineArm ? digestBytes(canonical(baselineArm)) : null;
  if (metric.schemaVersion !== "wedig.phase6.baseline-metric.v1" || metric.matchedPairId !== observed.matchedPairId ||
    metric.armId !== observed.baselineArmId || metric.metric !== "elapsedMs" || metric.unit !== "milliseconds" ||
    metric.issuedContractSha256 !== context.issuedSha256 || metric.releaseManifestSha256 !== context.releaseProof.sha256 ||
    metric.rubricSha256 !== context.rubricSha256 || metric.baselineArmSha256 !== baselineArmSha256 || !SHA256.test(metric.attemptLedgerSha256)) {
    reject("UNSUPPORTED_MULTIPLIER_LEDGER");
  }
  const ledgerEvidence = resolveEvidence(
    evidenceRefs, metric.attemptLedgerRef, "attempt-ledger", "UNSUPPORTED_MULTIPLIER_LEDGER",
  );
  const ledger = evidenceJson(ledgerEvidence, "UNSUPPORTED_MULTIPLIER_LEDGER");
  const attempts = exactKeys(ledger, [
    "schemaVersion", "issuedContractSha256", "releaseManifestSha256", "rubricSha256", "baselineArmSha256",
    "baselineArmId", "matchedPairId", "pairedScenarioId", "identities", "registeredAttemptIds", "registeredDenominator", "records", "headDigest",
  ], "UNSUPPORTED_MULTIPLIER_LEDGER");
  const baselineIdentities = exactKeys(attempts.identities, ["producer", "reviewer"], "UNSUPPORTED_MULTIPLIER_LEDGER");
  const baselineProducer = identity(baselineIdentities.producer, "UNSUPPORTED_MULTIPLIER_LEDGER");
  const baselineReviewer = identity(baselineIdentities.reviewer, "UNSUPPORTED_MULTIPLIER_LEDGER");
  for (const axis of ["personAlias", "githubAlias", "agentAlias"]) {
    if (baselineProducer[axis] === baselineReviewer[axis]) reject("UNSUPPORTED_MULTIPLIER_LEDGER");
  }
  const preregistered = context.issuedContract.baselineAttemptRegistry.get(observed.baselineArmId);
  if (attempts.schemaVersion !== "wedig.phase6.baseline-attempt-ledger.v1" || attempts.baselineArmId !== observed.baselineArmId ||
    attempts.matchedPairId !== observed.matchedPairId || !Array.isArray(attempts.records) || attempts.records.length === 0 ||
    attempts.pairedScenarioId !== context.scenario.id || attempts.issuedContractSha256 !== context.issuedSha256 ||
    attempts.releaseManifestSha256 !== context.releaseProof.sha256 || attempts.rubricSha256 !== context.rubricSha256 ||
    attempts.baselineArmSha256 !== baselineArmSha256 || !equal(attempts.registeredAttemptIds, preregistered) ||
    attempts.registeredDenominator !== attempts.records.length || attempts.registeredDenominator !== preregistered?.length ||
    ledgerEvidence.sha256 !== metric.attemptLedgerSha256) reject("UNSUPPORTED_MULTIPLIER_LEDGER");
  const ids = new Set();
  let previousDigest = "0".repeat(64);
  const elapsed = attempts.records.map((value, index) => {
    const record = exactKeys(value, [
      "sequence", "attemptId", "status", "elapsedMs", "manualHandoffs", "independentReviews",
      "handoffEvidenceRef", "reviewEvidenceRef", "previousDigest", "recordDigest",
    ], "UNSUPPORTED_MULTIPLIER_LEDGER");
    string(record.attemptId, "UNSUPPORTED_MULTIPLIER_LEDGER");
    if (ids.has(record.attemptId) || record.attemptId !== preregistered[index] || record.sequence !== index + 1 ||
      !ATTEMPT_STATES.includes(record.status) || record.previousDigest !== previousDigest || !SHA256.test(record.recordDigest)) reject("UNSUPPORTED_MULTIPLIER_LEDGER");
    const digestable = { ...record };
    delete digestable.recordDigest;
    if (record.recordDigest !== digestBytes(canonical(digestable))) reject("UNSUPPORTED_MULTIPLIER_LEDGER");
    const handoff = evidenceJson(resolveEvidence(evidenceRefs, record.handoffEvidenceRef, "task", "UNSUPPORTED_MULTIPLIER_LEDGER"), "UNSUPPORTED_MULTIPLIER_LEDGER");
    const handoffProof = exactKeys(handoff, ["attemptId", "producerPersonAlias", "manualHandoffs", "events"], "UNSUPPORTED_MULTIPLIER_LEDGER");
    const review = evidenceJson(resolveEvidence(evidenceRefs, record.reviewEvidenceRef, "review", "UNSUPPORTED_MULTIPLIER_LEDGER"), "UNSUPPORTED_MULTIPLIER_LEDGER");
    const reviewProof = exactKeys(review, ["attemptId", "independentReviews", "reviewerPersonAliases"], "UNSUPPORTED_MULTIPLIER_LEDGER");
    if (handoffProof.attemptId !== record.attemptId || handoffProof.producerPersonAlias !== baselineProducer.personAlias || handoffProof.manualHandoffs !== record.manualHandoffs ||
      !Array.isArray(handoffProof.events) || handoffProof.events.length !== record.manualHandoffs ||
      reviewProof.attemptId !== record.attemptId || reviewProof.independentReviews !== record.independentReviews ||
      !Array.isArray(reviewProof.reviewerPersonAliases) || reviewProof.reviewerPersonAliases.length !== record.independentReviews ||
      !reviewProof.reviewerPersonAliases.includes(baselineReviewer.personAlias) || reviewProof.reviewerPersonAliases.includes(baselineProducer.personAlias) ||
      record.manualHandoffs < 1 || record.independentReviews < 1) reject("UNSUPPORTED_MULTIPLIER_LEDGER");
    ids.add(record.attemptId);
    previousDigest = record.recordDigest;
    return integer(record.elapsedMs, "UNSUPPORTED_MULTIPLIER_LEDGER", 1);
  });
  const observedMedian = median(elapsed);
  if (attempts.headDigest !== previousDigest) reject("UNSUPPORTED_MULTIPLIER_LEDGER");
  if (metric.attemptDenominator !== attempts.records.length || metric.value !== observedMedian ||
    observed.baselineAttemptDenominator !== attempts.records.length || observed.numerator !== observedMedian) {
    reject("UNSUPPORTED_MULTIPLIER_LEDGER");
  }
  return { metric, attempts, baselineIdentities };
}

function validateClaims(value, { attemptDenominator, evidenceRefs, scenario, baselineArms, claimStatus, metrics, terminal, issuedContract, issuedSha256, releaseProof, rubricSha256 }) {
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
      validateBaselineMultiplierEvidence(observed, evidenceRefs, { issuedContract, issuedSha256, releaseProof, rubricSha256, scenario });
      if (Math.abs(ratio - numerator / denominator) > 1e-9 || observed.wedigAttemptDenominator !== attemptDenominator ||
        observed.denominator !== metrics.elapsedMs || observed.wedigEvidenceRef !== terminal.eventRef) reject("UNSUPPORTED_MULTIPLIER_EVIDENCE");
      resolveEvidence(evidenceRefs, observed.wedigEvidenceRef, "event", "UNSUPPORTED_MULTIPLIER_EVIDENCE");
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

export function validateDossier(value, { scenarioContract, rubricContract, scenarioSha256, rubricSha256, issuedContract, issuedSha256, issuedBytes, releaseProof }) {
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
  const issuedEvidence = resolveEvidence(evidenceRefs, `issued:${issuedSha256}`, "issued-contract", "DOSSIER_ISSUED_EVIDENCE");
  if (issuedEvidence.sha256 !== issuedSha256 || !issuedEvidence.bytes.equals(issuedBytes)) reject("DOSSIER_ISSUED_EVIDENCE");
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
  if (Date.parse(versionBinding.issuedAt) > Math.min(...attemptStarts)) reject("DOSSIER_ISSUED_TIME");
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
  const ledgerElapsedMs = Math.max(...attemptEnds) - Math.min(...attemptStarts);
  if (integer(metrics.elapsedMs, "DOSSIER_ELAPSED", 1) !== ledgerElapsedMs) reject("DOSSIER_ELAPSED_LEDGER");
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
    metrics, terminal, issuedContract, issuedSha256, releaseProof, rubricSha256,
  });
  if ([...evidenceRefs.values()].some((entry) => !entry.used)) reject("DOSSIER_EVIDENCE_ORPHAN");
  return { dossier, scenario };
}

function outputFileDescriptor(value, code = "OUTPUT_PAYLOAD_REFERENCE") {
  const descriptor = exactKeys(value, ["path", "sha256", "byteSize"], code);
  string(descriptor.path, code);
  if (!SHA256.test(descriptor.sha256)) reject(code);
  integer(descriptor.byteSize, code, 1);
  const bytes = localEvidenceBytes({ type: "local", path: descriptor.path });
  if (bytes.byteLength !== descriptor.byteSize || digestBytes(bytes) !== descriptor.sha256) reject(code);
  rejectPrivateEvidence(bytes);
  return { descriptor, bytes };
}

function outputDossierDescriptor(value, context) {
  const descriptor = exactKeys(value, ["scenarioId", "path", "sha256", "byteSize", "claimStatus", "attemptDenominator"], "OUTPUT_PAYLOAD_REFERENCE");
  string(descriptor.scenarioId, "OUTPUT_PAYLOAD_REFERENCE");
  if (!["approved", "observed-failure"].includes(descriptor.claimStatus)) reject("OUTPUT_PAYLOAD_REFERENCE");
  integer(descriptor.attemptDenominator, "OUTPUT_PAYLOAD_REFERENCE", 1);
  const source = outputFileDescriptor({ path: descriptor.path, sha256: descriptor.sha256, byteSize: descriptor.byteSize });
  let dossier;
  try {
    dossier = object(JSON.parse(source.bytes.toString("utf8")), "OUTPUT_DOSSIER_INVALID");
    validateDossier(dossier, context);
  } catch { reject("OUTPUT_DOSSIER_INVALID"); }
  if (dossier.schemaVersion !== "wedig.phase6.dossier.v1" || dossier.scenarioId !== descriptor.scenarioId ||
    dossier.claimStatus !== descriptor.claimStatus || dossier.attempts?.denominator !== descriptor.attemptDenominator) reject("OUTPUT_PAYLOAD_REFERENCE");
  return descriptor;
}

function validateDossierReportPayload(payload, role, expectedCount, context) {
  const report = exactKeys(payload, ["reportId", "dossierCount", "dossiers"], "OUTPUT_PAYLOAD_SCHEMA");
  string(report.reportId, "OUTPUT_PAYLOAD_SCHEMA");
  if (report.dossierCount !== expectedCount || !Array.isArray(report.dossiers) || report.dossiers.length !== expectedCount) reject("OUTPUT_PAYLOAD_SCHEMA");
  const dossiers = report.dossiers.map((entry) => outputDossierDescriptor(entry, context));
  if (new Set(dossiers.map((entry) => entry.scenarioId)).size !== expectedCount || !report.reportId.includes(role.replace("-report", ""))) {
    reject("OUTPUT_PAYLOAD_SCHEMA");
  }
  const expected = context.issuedContract.scenarios
    .filter((scenario) => role === "adversarial-report" ? scenario.category === "adversarial" : scenario.category !== "adversarial")
    .map((scenario) => scenario.id).sort();
  if (!equal(dossiers.map((entry) => entry.scenarioId).sort(), expected)) reject("OUTPUT_REQUIRED_SCENARIO_SET");
}

function validateBaselineOutputPayload(payload, role, context) {
  const expected = {
    "baseline-software": ["BASE-SW-MANUAL", "PAIR-SOFTWARE-01"],
    "baseline-game": ["BASE-GAME-MANUAL", "PAIR-GAME-01"],
    "baseline-unreal": ["BASE-UNREAL-MANUAL", "PAIR-UNREAL-01"],
  }[role];
  const baselineCandidate = object(payload, "OUTPUT_PAYLOAD_SCHEMA");
  if (!Object.hasOwn(baselineCandidate, "identities")) reject("OUTPUT_BASELINE_IDENTITY");
  const baseline = exactKeys(baselineCandidate, ["baselineArmId", "matchedPairId", "identities", "metricRef", "evidenceIndex"], "OUTPUT_PAYLOAD_SCHEMA");
  const declaredIdentities = exactKeys(baseline.identities, ["producer", "reviewer"], "OUTPUT_BASELINE_IDENTITY");
  const declaredProducer = identity(declaredIdentities.producer, "OUTPUT_BASELINE_IDENTITY");
  const declaredReviewer = identity(declaredIdentities.reviewer, "OUTPUT_BASELINE_IDENTITY");
  for (const axis of ["personAlias", "githubAlias", "agentAlias"]) {
    if (declaredProducer[axis] === declaredReviewer[axis]) reject("OUTPUT_BASELINE_IDENTITY");
  }
  if (baseline.baselineArmId !== expected[0] || baseline.matchedPairId !== expected[1]) reject("OUTPUT_PAYLOAD_SCHEMA");
  string(baseline.metricRef, "OUTPUT_PAYLOAD_SCHEMA");
  if (!Array.isArray(baseline.evidenceIndex) || baseline.evidenceIndex.length < 4) reject("OUTPUT_PAYLOAD_SCHEMA");
  const evidenceRefs = new Map();
  for (const value of baseline.evidenceIndex) {
    const item = exactKeys(value, ["ref", "kind", "path", "sha256", "byteSize"], "OUTPUT_PAYLOAD_REFERENCE");
    string(item.ref, "OUTPUT_PAYLOAD_REFERENCE");
    if (!["baseline-metric", "attempt-ledger", "task", "review"].includes(item.kind) || evidenceRefs.has(item.ref)) reject("OUTPUT_PAYLOAD_REFERENCE");
    const source = outputFileDescriptor({ path: item.path, sha256: item.sha256, byteSize: item.byteSize });
    evidenceRefs.set(item.ref, { ...item, bytes: source.bytes, used: false });
  }
  const metricEvidence = evidenceRefs.get(baseline.metricRef);
  if (!metricEvidence || metricEvidence.kind !== "baseline-metric") reject("OUTPUT_PAYLOAD_REFERENCE");
  let declaredMetric;
  try { declaredMetric = JSON.parse(metricEvidence.bytes.toString("utf8")); } catch { reject("OUTPUT_PAYLOAD_REFERENCE"); }
  const arm = context.issuedContract.baselineArms.find((entry) => entry.id === baseline.baselineArmId && entry.matchedPairId === baseline.matchedPairId);
  if (!arm) reject("OUTPUT_PAYLOAD_SCHEMA");
  const observed = {
    numeratorMetric: "elapsedMs", denominatorMetric: "elapsedMs", unit: "milliseconds",
    matchedPairId: baseline.matchedPairId, baselineArmId: baseline.baselineArmId,
    baselineEvidenceRef: baseline.metricRef, baselineAttemptDenominator: declaredMetric.attemptDenominator,
    numerator: declaredMetric.value,
  };
  const validated = validateBaselineMultiplierEvidence(observed, evidenceRefs, {
    issuedContract: context.issuedContract,
    issuedSha256: context.issuedSha256,
    releaseProof: context.releaseProof,
    rubricSha256: context.rubricSha256,
    scenario: { id: arm.pairedScenarioId },
  });
  if (!equal(validated.baselineIdentities, declaredIdentities)) reject("OUTPUT_BASELINE_IDENTITY");
  if ([...evidenceRefs.values()].some((entry) => !entry.used)) reject("OUTPUT_PAYLOAD_REFERENCE");
}

function validateBaselineOutputArtifact(value, expectedRole, context) {
  try {
    const source = outputFileDescriptor(value, "OUTPUT_BASELINE_INVALID");
    const output = exactKeys(JSON.parse(source.bytes.toString("utf8")), [
      "schemaVersion", "role", "issuedContractSha256", "releaseManifestSha256", "payload",
    ], "OUTPUT_BASELINE_INVALID");
    if (output.schemaVersion !== "wedig.phase6.output.v1" ||
      !["baseline-software", "baseline-game", "baseline-unreal"].includes(output.role) ||
      (expectedRole && output.role !== expectedRole) || output.issuedContractSha256 !== context.issuedSha256 ||
      output.releaseManifestSha256 !== context.releaseProof.sha256) reject("OUTPUT_BASELINE_INVALID");
    validateBaselineOutputPayload(output.payload, output.role, context);
    return { role: output.role, matchedPairId: output.payload.matchedPairId };
  } catch { reject("OUTPUT_BASELINE_INVALID"); }
}

function validateMatchedOutputPayload(payload, context) {
  const report = exactKeys(payload, ["reportId", "pairCount", "pairs"], "OUTPUT_PAYLOAD_SCHEMA");
  if (string(report.reportId, "OUTPUT_PAYLOAD_SCHEMA") !== "matched-comparison-v1" || report.pairCount !== 3 ||
    !Array.isArray(report.pairs) || report.pairs.length !== 3) reject("OUTPUT_PAYLOAD_SCHEMA");
  const pairIds = new Set();
  const baselineRoles = new Set();
  const expectedRoles = {
    "PAIR-SOFTWARE-01": "baseline-software",
    "PAIR-GAME-01": "baseline-game",
    "PAIR-UNREAL-01": "baseline-unreal",
  };
  for (const value of report.pairs) {
    const pair = exactKeys(value, ["matchedPairId", "baselineFile", "wedigDossier"], "OUTPUT_PAYLOAD_SCHEMA");
    string(pair.matchedPairId, "OUTPUT_PAYLOAD_SCHEMA");
    if (pairIds.has(pair.matchedPairId)) reject("OUTPUT_PAYLOAD_SCHEMA");
    pairIds.add(pair.matchedPairId);
    const baseline = validateBaselineOutputArtifact(pair.baselineFile, expectedRoles[pair.matchedPairId], context);
    if (!expectedRoles[pair.matchedPairId] || baseline.matchedPairId !== pair.matchedPairId || baselineRoles.has(baseline.role)) reject("OUTPUT_BASELINE_INVALID");
    baselineRoles.add(baseline.role);
    const dossier = outputDossierDescriptor(pair.wedigDossier, context);
    const arm = context.issuedContract.baselineArms.find((entry) => entry.matchedPairId === pair.matchedPairId);
    if (!arm || dossier.scenarioId !== arm.pairedScenarioId) reject("OUTPUT_REQUIRED_SCENARIO_SET");
  }
  if (baselineRoles.size !== 3) reject("OUTPUT_BASELINE_INVALID");
}

function validateFinalOutputPayload(payload, context) {
  const report = exactKeys(payload, ["reportId", "dossierCount", "dossiers", "baselineCount", "baselines"], "OUTPUT_PAYLOAD_SCHEMA");
  if (string(report.reportId, "OUTPUT_PAYLOAD_SCHEMA") !== "phase6-final-v1" || report.dossierCount !== 10 || report.baselineCount !== 3 ||
    !Array.isArray(report.dossiers) || report.dossiers.length !== 10 || !Array.isArray(report.baselines) || report.baselines.length !== 3) {
    reject("OUTPUT_PAYLOAD_SCHEMA");
  }
  const baselines = report.baselines.map((entry) => validateBaselineOutputArtifact(entry, null, context));
  if (new Set(baselines.map((entry) => entry.role)).size !== 3 || new Set(baselines.map((entry) => entry.matchedPairId)).size !== 3) {
    reject("OUTPUT_BASELINE_INVALID");
  }
  const dossiers = report.dossiers.map((entry) => outputDossierDescriptor(entry, context));
  if (new Set(dossiers.map((entry) => entry.scenarioId)).size !== 10) reject("OUTPUT_PAYLOAD_SCHEMA");
  if (!equal(dossiers.map((entry) => entry.scenarioId).sort(), context.issuedContract.scenarios.map((entry) => entry.id).sort())) reject("OUTPUT_REQUIRED_SCENARIO_SET");
}

function validateJudgeOutputPayload(payload, context) {
  const report = exactKeys(payload, ["reportId", "attemptCount", "attempts"], "OUTPUT_PAYLOAD_SCHEMA");
  if (string(report.reportId, "OUTPUT_PAYLOAD_SCHEMA") !== "judge-reproduction-v1" || !Array.isArray(report.attempts) ||
    report.attempts.length < 1 || report.attemptCount !== report.attempts.length) reject("OUTPUT_PAYLOAD_SCHEMA");
  const ids = new Set();
  for (const value of report.attempts) {
    const attempt = exactKeys(value, ["attemptId", "status", "elapsedMs", "evidenceFile"], "OUTPUT_PAYLOAD_SCHEMA");
    string(attempt.attemptId, "OUTPUT_PAYLOAD_SCHEMA");
    if (ids.has(attempt.attemptId) || !ATTEMPT_STATES.includes(attempt.status)) reject("OUTPUT_PAYLOAD_SCHEMA");
    ids.add(attempt.attemptId);
    integer(attempt.elapsedMs, "OUTPUT_PAYLOAD_SCHEMA", 1);
    try {
      const source = outputFileDescriptor(attempt.evidenceFile, "OUTPUT_JUDGE_ATTEMPT_INVALID");
      const attemptPath = path.resolve(REPOSITORY_ROOT, attempt.evidenceFile.path);
      const digestFile = `${attemptPath}.sha256`;
      const detached = readStableFile(digestFile, "OUTPUT_JUDGE_ATTEMPT_INVALID").toString("utf8");
      if (!/^[a-f0-9]{64}\r?\n?$/.test(detached) || detached.trim() !== digestBytes(source.bytes)) reject("OUTPUT_JUDGE_ATTEMPT_INVALID");
      const validated = validateJudgeAttempt(JSON.parse(source.bytes.toString("utf8")), context);
      if (validated.attemptId !== attempt.attemptId || validated.status !== attempt.status || validated.elapsedMs !== attempt.elapsedMs) {
        reject("OUTPUT_JUDGE_ATTEMPT_INVALID");
      }
    } catch { reject("OUTPUT_JUDGE_ATTEMPT_INVALID"); }
  }
}

function validateJudgeAttempt(value, context) {
  const attempt = exactKeys(value, [
    "schemaVersion", "attemptId", "issuedContractSha256", "releaseManifestSha256", "rubricSha256",
    "startedAt", "completedAt", "status", "elapsedMs", "identity", "steps", "evidenceIndex", "limitations",
  ], "JUDGE_ATTEMPT_KEYS");
  if (attempt.schemaVersion !== "wedig.phase6.judge-attempt.v1" ||
    attempt.issuedContractSha256 !== context.issuedSha256 || attempt.releaseManifestSha256 !== context.releaseProof.sha256 ||
    attempt.rubricSha256 !== context.rubricSha256 || !ATTEMPT_STATES.includes(attempt.status)) reject("JUDGE_ATTEMPT_BINDING");
  string(attempt.attemptId, "JUDGE_ATTEMPT_ID");
  const startedAt = Date.parse(iso(attempt.startedAt, "JUDGE_ATTEMPT_TIME"));
  const completedAt = Date.parse(iso(attempt.completedAt, "JUDGE_ATTEMPT_TIME"));
  if (startedAt < Date.parse(context.issuedContract.manifest.binding.issuedAt) || completedAt < startedAt ||
    integer(attempt.elapsedMs, "JUDGE_ATTEMPT_TIME", 1) !== completedAt - startedAt) reject("JUDGE_ATTEMPT_TIME");
  identity(attempt.identity, "JUDGE_ATTEMPT_IDENTITY");
  stringArray(attempt.limitations, "JUDGE_ATTEMPT_LIMITATIONS", { nonempty: true });

  if (!Array.isArray(attempt.evidenceIndex) || attempt.evidenceIndex.length < 1) reject("JUDGE_ATTEMPT_EVIDENCE");
  const evidence = new Map();
  for (const value of attempt.evidenceIndex) {
    const item = exactKeys(value, ["ref", "path", "sha256", "byteSize"], "JUDGE_ATTEMPT_EVIDENCE");
    string(item.ref, "JUDGE_ATTEMPT_EVIDENCE");
    if (evidence.has(item.ref)) reject("JUDGE_ATTEMPT_EVIDENCE");
    const source = outputFileDescriptor({ path: item.path, sha256: item.sha256, byteSize: item.byteSize }, "JUDGE_ATTEMPT_EVIDENCE");
    evidence.set(item.ref, { ...item, bytes: source.bytes, used: false });
  }
  if (!Array.isArray(attempt.steps) || attempt.steps.length < 1 || attempt.steps.length > JUDGE_ACTIONS.length) reject("JUDGE_ATTEMPT_STEPS");
  for (const [index, value] of attempt.steps.entries()) {
    const step = exactKeys(value, ["sequence", "action", "status", "evidenceRef"], "JUDGE_ATTEMPT_STEPS");
    if (step.sequence !== index + 1 || step.action !== JUDGE_ACTIONS[index] || !["passed", "failed", "blocked", "interrupted", "rejected"].includes(step.status)) reject("JUDGE_ATTEMPT_STEPS");
    const proof = evidence.get(step.evidenceRef);
    if (!proof) reject("JUDGE_ATTEMPT_EVIDENCE");
    proof.used = true;
  }
  if (attempt.status === "succeeded") {
    if (attempt.steps.length !== JUDGE_ACTIONS.length || attempt.steps.some((step) => step.status !== "passed")) reject("JUDGE_ATTEMPT_OUTCOME");
  } else {
    const expectedTerminal = attempt.status;
    if (attempt.steps.slice(0, -1).some((step) => step.status !== "passed") || attempt.steps.at(-1).status !== expectedTerminal) reject("JUDGE_ATTEMPT_OUTCOME");
  }
  if ([...evidence.values()].some((entry) => !entry.used)) reject("JUDGE_ATTEMPT_EVIDENCE");
  return attempt;
}

function validateOutputPayload(role, payload, context) {
  if (role === "typical-edge-report") return validateDossierReportPayload(payload, role, 7, context);
  if (role === "adversarial-report") return validateDossierReportPayload(payload, role, 3, context);
  if (["baseline-software", "baseline-game", "baseline-unreal"].includes(role)) return validateBaselineOutputPayload(payload, role, context);
  if (role === "matched-comparison-report") return validateMatchedOutputPayload(payload, context);
  if (role === "phase6-final-report") return validateFinalOutputPayload(payload, context);
  if (role === "judge-reproduction-report") return validateJudgeOutputPayload(payload, context);
  reject("OUTPUT_PAYLOAD_SCHEMA");
}

function validateOutputIndex(value, { stage, issuedSha256, releaseProof, dossierContext }) {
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
    validateOutputPayload(entry.role, object(output.payload, "OUTPUT_PAYLOAD_SCHEMA"), dossierContext);
    rejectPrivateEvidence(bytes);
    entries.set(entry.role, entry);
  }
  if (OUTPUT_ROLES[stage].some((role) => !entries.has(role))) reject("OUTPUT_REQUIRED_ROLE");
  return { stage, outputs: entries.size };
}

function parseArguments(argv) {
  const [mode, ...rest] = argv;
  if (!["contract", "issued", "dossier", "outputs", "judge-attempt"].includes(mode)) reject("USAGE");
  const options = {
    scenarios: DEFAULT_SCENARIOS, rubric: DEFAULT_RUBRIC, input: null, issued: null,
    releaseManifest: null, releaseDigest: null, freezeTransaction: null, externalUat: null, stagedUat: null,
    stagedCandidate: null, stagedCandidateDigest: null, stagedFrozen: null, stagedFrozenDigest: null,
    settings: null, ciEvidence: null, taskProofBefore: null, taskProofAfter: null, candidateReadiness: null,
    trace: null, footage: [], frozenReadiness: null, candidateGitPath: null, issuedCommit: null,
    attemptDigest: null, index: null, stage: null,
  };
  for (let index = 0; index < rest.length; index += 2) {
    const flag = rest[index];
    const value = rest[index + 1];
    if (!value || ![
      "--scenarios", "--rubric", "--input", "--issued", "--release-manifest", "--release-digest", "--freeze-transaction",
      "--external-uat", "--staged-uat", "--staged-candidate", "--staged-candidate-digest", "--staged-frozen",
      "--staged-frozen-digest", "--settings", "--ci-evidence", "--task-proof-before", "--task-proof-after",
      "--candidate-readiness", "--trace", "--footage", "--frozen-readiness", "--candidate-git-path", "--issued-commit",
      "--attempt-digest", "--index", "--stage",
    ].includes(flag)) reject("USAGE");
    const key = flag.slice(2).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    if (flag === "--footage") options.footage.push(value);
    else if (["--stage", "--candidate-git-path", "--issued-commit"].includes(flag)) options[key] = value;
    else options[key] = path.resolve(value);
  }
  const needsRelease = ["issued", "dossier", "outputs", "judge-attempt"].includes(mode);
  const releaseKeys = [
    "releaseManifest", "releaseDigest", "freezeTransaction", "externalUat", "stagedUat", "stagedCandidate",
    "stagedCandidateDigest", "stagedFrozen", "stagedFrozenDigest", "settings", "ciEvidence", "taskProofBefore",
    "taskProofAfter", "candidateReadiness", "trace", "frozenReadiness", "candidateGitPath", "issuedCommit",
  ];
  if (needsRelease && (releaseKeys.some((key) => !options[key]) || options.footage.length < 1)) reject("USAGE");
  if (mode === "dossier" && (!options.input || !options.issued || options.attemptDigest || options.index || options.stage)) reject("USAGE");
  if (mode === "judge-attempt" && (!options.input || !options.attemptDigest || !options.issued || options.index || options.stage)) reject("USAGE");
  if (mode === "issued" && (!options.input || options.issued || options.attemptDigest || options.index || options.stage)) reject("USAGE");
  if (mode === "outputs" && (!options.index || !options.issued || !OUTPUT_ROLES[options.stage] || options.input || options.attemptDigest)) reject("USAGE");
  if (mode === "contract" && (options.input || options.issued || options.releaseManifest || options.releaseDigest || options.freezeTransaction || options.attemptDigest || options.index || options.stage || options.issuedCommit || options.footage.length)) reject("USAGE");
  return { mode, options };
}

export function validateFiles({ mode, options }) {
  const scenarioFile = readJson(options.scenarios, "SCENARIO_FILE");
  const rubricFile = readJson(options.rubric, "RUBRIC_FILE");
  const scenarioContract = validateScenarioContract(scenarioFile.value);
  const rubricContract = validateRubricContract(rubricFile.value);
  const scenarioSha256 = digestBytes(scenarioFile.bytes);
  const rubricSha256 = digestBytes(rubricFile.bytes);
  const releaseProof = mode === "contract" ? null : validateReleaseFiles(options.releaseManifest, options.releaseDigest, options.freezeTransaction, options);
  if (mode === "issued") {
    const issuedFile = validateIssuedAnchor(options.input, options.issuedCommit);
    const issuedContract = validateIssuedContract(issuedFile.value, {
      draftContract: scenarioContract, draftSha256: scenarioSha256, rubricId: rubricContract.rubric.rubricId, releaseProof,
    });
    validateIssuedCommitTime(issuedFile, issuedContract);
    return { status: "ok", mode, scenarios: issuedContract.scenarios.length, issuedSha256: digestBytes(issuedFile.bytes), draftSha256: scenarioSha256 };
  }
  if (mode === "dossier") {
    const issuedFile = validateIssuedAnchor(options.issued, options.issuedCommit);
    const issuedContract = validateIssuedContract(issuedFile.value, {
      draftContract: scenarioContract, draftSha256: scenarioSha256, rubricId: rubricContract.rubric.rubricId, releaseProof,
    });
    validateIssuedCommitTime(issuedFile, issuedContract);
    const issuedSha256 = digestBytes(issuedFile.bytes);
    const dossierFile = readJson(options.input, "DOSSIER_FILE");
    const validated = validateDossier(dossierFile.value, {
      scenarioContract, rubricContract, scenarioSha256, rubricSha256, issuedContract, issuedSha256, issuedBytes: issuedFile.bytes, releaseProof,
    });
    return { status: "ok", mode, scenarioId: validated.scenario.id, claimStatus: validated.dossier.claimStatus, scenarioSha256, issuedSha256, rubricSha256 };
  }
  if (mode === "judge-attempt") {
    const issuedFile = validateIssuedAnchor(options.issued, options.issuedCommit);
    const issuedContract = validateIssuedContract(issuedFile.value, {
      draftContract: scenarioContract, draftSha256: scenarioSha256, rubricId: rubricContract.rubric.rubricId, releaseProof,
    });
    validateIssuedCommitTime(issuedFile, issuedContract);
    if (path.resolve(options.attemptDigest) !== `${path.resolve(options.input)}.sha256`) reject("JUDGE_ATTEMPT_DIGEST_PATH");
    const attemptFile = readJson(options.input, "JUDGE_ATTEMPT_FILE");
    const detached = readStableFile(options.attemptDigest, "JUDGE_ATTEMPT_DIGEST").toString("utf8");
    if (!/^[a-f0-9]{64}\r?\n?$/.test(detached) || detached.trim() !== digestBytes(attemptFile.bytes)) reject("JUDGE_ATTEMPT_DIGEST");
    const issuedSha256 = digestBytes(issuedFile.bytes);
    const attempt = validateJudgeAttempt(attemptFile.value, { issuedContract, issuedSha256, releaseProof, rubricSha256 });
    return { status: "ok", mode, attemptId: attempt.attemptId, attemptStatus: attempt.status, elapsedMs: attempt.elapsedMs, issuedSha256, releaseSha256: releaseProof.sha256 };
  }
  if (mode === "outputs") {
    const issuedFile = validateIssuedAnchor(options.issued, options.issuedCommit);
    const issuedContract = validateIssuedContract(issuedFile.value, {
      draftContract: scenarioContract, draftSha256: scenarioSha256, rubricId: rubricContract.rubric.rubricId, releaseProof,
    });
    validateIssuedCommitTime(issuedFile, issuedContract);
    const issuedSha256 = digestBytes(issuedFile.bytes);
    const outputIndex = readJson(options.index, "OUTPUT_INDEX_FILE");
    const dossierContext = {
      scenarioContract, rubricContract, scenarioSha256, rubricSha256, issuedContract, issuedSha256,
      issuedBytes: issuedFile.bytes, releaseProof,
    };
    const validated = validateOutputIndex(outputIndex.value, { stage: options.stage, issuedSha256, releaseProof, dossierContext });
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
