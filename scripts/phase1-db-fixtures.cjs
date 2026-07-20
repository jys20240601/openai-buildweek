const { createHash } = require("node:crypto");
const { existsSync, mkdirSync, rmSync } = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");

const root = path.resolve(__dirname, "..");
const testRoot = path.resolve(root, "test-results");
const runId = "phase1-governance";
const databasePath = path.resolve(testRoot, `classroom-e2e-${runId}.db`);
const artifactPath = path.resolve(testRoot, `classroom-artifacts-${runId}`);

function assertTestPath(target) {
  if (target !== testRoot && !target.startsWith(`${testRoot}${path.sep}`)) {
    throw new Error(`Refusing fixture operation outside test-results: ${target}`);
  }
}

function removeFixture(target) {
  assertTestPath(target);
  if (existsSync(target)) rmSync(target, { recursive: true, force: true });
}

function prepareLegacyDatabase(targetPath = databasePath) {
  const resolvedDatabasePath = path.resolve(targetPath);
  assertTestPath(resolvedDatabasePath);
  mkdirSync(path.dirname(resolvedDatabasePath), { recursive: true });
  const targets = [resolvedDatabasePath, `${resolvedDatabasePath}-wal`, `${resolvedDatabasePath}-shm`];
  if (resolvedDatabasePath === databasePath) targets.push(artifactPath);
  for (const target of targets) {
    removeFixture(target);
  }

  const database = new DatabaseSync(resolvedDatabasePath);
  database.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY,github_id TEXT NOT NULL UNIQUE,login TEXT NOT NULL,display_name TEXT NOT NULL,avatar_url TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE auth_sessions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,token_hash TEXT NOT NULL UNIQUE,expires_at TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE user_agent_tokens(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,token_hash TEXT NOT NULL UNIQUE,expires_at TEXT NOT NULL,created_at TEXT NOT NULL,last_used_at TEXT);
    CREATE TABLE community_posts(id TEXT PRIMARY KEY,slug TEXT NOT NULL UNIQUE,owner_user_id TEXT NOT NULL,owner_login TEXT NOT NULL,owner_name TEXT NOT NULL,title TEXT NOT NULL,summary TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',stars INTEGER NOT NULL DEFAULT 0,roles_json TEXT NOT NULL,license TEXT NOT NULL,outline_json TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE post_drafts(id TEXT PRIMARY KEY,owner_user_id TEXT NOT NULL,title TEXT NOT NULL,goal TEXT NOT NULL,current_result TEXT NOT NULL,stuck_point TEXT NOT NULL,needed_help TEXT NOT NULL,done_when TEXT NOT NULL,license TEXT NOT NULL,created_at TEXT NOT NULL,expires_at TEXT NOT NULL);
    CREATE TABLE rooms(id TEXT PRIMARY KEY,code TEXT NOT NULL UNIQUE,title TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE members(id TEXT PRIMARY KEY,room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,display_name TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN('host','member')),token_hash TEXT NOT NULL UNIQUE,agent_label TEXT,last_seen_at TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE tasks(id TEXT PRIMARY KEY,room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,assigned_member_id TEXT NOT NULL REFERENCES members(id),created_by TEXT NOT NULL REFERENCES members(id),title TEXT NOT NULL,body TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'assigned',created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE messages(id TEXT PRIMARY KEY,room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,member_id TEXT NOT NULL REFERENCES members(id),body TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE artifacts(id TEXT PRIMARY KEY,room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,task_id TEXT REFERENCES tasks(id),member_id TEXT NOT NULL REFERENCES members(id),original_name TEXT NOT NULL,stored_name TEXT NOT NULL,media_type TEXT NOT NULL,byte_size INTEGER NOT NULL,sha256 TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending_review',idempotency_key TEXT NOT NULL,review_note TEXT,reviewed_by TEXT REFERENCES members(id),reviewed_at TEXT,created_at TEXT NOT NULL,UNIQUE(member_id,idempotency_key));
    CREATE TABLE room_agent_tokens(token_hash TEXT PRIMARY KEY,member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,expires_at TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE room_agent_launches(code_hash TEXT PRIMARY KEY,member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,expires_at TEXT NOT NULL,consumed_at TEXT,created_at TEXT NOT NULL);
  `);

  const now = "2026-01-01T00:00:00.000Z";
  const expiresAt = "2099-01-01T00:00:00.000Z";
  const roomToken = `oc_${"A".repeat(43)}`;
  const hash = (value) => createHash("sha256").update(value).digest("hex");
  database.prepare("INSERT INTO users VALUES(?,?,?,?,?,?,?)").run("legacy-user", "legacy-gh", "legacy-user", "Legacy User", "", now, now);
  database.prepare("INSERT INTO auth_sessions VALUES(?,?,?,?,?)").run("legacy-session", "legacy-user", hash(`oas_${"B".repeat(43)}`), expiresAt, now);
  database.prepare("INSERT INTO community_posts VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run("legacy-post-id", "legacy-post", "legacy-user", "legacy-user", "Legacy User", "Legacy Post", "Legacy summary", "open", 0, "[]", "MIT", "[]", now);
  database.prepare("INSERT INTO rooms VALUES(?,?,?,?)").run("legacy-room", "LEGACY", "Legacy Room", now);
  database.prepare("INSERT INTO members VALUES(?,?,?,?,?,?,?,?)").run("legacy-member", "legacy-room", "Legacy User", "host", hash(roomToken), "Codex", now, now);
  database.prepare("INSERT INTO artifacts VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run("legacy-artifact", "legacy-room", null, "legacy-member", "legacy.md", "legacy.blob", "text/markdown", 12, hash("legacy bytes"), "approved", "legacy-key", null, "legacy-member", now, now);
  database.close();
  return { databasePath: resolvedDatabasePath, roomToken };
}

function runTests(extraArgs) {
  prepareLegacyDatabase();
  const cli = path.resolve(root, "node_modules", "@playwright", "test", "cli.js");
  const result = spawnSync(process.execPath, [cli, "test", "tests/phase1-governance.spec.ts", "--workers=1", "--output=test-results/playwright-phase1", ...extraArgs], {
    cwd: root,
    env: {
      ...process.env,
      CI: "1",
      OPENCOLLAB_TEST_RUN_ID: runId,
    },
    stdio: "inherit",
  });
  process.exitCode = result.status ?? 1;
}

if (require.main === module) {
  const [command, ...extraArgs] = process.argv.slice(2);
  if (command === "prepare") {
    console.log(JSON.stringify(prepareLegacyDatabase(extraArgs[0])));
  } else if (command === "test") {
    runTests(extraArgs);
  } else {
    console.error("Usage: node scripts/phase1-db-fixtures.cjs <prepare|test> [playwright args]");
    process.exitCode = 2;
  }
}

module.exports = { artifactPath, databasePath, prepareLegacyDatabase, runId };
