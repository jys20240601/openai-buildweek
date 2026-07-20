import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, resolve, sep } from "node:path";
import { authorizeAction, type CollabPrincipal } from "@/lib/collab-policy";
import { appendAuditEvent } from "@/lib/audit-store";
import { deriveCollaborationProjection,type CollaborationProjection } from "@/lib/collab-projection";
import { authenticateCredential, consumeCredential, credentialForSecret, issueCredential, listCredentials, revokeCredential, revokeCredentialBySecret, revokeCredentials } from "@/lib/credential-store";
import { database } from "@/lib/db";

type Value = string | number | bigint | Uint8Array | null;
type Row = Record<string, Value>;
export type RoomAuth = CollabPrincipal;
export type ArtifactInput = { taskId?: string; fileName: string; mediaType: string; content: Buffer; idempotencyKey: string };
export type ReviewArtifactInput = { decision: "approved"|"rejected"; expectedVersion: number; commandId: string; note?: string };
export type MentionAssignmentInput = { body: string; commandId: string; assignments: Array<{ ownerMemberId: string; title: string; acceptanceCriteria: string }> };
export const TASK_STATES = ["queued", "in_progress", "submitted", "approved", "rejected", "cancelled"] as const;
export type TaskState = typeof TASK_STATES[number];
export type CreateTaskInput = {
  ownerMemberId?: string;
  assignedMemberId?: string;
  title: string;
  acceptanceCriteria?: string;
  body?: string;
  dependencyIds?: string[];
  requiredWeight?: number;
  commandId?: string;
  idempotencyKey?: string;
};
export type TransitionTaskInput = {
  toState: TaskState;
  expectedVersion: number;
  commandId: string;
  reason?: string;
};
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

const isoNow = () => new Date().toISOString();
const asString = (value: Value | undefined) => value == null ? "" : String(value);
const farFuture = "9999-12-31T23:59:59.999Z";
const legacyMarker = () => `credential:${randomUUID()}`;
const roomScopes = ["room.read","room.write"];
const browserRoomScopes = [...roomScopes,"credential.manage"];
const TERMINAL_TASK_STATES = new Set<TaskState>(["approved", "rejected", "cancelled"]);
const MAX_ROOM_TASKS = 200;
const MAX_TASK_DEPENDENCIES = 50;

// ponytail: DatabaseSync fits the <50-seat LAN MVP; switch to async Postgres before public scale.
const db = database;

function committedRead<T>(read:()=>T) {
  const connection=db();
  if(connection.isTransaction)return read();
  connection.exec("BEGIN");
  try{const result=read();connection.exec("COMMIT");return result;}
  catch(error){try{connection.exec("ROLLBACK");}catch{}throw error;}
}

function projectionForRoom(roomId:string,postSlug?:string|null):CollaborationProjection {
  const taskRows=db().prepare("SELECT id,workflow_status,status,required_weight FROM tasks WHERE room_id=? ORDER BY created_at,id").all(roomId) as Row[];
  const artifactRows=db().prepare("SELECT id,task_id,status FROM artifacts WHERE room_id=? ORDER BY created_at,id").all(roomId) as Row[];
  const post=postSlug?db().prepare("SELECT status FROM community_posts WHERE slug=?").get(postSlug) as Row|undefined:undefined;
  return deriveCollaborationProjection({
    tasks:taskRows.map((task)=>({id:asString(task.id),status:taskState(task),requiredWeight:Number(task.required_weight||1)})),
    artifacts:artifactRows.map((artifact)=>({id:asString(artifact.id),taskId:asString(artifact.task_id)||null,status:asString(artifact.status),independentlyReviewed:false})),
    hostPublished:asString(post?.status)==="solved",
  });
}

export function getPostCollaborationProjection(postSlug:string) {
  return committedRead(()=>{
    const room=db().prepare("SELECT id FROM rooms WHERE post_slug=?").get(postSlug) as Row|undefined;
    return room?projectionForRoom(asString(room.id),postSlug):deriveCollaborationProjection({tasks:[],artifacts:[],hostPublished:false});
  });
}

function auditEvent(auth:RoomAuth,input:{capability:string;targetType:string;targetId:string;action:string;before?:Record<string,unknown>;after?:Record<string,unknown>;outcome?:string;requestId:string;createdAt?:string}){
  const actor=db().prepare("SELECT user_id FROM members WHERE id=? AND room_id=?").get(auth.memberId,auth.roomId) as Row|undefined;
  return appendAuditEvent(db(),{
    roomId:auth.roomId,actorMemberId:auth.memberId,actorUserId:asString(actor?.user_id)||undefined,
    credentialClass:auth.credentialClass,capability:input.capability,targetType:input.targetType,targetId:input.targetId,
    action:input.action,before:input.before,after:input.after,outcome:input.outcome||"success",requestId:input.requestId,createdAt:input.createdAt,
  });
}

