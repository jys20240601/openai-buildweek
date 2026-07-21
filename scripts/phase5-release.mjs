import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";

const MANIFEST = "release/wedig-release.json";
const DIGEST = `${MANIFEST}.sha256`;
const CI_EVIDENCE = ".planning/phases/05-durable-deployment-onboarding-and-release-freeze/05-CI-EVIDENCE.json";
const RELEASE_REPORT = ".planning/phases/05-durable-deployment-onboarding-and-release-freeze/05-RELEASE.md";
const EXTERNAL_UAT = ".planning/phases/05-durable-deployment-onboarding-and-release-freeze/05-EXTERNAL-UAT.md";
const ARTIFACT_NAME = "phase5-node22-evidence";
const WORKFLOW_PATH = ".github/workflows/ci.yml";
const EXACT_NODE_VERSION = "22.23.1";
const FREEZE_STAGE_DIR = ".data/phase5-freeze";
const FREEZE_TRANSACTION = `${FREEZE_STAGE_DIR}/transaction.json`;
const VERSION_KEYS = ["app", "connector", "node", "codex", "modelPolicy", "schema", "rubric"];
const CHECK_KEYS = ["application", "database", "artifactStorage", "connectorCompatibility", "publicOrigin"];
const REQUIRED_SOURCE_FILES = [
  "scripts/phase5-release.mjs",
  "scripts/phase5-ops-fixtures.cjs",
  "scripts/classroom-status.ps1",
  "scripts/wedig-production-task.ps1",
  "scripts/phase5-external-uat.mjs",
  "scripts/wedig-scheduler-roundtrip.ps1",
  "scripts/phase5-backup-restore.mjs",
  "scripts/phase5-trace-export.mjs",
  "scripts/phase5-load.mjs",
  "package.json",
  WORKFLOW_PATH,
];
const CANDIDATE_DIRTY_ALLOWLIST = new Set([MANIFEST, DIGEST, CI_EVIDENCE, RELEASE_REPORT]);
const FREEZE_STAGE_FILES = [
  FREEZE_TRANSACTION,
  `${FREEZE_STAGE_DIR}/candidate.json`,
  `${FREEZE_STAGE_DIR}/candidate.json.sha256`,
  `${FREEZE_STAGE_DIR}/frozen.json`,
  `${FREEZE_STAGE_DIR}/frozen.json.sha256`,
  `${FREEZE_STAGE_DIR}/external-uat.md`,
  `${FREEZE_STAGE_DIR}/readiness-settings.json`,
];
const FREEZE_DIRTY_ALLOWLIST = new Set([...CANDIDATE_DIRTY_ALLOWLIST, EXTERNAL_UAT, ...FREEZE_STAGE_FILES]);
const EVIDENCE_COMMIT_ALLOWLIST = new Set([MANIFEST, DIGEST, CI_EVIDENCE]);
const COMPATIBILITY = {
  node: ">=22.16.0 <25.0.0",
  codex: ">=0.144.0 <1.0.0",
  connector: ">=1.0.0 <2.0.0",
};
const SHA40 = /^[a-f0-9]{40}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const POWERSHELL = process.platform === "win32" ? "powershell.exe" : "pwsh";
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._+:-]{0,199}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

function reject(code) {
  throw new Error(code);
}

function gitRoot() {
  const result = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: process.cwd(), encoding: "utf8" });
  if (result.status !== 0) reject("not-git-workspace");
  return realpathSync(result.stdout.trim());
}

const root = gitRoot();

function absolute(relative) {
  const target = path.resolve(root, relative);
  const rel = path.relative(root, target);
  if (rel.startsWith("..") || path.isAbsolute(rel)) reject("unsafe-release-path");
  return target;
}

function git(args, { allowFailure = false } = {}) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (!allowFailure && result.status !== 0) reject("git-operation-failed");
  return result;
}

function resolveCommit(reference) {
  const result = git(["rev-parse", "--verify", `${reference}^{commit}`]);
  const commit = result.stdout.trim().toLowerCase();
  if (!SHA40.test(commit)) reject("invalid-commit");
  return commit;
}

function changedPaths() {
  const values = new Set();
  for (const args of [
    ["diff", "--name-only", "-z"],
    ["diff", "--cached", "--name-only", "-z"],
    ["ls-files", "--others", "--exclude-standard", "-z"],
  ]) {
    for (const value of git(args).stdout.split("\0").filter(Boolean)) values.add(value.replaceAll("\\", "/"));
  }
  return [...values].sort();
}

function assertDirtyAllowlist(allowed) {
  const rejected = changedPaths().filter((entry) => !allowed.has(entry));
  if (rejected.length) reject("dirty-source");
}

function exactKeys(value, expected) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index]);
}

function safeIdentifier(value) {
  return typeof value === "string" && IDENTIFIER.test(value);
}

function iso(value) {
  return typeof value === "string" && ISO.test(value) && Number.isFinite(Date.parse(value));
}

function canonical(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function nowMs() {
  const override = process.env.WEDIG_RELEASE_TEST_NOW;
  if (!override) return Date.now();
  if (readJson(absolute("package.json"), "unsafe-test-hook")?.name !== "phase5-release-safety" || !iso(override)) reject("unsafe-test-hook");
  return Date.parse(override);
}

function samePath(left, right) {
  const normalizedLeft = path.resolve(left), normalizedRight = path.resolve(right);
  return process.platform === "win32"
    ? normalizedLeft.toLowerCase() === normalizedRight.toLowerCase()
    : normalizedLeft === normalizedRight;
}

function externalFile(target, code) {
  if (!path.isAbsolute(target) || !existsSync(target)) reject(code);
  let canonicalPath;
  try {
    if (lstatSync(path.resolve(target)).isSymbolicLink()) reject(code);
    canonicalPath = realpathSync(target);
  } catch {
    reject(code);
  }
  const relative = path.relative(root, canonicalPath);
  if ((!relative.startsWith("..") && !path.isAbsolute(relative)) || !lstatSync(canonicalPath).isFile()) reject(code);
  return canonicalPath;
}

function atomicWrite(target, bytes) {
  mkdirSync(path.dirname(target), { recursive: true });
  const temporary = `${target}.${process.pid}-${randomBytes(6).toString("hex")}.tmp`;
  writeFileSync(temporary, bytes, { encoding: typeof bytes === "string" ? "utf8" : undefined, flag: "wx" });
  renameSync(temporary, target);
}

function readJson(target, code) {
  try {
    return JSON.parse(readFileSync(target, "utf8"));
  } catch {
    reject(code);
  }
}

function parseManifest(value, expectedFrozen) {
  const keys = ["schemaVersion", "releaseId", "frozen", "createdAt", "frozenAt", "sourceCommit", "buildId", "versions", "compatibility"];
  if (!exactKeys(value, keys) || value.schemaVersion !== 1 || typeof value.frozen !== "boolean" ||
    !safeIdentifier(value.releaseId) || !safeIdentifier(value.buildId) || !SHA40.test(value.sourceCommit) || !iso(value.createdAt) ||
    !exactKeys(value.versions, VERSION_KEYS) || VERSION_KEYS.some((key) => !safeIdentifier(value.versions[key])) ||
    !exactKeys(value.compatibility, Object.keys(COMPATIBILITY)) || Object.keys(COMPATIBILITY).some((key) => value.compatibility[key] !== COMPATIBILITY[key])) reject("invalid-manifest");
  if (value.frozen ? !iso(value.frozenAt) : value.frozenAt !== null) reject("invalid-manifest-state");
  if (expectedFrozen !== undefined && value.frozen !== expectedFrozen) reject("wrong-manifest-stage");
  return value;
}

function readManifest(expectedFrozen) {
  const bytes = readFileSync(absolute(MANIFEST), "utf8");
  const digest = readFileSync(absolute(DIGEST), "utf8").trim().toLowerCase();
  if (!SHA256.test(digest) || digest !== sha256(bytes)) reject("manifest-digest-mismatch");
  return { bytes, digest, manifest: parseManifest(JSON.parse(bytes), expectedFrozen) };
}

function assertSourceFiles(commit) {
  for (const relative of REQUIRED_SOURCE_FILES) {
    if (git(["cat-file", "-e", `${commit}:${relative}`], { allowFailure: true }).status !== 0) reject("untracked-release-source");
  }
}

function options(args, allowed, required = []) {
  const parsed = {};
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index];
    const value = args[index + 1];
    if (!key?.startsWith("--") || value === undefined || !allowed.includes(key) || parsed[key] !== undefined) reject("invalid-options");
    parsed[key] = value;
  }
  if (required.some((key) => parsed[key] === undefined)) reject("missing-options");
  return parsed;
}

function proofOptions(args, allowed, required = []) {
  const trace = [], footage = [], ordinary = [];
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index], value = args[index + 1];
    if (!key?.startsWith("--") || value === undefined) reject("invalid-options");
    if (key === "--trace-file") trace.push(value);
    else if (key === "--footage-file") footage.push(value);
    else ordinary.push(key, value);
  }
  if (trace.length > 1) reject("trace-proof-input");
  return { parsed: options(ordinary, allowed, required), trace: trace[0], footage };
}

