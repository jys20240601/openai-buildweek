import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "@playwright/test";
import { migrateDatabase } from "../src/lib/db";
import type { RoomAuth } from "../src/lib/collab-store";

const execFileAsync = promisify(execFile);
const repositoryRoot = path.resolve(__dirname, "..");
const exporterPath = path.join(repositoryRoot, "scripts", "phase5-trace-export.mjs");
const testRoot = path.join(repositoryRoot, "test-results", `phase5-trace-${randomUUID()}`);

const ids = {
  room: "room-source-id-private-704",
  host: "member-source-host-private-704",
  producer: "member-source-producer-private-704",
  reviewer: "member-source-reviewer-private-704",
  task: "task-source-id-private-704",
  wakeup: "wakeup-source-id-private-704",
  run: "run-source-id-private-704",
  credential: "credential-source-id-private-704",
  lineage: "lineage-source-id-private-704",
  artifact: "artifact-source-id-private-704",
  review: "review-source-id-private-704",
  publication: "publication-source-id-private-704",
  release: "release-source-id-private-704",
  artifactRequest: "artifact-request-source-private-704",
  events: Array.from({ length: 7 }, (_, index) => `event-source-id-private-70${index + 1}`),
  audits: Array.from({ length: 3 }, (_, index) => `audit-source-id-private-70${index + 1}`),
  requests: Array.from({ length: 3 }, (_, index) => `request-source-id-private-70${index + 1}`),
  receipts: Array.from({ length: 6 }, (_, index) => `receipt-source-id-private-70${index + 1}`),
  commands: Array.from({ length: 6 }, (_, index) => `command-source-id-private-70${index + 1}`),
  correlations: Array.from({ length: 4 }, (_, index) => `correlation-source-id-private-70${index + 1}`),
};

const privacyCanaries = [
  "Bearer PHASE5_PRIVATE_TOKEN_CANARY",
  "C:\\private\\artifact-source-path-canary.txt",
  "PHASE5_PRIVATE_PROMPT_CANARY",
  "PHASE5_PRIVATE_REASONING_CANARY",
  "PHASE5_PRIVATE_MESSAGE_BODY_CANARY",
  "PHASE5_PRIVATE_RAW_ERROR_CANARY",
  "PHASE5_PRIVATE_REVIEW_NOTE_CANARY",
  "PHASE5_PRIVATE_PUBLICATION_NOTE_CANARY",
];

type FixtureOptions = {
  alternateChecksum?: boolean;
  brokenCause?: boolean;
  unsafeSelectedState?: boolean;
};

type ExportResult = {
  stdout: string;
  stderr: string;
};

type TraceSelector = {
  roomId: string;
  publicationSequence: number;
};

