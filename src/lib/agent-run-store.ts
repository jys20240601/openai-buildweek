import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { authorizeAction,type CollabPrincipal } from "@/lib/collab-policy";
import { commandFingerprint,findCommandReceipt,storeCommandReceipt,type CommandReceipt } from "@/lib/command-receipt-store";
import { credentialById,credentialForSecretRecord,issueCredential,revokeCredential } from "@/lib/credential-store";
import { database } from "@/lib/db";
import { appendRoomEvent,notifyCommittedRoomEvents,type RoomEvent } from "@/lib/room-event-store";
import { BUDGET_TERMINAL_REASONS,MAX_TOOL_ACTIONS_PER_COMMAND,RUN_BUDGET_DEFAULTS,budgetStateOf,budgetView,checkRunBudgets,insertAgentWakeup,type BudgetCharge,type BudgetTerminalReason } from "@/lib/agent-router";

type Value=string|number|bigint|Uint8Array|null;
type Row=Record<string,Value>;
export type AgentRunAuth=CollabPrincipal;
export type RunCredentialAuth={
  memberId:string;roomId:string;code:string;displayName:string;role:"host"|"member";membershipStatus:"approved";
  credentialClass:"run";credentialId:string;runId:string;revokedAt:string|null;expiresAt:string;
};
export type AgentRunCommandAuth=AgentRunAuth|RunCredentialAuth;
export type ClaimAgentRunInput={wakeupId:string;expectedVersion:number;expectedFence:number;commandId:string};
export type RekeyAgentRunInput={claimCommandId:string;expectedVersion:number;expectedFence:number;commandId:string};
export type AppendAgentWakeupInput={roomId:string;sourceEventId:string;targetMemberId:string;wakeupKind:string;causeEventId?:string;taskId?:string;createdAt?:string;expiresAt?:string};
export type AgentRunCommandInput={action:"renew"|"transition"|"complete"|"release"|"cancel"|"retry";toState?:RunState;expectedVersion:number;expectedFence:number;commandId:string;reason?:string;toolActions?:number;resumeThreadId?:string};

export const RUN_STATES=["queued","claimed","running","blocked","reviewing","done","cancelled","failed","expired","offline"] as const;
export type RunState=typeof RUN_STATES[number];
export const RUN_LEASE_HEALTH_VALUES=["active","expired","inactive","unclaimed"] as const;
export type RunLeaseHealth=typeof RUN_LEASE_HEALTH_VALUES[number];
export const RUN_TERMINAL_REASONS=["completed","host_cancelled","connector_release","execution_failed","lease_expired","member_removed","credential_revoked",...BUDGET_TERMINAL_REASONS] as const;
export type RunTerminalReason=typeof RUN_TERMINAL_REASONS[number];

const LEASE_MS=2*60_000,MAX_RECOVERIES=3;
const ACTIVE_STATES=new Set<RunState>(["claimed","running","blocked","reviewing"]);
const RETRYABLE_STATES=new Set<RunState>(["cancelled","failed","expired","offline"]);
const LEGAL_TRANSITIONS:Record<"claimed"|"running"|"blocked"|"reviewing",readonly RunState[]>={
  claimed:["running","blocked"],
  running:["blocked","reviewing","done","failed"],
  blocked:["running","failed"],
  reviewing:["running","done","failed"],
};
const text=(value:Value|undefined)=>value==null?"":String(value);
const command=(value:string)=>{const normalized=value.normalize("NFC").trim();if(!normalized||[...normalized].length>400||/[\u0000-\u001f\u007f]/.test(normalized))throw new Error("INVALID_INPUT");return normalized;};
const identifier=(value:string)=>{const normalized=value.normalize("NFC").trim();if(!normalized||[...normalized].length>200||/[\u0000-\u001f\u007f]/.test(normalized))throw new Error("INVALID_INPUT");return normalized;};
const integer=(value:number)=>{if(!Number.isSafeInteger(value)||value<0)throw new Error("INVALID_INPUT");return value;};
const receiptView=(receipt:CommandReceipt)=>({id:receipt.id,eventStartSequence:receipt.eventStartSequence,eventEndSequence:receipt.eventEndSequence});
const key=(auth:AgentRunCommandAuth,capability:string,commandId:string)=>({scopeType:"room" as const,scopeId:auth.roomId,actorScope:`member:${auth.memberId}:credential:${auth.credentialId}`,capability,commandId});
const stateOf=(row:Row)=>text(row.state) as RunState;

function timestamps(row:Row){
  return {
    createdAt:text(row.created_at),updatedAt:text(row.updated_at),claimedAt:text(row.claimed_at)||null,
    startedAt:text(row.started_at)||null,blockedAt:text(row.blocked_at)||null,reviewingAt:text(row.reviewing_at)||null,
    completedAt:text(row.completed_at)||null,cancelledAt:text(row.cancelled_at)||null,failedAt:text(row.failed_at)||null,
    expiredAt:text(row.expired_at)||null,offlineAt:text(row.offline_at)||null,
  };
}

export function runLeaseHealth(state:RunState,expiresAt:string,now:string):RunLeaseHealth{
  if(state==="queued")return "unclaimed";
  if(state==="expired")return "expired";
  if(!ACTIVE_STATES.has(state))return "inactive";
  return expiresAt<=now?"expired":"active";
}

function leaseHealth(row:Row,now:string){
  return runLeaseHealth(stateOf(row),text(row.lease_expires_at),now);
}

function privateRunView(row:Row,now=new Date().toISOString()){
  return {
    id:text(row.id),roomId:text(row.room_id),memberId:text(row.member_id),wakeupId:text(row.wakeup_id),sourceEventId:text(row.source_event_id),
    causeEventId:text(row.cause_event_id)||null,taskId:text(row.task_id)||null,claimCommandId:text(row.claim_command_id),state:stateOf(row),
    version:Number(row.version),fenceGeneration:Number(row.fence_generation),credentialEpoch:Number(row.credential_epoch),leaseExpiresAt:text(row.lease_expires_at),
    leaseHealth:leaseHealth(row,now),recoveryCount:Number(row.recovery_count),terminalReason:text(row.terminal_reason)||null,budget:budgetView(row),...timestamps(row),
  };
}

