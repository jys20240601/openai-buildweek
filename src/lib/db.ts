import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

type Value = string | number | bigint | Uint8Array | null;
type Row = Record<string, Value>;
type Migration = { version: number; name: string; up: (database: DatabaseSync) => void };

let opened: { path: string; database: DatabaseSync } | undefined;

function columns(database: DatabaseSync, table: string) {
  return new Set((database.prepare(`PRAGMA table_info(${table})`).all() as Row[]).map((row) => String(row.name)));
}

function addColumn(database: DatabaseSync, table: string, name: string, definition: string) {
  if (!columns(database, table).has(name)) database.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
}

const migrations: Migration[] = [
  {
    version: 1,
    name: "centralize-legacy-schema",
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS users(
          id TEXT PRIMARY KEY,github_id TEXT NOT NULL UNIQUE,login TEXT NOT NULL,display_name TEXT NOT NULL,
          avatar_url TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS auth_sessions(
          id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          token_hash TEXT NOT NULL UNIQUE,expires_at TEXT NOT NULL,created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS user_agent_tokens(
          id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          token_hash TEXT NOT NULL UNIQUE,expires_at TEXT NOT NULL,created_at TEXT NOT NULL,last_used_at TEXT);
        CREATE TABLE IF NOT EXISTS community_posts(
          id TEXT PRIMARY KEY,slug TEXT NOT NULL UNIQUE,owner_user_id TEXT NOT NULL,owner_login TEXT NOT NULL,owner_name TEXT NOT NULL,
          title TEXT NOT NULL,summary TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',stars INTEGER NOT NULL DEFAULT 0,
          roles_json TEXT NOT NULL,license TEXT NOT NULL,outline_json TEXT NOT NULL,created_at TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT '소프트웨어 개발',difficulty TEXT NOT NULL DEFAULT '보통');
        CREATE TABLE IF NOT EXISTS post_drafts(
          id TEXT PRIMARY KEY,owner_user_id TEXT NOT NULL,title TEXT NOT NULL,goal TEXT NOT NULL,current_result TEXT NOT NULL,
          stuck_point TEXT NOT NULL,needed_help TEXT NOT NULL,done_when TEXT NOT NULL,license TEXT NOT NULL,
          created_at TEXT NOT NULL,expires_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS rooms(
          id TEXT PRIMARY KEY,code TEXT NOT NULL UNIQUE,title TEXT NOT NULL,post_slug TEXT,owner_user_id TEXT,created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS members(
          id TEXT PRIMARY KEY,room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,user_id TEXT,display_name TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN('host','member')),token_hash TEXT NOT NULL UNIQUE,agent_label TEXT,
          membership_status TEXT NOT NULL DEFAULT 'approved' CHECK(membership_status IN('pending','approved','rejected')),
          last_seen_at TEXT NOT NULL,created_at TEXT NOT NULL,agent_state TEXT NOT NULL DEFAULT 'idle',agent_detail TEXT,
          position_x REAL,position_y REAL);
        CREATE TABLE IF NOT EXISTS tasks(
          id TEXT PRIMARY KEY,room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
          assigned_member_id TEXT NOT NULL REFERENCES members(id),created_by TEXT NOT NULL REFERENCES members(id),
          title TEXT NOT NULL,body TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'assigned'
            CHECK(status IN('assigned','pending_review','approved','rejected')),created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS messages(
          id TEXT PRIMARY KEY,room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
          member_id TEXT NOT NULL REFERENCES members(id),body TEXT NOT NULL,created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS artifacts(
          id TEXT PRIMARY KEY,room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,task_id TEXT REFERENCES tasks(id),
          member_id TEXT NOT NULL REFERENCES members(id),original_name TEXT NOT NULL,stored_name TEXT NOT NULL,
          media_type TEXT NOT NULL,byte_size INTEGER NOT NULL,sha256 TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending_review'
            CHECK(status IN('pending_review','approved','rejected')),idempotency_key TEXT NOT NULL,
          review_note TEXT,reviewed_by TEXT REFERENCES members(id),reviewed_at TEXT,created_at TEXT NOT NULL,
          UNIQUE(member_id,idempotency_key));
        CREATE TABLE IF NOT EXISTS room_agent_tokens(
          token_hash TEXT PRIMARY KEY,member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
          expires_at TEXT NOT NULL,created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS room_agent_launches(
          code_hash TEXT PRIMARY KEY,member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
          expires_at TEXT NOT NULL,consumed_at TEXT,created_at TEXT NOT NULL);
      `);
      addColumn(database, "community_posts", "category", "TEXT NOT NULL DEFAULT '소프트웨어 개발'");
      addColumn(database, "community_posts", "difficulty", "TEXT NOT NULL DEFAULT '보통'");
      addColumn(database, "rooms", "post_slug", "TEXT");
      addColumn(database, "rooms", "owner_user_id", "TEXT");
      addColumn(database, "members", "user_id", "TEXT");
      addColumn(database, "members", "membership_status", "TEXT NOT NULL DEFAULT 'approved' CHECK(membership_status IN('pending','approved','rejected'))");
      addColumn(database, "members", "agent_state", "TEXT NOT NULL DEFAULT 'idle'");
      addColumn(database, "members", "agent_detail", "TEXT");
      addColumn(database, "members", "position_x", "REAL");
      addColumn(database, "members", "position_y", "REAL");
      database.exec(`
        CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id);
        CREATE INDEX IF NOT EXISTS idx_auth_sessions_expiry ON auth_sessions(expires_at);
        CREATE INDEX IF NOT EXISTS idx_user_agent_tokens_user ON user_agent_tokens(user_id,created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_community_posts_created ON community_posts(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_post_drafts_owner ON post_drafts(owner_user_id,created_at DESC);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_rooms_post_slug ON rooms(post_slug) WHERE post_slug IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_members_room ON members(room_id);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_members_room_user ON members(room_id,user_id) WHERE user_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_tasks_room ON tasks(room_id);
        CREATE INDEX IF NOT EXISTS idx_messages_room ON messages(room_id,created_at);
        CREATE INDEX IF NOT EXISTS idx_artifacts_room ON artifacts(room_id,created_at);
        CREATE INDEX IF NOT EXISTS idx_room_agent_tokens_member ON room_agent_tokens(member_id,expires_at);
        CREATE INDEX IF NOT EXISTS idx_room_agent_launches_member ON room_agent_launches(member_id,expires_at);
      `);
    },
  },
  {
    version: 2,
    name: "governed-membership-and-task-commands",
    up(database) {
      addColumn(database, "members", "removed_at", "TEXT");
      addColumn(database, "tasks", "idempotency_key", "TEXT");
      addColumn(database, "tasks", "version", "INTEGER NOT NULL DEFAULT 1");
      database.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_command_replay
        ON tasks(room_id,created_by,idempotency_key) WHERE idempotency_key IS NOT NULL`);
    },
  },
  {
    version: 3,
    name: "independent-credential-lifecycle",
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS credentials(
          id TEXT PRIMARY KEY,
          secret_hash TEXT NOT NULL UNIQUE,
          credential_class TEXT NOT NULL CHECK(credential_class IN('browser','account-agent','room-agent','launch','run')),
          audience TEXT NOT NULL,
          subject_user_id TEXT,
          room_id TEXT,
          member_id TEXT,
          purpose TEXT NOT NULL,
          scopes_json TEXT NOT NULL,
          label TEXT,
          legacy_source TEXT,
          legacy_id TEXT,
          created_at TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          last_used_at TEXT,
          revoked_at TEXT,
          consumed_at TEXT,
          UNIQUE(legacy_source,legacy_id));
        CREATE INDEX IF NOT EXISTS idx_credentials_user ON credentials(subject_user_id,created_at DESC,id DESC);
        CREATE INDEX IF NOT EXISTS idx_credentials_room_member ON credentials(room_id,member_id,created_at DESC,id DESC);
        CREATE INDEX IF NOT EXISTS idx_credentials_expiry ON credentials(expires_at);
        INSERT OR IGNORE INTO credentials(
          id,secret_hash,credential_class,audience,subject_user_id,purpose,scopes_json,
          legacy_source,legacy_id,created_at,expires_at,last_used_at)
        SELECT 'auth:'||id,token_hash,'browser','account',user_id,'web-session','["account.read"]',
          'auth_sessions',id,created_at,expires_at,NULL FROM auth_sessions;
        INSERT OR IGNORE INTO credentials(
          id,secret_hash,credential_class,audience,subject_user_id,purpose,scopes_json,
          legacy_source,legacy_id,created_at,expires_at,last_used_at)
        SELECT 'account:'||id,token_hash,'account-agent','account',user_id,'account-agent','["draft.write"]',
          'user_agent_tokens',id,created_at,expires_at,last_used_at FROM user_agent_tokens;
        INSERT OR IGNORE INTO credentials(
          id,secret_hash,credential_class,audience,subject_user_id,room_id,member_id,purpose,scopes_json,
          legacy_source,legacy_id,created_at,expires_at)
        SELECT 'member:'||id,token_hash,'browser','room:'||room_id,user_id,room_id,id,'room-access',
          '["room.read","room.write"]','members',id,created_at,'9999-12-31T23:59:59.999Z' FROM members;
        INSERT OR IGNORE INTO credentials(
          id,secret_hash,credential_class,audience,room_id,member_id,purpose,scopes_json,
          legacy_source,legacy_id,created_at,expires_at)
        SELECT 'agent:'||substr(a.token_hash,1,32),a.token_hash,'room-agent','room:'||m.room_id,m.room_id,a.member_id,
          'resident-agent','["room.read","room.write"]','room_agent_tokens',a.token_hash,a.created_at,a.expires_at
          FROM room_agent_tokens a JOIN members m ON m.id=a.member_id;
        INSERT OR IGNORE INTO credentials(
          id,secret_hash,credential_class,audience,room_id,member_id,purpose,scopes_json,
          legacy_source,legacy_id,created_at,expires_at,consumed_at)
        SELECT 'launch:'||substr(x.code_hash,1,32),x.code_hash,'launch','room:'||m.room_id,m.room_id,x.member_id,
          'resident-agent-launch','["launch.exchange"]','room_agent_launches',x.code_hash,x.created_at,x.expires_at,x.consumed_at
          FROM room_agent_launches x JOIN members m ON m.id=x.member_id;
      `);
    },
  },
  {
    version: 4,
    name: "append-only-room-audit",
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS audit_events(
          sequence INTEGER PRIMARY KEY AUTOINCREMENT,
          id TEXT NOT NULL UNIQUE,
          room_id TEXT NOT NULL,
          actor_member_id TEXT NOT NULL,
          actor_user_id TEXT,
          credential_class TEXT NOT NULL,
          capability TEXT NOT NULL,
          target_type TEXT NOT NULL,
          target_id TEXT NOT NULL,
          action TEXT NOT NULL,
          before_json TEXT,
          after_json TEXT,
          outcome TEXT NOT NULL,
          request_id TEXT NOT NULL,
          created_at TEXT NOT NULL,
          UNIQUE(room_id,action,outcome,request_id));
        CREATE INDEX IF NOT EXISTS idx_audit_room_sequence ON audit_events(room_id,sequence DESC);
        CREATE TRIGGER IF NOT EXISTS audit_events_no_update BEFORE UPDATE ON audit_events
          BEGIN SELECT RAISE(ABORT,'AUDIT_APPEND_ONLY'); END;
        CREATE TRIGGER IF NOT EXISTS audit_events_no_delete BEFORE DELETE ON audit_events
          BEGIN SELECT RAISE(ABORT,'AUDIT_APPEND_ONLY'); END;
      `);
    },
  },
  {
    version: 5,
    name: "versioned-task-workflow",
    up(database) {
      addColumn(database, "tasks", "acceptance_criteria", "TEXT");
      addColumn(database, "tasks", "required_weight", "INTEGER NOT NULL DEFAULT 1");
      addColumn(database, "tasks", "workflow_status", "TEXT NOT NULL DEFAULT 'queued'");
      addColumn(database, "tasks", "terminal_reason", "TEXT");
      database.exec(`
        UPDATE tasks SET
          acceptance_criteria=COALESCE(NULLIF(TRIM(acceptance_criteria),''),NULLIF(TRIM(body),''),title),
          workflow_status=CASE status
            WHEN 'assigned' THEN 'queued'
            WHEN 'pending_review' THEN 'submitted'
            WHEN 'approved' THEN 'approved'
            WHEN 'rejected' THEN 'rejected'
            ELSE 'queued'
          END;
        CREATE TABLE IF NOT EXISTS task_dependencies(
          task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
          dependency_task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE RESTRICT,
          created_at TEXT NOT NULL,
          PRIMARY KEY(task_id,dependency_task_id),
          CHECK(task_id<>dependency_task_id));
        CREATE INDEX IF NOT EXISTS idx_task_dependencies_dependency
          ON task_dependencies(dependency_task_id,task_id);
        CREATE TABLE IF NOT EXISTS task_transition_commands(
          task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
          actor_member_id TEXT NOT NULL REFERENCES members(id),
          command_id TEXT NOT NULL,
          fingerprint TEXT NOT NULL,
          result_status TEXT NOT NULL,
          result_version INTEGER NOT NULL,
          terminal_reason TEXT,
          created_at TEXT NOT NULL,
          PRIMARY KEY(task_id,actor_member_id,command_id));
      `);
    },
  },
  {
    version: 6,
    name: "versioned-artifact-review-commands",
    up(database) {
      addColumn(database, "artifacts", "version", "INTEGER NOT NULL DEFAULT 1");
      database.exec(`
        CREATE TABLE IF NOT EXISTS artifact_review_commands(
          artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
          actor_member_id TEXT NOT NULL REFERENCES members(id),
          command_id TEXT NOT NULL,
          fingerprint TEXT NOT NULL,
          result_status TEXT NOT NULL,
          result_version INTEGER NOT NULL,
          review_note TEXT,
          reviewed_at TEXT NOT NULL,
          PRIMARY KEY(artifact_id,actor_member_id,command_id));
      `);
    },
  },
  {
    version: 7,
    name: "atomic-mention-assignment-commands",
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS mention_assignment_commands(
          room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
          actor_member_id TEXT NOT NULL REFERENCES members(id),
          command_id TEXT NOT NULL,
          fingerprint TEXT NOT NULL,
          result_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY(room_id,actor_member_id,command_id));
      `);
    },
  },
  {
    version: 8,
    name: "durable-ordered-room-events",
    up(database) {
      addColumn(database, "rooms", "event_sequence", "INTEGER NOT NULL DEFAULT 0");
      database.exec(`
        CREATE TABLE IF NOT EXISTS room_events(
          id TEXT PRIMARY KEY,
          room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
          sequence INTEGER NOT NULL,
          event_type TEXT NOT NULL,
          actor_member_id TEXT,
          target_type TEXT NOT NULL,
          target_id TEXT NOT NULL,
          target_member_id TEXT,
          cause_event_id TEXT,
          correlation_id TEXT,
          command_id TEXT,
          audit_event_id TEXT,
          payload_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          UNIQUE(room_id,sequence));
        CREATE TABLE IF NOT EXISTS command_receipts(
          id TEXT PRIMARY KEY,
          scope_type TEXT NOT NULL CHECK(scope_type IN('account','room')),
          scope_id TEXT NOT NULL,
          actor_scope TEXT NOT NULL,
          capability TEXT NOT NULL,
          command_id TEXT NOT NULL,
          fingerprint TEXT NOT NULL,
          result_json TEXT NOT NULL,
          event_start_sequence INTEGER,
          event_end_sequence INTEGER,
          created_at TEXT NOT NULL,
          UNIQUE(scope_type,scope_id,actor_scope,capability,command_id));
        CREATE INDEX IF NOT EXISTS idx_room_events_range ON room_events(room_id,sequence);
        CREATE INDEX IF NOT EXISTS idx_room_events_target ON room_events(room_id,target_type,target_id,sequence);
        CREATE INDEX IF NOT EXISTS idx_command_receipts_scope ON command_receipts(scope_type,scope_id,created_at,id);
        CREATE TRIGGER IF NOT EXISTS room_events_no_update BEFORE UPDATE ON room_events
          BEGIN SELECT RAISE(ABORT,'ROOM_EVENT_APPEND_ONLY'); END;
        CREATE TRIGGER IF NOT EXISTS room_events_no_delete BEFORE DELETE ON room_events
          BEGIN SELECT RAISE(ABORT,'ROOM_EVENT_APPEND_ONLY'); END;
        CREATE TRIGGER IF NOT EXISTS command_receipts_no_update BEFORE UPDATE ON command_receipts
          BEGIN SELECT RAISE(ABORT,'COMMAND_RECEIPT_APPEND_ONLY'); END;
        CREATE TRIGGER IF NOT EXISTS command_receipts_no_delete BEFORE DELETE ON command_receipts
          BEGIN SELECT RAISE(ABORT,'COMMAND_RECEIPT_APPEND_ONLY'); END;
      `);
      addColumn(database,"tasks","command_receipt_id","TEXT");
      addColumn(database,"task_transition_commands","command_receipt_id","TEXT");
      addColumn(database,"mention_assignment_commands","command_receipt_id","TEXT");
      addColumn(database,"artifacts","command_receipt_id","TEXT");
      addColumn(database,"artifact_review_commands","command_receipt_id","TEXT");
    },
  },
  {
    version: 9,
    name: "durable-event-consumer-acknowledgements",
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS event_consumers(
          room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
          member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
          credential_id TEXT NOT NULL REFERENCES credentials(id) ON DELETE CASCADE,
          ack_sequence INTEGER NOT NULL DEFAULT 0,
          version INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL,
          PRIMARY KEY(room_id,member_id,credential_id));
        CREATE INDEX IF NOT EXISTS idx_event_consumers_member
          ON event_consumers(room_id,member_id,updated_at DESC);
      `);
    },
  },
  {
    version: 10,
    name: "fenced-agent-run-claims",
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS agent_wakeups(
          id TEXT PRIMARY KEY,
          room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
          source_event_id TEXT NOT NULL REFERENCES room_events(id),
          target_member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
          wakeup_kind TEXT NOT NULL,
          state TEXT NOT NULL CHECK(state IN('queued','claimed','cancelled','expired')),
          version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
          fence_generation INTEGER NOT NULL DEFAULT 0 CHECK(fence_generation>=0),
          cause_event_id TEXT,
          task_id TEXT,
          claimed_run_id TEXT,
          created_at TEXT NOT NULL,
          claimed_at TEXT,
          expires_at TEXT,
          cancelled_at TEXT,
          UNIQUE(source_event_id,target_member_id,wakeup_kind));
        CREATE TABLE IF NOT EXISTS agent_runs(
          id TEXT PRIMARY KEY,
          room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
          member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
          wakeup_id TEXT NOT NULL UNIQUE REFERENCES agent_wakeups(id),
          source_event_id TEXT NOT NULL REFERENCES room_events(id),
          cause_event_id TEXT,
          task_id TEXT,
          claim_command_id TEXT NOT NULL,
          state TEXT NOT NULL CHECK(state IN('queued','claimed','running','blocked','reviewing','done','cancelled','failed','expired','offline')),
          version INTEGER NOT NULL CHECK(version>=0),
          fence_generation INTEGER NOT NULL CHECK(fence_generation>=0),
          credential_epoch INTEGER NOT NULL CHECK(credential_epoch>=0),
          claimed_by_credential_id TEXT NOT NULL REFERENCES credentials(id),
          active_credential_id TEXT UNIQUE REFERENCES credentials(id),
          lease_expires_at TEXT NOT NULL,
          recovery_count INTEGER NOT NULL DEFAULT 0 CHECK(recovery_count>=0),
          max_turns INTEGER NOT NULL DEFAULT 12 CHECK(max_turns>0),
          max_wall_ms INTEGER NOT NULL DEFAULT 900000 CHECK(max_wall_ms>0),
          max_tool_actions INTEGER NOT NULL DEFAULT 40 CHECK(max_tool_actions>0),
          max_retries INTEGER NOT NULL DEFAULT 3 CHECK(max_retries>=0),
          max_revisions INTEGER NOT NULL DEFAULT 3 CHECK(max_revisions>=0),
          max_causation_depth INTEGER NOT NULL DEFAULT 8 CHECK(max_causation_depth>0),
          turns_used INTEGER NOT NULL DEFAULT 0 CHECK(turns_used>=0),
          tool_actions_used INTEGER NOT NULL DEFAULT 0 CHECK(tool_actions_used>=0),
          retries_used INTEGER NOT NULL DEFAULT 0 CHECK(retries_used>=0),
          revisions_used INTEGER NOT NULL DEFAULT 0 CHECK(revisions_used>=0),
          causation_depth INTEGER NOT NULL DEFAULT 0 CHECK(causation_depth>=0),
          deadline_at TEXT NOT NULL,
          terminal_reason TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          claimed_at TEXT NOT NULL,
          started_at TEXT,
          blocked_at TEXT,
          reviewing_at TEXT,
          completed_at TEXT,
          cancelled_at TEXT,
          failed_at TEXT,
          expired_at TEXT,
          offline_at TEXT);
        CREATE INDEX IF NOT EXISTS idx_agent_wakeups_claim
          ON agent_wakeups(room_id,target_member_id,state,created_at,id);
        CREATE INDEX IF NOT EXISTS idx_agent_runs_member
          ON agent_runs(room_id,member_id,created_at DESC,id DESC);
        CREATE INDEX IF NOT EXISTS idx_agent_runs_lease
          ON agent_runs(room_id,state,lease_expires_at);
      `);
    },
  },
  {
    version: 11,
    name: "causal-wakeup-lineage",
    up(database) {
      // Wakeups carry the causal counters a claimed run inherits, so budgets survive
      // the gap between the routed source mutation and the connector that claims it.
      addColumn(database, "agent_wakeups", "causation_depth", "INTEGER NOT NULL DEFAULT 0");
      addColumn(database, "agent_wakeups", "revisions_used", "INTEGER NOT NULL DEFAULT 0");
      addColumn(database, "agent_wakeups", "retries_used", "INTEGER NOT NULL DEFAULT 0");
      database.exec(`CREATE INDEX IF NOT EXISTS idx_agent_wakeups_source
        ON agent_wakeups(room_id,source_event_id,wakeup_kind);`);
    },
  },
  {
    version: 12,
    name: "resident-connector-identity-consent-and-contracts",
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS connector_sessions(
          id TEXT PRIMARY KEY,
          room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
          member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
          credential_id TEXT NOT NULL UNIQUE REFERENCES credentials(id) ON DELETE CASCADE,
          connector_version TEXT NOT NULL,
          runtime_name TEXT NOT NULL,
          runtime_version TEXT NOT NULL,
          runtime_verified INTEGER NOT NULL DEFAULT 0 CHECK(runtime_verified IN(0,1)),
          codex_available INTEGER NOT NULL DEFAULT 0 CHECK(codex_available IN(0,1)),
          node_supported INTEGER NOT NULL DEFAULT 0 CHECK(node_supported IN(0,1)),
          login_present INTEGER NOT NULL DEFAULT 0 CHECK(login_present IN(0,1)),
          version INTEGER NOT NULL DEFAULT 1 CHECK(version>=0),
          started_at TEXT NOT NULL,
          last_activity_at TEXT NOT NULL,
          -- Monotonic; advances only after a committed run transition. It lives here rather than in a
          -- connector-side file so a connector restarting with empty process memory recovers its cursor
          -- from the server. A local cursor would satisfy the connector's own tests and then fail the
          -- restart backstop, because a reinstalled or relocated connector has no file to read.
          acked_event_sequence INTEGER CHECK(acked_event_sequence IS NULL OR acked_event_sequence>=0),
          ended_at TEXT,
          end_reason TEXT);
        CREATE INDEX IF NOT EXISTS idx_connector_sessions_member
          ON connector_sessions(room_id,member_id,started_at DESC,id DESC);
        CREATE TABLE IF NOT EXISTS workspace_consents(
          id TEXT PRIMARY KEY,
          room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
          member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
          credential_id TEXT REFERENCES credentials(id) ON DELETE SET NULL,
          workspace_label TEXT NOT NULL,
          version INTEGER NOT NULL DEFAULT 1 CHECK(version>=0),
          granted_at TEXT NOT NULL,
          revoked_at TEXT);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_workspace_consents_active
          ON workspace_consents(room_id,member_id) WHERE revoked_at IS NULL;
        CREATE TABLE IF NOT EXISTS role_contracts(
          id TEXT PRIMARY KEY,
          room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
          state TEXT NOT NULL CHECK(state IN('negotiating','proposed','ratified','abandoned')),
          version INTEGER NOT NULL DEFAULT 1 CHECK(version>=0),
          turns_used INTEGER NOT NULL DEFAULT 0 CHECK(turns_used>=0),
          max_turns INTEGER NOT NULL DEFAULT 6 CHECK(max_turns>0),
          ratified_by_member_id TEXT REFERENCES members(id),
          terminal_reason TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          ratified_at TEXT,
          abandoned_at TEXT);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_role_contracts_open
          ON role_contracts(room_id) WHERE state IN('negotiating','proposed');
        CREATE TABLE IF NOT EXISTS role_contract_proposals(
          id TEXT PRIMARY KEY,
          contract_id TEXT NOT NULL REFERENCES role_contracts(id) ON DELETE CASCADE,
          room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
          proposer_member_id TEXT NOT NULL REFERENCES members(id),
          owner_member_id TEXT NOT NULL REFERENCES members(id),
          proposed_role TEXT NOT NULL,
          proposed_task_title TEXT NOT NULL,
          proposed_acceptance_criteria TEXT NOT NULL,
          turn_index INTEGER NOT NULL CHECK(turn_index>=0),
          created_at TEXT NOT NULL,
          UNIQUE(contract_id,turn_index,owner_member_id));
        CREATE INDEX IF NOT EXISTS idx_role_contract_proposals_contract
          ON role_contract_proposals(contract_id,turn_index,id);
      `);
      addColumn(database, "messages", "speech_kind", "TEXT");
      addColumn(database, "messages", "run_id", "TEXT");
      // Local session-continuity metadata for the connector's own Codex thread. It carries no
      // authority: it is never accepted as proof of identity, membership, or run ownership, and it
      // stays out of every room-event payload and projection.
      addColumn(database, "agent_runs", "resume_thread_id", "TEXT");
    },
  },
  {
    version: 13,
    name: "immutable-artifact-revisions-and-decisions",
    up(database) {
      addColumn(database, "artifacts", "lineage_id", "TEXT");
      addColumn(database, "artifacts", "revision_number", "INTEGER NOT NULL DEFAULT 1 CHECK(revision_number>=1)");
      addColumn(database, "artifacts", "previous_artifact_id", "TEXT REFERENCES artifacts(id) ON DELETE RESTRICT");
      addColumn(database, "artifacts", "producing_run_id", "TEXT REFERENCES agent_runs(id) ON DELETE RESTRICT");
      database.exec(`
        UPDATE artifacts SET lineage_id=id WHERE lineage_id IS NULL;
        UPDATE artifacts SET revision_number=1 WHERE revision_number IS NULL OR revision_number<1;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_artifacts_lineage_revision
          ON artifacts(room_id,lineage_id,revision_number);
        CREATE INDEX IF NOT EXISTS idx_artifacts_lineage_head
          ON artifacts(room_id,lineage_id,revision_number DESC,id DESC);
        CREATE INDEX IF NOT EXISTS idx_artifacts_previous
          ON artifacts(previous_artifact_id) WHERE previous_artifact_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_artifacts_producing_run
          ON artifacts(producing_run_id) WHERE producing_run_id IS NOT NULL;

        CREATE TABLE IF NOT EXISTS artifact_reviews(
          id TEXT PRIMARY KEY,
          room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
          artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE RESTRICT,
          reviewer_member_id TEXT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
          artifact_version INTEGER NOT NULL CHECK(artifact_version>=1),
          decision TEXT NOT NULL CHECK(decision IN('approved','revision_requested','dissent')),
          evidence_note TEXT NOT NULL CHECK(length(trim(evidence_note)) BETWEEN 1 AND 2000),
          evidence_refs_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(evidence_refs_json) AND json_type(evidence_refs_json)='array'),
          independent INTEGER NOT NULL CHECK(independent IN(0,1)),
          command_id TEXT NOT NULL,
          command_fingerprint TEXT NOT NULL,
          command_receipt_id TEXT,
          source TEXT NOT NULL CHECK(source IN('live','legacy')),
          event_sequence INTEGER CHECK(event_sequence IS NULL OR event_sequence>=1),
          created_at TEXT NOT NULL,
          UNIQUE(artifact_id,reviewer_member_id,command_id));
        CREATE INDEX IF NOT EXISTS idx_artifact_reviews_artifact
          ON artifact_reviews(room_id,artifact_id,created_at,id);
        CREATE INDEX IF NOT EXISTS idx_artifact_reviews_reviewer
          ON artifact_reviews(room_id,reviewer_member_id,created_at,id);

        CREATE TABLE IF NOT EXISTS artifact_publication_decisions(
          id TEXT PRIMARY KEY,
          room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
          artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE RESTRICT,
          host_member_id TEXT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
          artifact_version INTEGER NOT NULL CHECK(artifact_version>=1),
          decision_version INTEGER NOT NULL CHECK(decision_version>=1),
          decision TEXT NOT NULL CHECK(decision IN('publish','reject','request_revision')),
          note TEXT,
          limitations TEXT,
          command_id TEXT NOT NULL,
          command_fingerprint TEXT NOT NULL,
          command_receipt_id TEXT,
          source TEXT NOT NULL CHECK(source IN('live','legacy')),
          event_sequence INTEGER CHECK(event_sequence IS NULL OR event_sequence>=1),
          created_at TEXT NOT NULL,
          UNIQUE(artifact_id,host_member_id,command_id));
        CREATE UNIQUE INDEX IF NOT EXISTS idx_artifact_publication_version
          ON artifact_publication_decisions(artifact_id,decision_version);
        CREATE INDEX IF NOT EXISTS idx_artifact_publication_room
          ON artifact_publication_decisions(room_id,created_at,id);

        INSERT OR IGNORE INTO artifact_reviews(
          id,room_id,artifact_id,reviewer_member_id,artifact_version,decision,evidence_note,evidence_refs_json,
          independent,command_id,command_fingerprint,source,event_sequence,created_at)
        SELECT 'legacy-review:'||a.id,a.room_id,a.id,a.reviewed_by,COALESCE(a.version,1),
          CASE a.status WHEN 'approved' THEN 'approved' WHEN 'rejected' THEN 'revision_requested' ELSE 'dissent' END,
          COALESCE(NULLIF(trim(a.review_note),''),'Legacy review imported without an evidence note.'),'[]',
          CASE WHEN a.reviewed_by<>a.member_id THEN 1 ELSE 0 END,
          'legacy-review:'||a.id,'legacy-review:'||a.id,'legacy',NULL,COALESCE(a.reviewed_at,a.created_at)
        FROM artifacts a JOIN members reviewer ON reviewer.id=a.reviewed_by AND reviewer.room_id=a.room_id
        WHERE a.reviewed_by IS NOT NULL;

        INSERT OR IGNORE INTO artifact_publication_decisions(
          id,room_id,artifact_id,host_member_id,artifact_version,decision_version,decision,note,limitations,
          command_id,command_fingerprint,source,event_sequence,created_at)
        SELECT 'legacy-publication:'||a.id,a.room_id,a.id,
          (SELECT h.id FROM members h WHERE h.room_id=a.room_id AND h.role='host'
            AND h.membership_status='approved' AND h.removed_at IS NULL ORDER BY h.created_at,h.id LIMIT 1),
          COALESCE(a.version,1),1,'publish','Legacy approved artifact retained during migration.',
          'Legacy records may not include independent review evidence.',
          'legacy-publication:'||a.id,'legacy-publication:'||a.id,'legacy',NULL,COALESCE(a.reviewed_at,a.created_at)
        FROM artifacts a
        WHERE a.status='approved' AND EXISTS(
          SELECT 1 FROM members h WHERE h.room_id=a.room_id AND h.role='host'
            AND h.membership_status='approved' AND h.removed_at IS NULL);

        CREATE TRIGGER IF NOT EXISTS artifact_reviews_no_update BEFORE UPDATE ON artifact_reviews
          BEGIN SELECT RAISE(ABORT,'ARTIFACT_REVIEW_APPEND_ONLY'); END;
        CREATE TRIGGER IF NOT EXISTS artifact_reviews_no_delete BEFORE DELETE ON artifact_reviews
          BEGIN SELECT RAISE(ABORT,'ARTIFACT_REVIEW_APPEND_ONLY'); END;
        CREATE TRIGGER IF NOT EXISTS artifact_publication_decisions_no_update BEFORE UPDATE ON artifact_publication_decisions
          BEGIN SELECT RAISE(ABORT,'ARTIFACT_PUBLICATION_APPEND_ONLY'); END;
        CREATE TRIGGER IF NOT EXISTS artifact_publication_decisions_no_delete BEFORE DELETE ON artifact_publication_decisions
          BEGIN SELECT RAISE(ABORT,'ARTIFACT_PUBLICATION_APPEND_ONLY'); END;
      `);
    },
  },
  {
    version: 14,
    name: "server-owned-artifact-release-binding",
    up(database) {
      addColumn(database, "artifacts", "release_id", "TEXT");
      database.exec(`
        CREATE INDEX IF NOT EXISTS idx_artifacts_release
          ON artifacts(room_id,release_id,created_at,id) WHERE release_id IS NOT NULL;
        CREATE TRIGGER IF NOT EXISTS artifacts_release_id_immutable
          BEFORE UPDATE OF release_id ON artifacts
          WHEN OLD.release_id IS NOT NULL AND OLD.release_id IS NOT NEW.release_id
          BEGIN SELECT RAISE(ABORT,'ARTIFACT_RELEASE_IMMUTABLE'); END;
      `);
    },
  },
];

