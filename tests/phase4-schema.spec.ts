import path from "node:path";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "@playwright/test";
import { migrateDatabase } from "../src/lib/db";
import { ROOM_EVENT_TYPES, appendRoomEvent } from "../src/lib/room-event-store";

const MIGRATION_COUNT = 14;
const now = "2026-07-21T00:00:00.000Z";
const migrateTo = migrateDatabase as (database: DatabaseSync, maxVersion?: number) => void;

function legacyDatabase(target: string) {
  const prepared = spawnSync(process.execPath, [path.resolve("scripts", "phase1-db-fixtures.cjs"), "prepare", target], { encoding: "utf8" });
  expect(prepared.status, prepared.stderr).toBe(0);
  const database = new DatabaseSync(target);
  database.exec("PRAGMA foreign_keys=ON");
  return database;
}

function freshDatabase(target: string) {
  const database = new DatabaseSync(target);
  database.exec("PRAGMA foreign_keys=ON");
  migrateDatabase(database);
  return database;
}

function columns(database: DatabaseSync, table: string) {
  return new Set((database.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((row) => row.name));
}

function indexes(database: DatabaseSync, table: string) {
  return new Set((database.prepare(`PRAGMA index_list(${table})`).all() as Array<{ name: string }>).map((row) => row.name));
}

test("SCHM4-01 migration 13 applies cleanly with lineage and append-only decision relations", async ({}, testInfo) => {
  const database = freshDatabase(testInfo.outputPath("fresh.sqlite"));
  try {
    expect(database.prepare("SELECT COUNT(*) count FROM schema_migrations").get()).toMatchObject({ count: MIGRATION_COUNT });
    expect(database.prepare("SELECT name FROM schema_migrations WHERE version=13").get())
      .toMatchObject({ name: "immutable-artifact-revisions-and-decisions" });
    const artifactColumns = columns(database, "artifacts");
    for (const column of ["lineage_id", "revision_number", "previous_artifact_id", "producing_run_id"]) {
      expect(artifactColumns).toContain(column);
    }
    const tables = new Set((database.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map((row) => row.name));
    expect(tables).toContain("artifact_reviews");
    expect(tables).toContain("artifact_publication_decisions");
    expect(indexes(database, "artifacts")).toContain("idx_artifacts_lineage_revision");
    expect(indexes(database, "artifact_reviews")).toContain("idx_artifact_reviews_artifact");
    expect(indexes(database, "artifact_publication_decisions")).toContain("idx_artifact_publication_version");
    expect(database.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  } finally {
    database.close();
  }
});

test("SCHM4-02 deployed schema 12 rows backfill as revision 1 without changing artifact identity or legacy visibility", async ({}, testInfo) => {
  const database = legacyDatabase(testInfo.outputPath("deployed.sqlite"));
  try {
    migrateTo(database, 12);
    expect(database.prepare("SELECT MAX(version) version FROM schema_migrations").get()).toMatchObject({ version: 12 });
    database.prepare(`INSERT INTO members(id,room_id,display_name,role,token_hash,membership_status,last_seen_at,created_at)
      VALUES('legacy-reviewer','legacy-room','Legacy Reviewer','member','reviewer-hash','approved',?,?)`).run(now, now);
    database.prepare("UPDATE artifacts SET reviewed_by='legacy-reviewer',review_note='Verified legacy checksum' WHERE id='legacy-artifact'").run();
    const insert = database.prepare(`INSERT INTO artifacts(
      id,room_id,task_id,member_id,original_name,stored_name,media_type,byte_size,sha256,status,idempotency_key,review_note,reviewed_by,reviewed_at,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    insert.run("legacy-rejected", "legacy-room", null, "legacy-member", "rejected.md", "rejected.blob", "text/markdown", 8, "b".repeat(64), "rejected", "legacy-rejected-key", "Needs revision", "legacy-reviewer", now, now);
    insert.run("legacy-pending", "legacy-room", null, "legacy-member", "pending.md", "pending.blob", "text/markdown", 7, "c".repeat(64), "pending_review", "legacy-pending-key", null, null, null, now);
    const before = database.prepare("SELECT id,stored_name,sha256,status,task_id,member_id FROM artifacts ORDER BY id").all();

    migrateDatabase(database);

    expect(database.prepare("SELECT COUNT(*) count FROM schema_migrations").get()).toMatchObject({ count: MIGRATION_COUNT });
    expect(database.prepare("SELECT id,stored_name,sha256,status,task_id,member_id FROM artifacts ORDER BY id").all()).toEqual(before);
    for (const id of ["legacy-artifact", "legacy-rejected", "legacy-pending"]) {
      expect(database.prepare("SELECT lineage_id,revision_number,previous_artifact_id,producing_run_id FROM artifacts WHERE id=?").get(id))
        .toMatchObject({ lineage_id: id, revision_number: 1, previous_artifact_id: null, producing_run_id: null });
    }
    expect(database.prepare("SELECT artifact_id,reviewer_member_id,decision,source FROM artifact_reviews WHERE artifact_id='legacy-artifact'").get())
      .toMatchObject({ artifact_id: "legacy-artifact", reviewer_member_id: "legacy-reviewer", decision: "approved", source: "legacy" });
    expect(database.prepare("SELECT artifact_id,decision,decision_version,source FROM artifact_publication_decisions WHERE artifact_id='legacy-artifact'").get())
      .toMatchObject({ artifact_id: "legacy-artifact", decision: "publish", decision_version: 1, source: "legacy" });
    expect(database.prepare("SELECT COUNT(*) count FROM artifact_publication_decisions WHERE artifact_id IN('legacy-rejected','legacy-pending')").get())
      .toMatchObject({ count: 0 });
    expect(database.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  } finally {
    database.close();
  }
});

test("SCHM4-03 review and publication history reject UPDATE and DELETE and enforce closed decisions", async ({}, testInfo) => {
  const database = legacyDatabase(testInfo.outputPath("append-only.sqlite"));
  try {
    migrateDatabase(database);
    const review = database.prepare("SELECT id FROM artifact_reviews WHERE artifact_id='legacy-artifact'").get() as { id: string };
    const publication = database.prepare("SELECT id FROM artifact_publication_decisions WHERE artifact_id='legacy-artifact'").get() as { id: string };
    expect(() => database.prepare("UPDATE artifact_reviews SET evidence_note='changed' WHERE id=?").run(review.id)).toThrow(/ARTIFACT_REVIEW_APPEND_ONLY/);
    expect(() => database.prepare("DELETE FROM artifact_reviews WHERE id=?").run(review.id)).toThrow(/ARTIFACT_REVIEW_APPEND_ONLY/);
    expect(() => database.prepare("UPDATE artifact_publication_decisions SET note='changed' WHERE id=?").run(publication.id)).toThrow(/ARTIFACT_PUBLICATION_APPEND_ONLY/);
    expect(() => database.prepare("DELETE FROM artifact_publication_decisions WHERE id=?").run(publication.id)).toThrow(/ARTIFACT_PUBLICATION_APPEND_ONLY/);
    expect(() => database.prepare(`INSERT INTO artifact_reviews(
      id,room_id,artifact_id,reviewer_member_id,decision,evidence_note,evidence_refs_json,command_id,command_fingerprint,source,created_at)
      VALUES('bad-review','legacy-room','legacy-artifact','legacy-member','published','evidence','[]','bad','bad','live',?)`).run(now)).toThrow();
    expect(() => database.prepare(`INSERT INTO artifact_publication_decisions(
      id,room_id,artifact_id,host_member_id,decision_version,decision,note,limitations,command_id,command_fingerprint,source,created_at)
      VALUES('bad-publication','legacy-room','legacy-artifact','legacy-member',2,'approve','note',NULL,'bad','bad','live',?)`).run(now)).toThrow();
  } finally {
    database.close();
  }
});

test("EVNT4-01 Phase 4 event payloads accept only bounded causal identifiers and facts", async ({}, testInfo) => {
  const database = freshDatabase(testInfo.outputPath("events.sqlite"));
  database.prepare("INSERT INTO rooms(id,code,title,created_at) VALUES('room-4','P4EVT','Phase 4 Events',?)").run(now);
  const append = (type: (typeof ROOM_EVENT_TYPES)[number], payload: Record<string, unknown>) => {
    database.exec("BEGIN IMMEDIATE");
    try {
      const event = appendRoomEvent(database, { roomId: "room-4", type, targetType: "artifact", targetId: "artifact-4", payload, createdAt: now });
      database.exec("COMMIT");
      return event;
    } catch (error) {
      try { database.exec("ROLLBACK"); } catch {}
      throw error;
    }
  };
  try {
    for (const type of ["artifact.revision_submitted", "artifact.review_recorded", "artifact.publication_decided"] as const) {
      expect(ROOM_EVENT_TYPES).toContain(type);
      for (const unsafe of [{ note: "private review" }, { body: "private speech" }, { workspacePath: "C:/secret" }, { token: "oc_secret" }]) {
        expect(() => append(type, unsafe)).toThrow(/INVALID_EVENT_PAYLOAD/);
      }
    }
    expect(append("artifact.revision_submitted", {
      taskId: "task-4", lineageId: "lineage-4", revisionNumber: 2, previousArtifactId: "artifact-3",
      producingRunId: "run-4", mediaType: "text/markdown", byteSize: 42,
    }).payload).toMatchObject({ revisionNumber: 2, byteSize: 42 });
    expect(append("artifact.review_recorded", { lineageId: "lineage-4", revisionNumber: 2, decision: "approved", evidenceRefCount: 1 }).payload)
      .toMatchObject({ decision: "approved", evidenceRefCount: 1 });
    expect(append("artifact.publication_decided", { lineageId: "lineage-4", revisionNumber: 2, decision: "publish", decisionVersion: 1 }).payload)
      .toMatchObject({ decision: "publish", decisionVersion: 1 });
  } finally {
    database.close();
  }
});