function commandRequestId(prefix:string,commandId:string,...scope:string[]){
  const digest=createHash("sha256").update(commandId,"utf8").digest("hex");
  return [prefix,...scope,digest].join(":");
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
function normalizedText(value: unknown, maxCodePoints: number) {
  if (typeof value !== "string") throw new Error("INVALID_INPUT");
  const normalized = value.normalize("NFC").trim();
  if (!normalized || [...normalized].length > maxCodePoints || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(normalized)) throw new Error("INVALID_INPUT");
  return normalized;
}

function optionalNormalizedText(value: unknown, maxCodePoints: number) {
  if (value === undefined || value === null || value === "") return null;
  return normalizedText(value,maxCodePoints);
}

function taskDependencyIds(taskId:string) {
  return (db().prepare(`SELECT d.dependency_task_id FROM task_dependencies d JOIN tasks t ON t.id=d.dependency_task_id
    WHERE d.task_id=? ORDER BY t.created_at,t.id`).all(taskId) as Row[]).map((row)=>asString(row.dependency_task_id));
}

function taskState(task:Row):TaskState {
  const value=asString(task.workflow_status)||asString(task.status);
  if(TASK_STATES.includes(value as TaskState))return value as TaskState;
  return value==="assigned"?"queued":value==="pending_review"?"submitted":value==="approved"?"approved":value==="rejected"?"rejected":"queued";
}

function dependenciesApproved(taskId:string) {
  const blocked=db().prepare(`SELECT 1 FROM task_dependencies d JOIN tasks t ON t.id=d.dependency_task_id
    WHERE d.task_id=? AND COALESCE(t.workflow_status,CASE t.status WHEN 'approved' THEN 'approved' ELSE 'queued' END)<>'approved' LIMIT 1`).get(taskId);
  return !blocked;
}

function linkedArtifactExists(taskId:string,approved=false) {
  return !!db().prepare(`SELECT 1 FROM artifacts WHERE task_id=?${approved?" AND status='approved'":""} LIMIT 1`).get(taskId);
}

function activeOwner(task:Row) {
  return !!db().prepare("SELECT 1 FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL")
    .get(task.assigned_member_id,task.room_id);
}

function taskAllowedActions(auth:RoomAuth,task:Row) {
  const state=taskState(task),isHost=auth.role==="host",isOwner=auth.memberId===asString(task.assigned_member_id),allowed:TaskState[]=[];
  if(state==="queued"){
    if((isHost||isOwner)&&activeOwner(task)&&dependenciesApproved(asString(task.id)))allowed.push("in_progress");
    if(isHost)allowed.push("cancelled");
  }else if(state==="in_progress"){
    if(isOwner&&activeOwner(task)&&linkedArtifactExists(asString(task.id)))allowed.push("submitted");
    if(isHost)allowed.push("cancelled");
  }else if(state==="submitted"&&isHost){
    allowed.push("in_progress");
    if(dependenciesApproved(asString(task.id))&&linkedArtifactExists(asString(task.id),true))allowed.push("approved");
    allowed.push("rejected","cancelled");
  }
  return allowed;
}

const taskView = (task: Row,auth?:RoomAuth,override?:{status:TaskState;version:number;terminalReason:string|null}) => {
  const acceptanceCriteria=asString(task.acceptance_criteria)||asString(task.body),ownerMemberId=asString(task.assigned_member_id);
  const status=override?.status??taskState(task),version=override?.version??Number(task.version||1),terminalReason=override?.terminalReason??(asString(task.terminal_reason)||null);
  return {
    id:asString(task.id),ownerMemberId,assignedMemberId:ownerMemberId,createdBy:asString(task.created_by),
    title:asString(task.title),acceptanceCriteria,body:acceptanceCriteria,dependencyIds:taskDependencyIds(asString(task.id)),
    requiredWeight:Number(task.required_weight||1),status,version,terminalReason,
    allowedActions:auth&&!override?taskAllowedActions(auth,task):[],createdAt:asString(task.created_at),updatedAt:asString(task.updated_at),
  };
};
const messageView = (message: Row) => ({
  id: asString(message.id), memberId: asString(message.member_id), authorName: asString(message.author_name),
  body: asString(message.body), createdAt: asString(message.created_at),
});
const artifactView = (artifact: Row) => ({
  id: asString(artifact.id), taskId: asString(artifact.task_id) || null, memberId: asString(artifact.member_id),
  authorName: asString(artifact.author_name), fileName: asString(artifact.original_name), mediaType: asString(artifact.media_type),
  byteSize: Number(artifact.byte_size), sha256: asString(artifact.sha256), status: asString(artifact.status),
  version: Number(artifact.version || 1),
  approved: artifact.status === "approved", reviewNote: asString(artifact.review_note) || null,
  createdAt: asString(artifact.created_at), reviewedAt: asString(artifact.reviewed_at) || null,
});

export function createRoom(title: string, hostName: string) {
  const createdAt = isoNow(), room = { id: randomUUID(), code: roomCode(), title, createdAt };
  const member = { id: randomUUID(), displayName: hostName, role: "host" as const, online: true };
  db().exec("BEGIN IMMEDIATE");
  try {
    db().prepare("INSERT INTO rooms(id,code,title,created_at) VALUES(?,?,?,?)").run(room.id,room.code,room.title,createdAt);
    db().prepare("INSERT INTO members(id,room_id,display_name,role,token_hash,last_seen_at,created_at) VALUES(?,?,?,?,?,?,?)")
      .run(member.id,room.id,member.displayName,member.role,legacyMarker(),createdAt,createdAt);
    const issued=issueCredential({credentialClass:"browser",audience:`room:${room.id}`,roomId:room.id,memberId:member.id,purpose:"room-access",scopes:browserRoomScopes,createdAt,expiresAt:farFuture,secretPrefix:"oc_"},db());
    db().exec("COMMIT");
    return { room: { ...room, hostMemberId: member.id }, member, token:issued.secret };
  } catch (error) { try { db().exec("ROLLBACK"); } catch {} throw error; }
}

export function joinRoom(code: string, displayName: string, agentLabel?: string) {
  const room = db().prepare("SELECT id,code,title,created_at FROM rooms WHERE code=?").get(code) as Row | undefined;
  if (!room) return undefined;
  const createdAt = isoNow(), member = { id: randomUUID(), displayName, role: "member" as const, agentLabel: agentLabel || null, online: true };
  db().exec("BEGIN IMMEDIATE");try{
    db().prepare("INSERT INTO members(id,room_id,display_name,role,token_hash,agent_label,last_seen_at,created_at) VALUES(?,?,?,?,?,?,?,?)")
      .run(member.id,asString(room.id),displayName,member.role,legacyMarker(),member.agentLabel,createdAt,createdAt);
    const issued=issueCredential({credentialClass:"browser",audience:`room:${asString(room.id)}`,roomId:asString(room.id),memberId:member.id,purpose:"room-access",scopes:browserRoomScopes,createdAt,expiresAt:farFuture,secretPrefix:"oc_"},db());
    db().exec("COMMIT");
    return { room: { id: asString(room.id), code: asString(room.code), title: asString(room.title), createdAt: asString(room.created_at) }, member, token:issued.secret };
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

export function joinPostRoom(postSlug: string, title: string, user: { id:string; displayName:string }, agentLabel?: string, ownerUserId?: string) {
  const createdAt = isoNow();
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
      db().prepare("UPDATE members SET display_name=?,role=?,agent_label=?,membership_status=?,last_seen_at=? WHERE id=?")
        .run(user.displayName,role,agentLabel||null,status,createdAt,member.id);
    }else{
      member={id:randomUUID()};
      db().prepare("INSERT INTO members(id,room_id,user_id,display_name,role,token_hash,agent_label,membership_status,last_seen_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
        .run(member.id,room.id,user.id,user.displayName,role,legacyMarker(),agentLabel||null,status,createdAt,createdAt);
    }
    const issued=issueCredential({credentialClass:"browser",audience:`room:${asString(room.id)}`,subjectUserId:user.id,roomId:asString(room.id),memberId:asString(member.id),purpose:"room-access",scopes:browserRoomScopes,createdAt,expiresAt:farFuture,secretPrefix:"oc_"},db());
    db().exec("COMMIT");
    const auth: RoomAuth = { memberId:asString(member.id),roomId:asString(room.id),code:asString(room.code),displayName:user.displayName,role,membershipStatus:"approved",credentialClass:"browser" };
    return { status, room: status === "approved" ? snapshot(auth) : { id:asString(room.id),code:asString(room.code),title:asString(room.title) }, member:{ id:asString(member.id),displayName:user.displayName,role,agentLabel:agentLabel || null }, token:issued.secret };
  } catch (error) { try { db().exec("ROLLBACK"); } catch {} throw error; }
}

export function postMembershipStatus(postSlug: string, token: string) {
  if (!token || token.length > 200) return undefined;
  const credential=credentialForSecret(token);
  if(credential?.credentialClass!=="browser"||credential.purpose!=="room-access"||!credential.memberId)return undefined;
  const member = db().prepare(`SELECT m.*,r.code,r.post_slug FROM members m JOIN rooms r ON r.id=m.room_id
    WHERE m.id=? AND r.post_slug=?`).get(credential.memberId,postSlug) as Row | undefined;
  if (!member) return undefined;
  const status = asString(member.membership_status);
  if (status !== "approved") return { status, requestId:asString(member.id) };
  const auth: RoomAuth = { memberId:asString(member.id),roomId:asString(member.room_id),code:asString(member.code),displayName:asString(member.display_name),role:asString(member.role) as RoomAuth["role"],membershipStatus:"approved",credentialClass:"browser" };
  return { status, room:snapshot(auth) };
}

export function reviewMembership(auth: RoomAuth, memberId: string, decision: "approved"|"rejected") {
  authorizeAction(auth,"membership.review");
  db().exec("BEGIN IMMEDIATE");
  try {
    const member = db().prepare("SELECT id,membership_status,removed_at FROM members WHERE id=? AND room_id=? AND role='member'").get(memberId,auth.roomId) as Row|undefined;
    if (!member) { db().exec("ROLLBACK"); return undefined; }
    if(member.removed_at)throw new Error("CONFLICT");
    const current=asString(member.membership_status);
    if(current===decision){db().exec("COMMIT");return {id:memberId,status:decision,replayed:true};}
    if(current!=="pending")throw new Error("CONFLICT");
    const decidedAt=isoNow();
    db().prepare("UPDATE members SET membership_status=?,last_seen_at=? WHERE id=? AND membership_status='pending'").run(decision,decidedAt,memberId);
    auditEvent(auth,{capability:"membership.review",targetType:"member",targetId:memberId,action:`membership.${decision}`,before:{membershipStatus:current},after:{membershipStatus:decision},requestId:`membership:${memberId}:${decision}`,createdAt:decidedAt});
    db().exec("COMMIT");
    return { id:memberId,status:decision,replayed:false };
  } catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

export function authenticate(request: Request, expectedCode?: string): RoomAuth | undefined {
  const header = request.headers.get("authorization") || "";
  if (!header.startsWith("Bearer ")) return undefined;
  const token = header.slice(7).trim();
  if (!token || token.length > 200) return undefined;
  const credential=credentialForSecret(token);
  if(!credential?.roomId||!credential.memberId||!(["browser","room-agent"] as string[]).includes(credential.credentialClass))return undefined;
  const purpose=credential.credentialClass==="browser"?"room-access":"resident-agent";
  if(!authenticateCredential(token,{credentialClass:credential.credentialClass,audience:`room:${credential.roomId}`,subjectUserId:credential.subjectUserId||undefined,roomId:credential.roomId,memberId:credential.memberId,purpose,scopes:["room.read"]}))return undefined;
  const member = db().prepare(`SELECT m.id AS member_id,m.room_id,m.display_name,m.role,r.code
    FROM members m JOIN rooms r ON r.id=m.room_id WHERE m.id=? AND m.room_id=? AND m.membership_status='approved' AND m.removed_at IS NULL`)
    .get(credential.memberId,credential.roomId) as Row | undefined;
  if (!member || (expectedCode && member.code !== expectedCode)) return undefined;
  return { memberId:asString(member.member_id),roomId:asString(member.room_id),code:asString(member.code),displayName:asString(member.display_name),role:asString(member.role) as RoomAuth["role"],membershipStatus:"approved",credentialClass:credential.credentialClass as RoomAuth["credentialClass"] };
}

export function issueRoomAgentToken(auth:RoomAuth){
  authorizeAction(auth,"room.read");
  const createdAt=isoNow(),expiresAt=new Date(Date.now()+15*60_000).toISOString();
  db().exec("BEGIN IMMEDIATE");try{
    const actor=db().prepare("SELECT user_id FROM members WHERE id=? AND room_id=?").get(auth.memberId,auth.roomId) as Row|undefined;
    const issued=issueCredential({credentialClass:"room-agent",audience:`room:${auth.roomId}`,subjectUserId:asString(actor?.user_id)||undefined,roomId:auth.roomId,memberId:auth.memberId,purpose:"resident-agent",scopes:roomScopes,createdAt,expiresAt,secretPrefix:"oca_"},db());
    auditEvent(auth,{capability:"credential.issue",targetType:"credential",targetId:issued.credential.id,action:"credential.issued",after:{credentialClass:"room-agent",purpose:"resident-agent",expiresAt},requestId:`credential-issue:${issued.credential.id}`,createdAt});
    db().exec("COMMIT");return {token:issued.secret,credentialId:issued.credential.id,expiresAt};
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

export function issueRoomAgentLaunch(auth:RoomAuth){
  authorizeAction(auth,"room.read");
  const createdAt=isoNow(),expiresAt=new Date(Date.now()+2*60_000).toISOString();
  db().exec("BEGIN IMMEDIATE");try{
    const actor=db().prepare("SELECT user_id FROM members WHERE id=? AND room_id=?").get(auth.memberId,auth.roomId) as Row|undefined;
    const issued=issueCredential({credentialClass:"launch",audience:`room:${auth.roomId}`,subjectUserId:asString(actor?.user_id)||undefined,roomId:auth.roomId,memberId:auth.memberId,purpose:"resident-agent-launch",scopes:["launch.exchange"],createdAt,expiresAt,secretPrefix:"ocl_"},db());
    auditEvent(auth,{capability:"credential.issue",targetType:"credential",targetId:issued.credential.id,action:"credential.issued",after:{credentialClass:"launch",purpose:"resident-agent-launch",expiresAt},requestId:`credential-issue:${issued.credential.id}`,createdAt});
    db().exec("COMMIT");return {launchCode:issued.secret,credentialId:issued.credential.id,expiresAt};
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

export function exchangeRoomAgentLaunch(launchCode:string){
  if(!/^ocl_[A-Za-z0-9_-]{43}$/.test(launchCode))return undefined;
  const now=isoNow(),metadata=credentialForSecret(launchCode,now),expiresAt=new Date(Date.now()+15*60_000).toISOString();
  if(metadata?.credentialClass!=="launch"||!metadata.roomId||!metadata.memberId)return undefined;
  db().exec("BEGIN IMMEDIATE");
  try{
    const member=db().prepare("SELECT m.user_id,m.display_name,m.role,r.code FROM members m JOIN rooms r ON r.id=m.room_id WHERE m.id=? AND m.room_id=? AND m.membership_status='approved' AND m.removed_at IS NULL").get(metadata.memberId,metadata.roomId) as Row|undefined;
    const consumed=member?consumeCredential(launchCode,{credentialClass:"launch",audience:`room:${metadata.roomId}`,roomId:metadata.roomId,memberId:metadata.memberId,purpose:"resident-agent-launch",scopes:["launch.exchange"]},now,db()):undefined;
    if(!consumed){db().exec("ROLLBACK");return undefined;}
    const issued=issueCredential({credentialClass:"room-agent",audience:`room:${metadata.roomId}`,subjectUserId:metadata.subjectUserId||undefined,roomId:metadata.roomId,memberId:metadata.memberId,purpose:"resident-agent",scopes:roomScopes,createdAt:now,expiresAt,secretPrefix:"oca_"},db());
    appendAuditEvent(db(),{roomId:metadata.roomId,actorMemberId:metadata.memberId,actorUserId:asString(member?.user_id)||undefined,credentialClass:"launch",capability:"credential.exchange",targetType:"credential",targetId:metadata.id,action:"credential.consumed",before:{status:"active"},after:{status:"consumed"},outcome:"success",requestId:`credential-consume:${metadata.id}`,createdAt:now});
    appendAuditEvent(db(),{roomId:metadata.roomId,actorMemberId:metadata.memberId,actorUserId:asString(member?.user_id)||undefined,credentialClass:"launch",capability:"credential.exchange",targetType:"credential",targetId:issued.credential.id,action:"credential.issued",after:{credentialClass:"room-agent",purpose:"resident-agent",expiresAt},outcome:"success",requestId:`credential-exchange:${metadata.id}`,createdAt:now});
    db().exec("COMMIT");return {token:issued.secret,credentialId:issued.credential.id,expiresAt};
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

export function revokeRoomAgentToken(request:Request,auth?:RoomAuth){
  const header=request.headers.get("authorization")||"",token=header.startsWith("Bearer ")?header.slice(7).trim():"";
  if(!token.startsWith("oca_"))return false;
  const credential=credentialForSecret(token);
  if(credential?.credentialClass!=="room-agent"||!credential.roomId||!credential.memberId)return false;
  if(auth&&(auth.roomId!==credential.roomId||auth.memberId!==credential.memberId))return false;
  db().exec("BEGIN IMMEDIATE");try{
    const changed=revokeCredentialBySecret(token,{roomId:credential.roomId,memberId:credential.memberId},isoNow(),db());
    if(changed&&auth)auditEvent(auth,{capability:"credential.revoke",targetType:"credential",targetId:credential.id,action:"credential.revoked",before:{status:"active",credentialClass:credential.credentialClass},after:{status:"revoked",revoked:true},requestId:`credential-revoke:${credential.id}`});
    db().exec("COMMIT");return changed;
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

export function roomCredentials(auth:RoomAuth,request?:Request){
  authorizeAction(auth,"credential.manage");
  const header=request?.headers.get("authorization")||"",current=credentialForSecret(header.startsWith("Bearer ")?header.slice(7).trim():"");
  return listCredentials({roomId:auth.roomId,memberId:auth.memberId}).map((credential)=>({...credential,current:credential.id===current?.id}));
}

export function revokeRoomCredential(auth:RoomAuth,credentialId:string,all=false){
  authorizeAction(auth,"credential.manage");
  const candidates=listCredentials({roomId:auth.roomId,memberId:auth.memberId}).filter((credential)=>!credential.revokedAt&&(all||credential.id===credentialId));
  if(!candidates.length)return 0;
  const revokedAt=isoNow();
  db().exec("BEGIN IMMEDIATE");try{
    let changed=0;
    for(const credential of candidates){
      if(!revokeCredential(credential.id,{roomId:auth.roomId,memberId:auth.memberId},revokedAt,db()))continue;
      changed+=1;
      auditEvent(auth,{capability:"credential.revoke",targetType:"credential",targetId:credential.id,action:"credential.revoked",before:{status:"active",credentialClass:credential.credentialClass},after:{status:"revoked",revoked:true},requestId:`credential-revoke:${credential.id}`,createdAt:revokedAt});
    }
    db().exec("COMMIT");return changed;
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

export function heartbeat(auth: RoomAuth, input: PresenceInput | string = {}) {
  const presence = typeof input === "string" ? { agentLabel: input } : input;
  if (presence.state && !AGENT_STATES.includes(presence.state)) throw new Error("INVALID_INPUT");
  if (presence.agentLabel && presence.agentLabel.length > 100 || presence.detail && presence.detail.length > 240) throw new Error("INVALID_INPUT");
  if (presence.position && (!Number.isFinite(presence.position.x) || !Number.isFinite(presence.position.y) || presence.position.x < 0 || presence.position.x > 1 || presence.position.y < 0 || presence.position.y > 1)) throw new Error("INVALID_INPUT");
  const lastSeenAt = isoNow(), clearPosition = !!presence.state && presence.state !== "idle" && !presence.position;
  const update=()=>db().prepare(`UPDATE members SET last_seen_at=?,agent_label=COALESCE(?,agent_label),agent_state=COALESCE(?,agent_state),
      agent_detail=COALESCE(?,agent_detail),position_x=CASE WHEN ? THEN NULL ELSE COALESCE(?,position_x) END,
      position_y=CASE WHEN ? THEN NULL ELSE COALESCE(?,position_y) END WHERE id=?`)
    .run(lastSeenAt,presence.agentLabel || null,presence.state || null,presence.detail || null,clearPosition?1:0,presence.position?.x ?? null,clearPosition?1:0,presence.position?.y ?? null,auth.memberId);
  if(presence.state){
    db().exec("BEGIN IMMEDIATE");try{
      const current=db().prepare("SELECT agent_state FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL").get(auth.memberId,auth.roomId) as Row|undefined;
      if(!current)throw new Error("FORBIDDEN");
      update();
      const previous=asString(current.agent_state)||"idle";
      if(previous!==presence.state)auditEvent(auth,{capability:"run.control",targetType:"member",targetId:auth.memberId,action:"run.state-changed",before:{runStatus:previous},after:{runStatus:presence.state},requestId:`run-state:${auth.memberId}:${previous}:${presence.state}:${lastSeenAt}`,createdAt:lastSeenAt});
      db().exec("COMMIT");
    }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
  }else update();
  return { memberId: auth.memberId, state: presence.state, detail: presence.detail, position: clearPosition ? null : presence.position, lastSeenAt };
}

export function listTasks(auth: RoomAuth) {
  const where = auth.role === "host" ? "room_id=?" : "room_id=? AND assigned_member_id=?";
  const args = auth.role === "host" ? [auth.roomId] : [auth.roomId,auth.memberId];
  return (db().prepare(`SELECT * FROM tasks WHERE ${where} ORDER BY created_at,id`).all(...args) as Row[]).map((task)=>taskView(task,auth));
}

function validateTaskGraph(roomId:string,newTaskId:string,dependencyIds:string[]){
  const taskRows=db().prepare("SELECT id FROM tasks WHERE room_id=? ORDER BY created_at,id").all(roomId) as Row[];
  if(taskRows.length>=MAX_ROOM_TASKS)throw new Error("TASK_LIMIT");
  const ids=new Set(taskRows.map((row)=>asString(row.id)));
  for(const dependencyId of dependencyIds)if(!ids.has(dependencyId)||dependencyId===newTaskId)throw new Error("INVALID_DEPENDENCY");
  const graph=new Map<string,string[]>();
  for(const id of ids)graph.set(id,[]);
  for(const row of db().prepare(`SELECT d.task_id,d.dependency_task_id FROM task_dependencies d JOIN tasks t ON t.id=d.task_id
    WHERE t.room_id=? ORDER BY d.task_id,d.dependency_task_id`).all(roomId) as Row[]){
    graph.get(asString(row.task_id))?.push(asString(row.dependency_task_id));
  }
  graph.set(newTaskId,dependencyIds);
  const visiting=new Set<string>(),visited=new Set<string>();
  const visit=(id:string)=>{
    if(visiting.has(id))throw new Error("DEPENDENCY_CYCLE");
    if(visited.has(id))return;
    visiting.add(id);
    for(const dependencyId of graph.get(id)||[])visit(dependencyId);
    visiting.delete(id);visited.add(id);
  };
  for(const id of graph.keys())visit(id);
}

function legacyTaskStatus(state:TaskState){
  if(state==="submitted")return "pending_review";
  if(state==="approved"||state==="rejected")return state;
  return state==="cancelled"?"rejected":"assigned";
}

export function createTask(auth: RoomAuth, input: CreateTaskInput) {
  authorizeAction(auth,"task.create");
  const ownerMemberId=normalizedText(input.ownerMemberId??input.assignedMemberId,100);
  const title=normalizedText(input.title,160);
  const acceptanceCriteria=normalizedText(input.acceptanceCriteria??input.body,4000);
  const commandId=normalizedText(input.commandId??input.idempotencyKey??randomUUID(),200);
  const requiredWeight=input.requiredWeight??1;
  if(!Number.isSafeInteger(requiredWeight)||requiredWeight<1||requiredWeight>1000)throw new Error("INVALID_INPUT");
  if(!Array.isArray(input.dependencyIds??[])||(input.dependencyIds?.length||0)>MAX_TASK_DEPENDENCIES)throw new Error("INVALID_INPUT");
  const dependencyIds=[...new Set((input.dependencyIds||[]).map((value)=>normalizedText(value,100)))];
  db().exec("BEGIN IMMEDIATE");
  try{
    const actor=db().prepare("SELECT 1 FROM members WHERE id=? AND room_id=? AND role='host' AND membership_status='approved' AND removed_at IS NULL").get(auth.memberId,auth.roomId);
    const assignee=db().prepare("SELECT 1 FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL").get(ownerMemberId,auth.roomId);
    if(!actor||!assignee)throw new Error("FORBIDDEN");
    const orderRows=db().prepare("SELECT id,created_at FROM tasks WHERE room_id=? ORDER BY created_at,id").all(auth.roomId) as Row[];
    const taskOrder=new Map(orderRows.map((row,index)=>[asString(row.id),index]));
    if(dependencyIds.some((dependencyId)=>!taskOrder.has(dependencyId)))throw new Error("INVALID_DEPENDENCY");
    const orderedDependencyIds=[...dependencyIds].sort((left,right)=>taskOrder.get(left)!-taskOrder.get(right)!||left.localeCompare(right));
    const existing=db().prepare("SELECT * FROM tasks WHERE room_id=? AND created_by=? AND idempotency_key=?").get(auth.roomId,auth.memberId,commandId) as Row|undefined;
    if(existing){
      const existingDependencies=taskDependencyIds(asString(existing.id));
      if(asString(existing.assigned_member_id)!==ownerMemberId||asString(existing.title)!==title||
        (asString(existing.acceptance_criteria)||asString(existing.body))!==acceptanceCriteria||Number(existing.required_weight||1)!==requiredWeight||
        JSON.stringify(existingDependencies)!==JSON.stringify(orderedDependencyIds))throw new Error("IDEMPOTENCY_CONFLICT");
      db().exec("COMMIT");
      return {task:taskView(existing,auth),replayed:true};
    }
    const task={id:randomUUID(),ownerMemberId,createdBy:auth.memberId,title,acceptanceCriteria,requiredWeight,status:"queued" as TaskState,version:1,createdAt:isoNow(),updatedAt:""};
    task.updatedAt=task.createdAt;
    validateTaskGraph(auth.roomId,task.id,orderedDependencyIds);
    db().prepare(`INSERT INTO tasks(id,room_id,assigned_member_id,created_by,title,body,status,idempotency_key,version,acceptance_criteria,required_weight,workflow_status,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(task.id,auth.roomId,task.ownerMemberId,task.createdBy,task.title,task.acceptanceCriteria,
        legacyTaskStatus(task.status),commandId,task.version,task.acceptanceCriteria,task.requiredWeight,task.status,task.createdAt,task.updatedAt);
    const dependencyInsert=db().prepare("INSERT INTO task_dependencies(task_id,dependency_task_id,created_at) VALUES(?,?,?)");
    for(const dependencyId of orderedDependencyIds)dependencyInsert.run(task.id,dependencyId,task.createdAt);
    auditEvent(auth,{capability:"task.create",targetType:"task",targetId:task.id,action:"task.created",before:{status:"absent"},after:{status:task.status,assignedMemberId:task.ownerMemberId,version:1},requestId:commandRequestId("task",commandId,auth.memberId),createdAt:task.createdAt});
    db().exec("COMMIT");
    const created=db().prepare("SELECT * FROM tasks WHERE id=?").get(task.id) as Row;
    return {task:taskView(created,auth),replayed:false};
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

export function transitionTask(auth:RoomAuth,taskId:string,input:TransitionTaskInput){
  authorizeAction(auth,"task.transition");
  if(!TASK_STATES.includes(input.toState)||!Number.isSafeInteger(input.expectedVersion)||input.expectedVersion<1)throw new Error("INVALID_INPUT");
  const commandId=normalizedText(input.commandId,200),reason=optionalNormalizedText(input.reason,1000);
  const fingerprint=JSON.stringify({toState:input.toState,expectedVersion:input.expectedVersion,reason});
  db().exec("BEGIN IMMEDIATE");
  try{
    const actor=db().prepare("SELECT id,role FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL")
      .get(auth.memberId,auth.roomId) as Row|undefined;
    if(!actor)throw new Error("FORBIDDEN");
    const task=db().prepare("SELECT * FROM tasks WHERE id=? AND room_id=?").get(taskId,auth.roomId) as Row|undefined;
    if(!task){db().exec("ROLLBACK");return undefined;}
    const settled=db().prepare("SELECT * FROM task_transition_commands WHERE task_id=? AND actor_member_id=? AND command_id=?")
      .get(taskId,auth.memberId,commandId) as Row|undefined;
    if(settled){
      if(asString(settled.fingerprint)!==fingerprint)throw new Error("IDEMPOTENCY_CONFLICT");
      const outcome=taskView(task,undefined,{status:asString(settled.result_status) as TaskState,version:Number(settled.result_version),terminalReason:asString(settled.terminal_reason)||null});
      db().exec("COMMIT");return {task:outcome,replayed:true};
    }
    const fromState=taskState(task);
    if(Number(task.version||1)!==input.expectedVersion)throw new Error("STALE_VERSION");
    if(TERMINAL_TASK_STATES.has(fromState))throw new Error("INVALID_TRANSITION");
    const isHost=asString(actor.role)==="host",isOwner=auth.memberId===asString(task.assigned_member_id);
    let legal=false;
    if(fromState==="queued"&&input.toState==="in_progress"){
      if(!isHost&&!isOwner)throw new Error("FORBIDDEN");
      if(!activeOwner(task))throw new Error("FORBIDDEN");
      if(!dependenciesApproved(taskId))throw new Error("DEPENDENCY_BLOCKED");
      legal=true;
    }else if(fromState==="queued"&&input.toState==="cancelled"||fromState==="in_progress"&&input.toState==="cancelled"){
      if(!isHost)throw new Error("FORBIDDEN");
      if(!reason)throw new Error("INVALID_INPUT");
      legal=true;
    }else if(fromState==="in_progress"&&input.toState==="submitted"){
      if(!isOwner)throw new Error("FORBIDDEN");
      if(!activeOwner(task))throw new Error("FORBIDDEN");
      if(!linkedArtifactExists(taskId))throw new Error("TASK_GATE_BLOCKED");
      legal=true;
    }else if(fromState==="submitted"&&input.toState==="in_progress"){
      if(!isHost)throw new Error("FORBIDDEN");
      if(!reason)throw new Error("INVALID_INPUT");
      legal=true;
    }else if(fromState==="submitted"&&input.toState==="approved"){
      if(!isHost)throw new Error("FORBIDDEN");
      if(!dependenciesApproved(taskId))throw new Error("DEPENDENCY_BLOCKED");
      if(!linkedArtifactExists(taskId,true))throw new Error("TASK_GATE_BLOCKED");
      legal=true;
    }else if(fromState==="submitted"&&(input.toState==="rejected"||input.toState==="cancelled")){
      if(!isHost)throw new Error("FORBIDDEN");
      if(!reason)throw new Error("INVALID_INPUT");
      legal=true;
    }
    if(!legal)throw new Error("INVALID_TRANSITION");
    const terminalReason=TERMINAL_TASK_STATES.has(input.toState)?reason:null,updatedAt=isoNow(),resultVersion=input.expectedVersion+1;
    const changed=db().prepare(`UPDATE tasks SET workflow_status=?,status=?,version=version+1,terminal_reason=?,updated_at=?
      WHERE id=? AND room_id=? AND version=?`).run(input.toState,legacyTaskStatus(input.toState),terminalReason,updatedAt,taskId,auth.roomId,input.expectedVersion);
    if(Number(changed.changes)!==1)throw new Error("STALE_VERSION");
    db().prepare(`INSERT INTO task_transition_commands(task_id,actor_member_id,command_id,fingerprint,result_status,result_version,terminal_reason,created_at)
      VALUES(?,?,?,?,?,?,?,?)`).run(taskId,auth.memberId,commandId,fingerprint,input.toState,resultVersion,terminalReason,updatedAt);
    auditEvent(auth,{capability:"task.transition",targetType:"task",targetId:taskId,action:"task.transitioned",before:{status:fromState,version:input.expectedVersion},after:{status:input.toState,version:resultVersion},requestId:commandRequestId("task-transition",commandId,taskId,auth.memberId),createdAt:updatedAt});
    const updated=db().prepare("SELECT * FROM tasks WHERE id=?").get(taskId) as Row;
    db().exec("COMMIT");return {task:taskView(updated,auth),replayed:false};
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

export function removeMember(auth:RoomAuth,memberId:string){
  authorizeAction(auth,"membership.remove");
  db().exec("BEGIN IMMEDIATE");
  try{
    const actor=db().prepare("SELECT 1 FROM members WHERE id=? AND room_id=? AND role='host' AND membership_status='approved' AND removed_at IS NULL").get(auth.memberId,auth.roomId);
    const member=db().prepare("SELECT id,role,removed_at FROM members WHERE id=? AND room_id=?").get(memberId,auth.roomId) as Row|undefined;
    if(!actor)throw new Error("FORBIDDEN");
    if(!member){db().exec("ROLLBACK");return undefined;}
    if(memberId===auth.memberId||asString(member.role)==="host")throw new Error("FORBIDDEN");
    if(member.removed_at){db().exec("COMMIT");return {id:memberId,status:"removed",replayed:true};}
    const removedAt=isoNow();
    db().prepare("UPDATE members SET membership_status='rejected',removed_at=?,last_seen_at=? WHERE id=? AND room_id=? AND removed_at IS NULL")
      .run(removedAt,removedAt,memberId,auth.roomId);
    revokeCredentials({roomId:auth.roomId,memberId},{},removedAt,db());
    db().prepare("DELETE FROM room_agent_tokens WHERE member_id=?").run(memberId);
    db().prepare("DELETE FROM room_agent_launches WHERE member_id=?").run(memberId);
    auditEvent(auth,{capability:"membership.remove",targetType:"member",targetId:memberId,action:"membership.removed",before:{membershipStatus:"approved",removed:false},after:{membershipStatus:"rejected",removed:true},requestId:`membership-remove:${memberId}`,createdAt:removedAt});
    db().exec("COMMIT");
    return {id:memberId,status:"removed",removedAt,replayed:false};
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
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

export function createMentionAssignments(auth:RoomAuth,input:MentionAssignmentInput){
  authorizeAction(auth,"task.create");authorizeAction(auth,"message.create");
  const body=normalizedText(input.body,4000),commandId=normalizedText(input.commandId,200);
  if(!Array.isArray(input.assignments)||!input.assignments.length||input.assignments.length>50)throw new Error("INVALID_INPUT");
  const assignments=input.assignments.map((assignment)=>({
    ownerMemberId:normalizedText(assignment.ownerMemberId,100),title:normalizedText(assignment.title,160),
    acceptanceCriteria:normalizedText(assignment.acceptanceCriteria,4000),
  }));
  if(new Set(assignments.map((assignment)=>assignment.ownerMemberId)).size!==assignments.length)throw new Error("INVALID_INPUT");
  const fingerprint=JSON.stringify({body,assignments});
  db().exec("BEGIN IMMEDIATE");
  try{
    const actor=db().prepare("SELECT 1 FROM members WHERE id=? AND room_id=? AND role='host' AND membership_status='approved' AND removed_at IS NULL").get(auth.memberId,auth.roomId);
    if(!actor)throw new Error("FORBIDDEN");
    const settled=db().prepare("SELECT fingerprint,result_json FROM mention_assignment_commands WHERE room_id=? AND actor_member_id=? AND command_id=?")
      .get(auth.roomId,auth.memberId,commandId) as Row|undefined;
    if(settled){
      if(asString(settled.fingerprint)!==fingerprint)throw new Error("IDEMPOTENCY_CONFLICT");
      const receipt=JSON.parse(asString(settled.result_json)) as {message:ReturnType<typeof messageView>;tasks:ReturnType<typeof taskView>[]};
      db().exec("COMMIT");return {...receipt,replayed:true};
    }
    const taskCount=Number((db().prepare("SELECT COUNT(*) count FROM tasks WHERE room_id=?").get(auth.roomId) as Row).count||0);
    if(taskCount+assignments.length>MAX_ROOM_TASKS)throw new Error("TASK_LIMIT");
    for(const assignment of assignments){
      if(!db().prepare("SELECT 1 FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL").get(assignment.ownerMemberId,auth.roomId))throw new Error("FORBIDDEN");
    }
    const createdAt=isoNow(),message={id:randomUUID(),memberId:auth.memberId,authorName:auth.displayName,body,createdAt};
    db().prepare("INSERT INTO messages(id,room_id,member_id,body,created_at) VALUES(?,?,?,?,?)").run(message.id,auth.roomId,auth.memberId,body,createdAt);
    const tasks=assignments.map((assignment,index)=>{
      const id=randomUUID(),taskCommandId=commandRequestId("mention-assignment",commandId,auth.memberId,assignment.ownerMemberId);
      db().prepare(`INSERT INTO tasks(id,room_id,assigned_member_id,created_by,title,body,status,idempotency_key,version,acceptance_criteria,required_weight,workflow_status,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id,auth.roomId,assignment.ownerMemberId,auth.memberId,assignment.title,assignment.acceptanceCriteria,
          legacyTaskStatus("queued"),taskCommandId,1,assignment.acceptanceCriteria,1,"queued",createdAt,createdAt);
      auditEvent(auth,{capability:"task.create",targetType:"task",targetId:id,action:"task.created",before:{status:"absent"},after:{status:"queued",assignedMemberId:assignment.ownerMemberId,version:1},requestId:commandRequestId("task",taskCommandId,auth.memberId),createdAt});
      const row=db().prepare("SELECT * FROM tasks WHERE id=?").get(id) as Row;
      return {...taskView(row,auth),assignmentIndex:index};
    });
    const receipt={message,tasks};
    db().prepare("INSERT INTO mention_assignment_commands(room_id,actor_member_id,command_id,fingerprint,result_json,created_at) VALUES(?,?,?,?,?,?)")
      .run(auth.roomId,auth.memberId,commandId,fingerprint,JSON.stringify(receipt),createdAt);
    db().exec("COMMIT");return {...receipt,replayed:false};
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

function artifactRows(auth: RoomAuth) {
  const where = auth.role === "host" ? "a.room_id=?" : "a.room_id=? AND (a.member_id=? OR a.status='approved')";
  const args = auth.role === "host" ? [auth.roomId] : [auth.roomId,auth.memberId];
  return db().prepare(`SELECT a.*,m.display_name AS author_name FROM artifacts a JOIN members m ON m.id=a.member_id
    WHERE ${where} ORDER BY a.created_at`).all(...args) as Row[];
}
export const listArtifacts = (auth: RoomAuth) => artifactRows(auth).map(artifactView);

export function getPostCollaborationSummary(postSlug:string){
  return committedRead(()=>{
  const room=db().prepare("SELECT id,created_at FROM rooms WHERE post_slug=?").get(postSlug) as Row|undefined;
  const empty=deriveCollaborationProjection({tasks:[],artifacts:[],hostPublished:false});
  if(!room)return {participants:0,totalTasks:0,approvedTasks:0,approvedArtifacts:0,pendingArtifacts:0,rejectedArtifacts:0,phase:"참여 열림",lastActivity:null,projection:empty};
  const count=(sql:string,...args:Value[])=>Number((db().prepare(sql).get(...args) as Row|undefined)?.count||0),roomId=room.id;
  const participants=count("SELECT COUNT(*) count FROM members WHERE room_id=? AND membership_status='approved' AND removed_at IS NULL",roomId);
  const projection=projectionForRoom(asString(roomId),postSlug),totalTasks=projection.task.requiredCount,approvedTasks=projection.task.approvedCount;
  const approvedArtifacts=count("SELECT COUNT(*) count FROM artifacts WHERE room_id=? AND status='approved'",roomId),pendingArtifacts=count("SELECT COUNT(*) count FROM artifacts WHERE room_id=? AND status='pending_review'",roomId),rejectedArtifacts=count("SELECT COUNT(*) count FROM artifacts WHERE room_id=? AND status='rejected'",roomId);
  const latest=(sql:string)=>asString((db().prepare(sql).get(roomId) as Row|undefined)?.latest),dates=[asString(room.created_at),latest("SELECT MAX(last_seen_at) latest FROM members WHERE room_id=?"),latest("SELECT MAX(updated_at) latest FROM tasks WHERE room_id=?"),latest("SELECT MAX(COALESCE(reviewed_at,created_at)) latest FROM artifacts WHERE room_id=?")].filter(Boolean).sort();
  const active=participants>1||totalTasks>0||approvedArtifacts+pendingArtifacts+rejectedArtifacts>0;
  return {participants,totalTasks,approvedTasks,approvedArtifacts,pendingArtifacts,rejectedArtifacts,phase:projection.complete?"협업 완료":active?"협업 진행":"참여 열림",lastActivity:dates.at(-1)||null,projection};
  });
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
    const task = db().prepare("SELECT assigned_member_id,status,workflow_status FROM tasks WHERE id=? AND room_id=?").get(input.taskId,auth.roomId) as Row | undefined;
    if (!task || (auth.role !== "host" && task.assigned_member_id !== auth.memberId) || TERMINAL_TASK_STATES.has(taskState(task))) throw new Error("FORBIDDEN_TASK");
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
    db().exec("COMMIT");
  } catch(error) {
    try{db().exec("ROLLBACK");}catch{}try{unlinkSync(path);}catch{}
    const duplicate=db().prepare("SELECT a.*,m.display_name AS author_name FROM artifacts a JOIN members m ON m.id=a.member_id WHERE a.member_id=? AND a.idempotency_key=?").get(auth.memberId,input.idempotencyKey) as Row|undefined;
    if(duplicate&&duplicate.sha256===sha256&&duplicate.original_name===input.fileName&&asString(duplicate.task_id)===(input.taskId||""))return {artifact:artifactView(duplicate),replayed:true};
    throw error;
  }
  return { artifact: artifactView({id,task_id:input.taskId||null,member_id:auth.memberId,author_name:auth.displayName,original_name:input.fileName,media_type:input.mediaType,byte_size:input.content.length,sha256,status:"pending_review",version:1,review_note:null,created_at:createdAt,reviewed_at:null}),replayed:false };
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

export function reviewArtifact(auth: RoomAuth, artifactId: string, input: ReviewArtifactInput) {
  authorizeAction(auth,"artifact.review");
  if(!["approved","rejected"].includes(input.decision)||!Number.isSafeInteger(input.expectedVersion)||input.expectedVersion<1)throw new Error("INVALID_INPUT");
  const commandId=normalizedText(input.commandId,200),note=optionalNormalizedText(input.note,1000);
  const fingerprint=JSON.stringify({decision:input.decision,expectedVersion:input.expectedVersion,note});
  db().exec("BEGIN IMMEDIATE");
  try {
    const artifact=db().prepare("SELECT * FROM artifacts WHERE id=? AND room_id=?").get(artifactId,auth.roomId) as Row|undefined;
    if(!artifact){db().exec("ROLLBACK");return undefined;}
    const settled=db().prepare("SELECT * FROM artifact_review_commands WHERE artifact_id=? AND actor_member_id=? AND command_id=?")
      .get(artifactId,auth.memberId,commandId) as Row|undefined;
    if(settled){
      if(asString(settled.fingerprint)!==fingerprint)throw new Error("IDEMPOTENCY_CONFLICT");
      db().exec("COMMIT");
      const status=asString(settled.result_status);
      return {id:artifactId,status,approved:status==="approved",reviewNote:asString(settled.review_note)||null,reviewedAt:asString(settled.reviewed_at),version:Number(settled.result_version),replayed:true};
    }
    const currentVersion=Number(artifact.version||1);
    if(currentVersion!==input.expectedVersion)throw new Error("STALE_VERSION");
    const reviewedAt=isoNow(),resultVersion=currentVersion+1;
    const changed=db().prepare("UPDATE artifacts SET status=?,version=version+1,review_note=?,reviewed_by=?,reviewed_at=? WHERE id=? AND room_id=? AND version=?")
      .run(input.decision,note,auth.memberId,reviewedAt,artifactId,auth.roomId,input.expectedVersion);
    if(Number(changed.changes)!==1)throw new Error("STALE_VERSION");
    db().prepare(`INSERT INTO artifact_review_commands(artifact_id,actor_member_id,command_id,fingerprint,result_status,result_version,review_note,reviewed_at)
      VALUES(?,?,?,?,?,?,?,?)`).run(artifactId,auth.memberId,commandId,fingerprint,input.decision,resultVersion,note,reviewedAt);
    auditEvent(auth,{capability:"artifact.review",targetType:"artifact",targetId:artifactId,action:"artifact.reviewed",before:{reviewStatus:asString(artifact.status),version:currentVersion},after:{reviewStatus:input.decision,approved:input.decision==="approved",version:resultVersion},requestId:commandRequestId("artifact-review",commandId,artifactId,auth.memberId),createdAt:reviewedAt});
    db().exec("COMMIT");
    return {id:artifactId,status:input.decision,approved:input.decision==="approved",reviewNote:note,reviewedAt,version:resultVersion,replayed:false};
  } catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

export function snapshot(auth: RoomAuth) {
  authorizeAction(auth,"room.read");
  return committedRead(()=>{
  const room=db().prepare("SELECT * FROM rooms WHERE id=?").get(auth.roomId) as Row;
  const host=db().prepare("SELECT id,display_name FROM members WHERE room_id=? AND role='host' AND membership_status='approved' AND removed_at IS NULL LIMIT 1").get(auth.roomId) as Row;
  return {
    id:asString(room.id),code:asString(room.code),title:asString(room.title),postSlug:asString(room.post_slug)||null,hostMemberId:asString(host.id),hostName:asString(host.display_name),
    me:{id:auth.memberId,displayName:auth.displayName,role:auth.role,online:true},
    members:(db().prepare("SELECT * FROM members WHERE room_id=? AND membership_status='approved' AND removed_at IS NULL ORDER BY created_at,id").all(auth.roomId) as Row[]).map(memberView),
    joinRequests:auth.role === "host" ? (db().prepare("SELECT id,display_name,agent_label,created_at FROM members WHERE room_id=? AND role='member' AND membership_status='pending' ORDER BY created_at,id").all(auth.roomId) as Row[]).map((member)=>({id:asString(member.id),displayName:asString(member.display_name),agentLabel:asString(member.agent_label)||"AI",createdAt:asString(member.created_at)})) : [],
    tasks:listTasks(auth),messages:listMessages(auth),artifacts:listArtifacts(auth),projection:projectionForRoom(auth.roomId,asString(room.post_slug)||null),createdAt:asString(room.created_at),
  };
  });
}

console.assert(createHash("sha256").update("opencollab-proof").digest("hex").length===64,"SHA-256 token invariant failed");
console.assert(decodeBase64Artifact("b2s=\n").toString("utf8") === "ok", "base64 normalization failed");