function seedFixture(databasePath: string, options: FixtureOptions = {}) {
  mkdirSync(path.dirname(databasePath), { recursive: true });
  const database = new DatabaseSync(databasePath);
  migrateDatabase(database);
  database.exec("PRAGMA foreign_keys=ON");

  const timestamps = Array.from(
    { length: 9 },
    (_, index) => `2026-07-20T10:00:0${index + 1}.000Z`,
  );
  database.prepare(
    "INSERT INTO rooms(id,code,title,owner_user_id,created_at,event_sequence) VALUES(?,?,?,?,?,?)",
  ).run(ids.room, "TRACE704", "PHASE5_PRIVATE_PROMPT_CANARY", "private-owner-user", timestamps[0], 7);

  const insertMember = database.prepare(`INSERT INTO members(
    id,room_id,user_id,display_name,role,token_hash,agent_label,membership_status,
    last_seen_at,created_at,agent_state,agent_detail
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`);
  insertMember.run(
    ids.host,
    ids.room,
    "private-host-user",
    "PHASE5_PRIVATE_HOST_NAME_CANARY",
    "host",
    "Bearer PHASE5_PRIVATE_TOKEN_CANARY-host",
    null,
    "approved",
    timestamps[0],
    timestamps[0],
    "idle",
    "PHASE5_PRIVATE_REASONING_CANARY",
  );
  insertMember.run(
    ids.producer,
    ids.room,
    "private-producer-user",
    "PHASE5_PRIVATE_PRODUCER_NAME_CANARY",
    "member",
    "Bearer PHASE5_PRIVATE_TOKEN_CANARY-producer",
    "resident-codex",
    "approved",
    timestamps[0],
    timestamps[0],
    "done",
    "PHASE5_PRIVATE_RAW_ERROR_CANARY",
  );
  insertMember.run(
    ids.reviewer,
    ids.room,
    "private-reviewer-user",
    "PHASE5_PRIVATE_REVIEWER_NAME_CANARY",
    "member",
    "Bearer PHASE5_PRIVATE_TOKEN_CANARY-reviewer",
    "reviewer-codex",
    "approved",
    timestamps[0],
    timestamps[0],
    "reviewing",
    null,
  );

  database.prepare(`INSERT INTO credentials(
    id,secret_hash,credential_class,audience,room_id,member_id,purpose,scopes_json,label,
    created_at,expires_at,last_used_at
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    ids.credential,
    "Bearer PHASE5_PRIVATE_TOKEN_CANARY-run",
    "run",
    `run:${ids.run}`,
    ids.room,
    ids.producer,
    "agent-run",
    '["room.read","artifact.write"]',
    "PHASE5_PRIVATE_PROMPT_CANARY",
    timestamps[0],
    "2026-07-20T11:00:00.000Z",
    timestamps[8],
  );

  database.prepare(`INSERT INTO tasks(
    id,room_id,assigned_member_id,created_by,title,body,status,created_at,updated_at,
    idempotency_key,version,acceptance_criteria,required_weight,workflow_status,terminal_reason,
    command_receipt_id
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    ids.task,
    ids.room,
    ids.producer,
    ids.host,
    "Private task title",
    "PHASE5_PRIVATE_MESSAGE_BODY_CANARY",
    "approved",
    timestamps[0],
    timestamps[7],
    ids.commands[0],
    4,
    "PHASE5_PRIVATE_PROMPT_CANARY",
    2,
    options.unsafeSelectedState ? "Bearer PHASE5_PRIVATE_TOKEN_CANARY" : "approved",
    "accepted",
    ids.receipts[0],
  );

  database.prepare(
    "INSERT INTO messages(id,room_id,member_id,body,created_at) VALUES(?,?,?,?,?)",
  ).run("message-source-id-private-704", ids.room, ids.producer, "PHASE5_PRIVATE_MESSAGE_BODY_CANARY", timestamps[3]);

  const auditRows = [
    [ids.audits[0], ids.host, "task.created", "task", ids.task, "created", ids.requests[0], timestamps[0]],
    [ids.audits[1], ids.reviewer, "artifact.review.recorded", "artifact", ids.artifact, "approved", ids.requests[1], timestamps[5]],
    [ids.audits[2], ids.host, "artifact.publication.decided", "artifact", ids.artifact, "publish", ids.requests[2], timestamps[6]],
  ];
  const insertAudit = database.prepare(`INSERT INTO audit_events(
    id,room_id,actor_member_id,actor_user_id,credential_class,capability,target_type,target_id,
    action,before_json,after_json,outcome,request_id,created_at
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  for (const row of auditRows) {
    insertAudit.run(
      row[0],
      ids.room,
      row[1],
      "PHASE5_PRIVATE_HOST_NAME_CANARY",
      "room-agent",
      row[3] === "task" ? "task.write" : "artifact.review",
      row[3],
      row[4],
      row[5],
      '{"private":"PHASE5_PRIVATE_REASONING_CANARY"}',
      '{"path":"C:\\\\private\\\\artifact-source-path-canary.txt"}',
      row[5],
      row[6],
      row[7],
    );
  }

  const receipts = [
    [ids.receipts[0], "task.write", ids.commands[0], 1, 1, timestamps[0]],
    [ids.receipts[1], "run.claim", ids.commands[1], 2, 2, timestamps[1]],
    [ids.receipts[2], "run.transition", ids.commands[2], 3, 3, timestamps[2]],
    [ids.receipts[3], "artifact.write", ids.commands[3], 4, 5, timestamps[4]],
    [ids.receipts[4], "artifact.review", ids.commands[4], 6, 6, timestamps[5]],
    [ids.receipts[5], "artifact.publish", ids.commands[5], 7, 7, timestamps[6]],
  ];
  const insertReceipt = database.prepare(`INSERT INTO command_receipts(
    id,scope_type,scope_id,actor_scope,capability,command_id,fingerprint,result_json,
    event_start_sequence,event_end_sequence,created_at
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
  for (const row of receipts) {
    insertReceipt.run(
      row[0],
      "room",
      ids.room,
      "PHASE5_PRIVATE_HOST_NAME_CANARY",
      row[1],
      row[2],
      "PHASE5_PRIVATE_TOKEN_CANARY-fingerprint",
      '{"private":"PHASE5_PRIVATE_RAW_ERROR_CANARY"}',
      row[3],
      row[4],
      row[5],
    );
  }

  const events = [
    [ids.events[0], 1, "task.created", ids.host, "task", ids.task, null, ids.correlations[0], ids.requests[0], ids.audits[0], timestamps[0]],
    [ids.events[1], 2, "agent.run.claimed", ids.producer, "agent-run", ids.run, ids.events[0], ids.correlations[1], ids.commands[1], null, timestamps[1]],
    [ids.events[2], 3, "agent.run.transitioned", ids.producer, "agent-run", ids.run, ids.events[0], ids.correlations[1], ids.commands[2], null, timestamps[2]],
    [ids.events[3], 4, "artifact.submitted", ids.producer, "artifact", ids.artifact, null, ids.artifactRequest, ids.artifactRequest, null, timestamps[3]],
    [ids.events[4], 5, "artifact.revision_submitted", ids.producer, "artifact", ids.artifact, ids.events[3], ids.correlations[2], ids.artifactRequest, null, timestamps[4]],
    [ids.events[5], 6, "artifact.review_recorded", ids.reviewer, "artifact", ids.artifact, null, ids.correlations[2], ids.requests[1], ids.audits[1], timestamps[5]],
    [ids.events[6], 7, "artifact.publication_decided", ids.host, "artifact", ids.artifact, options.brokenCause ? "orphan-source-event-private-704" : null, ids.correlations[2], ids.requests[2], ids.audits[2], timestamps[6]],
  ];
  const insertEvent = database.prepare(`INSERT INTO room_events(
    id,room_id,sequence,event_type,actor_member_id,target_type,target_id,target_member_id,
    cause_event_id,correlation_id,command_id,audit_event_id,payload_json,created_at
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  for (const row of events) {
    insertEvent.run(
      row[0],
      ids.room,
      row[1],
      row[2],
      row[3],
      row[4],
      row[5],
      row[4] === "task" ? ids.producer : null,
      row[6],
      row[7],
      row[8],
      row[9],
      '{"private":"PHASE5_PRIVATE_PROMPT_CANARY"}',
      row[10],
    );
  }

  database.prepare(`INSERT INTO agent_wakeups(
    id,room_id,source_event_id,target_member_id,wakeup_kind,state,version,fence_generation,
    cause_event_id,task_id,claimed_run_id,created_at,claimed_at,expires_at
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    ids.wakeup,
    ids.room,
    ids.events[0],
    ids.producer,
    "task_assigned",
    "claimed",
    1,
    1,
    ids.events[0],
    ids.task,
    ids.run,
    timestamps[0],
    timestamps[1],
    "2026-07-20T10:30:00.000Z",
  );
  database.prepare(`INSERT INTO agent_runs(
    id,room_id,member_id,wakeup_id,source_event_id,cause_event_id,task_id,claim_command_id,
    state,version,fence_generation,credential_epoch,claimed_by_credential_id,active_credential_id,
    lease_expires_at,recovery_count,max_turns,max_wall_ms,max_tool_actions,max_retries,max_revisions,
    max_causation_depth,turns_used,tool_actions_used,retries_used,revisions_used,causation_depth,
    deadline_at,terminal_reason,created_at,updated_at,claimed_at,started_at,completed_at,resume_thread_id
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    ids.run,
    ids.room,
    ids.producer,
    ids.wakeup,
    ids.events[0],
    ids.events[0],
    ids.task,
    ids.commands[1],
    "done",
    3,
    1,
    1,
    ids.credential,
    ids.credential,
    "2026-07-20T10:30:00.000Z",
    0,
    12,
    900000,
    40,
    3,
    3,
    8,
    3,
    8,
    0,
    1,
    1,
    "2026-07-20T10:30:00.000Z",
    "completed",
    timestamps[1],
    timestamps[2],
    timestamps[1],
    timestamps[1],
    timestamps[2],
    "PHASE5_PRIVATE_REASONING_CANARY",
  );

  database.prepare(`INSERT INTO artifacts(
    id,room_id,task_id,member_id,original_name,stored_name,media_type,byte_size,sha256,status,
    idempotency_key,review_note,reviewed_by,reviewed_at,created_at,version,command_receipt_id,
    lineage_id,revision_number,producing_run_id,release_id
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    ids.artifact,
    ids.room,
    ids.task,
    ids.producer,
    "C:\\private\\artifact-source-path-canary.txt",
    "PHASE5_PRIVATE_PROMPT_CANARY.bin",
    "text/plain",
    704,
    options.alternateChecksum
      ? "b0b4b0b4b0b4b0b4b0b4b0b4b0b4b0b4b0b4b0b4b0b4b0b4b0b4b0b4b0b4b0b4"
      : "70a470a470a470a470a470a470a470a470a470a470a470a470a470a470a470a4",
    "pending_review",
    ids.commands[3],
    "PHASE5_PRIVATE_REVIEW_NOTE_CANARY",
    ids.reviewer,
    timestamps[5],
    timestamps[4],
    2,
    ids.receipts[3],
    ids.lineage,
    2,
    ids.run,
    ids.release,
  );
  database.prepare(`INSERT INTO artifact_reviews(
    id,room_id,artifact_id,reviewer_member_id,artifact_version,decision,evidence_note,
    evidence_refs_json,independent,command_id,command_fingerprint,command_receipt_id,source,
    event_sequence,created_at
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    ids.review,
    ids.room,
    ids.artifact,
    ids.reviewer,
    2,
    "approved",
    "PHASE5_PRIVATE_REVIEW_NOTE_CANARY",
    '["C:\\\\private\\\\artifact-source-path-canary.txt"]',
    1,
    ids.commands[4],
    "PHASE5_PRIVATE_TOKEN_CANARY-review",
    ids.receipts[4],
    "live",
    6,
    timestamps[5],
  );
  database.prepare(`INSERT INTO artifact_publication_decisions(
    id,room_id,artifact_id,host_member_id,artifact_version,decision_version,decision,note,
    limitations,command_id,command_fingerprint,command_receipt_id,source,event_sequence,created_at
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    ids.publication,
    ids.room,
    ids.artifact,
    ids.host,
    2,
    1,
    "publish",
    "PHASE5_PRIVATE_PUBLICATION_NOTE_CANARY",
    "PHASE5_PRIVATE_REASONING_CANARY",
    ids.commands[5],
    "PHASE5_PRIVATE_TOKEN_CANARY-publish",
    ids.receipts[5],
    "live",
    7,
    timestamps[6],
  );

  database.close();
}

function productionAuth(
  room: { id: string; code: string },
  member: { id: string; displayName: string; role: "host" | "member" },
  credentialId: string,
  credentialClass: "browser" | "room-agent" = "browser",
): RoomAuth {
  return {
    memberId: member.id,
    roomId: room.id,
    code: room.code,
    displayName: member.displayName,
    role: member.role,
    membershipStatus: "approved",
    credentialClass,
    credentialId,
  };
}

async function seedProductionFixture(caseRoot: string) {
  const databasePath = path.join(caseRoot, "production.sqlite");
  process.env.OPENCOLLAB_DB_PATH = databasePath;
  process.env.OPENCOLLAB_ARTIFACT_DIR = path.join(caseRoot, "artifacts");
  // Playwright's CommonJS hook applies tsconfig path aliases to this production graph.
  // Native dynamic import bypasses that hook on Linux and cannot resolve `@/lib/*`.
  const collab = require("../src/lib/collab-store") as typeof import("../src/lib/collab-store");
  const runStore = require("../src/lib/agent-run-store") as typeof import("../src/lib/agent-run-store");
  const dbStore = require("../src/lib/db") as typeof import("../src/lib/db");
  const key = randomUUID();
  const created = collab.createRoom(
    `Production trace ${key}`,
    "Production Host",
    { id: `production-host-user-${key}` },
    `production-room-${key}`,
  );
  const host = productionAuth(created.room, created.member, created.credentialId);
  const producerJoin = collab.joinRoom(
    created.room.code,
    "Production Producer",
    { id: `production-producer-user-${key}` },
    "Codex",
    `production-producer-${key}`,
  )!;
  const reviewerJoin = collab.joinRoom(
    created.room.code,
    "Production Reviewer",
    { id: `production-reviewer-user-${key}` },
    "Codex",
    `production-reviewer-${key}`,
  )!;
  const producer = productionAuth(created.room, producerJoin.member, producerJoin.credentialId);
  const reviewer = productionAuth(created.room, reviewerJoin.member, reviewerJoin.credentialId);
  const producerCredential = collab.issueRoomAgentToken(producer, `production-producer-agent-${key}`);
  const reviewerCredential = collab.issueRoomAgentToken(reviewer, `production-reviewer-agent-${key}`);
  const producerAgent = productionAuth(
    created.room,
    producerJoin.member,
    producerCredential.credentialId,
    "room-agent",
  );
  const reviewerAgent = productionAuth(
    created.room,
    reviewerJoin.member,
    reviewerCredential.credentialId,
    "room-agent",
  );
  const task = collab.createTask(host, {
    ownerMemberId: producer.memberId,
    title: "Production-shaped trace task",
    acceptanceCriteria: "A different agent reviews the exact revision before host publication.",
    commandId: `production-task-${key}`,
  }).task;
  const wakeup = runStore.listQueuedAgentWakeups(producerAgent)[0];
  expect(wakeup).toBeDefined();
  const claimed = runStore.claimAgentRun(producerAgent, {
    wakeupId: wakeup.id,
    expectedVersion: wakeup.expectedVersion,
    expectedFence: wakeup.expectedFence,
    commandId: `production-claim-${key}`,
  });
  if (!("credentialId" in claimed)) throw new Error("production claim unexpectedly replayed");
  const runAuth = {
    ...producerAgent,
    credentialClass: "run" as const,
    credentialId: claimed.credentialId,
    runId: claimed.run.id,
    revokedAt: null,
    expiresAt: claimed.run.leaseExpiresAt,
  };
  const running = runStore.commandAgentRun(runAuth, claimed.run.id, {
    action: "transition",
    toState: "running",
    expectedVersion: claimed.run.version,
    expectedFence: claimed.run.fenceGeneration,
    commandId: `production-running-${key}`,
  });
  const artifact = collab.submitArtifact(producerAgent, {
    taskId: task.id,
    producingRunId: claimed.run.id,
    fileName: "production-trace.md",
    mediaType: "text/markdown",
    content: Buffer.from("production trace artifact"),
    idempotencyKey: `production-artifact-${key}`,
  }).artifact;
  if (!("version" in running.run) || !("fenceGeneration" in running.run)) {
    throw new Error("production run transition did not return projected state");
  }
  runStore.commandAgentRun(runAuth, claimed.run.id, {
    action: "complete",
    expectedVersion: running.run.version,
    expectedFence: running.run.fenceGeneration,
    commandId: `production-complete-${key}`,
  });
  collab.reviewArtifactRevision(reviewerAgent, artifact.id, {
    decision: "dissent",
    evidenceNote: "PHASE5_PRIVATE_REVIEW_NOTE_CANARY",
    evidenceRefs: [{ type: "task", id: task.id }],
    expectedVersion: artifact.version,
    commandId: `production-review-${key}`,
  });
  collab.decideArtifactPublication(host, artifact.id, {
    decision: "publish",
    note: "PHASE5_PRIVATE_PUBLICATION_NOTE_CANARY",
    limitations: "PHASE5_PRIVATE_REASONING_CANARY",
    expectedArtifactVersion: artifact.version,
    expectedDecisionVersion: 0,
    commandId: `production-publication-${key}`,
  });

  const database = dbStore.database();
  const publication = database.prepare(
    "SELECT event_sequence FROM artifact_publication_decisions WHERE artifact_id=? AND decision='publish'",
  ).get(artifact.id) as { event_sequence: number };
  const eventShapes = database.prepare(`SELECT event_type,target_type,target_id,cause_event_id
    FROM room_events WHERE room_id=? AND event_type IN('artifact.review_recorded','artifact.publication_decided')
    ORDER BY sequence`).all(created.room.id) as Array<{
      event_type: string;
      target_type: string;
      target_id: string;
      cause_event_id: string | null;
    }>;
  const storedArtifact = database.prepare("SELECT status FROM artifacts WHERE id=?").get(artifact.id) as {
    status: string;
  };
  process.env.OPENCOLLAB_DB_PATH = path.join(
    repositoryRoot,
    "test-results",
    "phase5-domain-placeholder.sqlite",
  );
  dbStore.database();
  return {
    databasePath,
    selector: { roomId: created.room.id, publicationSequence: publication.event_sequence },
    artifactId: artifact.id,
    artifactStatus: storedArtifact.status,
    eventShapes,
  };
}

async function runExporter(
  databasePath: string,
  outputRoot: string,
  environment: Record<string, string> = {},
  selector: TraceSelector = { roomId: ids.room, publicationSequence: 7 },
): Promise<ExportResult> {
  try {
    const result = await execFileAsync(
      process.execPath,
      [
        "--no-warnings",
        exporterPath,
        "--database",
        databasePath,
        "--output-root",
        outputRoot,
        "--room",
        selector.roomId,
        "--publication-sequence",
        String(selector.publicationSequence),
      ],
      {
        cwd: repositoryRoot,
        env: { ...process.env, ...environment },
        encoding: "utf8",
      },
    );
    return { stdout: result.stdout, stderr: result.stderr };
  } catch (cause) {
    const failure = cause as Error & { stdout?: string; stderr?: string };
    throw Object.assign(failure, {
      stdout: failure.stdout ?? "",
      stderr: failure.stderr ?? "",
    });
  }
}

function readPair(outputRoot: string) {
  const traceRoot = path.join(outputRoot, "trace");
  const pointer = JSON.parse(readFileSync(path.join(traceRoot, "current.json"), "utf8")) as {
    generation?: unknown;
  };
  expect(Object.keys(pointer)).toEqual(["generation"]);
  expect(pointer.generation).toMatch(/^generation-[a-f0-9]{64}$/);
  const traceDirectory = path.join(traceRoot, "generations", String(pointer.generation));
  return {
    json: readFileSync(path.join(traceDirectory, "trace.json"), "utf8"),
    markdown: readFileSync(path.join(traceDirectory, "trace.md"), "utf8"),
  };
}

function hasCurrentTarget(outputRoot: string) {
  return existsSync(path.join(outputRoot, "trace", "current.json"));
}

function expectNoPromotionTemps(outputRoot: string) {
  const traceRoot = path.join(outputRoot, "trace");
  if (!existsSync(traceRoot)) return;
  expect(
    readdirSync(traceRoot)
      .filter((name) => name.startsWith(".") || /-(?:journal|wal|shm)$/.test(name))
      .sort(),
  ).toEqual([]);
}

function expectExactKeys(value: unknown, keys: string[]) {
  expect(value).not.toBeNull();
  expect(typeof value).toBe("object");
  expect(Object.keys(value as Record<string, unknown>)).toEqual(keys);
}

function expectCompleteAliasGraph(trace: Record<string, unknown>) {
  const collections = {
    actor: trace.actors as Record<string, unknown>[],
    request: trace.requests as Record<string, unknown>[],
    receipt: trace.receipts as Record<string, unknown>[],
    correlation: trace.correlations as Record<string, unknown>[],
    audit: trace.audits as Record<string, unknown>[],
    event: trace.events as Record<string, unknown>[],
    run: trace.runs as Record<string, unknown>[],
    task: trace.tasks as Record<string, unknown>[],
    lineage: trace.lineages as Record<string, unknown>[],
    artifact: trace.artifacts as Record<string, unknown>[],
    review: trace.reviews as Record<string, unknown>[],
    publication: trace.publications as Record<string, unknown>[],
  };
  const aliases = new Set<string>();
  for (const [kind, rows] of Object.entries(collections)) {
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.map((row) => row.alias)).toEqual(
      rows.map((_, index) => `${kind}-${String(index + 1).padStart(3, "0")}`),
    );
    for (const row of rows) aliases.add(String(row.alias));
  }
  const requireAlias = (value: unknown) => {
    if (value !== null) expect(aliases.has(String(value))).toBe(true);
  };
  for (const row of collections.audit) {
    requireAlias(row.request);
    requireAlias(row.actor);
    requireAlias(row.target);
  }
  for (const row of collections.event) {
    requireAlias(row.actor);
    requireAlias(row.target);
    requireAlias(row.cause);
    requireAlias(row.correlation);
    requireAlias(row.receipt);
    requireAlias(row.audit);
  }
  for (const row of collections.run) {
    requireAlias(row.actor);
    requireAlias(row.task);
    requireAlias(row.trigger);
    requireAlias(row.cause);
  }
  for (const row of collections.task) {
    requireAlias(row.assignee);
    requireAlias(row.creator);
    requireAlias(row.receipt);
  }
  for (const row of collections.artifact) {
    requireAlias(row.producer);
    requireAlias(row.task);
    requireAlias(row.run);
    requireAlias(row.lineage);
    requireAlias(row.receipt);
  }
  for (const row of collections.review) {
    requireAlias(row.artifact);
    requireAlias(row.reviewer);
    requireAlias(row.producer);
    requireAlias(row.receipt);
  }
  for (const row of collections.publication) {
    requireAlias(row.artifact);
    requireAlias(row.host);
    requireAlias(row.receipt);
  }
  const outcome = trace.outcome as Record<string, unknown>;
  requireAlias(outcome.artifact);
  requireAlias(outcome.publication);
}

test.beforeAll(() => mkdirSync(testRoot, { recursive: true }));
test.afterAll(() => rmSync(testRoot, { recursive: true, force: true }));

test("RED phase5 trace requires missing exporter implementation", async () => {
  expect(existsSync(exporterPath), "PHASE5_RED_TRACE_EXPECTED").toBe(true);

  const caseRoot = path.join(testRoot, "complete-chain");
  const databasePath = path.join(caseRoot, "fixture.sqlite");
  const outputRoot = path.join(caseRoot, "output");
  seedFixture(databasePath);
  await runExporter(databasePath, outputRoot);

  const pair = readPair(outputRoot);
  const trace = JSON.parse(pair.json) as Record<string, unknown>;
  expectExactKeys(trace, [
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
  expect(trace.schemaVersion).toBe("wedig.phase5.trace.v1");
  expectCompleteAliasGraph(trace);
  expectExactKeys(trace.window, [
    "publicationSequence",
    "firstSequence",
    "lastSequence",
    "firstTimestamp",
    "lastTimestamp",
  ]);
  expectExactKeys((trace.actors as unknown[])[0], ["alias", "role"]);
  expectExactKeys((trace.requests as unknown[])[0], ["alias", "timestamp"]);
  expectExactKeys((trace.receipts as unknown[])[0], [
    "alias",
    "capability",
    "firstSequence",
    "lastSequence",
    "timestamp",
  ]);
  expectExactKeys((trace.correlations as unknown[])[0], ["alias"]);
  expectExactKeys((trace.audits as unknown[])[0], [
    "alias",
    "request",
    "actor",
    "action",
    "targetType",
    "target",
    "outcome",
    "sequence",
    "timestamp",
  ]);
  expectExactKeys((trace.events as unknown[])[0], [
    "alias",
    "type",
    "sequence",
    "timestamp",
    "actor",
    "targetType",
    "target",
    "cause",
    "correlation",
    "receipt",
    "audit",
  ]);
  expectExactKeys((trace.runs as unknown[])[0], [
    "alias",
    "actor",
    "task",
    "trigger",
    "cause",
    "state",
    "version",
    "timestamp",
    "outcomeTimestamp",
  ]);
  expectExactKeys((trace.tasks as unknown[])[0], [
    "alias",
    "assignee",
    "creator",
    "receipt",
    "state",
    "version",
    "timestamp",
  ]);
  expectExactKeys((trace.lineages as unknown[])[0], ["alias"]);
  expectExactKeys((trace.artifacts as unknown[])[0], [
    "alias",
    "producer",
    "task",
    "run",
    "lineage",
    "receipt",
    "revision",
    "version",
    "state",
    "checksum",
    "timestamp",
  ]);
  expectExactKeys((trace.reviews as unknown[])[0], [
    "alias",
    "artifact",
    "reviewer",
    "producer",
    "receipt",
    "decision",
    "version",
    "sequence",
    "timestamp",
  ]);
  expectExactKeys((trace.publications as unknown[])[0], [
    "alias",
    "artifact",
    "host",
    "receipt",
    "decision",
    "version",
    "sequence",
    "timestamp",
  ]);
  expectExactKeys(trace.outcome, [
    "state",
    "artifact",
    "publication",
    "checksum",
    "sequence",
    "timestamp",
  ]);

  expect(trace.reviews).toEqual([
    expect.objectContaining({
      reviewer: "actor-003",
      producer: "actor-002",
      decision: "approved",
    }),
  ]);
  expect(trace.publications).toEqual([
    expect.objectContaining({ host: "actor-001", decision: "publish", sequence: 7 }),
  ]);
  expect(trace.outcome).toEqual(
    expect.objectContaining({ state: "published", sequence: 7 }),
  );

  const combined = `${pair.json}\n${pair.markdown}`;
  expect(combined.toLowerCase()).not.toMatch(
    /token|cookie|authorization|display.?name|user.?id|member.?id|room.?id|body|message|prompt|reasoning|resume.?thread|local.?path|stored.?name|original.?name|review.?note|publication.?note|raw.?log|raw.?error/,
  );
  for (const raw of [
    ids.room,
    ids.host,
    ids.producer,
    ids.reviewer,
    ids.task,
    ids.wakeup,
    ids.run,
    ids.credential,
    ids.lineage,
    ids.artifact,
    ids.review,
    ids.publication,
    ids.release,
    ids.artifactRequest,
    ...ids.events,
    ...ids.audits,
    ...ids.requests,
    ...ids.receipts,
    ...ids.commands,
    ...ids.correlations,
    ...privacyCanaries,
  ]) {
    expect(combined).not.toContain(raw);
  }
});

test("complete chain uses fixed alias-only schema with privacy canaries", async () => {
  const caseRoot = path.join(testRoot, "alias-privacy");
  const databasePath = path.join(caseRoot, "fixture.sqlite");
  const outputRoot = path.join(caseRoot, "output");
  seedFixture(databasePath);
  const result = await runExporter(databasePath, outputRoot);
  const pair = readPair(outputRoot);
  expect(result.stdout.trim()).toBe('{"status":"ok","output":"trace"}');
  expect(result.stderr).toBe("");
  expect(pair.json).toMatch(/"alias": "actor-001"/);
  expect(pair.json).toMatch(/"alias": "event-007"/);
  expect(pair.json).toMatch(/"alias": "receipt-006"/);
  expect(pair.markdown).toContain("# Phase 5 causal trace");
  expect(pair.markdown).toContain("artifact.publication_decided");
});

test("production-shaped chain exports real artifact-target review and publication events", async () => {
  const caseRoot = path.join(testRoot, "production-shaped-chain");
  const fixture = await seedProductionFixture(caseRoot);
  expect(fixture.artifactStatus).toBe("pending_review");
  expect(fixture.eventShapes).toEqual([
    {
      event_type: "artifact.review_recorded",
      target_type: "artifact",
      target_id: fixture.artifactId,
      cause_event_id: null,
    },
    {
      event_type: "artifact.publication_decided",
      target_type: "artifact",
      target_id: fixture.artifactId,
      cause_event_id: null,
    },
  ]);
  const outputRoot = path.join(caseRoot, "output");
  await runExporter(fixture.databasePath, outputRoot, {}, fixture.selector);
  const trace = JSON.parse(readPair(outputRoot).json) as {
    events: Array<Record<string, unknown>>;
    artifacts: Array<Record<string, unknown>>;
    reviews: Array<Record<string, unknown>>;
    outcome: Record<string, unknown>;
  };
  expect(
    trace.events.filter((event) =>
      ["artifact.review_recorded", "artifact.publication_decided"].includes(String(event.type)),
    ),
  ).toEqual([
    expect.objectContaining({ targetType: "artifact", target: "artifact-001", cause: null }),
    expect.objectContaining({ targetType: "artifact", target: "artifact-001", cause: null }),
  ]);
  expect(trace.events.some((event) => event.targetType === "agent-run")).toBe(true);
  expect(trace.artifacts).toEqual([
    expect.objectContaining({ state: "pending_review" }),
  ]);
  expect(trace.reviews).toEqual([
    expect.objectContaining({ decision: "dissent" }),
  ]);
  expect(trace.outcome).toEqual(expect.objectContaining({ state: "published" }));
});

test("orphan chain and unsafe selected values fail closed", async () => {
  for (const [name, options] of [
    ["orphan", { brokenCause: true }],
    ["unsafe", { unsafeSelectedState: true }],
  ] as const) {
    const caseRoot = path.join(testRoot, `failure-${name}`);
    const databasePath = path.join(caseRoot, "fixture.sqlite");
    const outputRoot = path.join(caseRoot, "output");
    seedFixture(databasePath, options);
    let failure: (Error & { stdout?: string; stderr?: string }) | undefined;
    try {
      await runExporter(databasePath, outputRoot);
    } catch (cause) {
      failure = cause as Error & { stdout?: string; stderr?: string };
    }
    expect(failure).toBeDefined();
    expect(`${failure?.stdout ?? ""}${failure?.stderr ?? ""}`).toMatch(
      /^TRACE_EXPORT_FAILED:(BROKEN_LINK|UNSAFE_VALUE)\s*$/,
    );
    expect(hasCurrentTarget(outputRoot)).toBe(false);
    for (const canary of privacyCanaries) {
      expect(`${failure?.stdout ?? ""}${failure?.stderr ?? ""}`).not.toContain(canary);
    }
  }
});

test("parallel chain exports serialize the same output root and remain byte deterministic", async () => {
  const caseRoot = path.join(testRoot, "parallel-determinism");
  const databasePath = path.join(caseRoot, "fixture.sqlite");
  seedFixture(databasePath);
  const outputRoots = ["a", "b", "c"].map((name) => path.join(caseRoot, name));
  await Promise.all(
    outputRoots.map((outputRoot, index) =>
      runExporter(databasePath, outputRoot, { PHASE5_TRACE_DELAY_MS: String(index * 25) }),
    ),
  );
  const pairs = outputRoots.map(readPair);
  expect(pairs[1]).toEqual(pairs[0]);
  expect(pairs[2]).toEqual(pairs[0]);
  const sharedRoot = path.join(caseRoot, "shared");
  await Promise.all(
    [40, 5, 20].map((delay) =>
      runExporter(databasePath, sharedRoot, { PHASE5_TRACE_DELAY_MS: String(delay) }),
    ),
  );
  expect(readPair(sharedRoot)).toEqual(pairs[0]);
  expectNoPromotionTemps(sharedRoot);
  await runExporter(databasePath, outputRoots[0], { PHASE5_TRACE_DELAY_MS: "10" });
  expect(readPair(outputRoots[0])).toEqual(pairs[0]);
  expect(readdirSync(outputRoots[0])).toEqual(["trace"]);
  expect(readdirSync(path.join(outputRoots[0], "trace")).sort()).toEqual([
    "current.json",
    "generations",
    "promotion-lock.sqlite",
  ]);
  expect(readdirSync(path.join(outputRoots[0], "trace", "generations"))).toHaveLength(1);
});

test("interrupted chain promotion is complete at every pointer boundary", async () => {
  const caseRoot = path.join(testRoot, "interrupted-promotion");
  const baselineDatabase = path.join(caseRoot, "baseline.sqlite");
  const updatedDatabase = path.join(caseRoot, "updated.sqlite");
  seedFixture(baselineDatabase);
  seedFixture(updatedDatabase, { alternateChecksum: true });
  const referenceRoot = path.join(caseRoot, "updated-reference");
  await runExporter(updatedDatabase, referenceRoot);
  const updatedPair = readPair(referenceRoot);

  for (const boundary of ["after-generation", "after-pointer-stage", "after-pointer-swap"]) {
    const existingRoot = path.join(caseRoot, `existing-${boundary}`);
    await runExporter(baselineDatabase, existingRoot);
    const priorPair = readPair(existingRoot);
    await expect(
      runExporter(updatedDatabase, existingRoot, { PHASE5_TRACE_FAULT: boundary }),
    ).rejects.toThrow();
    expect(hasCurrentTarget(existingRoot)).toBe(true);
    expect(readPair(existingRoot)).toEqual(
      boundary === "after-pointer-swap" ? updatedPair : priorPair,
    );
    expectNoPromotionTemps(existingRoot);

    const emptyRoot = path.join(caseRoot, `empty-${boundary}`);
    await expect(
      runExporter(updatedDatabase, emptyRoot, { PHASE5_TRACE_FAULT: boundary }),
    ).rejects.toThrow();
    expect(hasCurrentTarget(emptyRoot)).toBe(boundary === "after-pointer-swap");
    if (boundary === "after-pointer-swap") {
      expect(readPair(emptyRoot)).toEqual(updatedPair);
    } else {
      expect(() => readPair(emptyRoot)).toThrow();
    }
    expectNoPromotionTemps(emptyRoot);
  }
});
