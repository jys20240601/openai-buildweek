import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

export const CLASSROOM_PROFILE = Object.freeze({
  version: "classroom-v1",
  members: 12,
  sseReaders: 12,
  protocolConnectors: 2,
  messages: 120,
  idempotencyRetries: 1,
  snapshots: 200,
  tasks: 48,
  artifacts: 12,
  artifactBytes: 64 * 1024,
  presenceWrites: 12,
  healthChecks: 20,
  publicPages: 5,
  attempts: 2,
});

export const EXPECTED_OPERATIONS_PER_ATTEMPT = CLASSROOM_PROFILE.members * 2
  + CLASSROOM_PROFILE.sseReaders
  + CLASSROOM_PROFILE.protocolConnectors * 4
  + CLASSROOM_PROFILE.messages
  + CLASSROOM_PROFILE.idempotencyRetries
  + CLASSROOM_PROFILE.snapshots
  + CLASSROOM_PROFILE.tasks
  + CLASSROOM_PROFILE.artifacts * 2
  + CLASSROOM_PROFILE.presenceWrites
  + CLASSROOM_PROFILE.healthChecks
  + CLASSROOM_PROFILE.publicPages
  + 1;

export const EXPECTED_RECEIPTS_PER_ATTEMPT = CLASSROOM_PROFILE.members
  + CLASSROOM_PROFILE.protocolConnectors * 2
  + CLASSROOM_PROFILE.presenceWrites
  + CLASSROOM_PROFILE.messages
  + CLASSROOM_PROFILE.tasks
  + CLASSROOM_PROFILE.artifacts;

export const EXPECTED_LATENCY_SAMPLES = Object.freeze({
  health: CLASSROOM_PROFILE.healthChecks,
  snapshot: CLASSROOM_PROFILE.snapshots,
  mutation: CLASSROOM_PROFILE.presenceWrites + CLASSROOM_PROFILE.messages + CLASSROOM_PROFILE.idempotencyRetries + CLASSROOM_PROFILE.tasks + CLASSROOM_PROFILE.artifacts,
  publicPage: CLASSROOM_PROFILE.publicPages,
});

export const METRIC_DEFINITIONS = Object.freeze({
  requestBytes: "UTF-8 bytes via Buffer.byteLength(serialized request, utf8)",
  responseBytes: "UTF-8 bytes via Buffer.byteLength(serialized response, utf8)",
  payloadBytes: "UTF-8 bytes via Buffer.byteLength(user payload, utf8)",
  userTextCodePoints: "Unicode code points via string iteration",
  artifactBytes: "raw decoded bytes",
  operationCounts: "attempted operations including every success and failure",
  latencyMilliseconds: "monotonic performance.now elapsed milliseconds",
});

export const RELEASE_THRESHOLDS = Object.freeze({
  unexpected5xx: 0,
  timeouts: 0,
  eventGaps: 0,
  duplicateAcceptedEffects: 0,
  artifactChecksumMismatches: 0,
  healthP95Ms: 250,
  snapshotP95Ms: 750,
  mutationP95Ms: 1000,
  publicPageP95Ms: 3000,
});

export const REPORT_KEYS = Object.freeze([
  "schemaVersion",
  "profile",
  "metricDefinitions",
  "thresholds",
  "attemptDenominator",
  "passedAttempts",
  "failedAttempts",
  "claimable",
  "totals",
  "latency",
  "integrity",
  "failures",
  "attempts",
]);

const PROFILE_KEYS = Object.freeze(Object.keys(CLASSROOM_PROFILE));
const TARGET_KEYS = Object.freeze([
  "origin",
  "port",
  "workspaceRoot",
  "distRoot",
  "databasePath",
  "artifactRoot",
  "reportRoot",
]);
const LATENCY_CLASSES = Object.freeze(["health", "snapshot", "mutation", "publicPage"]);
const WORKLOAD_KEYS = Object.freeze([
  "members",
  "sseReaders",
  "protocolConnectors",
  "messages",
  "idempotencyRetries",
  "snapshots",
  "tasks",
  "artifacts",
  "presenceWrites",
  "healthChecks",
  "publicPages",
]);
const ATTEMPT_INPUT_KEYS = Object.freeze([
  "attempt",
  "profile",
  "status",
  "target",
  "totals",
  "workload",
  "sizes",
  "latencySamples",
  "unexpected5xx",
  "timeouts",
  "eventContinuity",
  "receiptUniqueness",
  "artifactChecksums",
  "failures",
  "receiptIds",
  "responseEffectKeys",
]);
const COUNT_KEYS = Object.freeze(["planned", "attempted", "passed", "failed"]);
const SIZE_KEYS = Object.freeze(["requestBytes", "responseBytes", "payloadBytes", "userTextCodePoints", "artifactBytes"]);
const TARGET_SUMMARY_KEYS = Object.freeze(["scope", "port", "dist", "database", "artifacts"]);
const SCRIPT_PATH = fileURLToPath(import.meta.url);
const WORKSPACE_ROOT = path.resolve(path.dirname(SCRIPT_PATH), "..");
const NEXT_CLI = path.join(WORKSPACE_ROOT, "node_modules", "next", "dist", "bin", "next");
const REQUEST_TIMEOUT_MS = 15_000;
export const SSE_HANDSHAKE_TIMEOUT_MS = 10_000;
export const BUILD_TIMEOUT_MS = 5 * 60_000;

export function utf8Bytes(value) {
  if (typeof value !== "string") throw new Error("INVALID_TEXT_METRIC");
  return Buffer.byteLength(value, "utf8");
}

export function unicodeCodePoints(value) {
  if (typeof value !== "string") throw new Error("INVALID_TEXT_METRIC");
  return [...value].length;
}

export function rawArtifactBytes(value) {
  if (!Buffer.isBuffer(value)) throw new Error("INVALID_ARTIFACT_METRIC");
  return value.length;
}

export function latencySummary(samples) {
  if (!Array.isArray(samples) || samples.length === 0 || samples.some((value) => typeof value !== "number" || !Number.isFinite(value) || value <= 0)) {
    throw new Error("INVALID_LATENCY_SAMPLES");
  }
  const sorted = [...samples].sort((left, right) => left - right);
  const nearestRank = (percentile) => sorted[Math.ceil(percentile * sorted.length) - 1];
  return {
    p50: nearestRank(0.5),
    p95: nearestRank(0.95),
    max: sorted.at(-1),
  };
}

export function validateClassroomProfile(candidate) {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) throw new Error("INVALID_CLASSROOM_PROFILE");
  if (Object.keys(candidate).length !== PROFILE_KEYS.length || PROFILE_KEYS.some((key) => !Object.hasOwn(candidate, key))) {
    throw new Error("INVALID_CLASSROOM_PROFILE");
  }
  for (const key of PROFILE_KEYS) {
    if (candidate[key] !== CLASSROOM_PROFILE[key]) throw new Error("INVALID_CLASSROOM_PROFILE");
    if (key !== "version" && (!Number.isSafeInteger(candidate[key]) || candidate[key] <= 0)) throw new Error("INVALID_CLASSROOM_PROFILE");
  }
  return true;
}

function inside(parent, child) {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return relative !== "" && !relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative);
}

function samePath(left, right) {
  return path.resolve(left).toLowerCase() === path.resolve(right).toLowerCase();
}

function sameOrInside(parent, child) {
  return samePath(parent, child) || inside(parent, child);
}

function canonicalExistingAncestors(candidate) {
  const suffix = [];
  let cursor = path.resolve(candidate);
  while (!existsSync(cursor)) {
    const parent = path.dirname(cursor);
    if (parent === cursor) throw new Error("UNSAFE_LOAD_TARGET");
    suffix.unshift(path.basename(cursor));
    cursor = parent;
  }
  return path.resolve(realpathSync.native(cursor), ...suffix);
}

function hasReparseAncestor(boundary, candidate) {
  const root = path.resolve(boundary), target = path.resolve(candidate);
  if (!sameOrInside(root, target)) return true;
  let cursor = target;
  while (true) {
    try {
      if (lstatSync(cursor).isSymbolicLink()) return true;
    } catch {}
    if (samePath(cursor, root)) return false;
    const parent = path.dirname(cursor);
    if (parent === cursor) return true;
    cursor = parent;
  }
}