function verifyCandidate() {
  assertDirtyAllowlist(CANDIDATE_DIRTY_ALLOWLIST);
  const candidate = readManifest(false);
  const head = resolveCommit("HEAD");
  if (git(["merge-base", "--is-ancestor", candidate.manifest.sourceCommit, head], { allowFailure: true }).status !== 0) reject("source-not-ancestor");
  assertSourceFiles(candidate.manifest.sourceCommit);
  return candidate;
}

function prepare(args) {
  const flags = ["--source-commit", "--release-id", "--build-id", "--app-version", "--connector-version", "--node-version", "--codex-version", "--model-policy-version", "--schema-version", "--rubric-version", "--created-at"];
  const value = options(args, flags, flags);
  assertDirtyAllowlist(new Set());
  const sourceCommit = resolveCommit(value["--source-commit"]);
  if (sourceCommit !== resolveCommit("HEAD")) reject("source-not-head");
  assertSourceFiles(sourceCommit);
  const manifest = parseManifest({
    schemaVersion: 1,
    releaseId: value["--release-id"],
    frozen: false,
    createdAt: value["--created-at"],
    frozenAt: null,
    sourceCommit,
    buildId: value["--build-id"],
    versions: {
      app: value["--app-version"],
      connector: value["--connector-version"],
      node: value["--node-version"],
      codex: value["--codex-version"],
      modelPolicy: value["--model-policy-version"],
      schema: value["--schema-version"],
      rubric: value["--rubric-version"],
    },
    compatibility: COMPATIBILITY,
  }, false);
  if (manifest.versions.node !== EXACT_NODE_VERSION) reject("candidate-node-not-exact");
  const bytes = canonical(manifest);
  atomicWrite(absolute(MANIFEST), bytes);
  atomicWrite(absolute(DIGEST), `${sha256(bytes)}\n`);
  process.stdout.write(`${canonical({ sourceCommit, manifestSha256: sha256(bytes), releaseId: manifest.releaseId })}`);
}

const CI_RECEIPT_KEYS = ["schemaVersion", "artifactName", "workflowPath", "eventName", "branch", "headSha", "runId", "runAttempt", "conclusion", "runner", "nodeVersion", "nodeExecutableSha256", "steps", "completedAt"];
const CI_KEYS = [...CI_RECEIPT_KEYS, "repository", "artifactId", "artifactExpiresAt", "ciReceiptSha256"];
const STEP_KEYS = ["npmCi", "dependencyTree", "chromiumInstall", "testRelease", "schedulerRoundTrip"];

function validateCiReceipt(value, expected = {}) {
  if (!exactKeys(value, CI_RECEIPT_KEYS) || value.schemaVersion !== 1 || value.artifactName !== ARTIFACT_NAME || value.workflowPath !== WORKFLOW_PATH ||
    value.eventName !== "push" || value.conclusion !== "success" || !/^phase5-candidate\/[a-f0-9]{12}$/.test(value.branch) ||
    !SHA40.test(value.headSha) || value.branch !== `phase5-candidate/${value.headSha.slice(0, 12)}` ||
    !Number.isSafeInteger(value.runId) || value.runId < 1 || !Number.isSafeInteger(value.runAttempt) || value.runAttempt < 1 ||
    !iso(value.completedAt) ||
    !exactKeys(value.runner, ["os", "architecture"]) || value.runner.os !== "Windows" || !safeIdentifier(value.runner.architecture) ||
    value.nodeVersion !== `v${EXACT_NODE_VERSION}` || !SHA256.test(value.nodeExecutableSha256) ||
    !exactKeys(value.steps, STEP_KEYS) || STEP_KEYS.some((key) => value.steps[key] !== "passed")) reject("invalid-ci-evidence");
  if (expected.sourceCommit && value.headSha !== expected.sourceCommit) reject("ci-source-mismatch");
  if (expected.branch && value.branch !== expected.branch) reject("ci-branch-mismatch");
  if (expected.runId && value.runId !== expected.runId) reject("ci-run-mismatch");
  if (expected.runAttempt && value.runAttempt !== expected.runAttempt) reject("ci-attempt-mismatch");
  if (expected.manifestNode && value.nodeVersion !== `v${expected.manifestNode}`) reject("ci-node-mismatch");
  return value;
}

function validateCiEvidence(value, expected = {}) {
  if (!exactKeys(value, CI_KEYS)) reject("invalid-ci-evidence");
  const { repository, artifactId, artifactExpiresAt, ciReceiptSha256, ...receipt } = value;
  validateCiReceipt(receipt, expected);
  if (typeof repository !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository) ||
    !Number.isSafeInteger(artifactId) || artifactId < 1 || !iso(artifactExpiresAt) || !SHA256.test(ciReceiptSha256) ||
    ciReceiptSha256 !== sha256(canonical(receipt)) ||
    Date.parse(artifactExpiresAt) <= Date.now() || Date.parse(artifactExpiresAt) <= Date.parse(receipt.completedAt)) reject("invalid-ci-evidence");
  if (expected.repository && repository !== expected.repository) reject("ci-repository-mismatch");
  return value;
}

function githubRepository() {
  const remote = git(["remote", "get-url", "origin"]).stdout.trim();
  const match = remote.match(/github\.com(?::|\/)([^/]+)\/([^/]+)$/i);
  if (!match) reject("github-repository");
  return `${match[1]}/${match[2].replace(/\.git$/i, "")}`;
}

function gh(args, code) {
  const executableOverride = process.env.WEDIG_GH_EXECUTABLE;
  const prefixOverride = process.env.WEDIG_GH_PREFIX;
  if ((executableOverride || prefixOverride) && readJson(absolute("package.json"), "unsafe-test-hook")?.name !== "phase5-release-safety") reject("unsafe-test-hook");
  const executable = executableOverride || "gh";
  const prefix = prefixOverride ? [prefixOverride] : [];
  const result = spawnSync(executable, [...prefix, ...args], { cwd: root, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  if (result.status !== 0) reject(code);
  return result.stdout;
}

function ghBytes(args, code) {
  const executableOverride = process.env.WEDIG_GH_EXECUTABLE;
  const prefixOverride = process.env.WEDIG_GH_PREFIX;
  if ((executableOverride || prefixOverride) && readJson(absolute("package.json"), "unsafe-test-hook")?.name !== "phase5-release-safety") reject("unsafe-test-hook");
  const executable = executableOverride || "gh";
  const prefix = prefixOverride ? [prefixOverride] : [];
  const result = spawnSync(executable, [...prefix, ...args], { cwd: root, encoding: null, maxBuffer: 16 * 1024 * 1024 });
  if (result.status !== 0) reject(`${code}-exec`);
  if (!Buffer.isBuffer(result.stdout) || result.stdout.length < 1) reject(`${code}-empty`);
  return result.stdout;
}

function expandArtifactArchive(directory, artifactId, bytes) {
  const archive = path.join(directory, `.artifact-${artifactId}.zip`);
  writeFileSync(archive, bytes, { flag: "wx" });
  const result = spawnSync(POWERSHELL, ["-NoProfile", "-NonInteractive", "-Command",
    "Expand-Archive -LiteralPath $env:WEDIG_ARCHIVE_PATH -DestinationPath $env:WEDIG_ARCHIVE_DIRECTORY -Force"], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, WEDIG_ARCHIVE_PATH: archive, WEDIG_ARCHIVE_DIRECTORY: directory },
  });
  rmSync(archive, { force: true });
  if (result.status !== 0) reject("ci-artifact-expand");
}

function ghJson(args, code) {
  try {
    return JSON.parse(gh(args, code));
  } catch {
    reject(code);
  }
}

function validateAuthenticatedRun(run, value) {
  if (run?.id !== value.runId || run?.run_attempt !== value.runAttempt || run?.event !== "push" || run?.head_branch !== value.branch ||
    run?.head_sha !== value.headSha || run?.status !== "completed" || run?.conclusion !== "success" || run?.path !== WORKFLOW_PATH) reject("ci-run-metadata");
}

function validateAuthenticatedArtifact(artifact, value) {
  if (artifact?.id !== value.artifactId || artifact?.name !== ARTIFACT_NAME || artifact?.expired !== false ||
    artifact?.expires_at !== value.artifactExpiresAt || Date.parse(artifact.expires_at) <= Date.now() ||
    artifact?.workflow_run?.id !== value.runId || artifact?.workflow_run?.head_sha !== value.headSha) reject("ci-artifact-metadata");
}

