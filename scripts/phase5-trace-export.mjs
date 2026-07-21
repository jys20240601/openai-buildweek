import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const SCHEMA_VERSION = "wedig.phase5.trace.v1";
const FAILURE_CODES = new Set([
  "ARGUMENT",
  "BROKEN_LINK",
  "EMPTY_TRACE",
  "INTERRUPTED",
  "SCHEMA",
  "TERMINAL_MISSING",
  "UNSAFE_VALUE",
  "WRITE_FAILED",
]);
const UNSAFE_VALUE = /(?:bearer\s+|authorization|cookie|token|[a-z]:[\\/]|\\\\|\/(?:home|tmp|users)\/|prompt|private[_ -]?reasoning|resume[_ -]?thread|raw[_ -]?(?:log|error)|message[_ -]?body|review[_ -]?note|publication[_ -]?note)/i;

class TraceError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function fail(code) {
  throw new TraceError(code);
}

function requiredString(value, code = "BROKEN_LINK") {
  if (typeof value !== "string" || value.length === 0) fail(code);
  return value;
}

function optionalString(value) {
  if (value === null) return null;
  return requiredString(value);
}

function requiredInteger(value, code = "BROKEN_LINK") {
  if (!Number.isSafeInteger(value)) fail(code);
  return value;
}

function parseArguments(argv) {
  const accepted = new Set(["--database", "--output-root", "--room", "--publication-sequence"]);
  const values = new Map();
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];
    if (!accepted.has(key) || typeof value !== "string" || values.has(key)) fail("ARGUMENT");
    values.set(key, value);
  }
  if (values.size !== accepted.size) fail("ARGUMENT");
  const publicationSequence = Number(values.get("--publication-sequence"));
  if (!Number.isSafeInteger(publicationSequence) || publicationSequence < 1) fail("ARGUMENT");
  return {
    databasePath: path.resolve(requiredString(values.get("--database"), "ARGUMENT")),
    outputRoot: path.resolve(requiredString(values.get("--output-root"), "ARGUMENT")),
    roomId: requiredString(values.get("--room"), "ARGUMENT"),
    publicationSequence,
  };
}

function rows(database, sql, ...parameters) {
  return database.prepare(sql).all(...parameters);
}

function one(database, sql, parameters, missingCode = "BROKEN_LINK") {
  const found = rows(database, sql, ...parameters);
  if (found.length !== 1) fail(missingCode);
  return found[0];
}

function canonical(rowsToSort, compare) {
  return [...rowsToSort].sort(compare);
}

function compareText(left, right) {
  return String(left).localeCompare(String(right), "en");
}

function assignAliases(kind, sourceRows, idOf) {
  const aliases = new Map();
  sourceRows.forEach((row, index) => {
    const sourceId = requiredString(idOf(row));
    if (aliases.has(sourceId)) fail("BROKEN_LINK");
    aliases.set(sourceId, `${kind}-${String(index + 1).padStart(3, "0")}`);
  });
  return aliases;
}

function aliasOf(aliases, sourceId) {
  const alias = aliases.get(requiredString(sourceId));
  if (!alias) fail("BROKEN_LINK");
  return alias;
}

function nullableAlias(aliases, sourceId) {
  return sourceId === null ? null : aliasOf(aliases, sourceId);
}

function receiptForCommand(receiptByCommand, commandId, sequence) {
  const receipt = receiptByCommand.get(requiredString(commandId));
  if (!receipt) fail("BROKEN_LINK");
  const start = requiredInteger(receipt.event_start_sequence);
  const end = requiredInteger(receipt.event_end_sequence);
  if (sequence < start || sequence > end) fail("BROKEN_LINK");
  return receipt;
}

function collectSourceValues(...groups) {
  const sourceValues = new Set();
  for (const [rowsInGroup, keys] of groups) {
    for (const row of rowsInGroup) {
      for (const key of keys) {
        const value = row[key];
        if (typeof value === "string" && value.length > 0) sourceValues.add(value);
      }
    }
  }
  return sourceValues;
}