function hasRevocableConnectorAuthority(row:Row,now:string,connection:DatabaseSync){
  const targetMemberId=text(row.member_id);
  const target=connection.prepare("SELECT role FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL")
    .get(targetMemberId,text(row.room_id)) as Row|undefined;
  if(text(target?.role)==="host")return false;
  return !!connection.prepare(`SELECT 1 FROM credentials WHERE room_id=? AND member_id=? AND credential_class='room-agent'
    AND purpose='resident-agent' AND revoked_at IS NULL AND consumed_at IS NULL AND expires_at>? LIMIT 1`)
    .get(text(row.room_id),targetMemberId,now);
}

function allowedActions(auth:AgentRunCommandAuth,row:Row,now:string,connection:DatabaseSync){
  const state=stateOf(row);
  if(auth.credentialClass==="browser"&&auth.role==="host"){
    const revoke=hasRevocableConnectorAuthority(row,now,connection)?["revoke"]:[];
    if(RETRYABLE_STATES.has(state))return ["retry",...revoke];
    if(state!=="done")return ["cancel",...revoke];
    return revoke;
  }
  if(auth.credentialClass==="run"&&text(row.active_credential_id)===auth.credentialId&&ACTIVE_STATES.has(state)){
    return state==="claimed"?["renew","transition","release"]:["renew","transition","complete","release"];
  }
  return [];
}

function projectedRunView(row:Row,auth:AgentRunCommandAuth,now:string,connection:DatabaseSync){
  const latest=connection.prepare(`SELECT event_type,sequence,created_at FROM room_events
    WHERE room_id=? AND (target_type='agent-run' AND target_id=? OR id=? AND event_type='agent.run.retried')
    ORDER BY sequence DESC LIMIT 1`).get(auth.roomId,text(row.id),text(row.source_event_id)) as Row|undefined;
  const source=connection.prepare("SELECT event_type,target_id,sequence FROM room_events WHERE id=? AND room_id=?").get(text(row.source_event_id),auth.roomId) as Row|undefined;
  const member=connection.prepare("SELECT display_name FROM members WHERE id=? AND room_id=?").get(text(row.member_id),auth.roomId) as Row|undefined;
  const state=stateOf(row),expiresAt=text(row.lease_expires_at),health=leaseHealth(row,now),retryOfRunId=text(source?.event_type)==="agent.run.retried"?text(source?.target_id):null;
  const safe={
    id:text(row.id),roomId:text(row.room_id),memberId:text(row.member_id),wakeupId:text(row.wakeup_id),sourceEventId:text(row.source_event_id),
    causeEventId:text(row.cause_event_id)||null,taskId:text(row.task_id)||null,state,version:Number(row.version),fenceGeneration:Number(row.fence_generation),
    leaseExpiresAt:expiresAt,leaseHealth:health,terminalReason:text(row.terminal_reason)||null,retryOfRunId,budget:budgetView(row),
    cause:{eventId:text(row.cause_event_id)||text(row.source_event_id),taskId:text(row.task_id)||null},
    lease:{expiresAt,health},
    lastEvent:latest?{type:text(latest.event_type),sequence:Number(latest.sequence),createdAt:text(latest.created_at)}:null,
    allowedActions:allowedActions(auth,row,now,connection),...timestamps(row),
  };
  if(auth.credentialClass==="browser"&&auth.role!=="host")return {
    id:safe.id,memberId:safe.memberId,taskId:safe.taskId,state:safe.state,leaseHealth:safe.leaseHealth,
    terminalReason:safe.terminalReason,allowedActions:safe.allowedActions,...timestamps(row),
  };
  const scoped=auth.credentialClass==="room-agent"&&text(row.member_id)===auth.memberId
    ?{...safe,claimCommandId:text(row.claim_command_id),resumeThreadId:text(row.resume_thread_id)||null,sourceSequence:Number(source?.sequence||0)}
    :safe;
  return auth.role==="host"?{...scoped,member:{id:text(row.member_id),displayName:text(member?.display_name)}}:scoped;
}

function assertRoomAgent(auth:AgentRunAuth,action:"run.claim"|"run.rekey",now:string,connection:DatabaseSync){
  authorizeAction(auth,action);
  if(!auth.credentialId)throw new Error("FORBIDDEN");
  const valid=connection.prepare(`SELECT 1 FROM credentials WHERE id=? AND credential_class='room-agent' AND room_id=? AND member_id=?
    AND revoked_at IS NULL AND consumed_at IS NULL AND expires_at>?`).get(auth.credentialId,auth.roomId,auth.memberId,now);
  const member=connection.prepare("SELECT 1 FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL").get(auth.memberId,auth.roomId);
  if(!valid||!member)throw new Error("FORBIDDEN");
}

function assertMember(auth:AgentRunCommandAuth,connection:DatabaseSync){
  const member=connection.prepare("SELECT 1 FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL").get(auth.memberId,auth.roomId);
  if(!member)throw new Error("FORBIDDEN");
}

function assertHost(auth:AgentRunCommandAuth,now:string,connection:DatabaseSync){
  if(auth.credentialClass!=="browser"||auth.role!=="host"||!auth.credentialId)throw new Error("FORBIDDEN");
  const credential=connection.prepare(`SELECT 1 FROM credentials WHERE id=? AND credential_class='browser' AND room_id=? AND member_id=?
    AND revoked_at IS NULL AND consumed_at IS NULL AND expires_at>?`).get(auth.credentialId,auth.roomId,auth.memberId,now);
  if(!credential)throw new Error("FORBIDDEN");
  assertMember(auth,connection);
}

function claimReplayResult(receipt:CommandReceipt){
  const result=receipt.result;
  return {run:{id:String(result.runId),roomId:String(result.roomId),memberId:String(result.memberId),wakeupId:String(result.wakeupId),sourceEventId:String(result.sourceEventId),causeEventId:result.causeEventId?String(result.causeEventId):null,taskId:result.taskId?String(result.taskId):null,claimCommandId:String(result.claimCommandId),resumeThreadId:result.resumeThreadId?String(result.resumeThreadId):null,state:String(result.state),version:Number(result.version),fenceGeneration:Number(result.fenceGeneration),credentialEpoch:Number(result.credentialEpoch),leaseExpiresAt:String(result.leaseExpiresAt),leaseHealth:String(result.leaseHealth),recoveryCount:Number(result.recoveryCount),replayed:true,receipt:receiptView(receipt)}};
}

