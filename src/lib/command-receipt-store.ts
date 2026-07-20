import { createHash,randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

type Value=string|number|bigint|Uint8Array|null;
type Row=Record<string,Value>;
type Json=string|number|boolean|null|Json[]|{[key:string]:Json};
export type CommandReceiptKey={scopeType:"account"|"room";scopeId:string;actorScope:string;capability:string;commandId:string};
export type CommandReceipt={id:string;scopeType:"account"|"room";scopeId:string;actorScope:string;capability:string;commandId:string;fingerprint:string;result:Record<string,Json>;eventStartSequence:number|null;eventEndSequence:number|null;createdAt:string};

const text=(value:Value|undefined)=>value==null?"":String(value);
const valid=(value:string,max=200)=>!!value&&[...value].length<=max&&!/[\u0000-\u001f\u007f]/.test(value);
function canonical(value:unknown):Json{
  if(value===null||typeof value==="boolean"||typeof value==="string")return typeof value==="string"?value.normalize("NFC"):value;
  if(typeof value==="number"&&Number.isFinite(value))return value;
  if(Array.isArray(value))return value.map(canonical);
  if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value as Record<string,unknown>).filter(([,item])=>item!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)]));
  throw new Error("INVALID_COMMAND_FINGERPRINT");
}
export function commandFingerprint(value:unknown){return createHash("sha256").update(JSON.stringify(canonical(value)),"utf8").digest("hex");}
function view(row:Row):CommandReceipt{return{id:text(row.id),scopeType:text(row.scope_type) as "account"|"room",scopeId:text(row.scope_id),actorScope:text(row.actor_scope),capability:text(row.capability),commandId:text(row.command_id),fingerprint:text(row.fingerprint),result:JSON.parse(text(row.result_json)) as Record<string,Json>,eventStartSequence:row.event_start_sequence===null?null:Number(row.event_start_sequence),eventEndSequence:row.event_end_sequence===null?null:Number(row.event_end_sequence),createdAt:text(row.created_at)};}

export function findCommandReceipt(connection:DatabaseSync,key:CommandReceiptKey,fingerprint:string){
  const row=connection.prepare("SELECT * FROM command_receipts WHERE scope_type=? AND scope_id=? AND actor_scope=? AND capability=? AND command_id=?").get(key.scopeType,key.scopeId,key.actorScope,key.capability,key.commandId) as Row|undefined;
  if(!row)return undefined;
  const receipt=view(row);if(receipt.fingerprint!==fingerprint)throw new Error("IDEMPOTENCY_CONFLICT");return receipt;
}
export function storeCommandReceipt(connection:DatabaseSync,key:CommandReceiptKey,fingerprint:string,result:Record<string,Json>,eventRange?:{start:number;end:number},createdAt=new Date().toISOString()){
  if(!connection.isTransaction)throw new Error("COMMAND_RECEIPT_TRANSACTION_REQUIRED");
  if(!["account","room"].includes(key.scopeType)||!valid(key.scopeId)||!valid(key.actorScope)||!valid(key.capability,80)||!valid(key.commandId,400)||!/^[a-z][a-z0-9.-]{1,79}$/.test(key.capability))throw new Error("INVALID_COMMAND_ID");
  const safe=canonical(result) as Record<string,Json>,json=JSON.stringify(safe);
  if(Buffer.byteLength(json,"utf8")>8192||/(?:token|secret|password|localPath|reasoning|rawOutput)/i.test(json))throw new Error("INVALID_COMMAND_RECEIPT");
  const receipt:CommandReceipt={id:randomUUID(),scopeType:key.scopeType,scopeId:key.scopeId,actorScope:key.actorScope,capability:key.capability,commandId:key.commandId,fingerprint,result:safe,eventStartSequence:eventRange?.start??null,eventEndSequence:eventRange?.end??null,createdAt};
  connection.prepare(`INSERT INTO command_receipts(id,scope_type,scope_id,actor_scope,capability,command_id,fingerprint,result_json,event_start_sequence,event_end_sequence,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(receipt.id,receipt.scopeType,receipt.scopeId,receipt.actorScope,receipt.capability,receipt.commandId,receipt.fingerprint,json,receipt.eventStartSequence,receipt.eventEndSequence,receipt.createdAt);
  return receipt;
}
