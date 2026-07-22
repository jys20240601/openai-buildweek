import { createHash } from "node:crypto";
import { closeSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { extname } from "node:path";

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
const EXPORTED_TRACE_SCHEMA = "wedig.phase5.trace.v1";
const EXPORTED_TRACE_KEYS = [
  "schemaVersion", "window", "actors", "requests", "receipts", "correlations", "audits", "events",
  "runs", "tasks", "lineages", "artifacts", "reviews", "publications", "outcome",
];
const EXPORTED_TRACE_SHAPES = {
  actors: ["alias", "role"],
  requests: ["alias", "timestamp"],
  receipts: ["alias", "capability", "firstSequence", "lastSequence", "timestamp"],
  correlations: ["alias"],
  audits: ["alias", "request", "actor", "action", "targetType", "target", "outcome", "sequence", "timestamp"],
  events: ["alias", "type", "sequence", "timestamp", "actor", "targetType", "target", "cause", "correlation", "receipt", "audit"],
  runs: ["alias", "actor", "task", "trigger", "cause", "state", "version", "timestamp", "outcomeTimestamp"],
  tasks: ["alias", "assignee", "creator", "receipt", "state", "version", "timestamp"],
  lineages: ["alias"],
  artifacts: ["alias", "producer", "task", "run", "lineage", "receipt", "revision", "version", "state", "checksum", "timestamp"],
  reviews: ["alias", "artifact", "reviewer", "producer", "receipt", "decision", "version", "sequence", "timestamp"],
  publications: ["alias", "artifact", "host", "receipt", "decision", "version", "sequence", "timestamp"],
};
const EXPORTED_TRACE_PREFIXES = {
  actors: "actor",
  requests: "request",
  receipts: "receipt",
  correlations: "correlation",
  audits: "audit",
  events: "event",
  runs: "run",
  tasks: "task",
  lineages: "lineage",
  artifacts: "artifact",
  reviews: "review",
  publications: "publication",
};
const TRACE_TARGET_PREFIX = new Map([
  ["task", "task"],
  ["agent-run", "run"],
  ["artifact", "artifact"],
]);
const TRACE_ROLES = new Set(["host", "member"]);
const TRACE_CAPABILITIES = new Set([
  "task.create", "task.write",
  "run.claim", "run.rekey", "run.transition",
  "agent.run.claim", "agent.run.renew", "agent.run.transition", "agent.run.release", "agent.run.cancel", "agent.run.retry",
  "artifact.submit", "artifact.write", "artifact.review", "artifact.publish",
]);
const TRACE_EVENT_CAPABILITIES = new Map([
  ["task.created", new Set(["task.create", "task.write"])],
  ["agent.run.claimed", new Set(["run.claim", "agent.run.claim"])],
  ["agent.run.rekeyed", new Set(["run.rekey"])],
  ["agent.run.renewed", new Set(["agent.run.renew"])],
  ["agent.run.transitioned", new Set(["run.transition", "agent.run.transition"])],
  ["agent.run.released", new Set(["agent.run.release"])],
  ["agent.run.cancelled", new Set(["agent.run.cancel"])],
  ["agent.run.retried", new Set(["agent.run.retry"])],
  ["artifact.submitted", new Set(["artifact.submit", "artifact.write"])],
  ["artifact.revision_submitted", new Set(["artifact.submit", "artifact.write"])],
  ["artifact.review_recorded", new Set(["artifact.review"])],
  ["artifact.publication_decided", new Set(["artifact.publish"])],
]);
const TRACE_CLOCK_SKEW_MS = 60_000;
const MIN_FOOTAGE_DURATION_SECONDS = 1;
const FOOTAGE_DURATION_TOLERANCE_SECONDS = 0.5;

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

\`validate-candidate\` requires the unfrozen candidate through \`--manifest\` and \`--manifest-sha256\`. Final \`validate\` requires the frozen manifest through those arguments plus the original unfrozen candidate through \`--candidate-manifest\` and \`--candidate-manifest-sha256\`. Both external commands also require \`--trace-file\` and one \`--footage-file alias=path\` per footage reference. The validator hashes those files; file paths are never emitted.

The trace file must be the alias-only \`wedig.phase5.trace.v1\` JSON exported by \`phase5-trace-export\`. Its event window must fall within the recorded UAT window with at most 60 seconds of clock skew. Actor roles are limited to \`host\` and \`member\`. Allowed receipt capabilities are \`task.create\`, \`task.write\`, \`run.claim\`, \`run.rekey\`, \`run.transition\`, \`agent.run.claim\`, \`agent.run.renew\`, \`agent.run.transition\`, \`agent.run.release\`, \`agent.run.cancel\`, \`agent.run.retry\`, \`artifact.submit\`, \`artifact.write\`, \`artifact.review\`, and \`artifact.publish\`. Review and publication rows must bind the same actor, artifact, receipt, event, audit, timestamp, and decision chain, and the final checksum must match this evidence.

Each footage path must end in \`.webm\` or \`.mp4\` and contain parseable duration metadata plus a media track/block (WebM) or track/media-data boxes (MP4), not renamed text, JSON, or marker-only bytes. Parsed duration must be at least one second, and every declared timestamp must fit inside it with at most 0.5 seconds of container-rounding tolerance.

\`validate-rehearsal\` accepts only the frozen and unfrozen manifest inputs. Machine/fresh-GitHub, trace, and footage proof must remain explicitly pending and not claimable; rehearsal never closes OPS-05.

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
  const prefixParts = [];
  let prefixLength = 0;
  let total = 0;
  let descriptor;
  try {
    descriptor = openSync(path, "r");
    let bytesRead;
    do {
      bytesRead = readSync(descriptor, buffer, 0, buffer.length, null);
      if (bytesRead) {
        const bytes = buffer.subarray(0, bytesRead);
        hash.update(bytes);
        total += bytesRead;
        if (prefixLength < 64 * 1024) {
          const copied = Buffer.from(bytes.subarray(0, Math.min(bytes.length, (64 * 1024) - prefixLength)));
          prefixParts.push(copied);
          prefixLength += copied.length;
        }
      }
    } while (bytesRead);
  } catch {
    reject(code);
  } finally {
    if (descriptor !== undefined) try { closeSync(descriptor); } catch {}
  }
  if (total !== stats.size) reject(code);
  return { sha256: hash.digest("hex"), byteSize: stats.size, prefix: Buffer.concat(prefixParts) };
}

function exportedRows(trace, name) {
  const rows = trace[name];
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 999) reject("trace-schema");
  return rows.map((value, index) => {
    const row = record(value, "trace-schema");
    exact(row, EXPORTED_TRACE_SHAPES[name], "trace-schema");
    const expectedAlias = `${EXPORTED_TRACE_PREFIXES[name]}-${String(index + 1).padStart(3, "0")}`;
    if (row.alias !== expectedAlias) reject("trace-schema");
    return row;
  });
}

function requireTraceAlias(value, aliases, nullableValue = false) {
  if (nullableValue && value === null) return null;
  if (typeof value !== "string" || !aliases.has(value)) reject("trace-link");
  return value;
}

function traceTimestamp(value) {
  text(value, ISO_UTC, "trace-schema");
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) reject("trace-schema");
  return parsed;
}

function validateTraceExport(trace, expectedChecksum, expectedRevision, uatStartedAt, uatEndedAt) {
  exact(trace, EXPORTED_TRACE_KEYS, "trace-schema");
  if (trace.schemaVersion !== EXPORTED_TRACE_SCHEMA) reject("trace-schema");

  const window = record(trace.window, "trace-schema");
  exact(window, ["publicationSequence", "firstSequence", "lastSequence", "firstTimestamp", "lastTimestamp"], "trace-schema");
  const publicationSequence = integer(window.publicationSequence, 1, "trace-schema");
  const firstSequence = integer(window.firstSequence, 1, "trace-schema");
  const lastSequence = integer(window.lastSequence, firstSequence, "trace-schema");
  const firstTimestamp = traceTimestamp(window.firstTimestamp);
  const lastTimestamp = traceTimestamp(window.lastTimestamp);
  const minimumTimestamp = Date.parse(uatStartedAt) - TRACE_CLOCK_SKEW_MS;
  const maximumTimestamp = Date.parse(uatEndedAt) + TRACE_CLOCK_SKEW_MS;
  if (lastTimestamp < firstTimestamp || firstTimestamp < minimumTimestamp || lastTimestamp > maximumTimestamp) reject("trace-timing");

  const collections = Object.fromEntries(Object.keys(EXPORTED_TRACE_SHAPES).map((name) => [name, exportedRows(trace, name)]));
  const aliases = Object.fromEntries(Object.entries(collections).map(([name, rows]) => [name, new Set(rows.map((row) => row.alias))]));
  const allAliases = new Set(Object.values(aliases).flatMap((values) => [...values]));
  if (allAliases.size !== Object.values(collections).reduce((sum, rows) => sum + rows.length, 0)) reject("trace-schema");

  for (const actor of collections.actors) {
    if (!TRACE_ROLES.has(actor.role)) reject("trace-schema");
  }
  if (collections.actors.filter((actor) => actor.role === "host").length !== 1) reject("trace-chain");
  for (const request of collections.requests) traceTimestamp(request.timestamp);
  for (const receipt of collections.receipts) {
    if (!TRACE_CAPABILITIES.has(receipt.capability)) reject("trace-schema");
    const start = integer(receipt.firstSequence, 1, "trace-schema");
    const end = integer(receipt.lastSequence, start, "trace-schema");
    if (start < firstSequence || end > lastSequence) reject("trace-chain");
    traceTimestamp(receipt.timestamp);
  }

  const targetAlias = (targetType, target) => {
    const prefix = TRACE_TARGET_PREFIX.get(targetType);
    if (!prefix || typeof target !== "string" || !target.startsWith(`${prefix}-`) || !allAliases.has(target)) reject("trace-link");
  };
  for (const audit of collections.audits) {
    requireTraceAlias(audit.request, aliases.requests);
    requireTraceAlias(audit.actor, aliases.actors);
    text(audit.action, IDENTIFIER, "trace-schema");
    text(audit.outcome, IDENTIFIER, "trace-schema");
    targetAlias(audit.targetType, audit.target);
    integer(audit.sequence, 1, "trace-schema");
    traceTimestamp(audit.timestamp);
  }

  const eventByAlias = new Map();
  let previousSequence = firstSequence - 1;
  let previousTimestamp = firstTimestamp;
  for (const event of collections.events) {
    text(event.type, IDENTIFIER, "trace-schema");
    const sequence = integer(event.sequence, firstSequence, "trace-schema");
    const timestamp = traceTimestamp(event.timestamp);
    if (sequence <= previousSequence || sequence > lastSequence || timestamp < previousTimestamp || timestamp < firstTimestamp || timestamp > lastTimestamp) reject("trace-chain");
    requireTraceAlias(event.actor, aliases.actors);
    targetAlias(event.targetType, event.target);
    requireTraceAlias(event.correlation, aliases.correlations);
    const receiptAlias = requireTraceAlias(event.receipt, aliases.receipts);
    requireTraceAlias(event.audit, aliases.audits, true);
    const cause = requireTraceAlias(event.cause, aliases.events, true);
    if (cause !== null && (!eventByAlias.has(cause) || eventByAlias.get(cause).sequence >= sequence)) reject("trace-chain");
    const receipt = collections.receipts.find((row) => row.alias === receiptAlias);
    if (!receipt || sequence < receipt.firstSequence || sequence > receipt.lastSequence) reject("trace-chain");
    const allowedCapabilities = TRACE_EVENT_CAPABILITIES.get(event.type);
    if (!allowedCapabilities?.has(receipt.capability)) reject("trace-chain");
    eventByAlias.set(event.alias, event);
    previousSequence = sequence;
    previousTimestamp = timestamp;
  }
  const firstEvent = collections.events[0], lastEvent = collections.events.at(-1);
  if (firstEvent.sequence !== firstSequence || lastEvent.sequence !== lastSequence ||
    firstEvent.timestamp !== window.firstTimestamp || lastEvent.timestamp !== window.lastTimestamp) reject("trace-chain");

  for (const run of collections.runs) {
    requireTraceAlias(run.actor, aliases.actors);
    requireTraceAlias(run.task, aliases.tasks);
    requireTraceAlias(run.trigger, aliases.events);
    requireTraceAlias(run.cause, aliases.events);
    text(run.state, IDENTIFIER, "trace-schema");
    integer(run.version, 0, "trace-schema");
    if (traceTimestamp(run.outcomeTimestamp) < traceTimestamp(run.timestamp)) reject("trace-chain");
  }
  for (const task of collections.tasks) {
    requireTraceAlias(task.assignee, aliases.actors);
    requireTraceAlias(task.creator, aliases.actors);
    requireTraceAlias(task.receipt, aliases.receipts);
    text(task.state, IDENTIFIER, "trace-schema");
    integer(task.version, 0, "trace-schema");
    traceTimestamp(task.timestamp);
  }
  for (const artifact of collections.artifacts) {
    requireTraceAlias(artifact.producer, aliases.actors);
    requireTraceAlias(artifact.task, aliases.tasks);
    requireTraceAlias(artifact.run, aliases.runs);
    requireTraceAlias(artifact.lineage, aliases.lineages);
    requireTraceAlias(artifact.receipt, aliases.receipts);
    integer(artifact.revision, 1, "trace-schema");
    integer(artifact.version, 1, "trace-schema");
    text(artifact.state, IDENTIFIER, "trace-schema");
    text(artifact.checksum, SHA256, "trace-schema");
    traceTimestamp(artifact.timestamp);
  }
  for (const review of collections.reviews) {
    requireTraceAlias(review.artifact, aliases.artifacts);
    requireTraceAlias(review.reviewer, aliases.actors);
    requireTraceAlias(review.producer, aliases.actors);
    requireTraceAlias(review.receipt, aliases.receipts);
    text(review.decision, IDENTIFIER, "trace-schema");
    integer(review.version, 1, "trace-schema");
    integer(review.sequence, firstSequence, "trace-schema");
    traceTimestamp(review.timestamp);
    const reviewedArtifact = collections.artifacts.find((row) => row.alias === review.artifact);
    const reviewEvent = collections.events.find((event) => event.type === "artifact.review_recorded" &&
      event.sequence === review.sequence && event.actor === review.reviewer && event.target === review.artifact);
    const reviewReceipt = collections.receipts.find((receipt) => receipt.alias === review.receipt);
    if (review.reviewer === review.producer || reviewedArtifact?.producer !== review.producer ||
      reviewEvent?.receipt !== review.receipt || reviewEvent?.timestamp !== review.timestamp ||
      reviewReceipt?.timestamp !== review.timestamp) reject("trace-chain");
  }
  for (const publication of collections.publications) {
    requireTraceAlias(publication.artifact, aliases.artifacts);
    requireTraceAlias(publication.host, aliases.actors);
    requireTraceAlias(publication.receipt, aliases.receipts);
    text(publication.decision, IDENTIFIER, "trace-schema");
    integer(publication.version, 1, "trace-schema");
    integer(publication.sequence, firstSequence, "trace-schema");
    traceTimestamp(publication.timestamp);
    const publicationEvent = collections.events.find((event) => event.type === "artifact.publication_decided" &&
      event.sequence === publication.sequence && event.actor === publication.host && event.target === publication.artifact);
    const publicationReceipt = collections.receipts.find((receipt) => receipt.alias === publication.receipt);
    if (collections.actors.find((actor) => actor.alias === publication.host)?.role !== "host" ||
      publicationEvent?.receipt !== publication.receipt || publicationEvent?.timestamp !== publication.timestamp ||
      publicationReceipt?.timestamp !== publication.timestamp) reject("trace-chain");
  }

  const outcome = record(trace.outcome, "trace-schema");
  exact(outcome, ["state", "artifact", "publication", "checksum", "sequence", "timestamp"], "trace-schema");
  if (outcome.state !== "published") reject("trace-chain");
  requireTraceAlias(outcome.artifact, aliases.artifacts);
  requireTraceAlias(outcome.publication, aliases.publications);
  text(outcome.checksum, SHA256, "trace-schema");
  const outcomeSequence = integer(outcome.sequence, firstSequence, "trace-schema");
  traceTimestamp(outcome.timestamp);

  const artifact = collections.artifacts.find((row) => row.alias === outcome.artifact);
  const review = collections.reviews.find((row) => row.artifact === outcome.artifact && row.decision === "approved");
  const publication = collections.publications.find((row) => row.alias === outcome.publication && row.artifact === outcome.artifact && row.decision === "publish");
  if (!artifact || !review || !publication || artifact.producer !== review.producer ||
    publication.host !== collections.actors.find((actor) => actor.role === "host")?.alias ||
    artifact.checksum !== expectedChecksum || outcome.checksum !== expectedChecksum || artifact.revision !== expectedRevision ||
    publication.sequence !== publicationSequence || publication.sequence !== outcomeSequence || publication.timestamp !== outcome.timestamp ||
    review.sequence >= publication.sequence) reject("trace-chain");

  const requiredEvent = (type) => {
    const matches = collections.events.filter((event) => event.type === type);
    if (matches.length !== 1) reject("trace-chain");
    return matches[0];
  };
  const taskCreated = requiredEvent("task.created");
  const runClaimed = requiredEvent("agent.run.claimed");
  const runDone = requiredEvent("agent.run.transitioned");
  const revisionSubmitted = requiredEvent("artifact.revision_submitted");
  const reviewRecorded = requiredEvent("artifact.review_recorded");
  const publicationDecided = requiredEvent("artifact.publication_decided");
  const run = collections.runs.find((row) => row.alias === artifact.run);
  const task = collections.tasks.find((row) => row.alias === artifact.task);
  if (!taskCreated || !runClaimed || !runDone || !revisionSubmitted || !reviewRecorded || !publicationDecided ||
    !run || !task || run.state !== "done" || task.state !== "done" || run.actor !== artifact.producer ||
    task.assignee !== artifact.producer || taskCreated.actor !== task.creator || runClaimed.actor !== run.actor || runDone.actor !== run.actor ||
    revisionSubmitted.actor !== artifact.producer || reviewRecorded.actor !== review.reviewer || publicationDecided.actor !== publication.host ||
    task.receipt !== taskCreated.receipt || artifact.receipt !== revisionSubmitted.receipt ||
    review.receipt !== reviewRecorded.receipt || publication.receipt !== publicationDecided.receipt ||
    taskCreated.target !== artifact.task || runClaimed.target !== artifact.run || runDone.target !== artifact.run ||
    revisionSubmitted.target !== artifact.alias || reviewRecorded.target !== artifact.alias || publicationDecided.target !== artifact.alias ||
    runClaimed.correlation !== runDone.correlation || revisionSubmitted.correlation !== reviewRecorded.correlation ||
    revisionSubmitted.correlation !== publicationDecided.correlation ||
    !(taskCreated.sequence < runClaimed.sequence && runClaimed.sequence < runDone.sequence && runDone.sequence < revisionSubmitted.sequence &&
      revisionSubmitted.sequence < reviewRecorded.sequence && reviewRecorded.sequence === review.sequence &&
      publicationDecided.sequence === publication.sequence) ||
    reviewRecorded.timestamp !== review.timestamp || publicationDecided.timestamp !== publication.timestamp) reject("trace-chain");

  const linkedAudit = (event, actor, target, action) => {
    if (event.audit === null) reject("trace-chain");
    const audit = collections.audits.find((row) => row.alias === event.audit);
    if (!audit || audit.actor !== actor || audit.targetType !== "artifact" || audit.target !== target ||
      audit.timestamp !== event.timestamp || !action.has(audit.action)) reject("trace-chain");
  };
  linkedAudit(reviewRecorded, review.reviewer, review.artifact, new Set(["artifact.review", "artifact.review.recorded"]));
  linkedAudit(publicationDecided, publication.host, publication.artifact, new Set(["artifact.publish", "artifact.publication.decided"]));
}

function traceProofFact(path, expectedChecksum, expectedRevision, uatStartedAt, uatEndedAt) {
  const bytes = readBounded(path, 256 * 1024 * 1024, "trace-proof-input");
  const trace = parseJson(bytes.toString("utf8"), "trace-proof-input");
  validateTraceExport(trace, expectedChecksum, expectedRevision, uatStartedAt, uatEndedAt);
  return { sha256: createHash("sha256").update(bytes).digest("hex"), byteSize: bytes.length };
}

function readAt(descriptor, offset, length, limit) {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 1 || offset + length > limit) reject("footage-container");
  const bytes = Buffer.alloc(length);
  let total = 0;
  while (total < length) {
    const count = readSync(descriptor, bytes, total, length - total, offset + total);
    if (count < 1) reject("footage-container");
    total += count;
  }
  return bytes;
}

function mp4BoxAt(descriptor, offset, limit) {
  const header = readAt(descriptor, offset, 8, limit);
  const type = header.toString("ascii", 4, 8);
  if (!/^[\x20-\x7e]{4}$/.test(type)) reject("footage-container");
  let byteSize = header.readUInt32BE(0);
  let headerSize = 8;
  if (byteSize === 1) {
    const largeSize = readAt(descriptor, offset + 8, 8, limit).readBigUInt64BE(0);
    if (largeSize > BigInt(Number.MAX_SAFE_INTEGER)) reject("footage-container");
    byteSize = Number(largeSize);
    headerSize = 16;
  } else if (byteSize === 0) {
    byteSize = limit - offset;
  }
  if (byteSize < headerSize || offset + byteSize > limit) reject("footage-container");
  return { type, dataStart: offset + headerSize, end: offset + byteSize };
}

function scanMp4Boxes(descriptor, start, end, callback) {
  let offset = start;
  for (let count = 0; offset < end && count < 100_000; count += 1) {
    const box = mp4BoxAt(descriptor, offset, end);
    callback(box);
    if (box.end <= offset) reject("footage-container");
    offset = box.end;
  }
  if (offset !== end) reject("footage-container");
}

function mp4MovieDuration(descriptor, fileSize) {
  let ftyp = false;
  let mdat = false;
  let durationSeconds = null;
  let track = false;
  scanMp4Boxes(descriptor, 0, fileSize, (box) => {
    if (box.type === "ftyp") {
      const payload = readAt(descriptor, box.dataStart, 8, box.end);
      if (!/^[\x20-\x7e]{4}$/.test(payload.toString("ascii", 0, 4))) reject("footage-container");
      ftyp = true;
    } else if (box.type === "mdat") {
      if (box.end <= box.dataStart) reject("footage-container");
      mdat = true;
    } else if (box.type === "moov") {
      scanMp4Boxes(descriptor, box.dataStart, box.end, (child) => {
        if (child.type === "trak") track = true;
        if (child.type !== "mvhd") return;
        const bytes = readAt(descriptor, child.dataStart, Math.min(32, child.end - child.dataStart), child.end);
        let timescale;
        let duration;
        if (bytes[0] === 0 && bytes.length >= 20) {
          timescale = bytes.readUInt32BE(12);
          duration = BigInt(bytes.readUInt32BE(16));
        } else if (bytes[0] === 1 && bytes.length >= 32) {
          timescale = bytes.readUInt32BE(20);
          duration = bytes.readBigUInt64BE(24);
        } else {
          reject("footage-container");
        }
        if (!timescale || duration < 1n || duration > BigInt(Number.MAX_SAFE_INTEGER)) reject("footage-duration");
        durationSeconds = Number(duration) / timescale;
      });
    }
  });
  if (!ftyp || !mdat || !track || durationSeconds === null) reject("footage-container");
  return durationSeconds;
}

function ebmlVintAt(descriptor, offset, limit, identifier = false) {
  const first = readAt(descriptor, offset, 1, limit)[0];
  let width = 1;
  let marker = 0x80;
  while (width <= (identifier ? 4 : 8) && !(first & marker)) {
    width += 1;
    marker >>= 1;
  }
  if (width > (identifier ? 4 : 8)) reject("footage-container");
  const bytes = readAt(descriptor, offset, width, limit);
  let value = BigInt(identifier ? bytes[0] : bytes[0] & (marker - 1));
  for (let index = 1; index < bytes.length; index += 1) value = (value << 8n) | BigInt(bytes[index]);
  if (!identifier && value === (1n << BigInt(7 * width)) - 1n) return { value: null, next: offset + width };
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) reject("footage-container");
  return { value: Number(value), next: offset + width };
}

function ebmlElementAt(descriptor, offset, limit) {
  const id = ebmlVintAt(descriptor, offset, limit, true);
  const size = ebmlVintAt(descriptor, id.next, limit);
  const dataStart = size.next;
  const end = size.value === null ? limit : dataStart + size.value;
  if (end < dataStart || end > limit) reject("footage-container");
  return { id: id.value, dataStart, end, unknownSize: size.value === null };
}

function scanEbmlElements(descriptor, start, end, callback, maximum = 100_000) {
  let offset = start;
  for (let count = 0; offset < end && count < maximum; count += 1) {
    const element = ebmlElementAt(descriptor, offset, end);
    callback(element);
    if (element.end <= offset) reject("footage-container");
    offset = element.end;
  }
  if (offset !== end) reject("footage-container");
}

function ebmlUnsigned(descriptor, element) {
  const length = element.end - element.dataStart;
  if (length < 1 || length > 8) reject("footage-container");
  const bytes = readAt(descriptor, element.dataStart, length, element.end);
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) reject("footage-container");
  return Number(value);
}

function webmDuration(descriptor, fileSize) {
  let header = null;
  let segment = null;
  scanEbmlElements(descriptor, 0, fileSize, (element) => {
    if (element.id === 0x1a45dfa3) header = element;
    if (element.id === 0x18538067) segment = element;
  }, 32);
  if (!header || !segment) reject("footage-container");
  let docType = null;
  scanEbmlElements(descriptor, header.dataStart, header.end, (element) => {
    if (element.id === 0x4282) {
      const length = element.end - element.dataStart;
      if (length < 1 || length > 16) reject("footage-container");
      docType = readAt(descriptor, element.dataStart, length, element.end).toString("ascii");
    }
  }, 32);
  if (docType !== "webm") reject("footage-container");

  let durationSeconds = null;
  let validTrack = false;
  let mediaBlock = false;
  scanEbmlElements(descriptor, segment.dataStart, segment.end, (element) => {
    if (element.id === 0x1549a966) {
      let timecodeScale = 1_000_000;
      let duration = null;
      scanEbmlElements(descriptor, element.dataStart, element.end, (child) => {
        if (child.id === 0x2ad7b1) timecodeScale = ebmlUnsigned(descriptor, child);
        if (child.id === 0x4489) {
          const length = child.end - child.dataStart;
          const bytes = readAt(descriptor, child.dataStart, length, child.end);
          if (length === 4) duration = bytes.readFloatBE(0);
          else if (length === 8) duration = bytes.readDoubleBE(0);
          else reject("footage-container");
        }
      }, 128);
      if (!Number.isFinite(duration) || duration <= 0 || !timecodeScale) reject("footage-duration");
      durationSeconds = duration * timecodeScale / 1_000_000_000;
    } else if (element.id === 0x1654ae6b) {
      scanEbmlElements(descriptor, element.dataStart, element.end, (entry) => {
        if (entry.id !== 0xae) return;
        let trackType = null;
        let codec = null;
        scanEbmlElements(descriptor, entry.dataStart, entry.end, (child) => {
          if (child.id === 0x83) trackType = ebmlUnsigned(descriptor, child);
          if (child.id === 0x86) {
            const length = child.end - child.dataStart;
            if (length < 1 || length > 80) reject("footage-container");
            codec = readAt(descriptor, child.dataStart, length, child.end).toString("ascii");
          }
        }, 128);
        if ((trackType === 1 || trackType === 2) && /^[AV]_[A-Z0-9_/-]{2,79}$/.test(codec || "")) validTrack = true;
      }, 128);
    } else if (element.id === 0x1f43b675) {
      scanEbmlElements(descriptor, element.dataStart, element.end, (child) => {
        if (child.id === 0xa3 && child.end - child.dataStart >= 5) mediaBlock = true;
        if (child.id === 0xa0) {
          scanEbmlElements(descriptor, child.dataStart, child.end, (block) => {
            if (block.id === 0xa1 && block.end - block.dataStart >= 5) mediaBlock = true;
          }, 128);
        }
      }, 10_000);
    }
  });
  if (durationSeconds === null || !validTrack || !mediaBlock) reject("footage-container");
  return durationSeconds;
}

function validateFootageContainer(path, fact) {
  if (fact.byteSize < 64) reject("footage-container");
  let descriptor;
  let durationSeconds;
  try {
    descriptor = openSync(path, "r");
    const extension = extname(path).toLowerCase();
    if (extension === ".webm") durationSeconds = webmDuration(descriptor, fact.byteSize);
    else if (extension === ".mp4") durationSeconds = mp4MovieDuration(descriptor, fact.byteSize);
    else reject("footage-container");
  } catch (error) {
    if (error instanceof Error && /^[a-z0-9-]+$/.test(error.message)) throw error;
    reject("footage-container");
  } finally {
    if (descriptor !== undefined) try { closeSync(descriptor); } catch {}
  }
  if (!Number.isFinite(durationSeconds) || durationSeconds < MIN_FOOTAGE_DURATION_SECONDS || durationSeconds > 24 * 60 * 60) reject("footage-duration");
  return durationSeconds;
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
    const actualTrace = traceProofFact(proofInputs.tracePath, result.artifactSha256, result.artifactRevision, startedAt, endedAt);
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
      const durationSeconds = validateFootageContainer(proofPath, actualFootage);
      if (!Array.isArray(reference.timestamps) || reference.timestamps.length < 1 || reference.timestamps.length > 40) reject("footage-timestamps");
      for (const timestampValue of reference.timestamps) {
        const timestamp = record(timestampValue, "footage-timestamp");
        exact(timestamp, TIMESTAMP_KEYS, "footage-timestamp-fields");
        text(timestamp.label, LABEL, "footage-label");
        const startSeconds = integer(timestamp.startSeconds, 0, "footage-start");
        const endSeconds = integer(timestamp.endSeconds, 1, "footage-end");
        if (endSeconds <= startSeconds || endSeconds > durationSeconds + FOOTAGE_DURATION_TOLERANCE_SECONDS) reject("footage-range");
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