export function assertIsolatedTarget(target) {
  if (!target || typeof target !== "object" || Array.isArray(target)) throw new Error("UNSAFE_LOAD_TARGET");
  if (Object.keys(target).length !== TARGET_KEYS.length || TARGET_KEYS.some((key) => !Object.hasOwn(target, key))) throw new Error("UNSAFE_LOAD_TARGET");
  if (!Number.isSafeInteger(target.port) || target.port < 1024 || target.port > 65_535 || target.port === 3108) throw new Error("UNSAFE_LOAD_TARGET");
  let parsed;
  try {
    parsed = new URL(target.origin);
  } catch {
    throw new Error("UNSAFE_LOAD_TARGET");
  }
  if (parsed.protocol !== "http:" || parsed.hostname !== "127.0.0.1" || parsed.port !== String(target.port)
    || parsed.pathname !== "/" || parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error("UNSAFE_LOAD_TARGET");
  const workspaceRoot = path.resolve(target.workspaceRoot);
  const testResultsRoot = path.join(workspaceRoot, "test-results");
  if (!samePath(workspaceRoot, WORKSPACE_ROOT) || !TARGET_KEYS.slice(3).every((key) => typeof target[key] === "string" && path.isAbsolute(target[key]))) {
    throw new Error("UNSAFE_LOAD_TARGET");
  }
  const canonicalWorkspace = canonicalExistingAncestors(workspaceRoot);
  const canonicalExpectedWorkspace = canonicalExistingAncestors(WORKSPACE_ROOT);
  if (!samePath(canonicalWorkspace, canonicalExpectedWorkspace)) throw new Error("UNSAFE_LOAD_TARGET");
  const candidatePaths = [target.distRoot, target.databasePath, target.artifactRoot, target.reportRoot];
  if (!candidatePaths.every((value) => inside(testResultsRoot, value))
    || candidatePaths.some((value) => hasReparseAncestor(testResultsRoot, value))) {
    throw new Error("UNSAFE_LOAD_TARGET");
  }
  const canonicalTestResults = canonicalExistingAncestors(testResultsRoot);
  const canonicalPaths = candidatePaths.map(canonicalExistingAncestors);
  if (!canonicalPaths.every((value) => inside(canonicalTestResults, value))) throw new Error("UNSAFE_LOAD_TARGET");
  const liveDatabase = path.join(workspaceRoot, ".data", "opencollab.sqlite");
  const liveArtifacts = path.join(workspaceRoot, ".data", "artifacts");
  const canonicalLiveDatabase = canonicalExistingAncestors(liveDatabase);
  const canonicalLiveArtifacts = canonicalExistingAncestors(liveArtifacts);
  if (samePath(canonicalPaths[1], canonicalLiveDatabase) || sameOrInside(canonicalLiveArtifacts, canonicalPaths[2])) {
    throw new Error("UNSAFE_LOAD_TARGET");
  }
  return true;
}

function emptyLatencySamples() {
  return { health: [], snapshot: [], mutation: [], publicPage: [] };
}

function emptyTotals(planned) {
  return { planned, attempted: 0, passed: 0, failed: 0 };
}

function summarizeMaybe(samples) {
  return samples.length > 0 ? { ...latencySummary(samples), sampleCount: samples.length } : { p50: null, p95: null, max: null, sampleCount: 0 };
}

function safeCount(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function safeLabel(value, fallback) {
  return typeof value === "string" && /^[a-z][a-z0-9_]{0,63}$/.test(value) ? value : fallback;
}

function safeSha256(value) {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value) ? value : null;
}

function safeCounts(value) {
  return {
    planned: safeCount(value?.planned),
    attempted: safeCount(value?.attempted),
    passed: safeCount(value?.passed),
    failed: safeCount(value?.failed),
  };
}

function exactKeys(value, keys) {
  return !!value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length
    && keys.every((key) => Object.hasOwn(value, key));
}

function exactProfile(value) {
  try {
    validateClassroomProfile(value);
    return true;
  } catch {
    return false;
  }
}

function safeAttempt(attempt, expectedAttempt) {
  const attemptShapeValid = exactKeys(attempt, ATTEMPT_INPUT_KEYS);
  const profileValid = exactProfile(attempt?.profile);
  const targetShapeValid = exactKeys(attempt?.target, TARGET_SUMMARY_KEYS)
    && attempt.target.scope === "loopback"
    && Number.isSafeInteger(attempt.target.port)
    && attempt.target.port >= 1024
    && attempt.target.port <= 65_535
    && attempt.target.port !== 3108
    && attempt.target.dist === "isolated"
    && attempt.target.database === "isolated"
    && attempt.target.artifacts === "isolated";
  const targetPort = Number.isSafeInteger(attempt.target?.port) && attempt.target.port >= 1024 && attempt.target.port <= 65_535 && attempt.target.port !== 3108
    ? attempt.target.port
    : null;
  const totalsShapeValid = exactKeys(attempt?.totals, COUNT_KEYS)
    && COUNT_KEYS.every((key) => Number.isSafeInteger(attempt.totals[key]) && attempt.totals[key] >= 0);
  const workloadShapeValid = exactKeys(attempt?.workload, WORKLOAD_KEYS)
    && WORKLOAD_KEYS.every((name) => exactKeys(attempt.workload[name], COUNT_KEYS)
      && COUNT_KEYS.every((key) => Number.isSafeInteger(attempt.workload[name][key]) && attempt.workload[name][key] >= 0));
  const sizesShapeValid = exactKeys(attempt?.sizes, SIZE_KEYS)
    && SIZE_KEYS.every((key) => Number.isSafeInteger(attempt.sizes[key]) && attempt.sizes[key] >= 0);
  const latencyShapeValid = exactKeys(attempt?.latencySamples, LATENCY_CLASSES)
    && LATENCY_CLASSES.every((name) => {
      try {
        if (!Array.isArray(attempt.latencySamples[name]) || attempt.latencySamples[name].length !== EXPECTED_LATENCY_SAMPLES[name]) return false;
        latencySummary(attempt.latencySamples[name]);
        return true;
      } catch {
        return false;
      }
    });
  const eventShapeValid = exactKeys(attempt?.eventContinuity, ["readers", "contiguous", "gaps"])
    && Number.isSafeInteger(attempt.eventContinuity.readers)
    && typeof attempt.eventContinuity.contiguous === "boolean"
    && Array.isArray(attempt.eventContinuity.gaps);
  const receiptShapeValid = exactKeys(attempt?.receiptUniqueness, ["accepted", "unique", "duplicates", "responseEffectKeys", "idempotencyRetries"])
    && Number.isSafeInteger(attempt.receiptUniqueness.accepted)
    && Number.isSafeInteger(attempt.receiptUniqueness.unique)
    && Array.isArray(attempt.receiptUniqueness.duplicates)
    && exactKeys(attempt.receiptUniqueness.responseEffectKeys, ["numerator", "denominator", "duplicateCount"])
    && ["numerator", "denominator", "duplicateCount"].every((key) => Number.isSafeInteger(attempt.receiptUniqueness.responseEffectKeys[key]) && attempt.receiptUniqueness.responseEffectKeys[key] >= 0)
    && exactKeys(attempt.receiptUniqueness.idempotencyRetries, ["numerator", "denominator", "replayed", "sameReceipt", "sameEffect", "backendSignatureMatchesBeforeRetry", "backendSignatureMatches", "totalMessagesBeforeRetry", "totalMessagesAfterRetry", "expectedTotalMessagesAfterRetry", "duplicateEffectCount"])
    && ["numerator", "denominator", "backendSignatureMatchesBeforeRetry", "backendSignatureMatches", "totalMessagesBeforeRetry", "totalMessagesAfterRetry", "expectedTotalMessagesAfterRetry", "duplicateEffectCount"].every((key) => Number.isSafeInteger(attempt.receiptUniqueness.idempotencyRetries[key]) && attempt.receiptUniqueness.idempotencyRetries[key] >= 0)
    && ["replayed", "sameReceipt", "sameEffect"].every((key) => typeof attempt.receiptUniqueness.idempotencyRetries[key] === "boolean");
  const artifactShapeValid = exactKeys(attempt?.artifactChecksums, ["expected", "matched", "checks", "mismatches"])
    && Number.isSafeInteger(attempt.artifactChecksums.expected)
    && Number.isSafeInteger(attempt.artifactChecksums.matched)
    && Array.isArray(attempt.artifactChecksums.checks)
    && attempt.artifactChecksums.checks.length === CLASSROOM_PROFILE.artifacts
    && attempt.artifactChecksums.checks.every((check, index) => exactKeys(check, ["artifact", "expectedSha256", "metadataSha256", "downloadedSha256", "matched"])
      && check.artifact === index + 1
      && safeSha256(check.expectedSha256) !== null
      && (check.metadataSha256 === null || safeSha256(check.metadataSha256) !== null)
      && (check.downloadedSha256 === null || safeSha256(check.downloadedSha256) !== null)
      && typeof check.matched === "boolean")
    && Array.isArray(attempt.artifactChecksums.mismatches);
  const failuresShapeValid = Array.isArray(attempt?.failures)
    && attempt.failures.every((failure) => exactKeys(failure, ["operation", "category", "status"])
      && typeof failure.operation === "string"
      && typeof failure.category === "string"
      && (failure.status === null || Number.isInteger(failure.status)));
  const receiptIdsValid = Array.isArray(attempt?.receiptIds)
    && attempt.receiptIds.length === EXPECTED_RECEIPTS_PER_ATTEMPT
    && attempt.receiptIds.every((id) => typeof id === "string" && id.length > 0 && id.length <= 200)
    && new Set(attempt.receiptIds).size === EXPECTED_RECEIPTS_PER_ATTEMPT;
  const responseEffectKeysValid = Array.isArray(attempt?.responseEffectKeys)
    && attempt.responseEffectKeys.length === EXPECTED_RECEIPTS_PER_ATTEMPT
    && attempt.responseEffectKeys.every((id) => typeof id === "string" && /^[a-z_]+:[0-9a-f-]{8,}$/.test(id) && id.length <= 220)
    && new Set(attempt.responseEffectKeys).size === EXPECTED_RECEIPTS_PER_ATTEMPT;
  const latencySamples = Object.fromEntries(LATENCY_CLASSES.map((name) => [name, latencyShapeValid ? attempt.latencySamples[name] : []]));
  const rawFailures = failuresShapeValid ? attempt.failures : [];
  const normalized = {
    attempt: safeCount(attempt.attempt),
    profile: profileValid ? CLASSROOM_PROFILE : null,
    status: "failed",
    target: { scope: "loopback", port: targetPort, dist: "isolated", database: "isolated", artifacts: "isolated" },
    totals: safeCounts(attempt.totals),
    workload: Object.fromEntries(WORKLOAD_KEYS.filter((name) => attempt.workload?.[name]).map((name) => [name, safeCounts(attempt.workload[name])])),
    sizes: {
      requestBytes: safeCount(attempt.sizes?.requestBytes),
      responseBytes: safeCount(attempt.sizes?.responseBytes),
      payloadBytes: safeCount(attempt.sizes?.payloadBytes),
      userTextCodePoints: safeCount(attempt.sizes?.userTextCodePoints),
      artifactBytes: safeCount(attempt.sizes?.artifactBytes),
    },
    unexpected5xx: safeCount(attempt.unexpected5xx),
    timeouts: safeCount(attempt.timeouts),
    latency: Object.fromEntries(LATENCY_CLASSES.map((name) => [name, summarizeMaybe(latencySamples[name])])),
    eventContinuity: {
      readers: safeCount(attempt.eventContinuity?.readers),
      contiguous: attempt.eventContinuity?.contiguous === true,
      gapCount: Array.isArray(attempt.eventContinuity?.gaps) ? attempt.eventContinuity.gaps.length : 0,
    },
    receiptUniqueness: {
      accepted: safeCount(attempt.receiptUniqueness?.accepted),
      unique: safeCount(attempt.receiptUniqueness?.unique),
      duplicateCount: Array.isArray(attempt.receiptUniqueness?.duplicates) ? attempt.receiptUniqueness.duplicates.length : 0,
      responseEffectKeys: {
        numerator: safeCount(attempt.receiptUniqueness?.responseEffectKeys?.numerator),
        denominator: safeCount(attempt.receiptUniqueness?.responseEffectKeys?.denominator),
        duplicateCount: safeCount(attempt.receiptUniqueness?.responseEffectKeys?.duplicateCount),
      },
      idempotencyRetries: {
        numerator: safeCount(attempt.receiptUniqueness?.idempotencyRetries?.numerator),
        denominator: safeCount(attempt.receiptUniqueness?.idempotencyRetries?.denominator),
        replayed: attempt.receiptUniqueness?.idempotencyRetries?.replayed === true,
        sameReceipt: attempt.receiptUniqueness?.idempotencyRetries?.sameReceipt === true,
        sameEffect: attempt.receiptUniqueness?.idempotencyRetries?.sameEffect === true,
        backendSignatureMatchesBeforeRetry: safeCount(attempt.receiptUniqueness?.idempotencyRetries?.backendSignatureMatchesBeforeRetry),
        backendSignatureMatches: safeCount(attempt.receiptUniqueness?.idempotencyRetries?.backendSignatureMatches),
        totalMessagesBeforeRetry: safeCount(attempt.receiptUniqueness?.idempotencyRetries?.totalMessagesBeforeRetry),
        totalMessagesAfterRetry: safeCount(attempt.receiptUniqueness?.idempotencyRetries?.totalMessagesAfterRetry),
        expectedTotalMessagesAfterRetry: safeCount(attempt.receiptUniqueness?.idempotencyRetries?.expectedTotalMessagesAfterRetry),
        duplicateEffectCount: safeCount(attempt.receiptUniqueness?.idempotencyRetries?.duplicateEffectCount),
      },
    },
    artifactChecksums: {
      expected: safeCount(attempt.artifactChecksums?.expected),
      matched: safeCount(attempt.artifactChecksums?.matched),
      checks: artifactShapeValid ? attempt.artifactChecksums.checks.map((check) => ({
        artifact: check.artifact,
        expectedSha256: safeSha256(check.expectedSha256),
        metadataSha256: safeSha256(check.metadataSha256),
        downloadedSha256: safeSha256(check.downloadedSha256),
        matched: check.matched,
      })) : [],
      mismatchCount: Array.isArray(attempt.artifactChecksums?.mismatches) ? attempt.artifactChecksums.mismatches.length : 0,
    },
    failures: rawFailures.map((failure) => ({
      operation: safeLabel(failure.operation, "redacted"),
      category: safeLabel(failure.category, "redacted"),
      status: Number.isInteger(failure.status) ? failure.status : null,
    })),
  };
  const workloadPass = workloadShapeValid && WORKLOAD_KEYS.every((name) => {
    const expected = CLASSROOM_PROFILE[name];
    const counts = attempt.workload[name];
    return counts.planned === expected && counts.attempted === expected && counts.passed === expected && counts.failed === 0;
  });
  const totalsPass = totalsShapeValid
    && attempt.totals.planned === EXPECTED_OPERATIONS_PER_ATTEMPT
    && attempt.totals.attempted === EXPECTED_OPERATIONS_PER_ATTEMPT
    && attempt.totals.passed === EXPECTED_OPERATIONS_PER_ATTEMPT
    && attempt.totals.failed === 0;
  const sizesPass = sizesShapeValid && attempt.sizes.artifactBytes === CLASSROOM_PROFILE.artifacts * CLASSROOM_PROFILE.artifactBytes;
  const receiptPass = receiptShapeValid
    && receiptIdsValid
    && responseEffectKeysValid
    && attempt.receiptUniqueness.accepted === EXPECTED_RECEIPTS_PER_ATTEMPT
    && attempt.receiptUniqueness.unique === EXPECTED_RECEIPTS_PER_ATTEMPT
    && attempt.receiptUniqueness.duplicates.length === 0
    && attempt.receiptUniqueness.responseEffectKeys.numerator === EXPECTED_RECEIPTS_PER_ATTEMPT
    && attempt.receiptUniqueness.responseEffectKeys.denominator === EXPECTED_RECEIPTS_PER_ATTEMPT
    && attempt.receiptUniqueness.responseEffectKeys.duplicateCount === 0
    && attempt.receiptUniqueness.idempotencyRetries.numerator === CLASSROOM_PROFILE.idempotencyRetries
    && attempt.receiptUniqueness.idempotencyRetries.denominator === CLASSROOM_PROFILE.idempotencyRetries
    && attempt.receiptUniqueness.idempotencyRetries.replayed
    && attempt.receiptUniqueness.idempotencyRetries.sameReceipt
    && attempt.receiptUniqueness.idempotencyRetries.sameEffect
    && attempt.receiptUniqueness.idempotencyRetries.backendSignatureMatchesBeforeRetry === 1
    && attempt.receiptUniqueness.idempotencyRetries.backendSignatureMatches === 1
    && attempt.receiptUniqueness.idempotencyRetries.totalMessagesBeforeRetry === CLASSROOM_PROFILE.messages
    && attempt.receiptUniqueness.idempotencyRetries.totalMessagesAfterRetry === attempt.receiptUniqueness.idempotencyRetries.totalMessagesBeforeRetry
    && attempt.receiptUniqueness.idempotencyRetries.totalMessagesAfterRetry === attempt.receiptUniqueness.idempotencyRetries.expectedTotalMessagesAfterRetry
    && attempt.receiptUniqueness.idempotencyRetries.duplicateEffectCount === 0;
  const artifactPass = artifactShapeValid
    && attempt.artifactChecksums.expected === CLASSROOM_PROFILE.artifacts
    && attempt.artifactChecksums.matched === CLASSROOM_PROFILE.artifacts
    && attempt.artifactChecksums.mismatches.length === 0
    && new Set(attempt.artifactChecksums.checks.map((check) => check.expectedSha256)).size === CLASSROOM_PROFILE.artifacts
    && attempt.artifactChecksums.checks.every((check) => check.matched
      && check.expectedSha256 === check.metadataSha256
      && check.expectedSha256 === check.downloadedSha256);
  const noUnaccountedFailures = failuresShapeValid
    && attempt.failures.length >= normalized.totals.failed
    && attempt.unexpected5xx === 0
    && attempt.timeouts === 0;
  const latencyWithinThresholds = normalized.latency.health.sampleCount > 0
    && normalized.latency.snapshot.sampleCount > 0
    && normalized.latency.mutation.sampleCount > 0
    && normalized.latency.publicPage.sampleCount > 0
    && normalized.latency.health.p95 <= RELEASE_THRESHOLDS.healthP95Ms
    && normalized.latency.snapshot.p95 <= RELEASE_THRESHOLDS.snapshotP95Ms
    && normalized.latency.mutation.p95 <= RELEASE_THRESHOLDS.mutationP95Ms
    && normalized.latency.publicPage.p95 <= RELEASE_THRESHOLDS.publicPageP95Ms;
  const gates = [
    [attemptShapeValid, "invalid_attempt_shape"],
    [attempt.attempt === expectedAttempt, "invalid_attempt_number"],
    [profileValid, "invalid_profile"],
    [targetShapeValid, "invalid_target_summary"],
    [totalsShapeValid, "invalid_totals_shape"],
    [workloadShapeValid, "invalid_workload_shape"],
    [sizesShapeValid, "invalid_sizes_shape"],
    [latencyShapeValid, "invalid_latency_shape"],
    [eventShapeValid, "invalid_event_shape"],
    [receiptShapeValid, "invalid_receipt_shape"],
    [artifactShapeValid, "invalid_artifact_shape"],
    [failuresShapeValid, "invalid_failures_shape"],
    [receiptIdsValid, "invalid_receipt_ids"],
    [responseEffectKeysValid, "invalid_response_effect_keys"],
    [totalsPass, "incomplete_operation_totals"],
    [workloadPass, "incomplete_workload"],
    [sizesPass, "incomplete_size_evidence"],
    [receiptPass, "incomplete_receipts"],
    [artifactPass, "incomplete_artifact_checksums"],
    [noUnaccountedFailures, "unaccounted_failures"],
  ];
  for (const [valid, category] of gates) {
    if (!valid) normalized.failures.push({ operation: "evidence_gate", category, status: null });
  }
  const factsPass = attempt.status === "passed"
    && attemptShapeValid
    && attempt.attempt === expectedAttempt
    && profileValid
    && targetShapeValid
    && totalsPass
    && workloadPass
    && sizesPass
    && receiptPass
    && noUnaccountedFailures
    && normalized.eventContinuity.readers === CLASSROOM_PROFILE.sseReaders
    && normalized.eventContinuity.contiguous
    && normalized.eventContinuity.gapCount === 0
    && normalized.receiptUniqueness.accepted === normalized.receiptUniqueness.unique
    && normalized.receiptUniqueness.duplicateCount === 0
    && normalized.receiptUniqueness.responseEffectKeys.numerator === normalized.receiptUniqueness.responseEffectKeys.denominator
    && normalized.receiptUniqueness.responseEffectKeys.duplicateCount === 0
    && normalized.receiptUniqueness.idempotencyRetries.numerator === normalized.receiptUniqueness.idempotencyRetries.denominator
    && normalized.receiptUniqueness.idempotencyRetries.duplicateEffectCount === 0
    && artifactPass
    && normalized.failures.length === 0
    && latencyWithinThresholds;
  normalized.status = factsPass ? "passed" : "failed";
  if (!factsPass && normalized.failures.length === 0) normalized.failures.push({ operation: "attempt_gate", category: "facts_failed", status: null });
  return normalized;
}

export function aggregateClassroomAttempts(attempts) {
  if (!Array.isArray(attempts) || attempts.length !== CLASSROOM_PROFILE.attempts) throw new Error("INVALID_ATTEMPT_DENOMINATOR");
  const normalized = attempts.map((attempt, index) => safeAttempt(attempt, index + 1));
  const samples = emptyLatencySamples();
  for (const attempt of attempts) {
    for (const name of LATENCY_CLASSES) samples[name].push(...(attempt.latencySamples?.[name] || []));
  }
  const totals = normalized.reduce((sum, attempt) => ({
    planned: sum.planned + Number(attempt.totals?.planned || 0),
    attempted: sum.attempted + Number(attempt.totals?.attempted || 0),
    passed: sum.passed + Number(attempt.totals?.passed || 0),
    failed: sum.failed + Number(attempt.totals?.failed || 0),
  }), emptyTotals(0));
  const passedAttempts = normalized.filter((attempt) => attempt.status === "passed").length;
  const failures = normalized.flatMap((attempt) => attempt.failures.map((failure) => ({ attempt: attempt.attempt, ...failure })));
  return {
    schemaVersion: "phase5-classroom-load-v1",
    profile: CLASSROOM_PROFILE,
    metricDefinitions: METRIC_DEFINITIONS,
    thresholds: RELEASE_THRESHOLDS,
    attemptDenominator: CLASSROOM_PROFILE.attempts,
    passedAttempts,
    failedAttempts: CLASSROOM_PROFILE.attempts - passedAttempts,
    claimable: passedAttempts === CLASSROOM_PROFILE.attempts,
    totals,
    latency: Object.fromEntries(LATENCY_CLASSES.map((name) => [name, summarizeMaybe(samples[name])])),
    integrity: {
      eventContinuity: normalized.every((attempt) => attempt.eventContinuity.contiguous),
      receiptUniqueness: normalized.every((attempt) => attempt.receiptUniqueness.accepted === attempt.receiptUniqueness.unique
        && attempt.receiptUniqueness.duplicateCount === 0
        && attempt.receiptUniqueness.responseEffectKeys.numerator === attempt.receiptUniqueness.responseEffectKeys.denominator
        && attempt.receiptUniqueness.responseEffectKeys.duplicateCount === 0
        && attempt.receiptUniqueness.idempotencyRetries.numerator === attempt.receiptUniqueness.idempotencyRetries.denominator
        && attempt.receiptUniqueness.idempotencyRetries.replayed
        && attempt.receiptUniqueness.idempotencyRetries.sameReceipt
        && attempt.receiptUniqueness.idempotencyRetries.sameEffect
        && attempt.receiptUniqueness.idempotencyRetries.backendSignatureMatchesBeforeRetry === 1
        && attempt.receiptUniqueness.idempotencyRetries.backendSignatureMatches === 1
        && attempt.receiptUniqueness.idempotencyRetries.totalMessagesBeforeRetry === CLASSROOM_PROFILE.messages
        && attempt.receiptUniqueness.idempotencyRetries.totalMessagesAfterRetry === attempt.receiptUniqueness.idempotencyRetries.totalMessagesBeforeRetry
        && attempt.receiptUniqueness.idempotencyRetries.totalMessagesAfterRetry === attempt.receiptUniqueness.idempotencyRetries.expectedTotalMessagesAfterRetry
        && attempt.receiptUniqueness.idempotencyRetries.duplicateEffectCount === 0),
      artifactChecksums: normalized.every((attempt) => attempt.artifactChecksums.expected === attempt.artifactChecksums.matched
        && attempt.artifactChecksums.mismatchCount === 0
        && attempt.artifactChecksums.checks.length === CLASSROOM_PROFILE.artifacts
        && attempt.artifactChecksums.checks.every((check) => check.matched)),
    },
    failures,
    attempts: normalized,
  };
}

export function assertPublicReportSafe(value) {
  const serialized = typeof value === "string" ? value : JSON.stringify(value);
  const forbidden = /(?:\bBearer\b|oca_|oc_|\btoken\b|password|credential|secret|rawError|rawBody|private content|[A-Za-z]:[\\/]|\/Users\/|\/home\/|wedig\.dev|:3108)/i;
  if (forbidden.test(serialized)) throw new Error("UNSAFE_PUBLIC_REPORT");
  return true;
}

function markdownNumber(value) {
  return value === null ? "n/a" : String(Number(value.toFixed(3)));
}

export function classroomReportMarkdown(report) {
  if (!report || Object.keys(report).length !== REPORT_KEYS.length || REPORT_KEYS.some((key, index) => Object.keys(report)[index] !== key)) {
    throw new Error("INVALID_REPORT_SHAPE");
  }
  const lines = [
    `# Phase 5 ${report.profile.version} load evidence`,
    "",
    "This evidence describes only the exact isolated profile executed below. It is not an extrapolated capacity claim.",
    "",
    "## Outcome",
    "",
    "| Metric | Value |",
    "| --- | ---: |",
    `| Attempt denominator | ${report.attemptDenominator} |`,
    `| Passed attempts | ${report.passedAttempts} |`,
    `| Failed attempts | ${report.failedAttempts} |`,
    `| Claimable | ${report.claimable ? "yes" : "no"} |`,
    `| Planned operations | ${report.totals.planned} |`,
    `| Attempted operations | ${report.totals.attempted} |`,
    `| Passed operations | ${report.totals.passed} |`,
    `| Failed operations | ${report.totals.failed} |`,
    "",
    "## Fixed profile",
    "",
    "| Field | Value |",
    "| --- | ---: |",
    ...Object.entries(report.profile).map(([name, value]) => `| ${name} | ${value} |`),
    "",
    "## Latency in monotonic milliseconds",
    "",
    "| Class | p50 (ms) | p95 (ms) | max (ms) | Samples |",
    "| --- | ---: | ---: | ---: | ---: |",
    ...LATENCY_CLASSES.map((name) => {
      const value = report.latency[name];
      return `| ${name} | ${markdownNumber(value.p50)} | ${markdownNumber(value.p95)} | ${markdownNumber(value.max)} | ${value.sampleCount} |`;
    }),
    "",
    "## Metric definitions",
    "",
    ...Object.entries(report.metricDefinitions).map(([name, definition]) => `- ${name}: ${definition}`),
    "",
    "## Release thresholds",
    "",
    "| Gate | Limit |",
    "| --- | ---: |",
    ...Object.entries(report.thresholds).map(([name, value]) => `| ${name} | ${value} |`),
    "",
    "## Integrity",
    "",
    `- Event continuity: ${report.integrity.eventContinuity ? "pass" : "fail"}`,
    `- Receipt uniqueness: ${report.integrity.receiptUniqueness ? "pass" : "fail"}`,
    `- Artifact checksums: ${report.integrity.artifactChecksums ? "pass" : "fail"}`,
    "",
    "## Artifact SHA-256 evidence",
    "",
    "| Attempt | Artifact | Expected SHA-256 | Metadata SHA-256 | Downloaded SHA-256 | Match |",
    "| ---: | ---: | --- | --- | --- | --- |",
    ...report.attempts.flatMap((attempt) => attempt.artifactChecksums.checks.map((check) => `| ${attempt.attempt} | ${check.artifact} | ${check.expectedSha256} | ${check.metadataSha256 ?? "missing"} | ${check.downloadedSha256 ?? "missing"} | ${check.matched ? "yes" : "no"} |`)),
    "",
    "## Attempts",
    "",
    ...report.attempts.map((attempt) => `- Attempt ${attempt.attempt}: ${attempt.status}; ${attempt.totals.passed}/${attempt.totals.attempted} operations passed; event continuity ${attempt.eventContinuity.contiguous ? "pass" : "fail"}; receipt uniqueness ${attempt.receiptUniqueness.duplicateCount === 0 ? "pass" : "fail"}; distinct response effect keys ${attempt.receiptUniqueness.responseEffectKeys.numerator}/${attempt.receiptUniqueness.responseEffectKeys.denominator}; duplicate response effect keys ${attempt.receiptUniqueness.responseEffectKeys.duplicateCount}; identical-command retries ${attempt.receiptUniqueness.idempotencyRetries.numerator}/${attempt.receiptUniqueness.idempotencyRetries.denominator}; replayed ${attempt.receiptUniqueness.idempotencyRetries.replayed ? "yes" : "no"}; same receipt ${attempt.receiptUniqueness.idempotencyRetries.sameReceipt ? "yes" : "no"}; same returned effect ${attempt.receiptUniqueness.idempotencyRetries.sameEffect ? "yes" : "no"}; backend signature matches before retry ${attempt.receiptUniqueness.idempotencyRetries.backendSignatureMatchesBeforeRetry}; backend signature matches after retry ${attempt.receiptUniqueness.idempotencyRetries.backendSignatureMatches}; total backend messages before retry ${attempt.receiptUniqueness.idempotencyRetries.totalMessagesBeforeRetry}; total backend messages after retry ${attempt.receiptUniqueness.idempotencyRetries.totalMessagesAfterRetry}; expected total backend messages after retry ${attempt.receiptUniqueness.idempotencyRetries.expectedTotalMessagesAfterRetry}; backend retry duplicate effects ${attempt.receiptUniqueness.idempotencyRetries.duplicateEffectCount}; artifact checksums ${attempt.artifactChecksums.matched}/${attempt.artifactChecksums.expected}.`),
    "",
    "## Every failure",
    "",
    ...(report.failures.length > 0
      ? report.failures.map((failure) => `- Attempt ${failure.attempt}: ${failure.operation} / ${failure.category} / status ${failure.status ?? "none"}`)
      : ["- None."]),
    "",
  ];
  const markdown = lines.join("\n");
  assertPublicReportSafe(markdown);
  return markdown;
}

function plannedOperations() {
  return EXPECTED_OPERATIONS_PER_ATTEMPT;
}

function createAttemptState(attempt, port) {
  return {
    attempt,
    profile: CLASSROOM_PROFILE,
    status: "failed",
    target: { scope: "loopback", port, dist: "isolated", database: "isolated", artifacts: "isolated" },
    totals: emptyTotals(plannedOperations()),
    workload: Object.fromEntries([
      ["members", CLASSROOM_PROFILE.members],
      ["sseReaders", CLASSROOM_PROFILE.sseReaders],
      ["protocolConnectors", CLASSROOM_PROFILE.protocolConnectors],
      ["messages", CLASSROOM_PROFILE.messages],
      ["idempotencyRetries", CLASSROOM_PROFILE.idempotencyRetries],
      ["snapshots", CLASSROOM_PROFILE.snapshots],
      ["tasks", CLASSROOM_PROFILE.tasks],
      ["artifacts", CLASSROOM_PROFILE.artifacts],
      ["presenceWrites", CLASSROOM_PROFILE.presenceWrites],
      ["healthChecks", CLASSROOM_PROFILE.healthChecks],
      ["publicPages", CLASSROOM_PROFILE.publicPages],
    ].map(([name, planned]) => [name, { planned, attempted: 0, passed: 0, failed: 0 }])),
    sizes: { requestBytes: 0, responseBytes: 0, payloadBytes: 0, userTextCodePoints: 0, artifactBytes: 0 },
    latencySamples: emptyLatencySamples(),
    unexpected5xx: 0,
    timeouts: 0,
    eventContinuity: { readers: 0, contiguous: false, gaps: [] },
    receiptUniqueness: {
      accepted: 0,
      unique: 0,
      duplicates: [],
      responseEffectKeys: { numerator: 0, denominator: EXPECTED_RECEIPTS_PER_ATTEMPT, duplicateCount: 0 },
      idempotencyRetries: {
        numerator: 0,
        denominator: CLASSROOM_PROFILE.idempotencyRetries,
        replayed: false,
        sameReceipt: false,
        sameEffect: false,
        backendSignatureMatchesBeforeRetry: 0,
        backendSignatureMatches: 0,
        totalMessagesBeforeRetry: 0,
        totalMessagesAfterRetry: 0,
        expectedTotalMessagesAfterRetry: CLASSROOM_PROFILE.messages,
        duplicateEffectCount: 0,
      },
    },
    artifactChecksums: { expected: CLASSROOM_PROFILE.artifacts, matched: 0, checks: [], mismatches: [] },
    failures: [],
    receiptIds: [],
    responseEffectKeys: [],
  };
}

function recordFailure(state, operation, category, status = null) {
  state.failures.push({ operation, category, status: Number.isInteger(status) ? status : null });
}

function operationStart(state, workload) {
  state.totals.attempted += 1;
  if (workload) state.workload[workload].attempted += 1;
}

function operationEnd(state, workload, passed) {
  state.totals[passed ? "passed" : "failed"] += 1;
  if (workload) state.workload[workload][passed ? "passed" : "failed"] += 1;
}

function authHeaders(secret) {
  return secret ? { authorization: `Bearer ${secret}` } : {};
}

async function requestText(state, { operation, workload, latencyClass, url, method = "GET", headers = {}, body, expected = [200], payloadText = "" }) {
  operationStart(state, workload);
  const serializedBody = body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body);
  state.sizes.requestBytes += utf8Bytes(serializedBody);
  state.sizes.payloadBytes += utf8Bytes(payloadText);
  state.sizes.userTextCodePoints += unicodeCodePoints(payloadText);
  const started = performance.now();
  try {
    const response = await fetch(url, {
      method,
      headers: { ...headers, ...(serializedBody ? { "content-type": "application/json" } : {}) },
      ...(serializedBody ? { body: serializedBody } : {}),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const text = await response.text();
    const elapsed = Math.max(Number.EPSILON, performance.now() - started);
    state.sizes.responseBytes += utf8Bytes(text);
    if (latencyClass) state.latencySamples[latencyClass].push(elapsed);
    const passed = expected.includes(response.status);
    operationEnd(state, workload, passed);
    if (response.status >= 500) state.unexpected5xx += 1;
    if (!passed) recordFailure(state, operation, response.status >= 500 ? "unexpected_5xx" : "unexpected_status", response.status);
    return { passed, status: response.status, text, headers: response.headers };
  } catch (error) {
    const elapsed = Math.max(Number.EPSILON, performance.now() - started);
    if (latencyClass) state.latencySamples[latencyClass].push(elapsed);
    const timeout = error?.name === "TimeoutError" || error?.name === "AbortError";
    if (timeout) state.timeouts += 1;
    operationEnd(state, workload, false);
    recordFailure(state, operation, timeout ? "timeout" : "request_failed");
    return { passed: false, status: null, text: "", headers: new Headers() };
  }
}

async function requestJson(state, input) {
  const response = await requestText(state, input);
  if (!response.passed) return { ...response, value: null };
  try {
    return { ...response, value: JSON.parse(response.text) };
  } catch {
    operationEnd(state, input.workload, false);
    state.totals.passed -= 1;
    if (input.workload) state.workload[input.workload].passed -= 1;
    recordFailure(state, input.operation, "invalid_json", response.status);
    return { ...response, passed: false, value: null };
  }
}

async function requestBinary(state, { operation, url, headers = {}, expected = [200] }) {
  operationStart(state, null);
  const started = performance.now();
  try {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    const bytes = Buffer.from(await response.arrayBuffer());
    const elapsed = Math.max(Number.EPSILON, performance.now() - started);
    state.sizes.responseBytes += bytes.length;
    void elapsed;
    const passed = expected.includes(response.status);
    operationEnd(state, null, passed);
    if (response.status >= 500) state.unexpected5xx += 1;
    if (!passed) recordFailure(state, operation, response.status >= 500 ? "unexpected_5xx" : "unexpected_status", response.status);
    return { passed, status: response.status, bytes };
  } catch (error) {
    const elapsed = Math.max(Number.EPSILON, performance.now() - started);
    void elapsed;
    const timeout = error?.name === "TimeoutError" || error?.name === "AbortError";
    if (timeout) state.timeouts += 1;
    operationEnd(state, null, false);
    recordFailure(state, operation, timeout ? "timeout" : "request_failed");
    return { passed: false, status: null, bytes: Buffer.alloc(0) };
  }
}

function requireValue(result, operation) {
  if (!result.passed || !result.value) throw new Error(`DEPENDENCY_${operation}`);
  return result.value;
}

function cookieFrom(headers) {
  const values = typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [headers.get("set-cookie") || ""];
  return values.map((value) => value.split(";", 1)[0]).filter(Boolean).join("; ");
}

function receiptId(value) {
  return typeof value?.receipt?.id === "string" ? value.receipt.id : null;
}

function acceptReceipt(state, value, responseEffectKey) {
  const id = receiptId(value);
  if (!id || typeof responseEffectKey !== "string" || !/^[a-z_]+:[0-9a-f-]{8,}$/.test(responseEffectKey)) {
    recordFailure(state, "accepted_effect", !id ? "missing_receipt" : "missing_response_effect_key");
    return;
  }
  state.receiptIds.push(id);
  state.responseEffectKeys.push(responseEffectKey);
}

async function eachConcurrent(count, concurrency, action) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(count, concurrency) }, async () => {
    while (cursor < count) {
      const index = cursor;
      cursor += 1;
      await action(index);
    }
  });
  await Promise.all(workers);
}

