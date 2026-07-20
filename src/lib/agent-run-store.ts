import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { authorizeAction,type CollabPrincipal } from "@/lib/collab-policy";
import { commandFingerprint,findCommandReceipt,storeCommandReceipt,type CommandReceipt } from "@/lib/command-receipt-store";
import { credentialById,issueCredential,revokeCredential } from "@/lib/credential-store";
import { database } from "@/lib/db";
import { appendRoomEvent,notifyCommittedRoomEvents,type RoomEvent } from "@/lib/room-event-store";

type Value=string|number|bigint|Uint8Array|null;
type Row=Record<string,Value>;
export type AgentRunAuth=CollabPrincipal;
export type ClaimAgentRunInput={wakeupId:string;expectedVersion:number;expectedFence:number;commandId:string};
export type RekeyAgentRunInput={claimCommandId:string;expectedVersion:number;expectedFence:number;commandId:string};
export type AppendAgentWakeupInput={roomId:string;sourceEventId:string;targetMemberId:string;wakeupKind:string;causeEventId?:string;taskId?:string;createdAt?:string;expiresAt?:string};

const LEASE_MS=2*60_000,MAX_RECOVERIES=3;
const text=(value:Value|undefined)=>value==null?"":String(value);
const command=(value:string)=>{const normalized=value.normalize("NFC").trim();if(!normalized||[...normalized].length>400||/[\u0000-\u001f\u007f]/.test(normalized))throw new Error("INVALID_INPUT");return normalized;};
const identifier=(value:string)=>{const normalized=value.normalize("NFC").trim();if(!normalized||[...normalized].length>200||/[\u0000-\u001f\u007f]/.test(normalized))throw new Error("INVALID_INPUT");return normalized;};
const integer=(value:number)=>{if(!Number.isSafeInteger(value)||value<0)throw new Error("INVALID_INPUT");return value;};
const receiptView=(receipt:CommandReceipt)=>({id:receipt.id,eventStartSequence:receipt.eventStartSequence,eventEndSequence:receipt.eventEndSequence});
const key=(auth:AgentRunAuth,capability:string,commandId:string)=>({scopeType:"room" as const,scopeId:auth.roomId,actorScope:`member:${auth.memberId}:credential:${auth.credentialId}`,capability,commandId});

function runView(row:Row,now=new Date().toISOString()){
  const leaseExpiresAt=text(row.lease_expires_at);
  return {
    id:text(row.id),roomId:text(row.room_id),memberId:text(row.member_id),wakeupId:text(row.wakeup_id),sourceEventId:text(row.source_event_id),
    causeEventId:text(row.cause_event_id)||null,taskId:text(row.task_id)||null,claimCommandId:text(row.claim_command_id),state:text(row.state),
    version:Number(row.version),fenceGeneration:Number(row.fence_generation),credentialEpoch:Number(row.credential_epoch),leaseExpiresAt,
    leaseHealth:leaseExpiresAt<=now?"expired":"active",recoveryCount:Number(row.recovery_count),createdAt:text(row.created_at),updatedAt:text(row.updated_at),
  };
}

function assertRoomAgent(auth:AgentRunAuth,action:"run.claim"|"run.rekey",now:string,connection:DatabaseSync){
  authorizeAction(auth,action);
  if(!auth.credentialId)throw new Error("FORBIDDEN");
  const valid=connection.prepare(`SELECT 1 FROM credentials WHERE id=? AND credential_class='room-agent' AND room_id=? AND member_id=?
    AND revoked_at IS NULL AND consumed_at IS NULL AND expires_at>?`).get(auth.credentialId,auth.roomId,auth.memberId,now);
  const member=connection.prepare("SELECT 1 FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL").get(auth.memberId,auth.roomId);
  if(!valid||!member)throw new Error("FORBIDDEN");
}

