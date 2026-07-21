import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { database } from "@/lib/db";
import { commandFingerprint,findCommandReceipt,storeCommandReceipt } from "@/lib/command-receipt-store";

type Value=string|number|bigint|Uint8Array|null;
type Row=Record<string,Value>;
type Scalar=string|number|boolean|null;

export const ROOM_EVENT_TYPES=[
  "room.created","membership.requested","membership.approved","membership.rejected","membership.removed",
  "credential.issued","credential.consumed","credential.revoked","message.created","task.created","task.transitioned",
  "artifact.submitted","artifact.reviewed",
  "agent.run.claimed","agent.run.rekeyed","agent.run.renewed","agent.run.transitioned",
  "agent.run.cancelled","agent.run.retried","agent.run.released","agent.run.expired",
  "agent.run.budget_exhausted","agent.wakeup.suppressed",
  "connector.session.started","connector.session.ended","connector.preflight.reported",
  "workspace.consent.granted","workspace.consent.revoked",
  "role.contract.proposed","role.contract.countered","role.contract.ratified","role.contract.abandoned",
  "agent.authority.revoked",
  "artifact.revision_submitted","artifact.review_recorded","artifact.publication_decided",
  "movement.intent_created",
] as const;
export type RoomEventType=typeof ROOM_EVENT_TYPES[number];

const payloadKeys:Record<RoomEventType,readonly string[]>={
  "room.created":["postLinked"],
  "membership.requested":["role","status"],
  "membership.approved":["role","status"],
  "membership.rejected":["role","status"],
  "membership.removed":["role","status"],
  "credential.issued":["credentialClass","purpose","expiresAt"],
  "credential.consumed":["credentialClass","purpose"],
  "credential.revoked":["credentialClass","purpose"],
  "message.created":["bodyLength","speechKind"],
  "task.created":["status","version","ownerMemberId","dependencyCount","requiredWeight"],
  "task.transitioned":["fromState","toState","version"],
  "artifact.submitted":["taskId","mediaType","byteSize","version","status"],
  "artifact.reviewed":["status","version"],
  "agent.run.claimed":["state","version","fenceGeneration","credentialEpoch","leaseExpiresAt","wakeupKind"],
  "agent.run.rekeyed":["state","version","fenceGeneration","credentialEpoch","leaseExpiresAt"],
  "agent.run.renewed":["state","version","fenceGeneration","leaseExpiresAt"],
  "agent.run.transitioned":["fromState","toState","version","fenceGeneration","leaseExpiresAt","terminalReason"],
  "agent.run.cancelled":["fromState","toState","version","fenceGeneration","terminalReason"],
  "agent.run.retried":["state","version","fenceGeneration","retryRunId","terminalReason"],
  "agent.run.released":["fromState","toState","version","fenceGeneration","terminalReason"],
  "agent.run.expired":["fromState","toState","version","fenceGeneration","terminalReason"],
  "agent.run.budget_exhausted":["fromState","toState","version","fenceGeneration","terminalReason","budget"],
  "agent.wakeup.suppressed":["wakeupKind","terminalReason","budget"],
  "connector.session.started":["connectorVersion","runtimeName","runtimeVersion","runtimeVerified"],
  "connector.session.ended":["endReason"],
  "connector.preflight.reported":["codexAvailable","nodeSupported","loginPresent","connectorSupported"],
  // Consent carries a length, never the label or the workspace path it was derived from: this feed is
  // readable by every approved member, so the label would leak one member's local filesystem to the room.
  "workspace.consent.granted":["labelLength"],
  "workspace.consent.revoked":["terminatedRuns"],
  "role.contract.proposed":["contractId","state","version","turnIndex","proposalCount"],
  "role.contract.countered":["contractId","state","version","turnIndex","proposalCount"],
  "role.contract.ratified":["contractId","state","version","taskCount"],
  "role.contract.abandoned":["contractId","state","terminalReason","version"],
  "agent.authority.revoked":["credentialClass","purpose","terminatedRuns"],
  "artifact.revision_submitted":["taskId","lineageId","revisionNumber","previousArtifactId","producingRunId","mediaType","byteSize"],
  "artifact.review_recorded":["lineageId","revisionNumber","artifactVersion","decision","evidenceRefCount"],
  "artifact.publication_decided":["lineageId","revisionNumber","artifactVersion","decisionVersion","decision"],
  "movement.intent_created":["messageId","sourceMemberId","targetMemberId","destinationXPermille","destinationYPermille"],
};