function mutationReplayResult(receipt:CommandReceipt){
  const stored=receipt.result.run;
  if(!stored||typeof stored!=="object"||Array.isArray(stored))throw new Error("INVALID_RECEIPT");
  return {run:{...stored as Record<string,unknown>,replayed:true,receipt:receiptView(receipt)}};
}

function terminalReasonFor(toState:RunState,reason?:string):RunTerminalReason|null{
  if(toState==="done")return "completed";
  if(toState==="failed"){
    const normalized=reason?.normalize("NFC").trim()||"execution_failed";
    if(normalized!=="execution_failed")throw new Error("INVALID_INPUT");
    return normalized;
  }
  if(reason)throw new Error("INVALID_INPUT");
  return null;
}

function timestampColumn(state:RunState){
  return ({running:"started_at",blocked:"blocked_at",reviewing:"reviewing_at",done:"completed_at",cancelled:"cancelled_at",failed:"failed_at",expired:"expired_at",offline:"offline_at"} as Partial<Record<RunState,string>>)[state];
}

function expireRow(row:Row,now:string,connection:DatabaseSync){
  const state=stateOf(row);if(!ACTIVE_STATES.has(state)||text(row.lease_expires_at)>now)return undefined;
  const activeId=text(row.active_credential_id),nextVersion=Number(row.version)+1,nextFence=Number(row.fence_generation)+1;
  const changed=connection.prepare(`UPDATE agent_runs SET state='expired',version=?,fence_generation=?,active_credential_id=NULL,
    terminal_reason='lease_expired',updated_at=?,expired_at=COALESCE(expired_at,?) WHERE id=? AND state=? AND version=? AND fence_generation=? AND lease_expires_at<=?`)
    .run(nextVersion,nextFence,now,now,text(row.id),state,Number(row.version),Number(row.fence_generation),now);
  if(Number(changed.changes)!==1)return undefined;
  if(activeId)revokeCredential(activeId,{roomId:text(row.room_id),memberId:text(row.member_id)},now,connection);
  return appendRoomEvent(connection,{roomId:text(row.room_id),type:"agent.run.expired",actorMemberId:text(row.member_id),targetType:"agent-run",targetId:text(row.id),targetMemberId:text(row.member_id),causeEventId:text(row.source_event_id),correlationId:`run:${text(row.id)}`,payload:{fromState:state,toState:"expired",version:nextVersion,fenceGeneration:nextFence,terminalReason:"lease_expired"},createdAt:now});
}

function cancelRunRow(connection:DatabaseSync,row:Row,actorMemberId:string,commandId:string,now:string,terminalReason:RunTerminalReason="host_cancelled"){
  const runId=text(row.id),fromState=stateOf(row),nextVersion=Number(row.version)+1,nextFence=Number(row.fence_generation)+1,activeId=text(row.active_credential_id);
  const changed=connection.prepare(`UPDATE agent_runs SET state='cancelled',version=?,fence_generation=?,active_credential_id=NULL,
    terminal_reason=?,updated_at=?,cancelled_at=COALESCE(cancelled_at,?)
    WHERE id=? AND state=? AND version=? AND fence_generation=?`).run(nextVersion,nextFence,terminalReason,now,now,runId,fromState,Number(row.version),Number(row.fence_generation));
  if(Number(changed.changes)!==1)throw new Error("FENCE_MISMATCH");
  if(activeId)revokeCredential(activeId,{roomId:text(row.room_id),memberId:text(row.member_id)},now,connection);
  return appendRoomEvent(connection,{roomId:text(row.room_id),type:"agent.run.cancelled",actorMemberId,targetType:"agent-run",targetId:runId,
    targetMemberId:text(row.member_id),causeEventId:text(row.source_event_id),correlationId:`run:${runId}`,commandId,
    payload:{fromState,toState:"cancelled",version:nextVersion,fenceGeneration:nextFence,terminalReason},createdAt:now});
}

/**
 * Consent revocation owns the surrounding transaction. Keeping this primitive transaction-free
 * makes the consent row, its capability, every run credential, and every cancellation event settle
 * atomically: a reconnect can observe either all of the revocation or none of it.
 */
export function cancelMemberActiveRunsForConsent(connection:DatabaseSync,input:{roomId:string;memberId:string;actorMemberId:string;commandId:string;now:string}){
  if(!connection.isTransaction)throw new Error("RUN_CANCEL_TRANSACTION_REQUIRED");
  const rows=connection.prepare(`SELECT * FROM agent_runs WHERE room_id=? AND member_id=?
    AND state IN('queued','claimed','running','blocked','reviewing') ORDER BY created_at,id`).all(input.roomId,input.memberId) as Row[];
  return rows.map(row=>cancelRunRow(connection,row,input.actorMemberId,input.commandId,input.now));
}

export function cancelMemberActiveRunsForAuthority(connection:DatabaseSync,input:{roomId:string;memberId:string;actorMemberId:string;commandId:string;now:string}){
  if(!connection.isTransaction)throw new Error("RUN_CANCEL_TRANSACTION_REQUIRED");
  const rows=connection.prepare(`SELECT * FROM agent_runs WHERE room_id=? AND member_id=?
    AND state IN('queued','claimed','running','blocked','reviewing') ORDER BY created_at,id`).all(input.roomId,input.memberId) as Row[];
  return rows.map(row=>cancelRunRow(connection,row,input.actorMemberId,input.commandId,input.now,"credential_revoked"));
}

export function expireDueAgentRuns(roomId:string,connection:DatabaseSync,now=new Date().toISOString()){
  const events:RoomEvent[]=[];
  for(const row of connection.prepare(`SELECT * FROM agent_runs WHERE room_id=? AND state IN('claimed','running','blocked','reviewing') AND lease_expires_at<=? ORDER BY created_at,id`).all(roomId,now) as Row[]){
    const event=expireRow(row,now,connection);if(event)events.push(event);
  }
  return events;
}