function buildTrace(database, roomId, publicationSequence) {
  const publication = one(
    database,
    `SELECT id,artifact_id,host_member_id,artifact_version,decision_version,decision,
      command_receipt_id,event_sequence,created_at
     FROM artifact_publication_decisions
     WHERE room_id=? AND event_sequence=?`,
    [roomId, publicationSequence],
    "TERMINAL_MISSING",
  );
  if (publication.decision !== "publish") fail("TERMINAL_MISSING");

  const artifact = one(
    database,
    `SELECT id,task_id,member_id,sha256,status,created_at,version,command_receipt_id,
      lineage_id,revision_number,producing_run_id
     FROM artifacts WHERE room_id=? AND id=?`,
    [roomId, publication.artifact_id],
  );
  const task = one(
    database,
    `SELECT id,assigned_member_id,created_by,command_receipt_id,workflow_status,version,
      created_at,updated_at
     FROM tasks WHERE room_id=? AND id=?`,
    [roomId, artifact.task_id],
  );
  const run = one(
    database,
    `SELECT id,member_id,source_event_id,cause_event_id,task_id,state,version,created_at,
      completed_at
     FROM agent_runs WHERE room_id=? AND id=?`,
    [roomId, artifact.producing_run_id],
  );
  const reviewRows = rows(
    database,
    `SELECT id,artifact_id,reviewer_member_id,artifact_version,decision,independent,
      command_receipt_id,event_sequence,created_at
     FROM artifact_reviews
     WHERE room_id=? AND artifact_id=? AND artifact_version=? AND independent=1
       AND event_sequence IS NOT NULL AND event_sequence<=?
     ORDER BY event_sequence,id`,
    roomId,
    artifact.id,
    artifact.version,
    publicationSequence,
  );
  if (reviewRows.length === 0) fail("TERMINAL_MISSING");

  const allEvents = rows(
    database,
    `SELECT id,sequence,event_type,actor_member_id,target_type,target_id,cause_event_id,
      correlation_id,command_id,audit_event_id,created_at
     FROM room_events WHERE room_id=? AND sequence<=? ORDER BY sequence,id`,
    roomId,
    publicationSequence,
  );
  const eventById = new Map(allEvents.map((event) => [requiredString(event.id), event]));
  const terminalEvent = allEvents.find(
    (event) =>
      event.sequence === publicationSequence &&
      event.target_type === "artifact" &&
      event.target_id === artifact.id &&
      event.event_type === "artifact.publication_decided",
  );
  if (!terminalEvent) fail("TERMINAL_MISSING");

  const selectedEventById = new Map();
  const includeEvent = (event) => selectedEventById.set(requiredString(event.id), event);
  for (const event of allEvents) {
    const isTask = event.event_type === "task.created" && event.target_type === "task" && event.target_id === task.id;
    const isRun = event.target_type === "agent-run" && event.target_id === run.id && requiredString(event.event_type).startsWith("agent.run.");
    const isArtifact = event.target_type === "artifact" && event.target_id === artifact.id && [
      "artifact.submitted",
      "artifact.revision_submitted",
    ].includes(event.event_type);
    if (isTask || isRun || isArtifact || event.id === run.source_event_id || event.id === run.cause_event_id) {
      includeEvent(event);
    }
  }
  for (const review of reviewRows) {
    const reviewEvent = allEvents.find(
      (event) =>
        event.sequence === review.event_sequence &&
        event.event_type === "artifact.review_recorded" &&
        event.target_type === "artifact" &&
        event.target_id === artifact.id,
    );
    if (!reviewEvent) fail("BROKEN_LINK");
    includeEvent(reviewEvent);
  }
  includeEvent(terminalEvent);
  const pendingCauses = [...selectedEventById.values()];
  for (let index = 0; index < pendingCauses.length; index += 1) {
    const causeId = optionalString(pendingCauses[index].cause_event_id);
    if (causeId === null || selectedEventById.has(causeId)) continue;
    const cause = eventById.get(causeId);
    if (!cause) fail("BROKEN_LINK");
    includeEvent(cause);
    pendingCauses.push(cause);
  }
  const chainEvents = canonical(
    [...selectedEventById.values()],
    (left, right) => requiredInteger(left.sequence) - requiredInteger(right.sequence) || compareText(left.id, right.id),
  );
  const seenEvents = new Set(chainEvents.map((event) => requiredString(event.id)));
  if (chainEvents.length === 0) fail("EMPTY_TRACE");
  for (const event of chainEvents) {
    const causeId = optionalString(event.cause_event_id);
    if (causeId === null) continue;
    const cause = selectedEventById.get(causeId);
    if (!cause || requiredInteger(cause.sequence) >= requiredInteger(event.sequence)) fail("BROKEN_LINK");
  }
  if (!chainEvents.some((event) => event.event_type === "task.created" && event.target_id === task.id)) fail("BROKEN_LINK");
  if (!chainEvents.some((event) => event.event_type === "agent.run.claimed" && event.target_id === run.id)) fail("BROKEN_LINK");
  if (!chainEvents.some((event) => event.event_type === "agent.run.transitioned" && event.target_id === run.id)) fail("BROKEN_LINK");
  if (!chainEvents.some((event) => event.event_type === "artifact.submitted" && event.target_id === artifact.id)) fail("BROKEN_LINK");
  if (!chainEvents.some((event) => event.event_type === "artifact.revision_submitted" && event.target_id === artifact.id)) fail("BROKEN_LINK");

  const referencedAuditIds = new Set(
    chainEvents.map((event) => event.audit_event_id).filter((value) => typeof value === "string"),
  );
  const auditRows = canonical(
    rows(
      database,
      `SELECT sequence,id,actor_member_id,capability,target_type,target_id,action,outcome,
        request_id,created_at
       FROM audit_events WHERE room_id=? ORDER BY sequence,id`,
      roomId,
    ).filter((audit) => referencedAuditIds.has(audit.id)),
    (left, right) => requiredInteger(left.sequence) - requiredInteger(right.sequence) || compareText(left.id, right.id),
  );
  if (auditRows.length !== referencedAuditIds.size) fail("BROKEN_LINK");
  const auditById = new Map(auditRows.map((audit) => [requiredString(audit.id), audit]));

  const receiptRows = rows(
    database,
    `SELECT id,capability,command_id,event_start_sequence,event_end_sequence,created_at
     FROM command_receipts WHERE scope_type='room' AND scope_id=?
     ORDER BY event_start_sequence,event_end_sequence,capability,id`,
    roomId,
  );
  const receiptById = new Map(receiptRows.map((receipt) => [requiredString(receipt.id), receipt]));
  const receiptByCommand = new Map();
  for (const receipt of receiptRows) {
    const commandId = requiredString(receipt.command_id);
    if (receiptByCommand.has(commandId)) fail("BROKEN_LINK");
    receiptByCommand.set(commandId, receipt);
  }
  const requiredReceipts = new Set();
  for (const receiptId of [
    task.command_receipt_id,
    artifact.command_receipt_id,
    publication.command_receipt_id,
    ...reviewRows.map((review) => review.command_receipt_id),
  ]) {
    const normalized = requiredString(receiptId);
    if (!receiptById.has(normalized)) fail("BROKEN_LINK");
    requiredReceipts.add(normalized);
  }
  const entityReceipt = (receiptId, sequence) => {
    const receipt = receiptById.get(requiredString(receiptId));
    if (!receipt) fail("BROKEN_LINK");
    const start = requiredInteger(receipt.event_start_sequence);
    const end = requiredInteger(receipt.event_end_sequence);
    if (sequence < start || sequence > end) fail("BROKEN_LINK");
    return receipt;
  };
  const eventReceiptById = new Map();
  for (const event of chainEvents) {
    const sequence = requiredInteger(event.sequence);
    const review = reviewRows.find((row) => row.event_sequence === sequence);
    let receipt;
    if (event.id === terminalEvent.id) receipt = entityReceipt(publication.command_receipt_id, sequence);
    else if (review) receipt = entityReceipt(review.command_receipt_id, sequence);
    else if (event.target_type === "artifact" && event.target_id === artifact.id) {
      receipt = entityReceipt(artifact.command_receipt_id, sequence);
    } else if (event.target_type === "task" && event.target_id === task.id) {
      receipt = entityReceipt(task.command_receipt_id, sequence);
    } else if (event.target_type === "agent-run" && event.target_id === run.id) {
      receipt = receiptForCommand(receiptByCommand, event.command_id, sequence);
    } else fail("BROKEN_LINK");
    eventReceiptById.set(requiredString(event.id), receipt);
    requiredReceipts.add(requiredString(receipt.id));
    if (event.audit_event_id !== null && !auditById.has(requiredString(event.audit_event_id))) {
      fail("BROKEN_LINK");
    }
  }
  const selectedReceipts = canonical(
    receiptRows.filter((receipt) => requiredReceipts.has(receipt.id)),
    (left, right) =>
      requiredInteger(left.event_start_sequence) - requiredInteger(right.event_start_sequence) ||
      requiredInteger(left.event_end_sequence) - requiredInteger(right.event_end_sequence) ||
      compareText(left.capability, right.capability) ||
      compareText(left.id, right.id),
  );

  if (run.task_id !== task.id || run.member_id !== artifact.member_id) fail("BROKEN_LINK");
  if (run.state !== "done" || typeof run.completed_at !== "string") fail("TERMINAL_MISSING");
  if (publication.artifact_version !== artifact.version) {
    fail("TERMINAL_MISSING");
  }
  if (!eventById.has(requiredString(run.source_event_id)) || !seenEvents.has(run.source_event_id)) {
    fail("BROKEN_LINK");
  }
  if (!eventById.has(requiredString(run.cause_event_id)) || !seenEvents.has(run.cause_event_id)) {
    fail("BROKEN_LINK");
  }
  if (!/^[a-f0-9]{64}$/i.test(requiredString(artifact.sha256))) fail("BROKEN_LINK");
  if (requiredInteger(artifact.revision_number) < 1 || requiredInteger(artifact.version) < 1) {
    fail("BROKEN_LINK");
  }
  for (const review of reviewRows) {
    if (review.artifact_id !== artifact.id || review.artifact_version !== artifact.version) fail("BROKEN_LINK");
    if (review.reviewer_member_id === artifact.member_id || review.independent !== 1) fail("BROKEN_LINK");
    const reviewEvent = chainEvents.find(
      (event) =>
        event.sequence === review.event_sequence &&
        event.target_type === "artifact" &&
        event.target_id === artifact.id &&
        event.event_type === "artifact.review_recorded",
    );
    if (!reviewEvent) fail("BROKEN_LINK");
  }

  const actorIds = new Set([
    task.assigned_member_id,
    task.created_by,
    run.member_id,
    artifact.member_id,
    publication.host_member_id,
    ...reviewRows.map((review) => review.reviewer_member_id),
    ...auditRows.map((audit) => audit.actor_member_id),
    ...chainEvents.map((event) => event.actor_member_id),
  ].map((value) => requiredString(value)));
  const actorRows = canonical(
    rows(database, "SELECT id,role FROM members WHERE room_id=?", roomId).filter((actor) => actorIds.has(actor.id)),
    (left, right) =>
      (left.role === "host" ? 0 : 1) - (right.role === "host" ? 0 : 1) || compareText(left.id, right.id),
  );
  if (actorRows.length !== actorIds.size) fail("BROKEN_LINK");
  const host = actorRows.find((actor) => actor.id === publication.host_member_id);
  if (!host || host.role !== "host") fail("BROKEN_LINK");

  const requestRows = canonical(
    auditRows.map((audit) => ({ id: audit.request_id, created_at: audit.created_at, sequence: audit.sequence })),
    (left, right) => requiredInteger(left.sequence) - requiredInteger(right.sequence) || compareText(left.id, right.id),
  );
  if (new Set(requestRows.map((request) => request.id)).size !== requestRows.length) fail("BROKEN_LINK");
  const correlationRows = canonical(
    [...new Set(chainEvents.map((event) => requiredString(event.correlation_id)))].map((id) => ({
      id,
      firstSequence: Math.min(
        ...chainEvents.filter((event) => event.correlation_id === id).map((event) => requiredInteger(event.sequence)),
      ),
    })),
    (left, right) => left.firstSequence - right.firstSequence || compareText(left.id, right.id),
  );
  const runRows = [run];
  const taskRows = [task];
  const lineageRows = [{ id: requiredString(artifact.lineage_id) }];
  const artifactRows = [artifact];
  const publicationRows = [publication];

  const actorAliases = assignAliases("actor", actorRows, (row) => row.id);
  const requestAliases = assignAliases("request", requestRows, (row) => row.id);
  const receiptAliases = assignAliases("receipt", selectedReceipts, (row) => row.id);
  const correlationAliases = assignAliases("correlation", correlationRows, (row) => row.id);
  const auditAliases = assignAliases("audit", auditRows, (row) => row.id);
  const eventAliases = assignAliases("event", chainEvents, (row) => row.id);
  const runAliases = assignAliases("run", runRows, (row) => row.id);
  const taskAliases = assignAliases("task", taskRows, (row) => row.id);
  const lineageAliases = assignAliases("lineage", lineageRows, (row) => row.id);
  const artifactAliases = assignAliases("artifact", artifactRows, (row) => row.id);
  const reviewAliases = assignAliases("review", reviewRows, (row) => row.id);
  const publicationAliases = assignAliases("publication", publicationRows, (row) => row.id);
  const targetAliases = new Map([
    ["task", taskAliases],
    ["agent-run", runAliases],
    ["artifact", artifactAliases],
  ]);
  const targetAlias = (targetType, targetId) => {
    const aliases = targetAliases.get(requiredString(targetType));
    if (!aliases) fail("BROKEN_LINK");
    return aliasOf(aliases, targetId);
  };

  const trace = {
    schemaVersion: SCHEMA_VERSION,
    window: {
      publicationSequence,
      firstSequence: requiredInteger(chainEvents[0].sequence),
      lastSequence: requiredInteger(terminalEvent.sequence),
      firstTimestamp: requiredString(chainEvents[0].created_at),
      lastTimestamp: requiredString(terminalEvent.created_at),
    },
    actors: actorRows.map((actor) => ({
      alias: aliasOf(actorAliases, actor.id),
      role: requiredString(actor.role),
    })),
    requests: requestRows.map((request) => ({
      alias: aliasOf(requestAliases, request.id),
      timestamp: requiredString(request.created_at),
    })),
    receipts: selectedReceipts.map((receipt) => ({
      alias: aliasOf(receiptAliases, receipt.id),
      capability: requiredString(receipt.capability),
      firstSequence: requiredInteger(receipt.event_start_sequence),
      lastSequence: requiredInteger(receipt.event_end_sequence),
      timestamp: requiredString(receipt.created_at),
    })),
    correlations: correlationRows.map((correlation) => ({
      alias: aliasOf(correlationAliases, correlation.id),
    })),
    audits: auditRows.map((audit) => ({
      alias: aliasOf(auditAliases, audit.id),
      request: aliasOf(requestAliases, audit.request_id),
      actor: aliasOf(actorAliases, audit.actor_member_id),
      action: requiredString(audit.action),
      targetType: requiredString(audit.target_type),
      target: targetAlias(audit.target_type, audit.target_id),
      outcome: requiredString(audit.outcome),
      sequence: requiredInteger(audit.sequence),
      timestamp: requiredString(audit.created_at),
    })),
    events: chainEvents.map((event) => {
      const receipt = eventReceiptById.get(requiredString(event.id));
      if (!receipt) fail("BROKEN_LINK");
      return {
        alias: aliasOf(eventAliases, event.id),
        type: requiredString(event.event_type),
        sequence: requiredInteger(event.sequence),
        timestamp: requiredString(event.created_at),
        actor: aliasOf(actorAliases, event.actor_member_id),
        targetType: requiredString(event.target_type),
        target: targetAlias(event.target_type, event.target_id),
        cause: nullableAlias(eventAliases, event.cause_event_id),
        correlation: aliasOf(correlationAliases, event.correlation_id),
        receipt: aliasOf(receiptAliases, receipt.id),
        audit: nullableAlias(auditAliases, event.audit_event_id),
      };
    }),
    runs: runRows.map((currentRun) => ({
      alias: aliasOf(runAliases, currentRun.id),
      actor: aliasOf(actorAliases, currentRun.member_id),
      task: aliasOf(taskAliases, currentRun.task_id),
      trigger: aliasOf(eventAliases, currentRun.source_event_id),
      cause: aliasOf(eventAliases, currentRun.cause_event_id),
      state: requiredString(currentRun.state),
      version: requiredInteger(currentRun.version),
      timestamp: requiredString(currentRun.created_at),
      outcomeTimestamp: requiredString(currentRun.completed_at),
    })),
    tasks: taskRows.map((currentTask) => ({
      alias: aliasOf(taskAliases, currentTask.id),
      assignee: aliasOf(actorAliases, currentTask.assigned_member_id),
      creator: aliasOf(actorAliases, currentTask.created_by),
      receipt: aliasOf(receiptAliases, currentTask.command_receipt_id),
      state: requiredString(currentTask.workflow_status),
      version: requiredInteger(currentTask.version),
      timestamp: requiredString(currentTask.updated_at),
    })),
    lineages: lineageRows.map((lineage) => ({
      alias: aliasOf(lineageAliases, lineage.id),
    })),
    artifacts: artifactRows.map((currentArtifact) => ({
      alias: aliasOf(artifactAliases, currentArtifact.id),
      producer: aliasOf(actorAliases, currentArtifact.member_id),
      task: aliasOf(taskAliases, currentArtifact.task_id),
      run: aliasOf(runAliases, currentArtifact.producing_run_id),
      lineage: aliasOf(lineageAliases, currentArtifact.lineage_id),
      receipt: aliasOf(receiptAliases, currentArtifact.command_receipt_id),
      revision: requiredInteger(currentArtifact.revision_number),
      version: requiredInteger(currentArtifact.version),
      state: requiredString(currentArtifact.status),
      checksum: requiredString(currentArtifact.sha256),
      timestamp: requiredString(currentArtifact.created_at),
    })),
    reviews: reviewRows.map((review) => ({
      alias: aliasOf(reviewAliases, review.id),
      artifact: aliasOf(artifactAliases, review.artifact_id),
      reviewer: aliasOf(actorAliases, review.reviewer_member_id),
      producer: aliasOf(actorAliases, artifact.member_id),
      receipt: aliasOf(receiptAliases, review.command_receipt_id),
      decision: requiredString(review.decision),
      version: requiredInteger(review.artifact_version),
      sequence: requiredInteger(review.event_sequence),
      timestamp: requiredString(review.created_at),
    })),
    publications: publicationRows.map((decision) => ({
      alias: aliasOf(publicationAliases, decision.id),
      artifact: aliasOf(artifactAliases, decision.artifact_id),
      host: aliasOf(actorAliases, decision.host_member_id),
      receipt: aliasOf(receiptAliases, decision.command_receipt_id),
      decision: requiredString(decision.decision),
      version: requiredInteger(decision.decision_version),
      sequence: requiredInteger(decision.event_sequence),
      timestamp: requiredString(decision.created_at),
    })),
    outcome: {
      state: "published",
      artifact: aliasOf(artifactAliases, artifact.id),
      publication: aliasOf(publicationAliases, publication.id),
      checksum: requiredString(artifact.sha256),
      sequence: requiredInteger(publication.event_sequence),
      timestamp: requiredString(publication.created_at),
    },
  };

  const sourceValues = collectSourceValues(
    [actorRows, ["id"]],
    [requestRows, ["id"]],
    [selectedReceipts, ["id", "command_id"]],
    [correlationRows, ["id"]],
    [auditRows, ["id", "actor_member_id", "target_id", "request_id"]],
    [chainEvents, ["id", "actor_member_id", "target_id", "cause_event_id", "correlation_id", "command_id", "audit_event_id"]],
    [runRows, ["id", "member_id", "source_event_id", "cause_event_id", "task_id"]],
    [taskRows, ["id", "assigned_member_id", "created_by", "command_receipt_id"]],
    [lineageRows, ["id"]],
    [artifactRows, ["id", "task_id", "member_id", "command_receipt_id", "lineage_id", "producing_run_id"]],
    [reviewRows, ["id", "artifact_id", "reviewer_member_id", "command_receipt_id"]],
    [publicationRows, ["id", "artifact_id", "host_member_id", "command_receipt_id"]],
  );
  sourceValues.add(roomId);
  return { trace, sourceValues };
}