export type RoomEvent={
  id:string;roomId:string;sequence:number;type:RoomEventType;actorMemberId:string|null;targetType:string;targetId:string;
  targetMemberId:string|null;causeEventId:string|null;correlationId:string|null;commandId:string|null;auditEventId:string|null;
  payload:Record<string,Scalar>;createdAt:string;
};
export type AppendRoomEventInput={
  roomId:string;type:RoomEventType;actorMemberId?:string;targetType:string;targetId:string;targetMemberId?:string;
  causeEventId?:string;correlationId?:string;commandId?:string;auditEventId?:string;payload?:Record<string,unknown>;createdAt?:string;
};

function cleanText(value:unknown,max:number){
  if(typeof value!=="string")throw new Error("INVALID_EVENT_PAYLOAD");
  const text=value.normalize("NFC");
  if([...text].length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text))throw new Error("INVALID_EVENT_PAYLOAD");
  return text;
}

// Every payload key is typed exactly once here. A key absent from both sets is a string key, so
// adding an event type means extending its allowlist and, only for non-strings, one of these sets.
const BOOLEAN_PAYLOAD_KEYS=new Set(["postLinked","runtimeVerified","codexAvailable","nodeSupported","loginPresent","connectorSupported"]);
const INTEGER_PAYLOAD_KEYS=new Set([
  "bodyLength","version","dependencyCount","requiredWeight","byteSize","fenceGeneration","credentialEpoch",
  "labelLength","terminatedRuns","turnIndex","proposalCount","taskCount","revisionNumber","artifactVersion",
  "decisionVersion","evidenceRefCount",
  "destinationXPermille","destinationYPermille",
]);

function safePayload(type:RoomEventType,input:Record<string,unknown>={}){
  const allowed=new Set(payloadKeys[type]),output:Record<string,Scalar>={};
  for(const [key,value] of Object.entries(input)){
    if(!allowed.has(key))throw new Error("INVALID_EVENT_PAYLOAD");
    if(BOOLEAN_PAYLOAD_KEYS.has(key)&&typeof value==="boolean")output[key]=value;
    else if(INTEGER_PAYLOAD_KEYS.has(key)&&typeof value==="number"&&Number.isSafeInteger(value)&&value>=0)output[key]=value;
    else if(!BOOLEAN_PAYLOAD_KEYS.has(key)&&!INTEGER_PAYLOAD_KEYS.has(key)&&typeof value==="string")output[key]=cleanText(value,500);
    else if(value===null)output[key]=null;
    else throw new Error("INVALID_EVENT_PAYLOAD");
  }
  const json=JSON.stringify(output);
  if(Buffer.byteLength(json,"utf8")>4096)throw new Error("INVALID_EVENT_PAYLOAD");
  return {output,json};
}

const text=(value:Value|undefined)=>value==null?"":String(value);
function view(row:Row):RoomEvent{
  return {
    id:text(row.id),roomId:text(row.room_id),sequence:Number(row.sequence),type:text(row.event_type) as RoomEventType,
    actorMemberId:text(row.actor_member_id)||null,targetType:text(row.target_type),targetId:text(row.target_id),
    targetMemberId:text(row.target_member_id)||null,causeEventId:text(row.cause_event_id)||null,
    correlationId:text(row.correlation_id)||null,commandId:text(row.command_id)||null,auditEventId:text(row.audit_event_id)||null,
    payload:JSON.parse(text(row.payload_json)) as Record<string,Scalar>,createdAt:text(row.created_at),
  };
}

export type RoomEventViewer={memberId:string;role:"host"|"member"};
const RUN_DIAGNOSTIC_KEYS=new Set(["version","fenceGeneration","credentialEpoch","leaseExpiresAt"]);

/**
 * Run fence, version, credential epoch, lease deadline, and command identity are host and
 * run-owner diagnostics. Ordinary members read the same ordered feed without them, matching the
 * scoping listAgentRuns and the run-monitor UI already enforce.
 *
 * Phase 3 leaves this projection untouched. Only `agent.run.*` events are narrowed, so the new
 * contract, consent, connector, and authority events reach every approved member in full. That is
 * deliberate: turnIndex and proposalCount are how the room watches two agents negotiate roles, and
 * hiding them from non-owners would make the negotiation unobservable to the very audience it
 * exists for. Those keys are bounded integers and carry no path, label, token, or free text, so
 * they are safe to publish; the scalar-only allowlist above, not this projection, is what keeps
 * sensitive values out of the feed.
 */
