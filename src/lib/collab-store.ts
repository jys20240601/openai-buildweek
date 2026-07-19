import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";

type Value = string | number | bigint | Uint8Array | null;
type Row = Record<string, Value>;
export type RoomAuth = { memberId: string; roomId: string; code: string; displayName: string; role: "host" | "member" };
export type ArtifactInput = { taskId?: string; fileName: string; mediaType: string; content: Buffer; idempotencyKey: string };
export const AGENT_STATES = ["idle", "working", "researching", "meeting", "error", "done"] as const;
export type AgentState = typeof AGENT_STATES[number];
export type PresenceInput = { agentLabel?: string; state?: AgentState; detail?: string; position?: { x: number; y: number } };
export const MAX_ARTIFACT_BYTES = 5 * 1024 * 1024;
export const MEDIA_TYPES = ["text/plain", "text/markdown", "application/json", "text/x-diff", "image/png", "image/jpeg", "image/webp"] as const;

export function decodeBase64Artifact(value: string) {
  const normalized = value.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(padded)) throw new Error("INVALID_ARTIFACT");
  return Buffer.from(padded, "base64");
}

let database: DatabaseSync | undefined;
const isoNow = () => new Date().toISOString();
const tokenHash = (value: string) => createHash("sha256").update(value).digest("hex");
const newToken = () => `oc_${randomBytes(32).toString("base64url")}`;
const newAgentToken = () => `oca_${randomBytes(32).toString("base64url")}`;
const newAgentLaunch = () => `ocl_${randomBytes(32).toString("base64url")}`;
const asString = (value: Value | undefined) => value == null ? "" : String(value);

function db() {
  if (database) return database;
  const path = resolve(/*turbopackIgnore: true*/ process.env.OPENCOLLAB_DB_PATH || ".data/opencollab.sqlite");
  mkdirSync(dirname(path), { recursive: true });
  // ponytail: DatabaseSync fits the <50-seat LAN MVP; switch to async Postgres before public scale.
  database = new DatabaseSync(path);
  database.exec(`
    PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY,code TEXT NOT NULL UNIQUE,title TEXT NOT NULL,post_slug TEXT,owner_user_id TEXT,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS members(
      id TEXT PRIMARY KEY,room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,user_id TEXT,display_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN('host','member')),token_hash TEXT NOT NULL UNIQUE,agent_label TEXT,
      membership_status TEXT NOT NULL DEFAULT 'approved' CHECK(membership_status IN('pending','approved','rejected')),
      last_seen_at TEXT NOT NULL,created_at TEXT NOT NULL);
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
    CREATE INDEX IF NOT EXISTS idx_members_room ON members(room_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_room ON tasks(room_id);
    CREATE INDEX IF NOT EXISTS idx_messages_room ON messages(room_id,created_at);
    CREATE INDEX IF NOT EXISTS idx_artifacts_room ON artifacts(room_id,created_at);
    CREATE INDEX IF NOT EXISTS idx_room_agent_tokens_member ON room_agent_tokens(member_id,expires_at);
    CREATE INDEX IF NOT EXISTS idx_room_agent_launches_member ON room_agent_launches(member_id,expires_at);
  `);
  const roomColumns = new Set((database.prepare("PRAGMA table_info(rooms)").all() as Row[]).map((column) => asString(column.name)));
  if (!roomColumns.has("post_slug")) database.exec("ALTER TABLE rooms ADD COLUMN post_slug TEXT");
  if (!roomColumns.has("owner_user_id")) database.exec("ALTER TABLE rooms ADD COLUMN owner_user_id TEXT");
  database.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_rooms_post_slug ON rooms(post_slug) WHERE post_slug IS NOT NULL");
  const memberColumns = new Set((database.prepare("PRAGMA table_info(members)").all() as Row[]).map((column) => asString(column.name)));
  if (!memberColumns.has("membership_status")) database.exec("ALTER TABLE members ADD COLUMN membership_status TEXT NOT NULL DEFAULT 'approved' CHECK(membership_status IN('pending','approved','rejected'))");
  if (!memberColumns.has("user_id")) database.exec("ALTER TABLE members ADD COLUMN user_id TEXT");
  database.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_members_room_user ON members(room_id,user_id) WHERE user_id IS NOT NULL");
  if (!memberColumns.has("agent_state")) database.exec("ALTER TABLE members ADD COLUMN agent_state TEXT NOT NULL DEFAULT 'idle'");
  if (!memberColumns.has("agent_detail")) database.exec("ALTER TABLE members ADD COLUMN agent_detail TEXT");
  if (!memberColumns.has("position_x")) database.exec("ALTER TABLE members ADD COLUMN position_x REAL");
  if (!memberColumns.has("position_y")) database.exec("ALTER TABLE members ADD COLUMN position_y REAL");
  return database;
}

