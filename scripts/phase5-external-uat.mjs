import { createHash } from "node:crypto";
import { closeSync, openSync, readFileSync, readSync, statSync } from "node:fs";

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
const CANDIDATE_KEYS = ["manifestSha256", "frozenManifestSha256", "releaseId", "sourceCommit", "buildId", "schemaVersion", "versions"];
const VERSION_KEYS = ["app", "connector", "node", "codex", "modelPolicy", "schema", "rubric"];
const TIMING_KEYS = ["startedAt", "endedAt", "rebootEndedAt", "elapsedMs"];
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
  "machineSeparationAttestation",
  "freshIdentityAttestation",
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
const RESULT_KEYS = ["releaseId", "artifactAlias", "artifactRevision", "artifactSha256", "publicDownloadSha256"];
const ATTEMPT_KEYS = ["total", "failed", "retries", "blockedSteps", "humanInterventions", "terminalDebugging"];
const TRACE_KEYS = ["proofStatus", "claimable", "fileAlias", "sha256", "byteSize", "exportPassed", "correlationComplete"];
const FOOTAGE_KEYS = ["proofStatus", "claimable", "references"];
const FOOTAGE_REFERENCE_KEYS = ["fileAlias", "sha256", "byteSize", "timestamps"];
const TIMESTAMP_KEYS = ["label", "startSeconds", "endSeconds"];
const LIMITATION_KEYS = ["rehearsalOnly", "physicalMachineProofPending", "githubOAuthProofPending"];
const MANIFEST_KEYS = [
  "schemaVersion",
  "releaseId",
  "frozen",
  "createdAt",
  "frozenAt",
  "sourceCommit",
  "buildId",
  "versions",
  "compatibility",
];
const COMPATIBILITY_KEYS = ["node", "codex", "connector"];
const EXPECTED_COMPATIBILITY = {
  node: ">=22.16.0 <25.0.0",
  codex: ">=0.144.0 <1.0.0",
  connector: ">=1.0.0 <2.0.0",
};