function replayResult(receipt:CommandReceipt){
  const result=receipt.result;
  return {run:{id:String(result.runId),roomId:String(result.roomId),memberId:String(result.memberId),wakeupId:String(result.wakeupId),sourceEventId:String(result.sourceEventId),causeEventId:result.causeEventId?String(result.causeEventId):null,taskId:result.taskId?String(result.taskId):null,claimCommandId:String(result.claimCommandId),state:String(result.state),version:Number(result.version),fenceGeneration:Number(result.fenceGeneration),credentialEpoch:Number(result.credentialEpoch),leaseExpiresAt:String(result.leaseExpiresAt),leaseHealth:String(result.leaseHealth),recoveryCount:Number(result.recoveryCount),replayed:true,receipt:receiptView(receipt)}};
}

export function appendAgentWakeup(input:AppendAgentWakeupInput,connection:DatabaseSync=database()){
  if(!connection.isTransaction)throw new Error("WAKEUP_TRANSACTION_REQUIRED");
  const wakeupKind=identifier(input.wakeupKind),createdAt=input.createdAt||new Date().toISOString(),id=randomUUID();
  const source=connection.prepare("SELECT 1 FROM room_events WHERE id=? AND room_id=?").get(input.sourceEventId,input.roomId),member=connection.prepare("SELECT 1 FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL").get(input.targetMemberId,input.roomId);
  if(!source||!member)throw new Error("INVALID_INPUT");
  connection.prepare(`INSERT INTO agent_wakeups(id,room_id,source_event_id,target_member_id,wakeup_kind,state,version,fence_generation,cause_event_id,task_id,created_at,expires_at)
    VALUES(?,?,?,?,?,'queued',0,0,?,?,?,?) ON CONFLICT(source_event_id,target_member_id,wakeup_kind) DO NOTHING`).run(id,input.roomId,input.sourceEventId,input.targetMemberId,wakeupKind,input.causeEventId||null,input.taskId||null,createdAt,input.expiresAt||null);
  return connection.prepare("SELECT * FROM agent_wakeups WHERE source_event_id=? AND target_member_id=? AND wakeup_kind=?").get(input.sourceEventId,input.targetMemberId,wakeupKind) as Row;
}