function finishMutation(connection:DatabaseSync,event:RoomEvent,receiptKey:ReturnType<typeof key>,fingerprint:string,row:Row,auth:AgentRunCommandAuth,now:string){
  const run=projectedRunView(row,auth,now,connection),receipt=storeCommandReceipt(connection,receiptKey,fingerprint,{run},{start:event.sequence,end:event.sequence},now);
  connection.exec("COMMIT");notifyCommittedRoomEvents(event);
  return {run:{...run,replayed:false,receipt:receiptView(receipt)}};
}

export function appendAgentWakeup(input:AppendAgentWakeupInput,connection:DatabaseSync=database()){
  return insertAgentWakeup(connection,{...input,wakeupKind:identifier(input.wakeupKind)}) as Row;
}

const BUDGET_STATES=new Set<RunState>(["claimed","running","blocked","reviewing"]);
function budgetTerminal(connection:DatabaseSync,row:Row,reason:BudgetTerminalReason,now:string){
  const runId=text(row.id),fromState=stateOf(row);
  const settled=connection.prepare("SELECT 1 FROM room_events WHERE room_id=? AND target_id=? AND event_type='agent.run.budget_exhausted'").get(text(row.room_id),runId);
  if(settled)return undefined;
  // A terminal source row is not updated here, so the event must report the counters that actually exist.
  const changesRow=BUDGET_STATES.has(fromState),activeId=text(row.active_credential_id);
  const nextVersion=Number(row.version)+(changesRow?1:0),nextFence=Number(row.fence_generation)+(changesRow?1:0);
  if(changesRow){
    const changed=connection.prepare(`UPDATE agent_runs SET state='failed',version=?,fence_generation=?,active_credential_id=NULL,terminal_reason=?,
      updated_at=?,failed_at=COALESCE(failed_at,?) WHERE id=? AND state=? AND version=? AND fence_generation=?`)
      .run(nextVersion,nextFence,reason,now,now,runId,fromState,Number(row.version),Number(row.fence_generation));
    if(Number(changed.changes)!==1)throw new Error("FENCE_MISMATCH");
    if(activeId)revokeCredential(activeId,{roomId:text(row.room_id),memberId:text(row.member_id)},now,connection);
  }
  return appendRoomEvent(connection,{roomId:text(row.room_id),type:"agent.run.budget_exhausted",actorMemberId:text(row.member_id),targetType:"agent-run",
    targetId:runId,targetMemberId:text(row.member_id),causeEventId:text(row.source_event_id),correlationId:`run:${runId}`,
    payload:{fromState,toState:changesRow?"failed":fromState,version:nextVersion,fenceGeneration:nextFence,terminalReason:reason,budget:reason.replace(/_budget_exhausted|_exceeded/,"")},createdAt:now});
}

function enforceBudgets(connection:DatabaseSync,row:Row,charge:BudgetCharge,now:string){
  const verdict=checkRunBudgets(budgetStateOf(row),now,charge);
  if(!verdict.exhausted)return;
  const event=budgetTerminal(connection,row,verdict.reason!,now);
  connection.exec("COMMIT");if(event)notifyCommittedRoomEvents(event);
  throw new Error("BUDGET_EXHAUSTED");
}

