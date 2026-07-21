import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

type Value=string|number|bigint|Uint8Array|null;
type Row=Record<string,Value>;

// ponytail: routing and budgets are pure server policy; no prompt, chat, artifact, or tool text may reach this module.
export const WAKEUP_KINDS=["task.assigned","mention.direct","artifact.review_requested","artifact.revision_requested","role.contract.kickoff","host.retry"] as const;
export type WakeupKind=typeof WAKEUP_KINDS[number];

export const ROUTING_ORIGINS=["assignment","mention","artifact.submitted","artifact.rejected","host.retry"] as const;
export type RoutingOrigin=typeof ROUTING_ORIGINS[number];

export const BUDGET_TERMINAL_REASONS=["turn_budget_exhausted","time_budget_exhausted","tool_budget_exhausted","retry_budget_exhausted","revision_budget_exhausted","causation_depth_exceeded"] as const;
export type BudgetTerminalReason=typeof BUDGET_TERMINAL_REASONS[number];

export const RUN_BUDGET_DEFAULTS={maxTurns:12,maxWallMs:900_000,maxToolActions:40,maxRetries:3,maxRevisions:3,maxCausationDepth:8} as const;
export const MAX_ROUTING_TARGETS=50;
export const MAX_TOOL_ACTIONS_PER_COMMAND=8;

const KIND_BY_ORIGIN:Record<RoutingOrigin,WakeupKind>={
  assignment:"task.assigned",
  mention:"mention.direct",
  "artifact.submitted":"artifact.review_requested",
  "artifact.rejected":"artifact.revision_requested",
  "host.retry":"host.retry",
};

export type RoutingFacts={origin:RoutingOrigin;actorMemberId:string;candidateMemberIds:readonly string[];taskId?:string|null};
export type RoutingTarget={targetMemberId:string;wakeupKind:WakeupKind;taskId:string|null};
export type WakeupLineage={causationDepth?:number;revisionsUsed?:number;retriesUsed?:number};

const identifierShape=/^[A-Za-z0-9._:-]{1,200}$/;
const canonicalId=(value:unknown)=>{
  if(typeof value!=="string")return "";
  const normalized=value.normalize("NFC").trim();
  return identifierShape.test(normalized)?normalized:"";
};

/**
 * Decide which approved members a committed typed mutation may wake.
 * Only canonical record facts are consulted; candidate ids that do not match the
 * canonical identifier shape are discarded rather than trusted.
 */
export function deriveWakeupTargets(facts:RoutingFacts):RoutingTarget[]{
  if(!ROUTING_ORIGINS.includes(facts.origin))throw new Error("INVALID_ROUTING_ORIGIN");
  const candidates=facts.candidateMemberIds;
  if(!Array.isArray(candidates)||candidates.length>MAX_ROUTING_TARGETS)throw new Error("INVALID_INPUT");
  const actor=canonicalId(facts.actorMemberId),taskId=canonicalId(facts.taskId)||null,wakeupKind=KIND_BY_ORIGIN[facts.origin];
  const seen=new Set<string>(),targets:RoutingTarget[]=[];
  for(const candidate of candidates){
    const targetMemberId=canonicalId(candidate);
    if(!targetMemberId||targetMemberId===actor||seen.has(targetMemberId))continue;
    seen.add(targetMemberId);targets.push({targetMemberId,wakeupKind,taskId});
  }
  return targets;
}

export type RunBudgetState={
  maxTurns:number;turnsUsed:number;maxToolActions:number;toolActionsUsed:number;
  maxRetries:number;retriesUsed:number;maxRevisions:number;revisionsUsed:number;
  maxCausationDepth:number;causationDepth:number;deadlineAt:string;
};
export type BudgetCharge={turns?:number;toolActions?:number;retries?:number;revisions?:number;causationDepth?:number};

const count=(value:number|undefined)=>{
  const charged=value??0;
  if(!Number.isSafeInteger(charged)||charged<0)throw new Error("INVALID_INPUT");
  return charged;
};

/**
 * Evaluate the six configured ceilings in one fixed order so an exhausted chain
 * always reports the same first allowlisted reason.
 */
export function checkRunBudgets(state:RunBudgetState,now:string,charge:BudgetCharge={}):{exhausted:boolean;reason:BudgetTerminalReason|null}{
  const exceeded=(used:number,max:number,charged:number|undefined)=>used+count(charged)>max;
  if(exceeded(state.turnsUsed,state.maxTurns,charge.turns))return {exhausted:true,reason:"turn_budget_exhausted"};
  if(state.deadlineAt&&state.deadlineAt<=now)return {exhausted:true,reason:"time_budget_exhausted"};
  if(exceeded(state.toolActionsUsed,state.maxToolActions,charge.toolActions))return {exhausted:true,reason:"tool_budget_exhausted"};
  if(exceeded(state.retriesUsed,state.maxRetries,charge.retries))return {exhausted:true,reason:"retry_budget_exhausted"};
  if(exceeded(state.revisionsUsed,state.maxRevisions,charge.revisions))return {exhausted:true,reason:"revision_budget_exhausted"};
  if(exceeded(state.causationDepth,state.maxCausationDepth,charge.causationDepth))return {exhausted:true,reason:"causation_depth_exceeded"};
  return {exhausted:false,reason:null};
}

