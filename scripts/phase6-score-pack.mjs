import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateIssuedContract, validateScenarioContract } from "./phase6-evidence-validator.mjs";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SCRIPT_PATH), "..");
const VALIDATOR = path.join(ROOT, "scripts", "phase6-evidence-validator.mjs");
const SHA256 = /^[a-f0-9]{64}$/;
const REDUCED_SCENARIOS = [
  "TYP-SW-WEDIG",
  "TYP-GAME-WEDIG",
  "EDG-UE-WEDIG",
  "ADV-GSFORGE-SEEDED",
  "EDG-DEVGAMM-RECOVERY",
];
const ATTEMPT_STATES = ["succeeded", "failed", "blocked", "interrupted", "rejected"];
const PROOF_KEYS = [
  "schemaVersion", "scenariosPath", "rubricPath", "issuedPath", "issuedCommit",
  "releaseManifestPath", "releaseDigestPath", "freezeTransactionPath", "externalUatPath",
  "stagedUatPath", "stagedCandidatePath", "stagedCandidateDigestPath", "stagedFrozenPath",
  "stagedFrozenDigestPath", "settingsPath", "ciEvidencePath", "taskProofBeforePath",
  "taskProofAfterPath", "candidateReadinessPath", "tracePath", "footage",
  "frozenReadinessPath", "candidateGitPath",
];
const FREEZE_PROOF_KEYS = PROOF_KEYS.filter((key) => !["issuedPath", "issuedCommit"].includes(key));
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
const DOSSIER_FACT_KEYS = [
  "schemaVersion", "kind", "scenarioId", "claimStatus", "identities", "terminalOutcome",
  "attempts", "artifact", "review", "evaluation", "metrics", "injections", "claims", "evidence",
];
const JUDGE_FACT_KEYS = [
  "schemaVersion", "kind", "attemptId", "startedAt", "completedAt", "status", "identity",
  "steps", "evidence", "limitations",
];
const REDUCED_SCOPE = "reduced-score-pack-not-final-10-plus-3";

class ScorePackError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function reject(code) {
  throw new ScorePackError(code);
}