function receiptFromArtifactArchive(repository, value) {
  const directory = mkdtempSync(path.join(tmpdir(), "wedig-ci-receipt-"));
  try {
    const archive = ghBytes(["api", `repos/${repository}/actions/artifacts/${value.artifactId}/zip`], "ci-artifact-download");
    expandArtifactArchive(directory, value.artifactId, archive);
    const entries = readdirSync(directory);
    if (entries.length !== 1 || entries[0] !== `${ARTIFACT_NAME}.json`) reject("ci-artifact-cardinality");
    const target = path.join(directory, entries[0]);
    if (!lstatSync(target).isFile() || lstatSync(target).isSymbolicLink()) reject("invalid-ci-artifact");
    return readJson(target, "invalid-ci-json");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function authenticateCiEvidence(value, expected = {}) {
  const repository = githubRepository();
  validateCiEvidence(value, { ...expected, repository });
  const endpoint = `repos/${repository}/actions/runs/${value.runId}`;
  validateAuthenticatedRun(ghJson(["api", endpoint], "ci-run-query"), value);
  validateAuthenticatedArtifact(ghJson(["api", `repos/${repository}/actions/artifacts/${value.artifactId}`], "ci-artifact-query"), value);
  const { repository: ignoredRepository, artifactId: ignoredArtifactId, artifactExpiresAt: ignoredExpiry,
    ciReceiptSha256: ignoredReceiptSha256, ...canonicalReceipt } = value;
  void ignoredRepository; void ignoredArtifactId; void ignoredExpiry; void ignoredReceiptSha256;
  const downloadedReceipt = validateCiReceipt(receiptFromArtifactArchive(repository, value), expected);
  if (canonical(downloadedReceipt) !== canonical(canonicalReceipt) ||
    value.ciReceiptSha256 !== sha256(canonical(downloadedReceipt))) reject("ci-artifact-receipt-mismatch");
  return value;
}

function ingestCiEvidence(args) {
  const parsed = options(args, ["--download-dir", "--source-commit", "--branch", "--run-id", "--run-attempt"], ["--download-dir", "--source-commit", "--branch", "--run-id", "--run-attempt"]);
  const sourceCommit = resolveCommit(parsed["--source-commit"]);
  const runId = Number(parsed["--run-id"]), runAttempt = Number(parsed["--run-attempt"]);
  if (!Number.isSafeInteger(runId) || runId < 1 || !Number.isSafeInteger(runAttempt) || runAttempt < 1) reject("invalid-ci-selector");
  assertDirtyAllowlist(CANDIDATE_DIRTY_ALLOWLIST);
  const candidate = readManifest(false);
  if (candidate.manifest.sourceCommit !== sourceCommit || candidate.manifest.versions.node !== EXACT_NODE_VERSION) reject("ci-source-mismatch");
  let directory;
  try {
    directory = realpathSync(path.resolve(parsed["--download-dir"]));
  } catch {
    reject("ci-download-directory");
  }
  if (!lstatSync(directory).isDirectory() || lstatSync(directory).isSymbolicLink() || readdirSync(directory).length !== 0) reject("ci-download-not-empty");
  const repository = githubRepository(), endpoint = `repos/${repository}/actions/runs/${runId}`;
  const run = ghJson(["api", endpoint], "ci-run-query");
  validateAuthenticatedRun(run, { runId, runAttempt, branch: parsed["--branch"], headSha: sourceCommit });
  const artifactList = ghJson(["api", `${endpoint}/artifacts`, "--paginate", "--slurp"], "ci-artifact-query");
  const artifactPages = Array.isArray(artifactList) ? artifactList : [artifactList];
  const artifacts = artifactPages.flatMap((page) => Array.isArray(page?.artifacts) ? page.artifacts : [])
    .filter((artifact) => artifact?.name === ARTIFACT_NAME);
  if (artifacts.length !== 1) reject("ci-artifact-cardinality");
  const artifact = artifacts[0];
  if (!Number.isSafeInteger(artifact?.id) || artifact.id < 1 || artifact.expired !== false || !iso(artifact.expires_at) ||
    Date.parse(artifact.expires_at) <= Date.now() || artifact?.workflow_run?.id !== runId || artifact?.workflow_run?.head_sha !== sourceCommit) reject("ci-artifact-expired");
  const archiveBytes = ghBytes(["api", `repos/${repository}/actions/artifacts/${artifact.id}/zip`], "ci-artifact-download");
  expandArtifactArchive(directory, artifact.id, archiveBytes);
  const entries = readdirSync(directory);
  if (entries.length !== 1 || entries[0] !== `${ARTIFACT_NAME}.json`) reject("ci-artifact-cardinality");
  const input = path.join(directory, entries[0]);
  if (!lstatSync(input).isFile() || lstatSync(input).isSymbolicLink()) reject("invalid-ci-artifact");
  const receipt = validateCiReceipt(readJson(input, "invalid-ci-json"), {
    sourceCommit,
    branch: parsed["--branch"],
    runId,
    runAttempt,
    manifestNode: candidate.manifest.versions.node,
  });
  const value = validateCiEvidence({ ...receipt, repository, artifactId: artifact.id, artifactExpiresAt: artifact.expires_at,
    ciReceiptSha256: sha256(canonical(receipt)) }, {
    sourceCommit,
    branch: parsed["--branch"],
    runId,
    runAttempt,
    manifestNode: candidate.manifest.versions.node,
    repository,
  });
  atomicWrite(absolute(CI_EVIDENCE), canonical(value));
  process.stdout.write(canonical(value));
}

function verifyCi(args) {
  const fromManifest = args.filter((value) => value === "--source-commit-from-manifest").length;
  const filtered = args.filter((value) => value !== "--source-commit-from-manifest");
  if (fromManifest > 1) reject("invalid-options");
  const parsed = options(filtered, ["--source-commit", "--input"]);
  if ((parsed["--source-commit"] === undefined) === (fromManifest === 0)) reject("missing-source-commit");
  const manifest = readManifest().manifest;
  const sourceCommit = fromManifest ? manifest.sourceCommit : resolveCommit(parsed["--source-commit"]);
  if (sourceCommit !== manifest.sourceCommit) reject("ci-source-mismatch");
  const input = path.resolve(parsed["--input"] || absolute(CI_EVIDENCE));
  const value = authenticateCiEvidence(readJson(input, "invalid-ci-json"), { sourceCommit, manifestNode: manifest.versions.node });
  process.stdout.write(canonical(value));
}

function reportState() {
  const raw = readFileSync(absolute(RELEASE_REPORT), "utf8");
  const match = raw.match(/```json\s+([\s\S]*?)\s+```/);
  if (!match) reject("invalid-release-report");
  const value = JSON.parse(match[1]);
  if (!exactKeys(value, ["schemaVersion", "sourceCommit", "evidenceCommit"]) || value.schemaVersion !== 1 || !SHA40.test(value.sourceCommit) || !SHA40.test(value.evidenceCommit)) reject("invalid-release-report");
  return value;
}

function committedCiEvidence(state, manifest) {
  const live = readFileSync(absolute(CI_EVIDENCE), "utf8");
  const archived = git(["show", `${state.evidenceCommit}:${CI_EVIDENCE}`]).stdout;
  if (live !== archived) reject("ci-evidence-drift");
  return authenticateCiEvidence(JSON.parse(live), { sourceCommit: manifest.sourceCommit, manifestNode: manifest.versions.node });
}

function recordEvidenceCommit(args) {
  const parsed = options(args, ["--evidence-commit"], ["--evidence-commit"]);
  assertDirtyAllowlist(CANDIDATE_DIRTY_ALLOWLIST);
  const { manifest } = readManifest(false);
  const evidenceCommit = resolveCommit(parsed["--evidence-commit"]);
  if (evidenceCommit === manifest.sourceCommit || evidenceCommit !== resolveCommit("HEAD") ||
    git(["merge-base", "--is-ancestor", manifest.sourceCommit, evidenceCommit], { allowFailure: true }).status !== 0) reject("invalid-evidence-commit");
  const commits = git(["rev-list", "--reverse", "--parents", `${manifest.sourceCommit}..${evidenceCommit}`]).stdout.trim().split(/\r?\n/).filter(Boolean);
  for (const row of commits) {
    const parts = row.trim().split(/\s+/);
    if (parts.length !== 2) reject("evidence-commit-paths");
    const changed = git(["diff-tree", "--no-commit-id", "--name-only", "--no-renames", "-r", parts[0]]).stdout.split(/\r?\n/).filter(Boolean).map((entry) => entry.replaceAll("\\", "/"));
    if (changed.some((entry) => !EVIDENCE_COMMIT_ALLOWLIST.has(entry))) reject("evidence-commit-paths");
  }
  const archived = git(["show", `${evidenceCommit}:${MANIFEST}`]).stdout;
  if (archived !== readFileSync(absolute(MANIFEST), "utf8")) reject("evidence-manifest-mismatch");
  authenticateCiEvidence(JSON.parse(git(["show", `${evidenceCommit}:${CI_EVIDENCE}`]).stdout), { sourceCommit: manifest.sourceCommit, manifestNode: manifest.versions.node });
  const state = { schemaVersion: 1, sourceCommit: manifest.sourceCommit, evidenceCommit };
  atomicWrite(absolute(RELEASE_REPORT), `# Phase 5 Release Evidence\n\n\`\`\`json\n${JSON.stringify(state, null, 2)}\n\`\`\`\n`);
  process.stdout.write(canonical({ sourceCommit: state.sourceCommit, evidenceCommit }));
}

function readEvidenceInput(target) {
  const raw = readFileSync(target, "utf8");
  const fenced = raw.match(/```json\s+([\s\S]*?)\s+```/);
  return { raw, value: JSON.parse(fenced ? fenced[1] : raw), fenced: Boolean(fenced) };
}

function renderEvidenceInput(input, value) {
  const json = JSON.stringify(value, null, 2);
  return input.fenced ? input.raw.replace(/```json\s+[\s\S]*?\s+```/, `\`\`\`json\n${json}\n\`\`\``) : `${json}\n`;
}

function writeEvidenceInput(target, input, value) {
  atomicWrite(target, renderEvidenceInput(input, value));
}

function existingPath(target, type, code) {
  if (typeof target !== "string" || !path.isAbsolute(target) || !existsSync(target)) reject(code);
  let canonicalPath;
  try {
    canonicalPath = realpathSync(target);
  } catch {
    reject(code);
  }
  const stats = lstatSync(canonicalPath);
  if (stats.isSymbolicLink() || (type === "file" ? !stats.isFile() : !stats.isDirectory())) reject(code);
  return canonicalPath;
}

function validateSettingsPath(settingsPath, manifest, ciEvidence) {
  const canonicalPath = externalFile(settingsPath, "SettingsPath-invalid");
  const raw = readFileSync(canonicalPath, "utf8"), value = readJson(canonicalPath, "SettingsPath-invalid");
  const keys = ["projectRoot", "outputDir", "port", "databasePath", "artifactRoot", "skipOAuthCheck", "startupTimeoutSeconds", "expectedBuildId", "expectedSchemaVersion", "localOrigin", "publicOrigin", "nodeExecutableSha256", "server", "tunnel"];
  if (!exactKeys(value, keys) || !exactKeys(value.server, ["executable", "arguments"]) ||
    !exactKeys(value.tunnel, ["executable", "configPath", "name", "arguments", "metricsUrl"])) reject("SettingsPath-schema");
  const projectRoot = existingPath(value.projectRoot, "directory", "SettingsPath-project");
  const databasePath = existingPath(value.databasePath, "file", "SettingsPath-database");
  const artifactRoot = existingPath(value.artifactRoot, "directory", "SettingsPath-artifacts");
  const serverExecutable = existingPath(value.server.executable, "file", "SettingsPath-server");
  const tunnelExecutable = existingPath(value.tunnel.executable, "file", "SettingsPath-tunnel");
  const tunnelConfig = existingPath(value.tunnel.configPath, "file", "SettingsPath-tunnel");
  const nextCli = path.join(root, "node_modules", "next", "dist", "bin", "next");
  const expectedServerArguments = [nextCli, "start", "--hostname", "0.0.0.0", "--port", "3108"];
  const expectedTunnelArguments = ["tunnel", "--config", tunnelConfig, "--metrics", "127.0.0.1:20242", "run", "wedig-prod"];
  const nodeVersionResult = spawnSync(serverExecutable, ["--version"], { cwd: root, encoding: "utf8", timeout: 5_000 });
  const nodeExecutableSha256 = sha256(readFileSync(serverExecutable));
  const exactNodeVersion = `v${EXACT_NODE_VERSION}`;
  const nodeVersionPattern = new RegExp(`^${exactNodeVersion.replaceAll(".", "\\.")}(?:\\r?\\n)?$`);
  const serverNodeVersion = nodeVersionResult.status === 0 && nodeVersionResult.stderr === "" &&
    nodeVersionPattern.test(nodeVersionResult.stdout) ? exactNodeVersion : "";
  if (!samePath(projectRoot, root) || !samePath(path.resolve(value.outputDir), path.join(root, "02. output")) || value.port !== 3108 ||
    value.skipOAuthCheck !== false || value.startupTimeoutSeconds !== 30 || value.expectedBuildId !== manifest.buildId ||
    value.expectedSchemaVersion !== Number(manifest.versions.schema) || value.localOrigin !== "http://127.0.0.1:3108" ||
    value.publicOrigin !== "https://wedig.dev" || !new Set(["node", "node.exe"]).has(path.basename(serverExecutable).toLowerCase()) || serverNodeVersion !== `v${EXACT_NODE_VERSION}` ||
    !SHA256.test(value.nodeExecutableSha256) || value.nodeExecutableSha256 !== nodeExecutableSha256 || value.nodeExecutableSha256 !== ciEvidence.nodeExecutableSha256 ||
    !Array.isArray(value.server.arguments) || JSON.stringify(value.server.arguments) !== JSON.stringify(expectedServerArguments) ||
    value.tunnel.name !== "wedig-prod" || value.tunnel.metricsUrl !== "http://127.0.0.1:20242/metrics" ||
    !Array.isArray(value.tunnel.arguments) || JSON.stringify(value.tunnel.arguments.map((entry, index) => index === 2 ? existingPath(entry, "file", "SettingsPath-tunnel") : entry)) !== JSON.stringify(expectedTunnelArguments)) reject("SettingsPath-contract");
  const identity = {
    taskName: "WeDig Production",
    taskPath: "\\",
    projectRoot,
    launcherPath: path.join(root, "scripts", "start-wedig-production.ps1"),
    powershellPath: path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
    port: 3108,
    settingsPath: canonicalPath,
    databasePath,
    artifactRoot,
    serverExecutable,
    nodeExecutableSha256,
    serverArguments: expectedServerArguments,
    tunnelExecutable,
    tunnelConfig,
    tunnelArguments: expectedTunnelArguments,
    releaseId: manifest.releaseId,
    buildId: manifest.buildId,
    schemaVersion: manifest.versions.schema,
  };
  return {
    canonicalPath,
    settingsSha256: sha256(raw),
    taskIdentitySha256: sha256(canonical(identity)),
    serverNodeVersion,
    nodeExecutableSha256,
    readinessSettings: {
      baseUrl: value.localOrigin,
      publicOrigin: value.publicOrigin,
      dataPath: databasePath,
      artifactRoot,
      releaseManifestPath: absolute(MANIFEST),
      readinessPath: absolute(".data/wedig-readiness.json"),
      tunnelMetricsUrl: value.tunnel.metricsUrl,
      nodeExecutable: serverExecutable,
      nodeExecutableSha256,
      observedNodeVersion: manifest.versions.node,
      observedCodexVersion: manifest.versions.codex,
      observedConnectorVersion: manifest.versions.connector,
    },
  };
}

function powershellJson(args, failureCode = "task-status-failed", extraEnvironment = {}) {
  const executableOverride = process.env.WEDIG_POWERSHELL_EXECUTABLE;
  const prefixOverride = process.env.WEDIG_POWERSHELL_PREFIX;
  if ((executableOverride || prefixOverride) && readJson(absolute("package.json"), "unsafe-test-hook")?.name !== "phase5-release-safety") reject("unsafe-test-hook");
  const executable = executableOverride || "powershell.exe";
  const prefix = prefixOverride ? [prefixOverride] : [];
  const result = spawnSync(executable, [...prefix, ...args], { cwd: root, encoding: "utf8", env: { ...process.env, ...extraEnvironment } });
  if (result.status !== 0) reject(failureCode);
  let value;
  try {
    value = JSON.parse(result.stdout.trim());
  } catch {
    reject(failureCode);
  }
  return value;
}

function taskStatus(settings) {
  const value = powershellJson(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", absolute("scripts/wedig-production-task.ps1"),
    "-Mode", "Status", "-SettingsPath", settings.canonicalPath, "-Json"]);
  if (!exactKeys(value, ["mode", "taskName", "exact", "changed"]) || value.mode !== "status" ||
    value.taskName !== "WeDig Production" || value.exact !== true || value.changed !== false) reject("task-status-invalid");
  return value;
}

const TASK_FACT_SCRIPT = [
  "$task=Get-ScheduledTask -TaskName $env:WEDIG_TASK_NAME -TaskPath $env:WEDIG_TASK_PATH -ErrorAction Stop",
  "$info=Get-ScheduledTaskInfo -TaskName $env:WEDIG_TASK_NAME -TaskPath $env:WEDIG_TASK_PATH -ErrorAction Stop",
  "$xml=Export-ScheduledTask -TaskName $env:WEDIG_TASK_NAME -TaskPath $env:WEDIG_TASK_PATH -ErrorAction Stop",
  "$action=($task.Actions|Select-Object Execute,Arguments,WorkingDirectory|ConvertTo-Json -Depth 4 -Compress)",
  "$boot=(Get-CimInstance Win32_OperatingSystem -ErrorAction Stop).LastBootUpTime.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')",
  "$machine=(Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Cryptography' -Name MachineGuid -ErrorAction Stop).MachineGuid",
  "$hasher=[Security.Cryptography.SHA256]::Create()",
  "try{$hash=$hasher.ComputeHash([Text.Encoding]::UTF8.GetBytes(\"$machine|$boot\"))}finally{$hasher.Dispose()}",
  "$bootId=-join($hash|ForEach-Object{$_.ToString('x2')})",
  "$result=[ordered]@{taskXmlBase64=[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($xml));actionBase64=[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($action));bootSessionId=$bootId;lastBootAt=$boot;lastRunAt=$info.LastRunTime.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ');lastTaskResult=[int64]$info.LastTaskResult}",
  "$result|ConvertTo-Json -Compress",
].join(";");

function boundedBase64(value, maximum, code) {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) reject(code);
  const bytes = Buffer.from(value, "base64");
  if (!bytes.length || bytes.length > maximum || bytes.toString("base64") !== value) reject(code);
  return bytes;
}