function roomCode() {
  for (let tries = 0; tries < 12; tries++) {
    const code = randomBytes(5).toString("base64url").replace(/[-_]/g, "").slice(0, 6).toUpperCase();
    if (/^[A-Z0-9]{6}$/.test(code) && !db().prepare("SELECT 1 FROM rooms WHERE code=?").get(code)) return code;
  }
  throw new Error("CODE_ALLOCATION_FAILED");
}

const memberView = (member: Row) => ({
  id: asString(member.id), displayName: asString(member.display_name), role: asString(member.role),
  agentLabel: asString(member.agent_label) || null, lastSeenAt: asString(member.last_seen_at),
  agentState: (AGENT_STATES.includes(asString(member.agent_state) as AgentState) ? asString(member.agent_state) : "idle") as AgentState,
  agentDetail: asString(member.agent_detail) || null,
  position: typeof member.position_x === "number" && typeof member.position_y === "number" ? { x: member.position_x, y: member.position_y } : null,
  online: Date.now() - Date.parse(asString(member.last_seen_at)) < 60_000,
});
const taskView = (task: Row) => ({
  id: asString(task.id), assignedMemberId: asString(task.assigned_member_id), createdBy: asString(task.created_by),
  title: asString(task.title), body: asString(task.body), status: asString(task.status),
  createdAt: asString(task.created_at), updatedAt: asString(task.updated_at),
});
const messageView = (message: Row) => ({
  id: asString(message.id), memberId: asString(message.member_id), authorName: asString(message.author_name),
  body: asString(message.body), createdAt: asString(message.created_at),
});
const artifactView = (artifact: Row) => ({
  id: asString(artifact.id), taskId: asString(artifact.task_id) || null, memberId: asString(artifact.member_id),
  authorName: asString(artifact.author_name), fileName: asString(artifact.original_name), mediaType: asString(artifact.media_type),
  byteSize: Number(artifact.byte_size), sha256: asString(artifact.sha256), status: asString(artifact.status),
  approved: artifact.status === "approved", reviewNote: asString(artifact.review_note) || null,
  createdAt: asString(artifact.created_at), reviewedAt: asString(artifact.reviewed_at) || null,
});

export function createRoom(title: string, hostName: string) {
  const createdAt = isoNow(), room = { id: randomUUID(), code: roomCode(), title, createdAt };
  const member = { id: randomUUID(), displayName: hostName, role: "host" as const, online: true };
  const token = newToken();
  db().exec("BEGIN IMMEDIATE");
  try {
    db().prepare("INSERT INTO rooms(id,code,title,created_at) VALUES(?,?,?,?)").run(room.id,room.code,room.title,createdAt);
    db().prepare("INSERT INTO members(id,room_id,display_name,role,token_hash,last_seen_at,created_at) VALUES(?,?,?,?,?,?,?)")
      .run(member.id,room.id,member.displayName,member.role,tokenHash(token),createdAt,createdAt);
    db().exec("COMMIT");
  } catch (error) { try { db().exec("ROLLBACK"); } catch {} throw error; }
  return { room: { ...room, hostMemberId: member.id }, member, token };
}