export function claimAgentRun(auth:AgentRunAuth,input:ClaimAgentRunInput,connection:DatabaseSync=database()){
  const wakeupId=identifier(input.wakeupId),commandId=command(input.commandId),expectedVersion=integer(input.expectedVersion),expectedFence=integer(input.expectedFence),fingerprint=commandFingerprint({wakeupId,expectedVersion,expectedFence}),receiptKey=key(auth,"agent.run.claim",commandId),now=new Date().toISOString();
  connection.exec("BEGIN IMMEDIATE");
  try{
    assertRoomAgent(auth,"run.claim",now,connection);
    const replay=findCommandReceipt(connection,receiptKey,fingerprint);if(replay){connection.exec("COMMIT");return claimReplayResult(replay);}
    const wakeup=connection.prepare("SELECT * FROM agent_wakeups WHERE id=? AND room_id=? AND target_member_id=?").get(wakeupId,auth.roomId,auth.memberId) as Row|undefined;
    if(!wakeup)throw new Error("WAKEUP_NOT_FOUND");
    if(text(wakeup.state)!=="queued")throw new Error("WAKEUP_UNAVAILABLE");
    if(text(wakeup.expires_at)&&text(wakeup.expires_at)<=now)throw new Error("WAKEUP_UNAVAILABLE");
    if(Number(wakeup.version)!==expectedVersion)throw new Error("STALE_VERSION");
    if(Number(wakeup.fence_generation)!==expectedFence)throw new Error("FENCE_MISMATCH");
    const linkedRunId=text(wakeup.claimed_run_id),runId=linkedRunId||randomUUID(),leaseExpiresAt=new Date(Date.parse(now)+LEASE_MS).toISOString(),member=connection.prepare("SELECT user_id FROM members WHERE id=? AND room_id=?").get(auth.memberId,auth.roomId) as Row;
    let linked:Row|undefined;
    if(linkedRunId){
      linked=connection.prepare("SELECT * FROM agent_runs WHERE id=? AND wakeup_id=? AND room_id=? AND member_id=? AND state='queued' AND version=? AND fence_generation=? AND active_credential_id IS NULL").get(runId,wakeupId,auth.roomId,auth.memberId,expectedVersion,expectedFence) as Row|undefined;
      if(!linked)throw new Error("WAKEUP_UNAVAILABLE");
    }
    // Wall-clock budget starts when the connector actually takes the work, not when it was queued.
    const deadlineAt=new Date(Date.parse(now)+Number(linked?.max_wall_ms??RUN_BUDGET_DEFAULTS.maxWallMs)).toISOString();
    const lineage={causationDepth:Number(wakeup.causation_depth??0),revisionsUsed:Number(wakeup.revisions_used??0),retriesUsed:Number(wakeup.retries_used??0)};
    const issued=issueCredential({credentialClass:"run",audience:`run:${runId}`,subjectUserId:text(member.user_id)||undefined,roomId:auth.roomId,memberId:auth.memberId,purpose:"agent-run",scopes:["run.execute"],createdAt:now,expiresAt:leaseExpiresAt,secretPrefix:"ocr_"},connection);
    if(linkedRunId){
      const changed=connection.prepare(`UPDATE agent_runs SET claim_command_id=?,state='claimed',version=1,fence_generation=1,credential_epoch=1,
        claimed_by_credential_id=?,active_credential_id=?,lease_expires_at=?,deadline_at=?,causation_depth=?,revisions_used=?,retries_used=?,terminal_reason=NULL,updated_at=?,claimed_at=?
        WHERE id=? AND state='queued' AND version=? AND fence_generation=? AND active_credential_id IS NULL`)
        .run(commandId,auth.credentialId!,issued.credential.id,leaseExpiresAt,deadlineAt,lineage.causationDepth,lineage.revisionsUsed,lineage.retriesUsed,now,now,runId,expectedVersion,expectedFence);
      if(Number(changed.changes)!==1)throw new Error("WAKEUP_UNAVAILABLE");
    }else connection.prepare(`INSERT INTO agent_runs(id,room_id,member_id,wakeup_id,source_event_id,cause_event_id,task_id,claim_command_id,state,version,fence_generation,credential_epoch,claimed_by_credential_id,active_credential_id,lease_expires_at,deadline_at,causation_depth,revisions_used,retries_used,created_at,updated_at,claimed_at)
      VALUES(?,?,?,?,?,?,?,?, 'claimed',1,1,1,?,?,?,?,?,?,?,?,?,?)`).run(runId,auth.roomId,auth.memberId,wakeupId,text(wakeup.source_event_id),text(wakeup.cause_event_id)||null,text(wakeup.task_id)||null,commandId,auth.credentialId!,issued.credential.id,leaseExpiresAt,deadlineAt,lineage.causationDepth,lineage.revisionsUsed,lineage.retriesUsed,now,now,now);
    const wakeupChanged=connection.prepare("UPDATE agent_wakeups SET state='claimed',version=1,fence_generation=1,claimed_run_id=?,claimed_at=? WHERE id=? AND state='queued' AND version=? AND fence_generation=?").run(runId,now,wakeupId,expectedVersion,expectedFence);
    if(Number(wakeupChanged.changes)!==1)throw new Error("WAKEUP_UNAVAILABLE");
    const event=appendRoomEvent(connection,{roomId:auth.roomId,type:"agent.run.claimed",actorMemberId:auth.memberId,targetType:"agent-run",targetId:runId,targetMemberId:auth.memberId,causeEventId:text(wakeup.source_event_id),correlationId:`run:${runId}`,commandId,payload:{state:"claimed",version:1,fenceGeneration:1,credentialEpoch:1,leaseExpiresAt,wakeupKind:text(wakeup.wakeup_kind)},createdAt:now});
    const stored={runId,roomId:auth.roomId,memberId:auth.memberId,wakeupId,sourceEventId:text(wakeup.source_event_id),causeEventId:text(wakeup.cause_event_id)||null,taskId:text(wakeup.task_id)||null,claimCommandId:commandId,resumeThreadId:null,state:"claimed",version:1,fenceGeneration:1,credentialEpoch:1,leaseExpiresAt,leaseHealth:"active",recoveryCount:0,credentialId:issued.credential.id},receipt=storeCommandReceipt(connection,receiptKey,fingerprint,stored,{start:event.sequence,end:event.sequence},now);
    connection.exec("COMMIT");notifyCommittedRoomEvents(event);
    const {runId:_,...view}=stored;return {token:issued.secret,credentialId:issued.credential.id,run:{id:runId,...view,replayed:false,receipt:receiptView(receipt)}};
  }catch(error){try{connection.exec("ROLLBACK");}catch{}throw error;}
}

export function rekeyAgentRunAuthority(auth:AgentRunAuth,runIdInput:string,input:RekeyAgentRunInput,connection:DatabaseSync=database()){
  const runId=identifier(runIdInput),claimCommandId=command(input.claimCommandId),commandId=command(input.commandId),expectedVersion=integer(input.expectedVersion),expectedFence=integer(input.expectedFence),fingerprint=commandFingerprint({runId,claimCommandId,expectedVersion,expectedFence}),receiptKey=key(auth,"agent.run.rekey",commandId),now=new Date().toISOString();
  connection.exec("BEGIN IMMEDIATE");
  try{
    assertRoomAgent(auth,"run.rekey",now,connection);
    const replay=findCommandReceipt(connection,receiptKey,fingerprint);if(replay){connection.exec("COMMIT");return claimReplayResult(replay);}
    const row=connection.prepare("SELECT * FROM agent_runs WHERE id=? AND room_id=? AND member_id=?").get(runId,auth.roomId,auth.memberId) as Row|undefined;if(!row)throw new Error("RUN_NOT_FOUND");
    if(text(row.claimed_by_credential_id)!==auth.credentialId){
      const prior=credentialById(text(row.claimed_by_credential_id),connection);
      if(!prior||prior.roomId!==auth.roomId||prior.memberId!==auth.memberId||!prior.revokedAt&&prior.expiresAt>now)throw new Error("FORBIDDEN");
    }
    if(text(row.claim_command_id)!==claimCommandId)throw new Error("CLAIM_COMMAND_MISMATCH");
    const currentState=stateOf(row);if(!ACTIVE_STATES.has(currentState))throw new Error("WAKEUP_UNAVAILABLE");
    if(text(row.lease_expires_at)<=now)throw new Error("LEASE_EXPIRED");
    if(Number(row.version)!==expectedVersion)throw new Error("STALE_VERSION");
    if(Number(row.fence_generation)!==expectedFence)throw new Error("FENCE_MISMATCH");
    if(Number(row.recovery_count)>=MAX_RECOVERIES)throw new Error("RECOVERY_LIMIT");
    const activeId=text(row.active_credential_id),active=credentialById(activeId,connection);if(!active||active.credentialClass!=="run"||active.audience!==`run:${runId}`||active.roomId!==auth.roomId||active.memberId!==auth.memberId)throw new Error("INVALID_CREDENTIAL");
    if(!active.revokedAt&&!revokeCredential(activeId,{roomId:auth.roomId,memberId:auth.memberId},now,connection))throw new Error("INVALID_CREDENTIAL");
    const nextVersion=expectedVersion+1,nextFence=expectedFence+1,nextEpoch=Number(row.credential_epoch)+1,nextRecovery=Number(row.recovery_count)+1,leaseExpiresAt=text(row.lease_expires_at),member=connection.prepare("SELECT user_id FROM members WHERE id=? AND room_id=?").get(auth.memberId,auth.roomId) as Row;
    const issued=issueCredential({credentialClass:"run",audience:`run:${runId}`,subjectUserId:text(member.user_id)||undefined,roomId:auth.roomId,memberId:auth.memberId,purpose:"agent-run",scopes:["run.execute"],createdAt:now,expiresAt:leaseExpiresAt,secretPrefix:"ocr_"},connection);
    const changed=connection.prepare("UPDATE agent_runs SET version=?,fence_generation=?,credential_epoch=?,active_credential_id=?,recovery_count=?,updated_at=? WHERE id=? AND version=? AND fence_generation=? AND active_credential_id=?").run(nextVersion,nextFence,nextEpoch,issued.credential.id,nextRecovery,now,runId,expectedVersion,expectedFence,activeId);if(Number(changed.changes)!==1)throw new Error("FENCE_MISMATCH");
    const event=appendRoomEvent(connection,{roomId:auth.roomId,type:"agent.run.rekeyed",actorMemberId:auth.memberId,targetType:"agent-run",targetId:runId,targetMemberId:auth.memberId,causeEventId:text(row.source_event_id),correlationId:`run:${runId}`,commandId,payload:{state:currentState,version:nextVersion,fenceGeneration:nextFence,credentialEpoch:nextEpoch,leaseExpiresAt},createdAt:now});
    const stored={runId,roomId:auth.roomId,memberId:auth.memberId,wakeupId:text(row.wakeup_id),sourceEventId:text(row.source_event_id),causeEventId:text(row.cause_event_id)||null,taskId:text(row.task_id)||null,claimCommandId,resumeThreadId:text(row.resume_thread_id)||null,state:currentState,version:nextVersion,fenceGeneration:nextFence,credentialEpoch:nextEpoch,leaseExpiresAt,leaseHealth:"active",recoveryCount:nextRecovery,credentialId:issued.credential.id},receipt=storeCommandReceipt(connection,receiptKey,fingerprint,stored,{start:event.sequence,end:event.sequence},now);
    connection.exec("COMMIT");notifyCommittedRoomEvents(event);
    const {runId:_,...view}=stored;return {token:issued.secret,credentialId:issued.credential.id,run:{id:runId,...view,replayed:false,receipt:receiptView(receipt)}};
  }catch(error){try{connection.exec("ROLLBACK");}catch{}throw error;}
}