function liveTaskFacts(settings) {
  taskStatus(settings);
  const value = powershellJson(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", TASK_FACT_SCRIPT],
    "task-proof-facts", { WEDIG_TASK_NAME: "WeDig Production", WEDIG_TASK_PATH: "\\" });
  if (!exactKeys(value, ["taskXmlBase64", "actionBase64", "bootSessionId", "lastBootAt", "lastRunAt", "lastTaskResult"]) ||
    !SHA256.test(value.bootSessionId) || !iso(value.lastBootAt) || !iso(value.lastRunAt) ||
    !Number.isSafeInteger(value.lastTaskResult)) reject("task-proof-facts");
  return {
    taskXmlSha256: sha256(boundedBase64(value.taskXmlBase64, 1024 * 1024, "task-proof-facts")),
    actionSha256: sha256(boundedBase64(value.actionBase64, 64 * 1024, "task-proof-facts")),
    bootSessionId: value.bootSessionId,
    lastBootAt: value.lastBootAt,
    lastRunAt: value.lastRunAt,
    lastTaskResult: value.lastTaskResult,
  };
}

function captureTaskProof(args) {
  const parsed = options(args, ["--SettingsPath", "--output"], ["--SettingsPath", "--output"]);
  const candidate = readManifest(false);
  const ciEvidence = authenticateCiEvidence(readJson(absolute(CI_EVIDENCE), "invalid-ci-json"), {
    sourceCommit: candidate.manifest.sourceCommit,
    manifestNode: candidate.manifest.versions.node,
  });
  const settings = validateSettingsPath(parsed["--SettingsPath"], candidate.manifest, ciEvidence);
  const output = path.resolve(parsed["--output"]), relative = path.relative(root, output);
  if (!path.isAbsolute(parsed["--output"]) || (!relative.startsWith("..") && !path.isAbsolute(relative)) || existsSync(output)) reject("task-proof-output");
  const facts = liveTaskFacts(settings);
  const receipt = {
    schemaVersion: 1,
    observedAt: new Date(nowMs()).toISOString(),
    releaseId: candidate.manifest.releaseId,
    buildId: candidate.manifest.buildId,
    settingsSha256: settings.settingsSha256,
    taskIdentitySha256: settings.taskIdentitySha256,
    serverNodeVersion: settings.serverNodeVersion,
    nodeExecutableSha256: settings.nodeExecutableSha256,
    ...facts,
    status: "exact",
  };
  atomicWrite(output, canonical(receipt));
  process.stdout.write(canonical(receipt));
}

