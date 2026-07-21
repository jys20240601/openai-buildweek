import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const MANIFEST = "release/wedig-release.json";
const DIGEST = `${MANIFEST}.sha256`;
const CI_EVIDENCE = ".planning/phases/05-durable-deployment-onboarding-and-release-freeze/05-CI-EVIDENCE.json";
const RELEASE_REPORT = ".planning/phases/05-durable-deployment-onboarding-and-release-freeze/05-RELEASE.md";
const EXTERNAL_UAT = ".planning/phases/05-durable-deployment-onboarding-and-release-freeze/05-EXTERNAL-UAT.md";
const ARTIFACT_NAME = "phase5-node22-evidence";
const WORKFLOW_PATH = ".github/workflows/ci.yml";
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
const FREEZE_DIRTY_ALLOWLIST = new Set([...CANDIDATE_DIRTY_ALLOWLIST, EXTERNAL_UAT]);
const COMPATIBILITY = {
  node: ">=22.16.0 <25.0.0",
  codex: ">=0.144.0 <1.0.0",
  connector: ">=1.0.0 <2.0.0",
};
const SHA40 = /^[a-f0-9]{40}$/;
const SHA256 = /^[a-f0-9]{64}$/;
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
  if (!/^22\.\d+\.\d+$/.test(manifest.versions.node)) reject("candidate-node-not-22");
  const [, nodeMinor] = manifest.versions.node.split(".").map(Number);
  if (nodeMinor < 16) reject("candidate-node-not-22");
  const bytes = canonical(manifest);
  atomicWrite(absolute(MANIFEST), bytes);
  atomicWrite(absolute(DIGEST), `${sha256(bytes)}\n`);
  process.stdout.write(`${canonical({ sourceCommit, manifestSha256: sha256(bytes), releaseId: manifest.releaseId })}`);
}

const CI_KEYS = ["schemaVersion", "artifactName", "workflowPath", "eventName", "branch", "headSha", "runId", "runAttempt", "conclusion", "artifactExpiresAt", "runner", "nodeVersion", "steps", "completedAt"];
const STEP_KEYS = ["npmCi", "dependencyTree", "chromiumInstall", "testRelease", "schedulerRoundTrip"];

function validateCiEvidence(value, expected = {}) {
  if (!exactKeys(value, CI_KEYS) || value.schemaVersion !== 1 || value.artifactName !== ARTIFACT_NAME || value.workflowPath !== WORKFLOW_PATH ||
    value.eventName !== "push" || value.conclusion !== "success" || !/^phase5-candidate\/[a-f0-9]{12}$/.test(value.branch) ||
    !SHA40.test(value.headSha) || value.branch !== `phase5-candidate/${value.headSha.slice(0, 12)}` ||
    !Number.isSafeInteger(value.runId) || value.runId < 1 || !Number.isSafeInteger(value.runAttempt) || value.runAttempt < 1 ||
    !iso(value.completedAt) || !iso(value.artifactExpiresAt) || Date.parse(value.artifactExpiresAt) <= Date.now() || Date.parse(value.artifactExpiresAt) <= Date.parse(value.completedAt) ||
    !exactKeys(value.runner, ["os", "architecture"]) || value.runner.os !== "Windows" || !safeIdentifier(value.runner.architecture) ||
    !/^v22\.\d+\.\d+$/.test(value.nodeVersion) || !exactKeys(value.steps, STEP_KEYS) || STEP_KEYS.some((key) => value.steps[key] !== "passed")) reject("invalid-ci-evidence");
  if (expected.sourceCommit && value.headSha !== expected.sourceCommit) reject("ci-source-mismatch");
  if (expected.branch && value.branch !== expected.branch) reject("ci-branch-mismatch");
  if (expected.runId && value.runId !== expected.runId) reject("ci-run-mismatch");
  if (expected.runAttempt && value.runAttempt !== expected.runAttempt) reject("ci-attempt-mismatch");
  return value;
}