export async function boundedSseHandshake(fetchImpl, url, headers, controller, timeoutMs = SSE_HANDSHAKE_TIMEOUT_MS) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || !controller?.signal) throw new Error("INVALID_SSE_HANDSHAKE_TIMEOUT");
  let timeout;
  const deadline = new Promise((_, reject) => {
    timeout = setTimeout(() => {
      controller.abort();
      const error = new Error("SSE_HANDSHAKE_TIMEOUT");
      error.name = "AbortError";
      reject(error);
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      fetchImpl(url, { headers, signal: controller.signal }),
      deadline,
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

async function openSse(state, origin, roomCode, member) {
  operationStart(state, "sseReaders");
  const controller = new AbortController();
  const started = performance.now();
  try {
    const response = await boundedSseHandshake(
      fetch,
      `${origin}/api/rooms/${roomCode}/events?after=0`,
      { accept: "text/event-stream", ...authHeaders(member.secret) },
      controller,
    );
    if (response.status !== 200 || !response.body) {
      operationEnd(state, "sseReaders", false);
      if (response.status >= 500) state.unexpected5xx += 1;
      recordFailure(state, "sse_open", response.status >= 500 ? "unexpected_5xx" : "unexpected_status", response.status);
      controller.abort();
      return null;
    }
    operationEnd(state, "sseReaders", true);
    const readerState = { controller, sequences: [], bytes: 0, done: null };
    readerState.done = (async () => {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pending = "";
      try {
        while (true) {
          const next = await reader.read();
          if (next.done) break;
          readerState.bytes += next.value.byteLength;
          pending += decoder.decode(next.value, { stream: true }).replace(/\r\n/g, "\n");
          let boundary;
          while ((boundary = pending.indexOf("\n\n")) >= 0) {
            const block = pending.slice(0, boundary);
            pending = pending.slice(boundary + 2);
            const idLine = block.split("\n").find((line) => line.startsWith("id:"));
            if (idLine) {
              const sequence = Number(idLine.slice(3).trim());
              if (Number.isSafeInteger(sequence) && sequence > 0) readerState.sequences.push(sequence);
            }
          }
        }
      } catch (error) {
        if (!controller.signal.aborted) recordFailure(state, "sse_read", error?.name === "AbortError" ? "timeout" : "stream_failed");
      }
    })();
    const elapsed = Math.max(Number.EPSILON, performance.now() - started);
    void elapsed;
    return readerState;
  } catch (error) {
    operationEnd(state, "sseReaders", false);
    const timeout = error?.name === "TimeoutError" || error?.name === "AbortError";
    if (timeout) state.timeouts += 1;
    recordFailure(state, "sse_open", timeout ? "timeout" : "request_failed");
    controller.abort();
    return null;
  }
}

function mcpPayload(text) {
  const dataLine = text.split(/\r?\n/).find((line) => line.startsWith("data: "));
  return JSON.parse(dataLine ? dataLine.slice(6) : text);
}

async function mcpCall(state, origin, secret, id, method, params) {
  const response = await requestText(state, {
    operation: "protocol_call",
    url: `${origin}/api/mcp`,
    method: "POST",
    headers: {
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-06-18",
      ...authHeaders(secret),
    },
    body: { jsonrpc: "2.0", id, method, params },
    expected: [200],
  });
  if (!response.passed) return null;
  try {
    const payload = mcpPayload(response.text);
    if (payload?.error || payload?.result?.isError) {
      recordFailure(state, "protocol_call", "protocol_error", response.status);
      return null;
    }
    return payload?.result || null;
  } catch {
    recordFailure(state, "protocol_call", "protocol_decode", response.status);
    return null;
  }
}

function exactWorkload(state) {
  return Object.values(state.workload).every((value) => value.attempted === value.planned && value.passed === value.planned && value.failed === 0);
}

export function readBackendMessageCardinality(databasePath, roomId, signature) {
  if (typeof databasePath !== "string"
    || databasePath.length === 0
    || typeof roomId !== "string"
    || roomId.length === 0
    || !exactKeys(signature, ["body", "memberId"])
    || [signature.body, signature.memberId].some((value) => typeof value !== "string" || value.length === 0)) {
    throw new Error("INVALID_RETRY_CARDINALITY_INPUT");
  }
  const connection = new DatabaseSync(path.resolve(databasePath), { readOnly: true });
  try {
    connection.exec("PRAGMA busy_timeout=1000");
    const row = connection.prepare(`SELECT COUNT(*) total_messages,
      COALESCE(SUM(CASE WHEN body=? AND member_id=? THEN 1 ELSE 0 END),0) signature_matches
      FROM messages WHERE room_id=?`).get(signature.body, signature.memberId, roomId);
    const totalMessages = Number(row?.total_messages);
    const signatureMatches = Number(row?.signature_matches);
    if (![totalMessages, signatureMatches].every((value) => Number.isSafeInteger(value) && value >= 0)) {
      throw new Error("INVALID_RETRY_CARDINALITY_RESULT");
    }
    return { totalMessages, signatureMatches };
  } finally {
    connection.close();
  }
}

export function evaluateBackendRetryProbe(before, after) {
  if (!exactKeys(before, ["totalMessages", "signatureMatches"])
    || !exactKeys(after, ["totalMessages", "signatureMatches"])
    || [before.totalMessages, before.signatureMatches, after.totalMessages, after.signatureMatches]
      .some((value) => !Number.isSafeInteger(value) || value < 0)) throw new Error("INVALID_RETRY_PROBE");
  const backendSignatureMatchesBeforeRetry = before.signatureMatches;
  const backendSignatureMatches = after.signatureMatches;
  const totalMessagesBeforeRetry = before.totalMessages;
  const totalMessagesAfterRetry = after.totalMessages;
  const expectedTotalMessagesAfterRetry = CLASSROOM_PROFILE.messages;
  const duplicateEffectCount = Math.max(0, backendSignatureMatches - 1);
  const passed = backendSignatureMatchesBeforeRetry === 1
    && backendSignatureMatches === 1
    && totalMessagesBeforeRetry === CLASSROOM_PROFILE.messages
    && totalMessagesAfterRetry === totalMessagesBeforeRetry
    && totalMessagesAfterRetry === expectedTotalMessagesAfterRetry;
  return {
    numerator: passed ? 1 : 0,
    denominator: CLASSROOM_PROFILE.idempotencyRetries,
    backendSignatureMatchesBeforeRetry,
    backendSignatureMatches,
    totalMessagesBeforeRetry,
    totalMessagesAfterRetry,
    expectedTotalMessagesAfterRetry,
    duplicateEffectCount,
  };
}

function evaluateAttempt(state) {
  const receiptSet = new Set(state.receiptIds);
  const receiptDuplicateCount = state.receiptIds.length - receiptSet.size;
  const responseEffectSet = new Set(state.responseEffectKeys);
  const duplicateCount = state.responseEffectKeys.length - responseEffectSet.size;
  const idempotencyRetries = state.receiptUniqueness.idempotencyRetries;
  const idempotencyPassed = idempotencyRetries.replayed
    && idempotencyRetries.sameReceipt
    && idempotencyRetries.sameEffect
    && idempotencyRetries.backendSignatureMatchesBeforeRetry === 1
    && idempotencyRetries.backendSignatureMatches === 1
    && idempotencyRetries.totalMessagesBeforeRetry === CLASSROOM_PROFILE.messages
    && idempotencyRetries.totalMessagesAfterRetry === idempotencyRetries.totalMessagesBeforeRetry
    && idempotencyRetries.totalMessagesAfterRetry === idempotencyRetries.expectedTotalMessagesAfterRetry
    && idempotencyRetries.duplicateEffectCount === 0;
  state.receiptUniqueness = {
    accepted: state.receiptIds.length,
    unique: receiptSet.size,
    duplicates: receiptDuplicateCount === 0 && duplicateCount === 0 ? [] : [{ category: "duplicate_accepted_effect" }],
    responseEffectKeys: {
      numerator: responseEffectSet.size,
      denominator: EXPECTED_RECEIPTS_PER_ATTEMPT,
      duplicateCount,
    },
    idempotencyRetries: {
      ...idempotencyRetries,
      numerator: idempotencyPassed ? 1 : 0,
      denominator: CLASSROOM_PROFILE.idempotencyRetries,
    },
  };
  const health = state.latencySamples.health.length ? latencySummary(state.latencySamples.health) : null;
  const snapshot = state.latencySamples.snapshot.length ? latencySummary(state.latencySamples.snapshot) : null;
  const mutation = state.latencySamples.mutation.length ? latencySummary(state.latencySamples.mutation) : null;
  const publicPage = state.latencySamples.publicPage.length ? latencySummary(state.latencySamples.publicPage) : null;
  const thresholdFailures = [
    [health && health.p95 > RELEASE_THRESHOLDS.healthP95Ms, "health", "latency_threshold"],
    [snapshot && snapshot.p95 > RELEASE_THRESHOLDS.snapshotP95Ms, "snapshot", "latency_threshold"],
    [mutation && mutation.p95 > RELEASE_THRESHOLDS.mutationP95Ms, "mutation", "latency_threshold"],
    [publicPage && publicPage.p95 > RELEASE_THRESHOLDS.publicPageP95Ms, "public_page", "latency_threshold"],
  ];
  for (const [failed, operation, category] of thresholdFailures) if (failed) recordFailure(state, operation, category);
  const passed = exactWorkload(state)
    && state.totals.attempted === state.totals.planned
    && state.totals.failed === 0
    && state.unexpected5xx === RELEASE_THRESHOLDS.unexpected5xx
    && state.timeouts === RELEASE_THRESHOLDS.timeouts
    && state.eventContinuity.contiguous
    && state.receiptUniqueness.duplicates.length === RELEASE_THRESHOLDS.duplicateAcceptedEffects
    && state.receiptUniqueness.responseEffectKeys.numerator === state.receiptUniqueness.responseEffectKeys.denominator
    && state.receiptUniqueness.responseEffectKeys.duplicateCount === RELEASE_THRESHOLDS.duplicateAcceptedEffects
    && state.receiptUniqueness.idempotencyRetries.numerator === state.receiptUniqueness.idempotencyRetries.denominator
    && state.artifactChecksums.mismatches.length === RELEASE_THRESHOLDS.artifactChecksumMismatches
    && state.artifactChecksums.matched === state.artifactChecksums.expected
    && state.failures.length === 0;
  state.status = passed ? "passed" : "failed";
  return state;
}

function deterministicArtifact(attempt, index) {
  const buffer = Buffer.alloc(CLASSROOM_PROFILE.artifactBytes, (attempt * 31 + index * 17) % 251);
  Buffer.from(`classroom-v1:${attempt}:${index}:`, "utf8").copy(buffer);
  return buffer;
}

async function waitForReaders(readers, latestSequence) {
  const deadline = performance.now() + 15_000;
  while (performance.now() < deadline) {
    if (readers.every((reader) => reader.sequences.at(-1) >= latestSequence)) return true;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return false;
}

function inspectContinuity(state, readers, latestSequence) {
  const gaps = [];
  readers.forEach((reader, readerIndex) => {
    const sequences = reader.sequences;
    if (sequences.length === 0 || sequences[0] !== 1 || sequences.at(-1) !== latestSequence) {
      gaps.push({ category: "event_boundary", reader: readerIndex + 1 });
      return;
    }
    for (let index = 1; index < sequences.length; index += 1) {
      if (sequences[index] !== sequences[index - 1] + 1) {
        gaps.push({ category: "event_gap", reader: readerIndex + 1 });
        break;
      }
    }
  });
  state.eventContinuity = { readers: readers.length, contiguous: readers.length === CLASSROOM_PROFILE.sseReaders && gaps.length === 0, gaps };
  for (const gap of gaps) recordFailure(state, "sse_continuity", gap.category);
}

async function stopOwnedChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return true;
  const waitForExit = async (timeoutMs) => await Promise.race([
    new Promise((resolve) => child.once("exit", () => resolve(true))),
    new Promise((resolve) => setTimeout(() => resolve(false), timeoutMs)),
  ]);
  try { child.kill(); } catch {}
  if (await waitForExit(5_000)) return true;
  try { child.kill("SIGKILL"); } catch {}
  return await waitForExit(5_000);
}

async function runAttempt(attempt, target, tag, ownedChildren) {
  assertIsolatedTarget(target);
  const state = createAttemptState(attempt, target.port);
  let server;
  const readers = [];
  try {
    mkdirSync(path.dirname(target.databasePath), { recursive: true });
    mkdirSync(target.artifactRoot, { recursive: true });
    const relativeDist = path.relative(target.workspaceRoot, target.distRoot).replaceAll(path.sep, "/");
    server = spawn(process.execPath, [NEXT_CLI, "start", "--hostname", "127.0.0.1", "--port", String(target.port)], {
      cwd: target.workspaceRoot,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        NEXT_DIST_DIR: relativeDist,
        OPENCOLLAB_TEST_AUTH: "1",
        OPENCOLLAB_DB_PATH: target.databasePath,
        OPENCOLLAB_ARTIFACT_DIR: target.artifactRoot,
        WEDIG_RELEASE_MANIFEST_PATH: path.join(path.dirname(target.databasePath), "release-manifest.invalid"),
        WEDIG_READINESS_PATH: path.join(path.dirname(target.databasePath), "readiness.invalid"),
      },
    });
    ownedChildren.add(server);
    server.stdout.resume();
    server.stderr.resume();
    let childExited = false;
    server.once("exit", () => { childExited = true; });
    const readyDeadline = performance.now() + 30_000;
    let ready = false;
    while (!ready && !childExited && performance.now() < readyDeadline) {
      try {
        const response = await fetch(`${target.origin}/api/health`, { signal: AbortSignal.timeout(1_000) });
        ready = response.status === 200;
      } catch {}
      if (!ready) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!ready) throw new Error("DEPENDENCY_SERVER_START");
    if (process.env.PHASE5_LOAD_TEST_RUN === "1" && process.env.PHASE5_LOAD_TEST_FAILURE === "after_server_start") {
      throw new Error("TEST_FAILURE_AFTER_SERVER_START");
    }

    const people = [];
    for (let index = 0; index < CLASSROOM_PROFILE.members; index += 1) {
      const displayName = `Load Member ${String(index + 1).padStart(2, "0")}`;
      const login = `phase5-${tag}-a${attempt}-u${String(index + 1).padStart(2, "0")}`.slice(0, 38);
      const loginResult = await requestJson(state, {
        operation: "member_login",
        url: `${target.origin}/api/auth/test-login`,
        method: "POST",
        body: { login, displayName },
        expected: [200],
        payloadText: displayName,
      });
      const loginValue = requireValue(loginResult, "MEMBER_LOGIN");
      if (!loginValue.user?.id) throw new Error("DEPENDENCY_MEMBER_LOGIN");
      people.push({ displayName, cookie: cookieFrom(loginResult.headers), secret: null, memberId: null });
    }

    const roomResult = await requestJson(state, {
      operation: "room_create",
      workload: "members",
      url: `${target.origin}/api/rooms`,
      method: "POST",
      headers: { cookie: people[0].cookie },
      body: { title: `Classroom ${tag}`, hostName: people[0].displayName, commandId: `${tag}-room` },
      expected: [201],
      payloadText: `Classroom ${tag}`,
    });
    const roomValue = requireValue(roomResult, "ROOM_CREATE");
    const roomCode = roomValue.room?.code;
    const roomId = roomValue.room?.id;
    people[0].secret = roomValue.token;
    people[0].memberId = roomValue.member?.id;
    acceptReceipt(state, roomValue, `room:${roomValue.room?.id || ""}`);
    if (!roomCode || !roomId || !people[0].secret || !people[0].memberId) throw new Error("DEPENDENCY_ROOM_CREATE");

    for (let index = 1; index < people.length; index += 1) {
      const joinResult = await requestJson(state, {
        operation: "room_join",
        workload: "members",
        url: `${target.origin}/api/rooms/${roomCode}/join`,
        method: "POST",
        headers: { cookie: people[index].cookie },
        body: { displayName: people[index].displayName, agentLabel: "Classroom browser", commandId: `${tag}-join-${index}` },
        expected: [201],
        payloadText: people[index].displayName,
      });
      const joined = requireValue(joinResult, "ROOM_JOIN");
      people[index].secret = joined.token;
      people[index].memberId = joined.member?.id;
      acceptReceipt(state, joined, `member:${joined.member?.id || ""}`);
      if (!people[index].secret || !people[index].memberId) throw new Error("DEPENDENCY_ROOM_JOIN");
    }

    const opened = await Promise.all(people.map((person) => openSse(state, target.origin, roomCode, person)));
    readers.push(...opened.filter(Boolean));
    if (readers.length !== CLASSROOM_PROFILE.sseReaders) throw new Error("DEPENDENCY_SSE_READERS");

    for (let index = 0; index < CLASSROOM_PROFILE.protocolConnectors; index += 1) {
      const member = people[index + 1];
      const issuedResult = await requestJson(state, {
        operation: "protocol_issue",
        url: `${target.origin}/api/rooms/${roomCode}/agent-token`,
        method: "POST",
        headers: authHeaders(member.secret),
        body: { commandId: `${tag}-protocol-issue-${index}` },
        expected: [201],
      });
      const issued = requireValue(issuedResult, "PROTOCOL_ISSUE");
      acceptReceipt(state, issued, `credential:${issued.credentialId || ""}`);
      const initialized = await mcpCall(state, target.origin, issued.token, index * 10 + 1, "initialize", {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "phase5-classroom", version: "1.0.0" },
      });
      const listed = await mcpCall(state, target.origin, issued.token, index * 10 + 2, "tools/list", {});
      const reported = await mcpCall(state, target.origin, issued.token, index * 10 + 3, "tools/call", {
        name: "report_connector_session",
        arguments: {
          connectorVersion: "1.0.0",
          runtimeName: "phase5-classroom",
          runtimeVersion: process.versions.node,
          codexAvailable: false,
          nodeSupported: true,
          loginPresent: false,
          commandId: `${tag}-protocol-report-${index}`,
        },
      });
      const protocolPassed = initialized?.serverInfo?.name === "opencollab"
        && Array.isArray(listed?.tools)
        && reported?.structuredContent?.session;
      if (reported?.structuredContent) acceptReceipt(state, reported.structuredContent, `connector_session:${reported.structuredContent.session?.id || ""}`);
      state.workload.protocolConnectors.attempted += 1;
      state.workload.protocolConnectors[protocolPassed ? "passed" : "failed"] += 1;
      if (!protocolPassed) recordFailure(state, "protocol_session", "protocol_contract");
    }

    await eachConcurrent(CLASSROOM_PROFILE.healthChecks, 5, async () => {
      await requestJson(state, {
        operation: "health",
        workload: "healthChecks",
        latencyClass: "health",
        url: `${target.origin}/api/health`,
        expected: [200],
      });
    });
    await eachConcurrent(CLASSROOM_PROFILE.publicPages, 2, async () => {
      await requestText(state, {
        operation: "public_page",
        workload: "publicPages",
        latencyClass: "publicPage",
        url: `${target.origin}/`,
        expected: [200],
      });
    });
    await eachConcurrent(CLASSROOM_PROFILE.presenceWrites, 4, async (index) => {
      const member = people[index % people.length];
      const result = await requestJson(state, {
        operation: "presence",
        workload: "presenceWrites",
        latencyClass: "mutation",
        url: `${target.origin}/api/rooms/${roomCode}/heartbeat`,
        method: "POST",
        headers: authHeaders(member.secret),
        body: { state: "researching", detail: "classroom load", position: { x: (index + 1) / 13, y: 0.25 + index / 100 }, commandId: `${tag}-presence-${index}` },
        expected: [200],
        payloadText: "classroom load",
      });
      if (result.value?.presence) acceptReceipt(state, result.value.presence, `presence:${result.value.presence.memberId || ""}`);
    });

    const messages = Array(CLASSROOM_PROFILE.messages).fill(null);
    const writeMessage = async (index) => {
      const member = people[index % people.length];
      const body = `Classroom message ${index + 1} A\ud83d\ude80e\u0301\ud55c`;
      const result = await requestJson(state, {
        operation: "message",
        workload: "messages",
        latencyClass: "mutation",
        url: `${target.origin}/api/rooms/${roomCode}/messages`,
        method: "POST",
        headers: authHeaders(member.secret),
        body: { body, commandId: `${tag}-message-${index}` },
        expected: [201],
        payloadText: body,
      });
      messages[index] = result.value?.message || null;
      if (result.value?.message) acceptReceipt(state, result.value.message, `message:${result.value.message.id || ""}`);
    };
    await eachConcurrent(CLASSROOM_PROFILE.messages - 1, 8, writeMessage);
    const retryIndex = CLASSROOM_PROFILE.messages - 1;
    await writeMessage(retryIndex);
    const originalMessage = messages[retryIndex];
    const retryMember = people[retryIndex % people.length];
    const retryBody = `Classroom message ${retryIndex + 1} A\ud83d\ude80e\u0301\ud55c`;
    const retrySignature = { body: originalMessage?.body, memberId: originalMessage?.memberId };
    const beforeRetryCardinality = readBackendMessageCardinality(target.databasePath, roomId, retrySignature);
    const retryResult = await requestJson(state, {
      operation: "message_retry",
      workload: "idempotencyRetries",
      latencyClass: "mutation",
      url: `${target.origin}/api/rooms/${roomCode}/messages`,
      method: "POST",
      headers: authHeaders(retryMember.secret),
      body: { body: retryBody, commandId: `${tag}-message-${retryIndex}` },
      expected: [200],
      payloadText: retryBody,
    });
    const replayedMessage = retryResult.value?.message;
    const afterRetryCardinality = readBackendMessageCardinality(target.databasePath, roomId, retrySignature);
    const backendProbe = evaluateBackendRetryProbe(beforeRetryCardinality, afterRetryCardinality);
    state.receiptUniqueness.idempotencyRetries = {
      numerator: 0,
      denominator: CLASSROOM_PROFILE.idempotencyRetries,
      replayed: replayedMessage?.replayed === true,
      sameReceipt: receiptId(originalMessage) !== null && receiptId(originalMessage) === receiptId(replayedMessage),
      sameEffect: typeof originalMessage?.id === "string" && originalMessage.id === replayedMessage?.id,
      backendSignatureMatchesBeforeRetry: 0,
      backendSignatureMatches: 0,
      totalMessagesBeforeRetry: 0,
      totalMessagesAfterRetry: 0,
      expectedTotalMessagesAfterRetry: CLASSROOM_PROFILE.messages,
      duplicateEffectCount: 0,
      ...backendProbe,
    };
    if (!state.receiptUniqueness.idempotencyRetries.replayed
      || !state.receiptUniqueness.idempotencyRetries.sameReceipt
      || !state.receiptUniqueness.idempotencyRetries.sameEffect) {
      recordFailure(state, "idempotency_retry", "replay_mismatch");
    }
    if (backendProbe.numerator !== backendProbe.denominator) recordFailure(state, "idempotency_retry", "backend_cardinality_mismatch");

    await eachConcurrent(CLASSROOM_PROFILE.snapshots, 10, async (index) => {
      await requestJson(state, {
        operation: "snapshot",
        workload: "snapshots",
        latencyClass: "snapshot",
        url: `${target.origin}/api/rooms/${roomCode}`,
        headers: authHeaders(people[index % people.length].secret),
        expected: [200],
      });
    });

    const tasks = Array(CLASSROOM_PROFILE.tasks).fill(null);
    await eachConcurrent(CLASSROOM_PROFILE.tasks, 6, async (index) => {
      const owner = people[index % people.length];
      const acceptanceCriteria = `Keep evidence ${index + 1} UTF-8 \ud55c\uae00`;
      const result = await requestJson(state, {
        operation: "task",
        workload: "tasks",
        latencyClass: "mutation",
        url: `${target.origin}/api/rooms/${roomCode}/tasks`,
        method: "POST",
        headers: authHeaders(people[0].secret),
        body: { ownerMemberId: owner.memberId, title: `Classroom task ${index + 1}`, acceptanceCriteria, commandId: `${tag}-task-${index}` },
        expected: [201],
        payloadText: acceptanceCriteria,
      });
      tasks[index] = result.value?.task || null;
      if (result.value) acceptReceipt(state, result.value, `task:${result.value.task?.id || ""}`);
    });

    await eachConcurrent(CLASSROOM_PROFILE.artifacts, 3, async (index) => {
      const member = people[index];
      const bytes = deterministicArtifact(attempt, index);
      const expectedHash = createHash("sha256").update(bytes).digest("hex");
      const check = { artifact: index + 1, expectedSha256: expectedHash, metadataSha256: null, downloadedSha256: null, matched: false };
      state.artifactChecksums.checks[index] = check;
      state.sizes.artifactBytes += rawArtifactBytes(bytes);
      const result = await requestJson(state, {
        operation: "artifact_submit",
        workload: "artifacts",
        latencyClass: "mutation",
        url: `${target.origin}/api/rooms/${roomCode}/artifacts`,
        method: "POST",
        headers: authHeaders(member.secret),
        body: {
          taskId: tasks[index]?.id,
          fileName: `classroom-${attempt}-${index + 1}.bin`,
          mediaType: "application/json",
          encoding: "base64",
          content: bytes.toString("base64"),
          commandId: `${tag}-artifact-${index}`,
        },
        expected: [201],
      });
      if (result.value) acceptReceipt(state, result.value, `artifact:${result.value.artifact?.id || ""}`);
      const artifact = result.value?.artifact;
      check.metadataSha256 = safeSha256(artifact?.sha256);
      if (!artifact?.id || check.metadataSha256 !== expectedHash || artifact.byteSize !== bytes.length) {
        state.artifactChecksums.mismatches.push({ category: "artifact_metadata_mismatch" });
        recordFailure(state, "artifact_checksum", "metadata_mismatch");
        operationStart(state, null);
        operationEnd(state, null, false);
        recordFailure(state, "artifact_download", "dependency_missing");
        return;
      }
      const downloaded = await requestBinary(state, {
        operation: "artifact_download",
        url: `${target.origin}/api/rooms/${roomCode}/artifacts/${artifact.id}/download`,
        headers: authHeaders(member.secret),
        expected: [200],
      });
      const actualHash = createHash("sha256").update(downloaded.bytes).digest("hex");
      check.downloadedSha256 = actualHash;
      if (!downloaded.passed || downloaded.bytes.length !== bytes.length || actualHash !== expectedHash) {
        state.artifactChecksums.mismatches.push({ category: "artifact_download_mismatch" });
        recordFailure(state, "artifact_checksum", "download_mismatch");
      } else {
        check.matched = true;
        state.artifactChecksums.matched += 1;
      }
    });

    const finalSnapshot = await requestJson(state, {
      operation: "final_snapshot",
      url: `${target.origin}/api/rooms/${roomCode}`,
      headers: authHeaders(people[0].secret),
      expected: [200],
    });
    const latestSequence = Number(finalSnapshot.value?.room?.latestSequence || 0);
    await waitForReaders(readers, latestSequence);
    inspectContinuity(state, readers, latestSequence);
  } catch (error) {
    if (error instanceof Error && error.message === "TEST_FAILURE_AFTER_SERVER_START") throw error;
    recordFailure(state, "attempt_setup", String(error?.message || "ATTEMPT_FAILED").startsWith("DEPENDENCY_") ? "dependency_failed" : "attempt_failed");
  } finally {
    for (const reader of readers) reader.controller.abort();
    await Promise.allSettled(readers.map((reader) => reader.done));
    state.sizes.responseBytes += readers.reduce((sum, reader) => sum + reader.bytes, 0);
    if (server && await stopOwnedChild(server)) ownedChildren.delete(server);
  }
  return evaluateAttempt(state);
}

async function availablePort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => port === 3108 || port < 1024 ? availablePort().then(resolve, reject) : resolve(port));
    });
  });
}