export function claimAgentRun(auth:AgentRunAuth,input:ClaimAgentRunInput,connection:DatabaseSync=database()){
  const wakeupId=identifier(input.wakeupId),commandId=command(input.commandId),expectedVersion=integer(input.expectedVersion),expectedFence=integer(input.expectedFence),fingerprint=commandFingerprint({wakeupId,expectedVersion,expectedFence}),receiptKey=key(auth,"agent.run.claim",commandId),now=new Date().toISOString();
  connection.exec("BEGIN IMMEDIATE");
  try{
    assertRoomAgent(auth,"run.claim",now,connection);
    const replay=findCommandReceipt(connection,receiptKey,fingerprint);if(replay){connection.exec("COMMIT");return replayResult(replay);}
    const wakeup=connection.prepare("SELECT * FROM agent_wakeups WHERE id=? AND room_id=? AND target_member_id=?").get(wakeupId,auth.roomId,auth.memberId) as Row|undefined;
    if(!wakeup)throw new Error("WAKEUP_NOT_FOUND");
    if(text(wakeup.state)!=="queued"||wakeup.claimed_run_id)throw new Error("WAKEUP_UNAVAILABLE");
    if(text(wakeup.expires_at)&&text(wakeup.expires_at)<=now)throw new Error("WAKEUP_UNAVAILABLE");
    if(Number(wakeup.version)!==expectedVersion)throw new Error("STALE_VERSION");
    if(Number(wakeup.fence_generation)!==expectedFence)throw new Error("FENCE_MISMATCH");
    const runId=randomUUID(),leaseExpiresAt=new Date(Date.parse(now)+LEASE_MS).toISOString(),member=connection.prepare("SELECT user_id FROM members WHERE id=? AND room_id=?").get(auth.memberId,auth.roomId) as Row;
    const issued=issueCredential({credentialClass:"run",audience:`run:${runId}`,subjectUserId:text(member.user_id)||undefined,roomId:auth.roomId,memberId:auth.memberId,purpose:"agent-run",scopes:["run.execute"],createdAt:now,expiresAt:leaseExpiresAt,secretPrefix:"ocr_"},connection);
    connection.prepare(`INSERT INTO agent_runs(id,room_id,member_id,wakeup_id,source_event_id,cause_event_id,task_id,claim_command_id,state,version,fence_generation,credential_epoch,claimed_by_credential_id,active_credential_id,lease_expires_at,deadline_at,created_at,updated_at,claimed_at)
      VALUES(?,?,?,?,?,?,?,?, 'claimed',1,1,1,?,?,?,?,?,?,?)`).run(runId,auth.roomId,auth.memberId,wakeupId,text(wakeup.source_event_id),text(wakeup.cause_event_id)||null,text(wakeup.task_id)||null,commandId,auth.credentialId!,issued.credential.id,leaseExpiresAt,leaseExpiresAt,now,now,now);
    const changed=connection.prepare("UPDATE agent_wakeups SET state='claimed',version=1,fence_generation=1,claimed_run_id=?,claimed_at=? WHERE id=? AND state='queued' AND version=? AND fence_generation=?").run(runId,now,wakeupId,expectedVersion,expectedFence);
    if(Number(changed.changes)!==1)throw new Error("WAKEUP_UNAVAILABLE");
    const event=appendRoomEvent(connection,{roomId:auth.roomId,type:"agent.run.claimed",actorMemberId:auth.memberId,targetType:"agent-run",targetId:runId,targetMemberId:auth.memberId,causeEventId:text(wakeup.source_event_id),correlationId:`run:${runId}`,commandId,payload:{state:"claimed",version:1,fenceGeneration:1,credentialEpoch:1,leaseExpiresAt,wakeupKind:text(wakeup.wakeup_kind)},createdAt:now});
    const stored={runId,roomId:auth.roomId,memberId:auth.memberId,wakeupId,sourceEventId:text(wakeup.source_event_id),causeEventId:text(wakeup.cause_event_id)||null,taskId:text(wakeup.task_id)||null,claimCommandId:commandId,state:"claimed",version:1,fenceGeneration:1,credentialEpoch:1,leaseExpiresAt,leaseHealth:"active",recoveryCount:0,credentialId:issued.credential.id},receipt=storeCommandReceipt(connection,receiptKey,fingerprint,stored,{start:event.sequence,end:event.sequence},now);
    connection.exec("COMMIT");notifyCommittedRoomEvents(event);
    const {runId:_,...view}=stored;return {token:issued.secret,credentialId:issued.credential.id,run:{id:runId,...view,replayed:false,receipt:receiptView(receipt)}};
  }catch(error){try{connection.exec("ROLLBACK");}catch{}throw error;}
}