function ingestCiEvidence(args) {
  const parsed = options(args, ["--download-dir", "--source-commit", "--branch", "--run-id", "--run-attempt"], ["--download-dir", "--source-commit", "--branch", "--run-id", "--run-attempt"]);
  const sourceCommit = resolveCommit(parsed["--source-commit"]);
  const runId = Number(parsed["--run-id"]), runAttempt = Number(parsed["--run-attempt"]);
  if (!Number.isSafeInteger(runId) || runId < 1 || !Number.isSafeInteger(runAttempt) || runAttempt < 1) reject("invalid-ci-selector");
  const directory = realpathSync(path.resolve(parsed["--download-dir"]));
  const entries = readdirSync(directory);
  if (entries.length !== 1 || entries[0] !== `${ARTIFACT_NAME}.json`) reject("ci-artifact-cardinality");
  const input = path.join(directory, entries[0]);
  if (!lstatSync(input).isFile() || lstatSync(input).isSymbolicLink()) reject("invalid-ci-artifact");
  const value = validateCiEvidence(readJson(input, "invalid-ci-json"), {
    sourceCommit,
    branch: parsed["--branch"],
    runId,
    runAttempt,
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
  const sourceCommit = fromManifest ? readManifest().manifest.sourceCommit : resolveCommit(parsed["--source-commit"]);
  const input = path.resolve(parsed["--input"] || absolute(CI_EVIDENCE));
  const value = validateCiEvidence(readJson(input, "invalid-ci-json"), { sourceCommit });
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

function recordEvidenceCommit(args) {
  const parsed = options(args, ["--evidence-commit"], ["--evidence-commit"]);
  assertDirtyAllowlist(CANDIDATE_DIRTY_ALLOWLIST);
  const { manifest } = readManifest(false);
  const evidenceCommit = resolveCommit(parsed["--evidence-commit"]);
  if (evidenceCommit === manifest.sourceCommit || git(["merge-base", "--is-ancestor", manifest.sourceCommit, evidenceCommit], { allowFailure: true }).status !== 0) reject("invalid-evidence-commit");
  const archived = git(["show", `${evidenceCommit}:${MANIFEST}`]).stdout;
  if (archived !== readFileSync(absolute(MANIFEST), "utf8")) reject("evidence-manifest-mismatch");
  validateCiEvidence(JSON.parse(git(["show", `${evidenceCommit}:${CI_EVIDENCE}`]).stdout), { sourceCommit: manifest.sourceCommit });
  const state = { schemaVersion: 1, sourceCommit: manifest.sourceCommit, evidenceCommit };
  atomicWrite(absolute(RELEASE_REPORT), `# Phase 5 Release Evidence\n\n\`\`\`json\n${JSON.stringify(state, null, 2)}\n\`\`\`\n`);
  process.stdout.write(canonical({ sourceCommit: state.sourceCommit, evidenceCommit }));
}

function readEvidenceInput(target) {
  const raw = readFileSync(target, "utf8");
  const fenced = raw.match(/```json\s+([\s\S]*?)\s+```/);
  return { raw, value: JSON.parse(fenced ? fenced[1] : raw), fenced: Boolean(fenced) };
}

function writeEvidenceInput(target, input, value) {
  const json = JSON.stringify(value, null, 2);
  atomicWrite(target, input.fenced ? input.raw.replace(/```json\s+[\s\S]*?\s+```/, `\`\`\`json\n${json}\n\`\`\``) : `${json}\n`);
}

function validateSettingsPath(settingsPath) {
  if (!path.isAbsolute(settingsPath) || !existsSync(settingsPath)) reject("SettingsPath-invalid");
  const canonicalPath = realpathSync(settingsPath);
  const relative = path.relative(root, canonicalPath);
  if (!relative.startsWith("..") && !path.isAbsolute(relative)) reject("SettingsPath-must-be-external");
  const value = readJson(canonicalPath, "SettingsPath-invalid");
  if (!value || typeof value !== "object" || Array.isArray(value)) reject("SettingsPath-invalid");
  return canonicalPath;
}

function validateCandidateReadiness(target, releaseId) {
  const value = readJson(target, "candidate-readiness-invalid");
  if (value.mode !== "candidate" || value.releaseId !== releaseId || value.ready !== true || !Array.isArray(value.rows) || value.rows.length !== CHECK_KEYS.length ||
    CHECK_KEYS.some((key) => !value.rows.some((row) => exactKeys(row, ["key", "state"]) && row.key === key && row.state === "ready"))) reject("candidate-readiness-invalid");
  if (!iso(value.observedAt) || Math.abs(Date.now() - Date.parse(value.observedAt)) > 5 * 60_000) reject("candidate-readiness-stale");
}

function freeze(args) {
  const parsed = options(args, ["--input", "--manifest-sha256", "--candidate-readiness", "--SettingsPath", "--frozen-at"], ["--input", "--manifest-sha256", "--candidate-readiness", "--SettingsPath", "--frozen-at"]);
  assertDirtyAllowlist(FREEZE_DIRTY_ALLOWLIST);
  const candidate = readManifest(false);
  const state = reportState();
  if (state.sourceCommit !== candidate.manifest.sourceCommit) reject("release-state-source-mismatch");
  const archivedBytes = git(["show", `${state.evidenceCommit}:${MANIFEST}`]).stdout;
  const archivedDigest = git(["show", `${state.evidenceCommit}:${DIGEST}`]).stdout.trim();
  if (archivedBytes !== candidate.bytes || archivedDigest !== candidate.digest) reject("candidate-evidence-drift");
  validateSettingsPath(parsed["--SettingsPath"]);
  validateCandidateReadiness(path.resolve(parsed["--candidate-readiness"]), candidate.manifest.releaseId);
  const validator = spawnSync(process.execPath, [absolute("scripts/phase5-external-uat.mjs"), "validate-candidate", "--input", parsed["--input"], "--manifest", absolute(MANIFEST), "--manifest-sha256", parsed["--manifest-sha256"]], { cwd: root, encoding: "utf8" });
  if (validator.status !== 0) reject("validate-candidate-failed");
  const uatPath = path.resolve(parsed["--input"]), uat = readEvidenceInput(uatPath);
  if (uat.value?.candidate?.manifestSha256 !== candidate.digest || uat.value?.candidate?.frozenManifestSha256 !== null) reject("candidate-uat-digest-mismatch");
  const journeyEndedAt = uat.value?.timing?.endedAt;
  const rebootEndedAt = uat.value?.timing?.rebootEndedAt;
  if (!iso(journeyEndedAt) || !iso(rebootEndedAt) || !iso(parsed["--frozen-at"]) ||
    Date.parse(parsed["--frozen-at"]) < Math.max(Date.parse(journeyEndedAt), Date.parse(rebootEndedAt))) reject("freeze-before-uat");
  const frozen = { ...candidate.manifest, frozen: true, frozenAt: parsed["--frozen-at"] };
  const frozenBytes = canonical(parseManifest(frozen, true)), frozenDigest = sha256(frozenBytes);
  const beforeUatHash = sha256(uat.raw);
  uat.value.candidate.frozenManifestSha256 = frozenDigest;
  writeEvidenceInput(uatPath, uat, uat.value);
  atomicWrite(absolute(MANIFEST), frozenBytes);
  atomicWrite(absolute(DIGEST), `${frozenDigest}\n`);
  process.stdout.write(canonical({ sourceCommit: state.sourceCommit, evidenceCommit: state.evidenceCommit, manifestSha256: candidate.digest, frozenManifestSha256: frozenDigest, beforeUatSha256: beforeUatHash, afterUatSha256: sha256(readFileSync(uatPath)) }));
}

function verifyFrozen() {
  assertDirtyAllowlist(FREEZE_DIRTY_ALLOWLIST);
  const frozen = readManifest(true), state = reportState();
  const archived = parseManifest(JSON.parse(git(["show", `${state.evidenceCommit}:${MANIFEST}`]).stdout), false);
  for (const key of Object.keys(archived)) if (!new Set(["frozen", "frozenAt"]).has(key) && JSON.stringify(archived[key]) !== JSON.stringify(frozen.manifest[key])) reject("frozen-field-drift");
  const uat = readEvidenceInput(absolute(EXTERNAL_UAT)).value;
  if (uat?.candidate?.manifestSha256 !== sha256(git(["show", `${state.evidenceCommit}:${MANIFEST}`]).stdout) || uat?.candidate?.frozenManifestSha256 !== frozen.digest) reject("frozen-uat-digest-mismatch");
  process.stdout.write(canonical({ verified: true, releaseId: frozen.manifest.releaseId, sourceCommit: state.sourceCommit, evidenceCommit: state.evidenceCommit }));
}

async function publicSmoke(args) {
  const parsed = options(args, ["--origin"], ["--origin"]);
  const origin = new URL(parsed["--origin"]);
  if (origin.protocol !== "https:" && origin.hostname !== "127.0.0.1" && origin.hostname !== "localhost") reject("unsafe-origin");
  const candidate = readManifest();
  const [healthResponse, postsResponse] = await Promise.all([
    fetch(new URL("/api/health", origin), { signal: AbortSignal.timeout(5_000) }),
    fetch(new URL("/api/posts", origin), { signal: AbortSignal.timeout(5_000) }),
  ]);
  if (!healthResponse.ok || !postsResponse.ok) reject("public-smoke-http");
  const health = await healthResponse.json(), posts = await postsResponse.json();
  const expectedState = candidate.manifest.frozen ? "ready" : "not_frozen";
  if (health.buildId !== candidate.manifest.buildId || String(health.schemaVersion) !== candidate.manifest.versions.schema || !Array.isArray(posts?.posts)) reject("public-smoke-identity");
  let matched = false;
  for (const post of posts.posts.slice(0, 100)) {
    if (typeof post?.slug !== "string") continue;
    const releaseUrl = new URL("/api/release", origin);
    releaseUrl.searchParams.set("slug", post.slug);
    const response = await fetch(releaseUrl, { signal: AbortSignal.timeout(5_000) });
    if (!response.ok) continue;
    const release = await response.json();
    if (release.releaseId === candidate.manifest.releaseId && release.state === expectedState) { matched = true; break; }
  }
  if (!matched) reject("public-smoke-identity");
  process.stdout.write(canonical({ verified: true, state: expectedState, releaseId: candidate.manifest.releaseId }));
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "prepare") return prepare(args);
  if (command === "verify-candidate") { const value = verifyCandidate(); process.stdout.write(canonical({ verified: true, sourceCommit: value.manifest.sourceCommit, manifestSha256: value.digest })); return; }
  if (command === "ingest-ci-evidence") return ingestCiEvidence(args);
  if (command === "verify-ci-evidence") return verifyCi(args);
  if (command === "record-evidence-commit") return recordEvidenceCommit(args);
  if (command === "freeze") return freeze(args);
  if (command === "verify-frozen") return verifyFrozen();
  if (command === "public-smoke") return publicSmoke(args);
  reject("command");
}

main().catch((error) => {
  const code = error instanceof Error && /^[A-Za-z0-9-]+$/.test(error.message) ? error.message : "release-controller-failed";
  process.stderr.write(`Phase 5 release rejected: ${code}\n`);
  process.exitCode = 1;
});
