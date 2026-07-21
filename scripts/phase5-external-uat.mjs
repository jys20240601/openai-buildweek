import { readFileSync } from "node:fs";

const ROOT_KEYS = [
  "schemaVersion",
  "executionMode",
  "candidate",
  "timing",
  "actors",
  "separation",
  "journey",
  "result",
  "attempts",
  "trace",
  "footage",
  "limitations",
];
const CANDIDATE_KEYS = ["releaseId", "sourceCommit", "buildId", "schemaVersion", "versions"];
const VERSION_KEYS = ["app", "connector", "node", "codex", "modelPolicy", "rubric"];
const TIMING_KEYS = ["startedAt", "endedAt", "elapsedMs"];
const ACTOR_KEYS = [
  "hostAccountAlias",
  "producerAccountAlias",
  "reviewerAccountAlias",
  "hostMachineAlias",
  "producerMachineAlias",
  "reviewerMachineAlias",
];
const SEPARATION_KEYS = [
  "independentAccounts",
  "independentMachines",
  "cleanBrowserAndMachine",
  "githubIdentityNeverSeenBefore",
  "reviewerIsNotProducer",
];
const JOURNEY_KEYS = [
  "requestOrInviteSubmitted",
  "hostApproved",
  "connectorDownloaded",
  "connectorPreflightPassed",
  "persistedCodexSpeechVisibleToHost",
  "persistedCodexSpeechVisibleToProducer",
  "taskAssigned",
  "runCompleted",
  "artifactSubmitted",
  "exactRevisionReviewed",
  "hostBrowserPublished",
  "cleanPublicView",
  "publicDownloadVerified",
];
const RESULT_KEYS = [
  "releaseId",
  "artifactAlias",
  "artifactRevision",
  "artifactSha256",
  "publicDownloadSha256",
];
const ATTEMPT_KEYS = [
  "total",
  "failed",
  "retries",
  "blockedSteps",
  "humanInterventions",
  "terminalDebugging",
];
const TRACE_KEYS = ["exportPassed", "correlationComplete"];
const FOOTAGE_KEYS = ["references"];
const FOOTAGE_REFERENCE_KEYS = ["fileAlias", "timestamps"];
const TIMESTAMP_KEYS = ["label", "startSeconds", "endSeconds"];
const LIMITATION_KEYS = ["rehearsalOnly", "physicalMachineProofPending", "githubOAuthProofPending"];

const MARKDOWN_PREFIX = `# Phase 5 External UAT Evidence

> Redacted aliases and release facts only. Edit only the JSON block; never add identities, device details, credentials, paths, terminal output, prompts, private reasoning, or raw footage.

## Ordered operator checklist

1. Record the exact candidate release, source commit, build, schema, and version facts.
2. Start the timer and confirm separate account/machine aliases plus the two fresh-user booleans.
3. Complete request or invite, host approval, connector download, and connector preflight.
4. Confirm persisted Codex speech is visible in both independent participant sessions.
5. Complete the assigned task/run and submit the exact artifact revision.
6. Have a different account review that exact revision; publish only from the host browser.
7. Use a clean unauthenticated browser to view and download the published bytes; verify SHA-256.
8. Stop the timer and record every attempt, failure, retry, blocked step, intervention, trace result, and recording alias/timestamp.

\`validate-rehearsal\` is reserved for isolated browser automation and requires the machine/fresh-GitHub facts to stay false with all three limitation flags true; it never closes OPS-05.

## Evidence JSON

\`\`\`json
`;
const MARKDOWN_SUFFIX = "\n```";
const IDENTIFIER = /^[a-z0-9][a-z0-9._+-]{2,79}$/;
const ACCOUNT_ALIAS = /^account-[0-9]{2}$/;
const MACHINE_ALIAS = /^machine-[0-9]{2}$/;
const ARTIFACT_ALIAS = /^artifact-[0-9]{2}$/;
const RECORDING_ALIAS = /^recording-[a-z0-9-]{2,40}$/;
const LABEL = /^[a-z0-9][a-z0-9 -]{1,79}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const SOURCE_COMMIT = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const FORBIDDEN_KEYS = new Set([
  "authorization",
  "cookie",
  "credential",
  "credentialid",
  "devicefingerprint",
  "deviceid",
  "githubid",
  "githublogin",
  "hardwareid",
  "hostname",
  "ipaddress",
  "macaddress",
  "memberid",
  "path",
  "prompt",
  "rawfootage",
  "rawvideo",
  "reasoning",
  "roomcode",
  "secret",
  "terminalbody",
  "terminallog",
  "token",
  "userid",
]);
const FORBIDDEN_TEXT = [
  /\b(?:oc_|oca_|ocl_|ocr_|ocw_|ocx_|oas_|ocu_|ora_|oal_)[A-Za-z0-9_-]*/,
  /\bAuthorization\b|\bBearer\s+/i,
  /opencollab_session|token_hash|secret_hash|room[_-]?token|agent[_-]?token|launch[_-]?code/i,
  /(?:^|[\s"'(])[A-Za-z]:[\\/]|\\\\[A-Za-z0-9._$-]+\\|\/(?:Users|home)\//m,
  /(?:device|hardware)[_-]?(?:fingerprint|serial|identifier)|\bmac[_ -]?address\b|\bip[_ -]?address\b/i,
  /(?:^|[^A-Za-z])(?:github[_ -]?(?:login|id)|raw[_ -]?(?:video|footage)|private[_ -]?reasoning)(?:[^A-Za-z]|$)/i,
];

function reject(code) {
  throw new Error(code);
}

function record(value, code) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) reject(code);
  return value;
}