export const budgetView=(row:Row)=>({
  maxTurns:Number(row.max_turns),turnsUsed:Number(row.turns_used),
  maxToolActions:Number(row.max_tool_actions),toolActionsUsed:Number(row.tool_actions_used),
  maxRetries:Number(row.max_retries),retriesUsed:Number(row.retries_used),
  maxRevisions:Number(row.max_revisions),revisionsUsed:Number(row.revisions_used),
  maxCausationDepth:Number(row.max_causation_depth),causationDepth:Number(row.causation_depth),
  deadlineAt:String(row.deadline_at??""),
});
export const budgetStateOf=(row:Row):RunBudgetState=>{const view=budgetView(row);return {...view,deadlineAt:view.deadlineAt};};

export type InsertWakeupInput={roomId:string;sourceEventId:string;targetMemberId:string;wakeupKind:string;causeEventId?:string|null;taskId?:string|null;createdAt?:string;expiresAt?:string|null;lineage?:WakeupLineage};

/** Insert one wakeup inside the caller's open transaction; conflicting duplicates are absorbed. */
export function insertAgentWakeup(connection:DatabaseSync,input:InsertWakeupInput){
  if(!connection.isTransaction)throw new Error("WAKEUP_TRANSACTION_REQUIRED");
  const wakeupKind=canonicalId(input.wakeupKind),targetMemberId=canonicalId(input.targetMemberId);
  if(!wakeupKind||!targetMemberId)throw new Error("INVALID_INPUT");
  const createdAt=input.createdAt||new Date().toISOString(),lineage=input.lineage||{};
  const source=connection.prepare("SELECT 1 FROM room_events WHERE id=? AND room_id=?").get(input.sourceEventId,input.roomId);
  const member=connection.prepare("SELECT 1 FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL").get(targetMemberId,input.roomId);
  if(!source||!member)throw new Error("INVALID_INPUT");
  connection.prepare(`INSERT INTO agent_wakeups(id,room_id,source_event_id,target_member_id,wakeup_kind,state,version,fence_generation,cause_event_id,task_id,created_at,expires_at,causation_depth,revisions_used,retries_used)
    VALUES(?,?,?,?,?,'queued',0,0,?,?,?,?,?,?,?) ON CONFLICT(source_event_id,target_member_id,wakeup_kind) DO NOTHING`)
    .run(randomUUID(),input.roomId,input.sourceEventId,targetMemberId,wakeupKind,input.causeEventId||null,input.taskId||null,createdAt,input.expiresAt||null,
      count(lineage.causationDepth),count(lineage.revisionsUsed),count(lineage.retriesUsed));
  return connection.prepare("SELECT * FROM agent_wakeups WHERE source_event_id=? AND target_member_id=? AND wakeup_kind=?")
    .get(input.sourceEventId,targetMemberId,wakeupKind) as Row;
}

export type AppendTargetedWakeupsInput={roomId:string;sourceEventId:string;causeEventId?:string|null;facts:RoutingFacts;lineage?:WakeupLineage;createdAt?:string};

/**
 * Derive and persist every eligible wakeup for one committed source event.
 * The caller owns the transaction, so a single ineligible target rolls back all of them.
 */
export function appendTargetedWakeups(connection:DatabaseSync,input:AppendTargetedWakeupsInput){
  if(!connection.isTransaction)throw new Error("WAKEUP_TRANSACTION_REQUIRED");
  return deriveWakeupTargets(input.facts).map((target)=>insertAgentWakeup(connection,{
    roomId:input.roomId,sourceEventId:input.sourceEventId,targetMemberId:target.targetMemberId,wakeupKind:target.wakeupKind,
    causeEventId:input.causeEventId,taskId:target.taskId,createdAt:input.createdAt,lineage:input.lineage,
  }));
}

/** Read the causal lineage a new wakeup inherits from the actor's currently active run. */
export function actorRunLineage(connection:DatabaseSync,roomId:string,actorMemberId:string):WakeupLineage&{maxCausationDepth:number}{
  const row=connection.prepare(`SELECT causation_depth,revisions_used,retries_used,max_causation_depth FROM agent_runs
    WHERE room_id=? AND member_id=? AND state IN('claimed','running','blocked','reviewing') ORDER BY created_at DESC,id DESC LIMIT 1`)
    .get(roomId,actorMemberId) as Row|undefined;
  return {
    causationDepth:Number(row?.causation_depth??0),revisionsUsed:Number(row?.revisions_used??0),retriesUsed:Number(row?.retries_used??0),
    maxCausationDepth:Number(row?.max_causation_depth??RUN_BUDGET_DEFAULTS.maxCausationDepth),
  };
}
