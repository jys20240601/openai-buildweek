import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { database } from "@/lib/db";

type Value = string | number | bigint | Uint8Array | null;
type Row = Record<string, Value>;
export type AuditInput = {
  roomId: string;
  actorMemberId: string;
  actorUserId?: string;
  credentialClass: string;
  capability: string;
  targetType: string;
  targetId: string;
  action: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  outcome: string;
  requestId: string;
  createdAt?: string;
};

const STATE_KEYS = new Set([
  "status","role","membershipStatus","removed","assignedMemberId","version","approved","decision",
  "credentialClass","purpose","expiresAt","revoked","reviewStatus","publicationStatus","runStatus",
]);
const asString = (value: Value | undefined) => value == null ? "" : String(value);
const safeText = (value: string, max = 200) => !!value && value.length <= max && !/[\u0000-\u001f]/.test(value);

function sanitizedState(state?: Record<string, unknown>) {
  if (!state) return null;
  const safe: Record<string, string | number | boolean | null> = {};
  for (const [key,value] of Object.entries(state)) {
    if (!STATE_KEYS.has(key) || value !== null && !["string","number","boolean"].includes(typeof value)) continue;
    if (typeof value === "string" && value.length > 200) continue;
    safe[key] = value as string | number | boolean | null;
  }
  return Object.keys(safe).length ? JSON.stringify(safe) : null;
}

function view(row: Row) {
  const parse = (value: Value | undefined) => { try { return value ? JSON.parse(asString(value)) as Record<string,unknown> : null; } catch { return null; } };
  return {
    id:asString(row.id),sequence:Number(row.sequence),roomId:asString(row.room_id),
    actorMemberId:asString(row.actor_member_id),actorUserId:asString(row.actor_user_id)||null,
    credentialClass:asString(row.credential_class),capability:asString(row.capability),
    targetType:asString(row.target_type),targetId:asString(row.target_id),action:asString(row.action),
    before:parse(row.before_json),after:parse(row.after_json),outcome:asString(row.outcome),
    requestId:asString(row.request_id),createdAt:asString(row.created_at),
  };
}

export function appendAuditEvent(connection:DatabaseSync,input:AuditInput){
  const values=[input.roomId,input.actorMemberId,input.credentialClass,input.capability,input.targetType,input.targetId,input.action,input.outcome,input.requestId];
  if(values.some((value)=>!safeText(value))||input.actorUserId&&!safeText(input.actorUserId))throw new Error("INVALID_AUDIT_EVENT");
  if(!/^[a-z][a-z0-9.-]{1,79}$/.test(input.action)||!/^[a-z][a-z0-9.-]{1,79}$/.test(input.capability))throw new Error("INVALID_AUDIT_EVENT");
  const id=randomUUID(),createdAt=input.createdAt||new Date().toISOString();
  const changed=connection.prepare(`INSERT OR IGNORE INTO audit_events(
    id,room_id,actor_member_id,actor_user_id,credential_class,capability,target_type,target_id,action,before_json,after_json,outcome,request_id,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    id,input.roomId,input.actorMemberId,input.actorUserId||null,input.credentialClass,input.capability,input.targetType,input.targetId,
    input.action,sanitizedState(input.before),sanitizedState(input.after),input.outcome,input.requestId,createdAt,
  );
  if(Number(changed.changes))return{id,replayed:false};
  const existing=connection.prepare("SELECT id FROM audit_events WHERE room_id=? AND action=? AND outcome=? AND request_id=?")
    .get(input.roomId,input.action,input.outcome,input.requestId) as Row|undefined;
  if(!existing)throw new Error("AUDIT_CONFLICT");
  return{id:asString(existing.id),replayed:true};
}

export function recordAuditEvent(input:AuditInput,connection:DatabaseSync=database()){
  connection.exec("BEGIN IMMEDIATE");try{const result=appendAuditEvent(connection,input);connection.exec("COMMIT");return result;}catch(error){try{connection.exec("ROLLBACK");}catch{}throw error;}
}

export function listAuditEvents(roomId:string,input:{limit?:number;cursor?:string}={},connection:DatabaseSync=database()){
  if(!safeText(roomId))throw new Error("INVALID_INPUT");
  const limit=Math.min(100,Math.max(1,Math.trunc(input.limit||50)));
  let cursor:number|undefined;
  if(input.cursor!==undefined){cursor=Number(input.cursor);if(!Number.isSafeInteger(cursor)||cursor<=0)throw new Error("INVALID_CURSOR");}
  const rows=(cursor
    ?connection.prepare("SELECT * FROM audit_events WHERE room_id=? AND sequence<? ORDER BY sequence DESC LIMIT ?").all(roomId,cursor,limit+1)
    :connection.prepare("SELECT * FROM audit_events WHERE room_id=? ORDER BY sequence DESC LIMIT ?").all(roomId,limit+1)) as Row[];
  const hasMore=rows.length>limit,visible=rows.slice(0,limit);
  return{events:visible.map(view),nextCursor:hasMore?String(visible.at(-1)!.sequence):null};
}