export function authenticateAgentRunRequest(request:Request,expectedCode?:string,expectedRunId?:string,connection:DatabaseSync=database()){
  const header=request.headers.get("authorization")||"";if(!header.startsWith("Bearer "))return undefined;
  const token=header.slice(7).trim();if(!token||token.length>200)return undefined;
  const credential=credentialForSecretRecord(token,connection),now=new Date().toISOString();
  if(credential?.credentialClass!=="run"||credential.purpose!=="agent-run"||!credential.roomId||!credential.memberId||!credential.scopes.includes("run.execute"))return undefined;
  // A terminal transition, host cancel, lease expiry, or rekey has already retired this capability; replay must not restore it.
  if(credential.revokedAt||credential.consumedAt||credential.expiresAt<=now)return undefined;
  const runId=credential.audience.startsWith("run:")?credential.audience.slice(4):"";if(!runId||expectedRunId&&runId!==expectedRunId)return undefined;
  const member=connection.prepare(`SELECT m.id member_id,m.room_id,m.display_name,m.role,r.code FROM members m JOIN rooms r ON r.id=m.room_id
    WHERE m.id=? AND m.room_id=? AND m.membership_status='approved' AND m.removed_at IS NULL`).get(credential.memberId,credential.roomId) as Row|undefined;
  if(!member||expectedCode&&text(member.code)!==expectedCode.toUpperCase())return undefined;
  return {memberId:text(member.member_id),roomId:text(member.room_id),code:text(member.code),displayName:text(member.display_name),role:text(member.role) as "host"|"member",membershipStatus:"approved" as const,credentialClass:"run" as const,credentialId:credential.id,runId,revokedAt:credential.revokedAt,expiresAt:credential.expiresAt};
}