export async function runChild(command, args, options, ownedChildren, timeoutMs = BUILD_TIMEOUT_MS) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) throw new Error("INVALID_CHILD_TIMEOUT");
  const child = spawn(command, args, { ...options, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  ownedChildren.add(child);
  let stdoutBytes = 0;
  let stderrBytes = 0;
  let settled = false;
  child.stdout.on("data", (chunk) => { stdoutBytes += chunk.length; });
  child.stderr.on("data", (chunk) => { stderrBytes += chunk.length; });
  const completion = new Promise((resolve) => {
    const finish = (code) => {
      if (settled) return;
      settled = true;
      ownedChildren.delete(child);
      resolve({ code, stdoutBytes, stderrBytes, timedOut: false, cleanupComplete: true });
    };
    child.once("error", () => finish(-1));
    child.once("exit", (code) => finish(code ?? -1));
  });
  let timeout;
  const outcome = await Promise.race([
    completion,
    new Promise((resolve) => { timeout = setTimeout(() => resolve(null), timeoutMs); }),
  ]);
  clearTimeout(timeout);
  if (outcome) return outcome;
  const cleanupComplete = await stopOwnedChild(child);
  if (cleanupComplete) ownedChildren.delete(child);
  return { code: -1, stdoutBytes, stderrBytes, timedOut: true, cleanupComplete };
}

function buildFailureAttempt(attempt, port, category) {
  const state = createAttemptState(attempt, port);
  recordFailure(state, "candidate_build", category);
  return evaluateAttempt(state);
}

function persistJson(reportRoot, name, value) {
  mkdirSync(reportRoot, { recursive: true });
  assertPublicReportSafe(value);
  writeFileSync(path.join(reportRoot, `${name}.json`), `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
}

function persistMarkdown(reportRoot, name, report) {
  const markdown = classroomReportMarkdown(report);
  writeFileSync(path.join(reportRoot, `${name}.md`), markdown, { encoding: "utf8", mode: 0o600 });
}

function safeGeneratedRoot(root) {
  const testResults = path.join(WORKSPACE_ROOT, "test-results");
  const resolved = path.resolve(root);
  if (!inside(testResults, resolved) || !path.basename(resolved).startsWith("phase5-load-") || hasReparseAncestor(testResults, resolved)) {
    throw new Error("UNSAFE_GENERATED_ROOT");
  }
  const canonicalTestResults = canonicalExistingAncestors(testResults);
  const canonicalRoot = canonicalExistingAncestors(resolved);
  if (!inside(canonicalTestResults, canonicalRoot)) throw new Error("UNSAFE_GENERATED_ROOT");
  return resolved;
}

function createLoadLayout(runRoot, tag) {
  const buildRoot = path.join(runRoot, "build");
  return {
    tag,
    runRoot,
    distRoot: path.join(runRoot, "dist"),
    reportRoot: path.join(runRoot, "reports"),
    buildRoot,
    buildDatabase: path.join(buildRoot, "classroom.db"),
    buildArtifacts: path.join(buildRoot, "artifacts"),
    attempts: Array.from({ length: CLASSROOM_PROFILE.attempts }, (_, index) => {
      const attempt = index + 1, root = path.join(runRoot, `attempt-${attempt}`);
      return { attempt, root, databasePath: path.join(root, "classroom.db"), artifactRoot: path.join(root, "artifacts") };
    }),
  };
}

function assertGeneratedLayout(layout) {
  if (!exactKeys(layout, ["tag", "runRoot", "distRoot", "reportRoot", "buildRoot", "buildDatabase", "buildArtifacts", "attempts"])
    || typeof layout.tag !== "string"
    || !Array.isArray(layout.attempts)
    || layout.attempts.length !== CLASSROOM_PROFILE.attempts) throw new Error("UNSAFE_GENERATED_ROOT");
  const runRoot = safeGeneratedRoot(layout.runRoot);
  const expected = createLoadLayout(runRoot, layout.tag);
  const fixedPaths = ["distRoot", "reportRoot", "buildRoot", "buildDatabase", "buildArtifacts"];
  if (fixedPaths.some((key) => typeof layout[key] !== "string" || !path.isAbsolute(layout[key]) || !samePath(layout[key], expected[key]))) {
    throw new Error("UNSAFE_GENERATED_ROOT");
  }
  for (let index = 0; index < layout.attempts.length; index += 1) {
    const attempt = layout.attempts[index], expectedAttempt = expected.attempts[index];
    if (!exactKeys(attempt, ["attempt", "root", "databasePath", "artifactRoot"])
      || attempt.attempt !== expectedAttempt.attempt
      || !samePath(attempt.root, expectedAttempt.root)
      || !samePath(attempt.databasePath, expectedAttempt.databasePath)
      || !samePath(attempt.artifactRoot, expectedAttempt.artifactRoot)) throw new Error("UNSAFE_GENERATED_ROOT");
  }
  const testResults = path.join(WORKSPACE_ROOT, "test-results"), canonicalTestResults = canonicalExistingAncestors(testResults);
  const canonicalRunRoot = canonicalExistingAncestors(runRoot), canonicalLiveData = canonicalExistingAncestors(path.join(WORKSPACE_ROOT, ".data"));
  const allPaths = [
    runRoot,
    ...fixedPaths.map((key) => layout[key]),
    ...layout.attempts.flatMap((attempt) => [attempt.root, attempt.databasePath, attempt.artifactRoot]),
  ];
  for (const candidate of allPaths) {
    if (hasReparseAncestor(testResults, candidate)) throw new Error("UNSAFE_GENERATED_ROOT");
    const canonical = canonicalExistingAncestors(candidate);
    if (!sameOrInside(canonicalTestResults, canonical)
      || !sameOrInside(canonicalRunRoot, canonical)
      || sameOrInside(canonicalLiveData, canonical)) throw new Error("UNSAFE_GENERATED_ROOT");
  }
  return layout;
}

function prepareLoad() {
  validateClassroomProfile(CLASSROOM_PROFILE);
  if (process.argv.length !== 2) throw new Error("PROFILE_OVERRIDES_FORBIDDEN");
  const tag = `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
  const requestedRoot = process.env.PHASE5_LOAD_TEST_RUN === "1" ? process.env.PHASE5_LOAD_TEST_ROOT : undefined;
  if (process.env.PHASE5_LOAD_TEST_ROOT !== undefined && requestedRoot === undefined) throw new Error("UNSAFE_GENERATED_ROOT");
  const runRoot = safeGeneratedRoot(requestedRoot ? path.resolve(requestedRoot) : path.join(WORKSPACE_ROOT, "test-results", `phase5-load-${tag}`));
  return assertGeneratedLayout(createLoadLayout(runRoot, path.basename(runRoot).slice("phase5-load-".length)));
}

function executionFailureCategory(error) {
  if (!(error instanceof Error)) return "runner_failed";
  if (error.message === "REPORT_MKDIR_FAILED") return "report_mkdir_failed";
  if (error.message === "TEST_FAILURE_AFTER_SERVER_START") return "test_failure_after_server_start";
  return "runner_failed";
}

function assertCleanupTarget(runRoot, target) {
  const testResults = path.join(WORKSPACE_ROOT, "test-results");
  if (!inside(runRoot, target) || hasReparseAncestor(testResults, target)) throw new Error("UNSAFE_GENERATED_ROOT");
  const canonicalTestResults = canonicalExistingAncestors(testResults);
  const canonicalRunRoot = canonicalExistingAncestors(runRoot);
  const canonicalTarget = canonicalExistingAncestors(target);
  const canonicalLiveData = canonicalExistingAncestors(path.join(WORKSPACE_ROOT, ".data"));
  if (!sameOrInside(canonicalTestResults, canonicalTarget)
    || !sameOrInside(canonicalRunRoot, canonicalTarget)
    || sameOrInside(canonicalLiveData, canonicalTarget)) throw new Error("UNSAFE_GENERATED_ROOT");
}

async function executeLoad(layout) {
  const { tag, runRoot, distRoot, reportRoot, buildRoot, buildDatabase, buildArtifacts } = layout;
  const ownedChildren = new Set();
  let aggregate;
  let primaryError;
  const cleanup = { childStopsAttempted: 0, rootCleanupAttempted: [], failures: [] };
  try {
    try {
      mkdirSync(reportRoot, { recursive: true });
    } catch {
      throw new Error("REPORT_MKDIR_FAILED");
    }
    mkdirSync(path.dirname(buildDatabase), { recursive: true });
    mkdirSync(buildArtifacts, { recursive: true });
    const relativeDist = path.relative(WORKSPACE_ROOT, distRoot).replaceAll(path.sep, "/");
    const build = await runChild(process.execPath, [NEXT_CLI, "build"], {
      cwd: WORKSPACE_ROOT,
      env: {
        ...process.env,
        NEXT_DIST_DIR: relativeDist,
        OPENCOLLAB_TEST_AUTH: "1",
        OPENCOLLAB_DB_PATH: buildDatabase,
        OPENCOLLAB_ARTIFACT_DIR: buildArtifacts,
        WEDIG_RELEASE_MANIFEST_PATH: path.join(buildRoot, "release-manifest.invalid"),
        WEDIG_READINESS_PATH: path.join(buildRoot, "readiness.invalid"),
      },
    }, ownedChildren);
    const attempts = [];
    for (const attemptLayout of layout.attempts) {
      const attempt = attemptLayout.attempt;
      const port = await availablePort();
      const attemptRoot = attemptLayout.root;
      const target = {
        origin: `http://127.0.0.1:${port}`,
        port,
        workspaceRoot: WORKSPACE_ROOT,
        distRoot,
        databasePath: attemptLayout.databasePath,
        artifactRoot: attemptLayout.artifactRoot,
        reportRoot,
      };
      assertIsolatedTarget(target);
      const result = build.code === 0
        ? await runAttempt(attempt, target, tag, ownedChildren)
        : buildFailureAttempt(attempt, port, build.timedOut ? "build_timeout" : "build_failed");
      attempts.push(result);
      persistJson(reportRoot, `attempt-${attempt}`, safeAttempt(result, attempt));
    }
    aggregate = aggregateClassroomAttempts(attempts);
    persistJson(reportRoot, CLASSROOM_PROFILE.version, aggregate);
    persistMarkdown(reportRoot, CLASSROOM_PROFILE.version, aggregate);
  } catch (error) {
    primaryError = error;
  } finally {
    for (const child of [...ownedChildren]) {
      cleanup.childStopsAttempted += 1;
      try {
        if (!await stopOwnedChild(child)) throw new Error("OWNED_CHILD_CLEANUP_FAILED");
        ownedChildren.delete(child);
      } catch {
        cleanup.failures.push({ target: "owned_child", category: "cleanup_failed" });
      }
    }
    const cleanupTargets = [
      ...layout.attempts.map((attempt) => ({ label: `attempt_${attempt.attempt}`, target: attempt.root })),
      { label: "build", target: buildRoot },
      { label: "dist", target: distRoot },
    ];
    for (const { label, target } of cleanupTargets) {
      cleanup.rootCleanupAttempted.push(label);
      try {
        assertCleanupTarget(runRoot, target);
        if (process.env.PHASE5_LOAD_TEST_RUN === "1" && process.env.PHASE5_LOAD_TEST_CLEANUP_FAILURE === label) {
          throw new Error("TEST_CLEANUP_FAILURE");
        }
        rmSync(target, { recursive: true, force: true });
      } catch {
        cleanup.failures.push({ target: label, category: "cleanup_failed" });
      }
    }
    const cleanupDiagnostic = () => ({
      originalFailure: primaryError ? executionFailureCategory(primaryError) : null,
      childStopsAttempted: cleanup.childStopsAttempted,
      rootCleanupAttempted: cleanup.rootCleanupAttempted,
      cleanupFailures: cleanup.failures,
      ownedChildrenRemaining: ownedChildren.size,
    });
    if (process.env.PHASE5_LOAD_TEST_RUN === "1" && primaryError) {
      try {
        if (existsSync(reportRoot) && lstatSync(reportRoot).isDirectory()) {
          assertCleanupTarget(runRoot, reportRoot);
          persistJson(reportRoot, "cleanup-probe", cleanupDiagnostic());
        }
      } catch {
        cleanup.failures.push({ target: "cleanup_probe", category: "report_failed" });
      }
    }
    if (primaryError || cleanup.failures.length > 0) {
      try {
        process.stderr.write(`${JSON.stringify(cleanupDiagnostic())}\n`);
      } catch {}
    }
  }
  if (primaryError) throw primaryError;
  if (cleanup.failures.length > 0) throw new Error("CLEANUP_FAILED");
  process.stdout.write(JSON.stringify(aggregate));
  if (!aggregate.claimable) process.exitCode = 1;
}

async function main() {
  const layout = prepareLoad();
  const generatedMetadata = ["next-env.d.ts", "tsconfig.json"].map((name) => {
    const filePath = path.join(WORKSPACE_ROOT, name);
    return { filePath, content: readFileSync(filePath) };
  });
  let primaryError;
  const metadataCleanupFailures = [];
  try {
    await executeLoad(layout);
  } catch (error) {
    primaryError = error;
  } finally {
    for (const file of generatedMetadata) {
      try {
        writeFileSync(file.filePath, file.content);
      } catch {
        metadataCleanupFailures.push({ target: path.basename(file.filePath), category: "restore_failed" });
      }
    }
  }
  if (metadataCleanupFailures.length > 0) {
    try {
      process.stderr.write(`${JSON.stringify({
        originalFailure: primaryError ? executionFailureCategory(primaryError) : null,
        metadataCleanupFailures,
      })}\n`);
    } catch {}
  }
  if (primaryError) throw primaryError;
  if (metadataCleanupFailures.length > 0) throw new Error("METADATA_CLEANUP_FAILED");
}

if (path.resolve(process.argv[1] || "") === path.resolve(SCRIPT_PATH)) {
  main().catch(() => {
    const attempts = [1, 2].map((attempt) => buildFailureAttempt(attempt, null, "runner_failed"));
    const aggregate = aggregateClassroomAttempts(attempts);
    process.stdout.write(JSON.stringify(aggregate));
    process.exitCode = 1;
  });
}