function exact(value, expected, code) {
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) reject(code);
}

function text(value, pattern, code) {
  if (typeof value !== "string" || !pattern.test(value)) reject(code);
  return value;
}

function boolean(value, code) {
  if (typeof value !== "boolean") reject(code);
  return value;
}

function integer(value, minimum, code) {
  if (!Number.isSafeInteger(value) || value < minimum) reject(code);
  return value;
}

function allTrue(value, keys, code) {
  for (const key of keys) if (boolean(value[key], code) !== true) reject(code);
}

function scanKeys(value) {
  if (Array.isArray(value)) {
    for (const item of value) scanKeys(item);
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key.toLowerCase())) reject("forbidden-private-material");
    scanKeys(child);
  }
}

function scanText(raw) {
  if (FORBIDDEN_TEXT.some((pattern) => pattern.test(raw))) reject("forbidden-private-material");
}

function parse(rawInput) {
  const raw = rawInput.replaceAll("\r\n", "\n").trimEnd();
  let jsonText = raw;
  if (!raw.trimStart().startsWith("{")) {
    if (!raw.startsWith(MARKDOWN_PREFIX) || !raw.endsWith(MARKDOWN_SUFFIX)) reject("invalid-markdown-envelope");
    if ((raw.match(/```/g) || []).length !== 2) reject("invalid-markdown-envelope");
    jsonText = raw.slice(MARKDOWN_PREFIX.length, -MARKDOWN_SUFFIX.length);
  }
  scanText(jsonText);
  let value;
  try {
    value = JSON.parse(jsonText);
  } catch {
    reject("invalid-json");
  }
  scanKeys(value);
  return record(value, "invalid-root");
}

function validate(raw, command) {
  const value = parse(raw);
  exact(value, ROOT_KEYS, "root-fields");
  if (value.schemaVersion !== 1) reject("schema-version");
  if (value.executionMode !== "external" && value.executionMode !== "automated-rehearsal") reject("execution-mode");
  const expectedMode = command === "validate" ? "external" : "automated-rehearsal";
  if (value.executionMode !== expectedMode) reject("mode-overclaim");

  const candidate = record(value.candidate, "candidate");
  exact(candidate, CANDIDATE_KEYS, "candidate-fields");
  text(candidate.releaseId, IDENTIFIER, "candidate-release");
  text(candidate.sourceCommit, SOURCE_COMMIT, "candidate-commit");
  text(candidate.buildId, IDENTIFIER, "candidate-build");
  integer(candidate.schemaVersion, 1, "candidate-schema");
  const versions = record(candidate.versions, "candidate-versions");
  exact(versions, VERSION_KEYS, "candidate-version-fields");
  for (const key of VERSION_KEYS) text(versions[key], IDENTIFIER, "candidate-version");

  const timing = record(value.timing, "timing");
  exact(timing, TIMING_KEYS, "timing-fields");
  const startedAt = text(timing.startedAt, ISO_UTC, "timing-start");
  const endedAt = text(timing.endedAt, ISO_UTC, "timing-end");
  const elapsedMs = integer(timing.elapsedMs, 1, "timing-elapsed");
  const calculatedElapsed = Date.parse(endedAt) - Date.parse(startedAt);
  if (!Number.isFinite(calculatedElapsed) || calculatedElapsed !== elapsedMs || elapsedMs > 24 * 60 * 60_000) reject("timing-mismatch");

  const actors = record(value.actors, "actors");
  exact(actors, ACTOR_KEYS, "actor-fields");
  for (const key of ACTOR_KEYS.filter((key) => key.endsWith("AccountAlias"))) text(actors[key], ACCOUNT_ALIAS, "account-alias");
  for (const key of ACTOR_KEYS.filter((key) => key.endsWith("MachineAlias"))) text(actors[key], MACHINE_ALIAS, "machine-alias");
  const accountAliases = ACTOR_KEYS.filter((key) => key.endsWith("AccountAlias")).map((key) => actors[key]);
  const machineAliases = ACTOR_KEYS.filter((key) => key.endsWith("MachineAlias")).map((key) => actors[key]);
  if (new Set(accountAliases).size !== accountAliases.length) reject("account-reuse");

  const separation = record(value.separation, "separation");
  exact(separation, SEPARATION_KEYS, "separation-fields");
  for (const key of SEPARATION_KEYS) boolean(separation[key], "separation-value");
  if (!separation.independentAccounts || !separation.reviewerIsNotProducer) reject("identity-separation");
  if (command === "validate") {
    if (!separation.independentMachines || !separation.cleanBrowserAndMachine || !separation.githubIdentityNeverSeenBefore) reject("external-separation");
    if (new Set(machineAliases).size !== machineAliases.length) reject("machine-reuse");
  } else {
    if (separation.independentMachines || separation.cleanBrowserAndMachine || separation.githubIdentityNeverSeenBefore) reject("rehearsal-overclaim");
  }

  const journey = record(value.journey, "journey");
  exact(journey, JOURNEY_KEYS, "journey-fields");
  allTrue(journey, JOURNEY_KEYS, "journey-incomplete");

  const result = record(value.result, "result");
  exact(result, RESULT_KEYS, "result-fields");
  text(result.releaseId, IDENTIFIER, "result-release");
  text(result.artifactAlias, ARTIFACT_ALIAS, "artifact-alias");
  integer(result.artifactRevision, 1, "artifact-revision");
  text(result.artifactSha256, SHA256, "artifact-sha256");
  text(result.publicDownloadSha256, SHA256, "download-sha256");
  if (result.releaseId !== candidate.releaseId) reject("release-mismatch");
  if (result.publicDownloadSha256 !== result.artifactSha256) reject("checksum-mismatch");

  const attempts = record(value.attempts, "attempts");
  exact(attempts, ATTEMPT_KEYS, "attempt-fields");
  const total = integer(attempts.total, 1, "attempt-denominator");
  const failed = integer(attempts.failed, 0, "attempt-failed");
  integer(attempts.retries, 0, "attempt-retries");
  integer(attempts.blockedSteps, 0, "attempt-blocked");
  integer(attempts.humanInterventions, 0, "attempt-interventions");
  if (failed > total) reject("attempt-counts");
  if (boolean(attempts.terminalDebugging, "attempt-debugging")) reject("terminal-debugging");

  const trace = record(value.trace, "trace");
  exact(trace, TRACE_KEYS, "trace-fields");
  allTrue(trace, TRACE_KEYS, "trace-incomplete");

  const footage = record(value.footage, "footage");
  exact(footage, FOOTAGE_KEYS, "footage-fields");
  if (!Array.isArray(footage.references) || footage.references.length < 1 || footage.references.length > 12) reject("footage-references");
  for (const referenceValue of footage.references) {
    const reference = record(referenceValue, "footage-reference");
    exact(reference, FOOTAGE_REFERENCE_KEYS, "footage-reference-fields");
    text(reference.fileAlias, RECORDING_ALIAS, "footage-alias");
    if (!Array.isArray(reference.timestamps) || reference.timestamps.length < 1 || reference.timestamps.length > 40) reject("footage-timestamps");
    for (const timestampValue of reference.timestamps) {
      const timestamp = record(timestampValue, "footage-timestamp");
      exact(timestamp, TIMESTAMP_KEYS, "footage-timestamp-fields");
      text(timestamp.label, LABEL, "footage-label");
      const startSeconds = integer(timestamp.startSeconds, 0, "footage-start");
      const endSeconds = integer(timestamp.endSeconds, 1, "footage-end");
      if (endSeconds <= startSeconds) reject("footage-range");
    }
  }

  const limitations = record(value.limitations, "limitations");
  exact(limitations, LIMITATION_KEYS, "limitation-fields");
  for (const key of LIMITATION_KEYS) boolean(limitations[key], "limitation-value");
  if (command === "validate") {
    if (limitations.rehearsalOnly || limitations.physicalMachineProofPending || limitations.githubOAuthProofPending) reject("external-proof-pending");
  } else if (!limitations.rehearsalOnly || !limitations.physicalMachineProofPending || !limitations.githubOAuthProofPending) {
    reject("rehearsal-limitations");
  }

  return {
    valid: true,
    executionMode: value.executionMode,
    externalProofPending: command === "validate-rehearsal",
    candidate,
    timing,
    actors,
    separation,
    journey,
    result,
    attempts,
    trace,
    footage,
    limitations,
  };
}

function valueAfter(flag) {
  const direct = process.argv.slice(2).find((argument) => argument.startsWith(`${flag}=`));
  if (direct) return direct.slice(flag.length + 1);
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

try {
  const command = process.argv[2];
  if (command !== "validate" && command !== "validate-rehearsal") reject("command");
  const input = valueAfter("--input");
  if (!input) reject("input");
  const raw = readFileSync(input, "utf8");
  if (Buffer.byteLength(raw, "utf8") > 256 * 1024) reject("input-too-large");
  const output = validate(raw, command);
  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
} catch (error) {
  const code = error instanceof Error && /^[a-z0-9-]+$/.test(error.message) ? error.message : "invalid-evidence";
  process.stderr.write(`External UAT evidence rejected: ${code}\n`);
  process.exitCode = 1;
}