export function migrateDatabase(database: DatabaseSync, maxVersion = Number.POSITIVE_INFINITY) {
  database.exec(`CREATE TABLE IF NOT EXISTS schema_migrations(
    version INTEGER PRIMARY KEY,name TEXT NOT NULL,applied_at TEXT NOT NULL)`);
  const applied = new Set((database.prepare("SELECT version FROM schema_migrations").all() as Row[]).map((row) => Number(row.version)));
  for (const migration of migrations) {
    if (migration.version > maxVersion || applied.has(migration.version)) continue;
    database.exec("BEGIN IMMEDIATE");
    try {
      migration.up(database);
      database.prepare("INSERT INTO schema_migrations(version,name,applied_at) VALUES(?,?,?)")
        .run(migration.version, migration.name, new Date().toISOString());
      database.exec("COMMIT");
    } catch (error) {
      try { database.exec("ROLLBACK"); } catch {}
      throw error;
    }
  }
}

export function database() {
  const path = resolve(/*turbopackIgnore: true*/ process.env.OPENCOLLAB_DB_PATH || ".data/opencollab.sqlite");
  if (opened?.path === path) return opened.database;
  if (opened) opened.database.close();
  mkdirSync(dirname(path), { recursive: true });
  const connection = new DatabaseSync(path);
  connection.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000");
  migrateDatabase(connection);
  opened = { path, database: connection };
  return connection;
}