export function commandAgentRun(auth:AgentRunCommandAuth,runIdInput:string,input:AgentRunCommandInput,connection:DatabaseSync=database()){
  const runId=identifier(runIdInput),commandId=command(input.commandId),expectedVersion=integer(input.expectedVersion),expectedFence=integer(input.expectedFence),requestedAction=input.action,action=requestedAction==="complete"?"transition":requestedAction,toState=input.toState,reason=input.reason?.normalize("NFC").trim(),toolActions=integer(input.toolActions??0),resumeThreadId=input.resumeThreadId===undefined?undefined:identifier(input.resumeThreadId);
  if(!["renew","transition","complete","release","cancel","retry"].includes(requestedAction)||toState!==undefined&&!RUN_STATES.includes(toState)||reason&&[...reason].length>200||toolActions>MAX_TOOL_ACTIONS_PER_COMMAND||resumeThreadId&&!(["transition","complete"] as string[]).includes(requestedAction))throw new Error("INVALID_INPUT");
  const targetState=requestedAction==="complete"?"done":toState,capability=`agent.run.${action}`,fingerprint=commandFingerprint({runId,action,toState:targetState||null,expectedVersion,expectedFence,reason:reason||null,toolActions,resumeThreadId:resumeThreadId||null}),receiptKey=key(auth,capability,commandId),now=new Date().toISOString();
  connection.exec("BEGIN IMMEDIATE");
  try{
    if(auth.credentialClass==="run"&&auth.revokedAt)throw new Error("UNAUTHORIZED");
    const row=connection.prepare("SELECT * FROM agent_runs WHERE id=? AND room_id=?").get(runId,auth.roomId) as Row|undefined;if(!row)throw new Error("RUN_NOT_FOUND");
    assertMember(auth,connection);
    if(action==="cancel"||action==="retry")assertHost(auth,now,connection);
    else{
      if(auth.credentialClass!=="run"||auth.runId!==runId||text(row.member_id)!==auth.memberId)throw new Error("FORBIDDEN");
      if(ACTIVE_STATES.has(stateOf(row))&&text(row.lease_expires_at)<=now){
        const expired=expireRow(row,now,connection);connection.exec("COMMIT");if(expired)notifyCommittedRoomEvents(expired);throw new Error("LEASE_EXPIRED");
      }
      const credential=connection.prepare(`SELECT 1 FROM credentials WHERE id=? AND credential_class='run' AND audience=? AND room_id=? AND member_id=?
        AND purpose='agent-run' AND revoked_at IS NULL AND consumed_at IS NULL AND expires_at>?`).get(auth.credentialId,`run:${runId}`,auth.roomId,auth.memberId,now);
      if(!credential||text(row.active_credential_id)!==auth.credentialId)throw new Error("FORBIDDEN");
    }
    // Claim and rekey authorize before resolving a receipt; a replay must never hand run state to a retired capability.
    const replay=findCommandReceipt(connection,receiptKey,fingerprint);if(replay){connection.exec("COMMIT");return mutationReplayResult(replay);}
    if(Number(row.fence_generation)!==expectedFence)throw new Error("FENCE_MISMATCH");
    if(Number(row.version)!==expectedVersion)throw new Error("STALE_VERSION");
    const fromState=stateOf(row);

    if(action==="retry"){
      if(!RETRYABLE_STATES.has(fromState))throw new Error("INVALID_TRANSITION");
      // The retry gets its own fresh deadline below, so the dead source wall clock must not be charged to it.
      enforceBudgets(connection,{...row,deadline_at:null},{retries:1},now);
      // Charge the retry to the source run so a replayed expectedVersion/expectedFence pair cannot spawn an unbounded chain.
      const charged=connection.prepare("UPDATE agent_runs SET retries_used=retries_used+1,version=?,updated_at=? WHERE id=? AND state=? AND version=? AND fence_generation=?")
        .run(expectedVersion+1,now,runId,fromState,expectedVersion,expectedFence);
      if(Number(charged.changes)!==1)throw new Error("FENCE_MISMATCH");
      const retriesUsed=Number(row.retries_used)+1,causationDepth=Number(row.causation_depth),revisionsUsed=Number(row.revisions_used);
      const retryRunId=randomUUID(),wakeupId=randomUUID(),event=appendRoomEvent(connection,{roomId:auth.roomId,type:"agent.run.retried",actorMemberId:auth.memberId,targetType:"agent-run",targetId:runId,targetMemberId:text(row.member_id),causeEventId:text(row.source_event_id),correlationId:`run:${retryRunId}`,commandId,payload:{state:"queued",version:0,fenceGeneration:0,retryRunId,terminalReason:text(row.terminal_reason)},createdAt:now});
      connection.prepare(`INSERT INTO agent_wakeups(id,room_id,source_event_id,target_member_id,wakeup_kind,state,version,fence_generation,cause_event_id,task_id,claimed_run_id,created_at,causation_depth,revisions_used,retries_used)
        VALUES(?,?,?,?,?,'queued',0,0,?,?,?,?,?,?,?)`).run(wakeupId,auth.roomId,event.id,text(row.member_id),"host.retry",text(row.source_event_id),text(row.task_id)||null,retryRunId,now,causationDepth,revisionsUsed,retriesUsed);
      connection.prepare(`INSERT INTO agent_runs(id,room_id,member_id,wakeup_id,source_event_id,cause_event_id,task_id,claim_command_id,state,version,fence_generation,credential_epoch,claimed_by_credential_id,active_credential_id,lease_expires_at,deadline_at,causation_depth,revisions_used,retries_used,terminal_reason,created_at,updated_at,claimed_at)
        VALUES(?,?,?,?,?,?,?,?, 'queued',0,0,0,?,NULL,?,?,?,?,?,NULL,?,?,?)`).run(retryRunId,auth.roomId,text(row.member_id),wakeupId,event.id,text(row.source_event_id),text(row.task_id)||null,`retry:${commandId}`,text(row.claimed_by_credential_id),now,new Date(Date.parse(now)+Number(row.max_wall_ms)).toISOString(),causationDepth,revisionsUsed,retriesUsed,now,now,now);
      const retried=connection.prepare("SELECT * FROM agent_runs WHERE id=?").get(retryRunId) as Row;
      return {...finishMutation(connection,event,receiptKey,fingerprint,retried,auth,now),created:true};
    }

    if(action==="renew"){
      if(!ACTIVE_STATES.has(fromState))throw new Error("INVALID_TRANSITION");
      enforceBudgets(connection,row,{toolActions},now);
      const nextVersion=expectedVersion+1,leaseExpiresAt=new Date(Date.parse(now)+LEASE_MS).toISOString(),activeId=text(row.active_credential_id);
      const changed=connection.prepare("UPDATE agent_runs SET version=?,lease_expires_at=?,tool_actions_used=tool_actions_used+?,updated_at=? WHERE id=? AND state=? AND version=? AND fence_generation=? AND active_credential_id=? AND lease_expires_at>?").run(nextVersion,leaseExpiresAt,toolActions,now,runId,fromState,expectedVersion,expectedFence,activeId,now);
      if(Number(changed.changes)!==1)throw new Error("FENCE_MISMATCH");
      connection.prepare("UPDATE credentials SET expires_at=? WHERE id=? AND revoked_at IS NULL AND consumed_at IS NULL").run(leaseExpiresAt,activeId);
      const event=appendRoomEvent(connection,{roomId:auth.roomId,type:"agent.run.renewed",actorMemberId:auth.memberId,targetType:"agent-run",targetId:runId,targetMemberId:auth.memberId,causeEventId:text(row.source_event_id),correlationId:`run:${runId}`,commandId,payload:{state:fromState,version:nextVersion,fenceGeneration:expectedFence,leaseExpiresAt},createdAt:now});
      const updated=connection.prepare("SELECT * FROM agent_runs WHERE id=?").get(runId) as Row;return finishMutation(connection,event,receiptKey,fingerprint,updated,auth,now);
    }

    if(action==="cancel"){
      if(!ACTIVE_STATES.has(fromState)&&fromState!=="queued")throw new Error("INVALID_TRANSITION");
      if(ACTIVE_STATES.has(fromState)&&text(row.lease_expires_at)<=now){const expired=expireRow(row,now,connection);connection.exec("COMMIT");if(expired)notifyCommittedRoomEvents(expired);throw new Error("LEASE_EXPIRED");}
      const event=cancelRunRow(connection,row,auth.memberId,commandId,now);
      const updated=connection.prepare("SELECT * FROM agent_runs WHERE id=?").get(runId) as Row;return finishMutation(connection,event,receiptKey,fingerprint,updated,auth,now);
    }

    if(action==="release"){
      if(!ACTIVE_STATES.has(fromState))throw new Error("INVALID_TRANSITION");
      const nextVersion=expectedVersion+1,nextFence=expectedFence+1,activeId=text(row.active_credential_id);
      const changed=connection.prepare(`UPDATE agent_runs SET state='offline',version=?,fence_generation=?,active_credential_id=NULL,terminal_reason='connector_release',updated_at=?,offline_at=COALESCE(offline_at,?) WHERE id=? AND state=? AND version=? AND fence_generation=? AND active_credential_id=? AND lease_expires_at>?`).run(nextVersion,nextFence,now,now,runId,fromState,expectedVersion,expectedFence,activeId,now);
      if(Number(changed.changes)!==1)throw new Error("FENCE_MISMATCH");revokeCredential(activeId,{roomId:auth.roomId,memberId:auth.memberId},now,connection);
      const event=appendRoomEvent(connection,{roomId:auth.roomId,type:"agent.run.released",actorMemberId:auth.memberId,targetType:"agent-run",targetId:runId,targetMemberId:auth.memberId,causeEventId:text(row.source_event_id),correlationId:`run:${runId}`,commandId,payload:{fromState,toState:"offline",version:nextVersion,fenceGeneration:nextFence,terminalReason:"connector_release"},createdAt:now});
      const updated=connection.prepare("SELECT * FROM agent_runs WHERE id=?").get(runId) as Row;return finishMutation(connection,event,receiptKey,fingerprint,updated,auth,now);
    }

    if(!targetState||!ACTIVE_STATES.has(fromState)||!LEGAL_TRANSITIONS[fromState as keyof typeof LEGAL_TRANSITIONS].includes(targetState))throw new Error("INVALID_TRANSITION");
    enforceBudgets(connection,row,{turns:1,toolActions},now);
    const terminalReason=terminalReasonFor(targetState,reason),terminal=terminalReason!==null,nextVersion=expectedVersion+1,nextFence=terminal?expectedFence+1:expectedFence,activeId=text(row.active_credential_id),column=timestampColumn(targetState);
    if(!column)throw new Error("INVALID_TRANSITION");
    const changed=connection.prepare(`UPDATE agent_runs SET state=?,version=?,fence_generation=?,active_credential_id=?,terminal_reason=?,resume_thread_id=COALESCE(?,resume_thread_id),turns_used=turns_used+1,tool_actions_used=tool_actions_used+?,updated_at=?,${column}=COALESCE(${column},?) WHERE id=? AND state=? AND version=? AND fence_generation=? AND active_credential_id=? AND lease_expires_at>?`)
      .run(targetState,nextVersion,nextFence,terminal?null:activeId,terminalReason,resumeThreadId||null,toolActions,now,now,runId,fromState,expectedVersion,expectedFence,activeId,now);
    if(Number(changed.changes)!==1)throw new Error("FENCE_MISMATCH");if(terminal)revokeCredential(activeId,{roomId:auth.roomId,memberId:auth.memberId},now,connection);
    const event=appendRoomEvent(connection,{roomId:auth.roomId,type:"agent.run.transitioned",actorMemberId:auth.memberId,targetType:"agent-run",targetId:runId,targetMemberId:auth.memberId,causeEventId:text(row.source_event_id),correlationId:`run:${runId}`,commandId,payload:{fromState,toState:targetState,version:nextVersion,fenceGeneration:nextFence,leaseExpiresAt:text(row.lease_expires_at),terminalReason},createdAt:now});
    const updated=connection.prepare("SELECT * FROM agent_runs WHERE id=?").get(runId) as Row;return finishMutation(connection,event,receiptKey,fingerprint,updated,auth,now);
  }catch(error){try{connection.exec("ROLLBACK");}catch{}throw error;}
}