export function rekeyAgentRunAuthority(auth:AgentRunAuth,runIdInput:string,input:RekeyAgentRunInput,connection:DatabaseSync=database()){
  const runId=identifier(runIdInput),claimCommandId=command(input.claimCommandId),commandId=command(input.commandId),expectedVersion=integer(input.expectedVersion),expectedFence=integer(input.expectedFence),fingerprint=commandFingerprint({runId,claimCommandId,expectedVersion,expectedFence}),receiptKey=key(auth,"agent.run.rekey",commandId),now=new Date().toISOString();
  connection.exec("BEGIN IMMEDIATE");
  try{
    assertRoomAgent(auth,"run.rekey",now,connection);
    const replay=findCommandReceipt(connection,receiptKey,fingerprint);if(replay){connection.exec("COMMIT");return replayResult(replay);}
    const row=connection.prepare("SELECT * FROM agent_runs WHERE id=? AND room_id=? AND member_id=?").get(runId,auth.roomId,auth.memberId) as Row|undefined;if(!row)throw new Error("RUN_NOT_FOUND");
    if(text(row.claimed_by_credential_id)!==auth.credentialId)throw new Error("FORBIDDEN");
    if(text(row.claim_command_id)!==claimCommandId)throw new Error("CLAIM_COMMAND_MISMATCH");
    if(text(row.state)!=="claimed")throw new Error("WAKEUP_UNAVAILABLE");
    if(text(row.lease_expires_at)<=now)throw new Error("LEASE_EXPIRED");
    if(Number(row.version)!==expectedVersion)throw new Error("STALE_VERSION");
    if(Number(row.fence_generation)!==expectedFence)throw new Error("FENCE_MISMATCH");
    if(Number(row.recovery_count)>=MAX_RECOVERIES)throw new Error("RECOVERY_LIMIT");
    const activeId=text(row.active_credential_id),active=credentialById(activeId,connection);if(!active||active.credentialClass!=="run"||active.audience!==`run:${runId}`||active.roomId!==auth.roomId||active.memberId!==auth.memberId)throw new Error("INVALID_CREDENTIAL");
    if(!active.revokedAt&&!revokeCredential(activeId,{roomId:auth.roomId,memberId:auth.memberId},now,connection))throw new Error("INVALID_CREDENTIAL");
    const nextVersion=expectedVersion+1,nextFence=expectedFence+1,nextEpoch=Number(row.credential_epoch)+1,nextRecovery=Number(row.recovery_count)+1,leaseExpiresAt=text(row.lease_expires_at),member=connection.prepare("SELECT user_id FROM members WHERE id=? AND room_id=?").get(auth.memberId,auth.roomId) as Row;
    const issued=issueCredential({credentialClass:"run",audience:`run:${runId}`,subjectUserId:text(member.user_id)||undefined,roomId:auth.roomId,memberId:auth.memberId,purpose:"agent-run",scopes:["run.execute"],createdAt:now,expiresAt:leaseExpiresAt,secretPrefix:"ocr_"},connection);
    const changed=connection.prepare("UPDATE agent_runs SET version=?,fence_generation=?,credential_epoch=?,active_credential_id=?,recovery_count=?,updated_at=? WHERE id=? AND version=? AND fence_generation=? AND active_credential_id=?").run(nextVersion,nextFence,nextEpoch,issued.credential.id,nextRecovery,now,runId,expectedVersion,expectedFence,activeId);if(Number(changed.changes)!==1)throw new Error("FENCE_MISMATCH");
    const event=appendRoomEvent(connection,{roomId:auth.roomId,type:"agent.run.rekeyed",actorMemberId:auth.memberId,targetType:"agent-run",targetId:runId,targetMemberId:auth.memberId,causeEventId:text(row.source_event_id),correlationId:`run:${runId}`,commandId,payload:{state:"claimed",version:nextVersion,fenceGeneration:nextFence,credentialEpoch:nextEpoch,leaseExpiresAt},createdAt:now});
    const stored={runId,roomId:auth.roomId,memberId:auth.memberId,wakeupId:text(row.wakeup_id),sourceEventId:text(row.source_event_id),causeEventId:text(row.cause_event_id)||null,taskId:text(row.task_id)||null,claimCommandId,state:"claimed",version:nextVersion,fenceGeneration:nextFence,credentialEpoch:nextEpoch,leaseExpiresAt,leaseHealth:"active",recoveryCount:nextRecovery,credentialId:issued.credential.id},receipt=storeCommandReceipt(connection,receiptKey,fingerprint,stored,{start:event.sequence,end:event.sequence},now);
    connection.exec("COMMIT");notifyCommittedRoomEvents(event);
    const {runId:_,...view}=stored;return {token:issued.secret,credentialId:issued.credential.id,run:{id:runId,...view,replayed:false,receipt:receiptView(receipt)}};
  }catch(error){try{connection.exec("ROLLBACK");}catch{}throw error;}
}

export function listOwnAgentRuns(auth:AgentRunAuth,limit=100,connection:DatabaseSync=database()){
  authorizeAction(auth,"room.read");if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new Error("INVALID_INPUT");
  return (connection.prepare("SELECT * FROM agent_runs WHERE room_id=? AND member_id=? ORDER BY created_at DESC,id DESC LIMIT ?").all(auth.roomId,auth.memberId,limit) as Row[]).map(row=>runView(row));
}