export function projectRoomEvent(event:RoomEvent,viewer?:RoomEventViewer):RoomEvent{
  if(!viewer||viewer.role==="host"||!event.type.startsWith("agent.run.")||event.targetMemberId===viewer.memberId)return event;
  const payload:Record<string,Scalar>={};
  for(const [key,value] of Object.entries(event.payload))if(!RUN_DIAGNOSTIC_KEYS.has(key))payload[key]=value;
  return {...event,commandId:null,payload};
}

export function appendRoomEvent(connection:DatabaseSync,input:AppendRoomEventInput){
  if(!connection.isTransaction)throw new Error("ROOM_EVENT_TRANSACTION_REQUIRED");
  if(!ROOM_EVENT_TYPES.includes(input.type)||!input.roomId||!input.targetType||!input.targetId)throw new Error("INVALID_EVENT");
  const {output,json}=safePayload(input.type,input.payload);
  const allocated=connection.prepare("UPDATE rooms SET event_sequence=event_sequence+1 WHERE id=? RETURNING event_sequence").get(input.roomId) as Row|undefined;
  if(!allocated)throw new Error("ROOM_NOT_FOUND");
  const event:RoomEvent={
    id:randomUUID(),roomId:input.roomId,sequence:Number(allocated.event_sequence),type:input.type,
    actorMemberId:input.actorMemberId||null,targetType:cleanText(input.targetType,80),targetId:cleanText(input.targetId,200),
    targetMemberId:input.targetMemberId||null,causeEventId:input.causeEventId||null,correlationId:input.correlationId||null,
    commandId:input.commandId||null,auditEventId:input.auditEventId||null,payload:output,createdAt:input.createdAt||new Date().toISOString(),
  };
  for(const value of [event.actorMemberId,event.targetMemberId,event.causeEventId,event.correlationId,event.commandId,event.auditEventId])if(value!==null)cleanText(value,200);
  connection.prepare(`INSERT INTO room_events(id,room_id,sequence,event_type,actor_member_id,target_type,target_id,target_member_id,cause_event_id,correlation_id,command_id,audit_event_id,payload_json,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(event.id,event.roomId,event.sequence,event.type,event.actorMemberId,event.targetType,event.targetId,event.targetMemberId,event.causeEventId,event.correlationId,event.commandId,event.auditEventId,json,event.createdAt);
  return event;
}

export function listRoomEvents(roomId:string,input:{after?:number;limit?:number;viewer?:RoomEventViewer}={},connection:DatabaseSync=database()){
  const after=input.after??0,limit=input.limit??100;
  if(!Number.isSafeInteger(after)||after<0||!Number.isSafeInteger(limit)||limit<1||limit>200)throw new Error("INVALID_INPUT");
  const rows=connection.prepare("SELECT * FROM room_events WHERE room_id=? AND sequence>? ORDER BY sequence LIMIT ?").all(roomId,after,limit+1) as Row[];
  const latest=connection.prepare("SELECT event_sequence FROM rooms WHERE id=?").get(roomId) as Row|undefined;
  return {kind:"events" as const,events:rows.slice(0,limit).map((row)=>projectRoomEvent(view(row),input.viewer)),latestSequence:Number(latest?.event_sequence||0),hasMore:rows.length>limit};
}

export type RoomEventRepairReason="missing"|"invalid"|"ahead"|"gap";
export function readRoomEventRange<T>(roomId:string,input:{after?:unknown;limit?:number;viewer?:RoomEventViewer},snapshot:()=>T,connection:DatabaseSync=database()){
  const ownsTransaction=!connection.isTransaction;if(ownsTransaction)connection.exec("BEGIN");
  try{
    const latest=Number((connection.prepare("SELECT event_sequence FROM rooms WHERE id=?").get(roomId) as Row|undefined)?.event_sequence||0),after=input.after,limit=input.limit??100;
    let reason:RoomEventRepairReason|undefined;
    if(after===undefined||after===null||after==="")reason="missing";
    else if(typeof after!=="number"||!Number.isSafeInteger(after)||after<0||!Number.isSafeInteger(limit)||limit<1||limit>200)reason="invalid";
    else if(after>latest)reason="ahead";
    let events:RoomEvent[]=[],hasMore=false;
    if(!reason){
      const rows=connection.prepare("SELECT * FROM room_events WHERE room_id=? AND sequence>? ORDER BY sequence LIMIT ?").all(roomId,after as number,limit+1) as Row[];
      events=rows.slice(0,limit).map((row)=>projectRoomEvent(view(row),input.viewer));hasMore=rows.length>limit;
      if((after as number)<latest&&(
        !events.length||events.some((event,index)=>event.sequence!==(after as number)+index+1)
      ))reason="gap";
    }
    const result=reason?{kind:"repair" as const,reason,cursor:latest,snapshot:snapshot()}:{kind:"events" as const,events,latestSequence:latest,hasMore};
    if(ownsTransaction)connection.exec("COMMIT");return result;
  }catch(error){if(ownsTransaction)try{connection.exec("ROLLBACK");}catch{}throw error;}
}

type ConsumerActor={roomId:string;memberId:string;credentialId?:string;credentialClass:string};
const receiptView=(receipt:{id:string;eventStartSequence:number|null;eventEndSequence:number|null})=>({id:receipt.id,eventStartSequence:receipt.eventStartSequence,eventEndSequence:receipt.eventEndSequence});
export function acknowledgeRoomEvents(actor:ConsumerActor,input:{sequence:number;expectedVersion:number;commandId:string},connection:DatabaseSync=database()){
  if(actor.credentialClass!=="room-agent"||!actor.credentialId)throw new Error("FORBIDDEN");
  if(!Number.isSafeInteger(input.sequence)||input.sequence<0||!Number.isSafeInteger(input.expectedVersion)||input.expectedVersion<0)throw new Error("INVALID_INPUT");
  const commandId=input.commandId.normalize("NFC").trim();if(!commandId||[...commandId].length>400||/[\u0000-\u001f\u007f]/.test(commandId))throw new Error("INVALID_INPUT");
  const key={scopeType:"room" as const,scopeId:actor.roomId,actorScope:`member:${actor.memberId}:credential:${actor.credentialId}`,capability:"event.ack",commandId},fingerprint=commandFingerprint({sequence:input.sequence,expectedVersion:input.expectedVersion});
  connection.exec("BEGIN IMMEDIATE");try{
    const replay=findCommandReceipt(connection,key,fingerprint);
    if(replay){connection.exec("COMMIT");return{ackSequence:Number(replay.result.ackSequence),version:Number(replay.result.version),updatedAt:String(replay.result.updatedAt),replayed:true,receipt:receiptView(replay)};}
    const latest=Number((connection.prepare("SELECT event_sequence FROM rooms WHERE id=?").get(actor.roomId) as Row|undefined)?.event_sequence||0);if(input.sequence>latest)throw new Error("CURSOR_AHEAD");
    const current=connection.prepare("SELECT ack_sequence,version,updated_at FROM event_consumers WHERE room_id=? AND member_id=? AND credential_id=?").get(actor.roomId,actor.memberId,actor.credentialId) as Row|undefined;
    const ackSequence=Number(current?.ack_sequence||0),version=Number(current?.version||0);if(input.expectedVersion!==version)throw new Error("STALE_VERSION");
    const nextSequence=Math.max(ackSequence,input.sequence),nextVersion=input.sequence>ackSequence?version+1:version,updatedAt=current&&input.sequence<=ackSequence?text(current.updated_at):new Date().toISOString();
    if(!current)connection.prepare("INSERT INTO event_consumers(room_id,member_id,credential_id,ack_sequence,version,updated_at) VALUES(?,?,?,?,?,?)").run(actor.roomId,actor.memberId,actor.credentialId,nextSequence,nextVersion,updatedAt);
    else if(input.sequence>ackSequence)connection.prepare("UPDATE event_consumers SET ack_sequence=?,version=?,updated_at=? WHERE room_id=? AND member_id=? AND credential_id=? AND version=?").run(nextSequence,nextVersion,updatedAt,actor.roomId,actor.memberId,actor.credentialId,version);
    const receipt=storeCommandReceipt(connection,key,fingerprint,{ackSequence:nextSequence,version:nextVersion,updatedAt});connection.exec("COMMIT");
    return{ackSequence:nextSequence,version:nextVersion,updatedAt,replayed:false,receipt:receiptView(receipt)};
  }catch(error){try{connection.exec("ROLLBACK");}catch{}throw error;}
}

type Listener=(event:RoomEvent)=>void;
const listeners=new Map<string,Set<Listener>>();
export function notifyCommittedRoomEvents(events:RoomEvent|RoomEvent[]){
  for(const event of Array.isArray(events)?events:[events])for(const listener of listeners.get(event.roomId)||[])try{listener(event);}catch{}
}
export function subscribeCommittedRoomEvents(roomId:string,listener:Listener){
  const room=listeners.get(roomId)||new Set<Listener>();room.add(listener);listeners.set(roomId,room);
  return ()=>{room.delete(listener);if(!room.size)listeners.delete(roomId);};
}