function taskProof(target, settings, manifest, code) {
  const value = readJson(externalFile(target, code), code);
  if (!exactKeys(value, ["schemaVersion", "observedAt", "releaseId", "buildId", "settingsSha256", "taskIdentitySha256", "serverNodeVersion", "nodeExecutableSha256", "taskXmlSha256", "actionSha256", "bootSessionId", "lastBootAt", "lastRunAt", "lastTaskResult", "status"]) ||
    value.schemaVersion !== 1 || !iso(value.observedAt) || value.releaseId !== manifest.releaseId || value.buildId !== manifest.buildId ||
    value.settingsSha256 !== settings.settingsSha256 || value.taskIdentitySha256 !== settings.taskIdentitySha256 || value.serverNodeVersion !== `v${EXACT_NODE_VERSION}` ||
    value.nodeExecutableSha256 !== settings.nodeExecutableSha256 ||
    !SHA256.test(value.taskXmlSha256) || !SHA256.test(value.actionSha256) || !SHA256.test(value.bootSessionId) || !iso(value.lastBootAt) ||
    !iso(value.lastRunAt) || !Number.isSafeInteger(value.lastTaskResult) || value.status !== "exact") reject(code);
  return value;
}

function validateReadinessValue(value, releaseId, mode, requireFresh = true) {
  if (value.mode !== mode || value.schemaVersion !== 1 || value.releaseId !== releaseId || value.ready !== true || !Array.isArray(value.rows) || value.rows.length !== CHECK_KEYS.length ||
    CHECK_KEYS.some((key) => !value.rows.some((row) => exactKeys(row, ["key", "state"]) && row.key === key && row.state === "ready"))) reject("candidate-readiness-invalid");
  if (!iso(value.observedAt) || (requireFresh && Math.abs(nowMs() - Date.parse(value.observedAt)) > 5 * 60_000)) reject("candidate-readiness-stale");
  return value;
}

function validateReadiness(target, releaseId, mode, requireFresh = true) {
  return validateReadinessValue(readJson(target, "candidate-readiness-invalid"), releaseId, mode, requireFresh);
}

function ciSelectorSha256(ciEvidence) {
  return sha256(canonical({
    repository: ciEvidence.repository,
    runId: ciEvidence.runId,
    runAttempt: ciEvidence.runAttempt,
    artifactId: ciEvidence.artifactId,
    headSha: ciEvidence.headSha,
    artifactExpiresAt: ciEvidence.artifactExpiresAt,
    nodeExecutableSha256: ciEvidence.nodeExecutableSha256,
  }));
}

function verificationProofMatches(transaction, proof, settings, ciEvidence) {
  if (!proof.trace || settings.settingsSha256 !== transaction.settingsSha256 ||
    settings.nodeExecutableSha256 !== transaction.nodeExecutableSha256 ||
    sha256(canonical(ciEvidence)) !== transaction.ciEvidenceSha256 ||
    ciEvidence.ciReceiptSha256 !== transaction.ciReceiptSha256 ||
    ciSelectorSha256(ciEvidence) !== transaction.ciSelectorSha256) return false;
  const settingsPathSha256 = sha256(process.platform === "win32" ? settings.canonicalPath.toLowerCase() : settings.canonicalPath);
  const trace = boundFile(path.resolve(proof.trace), "freeze-proof-binding");
  const footage = proof.footage.map((entry) => {
    const separator = entry.indexOf("=");
    if (separator < 1) reject("freeze-proof-binding");
    const alias = entry.slice(0, separator), file = boundFile(path.resolve(entry.slice(separator + 1)), "freeze-proof-binding");
    return { alias, pathSha256: file.pathSha256, sha256: file.sha256 };
  }).sort((left, right) => left.alias.localeCompare(right.alias, "en"));
  return settingsPathSha256 === transaction.settingsPathSha256 && trace.pathSha256 === transaction.tracePathSha256 &&
    trace.sha256 === transaction.traceSha256 && JSON.stringify(footage) === JSON.stringify(transaction.footage);
}

function collectFrozenReadiness(settings, target, releaseId) {
  const expected = absolute(".data/wedig-readiness.json");
  if (!samePath(target, expected)) reject("frozen-readiness-path");
  const collectorSettingsPath = absolute(`${FREEZE_STAGE_DIR}/readiness-settings.json`);
  atomicWrite(collectorSettingsPath, canonical(settings.readinessSettings));
  const value = powershellJson(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", absolute("scripts/classroom-status.ps1"),
    "-SettingsPath", collectorSettingsPath, "-Json"], "frozen-readiness-collector");
  validateReadinessValue(value, releaseId, "frozen");
  const file = boundFile(expected, "frozen-readiness-collector");
  const snapshot = readJson(expected, "frozen-readiness-collector");
  if (!exactKeys(snapshot, ["schemaVersion", "releaseId", "observedAt", "checks"]) || snapshot.schemaVersion !== 1 ||
    snapshot.releaseId !== releaseId || snapshot.observedAt !== value.observedAt || !exactKeys(snapshot.checks, CHECK_KEYS) ||
    CHECK_KEYS.some((key) => !exactKeys(snapshot.checks[key], ["state"]) || snapshot.checks[key].state !== "ready")) reject("frozen-readiness-collector");
  return { pathSha256: file.pathSha256, sha256: file.sha256, settingsSha256: settings.settingsSha256,
    nodeExecutableSha256: settings.nodeExecutableSha256, collectedAt: value.observedAt };
}

function archivedCandidate(state) {
  const bytes = git(["show", `${state.evidenceCommit}:${MANIFEST}`]).stdout;
  const digest = git(["show", `${state.evidenceCommit}:${DIGEST}`]).stdout.trim().toLowerCase();
  if (!SHA256.test(digest) || sha256(bytes) !== digest) reject("candidate-evidence-drift");
  const manifest = parseManifest(JSON.parse(bytes), false);
  if (state.sourceCommit !== manifest.sourceCommit) reject("release-state-source-mismatch");
  return { bytes, digest, manifest };
}