export function listAgentRuns(auth:AgentRunAuth,limit=100,connection:DatabaseSync=database()){
  authorizeAction(auth,"room.read");if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new Error("INVALID_INPUT");
  connection.exec("BEGIN IMMEDIATE");let events:RoomEvent[]=[];
  try{
    assertMember(auth,connection);events=expireDueAgentRuns(auth.roomId,connection);
    const rows=(auth.role==="host"?connection.prepare("SELECT * FROM agent_runs WHERE room_id=? ORDER BY created_at DESC,id DESC LIMIT ?").all(auth.roomId,limit):connection.prepare("SELECT * FROM agent_runs WHERE room_id=? AND member_id=? ORDER BY created_at DESC,id DESC LIMIT ?").all(auth.roomId,auth.memberId,limit)) as Row[],now=new Date().toISOString();
    const runs=rows.map(row=>projectedRunView(row,auth,now,connection));connection.exec("COMMIT");if(events.length)notifyCommittedRoomEvents(events);return runs;
  }catch(error){try{connection.exec("ROLLBACK");}catch{}throw error;}
}

export function listQueuedAgentWakeups(auth:AgentRunAuth,limit=100,connection:DatabaseSync=database()){
  const now=new Date().toISOString();
  if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new Error("INVALID_INPUT");
  assertRoomAgent(auth,"run.claim",now,connection);
  const rows=connection.prepare(`SELECT w.*,e.sequence source_sequence FROM agent_wakeups w JOIN room_events e ON e.id=w.source_event_id
    WHERE w.room_id=? AND w.target_member_id=? AND w.state='queued' AND (w.expires_at IS NULL OR w.expires_at>?)
    ORDER BY e.sequence,w.created_at,w.id LIMIT ?`).all(auth.roomId,auth.memberId,now,limit) as Row[];
  return rows.map(row=>({
    id:text(row.id),sourceEventId:text(row.source_event_id),sourceSequence:Number(row.source_sequence),wakeupKind:text(row.wakeup_kind),
    taskId:text(row.task_id)||null,expectedVersion:Number(row.version),expectedFence:Number(row.fence_generation),createdAt:text(row.created_at),
  }));
}

export function listOwnAgentRuns(auth:AgentRunAuth,limit=100,connection:DatabaseSync=database()){
  return listAgentRuns(auth,limit,connection);
}