export function joinRoom(code: string, displayName: string, agentLabel?: string) {
  const room = db().prepare("SELECT id,code,title,created_at FROM rooms WHERE code=?").get(code) as Row | undefined;
  if (!room) return undefined;
  const createdAt = isoNow(), member = { id: randomUUID(), displayName, role: "member" as const, agentLabel: agentLabel || null, online: true };
  const token = newToken();
  db().prepare("INSERT INTO members(id,room_id,display_name,role,token_hash,agent_label,last_seen_at,created_at) VALUES(?,?,?,?,?,?,?,?)")
    .run(member.id,asString(room.id),displayName,member.role,tokenHash(token),member.agentLabel,createdAt,createdAt);
  return { room: { id: asString(room.id), code: asString(room.code), title: asString(room.title), createdAt: asString(room.created_at) }, member, token };
}

export function joinPostRoom(postSlug: string, title: string, user: { id:string; displayName:string }, agentLabel?: string, ownerUserId?: string) {
  const createdAt = isoNow(), token = newToken();
  let room: Row | undefined, member: Row | undefined;
  db().exec("BEGIN IMMEDIATE");
  try {
    room = db().prepare("SELECT * FROM rooms WHERE post_slug=?").get(postSlug) as Row | undefined;
    if (!room) {
      room = { id:randomUUID(), code:roomCode(), title, post_slug:postSlug, owner_user_id:ownerUserId || null, created_at:createdAt };
      db().prepare("INSERT INTO rooms(id,code,title,post_slug,owner_user_id,created_at) VALUES(?,?,?,?,?,?)")
        .run(room.id,room.code,room.title,room.post_slug,room.owner_user_id,room.created_at);
    } else if (ownerUserId && !room.owner_user_id) {
      db().prepare("UPDATE rooms SET owner_user_id=? WHERE id=?").run(ownerUserId,room.id);
      db().prepare("UPDATE members SET role='member',membership_status='pending' WHERE room_id=? AND role='host'").run(room.id);
      room.owner_user_id=ownerUserId;
    }
    member = db().prepare("SELECT * FROM members WHERE room_id=? AND user_id=?").get(room.id,user.id) as Row|undefined;
    const isOwner=!!room.owner_user_id && asString(room.owner_user_id)===user.id;
    const hasHost=!!db().prepare("SELECT 1 FROM members WHERE room_id=? AND role='host' AND membership_status='approved'").get(room.id);
    const role:RoomAuth["role"]=isOwner||(!room.owner_user_id&&!hasHost)?"host":member?.role==="host"?"host":"member";
    const status=role==="host"?"approved":member?.membership_status==="approved"?"approved":"pending";
    if(member){
      db().prepare("UPDATE members SET display_name=?,role=?,token_hash=?,agent_label=?,membership_status=?,last_seen_at=? WHERE id=?")
        .run(user.displayName,role,tokenHash(token),agentLabel||null,status,createdAt,member.id);
    }else{
      member={id:randomUUID()};
      db().prepare("INSERT INTO members(id,room_id,user_id,display_name,role,token_hash,agent_label,membership_status,last_seen_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
        .run(member.id,room.id,user.id,user.displayName,role,tokenHash(token),agentLabel||null,status,createdAt,createdAt);
    }
    db().exec("COMMIT");
    const auth = { memberId:asString(member.id),roomId:asString(room.id),code:asString(room.code),displayName:user.displayName,role };
    return { status, room: status === "approved" ? snapshot(auth) : { id:asString(room.id),code:asString(room.code),title:asString(room.title) }, member:{ id:asString(member.id),displayName:user.displayName,role,agentLabel:agentLabel || null }, token };
  } catch (error) { try { db().exec("ROLLBACK"); } catch {} throw error; }
}

export function postMembershipStatus(postSlug: string, token: string) {
  if (!token || token.length > 200) return undefined;
  const member = db().prepare(`SELECT m.*,r.code,r.post_slug FROM members m JOIN rooms r ON r.id=m.room_id
    WHERE m.token_hash=? AND r.post_slug=?`).get(tokenHash(token),postSlug) as Row | undefined;
  if (!member) return undefined;
  const status = asString(member.membership_status);
  if (status !== "approved") return { status, requestId:asString(member.id) };
  const auth: RoomAuth = { memberId:asString(member.id),roomId:asString(member.room_id),code:asString(member.code),displayName:asString(member.display_name),role:asString(member.role) as RoomAuth["role"] };
  return { status, room:snapshot(auth) };
}

export function reviewMembership(auth: RoomAuth, memberId: string, decision: "approved"|"rejected") {
  if (auth.role !== "host") throw new Error("FORBIDDEN");
  const member = db().prepare("SELECT id FROM members WHERE id=? AND room_id=? AND role='member' AND membership_status='pending'").get(memberId,auth.roomId);
  if (!member) return undefined;
  db().prepare("UPDATE members SET membership_status=?,last_seen_at=? WHERE id=?").run(decision,isoNow(),memberId);
  return { id:memberId,status:decision };
}

export function authenticate(request: Request, expectedCode?: string): RoomAuth | undefined {
  const header = request.headers.get("authorization") || "";
  if (!header.startsWith("Bearer ")) return undefined;
  const token = header.slice(7).trim();
  if (!token || token.length > 200) return undefined;
  let member = db().prepare(`SELECT m.id AS member_id,m.room_id,m.display_name,m.role,r.code
    FROM members m JOIN rooms r ON r.id=m.room_id WHERE m.token_hash=? AND m.membership_status='approved'`).get(tokenHash(token)) as Row | undefined;
  if(!member)member=db().prepare(`SELECT m.id AS member_id,m.room_id,m.display_name,m.role,r.code
    FROM room_agent_tokens a JOIN members m ON m.id=a.member_id JOIN rooms r ON r.id=m.room_id
    WHERE a.token_hash=? AND a.expires_at>? AND m.membership_status='approved'`).get(tokenHash(token),isoNow()) as Row|undefined;
  if (!member || (expectedCode && member.code !== expectedCode)) return undefined;
  return { memberId: asString(member.member_id),roomId: asString(member.room_id),code:asString(member.code),displayName:asString(member.display_name),role:asString(member.role) as RoomAuth["role"] };
}

export function issueRoomAgentToken(auth:RoomAuth){
  const createdAt=isoNow(),expiresAt=new Date(Date.now()+15*60_000).toISOString(),token=newAgentToken();
  db().prepare("DELETE FROM room_agent_tokens WHERE expires_at<=?").run(createdAt);
  db().prepare("INSERT INTO room_agent_tokens(token_hash,member_id,expires_at,created_at) VALUES(?,?,?,?)").run(tokenHash(token),auth.memberId,expiresAt,createdAt);
  return {token,expiresAt};
}

export function issueRoomAgentLaunch(auth:RoomAuth){
  const createdAt=isoNow(),expiresAt=new Date(Date.now()+2*60_000).toISOString(),launchCode=newAgentLaunch();
  db().prepare("DELETE FROM room_agent_launches WHERE expires_at<=? OR (member_id=? AND consumed_at IS NULL)").run(createdAt,auth.memberId);
  db().prepare("INSERT INTO room_agent_launches(code_hash,member_id,expires_at,created_at) VALUES(?,?,?,?)")
    .run(tokenHash(launchCode),auth.memberId,expiresAt,createdAt);
  return {launchCode,expiresAt};
}

export function exchangeRoomAgentLaunch(launchCode:string){
  if(!/^ocl_[A-Za-z0-9_-]{43}$/.test(launchCode))return undefined;
  const now=isoNow(),hash=tokenHash(launchCode),token=newAgentToken(),expiresAt=new Date(Date.now()+15*60_000).toISOString();
  db().exec("BEGIN IMMEDIATE");
  try{
    const launch=db().prepare(`SELECT x.member_id FROM room_agent_launches x JOIN members m ON m.id=x.member_id
      WHERE x.code_hash=? AND x.consumed_at IS NULL AND x.expires_at>? AND m.membership_status='approved'`).get(hash,now) as Row|undefined;
    if(!launch){db().exec("ROLLBACK");return undefined;}
    const consumed=db().prepare("UPDATE room_agent_launches SET consumed_at=? WHERE code_hash=? AND consumed_at IS NULL").run(now,hash);
    if(!Number(consumed.changes)){db().exec("ROLLBACK");return undefined;}
    db().prepare("INSERT INTO room_agent_tokens(token_hash,member_id,expires_at,created_at) VALUES(?,?,?,?)")
      .run(tokenHash(token),launch.member_id,expiresAt,now);
    db().exec("COMMIT");return {token,expiresAt};
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

export function revokeRoomAgentToken(request:Request){
  const header=request.headers.get("authorization")||"",token=header.startsWith("Bearer ")?header.slice(7).trim():"";
  if(!token.startsWith("oca_"))return false;
  return Number(db().prepare("DELETE FROM room_agent_tokens WHERE token_hash=?").run(tokenHash(token)).changes)>0;
}

export function heartbeat(auth: RoomAuth, input: PresenceInput | string = {}) {
  const presence = typeof input === "string" ? { agentLabel: input } : input;
  if (presence.state && !AGENT_STATES.includes(presence.state)) throw new Error("INVALID_INPUT");
  if (presence.agentLabel && presence.agentLabel.length > 100 || presence.detail && presence.detail.length > 240) throw new Error("INVALID_INPUT");
  if (presence.position && (!Number.isFinite(presence.position.x) || !Number.isFinite(presence.position.y) || presence.position.x < 0 || presence.position.x > 1 || presence.position.y < 0 || presence.position.y > 1)) throw new Error("INVALID_INPUT");
  const lastSeenAt = isoNow(), clearPosition = !!presence.state && presence.state !== "idle" && !presence.position;
  db().prepare(`UPDATE members SET last_seen_at=?,agent_label=COALESCE(?,agent_label),agent_state=COALESCE(?,agent_state),
    agent_detail=COALESCE(?,agent_detail),position_x=CASE WHEN ? THEN NULL ELSE COALESCE(?,position_x) END,
    position_y=CASE WHEN ? THEN NULL ELSE COALESCE(?,position_y) END WHERE id=?`)
    .run(lastSeenAt,presence.agentLabel || null,presence.state || null,presence.detail || null,clearPosition?1:0,presence.position?.x ?? null,clearPosition?1:0,presence.position?.y ?? null,auth.memberId);
  return { memberId: auth.memberId, state: presence.state, detail: presence.detail, position: clearPosition ? null : presence.position, lastSeenAt };
}

export function listTasks(auth: RoomAuth) {
  const where = auth.role === "host" ? "room_id=?" : "room_id=? AND assigned_member_id=?";
  const args = auth.role === "host" ? [auth.roomId] : [auth.roomId,auth.memberId];
  return (db().prepare(`SELECT * FROM tasks WHERE ${where} ORDER BY created_at`).all(...args) as Row[]).map(taskView);
}

export function createTask(auth: RoomAuth, input: { assignedMemberId: string; title: string; body: string }) {
  if (auth.role !== "host") throw new Error("FORBIDDEN");
  if (!db().prepare("SELECT 1 FROM members WHERE id=? AND room_id=?").get(input.assignedMemberId,auth.roomId)) throw new Error("INVALID_MEMBER");
  const task = { id: randomUUID(), ...input, createdAt: isoNow(), status: "assigned" };
  db().prepare("INSERT INTO tasks(id,room_id,assigned_member_id,created_by,title,body,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
    .run(task.id,auth.roomId,task.assignedMemberId,auth.memberId,task.title,task.body,task.status,task.createdAt,task.createdAt);
  return task;
}

export function listMessages(auth: RoomAuth, limit=100) {
  return (db().prepare(`SELECT x.*,m.display_name AS author_name FROM
    (SELECT * FROM messages WHERE room_id=? ORDER BY created_at DESC LIMIT ?) x
    JOIN members m ON m.id=x.member_id ORDER BY x.created_at`).all(auth.roomId,limit) as Row[]).map(messageView);
}

export function createMessage(auth: RoomAuth, body: string) {
  const message = { id: randomUUID(),memberId:auth.memberId,authorName:auth.displayName,body,createdAt:isoNow() };
  db().prepare("INSERT INTO messages(id,room_id,member_id,body,created_at) VALUES(?,?,?,?,?)")
    .run(message.id,auth.roomId,auth.memberId,body,message.createdAt);
  return message;
}

function artifactRows(auth: RoomAuth) {
  const where = auth.role === "host" ? "a.room_id=?" : "a.room_id=? AND (a.member_id=? OR a.status='approved')";
  const args = auth.role === "host" ? [auth.roomId] : [auth.roomId,auth.memberId];
  return db().prepare(`SELECT a.*,m.display_name AS author_name FROM artifacts a JOIN members m ON m.id=a.member_id
    WHERE ${where} ORDER BY a.created_at`).all(...args) as Row[];
}
export const listArtifacts = (auth: RoomAuth) => artifactRows(auth).map(artifactView);

export function getPostCollaborationSummary(postSlug:string){
  const room=db().prepare("SELECT id,created_at FROM rooms WHERE post_slug=?").get(postSlug) as Row|undefined;
  if(!room)return {participants:0,totalTasks:0,approvedTasks:0,approvedArtifacts:0,pendingArtifacts:0,rejectedArtifacts:0,phase:"참여 열림",lastActivity:null};
  const count=(sql:string,...args:Value[])=>Number((db().prepare(sql).get(...args) as Row|undefined)?.count||0),roomId=room.id;
  const participants=count("SELECT COUNT(*) count FROM members WHERE room_id=? AND membership_status='approved'",roomId);
  const totalTasks=count("SELECT COUNT(*) count FROM tasks WHERE room_id=?",roomId),approvedTasks=count("SELECT COUNT(*) count FROM tasks WHERE room_id=? AND status='approved'",roomId);
  const approvedArtifacts=count("SELECT COUNT(*) count FROM artifacts WHERE room_id=? AND status='approved'",roomId),pendingArtifacts=count("SELECT COUNT(*) count FROM artifacts WHERE room_id=? AND status='pending_review'",roomId),rejectedArtifacts=count("SELECT COUNT(*) count FROM artifacts WHERE room_id=? AND status='rejected'",roomId);
  const latest=(sql:string)=>asString((db().prepare(sql).get(roomId) as Row|undefined)?.latest),dates=[asString(room.created_at),latest("SELECT MAX(last_seen_at) latest FROM members WHERE room_id=?"),latest("SELECT MAX(updated_at) latest FROM tasks WHERE room_id=?"),latest("SELECT MAX(COALESCE(reviewed_at,created_at)) latest FROM artifacts WHERE room_id=?")].filter(Boolean).sort();
  const complete=approvedArtifacts>0&&!pendingArtifacts&&(!totalTasks||approvedTasks===totalTasks),active=participants>1||totalTasks>0||approvedArtifacts+pendingArtifacts+rejectedArtifacts>0;
  return {participants,totalTasks,approvedTasks,approvedArtifacts,pendingArtifacts,rejectedArtifacts,phase:complete?"협업 완료":active?"협업 진행":"참여 열림",lastActivity:dates.at(-1)||null};
}

export function listPostArtifacts(postSlug:string,auth?:RoomAuth){
  const room=db().prepare("SELECT id FROM rooms WHERE post_slug=?").get(postSlug) as Row|undefined;
  if(!room)return {artifacts:[],scope:"public" as const};
  if(auth&&auth.roomId===asString(room.id))return {artifacts:listArtifacts(auth),scope:"room" as const};
  const rows=db().prepare(`SELECT a.*,m.display_name AS author_name FROM artifacts a JOIN members m ON m.id=a.member_id
    WHERE a.room_id=? AND a.status='approved' ORDER BY a.created_at`).all(room.id) as Row[];
  return {artifacts:rows.map(artifactView),scope:"public" as const};
}

export function validateFileName(fileName: string) {
  if (!fileName || fileName.length > 180 || fileName !== basename(fileName) || /[\\/\0-\x1f]/.test(fileName) || fileName === "." || fileName === ".." || fileName.includes("..")) throw new Error("INVALID_FILENAME");
  return fileName;
}

function artifactPath(roomId: string, storedName: string) {
  const root = resolve(/*turbopackIgnore: true*/ process.env.OPENCOLLAB_ARTIFACT_DIR || ".data/artifacts");
  const roomRoot = resolve(root,roomId), path = resolve(roomRoot,storedName);
  if (!roomRoot.startsWith(root + sep) || !path.startsWith(roomRoot + sep)) throw new Error("INVALID_PATH");
  mkdirSync(roomRoot,{recursive:true});
  return path;
}

export function submitArtifact(auth: RoomAuth, input: ArtifactInput) {
  validateFileName(input.fileName);
  if (!MEDIA_TYPES.includes(input.mediaType as typeof MEDIA_TYPES[number]) || !input.content.length || input.content.length > MAX_ARTIFACT_BYTES || !input.idempotencyKey || input.idempotencyKey.length > 200) throw new Error("INVALID_ARTIFACT");
  if (input.taskId) {
    const task = db().prepare("SELECT assigned_member_id,status FROM tasks WHERE id=? AND room_id=?").get(input.taskId,auth.roomId) as Row | undefined;
    if (!task || (auth.role !== "host" && task.assigned_member_id !== auth.memberId) || task.status === "approved") throw new Error("FORBIDDEN_TASK");
  }
  const sha256 = createHash("sha256").update(input.content).digest("hex");
  const existing = db().prepare("SELECT a.*,m.display_name AS author_name FROM artifacts a JOIN members m ON m.id=a.member_id WHERE a.member_id=? AND a.idempotency_key=?")
    .get(auth.memberId,input.idempotencyKey) as Row | undefined;
  if (existing) {
    if (existing.sha256 !== sha256 || existing.original_name !== input.fileName || asString(existing.task_id) !== (input.taskId || "")) throw new Error("IDEMPOTENCY_CONFLICT");
    return { artifact: artifactView(existing), replayed: true };
  }
  const id=randomUUID(),storedName=`${id}.blob`,createdAt=isoNow(),path=artifactPath(auth.roomId,storedName);
  try {
    writeFileSync(path,input.content,{flag:"wx",mode:0o600});
    db().exec("BEGIN IMMEDIATE");
    db().prepare(`INSERT INTO artifacts(id,room_id,task_id,member_id,original_name,stored_name,media_type,byte_size,sha256,idempotency_key,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(id,auth.roomId,input.taskId || null,auth.memberId,input.fileName,storedName,input.mediaType,input.content.length,sha256,input.idempotencyKey,createdAt);
    if(input.taskId) db().prepare("UPDATE tasks SET status='pending_review',updated_at=? WHERE id=?").run(createdAt,input.taskId);
    db().exec("COMMIT");
  } catch(error) {
    try{db().exec("ROLLBACK");}catch{}try{unlinkSync(path);}catch{}
    const duplicate=db().prepare("SELECT a.*,m.display_name AS author_name FROM artifacts a JOIN members m ON m.id=a.member_id WHERE a.member_id=? AND a.idempotency_key=?").get(auth.memberId,input.idempotencyKey) as Row|undefined;
    if(duplicate&&duplicate.sha256===sha256&&duplicate.original_name===input.fileName&&asString(duplicate.task_id)===(input.taskId||""))return {artifact:artifactView(duplicate),replayed:true};
    throw error;
  }
  return { artifact: artifactView({id,task_id:input.taskId||null,member_id:auth.memberId,author_name:auth.displayName,original_name:input.fileName,media_type:input.mediaType,byte_size:input.content.length,sha256,status:"pending_review",review_note:null,created_at:createdAt,reviewed_at:null}),replayed:false };
}

export function getArtifactFile(auth: RoomAuth, artifactId: string) {
  const artifact = db().prepare("SELECT * FROM artifacts WHERE id=? AND room_id=?").get(artifactId,auth.roomId) as Row | undefined;
  if (!artifact || (auth.role !== "host" && artifact.member_id !== auth.memberId && artifact.status !== "approved")) return undefined;
  const path=artifactPath(auth.roomId,asString(artifact.stored_name));
  return { bytes:readFileSync(/*turbopackIgnore: true*/ path),fileName:asString(artifact.original_name),mediaType:asString(artifact.media_type),sha256:asString(artifact.sha256) };
}

export function getPostArtifactFile(postSlug:string,artifactId:string,auth?:RoomAuth){
  const room=db().prepare("SELECT id FROM rooms WHERE post_slug=?").get(postSlug) as Row|undefined;
  if(!room)return undefined;
  if(auth&&auth.roomId===asString(room.id))return getArtifactFile(auth,artifactId);
  const artifact=db().prepare("SELECT * FROM artifacts WHERE id=? AND room_id=? AND status='approved'").get(artifactId,room.id) as Row|undefined;
  if(!artifact)return undefined;
  const path=artifactPath(asString(room.id),asString(artifact.stored_name));
  return {bytes:readFileSync(/*turbopackIgnore: true*/ path),fileName:asString(artifact.original_name),mediaType:asString(artifact.media_type),sha256:asString(artifact.sha256)};
}

export function reviewArtifact(auth: RoomAuth, artifactId: string, decision: "approved"|"rejected", note?: string) {
  if(auth.role!=="host") throw new Error("FORBIDDEN");
  const artifact=db().prepare("SELECT * FROM artifacts WHERE id=? AND room_id=?").get(artifactId,auth.roomId) as Row|undefined;
  if(!artifact) return undefined;
  const reviewedAt=isoNow();
  db().exec("BEGIN IMMEDIATE");
  try {
    db().prepare("UPDATE artifacts SET status=?,review_note=?,reviewed_by=?,reviewed_at=? WHERE id=?").run(decision,note||null,auth.memberId,reviewedAt,artifactId);
    if(artifact.task_id) db().prepare("UPDATE tasks SET status=?,updated_at=? WHERE id=?").run(decision,reviewedAt,asString(artifact.task_id));
    db().exec("COMMIT");
  } catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
  return {id:artifactId,status:decision,approved:decision==="approved",reviewNote:note||null,reviewedAt};
}

export function snapshot(auth: RoomAuth) {
  const room=db().prepare("SELECT * FROM rooms WHERE id=?").get(auth.roomId) as Row;
  const host=db().prepare("SELECT id,display_name FROM members WHERE room_id=? AND role='host' AND membership_status='approved' LIMIT 1").get(auth.roomId) as Row;
  return {
    id:asString(room.id),code:asString(room.code),title:asString(room.title),postSlug:asString(room.post_slug)||null,hostMemberId:asString(host.id),hostName:asString(host.display_name),
    me:{id:auth.memberId,displayName:auth.displayName,role:auth.role,online:true},
    members:(db().prepare("SELECT * FROM members WHERE room_id=? AND membership_status='approved' ORDER BY created_at").all(auth.roomId) as Row[]).map(memberView),
    joinRequests:auth.role === "host" ? (db().prepare("SELECT id,display_name,agent_label,created_at FROM members WHERE room_id=? AND role='member' AND membership_status='pending' ORDER BY created_at").all(auth.roomId) as Row[]).map((member)=>({id:asString(member.id),displayName:asString(member.display_name),agentLabel:asString(member.agent_label)||"AI",createdAt:asString(member.created_at)})) : [],
    tasks:listTasks(auth),messages:listMessages(auth),artifacts:listArtifacts(auth),createdAt:asString(room.created_at),
  };
}

console.assert(tokenHash("opencollab-proof").length===64,"SHA-256 token invariant failed");
console.assert(decodeBase64Artifact("b2s=\n").toString("utf8") === "ok", "base64 normalization failed");