function validatorArguments(mode, input, manifestPath, digestPath, candidatePath, candidateDigestPath, proof) {
  const args = [absolute("scripts/phase5-external-uat.mjs"), mode, "--input", input, "--manifest", manifestPath, "--manifest-sha256", digestPath];
  if (mode !== "validate-candidate") args.push("--candidate-manifest", candidatePath, "--candidate-manifest-sha256", candidateDigestPath);
  if (proof.trace) args.push("--trace-file", proof.trace);
  for (const footage of proof.footage) args.push("--footage-file", footage);
  return args;
}

function runValidator(mode, input, manifestPath, digestPath, candidatePath, candidateDigestPath, proof) {
  const result = spawnSync(process.execPath, validatorArguments(mode, input, manifestPath, digestPath, candidatePath, candidateDigestPath, proof), {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 2 * 1024 * 1024,
  });
  if (result.status !== 0) reject(mode === "validate-candidate" ? "validate-candidate-failed" : "validate-frozen-failed");
  let output;
  try {
    output = JSON.parse(result.stdout);
  } catch {
    reject("validator-output");
  }
  const expectedStage = mode === "validate-candidate" ? "candidate" : "frozen";
  if (output?.valid !== true || output?.validationStage !== expectedStage) reject("validator-output");
  return output;
}

function freezePaths() {
  return {
    directory: absolute(FREEZE_STAGE_DIR),
    transaction: absolute(FREEZE_TRANSACTION),
    candidate: absolute(`${FREEZE_STAGE_DIR}/candidate.json`),
    candidateDigest: absolute(`${FREEZE_STAGE_DIR}/candidate.json.sha256`),
    frozen: absolute(`${FREEZE_STAGE_DIR}/frozen.json`),
    frozenDigest: absolute(`${FREEZE_STAGE_DIR}/frozen.json.sha256`),
    uat: absolute(`${FREEZE_STAGE_DIR}/external-uat.md`),
  };
}

function boundFile(target, code) {
  if (typeof target !== "string" || !path.isAbsolute(target) || !existsSync(target)) reject(code);
  let canonicalPath;
  try {
    if (lstatSync(path.resolve(target)).isSymbolicLink()) reject(code);
    canonicalPath = realpathSync(target);
  } catch {
    reject(code);
  }
  if (!lstatSync(canonicalPath).isFile()) reject(code);
  const bytes = readFileSync(canonicalPath);
  return {
    pathSha256: sha256(process.platform === "win32" ? canonicalPath.toLowerCase() : canonicalPath),
    sha256: sha256(bytes),
  };
}

function freezeProofBinding(parsed, proof, settings, ciEvidence) {
  if (!proof.trace || proof.footage.length < 1) reject("freeze-proof-binding");
  const before = boundFile(path.resolve(parsed["--task-proof-before"]), "freeze-proof-binding");
  const after = boundFile(path.resolve(parsed["--task-proof-after"]), "freeze-proof-binding");
  const readiness = boundFile(path.resolve(parsed["--candidate-readiness"]), "freeze-proof-binding");
  const trace = boundFile(path.resolve(proof.trace), "freeze-proof-binding");
  const footage = proof.footage.map((entry) => {
    const separator = entry.indexOf("=");
    if (separator < 1) reject("freeze-proof-binding");
    const alias = entry.slice(0, separator), file = boundFile(path.resolve(entry.slice(separator + 1)), "freeze-proof-binding");
    if (!/^[a-z0-9][a-z0-9-]{2,40}$/.test(alias)) reject("freeze-proof-binding");
    return { alias, pathSha256: file.pathSha256, sha256: file.sha256 };
  }).sort((left, right) => left.alias.localeCompare(right.alias, "en"));
  if (new Set(footage.map((entry) => entry.alias)).size !== footage.length) reject("freeze-proof-binding");
  const fields = {
    settingsPathSha256: sha256(process.platform === "win32" ? settings.canonicalPath.toLowerCase() : settings.canonicalPath),
    settingsSha256: settings.settingsSha256,
    nodeExecutableSha256: settings.nodeExecutableSha256,
    ciEvidenceSha256: sha256(canonical(ciEvidence)),
    ciReceiptSha256: ciEvidence.ciReceiptSha256,
    ciSelectorSha256: ciSelectorSha256(ciEvidence),
    taskProofBeforePathSha256: before.pathSha256,
    taskProofBeforeSha256: before.sha256,
    taskProofAfterPathSha256: after.pathSha256,
    taskProofAfterSha256: after.sha256,
    candidateReadinessPathSha256: readiness.pathSha256,
    candidateReadinessSha256: readiness.sha256,
    tracePathSha256: trace.pathSha256,
    traceSha256: trace.sha256,
    footage,
  };
  return { ...fields, proofBindingSha256: sha256(canonical(fields)) };
}

function sameProofBinding(transaction, binding) {
  const keys = ["proofBindingSha256", "settingsPathSha256", "settingsSha256", "nodeExecutableSha256", "ciEvidenceSha256", "ciReceiptSha256", "ciSelectorSha256", "taskProofBeforePathSha256", "taskProofBeforeSha256", "taskProofAfterPathSha256", "taskProofAfterSha256",
    "candidateReadinessPathSha256", "candidateReadinessSha256", "tracePathSha256", "traceSha256", "footage"];
  return keys.every((key) => JSON.stringify(transaction[key]) === JSON.stringify(binding[key]));
}

function validateTransaction(value) {
  const keys = ["schemaVersion", "status", "sourceCommit", "evidenceCommit", "releaseId", "candidateManifestSha256", "frozenManifestSha256", "beforeUatSha256", "afterUatSha256", "frozenAt",
    "proofBindingSha256", "settingsPathSha256", "settingsSha256", "nodeExecutableSha256", "ciEvidenceSha256", "ciReceiptSha256", "ciSelectorSha256", "taskProofBeforePathSha256", "taskProofBeforeSha256", "taskProofAfterPathSha256", "taskProofAfterSha256", "candidateReadinessPathSha256", "candidateReadinessSha256", "tracePathSha256", "traceSha256", "footage", "frozenReadiness"];
  if (!exactKeys(value, keys) || value.schemaVersion !== 1 || !["validated", "published"].includes(value.status) ||
    !SHA40.test(value.sourceCommit) || !SHA40.test(value.evidenceCommit) || !safeIdentifier(value.releaseId) ||
    !SHA256.test(value.candidateManifestSha256) || !SHA256.test(value.frozenManifestSha256) ||
    !SHA256.test(value.beforeUatSha256) || !SHA256.test(value.afterUatSha256) || !iso(value.frozenAt) ||
    ["proofBindingSha256", "settingsPathSha256", "settingsSha256", "nodeExecutableSha256", "ciEvidenceSha256", "ciReceiptSha256", "ciSelectorSha256", "taskProofBeforePathSha256", "taskProofBeforeSha256", "taskProofAfterPathSha256", "taskProofAfterSha256", "candidateReadinessPathSha256", "candidateReadinessSha256", "tracePathSha256", "traceSha256"].some((key) => !SHA256.test(value[key])) ||
    !Array.isArray(value.footage) || value.footage.length < 1 || value.footage.some((entry) => !exactKeys(entry, ["alias", "pathSha256", "sha256"]) || !/^[a-z0-9][a-z0-9-]{2,40}$/.test(entry.alias) || !SHA256.test(entry.pathSha256) || !SHA256.test(entry.sha256)) ||
    (value.frozenReadiness !== null && (!exactKeys(value.frozenReadiness, ["pathSha256", "sha256", "settingsSha256", "nodeExecutableSha256", "collectedAt"]) || !SHA256.test(value.frozenReadiness.pathSha256) || !SHA256.test(value.frozenReadiness.sha256) || !SHA256.test(value.frozenReadiness.settingsSha256) || !SHA256.test(value.frozenReadiness.nodeExecutableSha256) || value.frozenReadiness.nodeExecutableSha256 !== value.nodeExecutableSha256 || !iso(value.frozenReadiness.collectedAt)))) reject("freeze-transaction-invalid");
  const bindingFields = {
    settingsPathSha256: value.settingsPathSha256,
    settingsSha256: value.settingsSha256,
    nodeExecutableSha256: value.nodeExecutableSha256,
    ciEvidenceSha256: value.ciEvidenceSha256,
    ciReceiptSha256: value.ciReceiptSha256,
    ciSelectorSha256: value.ciSelectorSha256,
    taskProofBeforePathSha256: value.taskProofBeforePathSha256,
    taskProofBeforeSha256: value.taskProofBeforeSha256,
    taskProofAfterPathSha256: value.taskProofAfterPathSha256,
    taskProofAfterSha256: value.taskProofAfterSha256,
    candidateReadinessPathSha256: value.candidateReadinessPathSha256,
    candidateReadinessSha256: value.candidateReadinessSha256,
    tracePathSha256: value.tracePathSha256,
    traceSha256: value.traceSha256,
    footage: value.footage,
  };
  const footageAliases = value.footage.map((entry) => entry.alias);
  if (new Set(footageAliases).size !== footageAliases.length ||
    JSON.stringify(footageAliases) !== JSON.stringify([...footageAliases].sort((left, right) => left.localeCompare(right, "en"))) ||
    value.proofBindingSha256 !== sha256(canonical(bindingFields))) reject("freeze-transaction-invalid");
  return value;
}