function assertKeys(value, keys) {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail("SCHEMA");
  if (JSON.stringify(Object.keys(value)) !== JSON.stringify(keys)) fail("SCHEMA");
}

function assertArrayShape(rowsInArray, keys) {
  if (!Array.isArray(rowsInArray) || rowsInArray.length === 0) fail("SCHEMA");
  for (const row of rowsInArray) assertKeys(row, keys);
}

function validateSchema(trace) {
  assertKeys(trace, [
    "schemaVersion",
    "window",
    "actors",
    "requests",
    "receipts",
    "correlations",
    "audits",
    "events",
    "runs",
    "tasks",
    "lineages",
    "artifacts",
    "reviews",
    "publications",
    "outcome",
  ]);
  if (trace.schemaVersion !== SCHEMA_VERSION) fail("SCHEMA");
  assertKeys(trace.window, ["publicationSequence", "firstSequence", "lastSequence", "firstTimestamp", "lastTimestamp"]);
  assertArrayShape(trace.actors, ["alias", "role"]);
  assertArrayShape(trace.requests, ["alias", "timestamp"]);
  assertArrayShape(trace.receipts, ["alias", "capability", "firstSequence", "lastSequence", "timestamp"]);
  assertArrayShape(trace.correlations, ["alias"]);
  assertArrayShape(trace.audits, ["alias", "request", "actor", "action", "targetType", "target", "outcome", "sequence", "timestamp"]);
  assertArrayShape(trace.events, ["alias", "type", "sequence", "timestamp", "actor", "targetType", "target", "cause", "correlation", "receipt", "audit"]);
  assertArrayShape(trace.runs, ["alias", "actor", "task", "trigger", "cause", "state", "version", "timestamp", "outcomeTimestamp"]);
  assertArrayShape(trace.tasks, ["alias", "assignee", "creator", "receipt", "state", "version", "timestamp"]);
  assertArrayShape(trace.lineages, ["alias"]);
  assertArrayShape(trace.artifacts, ["alias", "producer", "task", "run", "lineage", "receipt", "revision", "version", "state", "checksum", "timestamp"]);
  assertArrayShape(trace.reviews, ["alias", "artifact", "reviewer", "producer", "receipt", "decision", "version", "sequence", "timestamp"]);
  assertArrayShape(trace.publications, ["alias", "artifact", "host", "receipt", "decision", "version", "sequence", "timestamp"]);
  assertKeys(trace.outcome, ["state", "artifact", "publication", "checksum", "sequence", "timestamp"]);
}