const MARKDOWN_PREFIX = `# Phase 5 External UAT Evidence

> Redacted aliases and release facts only. Edit only the JSON block; never add identities, device details, credentials, paths, terminal output, prompts, private reasoning, or raw footage.

## Ordered operator checklist

1. Select the exact strict candidate manifest and its detached SHA-256 file; copy only the matching release, build, schema, version, and digest facts into the JSON.
2. Start the timer and record separate account/machine aliases. Machine separation and never-seen GitHub identity are human attestations that this validator labels but cannot automate.
3. Complete request or invite, host approval, connector download, and connector preflight.
4. Confirm persisted Codex speech is visible in both independent participant sessions.
5. Complete the assigned task/run and submit the exact artifact revision.
6. Have a different account review that exact revision; publish only from the host browser.
7. Use a clean unauthenticated browser to view and download the published bytes; verify SHA-256.
8. Stop the timer and record every attempt, failure, retry, blocked step, and intervention. For external validation, supply the actual trace and footage files whose aliases, byte sizes, SHA-256 values, and timestamps appear below.

\`validate\` requires \`--manifest\`, \`--manifest-sha256\`, \`--trace-file\`, and one \`--footage-file alias=path\` per footage reference. The validator hashes those files; file paths are never emitted.

\`validate-rehearsal\` accepts only the manifest inputs. Machine/fresh-GitHub, trace, and footage proof must remain explicitly pending and not claimable; rehearsal never closes OPS-05.

## Evidence JSON

\`\`\`json
`;
const MARKDOWN_SUFFIX = "\n```";
const IDENTIFIER = /^[a-z0-9][a-z0-9._+-]{2,79}$/;
const MANIFEST_IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._+:-]{0,199}$/;
const ACCOUNT_ALIAS = /^account-[0-9]{2}$/;
const MACHINE_ALIAS = /^machine-[0-9]{2}$/;
const ARTIFACT_ALIAS = /^artifact-[0-9]{2}$/;
const TRACE_ALIAS = /^trace-[0-9]{2}$/;
const RECORDING_ALIAS = /^recording-[a-z0-9-]{2,40}$/;
const LABEL = /^[a-z0-9][a-z0-9 -]{1,79}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const SOURCE_COMMIT = /^[a-f0-9]{40}$/;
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
  /\bAuthorization\b|\bBearer(?:\s+|[-_:])/i,
  /opencollab_session|token_hash|secret_hash|room[_-]?token|agent[_-]?token|launch[_-]?code/i,
  /(?:^|[\s"'(])[A-Za-z]:[\\/]|\\\\[A-Za-z0-9._$-]+\\|\/(?:Users|home)\//m,
  /(?:device|hardware)[_-]?(?:fingerprint|serial|identifier)|\bmac[_ -]?address\b|\bip[_ -]?address\b/i,
  /(?:^|[^A-Za-z])(?:github[_ -]?(?:login|id)|raw[_ -]?(?:video|footage)|private[_ -]?(?:identity|reasoning))(?:[^A-Za-z]|$)/i,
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

function nullable(value, validator, code) {
  if (value === null) return null;
  return validator(value, code);
}

function allTrue(value, keys, code) {
  for (const key of keys) if (boolean(value[key], code) !== true) reject(code);
}

function scanText(value) {
  if (FORBIDDEN_TEXT.some((pattern) => pattern.test(value))) reject("forbidden-private-material");
}

function scanDecoded(value) {
  if (typeof value === "string") {
    scanText(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) scanDecoded(item);
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    const normalizedKey = key.normalize("NFKC").replace(/[^A-Za-z0-9]/g, "").toLowerCase();
    scanText(key);
    if (FORBIDDEN_KEYS.has(normalizedKey)) reject("forbidden-private-material");
    scanDecoded(child);
  }
}

function parseJson(raw, code) {
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    reject(code);
  }
  scanDecoded(value);
  return record(value, code);
}

function parseEvidence(rawInput) {
  const raw = rawInput.replaceAll("\r\n", "\n").trimEnd();
  let jsonText = raw;
  if (!raw.trimStart().startsWith("{")) {
    if (!raw.startsWith(MARKDOWN_PREFIX) || !raw.endsWith(MARKDOWN_SUFFIX)) reject("invalid-markdown-envelope");
    if ((raw.match(/```/g) || []).length !== 2) reject("invalid-markdown-envelope");
    jsonText = raw.slice(MARKDOWN_PREFIX.length, -MARKDOWN_SUFFIX.length);
  }
  return parseJson(jsonText, "invalid-json");
}

function readBounded(path, maximum, code) {
  let source;
  try {
    source = readFileSync(path);
  } catch {
    reject(code);
  }
  if (!source.length || source.length > maximum) reject(code);
  return source;
}

function proofFileFact(path, maximum, code) {
  let stats;
  try {
    stats = statSync(path);
  } catch {
    reject(code);
  }
  if (!stats.isFile() || stats.size < 1 || stats.size > maximum || !Number.isSafeInteger(stats.size)) reject(code);
  const hash = createHash("sha256");
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  let descriptor;
  try {
    descriptor = openSync(path, "r");
    let bytesRead;
    do {
      bytesRead = readSync(descriptor, buffer, 0, buffer.length, null);
      if (bytesRead) hash.update(buffer.subarray(0, bytesRead));
    } while (bytesRead);
  } catch {
    reject(code);
  } finally {
    if (descriptor !== undefined) try { closeSync(descriptor); } catch {}
  }
  return { sha256: hash.digest("hex"), byteSize: stats.size };
}

function parseManifest(manifestPath, digestPath, command) {
  const manifestBytes = readBounded(manifestPath, 256 * 1024, "candidate-manifest-input");
  const detached = readBounded(digestPath, 1024, "candidate-digest-input").toString("utf8").trim().toLowerCase();
  const computed = createHash("sha256").update(manifestBytes).digest("hex");
  if (!SHA256.test(detached) || detached !== computed) reject("manifest-digest-mismatch");
  const manifest = parseJson(manifestBytes.toString("utf8"), "invalid-candidate-manifest");
  exact(manifest, MANIFEST_KEYS, "candidate-manifest-fields");
  if (manifest.schemaVersion !== 1 || typeof manifest.frozen !== "boolean") reject("candidate-manifest-state");
  text(manifest.releaseId, MANIFEST_IDENTIFIER, "candidate-manifest-release");
  text(manifest.createdAt, ISO_UTC, "candidate-manifest-created");
  if (command === "validate-candidate") {
    if (manifest.frozen !== false || manifest.frozenAt !== null) reject("candidate-manifest-state");
  } else {
    if (manifest.frozen !== true) reject("candidate-manifest-state");
    text(manifest.frozenAt, ISO_UTC, "candidate-manifest-frozen");
  }
  text(manifest.sourceCommit, SOURCE_COMMIT, "candidate-manifest-commit");
  text(manifest.buildId, MANIFEST_IDENTIFIER, "candidate-manifest-build");
  const versions = record(manifest.versions, "candidate-manifest-versions");
  exact(versions, VERSION_KEYS, "candidate-manifest-version-fields");
  for (const key of VERSION_KEYS) text(versions[key], MANIFEST_IDENTIFIER, "candidate-manifest-version");
  const compatibility = record(manifest.compatibility, "candidate-manifest-compatibility");
  exact(compatibility, COMPATIBILITY_KEYS, "candidate-manifest-compatibility-fields");
  for (const key of COMPATIBILITY_KEYS) if (compatibility[key] !== EXPECTED_COMPATIBILITY[key]) reject("candidate-manifest-compatibility");
  return { manifest, digest: computed, versions };
}

function valueAfter(flag) {
  const values = valuesAfter(flag);
  return values.length === 1 ? values[0] : undefined;
}

function valuesAfter(flag) {
  const values = [];
  const args = process.argv.slice(3);
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument.startsWith(`${flag}=`)) values.push(argument.slice(flag.length + 1));
    else if (argument === flag && args[index + 1] !== undefined) values.push(args[++index]);
  }
  return values;
}

function footageInputs() {
  const entries = new Map();
  for (const raw of valuesAfter("--footage-file")) {
    const separator = raw.indexOf("=");
    if (separator < 1) reject("footage-proof-input");
    const alias = raw.slice(0, separator);
    const path = raw.slice(separator + 1);
    text(alias, RECORDING_ALIAS, "footage-proof-alias");
    if (!path || entries.has(alias)) reject("footage-proof-input");
    entries.set(alias, path);
  }
  return entries;
}

function validate(raw, command, proofInputs) {
  const value = parseEvidence(raw);
  exact(value, ROOT_KEYS, "root-fields");
  if (value.schemaVersion !== 1) reject("schema-version");
  if (value.executionMode !== "external" && value.executionMode !== "automated-rehearsal") reject("execution-mode");
  const external = command !== "validate-rehearsal";
  const expectedMode = external ? "external" : "automated-rehearsal";
  if (value.executionMode !== expectedMode) reject("mode-overclaim");

  const manifestProof = parseManifest(proofInputs.manifestPath, proofInputs.digestPath, command);
  const candidateManifestProof = command === "validate-candidate"
    ? manifestProof
    : parseManifest(proofInputs.candidateManifestPath, proofInputs.candidateDigestPath, "validate-candidate");
  const candidate = record(value.candidate, "candidate");
  exact(candidate, CANDIDATE_KEYS, "candidate-fields");
  text(candidate.manifestSha256, SHA256, "candidate-manifest-sha256");
  const frozenManifestSha256 = nullable(
    candidate.frozenManifestSha256,
    (entry, code) => text(entry, SHA256, code),
    "candidate-frozen-manifest-sha256",
  );
  text(candidate.releaseId, IDENTIFIER, "candidate-release");
  text(candidate.sourceCommit, SOURCE_COMMIT, "candidate-commit");
  text(candidate.buildId, IDENTIFIER, "candidate-build");
  integer(candidate.schemaVersion, 1, "candidate-schema");
  const versions = record(candidate.versions, "candidate-versions");
  exact(versions, VERSION_KEYS, "candidate-version-fields");
  for (const key of VERSION_KEYS) text(versions[key], MANIFEST_IDENTIFIER, "candidate-version");
  if (candidate.manifestSha256 !== candidateManifestProof.digest ||
    (command === "validate-candidate" && frozenManifestSha256 !== null) ||
    (command !== "validate-candidate" && (frozenManifestSha256 !== manifestProof.digest || candidate.manifestSha256 === frozenManifestSha256)) ||
    candidate.releaseId !== candidateManifestProof.manifest.releaseId ||
    candidate.sourceCommit !== candidateManifestProof.manifest.sourceCommit ||
    candidate.buildId !== candidateManifestProof.manifest.buildId ||
    candidate.schemaVersion !== Number(candidateManifestProof.versions.schema) ||
    VERSION_KEYS.some((key) => versions[key] !== candidateManifestProof.versions[key])) reject("candidate-manifest-mismatch");
  if (command !== "validate-candidate" && (
    candidateManifestProof.manifest.releaseId !== manifestProof.manifest.releaseId ||
    candidateManifestProof.manifest.createdAt !== manifestProof.manifest.createdAt ||
    candidateManifestProof.manifest.sourceCommit !== manifestProof.manifest.sourceCommit ||
    candidateManifestProof.manifest.buildId !== manifestProof.manifest.buildId ||
    JSON.stringify(candidateManifestProof.versions) !== JSON.stringify(manifestProof.versions) ||
    JSON.stringify(candidateManifestProof.manifest.compatibility) !== JSON.stringify(manifestProof.manifest.compatibility)
  )) reject("manifest-transition-mismatch");

  const timing = record(value.timing, "timing");
  exact(timing, TIMING_KEYS, "timing-fields");
  const startedAt = text(timing.startedAt, ISO_UTC, "timing-start");
  const endedAt = text(timing.endedAt, ISO_UTC, "timing-end");
  const rebootEndedAt = nullable(timing.rebootEndedAt, (entry, code) => text(entry, ISO_UTC, code), "timing-reboot-end");
  const elapsedMs = integer(timing.elapsedMs, 1, "timing-elapsed");
  const calculatedElapsed = Date.parse(endedAt) - Date.parse(startedAt);
  if (!Number.isFinite(calculatedElapsed) || calculatedElapsed !== elapsedMs || elapsedMs > 24 * 60 * 60_000) reject("timing-mismatch");
  if (external) {
    if (rebootEndedAt === null || Date.parse(rebootEndedAt) < Date.parse(endedAt)) reject("reboot-timing");
    if (command === "validate" && Date.parse(manifestProof.manifest.frozenAt) < Date.parse(rebootEndedAt)) reject("freeze-timing");
  } else if (rebootEndedAt !== null) {
    reject("rehearsal-reboot-overclaim");
  }

  const actors = record(value.actors, "actors");
  exact(actors, ACTOR_KEYS, "actor-fields");
  for (const key of ACTOR_KEYS.filter((key) => key.endsWith("AccountAlias"))) text(actors[key], ACCOUNT_ALIAS, "account-alias");
  for (const key of ACTOR_KEYS.filter((key) => key.endsWith("MachineAlias"))) text(actors[key], MACHINE_ALIAS, "machine-alias");
  const accountAliases = ACTOR_KEYS.filter((key) => key.endsWith("AccountAlias")).map((key) => actors[key]);
  const machineAliases = ACTOR_KEYS.filter((key) => key.endsWith("MachineAlias")).map((key) => actors[key]);
  if (new Set(accountAliases).size !== accountAliases.length) reject("account-reuse");

  const separation = record(value.separation, "separation");
  exact(separation, SEPARATION_KEYS, "separation-fields");
  for (const key of SEPARATION_KEYS.slice(0, 5)) boolean(separation[key], "separation-value");
  if (!separation.independentAccounts || !separation.reviewerIsNotProducer) reject("identity-separation");
  if (external) {
    if (!separation.independentMachines || !separation.cleanBrowserAndMachine || !separation.githubIdentityNeverSeenBefore) reject("external-separation");
    if (new Set(machineAliases).size !== machineAliases.length) reject("machine-reuse");
    if (separation.machineSeparationAttestation !== "human-attested" || separation.freshIdentityAttestation !== "human-attested") reject("external-attestation");
  } else {
    if (separation.independentMachines || separation.cleanBrowserAndMachine || separation.githubIdentityNeverSeenBefore) reject("rehearsal-overclaim");
    if (separation.machineSeparationAttestation !== "not-claimable" || separation.freshIdentityAttestation !== "not-claimable") reject("rehearsal-attestation");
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
  const footage = record(value.footage, "footage");
  exact(footage, FOOTAGE_KEYS, "footage-fields");
  if (!Array.isArray(footage.references) || footage.references.length > 12) reject("footage-references");

  if (external) {
    if (trace.proofStatus !== "verified" || boolean(trace.claimable, "trace-claimable") !== true ||
      boolean(trace.exportPassed, "trace-export") !== true || boolean(trace.correlationComplete, "trace-correlation") !== true) reject("trace-incomplete");
    text(trace.fileAlias, TRACE_ALIAS, "trace-alias");
    text(trace.sha256, SHA256, "trace-sha256");
    integer(trace.byteSize, 1, "trace-byte-size");
    if (!proofInputs.tracePath) reject("trace-proof-input");
    const actualTrace = proofFileFact(proofInputs.tracePath, 256 * 1024 * 1024, "trace-proof-input");
    if (actualTrace.sha256 !== trace.sha256 || actualTrace.byteSize !== trace.byteSize) reject("trace-proof-mismatch");
    if (footage.proofStatus !== "verified" || boolean(footage.claimable, "footage-claimable") !== true || footage.references.length < 1) reject("footage-incomplete");
    if (proofInputs.footage.size !== footage.references.length) reject("footage-proof-input");
    for (const referenceValue of footage.references) {
      const reference = record(referenceValue, "footage-reference");
      exact(reference, FOOTAGE_REFERENCE_KEYS, "footage-reference-fields");
      const alias = text(reference.fileAlias, RECORDING_ALIAS, "footage-alias");
      text(reference.sha256, SHA256, "footage-sha256");
      integer(reference.byteSize, 1, "footage-byte-size");
      const proofPath = proofInputs.footage.get(alias);
      if (!proofPath) reject("footage-proof-input");
      const actualFootage = proofFileFact(proofPath, 20 * 1024 * 1024 * 1024, "footage-proof-input");
      if (actualFootage.sha256 !== reference.sha256 || actualFootage.byteSize !== reference.byteSize) reject("footage-proof-mismatch");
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
  } else {
    if (proofInputs.tracePath || proofInputs.footage.size) reject("rehearsal-proof-input");
    if (trace.proofStatus !== "pending" || boolean(trace.claimable, "trace-claimable") || trace.fileAlias !== null ||
      trace.sha256 !== null || trace.byteSize !== null || boolean(trace.exportPassed, "trace-export") ||
      boolean(trace.correlationComplete, "trace-correlation")) reject("rehearsal-trace-claim");
    if (footage.proofStatus !== "pending" || boolean(footage.claimable, "footage-claimable") || footage.references.length) reject("rehearsal-footage-claim");
  }

  const limitations = record(value.limitations, "limitations");
  exact(limitations, LIMITATION_KEYS, "limitation-fields");
  for (const key of LIMITATION_KEYS) boolean(limitations[key], "limitation-value");
  if (external) {
    if (limitations.rehearsalOnly || limitations.physicalMachineProofPending || limitations.githubOAuthProofPending) reject("external-proof-pending");
  } else if (!limitations.rehearsalOnly || !limitations.physicalMachineProofPending || !limitations.githubOAuthProofPending) {
    reject("rehearsal-limitations");
  }

  return {
    valid: true,
    executionMode: value.executionMode,
    validationStage: command === "validate-candidate" ? "candidate" : "frozen",
    externalProofPending: command === "validate-rehearsal",
    trustBoundary: {
      machineAndFreshAccountFacts: external ? "human-attested-not-automated" : "pending-not-claimable",
      traceAndFootageProof: external ? "file-verified" : "pending-not-claimable",
    },
    candidate: {
      manifestSha256: candidate.manifestSha256,
      frozenManifestSha256,
      releaseId: candidate.releaseId,
      sourceCommit: candidate.sourceCommit,
      buildId: candidate.buildId,
      schemaVersion: candidate.schemaVersion,
      versions: Object.fromEntries(VERSION_KEYS.map((key) => [key, versions[key]])),
    },
    timing: Object.fromEntries(TIMING_KEYS.map((key) => [key, timing[key]])),
    actors: Object.fromEntries(ACTOR_KEYS.map((key) => [key, actors[key]])),
    separation: Object.fromEntries(SEPARATION_KEYS.map((key) => [key, separation[key]])),
    journey: Object.fromEntries(JOURNEY_KEYS.map((key) => [key, journey[key]])),
    result: Object.fromEntries(RESULT_KEYS.map((key) => [key, result[key]])),
    attempts: Object.fromEntries(ATTEMPT_KEYS.map((key) => [key, attempts[key]])),
    trace: Object.fromEntries(TRACE_KEYS.map((key) => [key, trace[key]])),
    footage: {
      proofStatus: footage.proofStatus,
      claimable: footage.claimable,
      references: footage.references.map((reference) => ({
        fileAlias: reference.fileAlias,
        sha256: reference.sha256,
        byteSize: reference.byteSize,
        timestamps: reference.timestamps.map((timestamp) => ({
          label: timestamp.label,
          startSeconds: timestamp.startSeconds,
          endSeconds: timestamp.endSeconds,
        })),
      })),
    },
    limitations: Object.fromEntries(LIMITATION_KEYS.map((key) => [key, limitations[key]])),
  };
}

try {
  const command = process.argv[2];
  if (command !== "validate" && command !== "validate-candidate" && command !== "validate-rehearsal") reject("command");
  const input = valueAfter("--input");
  const manifestPath = valueAfter("--manifest");
  const digestPath = valueAfter("--manifest-sha256");
  const candidateManifestPath = valueAfter("--candidate-manifest");
  const candidateDigestPath = valueAfter("--candidate-manifest-sha256");
  const tracePaths = valuesAfter("--trace-file");
  if (!input) reject("input");
  if (!manifestPath || !digestPath) reject("candidate-proof-input");
  if (command !== "validate-candidate" && (!candidateManifestPath || !candidateDigestPath)) reject("candidate-proof-input");
  if (tracePaths.length > 1) reject("trace-proof-input");
  const raw = readBounded(input, 256 * 1024, "input-too-large").toString("utf8");
  const output = validate(raw, command, {
    manifestPath,
    digestPath,
    candidateManifestPath,
    candidateDigestPath,
    tracePath: tracePaths[0],
    footage: footageInputs(),
  });
  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
} catch (error) {
  const code = error instanceof Error && /^[a-z0-9-]+$/.test(error.message) ? error.message : "invalid-evidence";
  process.stderr.write(`External UAT evidence rejected: ${code}\n`);
  process.exitCode = 1;
}