function validateStaged(paths, transaction, candidate) {
  const candidateBytes = readFileSync(paths.candidate, "utf8"), candidateDigest = readFileSync(paths.candidateDigest, "utf8").trim();
  const frozenBytes = readFileSync(paths.frozen, "utf8"), frozenDigest = readFileSync(paths.frozenDigest, "utf8").trim();
  const uatBytes = readFileSync(paths.uat, "utf8");
  if (candidateBytes !== candidate.bytes || candidateDigest !== candidate.digest || sha256(candidateBytes) !== candidateDigest ||
    frozenDigest !== transaction.frozenManifestSha256 || sha256(frozenBytes) !== frozenDigest || sha256(uatBytes) !== transaction.afterUatSha256) reject("freeze-stage-drift");
}

function publishOne(target, before, after, label) {
  const current = readFileSync(target, "utf8");
  if (current === after) return;
  if (current !== before) reject("freeze-publish-conflict");
  atomicWrite(target, after);
  if (process.env.WEDIG_FREEZE_INTERRUPT_AFTER === label) reject("freeze-interrupted");
}

function freeze(args) {
  const proof = proofOptions(args,
    ["--input", "--manifest-sha256", "--candidate-readiness", "--SettingsPath", "--task-proof-before", "--task-proof-after", "--frozen-at"],
    ["--input", "--manifest-sha256", "--candidate-readiness", "--SettingsPath", "--task-proof-before", "--task-proof-after", "--frozen-at"]);
  const parsed = proof.parsed, uatPath = path.resolve(parsed["--input"]), paths = freezePaths();
  const resumed = existsSync(paths.transaction);
  if (!samePath(uatPath, absolute(EXTERNAL_UAT)) || !samePath(parsed["--manifest-sha256"], absolute(DIGEST))) reject("freeze-fixed-path");
  assertDirtyAllowlist(FREEZE_DIRTY_ALLOWLIST);
  const state = reportState(), candidate = archivedCandidate(state);
  const ciEvidence = committedCiEvidence(state, candidate.manifest);
  const settings = validateSettingsPath(parsed["--SettingsPath"], candidate.manifest, ciEvidence);
  const beforeTask = taskProof(parsed["--task-proof-before"], settings, candidate.manifest, "task-proof-before");
  const afterTask = taskProof(parsed["--task-proof-after"], settings, candidate.manifest, "task-proof-after");
  if (beforeTask.taskIdentitySha256 !== afterTask.taskIdentitySha256 || beforeTask.taskXmlSha256 !== afterTask.taskXmlSha256 ||
    beforeTask.actionSha256 !== afterTask.actionSha256 || beforeTask.bootSessionId === afterTask.bootSessionId ||
    Date.parse(beforeTask.observedAt) < Date.parse(beforeTask.lastBootAt) || Date.parse(beforeTask.lastRunAt) < Date.parse(beforeTask.lastBootAt) ||
    Date.parse(beforeTask.lastRunAt) > Date.parse(beforeTask.observedAt) + 5_000 || beforeTask.lastTaskResult !== 0 ||
    Date.parse(afterTask.lastBootAt) <= Date.parse(beforeTask.lastBootAt) || Date.parse(beforeTask.observedAt) >= Date.parse(afterTask.lastBootAt) ||
    Date.parse(afterTask.observedAt) < Date.parse(afterTask.lastBootAt) || Date.parse(afterTask.lastRunAt) < Date.parse(afterTask.lastBootAt) ||
    Date.parse(afterTask.lastRunAt) > Date.parse(afterTask.observedAt) + 5_000 || afterTask.lastTaskResult !== 0) reject("task-identity-drift");
  const liveTask = liveTaskFacts(settings);
  if (liveTask.taskXmlSha256 !== afterTask.taskXmlSha256 || liveTask.actionSha256 !== afterTask.actionSha256 ||
    liveTask.bootSessionId !== afterTask.bootSessionId || liveTask.lastBootAt !== afterTask.lastBootAt ||
    Date.parse(liveTask.lastRunAt) < Date.parse(afterTask.lastRunAt) || liveTask.lastTaskResult !== 0) reject("task-live-drift");
  if (!path.resolve(parsed["--candidate-readiness"]).toLowerCase().endsWith(".candidate")) reject("candidate-readiness-invalid");
  validateReadiness(path.resolve(parsed["--candidate-readiness"]), candidate.manifest.releaseId, "candidate", !resumed);
  const binding = freezeProofBinding(parsed, proof, settings, ciEvidence);

  let transaction;
  if (resumed) {
    transaction = validateTransaction(readJson(paths.transaction, "freeze-transaction-invalid"));
    if (transaction.sourceCommit !== state.sourceCommit || transaction.evidenceCommit !== state.evidenceCommit ||
      transaction.candidateManifestSha256 !== candidate.digest || transaction.frozenAt !== parsed["--frozen-at"]) reject("freeze-transaction-conflict");
    if (!sameProofBinding(transaction, binding)) reject("freeze-proof-drift");
    validateStaged(paths, transaction, candidate);
  } else {
    const liveCandidate = readManifest(false);
    if (liveCandidate.bytes !== candidate.bytes || liveCandidate.digest !== candidate.digest) reject("candidate-evidence-drift");
    const uat = readEvidenceInput(uatPath);
    if (uat.value?.candidate?.manifestSha256 !== candidate.digest || uat.value?.candidate?.frozenManifestSha256 !== null) reject("candidate-uat-digest-mismatch");
    const journeyEndedAt = uat.value?.timing?.endedAt, rebootEndedAt = uat.value?.timing?.rebootEndedAt;
    const now = nowMs(), afterObservedAt = Date.parse(afterTask.observedAt), frozenAt = Date.parse(parsed["--frozen-at"]);
    if (!iso(journeyEndedAt) || !iso(rebootEndedAt) || !iso(parsed["--frozen-at"]) ||
      Date.parse(rebootEndedAt) < Date.parse(journeyEndedAt) || Date.parse(parsed["--frozen-at"]) < Date.parse(rebootEndedAt) ||
      Date.parse(beforeTask.observedAt) > Date.parse(rebootEndedAt) || afterObservedAt < Date.parse(rebootEndedAt) ||
      Date.parse(afterTask.lastBootAt) < Date.parse(journeyEndedAt) || Date.parse(afterTask.lastBootAt) > Date.parse(rebootEndedAt) ||
      Date.parse(afterTask.lastRunAt) > Date.parse(rebootEndedAt) || now - afterObservedAt > 5 * 60_000 || afterObservedAt > now + 5_000 ||
      frozenAt < afterObservedAt || frozenAt > now + 5_000) reject("freeze-before-uat");
    runValidator("validate-candidate", uatPath, absolute(MANIFEST), absolute(DIGEST), undefined, undefined, proof);
    const frozen = { ...candidate.manifest, frozen: true, frozenAt: parsed["--frozen-at"] };
    const frozenBytes = canonical(parseManifest(frozen, true)), frozenDigest = sha256(frozenBytes);
    const updated = structuredClone(uat.value);
    updated.candidate.frozenManifestSha256 = frozenDigest;
    const updatedUat = renderEvidenceInput(uat, updated);
    rmSync(paths.directory, { recursive: true, force: true });
    mkdirSync(paths.directory, { recursive: true });
    atomicWrite(paths.candidate, candidate.bytes);
    atomicWrite(paths.candidateDigest, `${candidate.digest}\n`);
    atomicWrite(paths.frozen, frozenBytes);
    atomicWrite(paths.frozenDigest, `${frozenDigest}\n`);
    atomicWrite(paths.uat, updatedUat);
    runValidator("validate", paths.uat, paths.frozen, paths.frozenDigest, paths.candidate, paths.candidateDigest, proof);
    transaction = {
      schemaVersion: 1,
      status: "validated",
      sourceCommit: state.sourceCommit,
      evidenceCommit: state.evidenceCommit,
      releaseId: candidate.manifest.releaseId,
      candidateManifestSha256: candidate.digest,
      frozenManifestSha256: frozenDigest,
      beforeUatSha256: sha256(uat.raw),
      afterUatSha256: sha256(updatedUat),
      frozenAt: parsed["--frozen-at"],
      ...binding,
      frozenReadiness: null,
    };
    atomicWrite(paths.transaction, canonical(transaction));
  }

  runValidator("validate", paths.uat, paths.frozen, paths.frozenDigest, paths.candidate, paths.candidateDigest, proof);
  publishOne(absolute(MANIFEST), candidate.bytes, readFileSync(paths.frozen, "utf8"), "manifest");
  publishOne(absolute(DIGEST), `${candidate.digest}\n`, readFileSync(paths.frozenDigest, "utf8"), "digest");
  const currentUat = readFileSync(uatPath, "utf8");
  const stagedUat = readFileSync(paths.uat, "utf8");
  if (currentUat !== stagedUat) {
    if (sha256(currentUat) !== transaction.beforeUatSha256) reject("freeze-publish-conflict");
    atomicWrite(uatPath, stagedUat);
    if (process.env.WEDIG_FREEZE_INTERRUPT_AFTER === "uat") reject("freeze-interrupted");
  }
  runValidator("validate", uatPath, absolute(MANIFEST), absolute(DIGEST), paths.candidate, paths.candidateDigest, proof);
  transaction.status = "published";
  atomicWrite(paths.transaction, canonical(transaction));
  process.stdout.write(canonical({
    sourceCommit: state.sourceCommit,
    evidenceCommit: state.evidenceCommit,
    manifestSha256: candidate.digest,
    frozenManifestSha256: transaction.frozenManifestSha256,
    beforeUatSha256: transaction.beforeUatSha256,
    afterUatSha256: transaction.afterUatSha256,
    resumed,
  }));
}