function markdownFor(trace) {
  const lines = [
    "# Phase 5 causal trace",
    "",
    "## Events",
    "",
    "| Sequence | Type | Timestamp |",
    "|---:|---|---|",
    ...trace.events.map((event) => `| ${event.sequence} | ${event.type} | ${event.timestamp} |`),
    "",
    "## Audits",
    "",
    "| Sequence | Action | Outcome | Timestamp |",
    "|---:|---|---|---|",
    ...trace.audits.map((audit) => `| ${audit.sequence} | ${audit.action} | ${audit.outcome} | ${audit.timestamp} |`),
    "",
    "## States",
    "",
    "| State | Version | Timestamp |",
    "|---|---:|---|",
    ...trace.runs.map((run) => `| ${run.state} | ${run.version} | ${run.outcomeTimestamp} |`),
    ...trace.tasks.map((task) => `| ${task.state} | ${task.version} | ${task.timestamp} |`),
    ...trace.artifacts.map((artifact) => `| ${artifact.state} | ${artifact.version} | ${artifact.timestamp} |`),
    ...trace.reviews.map((review) => `| ${review.decision} | ${review.version} | ${review.timestamp} |`),
    ...trace.publications.map((publication) => `| ${publication.decision} | ${publication.version} | ${publication.timestamp} |`),
    "",
    "## Outcome",
    "",
    "| State | Sequence | Timestamp | Checksum |",
    "|---|---:|---|---|",
    `| ${trace.outcome.state} | ${trace.outcome.sequence} | ${trace.outcome.timestamp} | ${trace.outcome.checksum} |`,
    "",
  ];
  return lines.join("\n");
}