function canonical(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function digest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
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

function requiredString(value, code) {
  if (typeof value !== "string" || value.trim() === "") reject(code);
  return value;
}

function readJson(file, code) {
  let bytes;
  try {
    bytes = readFileSync(file);
    return { bytes, value: JSON.parse(bytes.toString("utf8")) };
  } catch {
    reject(code);
  }
}

function containsPlaceholder(value) {
  if (typeof value === "string") {
    return /__REQUIRED__|<required>|\b(?:placeholder|change[_ -]?me|tbd|todo)\b/i.test(value);
  }
  if (Array.isArray(value)) return value.some(containsPlaceholder);
  if (value && typeof value === "object") return Object.values(value).some(containsPlaceholder);
  return false;
}

function completionClaim(value) {
  if (typeof value !== "string") return false;
  const unnegated = value
    .replace(/\b(?:is\s+)?not\s+(?:the\s+)?(?:complete|completed|final|full)\s+phase\s*6\b/gi, "reduced observation")
    .replace(/\bphase\s*6\s+(?:is\s+)?not\s+(?:complete|completed|final|full)\b/gi, "reduced observation")
    .replace(/\bnot\s+(?:the\s+)?(?:complete|completed|final|full)(?:\s+phase\s*6)?\s+10\s*\+\s*3\b/gi, "reduced observation");
  return /\b10\s*\+\s*3\b/i.test(unnegated) ||
    /\b(?:full|final|complete|completed)\b[\s,:;.!-]*\bphase\s*6\b/i.test(unnegated) ||
    /\bphase\s*6\b[\s,:;.!-]*(?:(?:is\b[\s,:;.!-]*)?(?:full|final|complete|completed)\b|completion\b[\s,:;.!-]*(?:is\b[\s,:;.!-]*)?(?:done|complete|completed|final)\b)/i.test(unnegated) ||
    /\b(?:full|final|complete|completed)\s+(?:aggregate|evidence|score[- ]?pack|pack)\b/i.test(unnegated);
}

function rejectOperatorCompletionClaims(kind, value) {
  const statements = kind === "dossier"
    ? (Array.isArray(value.claims) ? value.claims.map((claim) => claim?.statement) : [])
    : (Array.isArray(value.limitations) ? value.limitations : []);
  if (statements.some(completionClaim)) reject("COMPLETION_CLAIM");
}

function safeRelative(file, code) {
  const resolved = path.resolve(file);
  let canonicalPath;
  try {
    canonicalPath = realpathSync(resolved);
  } catch {
    reject(code);
  }
  const root = `${realpathSync(ROOT)}${path.sep}`;
  if (!canonicalPath.startsWith(root)) reject(code);
  return path.relative(ROOT, canonicalPath).replaceAll(path.sep, "/");
}

function repoFile(relativePath, code) {
  requiredString(relativePath, code);
  if (path.isAbsolute(relativePath) || relativePath.split(/[\\/]/).includes("..")) reject(code);
  return path.resolve(ROOT, relativePath);
}

function descriptor(file, code) {
  const relativePath = safeRelative(file, code);
  const bytes = readFileSync(file);
  if (bytes.byteLength < 1) reject(code);
  return { path: relativePath, sha256: digest(bytes), byteSize: bytes.byteLength };
}

function evidenceDescriptor(value) {
  const input = exactKeys(value, ["ref", "kind", "revision", "path"], "EVIDENCE_SCHEMA");
  requiredString(input.ref, "EVIDENCE_SCHEMA");
  requiredString(input.kind, "EVIDENCE_SCHEMA");
  if (input.revision !== null && (!Number.isInteger(input.revision) || input.revision < 1)) reject("EVIDENCE_SCHEMA");
  const file = repoFile(input.path, "EVIDENCE_PATH");
  const fileDescriptor = descriptor(file, "EVIDENCE_PATH");
  return {
    ref: input.ref,
    kind: input.kind,
    sha256: fileDescriptor.sha256,
    byteSize: fileDescriptor.byteSize,
    revision: input.revision,
    source: { type: "local", path: fileDescriptor.path },
  };
}

function parseProof(file) {
  const source = readJson(file, "PROOF_FILE");
  if (containsPlaceholder(source.value)) reject("PLACEHOLDER");
  const proof = exactKeys(source.value, PROOF_KEYS, "PROOF_SCHEMA");
  if (proof.schemaVersion !== "wedig.phase6.score-pack-proof.v1") reject("PROOF_SCHEMA");
  for (const key of PROOF_KEYS.filter((key) => !["schemaVersion", "issuedCommit", "footage", "candidateGitPath"].includes(key))) {
    requiredString(proof[key], "PROOF_SCHEMA");
    if (!existsSync(path.resolve(proof[key]))) reject("PROOF_FILE");
  }
  if (!/^[a-f0-9]{40}$/.test(proof.issuedCommit)) reject("PROOF_SCHEMA");
  requiredString(proof.candidateGitPath, "PROOF_SCHEMA");
  if (!Array.isArray(proof.footage) || proof.footage.length < 1) reject("PROOF_SCHEMA");
  for (const item of proof.footage) {
    const footage = exactKeys(item, ["alias", "path"], "PROOF_SCHEMA");
    requiredString(footage.alias, "PROOF_SCHEMA");
    requiredString(footage.path, "PROOF_SCHEMA");
    if (!existsSync(path.resolve(footage.path))) reject("PROOF_FILE");
  }
  return { proof, sha256: digest(source.bytes) };
}

function parseFreezeProof(file) {
  const source = readJson(file, "PROOF_FILE");
  if (containsPlaceholder(source.value)) reject("PLACEHOLDER");
  const proof = exactKeys(source.value, FREEZE_PROOF_KEYS, "PROOF_SCHEMA");
  if (proof.schemaVersion !== "wedig.phase6.score-pack-freeze-proof.v1") reject("PROOF_SCHEMA");
  for (const key of FREEZE_PROOF_KEYS.filter((key) => !["schemaVersion", "footage", "candidateGitPath"].includes(key))) {
    requiredString(proof[key], "PROOF_SCHEMA");
    if (!existsSync(path.resolve(proof[key]))) reject("PROOF_FILE");
  }
  requiredString(proof.candidateGitPath, "PROOF_SCHEMA");
  if (!Array.isArray(proof.footage) || proof.footage.length < 1) reject("PROOF_SCHEMA");
  for (const item of proof.footage) {
    const footage = exactKeys(item, ["alias", "path"], "PROOF_SCHEMA");
    requiredString(footage.alias, "PROOF_SCHEMA");
    requiredString(footage.path, "PROOF_SCHEMA");
    if (!existsSync(path.resolve(footage.path))) reject("PROOF_FILE");
  }
  return { proof, sha256: digest(source.bytes) };
}

function normalizedPathSha256(file) {
  const canonicalPath = realpathSync(file);
  return digest(process.platform === "win32" ? canonicalPath.toLowerCase() : canonicalPath);
}

function readBound(file, pathSha256, sha256) {
  const bytes = readFileSync(file);
  if (normalizedPathSha256(file) !== pathSha256 || digest(bytes) !== sha256) reject("FROZEN_PROOF");
  return bytes;
}

function equal(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function verifyFrozenProof(proof) {
  const contract = spawnSync(process.execPath, [
    VALIDATOR, "contract", "--scenarios", proof.scenariosPath, "--rubric", proof.rubricPath,
  ], { cwd: ROOT, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  if (contract.status !== 0) reject("FROZEN_PROOF");
  const releaseSource = readJson(proof.releaseManifestPath, "FROZEN_PROOF");
  const release = exactKeys(releaseSource.value, RELEASE_KEYS, "FROZEN_PROOF");
  let detached;
  try { detached = readFileSync(proof.releaseDigestPath, "utf8").trim(); } catch { reject("FROZEN_PROOF"); }
  if (path.resolve(proof.releaseDigestPath) !== `${path.resolve(proof.releaseManifestPath)}.sha256` ||
    !SHA256.test(detached) || detached !== digest(releaseSource.bytes) || release.schemaVersion !== 1 || release.frozen !== true) {
    reject("FROZEN_PROOF");
  }
  exactKeys(release.versions, VERSION_KEYS, "FROZEN_PROOF");
  if (release.versions.node !== "22.23.1") reject("FROZEN_PROOF");
  const rubric = readJson(proof.rubricPath, "FROZEN_PROOF").value;
  if (release.versions.rubric !== rubric.rubricId) reject("FROZEN_PROOF");

  const transactionSource = readJson(proof.freezeTransactionPath, "FROZEN_PROOF");
  const transaction = exactKeys(transactionSource.value, FREEZE_TRANSACTION_KEYS, "FROZEN_PROOF");
  if (transaction.schemaVersion !== 1 || transaction.status !== "published" ||
    transaction.releaseId !== release.releaseId || transaction.sourceCommit !== release.sourceCommit ||
    transaction.frozenAt !== release.frozenAt || transaction.frozenManifestSha256 !== detached ||
    !/^[a-f0-9]{40}$/.test(transaction.sourceCommit) || !/^[a-f0-9]{40}$/.test(transaction.evidenceCommit)) reject("FROZEN_PROOF");
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", transaction.sourceCommit, transaction.evidenceCommit], { cwd: ROOT, stdio: "ignore" });
  } catch { reject("FROZEN_PROOF"); }
  if (path.isAbsolute(proof.candidateGitPath) || proof.candidateGitPath.split(/[\\/]/).includes("..")) reject("FROZEN_PROOF");
  let candidateBytes;
  try {
    candidateBytes = Buffer.from(execFileSync("git", ["show", `${transaction.evidenceCommit}:${proof.candidateGitPath.replaceAll("\\", "/")}`], {
      cwd: ROOT, maxBuffer: 4 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"],
    }));
  } catch { reject("FROZEN_PROOF"); }
  if (digest(candidateBytes) !== transaction.candidateManifestSha256) reject("FROZEN_PROOF");
  let candidate;
  try { candidate = exactKeys(JSON.parse(candidateBytes.toString("utf8")), RELEASE_KEYS, "FROZEN_PROOF"); } catch { reject("FROZEN_PROOF"); }
  const stableKeys = RELEASE_KEYS.filter((key) => !["frozen", "frozenAt"].includes(key));
  if (candidate.frozen !== false || candidate.frozenAt !== null || stableKeys.some((key) => !equal(candidate[key], release[key]))) reject("FROZEN_PROOF");

  const stagedCandidate = readFileSync(proof.stagedCandidatePath);
  const stagedCandidateDigest = readFileSync(proof.stagedCandidateDigestPath, "utf8").trim();
  const stagedFrozen = readFileSync(proof.stagedFrozenPath);
  const stagedFrozenDigest = readFileSync(proof.stagedFrozenDigestPath, "utf8").trim();
  const externalUat = readFileSync(proof.externalUatPath);
  const stagedUat = readFileSync(proof.stagedUatPath);
  if (!stagedCandidate.equals(candidateBytes) || stagedCandidateDigest !== transaction.candidateManifestSha256 ||
    digest(stagedCandidate) !== stagedCandidateDigest || !stagedFrozen.equals(releaseSource.bytes) ||
    stagedFrozenDigest !== detached || digest(stagedFrozen) !== stagedFrozenDigest ||
    !externalUat.equals(stagedUat) || digest(externalUat) !== transaction.afterUatSha256) reject("FROZEN_PROOF");

  readBound(proof.settingsPath, transaction.settingsPathSha256, transaction.settingsSha256);
  readBound(proof.taskProofBeforePath, transaction.taskProofBeforePathSha256, transaction.taskProofBeforeSha256);
  readBound(proof.taskProofAfterPath, transaction.taskProofAfterPathSha256, transaction.taskProofAfterSha256);
  readBound(proof.candidateReadinessPath, transaction.candidateReadinessPathSha256, transaction.candidateReadinessSha256);
  readBound(proof.tracePath, transaction.tracePathSha256, transaction.traceSha256);
  const ci = readJson(proof.ciEvidencePath, "FROZEN_PROOF").value;
  if (digest(Buffer.from(canonical(ci))) !== transaction.ciEvidenceSha256) reject("FROZEN_PROOF");
  const footage = proof.footage.map((item) => {
    const expected = transaction.footage.find((entry) => entry.alias === item.alias);
    if (!expected) reject("FROZEN_PROOF");
    readBound(item.path, expected.pathSha256, expected.sha256);
    return expected;
  }).sort((left, right) => left.alias.localeCompare(right, "en"));
  if (!equal(footage, transaction.footage) || new Set(footage.map((entry) => entry.alias)).size !== footage.length) reject("FROZEN_PROOF");
  const binding = Object.fromEntries(PHASE5_PROOF_KEYS.map((key) => [key, transaction[key]]));
  if (digest(Buffer.from(canonical(binding))) !== transaction.proofBindingSha256) reject("FROZEN_PROOF");
  const frozenReadiness = exactKeys(transaction.frozenReadiness, ["pathSha256", "sha256", "settingsSha256", "nodeExecutableSha256", "collectedAt"], "FROZEN_PROOF");
  readBound(proof.frozenReadinessPath, frozenReadiness.pathSha256, frozenReadiness.sha256);
  if (frozenReadiness.settingsSha256 !== transaction.settingsSha256 || frozenReadiness.nodeExecutableSha256 !== transaction.nodeExecutableSha256) reject("FROZEN_PROOF");
  return { release, releaseBytes: releaseSource.bytes, releaseSha256: detached, transaction };
}

function requireCleanWorktree() {
  const result = spawnSync("git", ["status", "--porcelain", "--untracked-files=normal"], { cwd: ROOT, encoding: "utf8" });
  if (result.status !== 0 || result.stdout.trim() !== "") reject("DIRTY_WORKTREE");
}

function safeNewOutput(output) {
  const resolved = path.resolve(output);
  const root = `${realpathSync(ROOT)}${path.sep}`;
  if (!resolved.startsWith(root) || existsSync(resolved)) reject("OUTPUT_PATH");
  return resolved;
}

function issueDraft(proofFile, issuedAt, output) {
  requireCleanWorktree();
  const { proof } = parseFreezeProof(proofFile);
  const frozen = verifyFrozenProof(proof);
  const issuedTime = Date.parse(issuedAt);
  const now = Date.now();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(issuedAt) || !Number.isFinite(issuedTime) ||
    issuedTime <= Date.parse(frozen.release.frozenAt) || issuedTime < now + 2 * 60_000 || issuedTime > now + 24 * 60 * 60_000) reject("WRONG_TIME");
  let headTime;
  try { headTime = Date.parse(execFileSync("git", ["show", "-s", "--format=%cI", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim()); }
  catch { reject("WRONG_TIME"); }
  if (!Number.isFinite(headTime) || headTime > issuedTime) reject("WRONG_TIME");
  const draftSource = readJson(proof.scenariosPath, "FROZEN_PROOF");
  const draft = draftSource.value;
  const outputPath = safeNewOutput(output);
  const issued = {
    schemaVersion: "wedig.phase6.scenarios-issued.v1",
    manifestId: draft.manifestId,
    status: "issued",
    createdAt: draft.createdAt,
    draftSha256: digest(draftSource.bytes),
    binding: {
      state: "issued",
      issuedAt,
      releaseId: frozen.release.releaseId,
      sourceCommit: frozen.release.sourceCommit,
      evidenceCommit: frozen.transaction.evidenceCommit,
      manifestSha256: frozen.releaseSha256,
      frozenAt: frozen.release.frozenAt,
      versions: frozen.release.versions,
    },
    attemptRegistry: draft.scenarios.map((scenario) => ({
      scenarioId: scenario.id,
      expectedAttemptIds: [`attempt-${scenario.id}-001`],
    })),
    baselineAttemptRegistry: draft.baselineArms.map((arm) => ({
      baselineArmId: arm.id,
      expectedAttemptIds: [`baseline-${arm.id.replace(/^BASE-|-MANUAL$/g, "").toLowerCase()}-attempt-001`],
    })),
    distribution: draft.distribution,
    baselineArms: draft.baselineArms,
    scenarios: draft.scenarios,
  };
  const archiveBytes = Buffer.from(canonical(issued));
  const archiveSha256 = digest(archiveBytes);
  const archiveName = `${archiveSha256}.json`;
  const pointer = {
    schemaVersion: "wedig.phase6.issued-pointer.v1",
    sha256: archiveSha256,
    archive: archiveName,
  };
  try {
    validateIssuedContract(issued, {
      draftContract: validateScenarioContract(draft),
      draftSha256: digest(draftSource.bytes),
      rubricId: readJson(proof.rubricPath, "FROZEN_PROOF").value.rubricId,
      releaseProof: {
        manifest: frozen.release,
        sha256: frozen.releaseSha256,
        transaction: frozen.transaction,
      },
    });
  } catch {
    reject("ISSUED_DRAFT");
  }
  mkdirSync(outputPath, { recursive: false });
  try {
    writeNew(path.join(outputPath, archiveName), archiveBytes);
    writeNew(path.join(outputPath, "current.json"), canonical(pointer));
    return {
      status: "ok",
      mode: "issue-draft",
      archive: safeRelative(path.join(outputPath, archiveName), "OUTPUT_PATH"),
      pointer: safeRelative(path.join(outputPath, "current.json"), "OUTPUT_PATH"),
      issuedAt,
      commitBoundary: "Commit both files before issuedAt; do not start any observation before issuedAt.",
      next: "Commit only the archive and current.json, then add issuedPath and issuedCommit to the full proof and run prepare.",
    };
  } catch (cause) {
    rmSync(outputPath, { recursive: true, force: true });
    throw cause;
  }
}

function proofArgs(proof) {
  const args = [
    "--scenarios", proof.scenariosPath,
    "--rubric", proof.rubricPath,
    "--issued", proof.issuedPath,
    "--issued-commit", proof.issuedCommit,
    "--release-manifest", proof.releaseManifestPath,
    "--release-digest", proof.releaseDigestPath,
    "--freeze-transaction", proof.freezeTransactionPath,
    "--external-uat", proof.externalUatPath,
    "--staged-uat", proof.stagedUatPath,
    "--staged-candidate", proof.stagedCandidatePath,
    "--staged-candidate-digest", proof.stagedCandidateDigestPath,
    "--staged-frozen", proof.stagedFrozenPath,
    "--staged-frozen-digest", proof.stagedFrozenDigestPath,
    "--settings", proof.settingsPath,
    "--ci-evidence", proof.ciEvidencePath,
    "--task-proof-before", proof.taskProofBeforePath,
    "--task-proof-after", proof.taskProofAfterPath,
    "--candidate-readiness", proof.candidateReadinessPath,
    "--trace", proof.tracePath,
    "--frozen-readiness", proof.frozenReadinessPath,
    "--candidate-git-path", proof.candidateGitPath,
  ];
  for (const item of proof.footage) args.push("--footage", `${item.alias}=${item.path}`);
  return args;
}

function runValidator(mode, leadingArgs, proof, code) {
  const args = [VALIDATOR, mode, ...leadingArgs, ...proofArgs(proof)];
  const result = spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  if (result.status !== 0) reject(code);
}

function proofArgsWithoutIssued(proof) {
  const args = proofArgs(proof);
  const index = args.indexOf("--issued");
  args.splice(index, 2);
  return args;
}

function validateIssued(proof) {
  const result = spawnSync(process.execPath, [
    VALIDATOR,
    "issued",
    "--input", proof.issuedPath,
    ...proofArgsWithoutIssued(proof),
  ], { cwd: ROOT, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  if (result.status !== 0) reject("FROZEN_PROOF");
}

function writeNew(file, bytes, code = "OUTPUT_EXISTS") {
  if (existsSync(file)) reject(code);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, bytes, { flag: "wx" });
}

function fileEvidence(ref, kind, revision, file) {
  const item = descriptor(file, "GENERATED_EVIDENCE");
  return { ref, kind, sha256: item.sha256, byteSize: item.byteSize, revision, source: { type: "local", path: item.path } };
}

function dossierTemplate(scenario, rubric, attemptIds) {
  const required = (name) => `__REQUIRED__:${name}`;
  const identity = (role) => ({
    personAlias: required(`${role}.personAlias`),
    githubAlias: required(`${role}.githubAlias`),
    agentAlias: required(`${role}.agentAlias`),
  });
  return {
    schemaVersion: "wedig.phase6.dossier-observations.v1",
    kind: "dossier",
    scenarioId: scenario.id,
    claimStatus: required("approved-or-observed-failure"),
    identities: {
      host: identity("host"), producer: identity("producer"), reviewer: identity("reviewer"),
      evaluator: identity("evaluator"), humanConfirmer: identity("humanConfirmer"),
    },
    terminalOutcome: {
      state: required("terminal.state"), eventType: required("terminal.eventType"),
      eventRef: required("terminal.eventRef"), eventSequence: required("terminal.eventSequence"),
      occurredAt: required("terminal.occurredAt"), stopCondition: required(`one-of:${scenario.stopConditions.join("|")}`),
      humanDecisionRef: required("terminal.humanDecisionRef-or-null"),
    },
    attempts: {
      records: attemptIds.map((attemptId) => ({
        attemptId,
        status: required(`${attemptId}.status`), startedAt: required(`${attemptId}.startedAt`),
        endedAt: required(`${attemptId}.endedAt`), terminalEventType: required(`${attemptId}.terminalEventType`),
        stopCondition: required(`${attemptId}.stopCondition`), allowedHumanInterventions: required(`${attemptId}.allowedHumanInterventions-array`),
        failureClass: required(`${attemptId}.failureClass-or-null`), taskAlias: required(`${attemptId}.taskAlias`),
        runAlias: required(`${attemptId}.runAlias`),
      })),
    },
    artifact: {
      artifactAlias: required("artifact.artifactAlias"), revision: required("artifact.revision"),
      producingAttemptId: required("artifact.producingAttemptId"), evidenceRef: required("artifact.evidenceRef"),
    },
    review: {
      reviewerPersonAlias: required("review.reviewerPersonAlias"), artifactAlias: required("review.artifactAlias"),
      revision: required("review.revision"), decision: required("review.decision"),
      seededDefectDetected: required("review.seededDefectDetected-or-null"),
      publicationBlockedBeforeFix: required("review.publicationBlockedBeforeFix-or-null"),
      evidenceRef: required("review.evidenceRef"),
    },
    evaluation: {
      evaluatorPersonAlias: required("evaluation.evaluatorPersonAlias"),
      criteria: rubric.criteria.map((criterion) => ({
        criterionId: criterion.id, score: required(`${criterion.id}.score-0-to-4`),
        checks: criterion.requiredChecks.map((checkId) => ({ checkId, status: required(`${checkId}.status`), evidenceRef: required(`${checkId}.evidenceRef`) })),
        citations: required(`${criterion.id}.citations-array`),
        uncertainty: { level: required(`${criterion.id}.uncertainty.level`), reason: required(`${criterion.id}.uncertainty.reason`) },
      })),
      humanConfirmation: {
        personAlias: required("humanConfirmation.personAlias"), decision: required("humanConfirmation.decision"),
        confirmedAt: required("humanConfirmation.confirmedAt"), limitations: required("humanConfirmation.limitations-array"),
      },
    },
    metrics: {
      manualHandoffs: required("metrics.manualHandoffs"),
      independentlyReviewedOutputs: required("metrics.independentlyReviewedOutputs"),
      escapedDefects: required("metrics.escapedDefects"),
      recovery: required("metrics.recovery-object"), adversarial: required("metrics.adversarial-object"),
    },
    injections: {
      seededDefect: scenario.seededDefect ? required("injections.seededDefect") : null,
      permission: null,
      forgery: null,
      recovery: scenario.interruption ? required("injections.recovery") : null,
    },
    claims: required("explicit-claims-array-may-be-empty"),
    evidence: [{ ref: required("evidence.ref"), kind: required("evidence.kind"), revision: required("evidence.revision-or-null"), path: required("evidence.repo-relative-path") }],
  };
}

function judgeTemplate() {
  const required = (name) => `__REQUIRED__:${name}`;
  return {
    schemaVersion: "wedig.phase6.judge-observations.v1",
    kind: "judge-attempt",
    attemptId: required("attemptId"), startedAt: required("startedAt"), completedAt: required("completedAt"),
    status: required("attempt-status"),
    identity: {
      personAlias: required("identity.personAlias"), githubAlias: required("identity.githubAlias"), agentAlias: required("identity.agentAlias"),
    },
    steps: [{ action: required("ordered-action"), status: required("step-status"), evidenceRef: required("step.evidenceRef") }],
    evidence: [{ ref: required("evidence.ref"), path: required("evidence.repo-relative-path") }],
    limitations: [required("observed-limitations")],
  };
}

function prepare(proofFile, output) {
  const { proof, sha256: proofConfigSha256 } = parseProof(proofFile);
  validateIssued(proof);
  if (existsSync(output)) reject("OUTPUT_EXISTS");
  const outputPath = path.resolve(output);
  const parent = path.dirname(outputPath);
  if (!existsSync(parent)) mkdirSync(parent, { recursive: true });
  mkdirSync(outputPath, { recursive: false });
  try {
    safeRelative(outputPath, "OUTPUT_PATH");
    const scenariosSource = readJson(proof.scenariosPath, "SCENARIOS_FILE");
    const rubricSource = readJson(proof.rubricPath, "RUBRIC_FILE");
    const issuedSource = readJson(proof.issuedPath, "ISSUED_FILE");
    const releaseSource = readJson(proof.releaseManifestPath, "RELEASE_FILE");
    const issued = object(issuedSource.value, "ISSUED_FILE");
    const scenarios = object(scenariosSource.value, "SCENARIOS_FILE");
    const rubric = object(rubricSource.value, "RUBRIC_FILE");
    const selected = REDUCED_SCENARIOS.map((id) => {
      const scenario = scenarios.scenarios?.find((entry) => entry.id === id);
      const registry = issued.attemptRegistry?.find((entry) => entry.scenarioId === id);
      if (!scenario || !registry || !Array.isArray(registry.expectedAttemptIds) || registry.expectedAttemptIds.length < 1) reject("REDUCED_REGISTRY");
      return { scenario, attemptIds: registry.expectedAttemptIds };
    });
    const templateRoot = path.join(outputPath, "templates");
    mkdirSync(templateRoot);
    const templateDescriptors = [];
    for (const { scenario, attemptIds } of selected) {
      const file = path.join(templateRoot, `${scenario.id}.observed.json`);
      writeNew(file, canonical(dossierTemplate(scenario, rubric, attemptIds)));
      templateDescriptors.push({ scenarioId: scenario.id, ...descriptor(file, "TEMPLATE_PATH") });
    }
    const judgeFile = path.join(templateRoot, "judge-attempt.observed.json");
    writeNew(judgeFile, canonical(judgeTemplate()));
    const packet = {
      schemaVersion: "wedig.phase6.score-pack-operator.v1",
      scope: REDUCED_SCOPE,
      preparedAt: new Date().toISOString(),
      proofConfigSha256,
      scenarioIds: REDUCED_SCENARIOS,
      contracts: {
        scenarios: descriptor(proof.scenariosPath, "SCENARIOS_FILE"),
        rubric: descriptor(proof.rubricPath, "RUBRIC_FILE"),
        issued: { ...descriptor(proof.issuedPath, "ISSUED_FILE"), commit: proof.issuedCommit },
        release: descriptor(proof.releaseManifestPath, "RELEASE_FILE"),
      },
      binding: issued.binding,
      templates: { dossiers: templateDescriptors, judgeAttempt: descriptor(judgeFile, "TEMPLATE_PATH") },
      validatorModes: ["issued", "dossier", "judge-attempt"],
      excludedClaim: "This packet is not the complete Phase 6 10-WeDig/3-baseline aggregate.",
    };
    const packetFile = path.join(outputPath, "operator-packet.json");
    const packetBytes = Buffer.from(canonical(packet));
    writeNew(packetFile, packetBytes);
    writeNew(`${packetFile}.sha256`, `${digest(packetBytes)}\n`);
    return { status: "ok", mode: "prepare", packet: safeRelative(packetFile, "OUTPUT_PATH"), scenarioCount: 5, judgeAttemptCount: 1 };
  } catch (cause) {
    rmSync(outputPath, { recursive: true, force: true });
    throw cause;
  }
}

function validatePacket(packetFile, proofSha256) {
  const source = readJson(packetFile, "PACKET_FILE");
  let detached;
  try {
    detached = readFileSync(`${packetFile}.sha256`, "utf8").trim();
  } catch {
    reject("PACKET_DIGEST");
  }
  if (!SHA256.test(detached) || detached !== digest(source.bytes)) reject("PACKET_DIGEST");
  const packet = object(source.value, "PACKET_SCHEMA");
  if (packet.schemaVersion !== "wedig.phase6.score-pack-operator.v1" ||
    packet.scope !== REDUCED_SCOPE ||
    JSON.stringify(packet.scenarioIds) !== JSON.stringify(REDUCED_SCENARIOS) ||
    packet.proofConfigSha256 !== proofSha256) reject("PACKET_BINDING");
  for (const key of ["scenarios", "rubric", "issued", "release"]) {
    const expected = packet.contracts?.[key];
    const current = descriptor(repoFile(expected?.path, "PACKET_BINDING"), "PACKET_BINDING");
    if (expected.sha256 !== current.sha256 || expected.byteSize !== current.byteSize) reject("PACKET_BINDING");
  }
  for (const template of [...packet.templates.dossiers, packet.templates.judgeAttempt]) {
    const current = descriptor(repoFile(template.path, "PACKET_BINDING"), "PACKET_BINDING");
    if (template.sha256 !== current.sha256 || template.byteSize !== current.byteSize) reject("PACKET_BINDING");
  }
  return packet;
}

function writeGenerated(root, name, value, created) {
  const file = path.join(root, name);
  writeNew(file, canonical(value));
  created.push(file);
  return file;
}

function receiptPaths(outputFile) {
  const receiptFile = `${outputFile}.receipt.json`;
  return { receiptFile, receiptDigestFile: `${receiptFile}.sha256` };
}

function writeAssemblyReceipt(outputFile, outputBytes, packetFile, proofSha256, packet, mode, id, created) {
  const { receiptFile, receiptDigestFile } = receiptPaths(outputFile);
  const receipt = {
    schemaVersion: "wedig.phase6.score-pack-receipt.v1",
    scope: REDUCED_SCOPE,
    mode,
    id,
    outputPath: safeRelative(outputFile, "OUTPUT_PATH"),
    outputSha256: digest(outputBytes),
    operatorPacketSha256: digest(readFileSync(packetFile)),
    proofSha256,
    issuedSha256: packet.contracts.issued.sha256,
  };
  const receiptBytes = Buffer.from(canonical(receipt));
  writeNew(receiptFile, receiptBytes);
  created.push(receiptFile);
  writeNew(receiptDigestFile, `${digest(receiptBytes)}\n`);
  created.push(receiptDigestFile);
  return receipt;
}

function assembleDossier(facts, packet, proof, output, binding) {
  exactKeys(facts, DOSSIER_FACT_KEYS, "FACTS_SCHEMA");
  if (facts.schemaVersion !== "wedig.phase6.dossier-observations.v1" || facts.kind !== "dossier" || !REDUCED_SCENARIOS.includes(facts.scenarioId)) reject("FACTS_SCHEMA");
  rejectOperatorCompletionClaims("dossier", facts);
  const attemptsInput = exactKeys(facts.attempts, ["records"], "ATTEMPT_FACTS");
  if (!Array.isArray(attemptsInput.records) || attemptsInput.records.length < 1) reject("ATTEMPT_FACTS");
  const issued = readJson(proof.issuedPath, "ISSUED_FILE").value;
  const scenarioManifest = readJson(proof.scenariosPath, "SCENARIOS_FILE");
  const rubricContract = readJson(proof.rubricPath, "RUBRIC_FILE");
  const scenario = issued.scenarios.find((entry) => entry.id === facts.scenarioId);
  const registered = issued.attemptRegistry.find((entry) => entry.scenarioId === facts.scenarioId)?.expectedAttemptIds;
  if (!scenario || !registered || registered.length !== attemptsInput.records.length) reject("ATTEMPT_REGISTRY");

  let previousDigest = "0".repeat(64);
  const counters = Object.fromEntries(ATTEMPT_STATES.map((state) => [state, 0]));
  const starts = [];
  const ends = [];
  const records = attemptsInput.records.map((entry, index) => {
    const fact = exactKeys(entry, [
      "attemptId", "status", "startedAt", "endedAt", "terminalEventType", "stopCondition",
      "allowedHumanInterventions", "failureClass", "taskAlias", "runAlias",
    ], "ATTEMPT_FACTS");
    if (fact.attemptId !== registered[index] || !ATTEMPT_STATES.includes(fact.status)) reject("ATTEMPT_REGISTRY");
    const start = Date.parse(fact.startedAt);
    const end = Date.parse(fact.endedAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) reject("ATTEMPT_FACTS");
    starts.push(start);
    ends.push(end);
    const record = {
      attemptId: fact.attemptId,
      sequence: index + 1,
      status: fact.status,
      startedAt: fact.startedAt,
      endedAt: fact.endedAt,
      terminalEventType: fact.terminalEventType,
      stopCondition: fact.stopCondition,
      allowedHumanInterventions: fact.allowedHumanInterventions,
      failureClass: fact.failureClass,
      previousDigest,
      taskAlias: fact.taskAlias,
      runAlias: fact.runAlias,
    };
    record.recordDigest = digest(Buffer.from(`${JSON.stringify(record)}\n`));
    previousDigest = record.recordDigest;
    counters[fact.status] += 1;
    return record;
  });
  const elapsedMs = Math.max(...ends) - Math.min(...starts);
  if (!Number.isInteger(elapsedMs) || elapsedMs < 1) reject("ATTEMPT_FACTS");

  const outputFile = path.resolve(output);
  safeRelative(path.dirname(outputFile), "OUTPUT_PATH");
  const { receiptFile, receiptDigestFile } = receiptPaths(outputFile);
  if ([outputFile, `${outputFile}.sha256`, receiptFile, receiptDigestFile].some(existsSync)) reject("OUTPUT_EXISTS");
  const generatedRoot = outputFile.replace(/\.json$/i, "") + ".evidence";
  if (existsSync(generatedRoot)) reject("OUTPUT_EXISTS");
  mkdirSync(generatedRoot, { recursive: true });
  const created = [];
  try {
    const ledgerRef = `ledger:${facts.scenarioId}`;
    const ledgerFile = writeGenerated(generatedRoot, "attempt-ledger.json", {
      schemaVersion: "wedig.phase6.attempt-ledger.v1",
      scenarioId: facts.scenarioId,
      issuedContractSha256: packet.contracts.issued.sha256,
      registeredDenominator: records.length,
      records,
      headDigest: previousDigest,
    }, created);
    const ledgerSha256 = digest(readFileSync(ledgerFile));
    const artifactFacts = exactKeys(facts.artifact, ["artifactAlias", "revision", "producingAttemptId", "evidenceRef"], "ARTIFACT_FACTS");
    if (!Array.isArray(facts.evidence) || !Array.isArray(facts.claims)) reject("FACTS_SCHEMA");
    const customEvidence = facts.evidence.map(evidenceDescriptor);
    const reservedRefs = new Set([
      `scenario:${facts.scenarioId}`,
      `rubric:${rubricContract.value.rubricId}`,
      `issued:${packet.contracts.issued.sha256}`,
      `release:${packet.binding.releaseId}`,
      ledgerRef,
    ]);
    if (customEvidence.some((entry) => reservedRefs.has(entry.ref)) || new Set(customEvidence.map((entry) => entry.ref)).size !== customEvidence.length) reject("EVIDENCE_DUPLICATE");
    const artifactEvidence = customEvidence.find((entry) => entry.ref === artifactFacts.evidenceRef && entry.kind === "artifact");
    if (!artifactEvidence || artifactEvidence.revision !== artifactFacts.revision) reject("ARTIFACT_FACTS");

    const terminal = exactKeys(facts.terminalOutcome, ["state", "eventType", "eventRef", "eventSequence", "occurredAt", "stopCondition", "humanDecisionRef"], "TERMINAL_FACTS");
    const review = exactKeys(facts.review, ["reviewerPersonAlias", "artifactAlias", "revision", "decision", "seededDefectDetected", "publicationBlockedBeforeFix", "evidenceRef"], "REVIEW_FACTS");
    const latest = records.at(-1);
    const generatedRefs = [terminal.eventRef, `task:${latest.taskAlias}`, review.evidenceRef, terminal.humanDecisionRef].filter(Boolean);
    if (new Set(generatedRefs).size !== generatedRefs.length || customEvidence.some((entry) => generatedRefs.includes(entry.ref))) reject("EVIDENCE_DUPLICATE");
    const eventFile = writeGenerated(generatedRoot, "terminal-event.json", {
      eventType: terminal.eventType,
      sequence: terminal.eventSequence,
      artifactAlias: artifactFacts.artifactAlias,
      revision: artifactFacts.revision,
      sha256: artifactEvidence.sha256,
      publicationRef: terminal.humanDecisionRef,
      ledgerSha256,
    }, created);
    const taskFile = writeGenerated(generatedRoot, "task.json", {
      taskAlias: latest.taskAlias,
      runAlias: latest.runAlias,
      attemptId: latest.attemptId,
    }, created);
    const reviewFile = writeGenerated(generatedRoot, "review.json", {
      reviewerPersonAlias: review.reviewerPersonAlias,
      artifactAlias: review.artifactAlias,
      revision: review.revision,
      decision: review.decision,
      seededDefectDetected: review.seededDefectDetected,
      publicationBlockedBeforeFix: review.publicationBlockedBeforeFix,
    }, created);
    let publicationFile = null;
    if (terminal.humanDecisionRef !== null) {
      const identities = object(facts.identities, "IDENTITY_FACTS");
      publicationFile = writeGenerated(generatedRoot, "publication.json", {
        decision: "publish",
        humanPersonAlias: identities.humanConfirmer?.personAlias,
        artifactAlias: artifactFacts.artifactAlias,
        revision: artifactFacts.revision,
        eventRef: terminal.eventRef,
      }, created);
    }

    const evidenceIndex = [
      { ref: `scenario:${facts.scenarioId}`, kind: "scenario", sha256: packet.contracts.scenarios.sha256, byteSize: packet.contracts.scenarios.byteSize, revision: 1, source: { type: "local", path: packet.contracts.scenarios.path } },
      { ref: `rubric:${rubricContract.value.rubricId}`, kind: "rubric", sha256: packet.contracts.rubric.sha256, byteSize: packet.contracts.rubric.byteSize, revision: 1, source: { type: "local", path: packet.contracts.rubric.path } },
      { ref: `issued:${packet.contracts.issued.sha256}`, kind: "issued-contract", sha256: packet.contracts.issued.sha256, byteSize: packet.contracts.issued.byteSize, revision: 1, source: { type: "local", path: packet.contracts.issued.path } },
      { ref: `release:${packet.binding.releaseId}`, kind: "release", sha256: packet.contracts.release.sha256, byteSize: packet.contracts.release.byteSize, revision: 1, source: { type: "local", path: packet.contracts.release.path } },
      ...customEvidence,
      fileEvidence(ledgerRef, "attempt-ledger", 1, ledgerFile),
      fileEvidence(terminal.eventRef, "event", terminal.eventSequence, eventFile),
      fileEvidence(`task:${latest.taskAlias}`, "task", 1, taskFile),
      fileEvidence(review.evidenceRef, "review", review.revision, reviewFile),
      ...(publicationFile ? [fileEvidence(terminal.humanDecisionRef, "publication", artifactFacts.revision, publicationFile)] : []),
    ];
    const metricsFacts = exactKeys(facts.metrics, ["manualHandoffs", "independentlyReviewedOutputs", "escapedDefects", "recovery", "adversarial"], "METRIC_FACTS");
    const dossier = {
      schemaVersion: "wedig.phase6.dossier.v1",
      scenarioId: facts.scenarioId,
      scenarioVersion: scenario.version,
      scenarioManifestSha256: packet.contracts.scenarios.sha256,
      issuedContractSha256: packet.contracts.issued.sha256,
      rubricSha256: packet.contracts.rubric.sha256,
      status: "completed",
      claimStatus: facts.claimStatus,
      identities: facts.identities,
      terminalOutcome: terminal,
      attempts: {
        denominator: records.length,
        registeredDenominator: records.length,
        ...counters,
        ledgerEvidenceRef: ledgerRef,
        ledgerSha256,
        records,
      },
      artifact: {
        ...artifactFacts,
        sha256: artifactEvidence.sha256,
        byteSize: artifactEvidence.byteSize,
      },
      review,
      versionBinding: packet.binding,
      evaluation: facts.evaluation,
      metrics: { elapsedMs, ...metricsFacts },
      injections: facts.injections,
      claims: facts.claims,
      evidenceIndex,
    };
    const outputBytes = Buffer.from(canonical(dossier));
    writeNew(outputFile, outputBytes);
    created.push(outputFile);
    writeNew(`${outputFile}.sha256`, `${digest(outputBytes)}\n`);
    created.push(`${outputFile}.sha256`);
    runValidator("dossier", ["--input", outputFile], proof, "DOSSIER_VALIDATION");
    writeAssemblyReceipt(
      outputFile,
      outputBytes,
      binding.packetFile,
      binding.proofSha256,
      packet,
      "dossier",
      facts.scenarioId,
      created,
    );
    return { status: "ok", mode: "dossier", scenarioId: facts.scenarioId, output: safeRelative(outputFile, "OUTPUT_PATH"), sha256: digest(outputBytes) };
  } catch (cause) {
    for (const file of created.reverse()) rmSync(file, { force: true });
    rmSync(generatedRoot, { recursive: true, force: true });
    throw cause;
  }
}

function assembleJudge(facts, packet, proof, output, binding) {
  exactKeys(facts, JUDGE_FACT_KEYS, "FACTS_SCHEMA");
  if (facts.schemaVersion !== "wedig.phase6.judge-observations.v1" || facts.kind !== "judge-attempt") reject("FACTS_SCHEMA");
  rejectOperatorCompletionClaims("judge-attempt", facts);
  const start = Date.parse(facts.startedAt);
  const end = Date.parse(facts.completedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) reject("JUDGE_TIME");
  if (!Array.isArray(facts.steps) || facts.steps.length < 1 || !Array.isArray(facts.evidence) || facts.evidence.length < 1) reject("JUDGE_FACTS");
  const evidenceIndex = facts.evidence.map((entry) => {
    const item = exactKeys(entry, ["ref", "path"], "JUDGE_EVIDENCE");
    requiredString(item.ref, "JUDGE_EVIDENCE");
    const file = repoFile(item.path, "JUDGE_EVIDENCE");
    return { ref: item.ref, ...descriptor(file, "JUDGE_EVIDENCE") };
  });
  if (new Set(evidenceIndex.map((entry) => entry.ref)).size !== evidenceIndex.length) reject("JUDGE_EVIDENCE");
  const attempt = {
    schemaVersion: "wedig.phase6.judge-attempt.v1",
    attemptId: facts.attemptId,
    issuedContractSha256: packet.contracts.issued.sha256,
    releaseManifestSha256: packet.contracts.release.sha256,
    rubricSha256: packet.contracts.rubric.sha256,
    startedAt: facts.startedAt,
    completedAt: facts.completedAt,
    status: facts.status,
    elapsedMs: end - start,
    identity: facts.identity,
    steps: facts.steps.map((step, index) => ({ sequence: index + 1, ...step })),
    evidenceIndex,
    limitations: facts.limitations,
  };
  const outputFile = path.resolve(output);
  safeRelative(path.dirname(outputFile), "OUTPUT_PATH");
  const { receiptFile, receiptDigestFile } = receiptPaths(outputFile);
  if ([outputFile, `${outputFile}.sha256`, receiptFile, receiptDigestFile].some(existsSync)) reject("OUTPUT_EXISTS");
  const bytes = Buffer.from(canonical(attempt));
  const created = [];
  try {
    writeNew(outputFile, bytes);
    created.push(outputFile);
    writeNew(`${outputFile}.sha256`, `${digest(bytes)}\n`);
    created.push(`${outputFile}.sha256`);
    runValidator("judge-attempt", ["--input", outputFile, "--attempt-digest", `${outputFile}.sha256`], proof, "JUDGE_VALIDATION");
    writeAssemblyReceipt(
      outputFile,
      bytes,
      binding.packetFile,
      binding.proofSha256,
      packet,
      "judge-attempt",
      facts.attemptId,
      created,
    );
    return { status: "ok", mode: "judge-attempt", attemptId: facts.attemptId, output: safeRelative(outputFile, "OUTPUT_PATH"), sha256: digest(bytes) };
  } catch (cause) {
    for (const file of created.reverse()) rmSync(file, { force: true });
    throw cause;
  }
}

function assemble(packetFile, proofFile, factsFile, output) {
  const { proof, sha256: proofSha256 } = parseProof(proofFile);
  const packet = validatePacket(packetFile, proofSha256);
  validateIssued(proof);
  const facts = readJson(factsFile, "FACTS_FILE").value;
  if (containsPlaceholder(facts)) reject("PLACEHOLDER");
  const kind = object(facts, "FACTS_SCHEMA").kind;
  const binding = { packetFile, proofSha256 };
  if (kind === "dossier") return assembleDossier(facts, packet, proof, output, binding);
  if (kind === "judge-attempt") return assembleJudge(facts, packet, proof, output, binding);
  reject("FACTS_SCHEMA");
}

function detachedDescriptor(relativePath, code) {
  const file = repoFile(relativePath, code);
  const item = descriptor(file, code);
  let detached;
  try { detached = readFileSync(`${file}.sha256`, "utf8").trim(); } catch { reject(code); }
  if (!SHA256.test(detached) || detached !== item.sha256) reject(code);
  const digestItem = descriptor(`${file}.sha256`, code);
  return {
    ...item,
    digestPath: digestItem.path,
    digestSha256: digestItem.sha256,
  };
}

function validateAssemblyReceipt(outputFile, mode, id, packetSha256, proofSha256, issuedSha256) {
  const { receiptFile, receiptDigestFile } = receiptPaths(outputFile);
  if (!existsSync(receiptFile) || !existsSync(receiptDigestFile)) reject("RECEIPT_MISSING");
  const receiptBytes = readFileSync(receiptFile);
  const detached = readFileSync(receiptDigestFile, "utf8").trim();
  if (!SHA256.test(detached) || detached !== digest(receiptBytes)) reject("RECEIPT_DIGEST");
  let parsed;
  try {
    parsed = JSON.parse(receiptBytes.toString("utf8"));
  } catch {
    reject("RECEIPT_BINDING");
  }
  const receipt = exactKeys(parsed, [
    "schemaVersion", "scope", "mode", "id", "outputPath", "outputSha256",
    "operatorPacketSha256", "proofSha256", "issuedSha256",
  ], "RECEIPT_BINDING");
  const expectedOutputPath = safeRelative(outputFile, "RECEIPT_BINDING");
  if (receipt.schemaVersion !== "wedig.phase6.score-pack-receipt.v1" ||
    receipt.scope !== REDUCED_SCOPE || receipt.mode !== mode || receipt.id !== id ||
    receipt.outputPath !== expectedOutputPath || receipt.outputSha256 !== digest(readFileSync(outputFile)) ||
    receipt.operatorPacketSha256 !== packetSha256 || receipt.proofSha256 !== proofSha256 ||
    receipt.issuedSha256 !== issuedSha256) reject("RECEIPT_BINDING");
  return detachedDescriptor(safeRelative(receiptFile, "RECEIPT_BINDING"), "RECEIPT_DIGEST");
}

function validateManifestReceipt(value) {
  const item = exactKeys(value, ["path", "sha256", "byteSize", "digestPath", "digestSha256"], "REDUCED_MANIFEST");
  if (!item.path.endsWith(".receipt.json") || item.digestPath !== `${item.path}.sha256` ||
    !SHA256.test(item.sha256) || !SHA256.test(item.digestSha256) ||
    !Number.isInteger(item.byteSize) || item.byteSize < 1) reject("REDUCED_MANIFEST");
}

function validateReducedManifest(value, packetSha256) {
  const manifest = exactKeys(value, [
    "schemaVersion", "scope", "status", "sealedAt", "operatorPacket", "proofConfigSha256",
    "issuedContract", "counts", "dossiers", "judgeAttempt", "claimBoundary",
  ], "REDUCED_MANIFEST");
  if (manifest.schemaVersion !== "wedig.phase6.reduced-score-pack.v1" || manifest.scope !== REDUCED_SCOPE ||
    manifest.status !== "sealed-reduced" || !Number.isFinite(Date.parse(manifest.sealedAt)) ||
    manifest.operatorPacket.sha256 !== packetSha256 ||
    !equal(manifest.counts, { dossiers: 5, judgeAttempts: 1 }) ||
    !Array.isArray(manifest.dossiers) || manifest.dossiers.length !== 5 ||
    !equal(manifest.dossiers.map((entry) => entry.scenarioId), REDUCED_SCENARIOS) ||
    new Set(manifest.dossiers.map((entry) => entry.scenarioId)).size !== 5 ||
    manifest.dossiers.some((entry) => entry.operatorPacketSha256 !== packetSha256) ||
    manifest.judgeAttempt.operatorPacketSha256 !== packetSha256 || completionClaim(manifest.claimBoundary)) reject("REDUCED_MANIFEST");
  for (const entry of manifest.dossiers) validateManifestReceipt(entry.receipt);
  validateManifestReceipt(manifest.judgeAttempt.receipt);
  return manifest;
}

function finalizePack(packetFile, proofFile, indexFile, output) {
  const { proof, sha256: proofSha256 } = parseProof(proofFile);
  const packet = validatePacket(packetFile, proofSha256);
  validateIssued(proof);
  const packetBytes = readFileSync(packetFile);
  const packetSha256 = digest(packetBytes);
  const index = exactKeys(readJson(indexFile, "PACK_INDEX").value, [
    "schemaVersion", "scope", "packetSha256", "dossiers", "judgeAttempt",
  ], "PACK_INDEX");
  if (index.schemaVersion !== "wedig.phase6.reduced-pack-input.v1" || index.scope !== REDUCED_SCOPE ||
    index.packetSha256 !== packetSha256 || !Array.isArray(index.dossiers) || index.dossiers.length !== 5) reject("PACK_SET");
  const entries = index.dossiers.map((entry) => exactKeys(entry, ["scenarioId", "path"], "PACK_SET"));
  if (new Set(entries.map((entry) => entry.scenarioId)).size !== 5 ||
    !equal([...entries.map((entry) => entry.scenarioId)].sort(), [...REDUCED_SCENARIOS].sort())) reject("PACK_SET");
  const byScenario = new Map(entries.map((entry) => [entry.scenarioId, entry]));
  const dossierDescriptors = REDUCED_SCENARIOS.map((scenarioId) => {
    const entry = byScenario.get(scenarioId);
    const item = detachedDescriptor(entry.path, "OUTPUT_DIGEST");
    const outputFile = repoFile(entry.path, "OUTPUT_DIGEST");
    const value = readJson(outputFile, "OUTPUT_DIGEST").value;
    if (value.scenarioId !== scenarioId) reject("PACK_SET");
    const receipt = validateAssemblyReceipt(
      outputFile,
      "dossier",
      scenarioId,
      packetSha256,
      proofSha256,
      packet.contracts.issued.sha256,
    );
    rejectOperatorCompletionClaims("dossier", value);
    runValidator("dossier", ["--input", outputFile], proof, "DOSSIER_VALIDATION");
    return {
      scenarioId,
      claimStatus: value.claimStatus,
      attemptDenominator: value.attempts?.denominator,
      operatorPacketSha256: packetSha256,
      ...item,
      receipt,
    };
  });
  const judgeEntry = exactKeys(index.judgeAttempt, ["attemptId", "path"], "PACK_SET");
  const judgeDescriptor = detachedDescriptor(judgeEntry.path, "OUTPUT_DIGEST");
  const judgeOutputFile = repoFile(judgeEntry.path, "OUTPUT_DIGEST");
  const judgeValue = readJson(judgeOutputFile, "OUTPUT_DIGEST").value;
  if (judgeValue.attemptId !== judgeEntry.attemptId) reject("PACK_SET");
  const judgeReceipt = validateAssemblyReceipt(
    judgeOutputFile,
    "judge-attempt",
    judgeEntry.attemptId,
    packetSha256,
    proofSha256,
    packet.contracts.issued.sha256,
  );
  rejectOperatorCompletionClaims("judge-attempt", judgeValue);
  runValidator("judge-attempt", [
    "--input", judgeOutputFile,
    "--attempt-digest", `${judgeOutputFile}.sha256`,
  ], proof, "JUDGE_VALIDATION");
  const packetDescriptor = descriptor(packetFile, "PACKET_BINDING");
  const packetDigestDescriptor = descriptor(`${packetFile}.sha256`, "PACKET_BINDING");
  const manifest = {
    schemaVersion: "wedig.phase6.reduced-score-pack.v1",
    scope: REDUCED_SCOPE,
    status: "sealed-reduced",
    sealedAt: new Date().toISOString(),
    operatorPacket: {
      ...packetDescriptor,
      digestPath: packetDigestDescriptor.path,
      digestSha256: packetDigestDescriptor.sha256,
    },
    proofConfigSha256: proofSha256,
    issuedContract: {
      ...packet.contracts.issued,
      commit: proof.issuedCommit,
    },
    counts: { dossiers: 5, judgeAttempts: 1 },
    dossiers: dossierDescriptors,
    judgeAttempt: {
      attemptId: judgeValue.attemptId,
      status: judgeValue.status,
      elapsedMs: judgeValue.elapsedMs,
      operatorPacketSha256: packetSha256,
      ...judgeDescriptor,
      receipt: judgeReceipt,
    },
    claimBoundary: "Five reduced-score-pack dossiers and one judge attempt were revalidated; this is not the complete Phase 6 ten-WeDig/three-baseline aggregate.",
  };
  validateReducedManifest(manifest, packetSha256);
  const outputFile = path.resolve(output);
  safeRelative(path.dirname(outputFile), "OUTPUT_PATH");
  if (existsSync(outputFile) || existsSync(`${outputFile}.sha256`)) reject("OUTPUT_EXISTS");
  const bytes = Buffer.from(canonical(manifest));
  try {
    writeNew(outputFile, bytes);
    writeNew(`${outputFile}.sha256`, `${digest(bytes)}\n`);
    validateReducedManifest(readJson(outputFile, "REDUCED_MANIFEST").value, packetSha256);
    return { status: "ok", mode: "finalize", scope: REDUCED_SCOPE, output: safeRelative(outputFile, "OUTPUT_PATH"), sha256: digest(bytes) };
  } catch (cause) {
    rmSync(outputFile, { force: true });
    rmSync(`${outputFile}.sha256`, { force: true });
    throw cause;
  }
}

function parseCli(argv) {
  const [mode, ...rest] = argv;
  if (!["issue-draft", "prepare", "assemble", "finalize"].includes(mode)) reject("USAGE");
  const options = {};
  for (let index = 0; index < rest.length; index += 2) {
    const flag = rest[index];
    const value = rest[index + 1];
    if (!flag?.startsWith("--") || value === undefined || options[flag]) reject("USAGE");
    options[flag] = value;
  }
  const expected = mode === "issue-draft" ? ["--proof", "--issued-at", "--output"] :
    mode === "prepare" ? ["--proof", "--output"] :
      mode === "assemble" ? ["--packet", "--proof", "--facts", "--output"] :
        ["--packet", "--proof", "--index", "--output"];
  if (Object.keys(options).length !== expected.length || expected.some((key) => !options[key])) reject("USAGE");
  return { mode, options };
}

try {
  const { mode, options } = parseCli(process.argv.slice(2));
  const result = mode === "issue-draft" ? issueDraft(options["--proof"], options["--issued-at"], options["--output"]) :
    mode === "prepare" ? prepare(options["--proof"], options["--output"]) :
      mode === "assemble" ? assemble(options["--packet"], options["--proof"], options["--facts"], options["--output"]) :
        finalizePack(options["--packet"], options["--proof"], options["--index"], options["--output"]);
  process.stdout.write(`${JSON.stringify(result)}\n`);
} catch (cause) {
  const code = cause instanceof ScorePackError ? cause.code : "INTERNAL";
  process.stderr.write(`PHASE6_SCORE_PACK_INVALID:${code}\n`);
  process.exitCode = 1;
}