function verifyFrozen(args) {
  const proof = proofOptions(args, ["--frozen-readiness", "--SettingsPath"], ["--frozen-readiness", "--SettingsPath"]);
  assertDirtyAllowlist(FREEZE_DIRTY_ALLOWLIST);
  const frozen = readManifest(true), state = reportState(), candidate = archivedCandidate(state), paths = freezePaths();
  if (!existsSync(paths.transaction)) reject("freeze-transaction-missing");
  const transaction = validateTransaction(readJson(paths.transaction, "freeze-transaction-invalid"));
  if (transaction.status !== "published" || transaction.sourceCommit !== state.sourceCommit || transaction.evidenceCommit !== state.evidenceCommit ||
    transaction.candidateManifestSha256 !== candidate.digest || transaction.frozenManifestSha256 !== frozen.digest ||
    transaction.releaseId !== frozen.manifest.releaseId || transaction.frozenAt !== frozen.manifest.frozenAt) reject("freeze-transaction-unpublished");
  validateStaged(paths, transaction, candidate);
  if (readFileSync(paths.frozen, "utf8") !== frozen.bytes || readFileSync(paths.frozenDigest, "utf8").trim() !== frozen.digest) reject("freeze-published-drift");
  if (frozen.manifest.sourceCommit !== state.sourceCommit) reject("release-state-source-mismatch");
  for (const key of Object.keys(candidate.manifest)) if (!new Set(["frozen", "frozenAt"]).has(key) && JSON.stringify(candidate.manifest[key]) !== JSON.stringify(frozen.manifest[key])) reject("frozen-field-drift");
  const ciEvidence = committedCiEvidence(state, frozen.manifest);
  const uat = readEvidenceInput(absolute(EXTERNAL_UAT));
  const journeyEndedAt = uat.value?.timing?.endedAt, rebootEndedAt = uat.value?.timing?.rebootEndedAt;
  if (sha256(uat.raw) !== transaction.afterUatSha256 || readFileSync(paths.uat, "utf8") !== uat.raw ||
    uat.value?.candidate?.manifestSha256 !== candidate.digest || uat.value?.candidate?.frozenManifestSha256 !== frozen.digest ||
    !iso(journeyEndedAt) || !iso(rebootEndedAt) || Date.parse(rebootEndedAt) < Date.parse(journeyEndedAt) ||
    Date.parse(frozen.manifest.frozenAt) < Date.parse(rebootEndedAt)) reject("frozen-uat-digest-mismatch");
  const settings = validateSettingsPath(proof.parsed["--SettingsPath"], frozen.manifest, ciEvidence);
  if (!verificationProofMatches(transaction, proof, settings, ciEvidence)) reject("freeze-proof-drift");
  const readiness = collectFrozenReadiness(settings, path.resolve(proof.parsed["--frozen-readiness"]), frozen.manifest.releaseId);
  runValidator("validate", absolute(EXTERNAL_UAT), absolute(MANIFEST), absolute(DIGEST), paths.candidate, paths.candidateDigest, proof);
  transaction.frozenReadiness = readiness;
  atomicWrite(paths.transaction, canonical(transaction));
  process.stdout.write(canonical({ verified: true, releaseId: frozen.manifest.releaseId, sourceCommit: state.sourceCommit, evidenceCommit: state.evidenceCommit,
    frozenReadinessSha256: readiness.sha256 }));
}

async function publicSmoke(args) {
  const parsed = options(args, ["--origin"], ["--origin"]);
  const origin = new URL(parsed["--origin"]);
  if (origin.protocol !== "https:" && origin.hostname !== "127.0.0.1" && origin.hostname !== "localhost") reject("unsafe-origin");
  const candidate = readManifest();
  if (candidate.manifest.frozen) {
    const paths = freezePaths();
    if (!existsSync(paths.transaction)) reject("freeze-transaction-missing");
    const transaction = validateTransaction(readJson(paths.transaction, "freeze-transaction-invalid"));
    if (transaction.status !== "published" || transaction.frozenManifestSha256 !== candidate.digest || transaction.frozenReadiness === null) reject("freeze-not-verified");
  }
  const [healthResponse, postsResponse] = await Promise.all([
    fetch(new URL("/api/health", origin), { signal: AbortSignal.timeout(5_000) }),
    fetch(new URL("/api/posts", origin), { signal: AbortSignal.timeout(5_000) }),
  ]);
  if (!healthResponse.ok || !postsResponse.ok) reject("public-smoke-http");
  const health = await healthResponse.json(), posts = await postsResponse.json();
  const expectedState = candidate.manifest.frozen ? "ready" : "not_frozen";
  if (health.buildId !== candidate.manifest.buildId || String(health.schemaVersion) !== candidate.manifest.versions.schema || !Array.isArray(posts?.posts)) reject("public-smoke-identity");
  const matchingPosts = [];
  for (const post of posts.posts.slice(0, 100)) {
    if (typeof post?.slug !== "string") continue;
    const releaseUrl = new URL("/api/release", origin);
    releaseUrl.searchParams.set("slug", post.slug);
    const response = await fetch(releaseUrl, { signal: AbortSignal.timeout(5_000) });
    if (!response.ok) continue;
    const release = await response.json();
    if (release.releaseId === candidate.manifest.releaseId && release.state === expectedState) matchingPosts.push(post.slug);
  }
  if (!matchingPosts.length) reject("public-smoke-identity");
  let artifactVerified = false;
  if (candidate.manifest.frozen) {
    const uat = readEvidenceInput(absolute(EXTERNAL_UAT)).value, expectedSha = uat?.result?.artifactSha256;
    const expectedRevision = uat?.result?.artifactRevision;
    if (uat?.result?.releaseId !== candidate.manifest.releaseId || !SHA256.test(expectedSha) ||
      expectedSha !== uat?.result?.publicDownloadSha256 || !Number.isSafeInteger(expectedRevision) || expectedRevision < 1) reject("public-smoke-uat");
    const matches = [];
    for (const slug of matchingPosts) {
      const response = await fetch(new URL(`/api/posts/${encodeURIComponent(slug)}/artifacts`, origin), { signal: AbortSignal.timeout(5_000) });
      if (!response.ok) continue;
      const list = await response.json();
      if (!Array.isArray(list?.artifacts)) continue;
      for (const artifact of list.artifacts) if (artifact?.sha256 === expectedSha && artifact?.revisionNumber === expectedRevision && typeof artifact?.id === "string") matches.push({ slug, artifact });
    }
    if (matches.length !== 1) reject("public-smoke-artifact");
    const match = matches[0];
    const download = await fetch(new URL(`/api/posts/${encodeURIComponent(match.slug)}/artifacts/${encodeURIComponent(match.artifact.id)}?download=1`, origin), { signal: AbortSignal.timeout(5_000) });
    if (!download.ok || sha256(Buffer.from(await download.arrayBuffer())) !== expectedSha) reject("public-smoke-checksum");
    artifactVerified = true;
  }
  process.stdout.write(canonical({ verified: true, artifactVerified, state: expectedState, releaseId: candidate.manifest.releaseId }));
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "prepare") return prepare(args);
  if (command === "verify-candidate") { const value = verifyCandidate(); process.stdout.write(canonical({ verified: true, sourceCommit: value.manifest.sourceCommit, manifestSha256: value.digest })); return; }
  if (command === "ingest-ci-evidence") return ingestCiEvidence(args);
  if (command === "verify-ci-evidence") return verifyCi(args);
  if (command === "record-evidence-commit") return recordEvidenceCommit(args);
  if (command === "capture-task-proof") return captureTaskProof(args);
  if (command === "freeze") return freeze(args);
  if (command === "verify-frozen") return verifyFrozen(args);
  if (command === "public-smoke") return publicSmoke(args);
  reject("command");
}

main().catch((error) => {
  const code = error instanceof Error && /^[A-Za-z0-9-]+$/.test(error.message) ? error.message : "release-controller-failed";
  process.stderr.write(`Phase 5 release rejected: ${code}\n`);
  process.exitCode = 1;
});