function scalarValues(value, into = []) {
  if (Array.isArray(value)) {
    for (const item of value) scalarValues(item, into);
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value)) scalarValues(item, into);
  } else {
    into.push(value);
  }
  return into;
}

function validateDisclosure(trace, jsonBytes, markdownBytes, sourceValues) {
  const combined = `${jsonBytes}\n${markdownBytes}`;
  if (UNSAFE_VALUE.test(combined)) fail("UNSAFE_VALUE");
  const emittedScalars = new Set(scalarValues(trace).filter((value) => typeof value === "string"));
  for (const sourceValue of sourceValues) {
    if (emittedScalars.has(sourceValue)) fail("UNSAFE_VALUE");
    if (sourceValue.length >= 8 && combined.includes(sourceValue)) fail("UNSAFE_VALUE");
  }
}

function writeDurable(filePath, bytes) {
  let descriptor;
  try {
    descriptor = openSync(filePath, "wx", 0o600);
    writeFileSync(descriptor, bytes, "utf8");
    fsyncSync(descriptor);
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

function syncDirectory(directoryPath) {
  let descriptor;
  try {
    descriptor = openSync(directoryPath, "r");
    fsyncSync(descriptor);
  } catch {
    // Windows may reject directory handles; both contained evidence files were already fsynced.
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

function acquirePromotionLock(traceRoot) {
  const lockPath = path.join(traceRoot, "promotion-lock.sqlite");
  if (path.dirname(lockPath) !== traceRoot) fail("WRITE_FAILED");
  let lockDatabase;
  try {
    lockDatabase = new DatabaseSync(lockPath);
    lockDatabase.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
    return () => {
      try {
        lockDatabase.exec("COMMIT");
      } finally {
        lockDatabase.close();
      }
    };
  } catch {
    try {
      lockDatabase?.close();
    } catch {
      // The lock database never carries evidence and closes best-effort on acquisition failure.
    }
    fail("WRITE_FAILED");
  }
}

function faultAt(boundary) {
  if (process.env.PHASE5_TRACE_FAULT === boundary) fail("INTERRUPTED");
}

async function promotePair(outputRoot, jsonBytes, markdownBytes, validate) {
  const traceRoot = path.join(outputRoot, "trace");
  const generationRoot = path.join(traceRoot, "generations");
  mkdirSync(generationRoot, { recursive: true });
  const releaseLock = acquirePromotionLock(traceRoot);
  const nonce = randomUUID();
  const digest = createHash("sha256").update(jsonBytes).update("\0").update(markdownBytes).digest("hex");
  const generationName = `generation-${digest}`;
  const generationPath = path.join(generationRoot, generationName);
  const stagePath = path.join(traceRoot, `.generation-${nonce}.tmp`);
  const pointerPath = path.join(traceRoot, "current.json");
  const pointerStagePath = path.join(traceRoot, `.current-${nonce}.tmp`);
  const pointerBytes = `${JSON.stringify({ generation: generationName })}\n`;
  if (
    path.dirname(stagePath) !== traceRoot ||
    path.dirname(pointerStagePath) !== traceRoot ||
    path.dirname(generationPath) !== generationRoot
  ) fail("WRITE_FAILED");
  try {
    const delay = Number(process.env.PHASE5_TRACE_DELAY_MS ?? "0");
    if (Number.isFinite(delay) && delay > 0 && delay <= 1000) {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }

    if (!existsSync(generationPath)) {
      mkdirSync(stagePath, { recursive: false });
      writeDurable(path.join(stagePath, "trace.json"), jsonBytes);
      writeDurable(path.join(stagePath, "trace.md"), markdownBytes);
      const stagedJson = readFileSync(path.join(stagePath, "trace.json"), "utf8");
      const stagedMarkdown = readFileSync(path.join(stagePath, "trace.md"), "utf8");
      if (stagedJson !== jsonBytes || stagedMarkdown !== markdownBytes) fail("WRITE_FAILED");
      validate(stagedJson, stagedMarkdown);
      syncDirectory(stagePath);
      renameSync(stagePath, generationPath);
      syncDirectory(generationRoot);
    } else {
      const existingJson = readFileSync(path.join(generationPath, "trace.json"), "utf8");
      const existingMarkdown = readFileSync(path.join(generationPath, "trace.md"), "utf8");
      if (existingJson !== jsonBytes || existingMarkdown !== markdownBytes) fail("WRITE_FAILED");
      validate(existingJson, existingMarkdown);
    }
    faultAt("after-generation");

    writeDurable(pointerStagePath, pointerBytes);
    if (readFileSync(pointerStagePath, "utf8") !== pointerBytes) fail("WRITE_FAILED");
    faultAt("after-pointer-stage");
    renameSync(pointerStagePath, pointerPath);
    syncDirectory(traceRoot);
    faultAt("after-pointer-swap");
  } catch (cause) {
    if (cause instanceof TraceError) throw cause;
    fail("WRITE_FAILED");
  } finally {
    if (existsSync(stagePath)) rmSync(stagePath, { recursive: true, force: false });
    if (existsSync(pointerStagePath)) rmSync(pointerStagePath, { force: false });
    releaseLock();
  }
}

async function main() {
  const { databasePath, outputRoot, roomId, publicationSequence } = parseArguments(process.argv.slice(2));
  let database;
  try {
    database = new DatabaseSync(databasePath, { readOnly: true });
    database.exec("PRAGMA query_only=ON");
    const { trace, sourceValues } = buildTrace(database, roomId, publicationSequence);
    validateSchema(trace);
    const jsonBytes = `${JSON.stringify(trace, null, 2)}\n`;
    const markdownBytes = markdownFor(trace);
    validateDisclosure(trace, jsonBytes, markdownBytes, sourceValues);
    await promotePair(outputRoot, jsonBytes, markdownBytes, (stagedJson, stagedMarkdown) => {
      const parsed = JSON.parse(stagedJson);
      validateSchema(parsed);
      validateDisclosure(parsed, stagedJson, stagedMarkdown, sourceValues);
    });
    process.stdout.write('{"status":"ok","output":"trace"}\n');
  } finally {
    database?.close();
  }
}

try {
  await main();
} catch (cause) {
  const code = cause instanceof TraceError && FAILURE_CODES.has(cause.code) ? cause.code : "WRITE_FAILED";
  process.stderr.write(`TRACE_EXPORT_FAILED:${code}\n`);
  process.exitCode = 1;
}
