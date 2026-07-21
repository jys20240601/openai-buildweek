import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, resolve, sep } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { authorizeAction, type CollabPrincipal } from "@/lib/collab-policy";
import { appendAuditEvent } from "@/lib/audit-store";
import { deriveCollaborationProjection,type CollaborationProjection } from "@/lib/collab-projection";
import { authenticateCredential, consumeCredential, credentialForSecret,credentialForSecretRecord, issueCredential, listCredentials, revokeCredential, revokeCredentials } from "@/lib/credential-store";
import { database } from "@/lib/db";
import { appendRoomEvent,notifyCommittedRoomEvents,type AppendRoomEventInput,type RoomEvent } from "@/lib/room-event-store";
import { MAX_ROUTING_TARGETS,RUN_BUDGET_DEFAULTS,actorRunLineage,appendTargetedWakeups,checkRunBudgets,deriveWakeupTargets,type RoutingOrigin } from "@/lib/agent-router";
import { commandFingerprint,findCommandReceipt,storeCommandReceipt,type CommandReceipt } from "@/lib/command-receipt-store";
import type { RunCredentialAuth } from "@/lib/agent-run-store";
import { deriveMentionMovement,officePositionToPermille,permilleToOfficePosition,resolveExactMention,type MovementIntentView } from "@/lib/mention-movement";
import { SERVER_MODEL_POLICY_LABEL } from "@/lib/connector-session-store";
import { currentArtifactReleaseId } from "@/lib/release-manifest";

type Value = string | number | bigint | Uint8Array | null;
type Row = Record<string, Value>;
export type RoomAuth = CollabPrincipal;
export type MessageAuth = RoomAuth | RunCredentialAuth;
export type MessageOptions = { speechKind?: string; runId?: string };
export type ArtifactInput = {
  taskId?: string;
  previousArtifactId?: string;
  producingRunId?: string;
  fileName: string;
  mediaType: string;
  content: Buffer;
  idempotencyKey: string;
};
export type PublicArtifactDossier = {
  id: string;
  outcome: "published";
  fileName: string;
  mediaType: string;
  byteSize: number;
  sha256: string;
  authorName: string;
  createdAt: string;
  revisionNumber: number;
  previousRevisionNumber: number | null;
  task: { title: string; acceptanceCriteria: string } | null;
  run: { runtime: { name: string; version: string } | null; modelPolicyLabel: string; terminalStatus: "done" | "cancelled" | "failed" | "expired" | "offline" | null } | null;
  runAvailability: "recorded" | "browser_submission" | "legacy_unavailable";
  independentReviews: Array<{ reviewerName: string; decision: ReviewDecision; evidence: string; createdAt: string }>;
  independentReviewAvailability: "recorded" | "none_recorded" | "legacy_unproven";
  publication: { hostName: string | null; note: string | null; createdAt: string | null; decisionVersion: number; provenanceAvailability: "recorded" | "legacy_unavailable" };
  limitations: string | null;
  limitationsAvailability: "recorded" | "none_recorded" | "legacy_unavailable";
  priorDecisions: Array<{ revisionNumber: number; decisionVersion: number; decision: PublicationDecision; hostName: string | null; createdAt: string | null; effective: boolean; legacy: boolean }>;
  legacy: boolean;
};
export type ReviewArtifactInput = { decision: "approved"|"rejected"; expectedVersion: number; commandId: string; note?: string };
export const REVIEW_DECISIONS = ["approved", "revision_requested", "dissent"] as const;
export type ReviewDecision = typeof REVIEW_DECISIONS[number];
export type ArtifactEvidenceRef = { type: "artifact" | "message" | "task"; id: string };
export type ReviewArtifactRevisionInput = {
  decision: ReviewDecision;
  evidenceNote: string;
  evidenceRefs?: ArtifactEvidenceRef[];
  expectedVersion: number;
  commandId: string;
};
export type ArtifactReviewView = {
  id: string;
  artifactId: string;
  reviewerMemberId: string;
  reviewerName: string | null;
  artifactVersion: number;
  decision: ReviewDecision;
  evidenceNote: string;
  evidenceRefs: ArtifactEvidenceRef[];
  independent: boolean;
  source: "live" | "legacy";
  eventSequence: number | null;
  createdAt: string;
};
export const PUBLICATION_DECISIONS = ["publish", "reject", "request_revision"] as const;
export type PublicationDecision = typeof PUBLICATION_DECISIONS[number];
export type DecideArtifactPublicationInput = {
  decision: PublicationDecision;
  note?: string;
  limitations?: string;
  expectedArtifactVersion: number;
  expectedDecisionVersion: number;
  commandId: string;
};
export type ArtifactPublicationView = {
  id: string;
  artifactId: string;
  hostMemberId: string;
  hostName: string | null;
  artifactVersion: number;
  decisionVersion: number;
  decision: PublicationDecision;
  note: string | null;
  limitations: string | null;
  source: "live" | "legacy";
  eventSequence: number | null;
  createdAt: string;
};
export type MentionAssignmentInput = { body: string; commandId: string; assignments: Array<{ ownerMemberId: string; title: string; acceptanceCriteria: string }> };
export type RoleContractTaskInput = { ownerMemberId: string; title: string; acceptanceCriteria: string };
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
export const SPEECH_KINDS = ["start", "role", "question", "handoff", "review", "blocker", "terminal"] as const;
export type SpeechKind = typeof SPEECH_KINDS[number];
export const SPEECH_REWRITE_INSTRUCTION = "Rewrite the same user-visible fact without paths, identifiers, secrets, environment variables, prompts, or tool output.";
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
const roomScopes = ["room.read","room.write","message.create","run.claim","artifact.submit","artifact.review"];
const browserRoomScopes = [...roomScopes,"credential.manage"];
const TERMINAL_TASK_STATES = new Set<TaskState>(["approved", "rejected", "cancelled"]);
const MAX_ROOM_TASKS = 200;
const MAX_TASK_DEPENDENCIES = 50;
const MAX_SPEECH_CODE_POINTS = 140;
const SPEECH_UNSAFE_DENY_TABLE = [
  /\b[A-Za-z]:[\\/][^\s"'<>]*/u,
  /\\\\[A-Za-z0-9._$-]+\\[^\s"'<>]*/u,
  /(?:^|[\s="'(])(?:~[\\/]|\/(?:home|Users)\/[^\s"'<>]*|\/[a-z]\/Users\/[^\s"'<>]*)/iu,
  /(?:%[A-Z_][A-Z0-9_]*%|\$\{?[A-Z_][A-Z0-9_]*\}?)/iu,
  /\b(?:oc_|oca_|ocl_|ocr_|ocw_|ocx_|oas_|ocu_)[A-Za-z0-9_-]*/u,
  /\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{20,})\b/u,
  /(?:```|<\/?tool(?:_call|_output)?\b)/iu,
] as const;

// ponytail: DatabaseSync fits the <50-seat LAN MVP; switch to async Postgres before public scale.
const db = database;
const roomEvent=(input:AppendRoomEventInput)=>appendRoomEvent(db(),input);
function commitRoomEvents(events:RoomEvent|RoomEvent[]){db().exec("COMMIT");notifyCommittedRoomEvents(events);}

type RouteWakeupsInput={sourceEventId:string;origin:RoutingOrigin;candidateMemberIds:string[];taskId?:string|null;createdAt:string;chargeRevision?:boolean};

/**
 * Route one committed typed mutation to its server-decided targets inside the caller's
 * open transaction. Causal ceilings are charged from the actor's active run lineage, so a
 * chain that has already reached a limit records one suppression instead of another wakeup.
 */
/**
 * Drop candidates who are no longer approved members of this room. Waking a removed member is a
 * benign no-op, not a command failure: without this filter insertAgentWakeup's approval invariant
 * would roll back the governance action that routed it. Eligible targets stay all-or-nothing.
 */
function eligibleCandidates(roomId:string,candidateMemberIds:readonly string[]){
  if(!Array.isArray(candidateMemberIds)||candidateMemberIds.length>MAX_ROUTING_TARGETS)throw new Error("INVALID_INPUT");
  const approved=db().prepare("SELECT 1 FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL");
  return candidateMemberIds.filter((memberId)=>typeof memberId==="string"&&!!approved.get(memberId,roomId));
}

function routeWakeups(auth:RoomAuth,input:RouteWakeupsInput){
  const candidateMemberIds=eligibleCandidates(auth.roomId,input.candidateMemberIds);
  const lineage=actorRunLineage(db(),auth.roomId,auth.memberId);
  const causationDepth=(lineage.causationDepth||0)+1,revisionsUsed=(lineage.revisionsUsed||0)+(input.chargeRevision?1:0);
  const verdict=checkRunBudgets({
    maxTurns:RUN_BUDGET_DEFAULTS.maxTurns,turnsUsed:0,maxToolActions:RUN_BUDGET_DEFAULTS.maxToolActions,toolActionsUsed:0,
    maxRetries:RUN_BUDGET_DEFAULTS.maxRetries,retriesUsed:0,maxRevisions:RUN_BUDGET_DEFAULTS.maxRevisions,revisionsUsed:lineage.revisionsUsed||0,
    maxCausationDepth:lineage.maxCausationDepth,causationDepth:lineage.causationDepth||0,deadlineAt:"",
  },input.createdAt,{causationDepth:1,...input.chargeRevision?{revisions:1}:{}});
  const targets=deriveWakeupTargets({origin:input.origin,actorMemberId:auth.memberId,candidateMemberIds,taskId:input.taskId});
  if(!targets.length)return [];
  if(verdict.exhausted){
    return [roomEvent({roomId:auth.roomId,type:"agent.wakeup.suppressed",actorMemberId:auth.memberId,targetType:"room",targetId:auth.roomId,
      causeEventId:input.sourceEventId,correlationId:input.sourceEventId,
      payload:{wakeupKind:targets[0].wakeupKind,terminalReason:verdict.reason,budget:verdict.reason==="revision_budget_exhausted"?"revision":"causation"},createdAt:input.createdAt})];
  }
  appendTargetedWakeups(db(),{roomId:auth.roomId,sourceEventId:input.sourceEventId,causeEventId:input.sourceEventId,createdAt:input.createdAt,
    facts:{origin:input.origin,actorMemberId:auth.memberId,candidateMemberIds,taskId:input.taskId},
    lineage:{causationDepth,revisionsUsed,retriesUsed:lineage.retriesUsed}});
  return [];
}

function eligibleResidentReviewerIds(roomId:string,producerMemberId:string,at:string){
  return (db().prepare(`SELECT DISTINCT m.id FROM members m JOIN credentials c ON c.room_id=m.room_id AND c.member_id=m.id
    JOIN connector_sessions s ON s.room_id=m.room_id AND s.member_id=m.id AND s.credential_id=c.id
    WHERE m.room_id=? AND m.id<>? AND m.membership_status='approved' AND m.removed_at IS NULL
      AND c.credential_class='room-agent' AND c.purpose='resident-agent' AND c.revoked_at IS NULL AND c.consumed_at IS NULL AND c.expires_at>?
      AND s.ended_at IS NULL AND s.runtime_verified=1 AND s.codex_available=1 AND s.node_supported=1 AND s.login_present=1
    ORDER BY m.created_at,m.id LIMIT 1`).all(roomId,producerMemberId,at) as Row[]).map((row)=>asString(row.id));
}
const receiptKey=(auth:Pick<MessageAuth,"roomId"|"memberId"|"credentialId"|"credentialClass">,capability:string,commandId:string)=>({scopeType:"room" as const,scopeId:auth.roomId,actorScope:`member:${auth.memberId}:credential:${auth.credentialId||auth.credentialClass}`,capability,commandId});
const receiptView=(receipt:CommandReceipt)=>({id:receipt.id,eventStartSequence:receipt.eventStartSequence,eventEndSequence:receipt.eventEndSequence});

function committedRead<T>(read:()=>T) {
  const connection=db();
  if(connection.isTransaction)return read();
  connection.exec("BEGIN");
  try{const result=read();connection.exec("COMMIT");return result;}
  catch(error){try{connection.exec("ROLLBACK");}catch{}throw error;}
}

function projectionForRoom(roomId:string,postSlug?:string|null):CollaborationProjection {
  const taskRows=db().prepare("SELECT id,workflow_status,status,required_weight FROM tasks WHERE room_id=? ORDER BY created_at,id").all(roomId) as Row[];
  const artifactRows=db().prepare(`SELECT a.id,a.task_id,
    EXISTS(SELECT 1 FROM artifact_reviews r WHERE r.artifact_id=a.id AND r.independent=1 AND r.decision='approved') independent_review_approved,
    EXISTS(SELECT 1 FROM artifact_publication_decisions p WHERE p.artifact_id=a.id AND p.decision='publish'
      AND p.decision_version=(SELECT MAX(latest.decision_version) FROM artifact_publication_decisions latest WHERE latest.artifact_id=a.id)) host_published
    FROM artifacts a WHERE a.room_id=? AND NOT EXISTS(
      SELECT 1 FROM artifacts newer WHERE newer.room_id=a.room_id AND newer.lineage_id=a.lineage_id AND newer.revision_number>a.revision_number)
    ORDER BY a.created_at,a.id`).all(roomId) as Row[];
  return deriveCollaborationProjection({
    tasks:taskRows.map((task)=>({id:asString(task.id),status:taskState(task),requiredWeight:Number(task.required_weight||1)})),
    artifacts:artifactRows.map((artifact)=>({id:asString(artifact.id),taskId:asString(artifact.task_id)||null,
      independentReviewApproved:Number(artifact.independent_review_approved)===1,hostPublished:Number(artifact.host_published)===1})),
    hostPublished:false,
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

function refuseUnsafeSpeech(body:string) {
  if(SPEECH_UNSAFE_DENY_TABLE.some((pattern)=>pattern.test(body)))throw new Error("SPEECH_REWRITE_REQUIRED");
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
  if(!approved)return !!db().prepare("SELECT 1 FROM artifacts WHERE task_id=? LIMIT 1").get(taskId);
  return !!db().prepare(`SELECT 1 FROM artifacts a JOIN artifact_reviews r ON r.artifact_id=a.id
    WHERE a.task_id=? AND r.independent=1 AND r.decision='approved' LIMIT 1`).get(taskId);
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
  body: asString(message.body), speechKind: asString(message.speech_kind) || null, runId: asString(message.run_id) || null,
  createdAt: asString(message.created_at),
});
function movementIntentForMessage(roomId:string,messageId:string,connection:DatabaseSync=db()):MovementIntentView|null {
  const row=connection.prepare(`SELECT id,actor_member_id,target_member_id,correlation_id,payload_json FROM room_events
    WHERE room_id=? AND event_type='movement.intent_created' AND target_type='message' AND target_id=? ORDER BY sequence DESC LIMIT 1`).get(roomId,messageId) as Row|undefined;
  if(!row)return null;
  const payload=JSON.parse(asString(row.payload_json)) as Record<string,unknown>;
  return {
    id:asString(row.correlation_id)||asString(row.id),messageId,
    sourceMemberId:String(payload.sourceMemberId||row.actor_member_id||""),targetMemberId:String(payload.targetMemberId||row.target_member_id||""),
    destination:permilleToOfficePosition({x:Number(payload.destinationXPermille),y:Number(payload.destinationYPermille)}),
  };
}

function latestMovementIntent(roomId:string,connection:DatabaseSync=db()):MovementIntentView|null {
  const row=connection.prepare("SELECT target_id FROM room_events WHERE room_id=? AND event_type='movement.intent_created' ORDER BY sequence DESC LIMIT 1").get(roomId) as Row|undefined;
  return row?movementIntentForMessage(roomId,asString(row.target_id),connection):null;
}
const artifactView = (artifact: Row,auth?:RoomAuth) => {
  const artifactId=asString(artifact.id);
  const reviews=(db().prepare(`SELECT r.*,m.display_name reviewer_name FROM artifact_reviews r JOIN members m ON m.id=r.reviewer_member_id
    WHERE r.artifact_id=? ORDER BY COALESCE(r.event_sequence,9223372036854775807),r.created_at,r.id`).all(artifactId) as Row[]).map(artifactReviewView);
  const publications=(db().prepare(`SELECT p.*,m.display_name host_name FROM artifact_publication_decisions p JOIN members m ON m.id=p.host_member_id
    WHERE p.artifact_id=? ORDER BY p.decision_version,p.id`).all(artifactId) as Row[]).map(artifactPublicationView);
  const publication=publications.at(-1)??null;
  const independentReviewApproved=reviews.some((review)=>review.independent&&review.decision==="approved");
  const canReview=!!auth&&auth.memberId!==asString(artifact.member_id);
  const eligibleAgents=auth?Number((db().prepare(`SELECT COUNT(DISTINCT m.id) count FROM members m WHERE m.room_id=?
    AND m.membership_status='approved' AND m.removed_at IS NULL AND EXISTS(SELECT 1 FROM credentials c WHERE c.room_id=m.room_id AND c.member_id=m.id
      AND c.credential_class='room-agent' AND c.revoked_at IS NULL AND c.consumed_at IS NULL AND c.expires_at>?)`).get(auth.roomId,isoNow()) as Row).count||0):0;
  const publicationBlockedReason=eligibleAgents>=2&&!reviews.some((review)=>review.independent)?"independent_review_required":null;
  const canPublish=!!auth&&auth.role==="host"&&auth.credentialClass==="browser"&&!publicationBlockedReason;
  return {
    id: artifactId, taskId: asString(artifact.task_id) || null, memberId: asString(artifact.member_id),
    authorName: asString(artifact.author_name), fileName: asString(artifact.original_name), mediaType: asString(artifact.media_type),
    byteSize: Number(artifact.byte_size), sha256: asString(artifact.sha256), status: asString(artifact.status),
    lineageId: asString(artifact.lineage_id) || artifactId, revisionNumber: Number(artifact.revision_number || 1),
    previousArtifactId: asString(artifact.previous_artifact_id) || null, producingRunId: asString(artifact.producing_run_id) || null,
    source: asString(artifact.command_receipt_id) ? "live" as const : "legacy" as const,
    version: Number(artifact.version || 1),reviews,independentReviewApproved,publications,publication,published:publication?.decision==="publish",
    allowedReviewActions:canReview?[...REVIEW_DECISIONS]:[],allowedPublicationActions:canPublish?[...PUBLICATION_DECISIONS]:[],publicationBlockedReason,
    approved: artifact.status === "approved", reviewNote: asString(artifact.review_note) || null,
    createdAt: asString(artifact.created_at), reviewedAt: asString(artifact.reviewed_at) || null,
  };
};

export function createRoom(title: string, hostName: string,user:{id:string},commandId:string) {
  const normalizedTitle=normalizedText(title,100),normalizedHost=normalizedText(hostName,60),normalizedCommand=normalizedText(commandId,400);
  const key={scopeType:"account" as const,scopeId:user.id,actorScope:`account:${user.id}`,capability:"room.create",commandId:normalizedCommand},fingerprint=commandFingerprint({title:normalizedTitle,hostName:normalizedHost});
  db().exec("BEGIN IMMEDIATE");
  try{
    const replay=findCommandReceipt(db(),key,fingerprint);
    if(replay){
      const roomRow=db().prepare("SELECT * FROM rooms WHERE id=?").get(String(replay.result.roomId||"")) as Row|undefined,memberRow=db().prepare("SELECT * FROM members WHERE id=?").get(String(replay.result.memberId||"")) as Row|undefined;
      if(!roomRow||!memberRow)throw new Error("COMMAND_RECEIPT_CORRUPT");db().exec("COMMIT");
      return{room:{id:asString(roomRow.id),code:asString(roomRow.code),title:asString(roomRow.title),createdAt:asString(roomRow.created_at),hostMemberId:asString(memberRow.id)},member:{id:asString(memberRow.id),displayName:asString(memberRow.display_name),role:"host" as const,online:true},credentialId:String(replay.result.credentialId),replayed:true,receipt:receiptView(replay)};
    }
  const createdAt = isoNow(), room = { id: randomUUID(), code: roomCode(), title:normalizedTitle, createdAt };
  const member = { id: randomUUID(), displayName:normalizedHost, role: "host" as const, online: true };
    db().prepare("INSERT INTO rooms(id,code,title,created_at) VALUES(?,?,?,?)").run(room.id,room.code,room.title,createdAt);
    db().prepare("INSERT INTO members(id,room_id,user_id,display_name,role,token_hash,last_seen_at,created_at) VALUES(?,?,?,?,?,?,?,?)")
      .run(member.id,room.id,user.id,member.displayName,member.role,legacyMarker(),createdAt,createdAt);
    const issued=issueCredential({credentialClass:"browser",audience:`room:${room.id}`,subjectUserId:user.id,roomId:room.id,memberId:member.id,purpose:"room-access",scopes:browserRoomScopes,createdAt,expiresAt:farFuture,secretPrefix:"oc_"},db());
    const event=roomEvent({roomId:room.id,type:"room.created",actorMemberId:member.id,targetType:"room",targetId:room.id,payload:{postLinked:false},createdAt});
    const receipt=storeCommandReceipt(db(),key,fingerprint,{roomId:room.id,memberId:member.id,credentialId:issued.credential.id},{start:event.sequence,end:event.sequence},createdAt);
    commitRoomEvents(event);
    return { room: { ...room, hostMemberId: member.id }, member, token:issued.secret,credentialId:issued.credential.id,replayed:false,receipt:receiptView(receipt) };
  } catch (error) { try { db().exec("ROLLBACK"); } catch {} throw error; }
}

export function joinRoom(code: string, displayName: string,user:{id:string},agentLabel:string|undefined,commandId:string) {
  const room = db().prepare("SELECT id,code,title,created_at FROM rooms WHERE code=?").get(code) as Row | undefined;
  if (!room) return undefined;
  const normalizedName=normalizedText(displayName,60),normalizedCommand=normalizedText(commandId,400),normalizedLabel=agentLabel?normalizedText(agentLabel,100):null;
  const key={scopeType:"account" as const,scopeId:user.id,actorScope:`account:${user.id}`,capability:"membership.request",commandId:normalizedCommand},fingerprint=commandFingerprint({roomCode:code,displayName:normalizedName,agentLabel:normalizedLabel});
  const createdAt = isoNow(), member = { id: randomUUID(), displayName:normalizedName, role: "member" as const, agentLabel: normalizedLabel, online: true };
  db().exec("BEGIN IMMEDIATE");try{
    const replay=findCommandReceipt(db(),key,fingerprint);
    if(replay){
      const recorded=db().prepare("SELECT * FROM members WHERE id=? AND room_id=?").get(String(replay.result.memberId||""),room.id) as Row|undefined;if(!recorded)throw new Error("COMMAND_RECEIPT_CORRUPT");db().exec("COMMIT");
      return{room:{id:asString(room.id),code:asString(room.code),title:asString(room.title),createdAt:asString(room.created_at)},member:{id:asString(recorded.id),displayName:asString(recorded.display_name),role:"member" as const,agentLabel:asString(recorded.agent_label)||null,online:true},credentialId:String(replay.result.credentialId),replayed:true,receipt:receiptView(replay)};
    }
    db().prepare("INSERT INTO members(id,room_id,user_id,display_name,role,token_hash,agent_label,last_seen_at,created_at) VALUES(?,?,?,?,?,?,?,?,?)")
      .run(member.id,asString(room.id),user.id,member.displayName,member.role,legacyMarker(),member.agentLabel,createdAt,createdAt);
    const issued=issueCredential({credentialClass:"browser",audience:`room:${asString(room.id)}`,subjectUserId:user.id,roomId:asString(room.id),memberId:member.id,purpose:"room-access",scopes:browserRoomScopes,createdAt,expiresAt:farFuture,secretPrefix:"oc_"},db());
    const events=[
      roomEvent({roomId:asString(room.id),type:"membership.approved",actorMemberId:member.id,targetType:"member",targetId:member.id,targetMemberId:member.id,payload:{role:"member",status:"approved"},createdAt}),
      roomEvent({roomId:asString(room.id),type:"credential.issued",actorMemberId:member.id,targetType:"credential",targetId:issued.credential.id,targetMemberId:member.id,payload:{credentialClass:"browser",purpose:"room-access",expiresAt:farFuture},createdAt}),
    ];
    const receipt=storeCommandReceipt(db(),key,fingerprint,{roomId:asString(room.id),memberId:member.id,credentialId:issued.credential.id},{start:events[0].sequence,end:events.at(-1)!.sequence},createdAt);
    commitRoomEvents(events);
    return { room: { id: asString(room.id), code: asString(room.code), title: asString(room.title), createdAt: asString(room.created_at) }, member, token:issued.secret,credentialId:issued.credential.id,replayed:false,receipt:receiptView(receipt) };
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

export function joinPostRoom(postSlug: string, title: string, user: { id:string; displayName:string }, agentLabel?: string, ownerUserId?: string,commandId:string=randomUUID()) {
  const createdAt = isoNow();
  const normalizedCommand=normalizedText(commandId,400),fingerprint=commandFingerprint({postSlug,userId:user.id,displayName:user.displayName,agentLabel:agentLabel||null,ownerUserId:ownerUserId||null});
  let room: Row | undefined, member: Row | undefined,roomCreated=false,membershipChanged=false;
  db().exec("BEGIN IMMEDIATE");
  try {
    room = db().prepare("SELECT * FROM rooms WHERE post_slug=?").get(postSlug) as Row | undefined;
    if (!room) {
      roomCreated=true;
      room = { id:randomUUID(), code:roomCode(), title, post_slug:postSlug, owner_user_id:ownerUserId || null, created_at:createdAt };
      db().prepare("INSERT INTO rooms(id,code,title,post_slug,owner_user_id,created_at) VALUES(?,?,?,?,?,?)")
        .run(room.id,room.code,room.title,room.post_slug,room.owner_user_id,room.created_at);
    } else if (ownerUserId && !room.owner_user_id) {
      db().prepare("UPDATE rooms SET owner_user_id=? WHERE id=?").run(ownerUserId,room.id);
      db().prepare("UPDATE members SET role='member',membership_status='pending' WHERE room_id=? AND role='host'").run(room.id);
      room.owner_user_id=ownerUserId;
    }
    const sharedKey={scopeType:"account" as const,scopeId:user.id,actorScope:`account:${user.id}`,capability:"membership.join",commandId:normalizedCommand};
    const replay=findCommandReceipt(db(),sharedKey,fingerprint);
    if(replay){
      const recorded=db().prepare("SELECT * FROM members WHERE id=? AND room_id=?").get(String(replay.result.memberId||""),room.id) as Row|undefined;
      if(!recorded)throw new Error("COMMAND_RECEIPT_CORRUPT");const replayStatus=asString(recorded.membership_status),replayRole=asString(recorded.role) as RoomAuth["role"];
      db().exec("COMMIT");const replayAuth:RoomAuth={memberId:asString(recorded.id),roomId:asString(room.id),code:asString(room.code),displayName:asString(recorded.display_name),role:replayRole,membershipStatus:"approved",credentialClass:"browser",credentialId:String(replay.result.credentialId||"")};
      return{status:replayStatus,room:replayStatus==="approved"?snapshot(replayAuth):{id:asString(room.id),code:asString(room.code),title:asString(room.title)},member:{id:asString(recorded.id),displayName:asString(recorded.display_name),role:replayRole,agentLabel:asString(recorded.agent_label)||null},credentialId:String(replay.result.credentialId),replayed:true,receipt:receiptView(replay)};
    }
    member = db().prepare("SELECT * FROM members WHERE room_id=? AND user_id=?").get(room.id,user.id) as Row|undefined;
    const previousStatus=asString(member?.membership_status),previousRole=asString(member?.role);
    const isOwner=!!room.owner_user_id && asString(room.owner_user_id)===user.id;
    const hasHost=!!db().prepare("SELECT 1 FROM members WHERE room_id=? AND role='host' AND membership_status='approved'").get(room.id);
    const role:RoomAuth["role"]=isOwner||(!room.owner_user_id&&!hasHost)?"host":member?.role==="host"?"host":"member";
    const status=role==="host"?"approved":member?.membership_status==="approved"?"approved":"pending";
    if(member){
      membershipChanged=previousStatus!==status||previousRole!==role;
      db().prepare("UPDATE members SET display_name=?,role=?,agent_label=?,membership_status=?,last_seen_at=? WHERE id=?")
        .run(user.displayName,role,agentLabel||null,status,createdAt,member.id);
    }else{
      membershipChanged=true;
      member={id:randomUUID()};
      db().prepare("INSERT INTO members(id,room_id,user_id,display_name,role,token_hash,agent_label,membership_status,last_seen_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
        .run(member.id,room.id,user.id,user.displayName,role,legacyMarker(),agentLabel||null,status,createdAt,createdAt);
    }
    const issued=issueCredential({credentialClass:"browser",audience:`room:${asString(room.id)}`,subjectUserId:user.id,roomId:asString(room.id),memberId:asString(member.id),purpose:"room-access",scopes:browserRoomScopes,createdAt,expiresAt:farFuture,secretPrefix:"oc_"},db());
    const events:RoomEvent[]=[];
    if(roomCreated)events.push(roomEvent({roomId:asString(room.id),type:"room.created",actorMemberId:asString(member.id),targetType:"room",targetId:asString(room.id),payload:{postLinked:true},createdAt}));
    if(membershipChanged)events.push(roomEvent({roomId:asString(room.id),type:status==="approved"?"membership.approved":"membership.requested",actorMemberId:asString(member.id),targetType:"member",targetId:asString(member.id),targetMemberId:asString(member.id),payload:{role,status},createdAt}));
    events.push(roomEvent({roomId:asString(room.id),type:"credential.issued",actorMemberId:asString(member.id),targetType:"credential",targetId:issued.credential.id,targetMemberId:asString(member.id),payload:{credentialClass:"browser",purpose:"room-access",expiresAt:farFuture},createdAt}));
    const receipt=storeCommandReceipt(db(),sharedKey,fingerprint,{memberId:asString(member.id),credentialId:issued.credential.id,status,role},{start:events[0].sequence,end:events.at(-1)!.sequence},createdAt);
    commitRoomEvents(events);
    const auth: RoomAuth = { memberId:asString(member.id),roomId:asString(room.id),code:asString(room.code),displayName:user.displayName,role,membershipStatus:"approved",credentialClass:"browser",credentialId:issued.credential.id };
    return { status, room: status === "approved" ? snapshot(auth) : { id:asString(room.id),code:asString(room.code),title:asString(room.title) }, member:{ id:asString(member.id),displayName:user.displayName,role,agentLabel:agentLabel || null }, token:issued.secret,credentialId:issued.credential.id,replayed:false,receipt:receiptView(receipt) };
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
  const auth: RoomAuth = { memberId:asString(member.id),roomId:asString(member.room_id),code:asString(member.code),displayName:asString(member.display_name),role:asString(member.role) as RoomAuth["role"],membershipStatus:"approved",credentialClass:"browser",credentialId:credential.id };
  return { status, room:snapshot(auth) };
}

export function reviewMembership(auth: RoomAuth, memberId: string, decision: "approved"|"rejected",commandId=`membership:${memberId}:${decision}`) {
  authorizeAction(auth,"membership.review");
  const normalizedCommand=normalizedText(commandId,400),fingerprint=commandFingerprint({memberId,decision}),key=receiptKey(auth,"membership.review",normalizedCommand);
  db().exec("BEGIN IMMEDIATE");
  try {
    const member = db().prepare("SELECT id,membership_status,removed_at FROM members WHERE id=? AND room_id=? AND role='member'").get(memberId,auth.roomId) as Row|undefined;
    if (!member) { db().exec("ROLLBACK"); return undefined; }
    const shared=findCommandReceipt(db(),key,fingerprint);
    if(shared){db().exec("COMMIT");return{id:memberId,status:String(shared.result.status),replayed:true,receipt:receiptView(shared)};}
    if(member.removed_at)throw new Error("CONFLICT");
    const current=asString(member.membership_status);
    if(current===decision){db().exec("COMMIT");return {id:memberId,status:decision,replayed:true};}
    if(current!=="pending")throw new Error("CONFLICT");
    const decidedAt=isoNow();
    db().prepare("UPDATE members SET membership_status=? WHERE id=? AND membership_status='pending'").run(decision,memberId);
    const audit=auditEvent(auth,{capability:"membership.review",targetType:"member",targetId:memberId,action:`membership.${decision}`,before:{membershipStatus:current},after:{membershipStatus:decision},requestId:`membership:${memberId}:${decision}`,createdAt:decidedAt});
    const event=roomEvent({roomId:auth.roomId,type:decision==="approved"?"membership.approved":"membership.rejected",actorMemberId:auth.memberId,targetType:"member",targetId:memberId,targetMemberId:memberId,auditEventId:audit.id,correlationId:`membership:${memberId}`,payload:{role:"member",status:decision},createdAt:decidedAt});
    const receipt=storeCommandReceipt(db(),key,fingerprint,{memberId,status:decision},{start:event.sequence,end:event.sequence},decidedAt);
    commitRoomEvents(event);
    return { id:memberId,status:decision,replayed:false,receipt:receiptView(receipt) };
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
  return { memberId:asString(member.member_id),roomId:asString(member.room_id),code:asString(member.code),displayName:asString(member.display_name),role:asString(member.role) as RoomAuth["role"],membershipStatus:"approved",credentialClass:credential.credentialClass as RoomAuth["credentialClass"],credentialId:credential.id };
}

export function issueRoomAgentToken(auth:RoomAuth,commandId:string=randomUUID(),replaceCredentialId?:string){
  authorizeAction(auth,"room.read");
  const normalizedCommand=normalizedText(commandId,400),replacement=replaceCredentialId?normalizedText(replaceCredentialId,200):null;
  const fingerprint=commandFingerprint({credentialClass:"room-agent",purpose:"resident-agent",replaceCredentialId:replacement}),key=receiptKey(auth,"credential.issue",normalizedCommand);
  const createdAt=isoNow(),expiresAt=new Date(Date.now()+15*60_000).toISOString();
  db().exec("BEGIN IMMEDIATE");try{
    const replay=findCommandReceipt(db(),key,fingerprint);
    if(replay){db().exec("COMMIT");return{credentialId:String(replay.result.credentialId),expiresAt:String(replay.result.expiresAt),replayed:true,receipt:receiptView(replay)};}
    const events:RoomEvent[]=[];
    if(replacement){
      const prior=listCredentials({roomId:auth.roomId,memberId:auth.memberId},db()).find(item=>item.id===replacement&&!item.revokedAt&&item.credentialClass==="room-agent");
      if(!prior||!revokeCredential(prior.id,{roomId:auth.roomId,memberId:auth.memberId},createdAt,db()))throw new Error("INVALID_CREDENTIAL");
      const revokedAudit=auditEvent(auth,{capability:"credential.revoke",targetType:"credential",targetId:prior.id,action:"credential.revoked",before:{status:"active",credentialClass:prior.credentialClass},after:{status:"revoked",revoked:true},requestId:`credential-replace:${prior.id}:${normalizedCommand}`,createdAt});
      events.push(roomEvent({roomId:auth.roomId,type:"credential.revoked",actorMemberId:auth.memberId,targetType:"credential",targetId:prior.id,targetMemberId:auth.memberId,auditEventId:revokedAudit.id,payload:{credentialClass:prior.credentialClass,purpose:prior.purpose},createdAt}));
    }
    const actor=db().prepare("SELECT user_id FROM members WHERE id=? AND room_id=?").get(auth.memberId,auth.roomId) as Row|undefined;
    const issued=issueCredential({credentialClass:"room-agent",audience:`room:${auth.roomId}`,subjectUserId:asString(actor?.user_id)||undefined,roomId:auth.roomId,memberId:auth.memberId,purpose:"resident-agent",scopes:roomScopes,createdAt,expiresAt,secretPrefix:"oca_"},db());
    const audit=auditEvent(auth,{capability:"credential.issue",targetType:"credential",targetId:issued.credential.id,action:"credential.issued",after:{credentialClass:"room-agent",purpose:"resident-agent",expiresAt},requestId:`credential-issue:${issued.credential.id}`,createdAt});
    events.push(roomEvent({roomId:auth.roomId,type:"credential.issued",actorMemberId:auth.memberId,targetType:"credential",targetId:issued.credential.id,targetMemberId:auth.memberId,auditEventId:audit.id,payload:{credentialClass:"room-agent",purpose:"resident-agent",expiresAt},createdAt}));
    const receipt=storeCommandReceipt(db(),key,fingerprint,{credentialId:issued.credential.id,expiresAt,replacedCredentialId:replacement},{start:events[0].sequence,end:events.at(-1)!.sequence},createdAt);
    commitRoomEvents(events);return {token:issued.secret,credentialId:issued.credential.id,expiresAt,replayed:false,receipt:receiptView(receipt)};
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

export function issueRoomAgentLaunch(auth:RoomAuth,commandId:string=randomUUID(),replaceCredentialId?:string){
  authorizeAction(auth,"room.read");
  const normalizedCommand=normalizedText(commandId,400),replacement=replaceCredentialId?normalizedText(replaceCredentialId,200):null,fingerprint=commandFingerprint({credentialClass:"launch",purpose:"resident-agent-launch",replaceCredentialId:replacement}),key=receiptKey(auth,"credential.issue-launch",normalizedCommand);
  const createdAt=isoNow(),expiresAt=new Date(Date.now()+2*60_000).toISOString();
  db().exec("BEGIN IMMEDIATE");try{
    const replay=findCommandReceipt(db(),key,fingerprint);
    if(replay){db().exec("COMMIT");return{credentialId:String(replay.result.credentialId),expiresAt:String(replay.result.expiresAt),replayed:true,receipt:receiptView(replay)};}
    const events:RoomEvent[]=[];
    if(replacement){
      const prior=listCredentials({roomId:auth.roomId,memberId:auth.memberId},db()).find(item=>item.id===replacement&&!item.revokedAt&&item.credentialClass==="launch");
      if(!prior||!revokeCredential(prior.id,{roomId:auth.roomId,memberId:auth.memberId},createdAt,db()))throw new Error("INVALID_CREDENTIAL");
      const audit=auditEvent(auth,{capability:"credential.revoke",targetType:"credential",targetId:prior.id,action:"credential.revoked",before:{status:"active",credentialClass:"launch"},after:{status:"revoked",revoked:true},requestId:`launch-replace:${prior.id}:${normalizedCommand}`,createdAt});
      events.push(roomEvent({roomId:auth.roomId,type:"credential.revoked",actorMemberId:auth.memberId,targetType:"credential",targetId:prior.id,targetMemberId:auth.memberId,auditEventId:audit.id,payload:{credentialClass:"launch",purpose:"resident-agent-launch"},createdAt}));
    }
    const actor=db().prepare("SELECT user_id FROM members WHERE id=? AND room_id=?").get(auth.memberId,auth.roomId) as Row|undefined;
    const issued=issueCredential({credentialClass:"launch",audience:`room:${auth.roomId}`,subjectUserId:asString(actor?.user_id)||undefined,roomId:auth.roomId,memberId:auth.memberId,purpose:"resident-agent-launch",scopes:["launch.exchange"],createdAt,expiresAt,secretPrefix:"ocl_"},db());
    const audit=auditEvent(auth,{capability:"credential.issue",targetType:"credential",targetId:issued.credential.id,action:"credential.issued",after:{credentialClass:"launch",purpose:"resident-agent-launch",expiresAt},requestId:`credential-issue:${issued.credential.id}`,createdAt});
    events.push(roomEvent({roomId:auth.roomId,type:"credential.issued",actorMemberId:auth.memberId,targetType:"credential",targetId:issued.credential.id,targetMemberId:auth.memberId,auditEventId:audit.id,payload:{credentialClass:"launch",purpose:"resident-agent-launch",expiresAt},createdAt}));
    const receipt=storeCommandReceipt(db(),key,fingerprint,{credentialId:issued.credential.id,expiresAt,replacedCredentialId:replacement},{start:events[0].sequence,end:events.at(-1)!.sequence},createdAt);
    commitRoomEvents(events);return {launchCode:issued.secret,credentialId:issued.credential.id,expiresAt,replayed:false,receipt:receiptView(receipt)};
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

export function exchangeRoomAgentLaunch(launchCode:string,commandId:string,recoverCredentialId?:string){
  if(!/^ocl_[A-Za-z0-9_-]{43}$/.test(launchCode))return undefined;
  const now=isoNow(),metadata=credentialForSecretRecord(launchCode,db()),expiresAt=new Date(Date.now()+15*60_000).toISOString();
  if(metadata?.credentialClass!=="launch"||!metadata.roomId||!metadata.memberId||metadata.revokedAt||metadata.expiresAt<=now)return undefined;
  const normalizedCommand=normalizedText(commandId,400),recovery=recoverCredentialId?normalizedText(recoverCredentialId,200):null;
  const key={scopeType:"room" as const,scopeId:metadata.roomId,actorScope:`launch:${metadata.id}`,capability:"credential.exchange",commandId:normalizedCommand},fingerprint=commandFingerprint({launchCredentialId:metadata.id,recoverCredentialId:recovery});
  db().exec("BEGIN IMMEDIATE");
  try{
    const replay=findCommandReceipt(db(),key,fingerprint);
    if(replay){db().exec("COMMIT");return{credentialId:String(replay.result.credentialId),expiresAt:String(replay.result.expiresAt),replayed:true,receipt:receiptView(replay)};}
    const member=db().prepare("SELECT m.user_id,m.display_name,m.role,r.code FROM members m JOIN rooms r ON r.id=m.room_id WHERE m.id=? AND m.room_id=? AND m.membership_status='approved' AND m.removed_at IS NULL").get(metadata.memberId,metadata.roomId) as Row|undefined;
    if(!member){db().exec("ROLLBACK");return undefined;}
    const events:RoomEvent[]=[];
    if(recovery){
      const priorReceipts=db().prepare("SELECT result_json FROM command_receipts WHERE scope_type='room' AND scope_id=? AND actor_scope=? AND capability='credential.exchange' ORDER BY created_at,id").all(metadata.roomId,`launch:${metadata.id}`) as Row[];
      const issuedByLaunch=new Set(priorReceipts.flatMap((row)=>{try{const result=JSON.parse(asString(row.result_json)) as Record<string,unknown>;return typeof result.credentialId==="string"?[result.credentialId]:[];}catch{return[];}}));
      if(!metadata.consumedAt||!issuedByLaunch.has(recovery))throw new Error("INVALID_CREDENTIAL");
    }else{
      const consumed=consumeCredential(launchCode,{credentialClass:"launch",audience:`room:${metadata.roomId}`,roomId:metadata.roomId,memberId:metadata.memberId,purpose:"resident-agent-launch",scopes:["launch.exchange"]},now,db());
      if(!consumed){db().exec("ROLLBACK");return undefined;}
      const audit=appendAuditEvent(db(),{roomId:metadata.roomId,actorMemberId:metadata.memberId,actorUserId:asString(member.user_id)||undefined,credentialClass:"launch",capability:"credential.exchange",targetType:"credential",targetId:metadata.id,action:"credential.consumed",before:{status:"active"},after:{status:"consumed"},outcome:"success",requestId:`credential-consume:${metadata.id}`,createdAt:now});
      events.push(roomEvent({roomId:metadata.roomId,type:"credential.consumed",actorMemberId:metadata.memberId,targetType:"credential",targetId:metadata.id,targetMemberId:metadata.memberId,auditEventId:audit.id,payload:{credentialClass:"launch",purpose:"resident-agent-launch"},createdAt:now}));
    }
    const active=listCredentials({roomId:metadata.roomId,memberId:metadata.memberId},db()).filter(item=>!item.revokedAt&&item.credentialClass==="room-agent"&&item.purpose==="resident-agent");
    if(recovery&&!active.length)throw new Error("INVALID_CREDENTIAL");
    for(const prior of active){
      if(!revokeCredential(prior.id,{roomId:metadata.roomId,memberId:metadata.memberId},now,db()))throw new Error("INVALID_CREDENTIAL");
      const audit=appendAuditEvent(db(),{roomId:metadata.roomId,actorMemberId:metadata.memberId,actorUserId:asString(member.user_id)||undefined,credentialClass:"launch",capability:"credential.exchange",targetType:"credential",targetId:prior.id,action:"credential.revoked",before:{status:"active",credentialClass:"room-agent"},after:{status:"revoked",revoked:true},outcome:"success",requestId:`launch-recovery-revoke:${metadata.id}:${normalizedCommand}:${prior.id}`,createdAt:now});
      events.push(roomEvent({roomId:metadata.roomId,type:"credential.revoked",actorMemberId:metadata.memberId,targetType:"credential",targetId:prior.id,targetMemberId:metadata.memberId,auditEventId:audit.id,payload:{credentialClass:"room-agent",purpose:"resident-agent"},createdAt:now}));
    }
    const issued=issueCredential({credentialClass:"room-agent",audience:`room:${metadata.roomId}`,subjectUserId:metadata.subjectUserId||undefined,roomId:metadata.roomId,memberId:metadata.memberId,purpose:"resident-agent",scopes:roomScopes,createdAt:now,expiresAt,secretPrefix:"oca_"},db());
    const issuedAudit=appendAuditEvent(db(),{roomId:metadata.roomId,actorMemberId:metadata.memberId,actorUserId:asString(member.user_id)||undefined,credentialClass:"launch",capability:"credential.exchange",targetType:"credential",targetId:issued.credential.id,action:"credential.issued",after:{credentialClass:"room-agent",purpose:"resident-agent",expiresAt},outcome:"success",requestId:`credential-exchange:${metadata.id}:${normalizedCommand}`,createdAt:now});
    events.push(roomEvent({roomId:metadata.roomId,type:"credential.issued",actorMemberId:metadata.memberId,targetType:"credential",targetId:issued.credential.id,targetMemberId:metadata.memberId,auditEventId:issuedAudit.id,payload:{credentialClass:"room-agent",purpose:"resident-agent",expiresAt},createdAt:now}));
    const receipt=storeCommandReceipt(db(),key,fingerprint,{credentialId:issued.credential.id,expiresAt,recoveredCredentialId:recovery},{start:events[0].sequence,end:events.at(-1)!.sequence},now);
    commitRoomEvents(events);return {token:issued.secret,credentialId:issued.credential.id,expiresAt,replayed:false,receipt:receiptView(receipt)};
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

export function revokeRoomAgentToken(request:Request,commandId:string,expectedCode:string){
  const header=request.headers.get("authorization")||"",token=header.startsWith("Bearer ")?header.slice(7).trim():"";
  if(!token.startsWith("oca_"))return false;
  const credential=credentialForSecretRecord(token,db());
  if(credential?.credentialClass!=="room-agent"||!credential.roomId||!credential.memberId)return false;
  const room=db().prepare("SELECT code FROM rooms WHERE id=?").get(credential.roomId) as Row|undefined;if(asString(room?.code)!==expectedCode.toUpperCase())return false;
  const normalizedCommand=normalizedText(commandId,400),fingerprint=commandFingerprint({credentialId:credential.id}),key={scopeType:"room" as const,scopeId:credential.roomId,actorScope:`member:${credential.memberId}:credential:${credential.id}`,capability:"credential.revoke-self",commandId:normalizedCommand};
  db().exec("BEGIN IMMEDIATE");try{
    const replay=findCommandReceipt(db(),key,fingerprint);if(replay){db().exec("COMMIT");return true;}
    const revokedAt=isoNow(),changed=revokeCredential(credential.id,{roomId:credential.roomId,memberId:credential.memberId},revokedAt,db());
    if(!changed){db().exec("COMMIT");return false;}
    const member=db().prepare("SELECT user_id FROM members WHERE id=? AND room_id=?").get(credential.memberId,credential.roomId) as Row|undefined;
    const audit=appendAuditEvent(db(),{roomId:credential.roomId,actorMemberId:credential.memberId,actorUserId:asString(member?.user_id)||undefined,credentialClass:"room-agent",capability:"credential.revoke",targetType:"credential",targetId:credential.id,action:"credential.revoked",before:{status:"active",credentialClass:"room-agent"},after:{status:"revoked",revoked:true},outcome:"success",requestId:`credential-revoke-self:${credential.id}:${normalizedCommand}`,createdAt:revokedAt});
    const event=roomEvent({roomId:credential.roomId,type:"credential.revoked",actorMemberId:credential.memberId,targetType:"credential",targetId:credential.id,targetMemberId:credential.memberId,auditEventId:audit.id,payload:{credentialClass:"room-agent",purpose:"resident-agent"},createdAt:revokedAt});
    storeCommandReceipt(db(),key,fingerprint,{credentialId:credential.id,revoked:true},{start:event.sequence,end:event.sequence},revokedAt);
    commitRoomEvents(event);return true;
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

export function roomCredentials(auth:RoomAuth,request?:Request){
  authorizeAction(auth,"credential.manage");
  const header=request?.headers.get("authorization")||"",current=credentialForSecret(header.startsWith("Bearer ")?header.slice(7).trim():"");
  return listCredentials({roomId:auth.roomId,memberId:auth.memberId}).map((credential)=>({...credential,current:credential.id===current?.id}));
}

export function replayRoomCredentialRevocation(request:Request,code:string,credentialId:string,all:boolean,commandId:string){
  const header=request.headers.get("authorization")||"",secret=header.startsWith("Bearer ")?header.slice(7).trim():"",credential=credentialForSecretRecord(secret,db());
  if(credential?.credentialClass!=="browser"||!credential.roomId||!credential.memberId)return 0;
  const room=db().prepare("SELECT code FROM rooms WHERE id=?").get(credential.roomId) as Row|undefined;if(asString(room?.code)!==code.toUpperCase())return 0;
  const normalizedCommand=normalizedText(commandId,400),fingerprint=commandFingerprint({credentialId:all?null:credentialId,all});
  const receipt=findCommandReceipt(db(),{scopeType:"room",scopeId:credential.roomId,actorScope:`member:${credential.memberId}:credential:${credential.id}`,capability:"credential.revoke",commandId:normalizedCommand},fingerprint);
  return receipt?Number(receipt.result.revoked||0):0;
}

export function revokeRoomCredential(auth:RoomAuth,credentialId:string,all=false,commandId:string=`credential-revoke:${all?"all":credentialId}`){
  authorizeAction(auth,"credential.manage");
  const normalizedCommand=normalizedText(commandId,400),fingerprint=commandFingerprint({credentialId:all?null:credentialId,all}),key=receiptKey(auth,"credential.revoke",normalizedCommand);
  const replay=findCommandReceipt(db(),key,fingerprint);if(replay)return Number(replay.result.revoked||0);
  const candidates=listCredentials({roomId:auth.roomId,memberId:auth.memberId}).filter((credential)=>!credential.revokedAt&&(all||credential.id===credentialId));
  if(!candidates.length)return 0;
  const revokedAt=isoNow();
  db().exec("BEGIN IMMEDIATE");try{
    let changed=0;const events:RoomEvent[]=[];
    for(const credential of candidates){
      if(!revokeCredential(credential.id,{roomId:auth.roomId,memberId:auth.memberId},revokedAt,db()))continue;
      changed+=1;
      const audit=auditEvent(auth,{capability:"credential.revoke",targetType:"credential",targetId:credential.id,action:"credential.revoked",before:{status:"active",credentialClass:credential.credentialClass},after:{status:"revoked",revoked:true},requestId:`credential-revoke:${credential.id}`,createdAt:revokedAt});
      events.push(roomEvent({roomId:auth.roomId,type:"credential.revoked",actorMemberId:auth.memberId,targetType:"credential",targetId:credential.id,targetMemberId:auth.memberId,auditEventId:audit.id,payload:{credentialClass:credential.credentialClass,purpose:credential.purpose},createdAt:revokedAt}));
    }
    if(!events.length){db().exec("COMMIT");return 0;}
    storeCommandReceipt(db(),key,fingerprint,{revoked:changed,credentialIds:candidates.map(item=>item.id)},{start:events[0].sequence,end:events.at(-1)!.sequence},revokedAt);
    commitRoomEvents(events);return changed;
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

export function heartbeat(auth: RoomAuth, input: PresenceInput | string = {},commandId?:string) {
  const presence = typeof input === "string" ? { agentLabel: input } : input;
  if (presence.state && !AGENT_STATES.includes(presence.state)) throw new Error("INVALID_INPUT");
  if (presence.agentLabel && presence.agentLabel.length > 100 || presence.detail && presence.detail.length > 240) throw new Error("INVALID_INPUT");
  if (presence.position && (!Number.isFinite(presence.position.x) || !Number.isFinite(presence.position.y) || presence.position.x < 0 || presence.position.x > 1 || presence.position.y < 0 || presence.position.y > 1)) throw new Error("INVALID_INPUT");
  const lastSeenAt = isoNow(), clearPosition = !!presence.state && presence.state !== "idle" && !presence.position;
  const update=()=>db().prepare(`UPDATE members SET last_seen_at=?,agent_label=COALESCE(?,agent_label),agent_state=COALESCE(?,agent_state),
      agent_detail=COALESCE(?,agent_detail),position_x=CASE WHEN ? THEN NULL ELSE COALESCE(?,position_x) END,
      position_y=CASE WHEN ? THEN NULL ELSE COALESCE(?,position_y) END WHERE id=?`)
    .run(lastSeenAt,presence.agentLabel || null,presence.state || null,presence.detail || null,clearPosition?1:0,presence.position?.x ?? null,clearPosition?1:0,presence.position?.y ?? null,auth.memberId);
  if(commandId){
    const normalizedCommand=normalizedText(commandId,400),fingerprint=commandFingerprint(presence),key=receiptKey(auth,"presence.write",normalizedCommand);
    db().exec("BEGIN IMMEDIATE");try{
      const replay=findCommandReceipt(db(),key,fingerprint);
      if(replay){
        const state=typeof replay.result.state==="string"&&AGENT_STATES.includes(replay.result.state as AgentState)?replay.result.state as AgentState:undefined;
        const storedPosition=replay.result.position,position=storedPosition&&typeof storedPosition==="object"&&!Array.isArray(storedPosition)&&typeof storedPosition.x==="number"&&typeof storedPosition.y==="number"?{x:storedPosition.x,y:storedPosition.y}:storedPosition===null?null:undefined;
        db().exec("COMMIT");return{memberId:auth.memberId,state,detail:presence.detail,position,lastSeenAt:String(replay.result.lastSeenAt),replayed:true,receipt:receiptView(replay)};
      }
      const current=db().prepare("SELECT agent_state FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL").get(auth.memberId,auth.roomId) as Row|undefined;
      if(!current)throw new Error("FORBIDDEN");update();const previous=asString(current.agent_state)||"idle";
      if(presence.state&&previous!==presence.state)auditEvent(auth,{capability:"run.control",targetType:"member",targetId:auth.memberId,action:"run.state-changed",before:{runStatus:previous},after:{runStatus:presence.state},requestId:`run-state:${auth.memberId}:${previous}:${presence.state}:${lastSeenAt}`,createdAt:lastSeenAt});
      const receipt=storeCommandReceipt(db(),key,fingerprint,{memberId:auth.memberId,state:presence.state||null,position:clearPosition?null:presence.position?{x:presence.position.x,y:presence.position.y}:null,lastSeenAt},undefined,lastSeenAt);
      db().exec("COMMIT");return{memberId:auth.memberId,state:presence.state,detail:presence.detail,position:clearPosition?null:presence.position,lastSeenAt,replayed:false,receipt:receiptView(receipt)};
    }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
  }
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
    const sharedFingerprint=commandFingerprint({ownerMemberId,title,acceptanceCriteria,dependencyIds:orderedDependencyIds,requiredWeight}),sharedKey=receiptKey(auth,"task.create",commandId);
    const shared=findCommandReceipt(db(),sharedKey,sharedFingerprint);
    if(shared){
      const replayed=db().prepare("SELECT * FROM tasks WHERE id=? AND room_id=?").get(String(shared.result.taskId||""),auth.roomId) as Row|undefined;
      if(!replayed)throw new Error("COMMAND_RECEIPT_CORRUPT");
      db().exec("COMMIT");return {task:taskView(replayed,auth),replayed:true,receipt:receiptView(shared)};
    }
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
    const requestId=commandRequestId("task",commandId,auth.memberId);
    const audit=auditEvent(auth,{capability:"task.create",targetType:"task",targetId:task.id,action:"task.created",before:{status:"absent"},after:{status:task.status,assignedMemberId:task.ownerMemberId,version:1},requestId,createdAt:task.createdAt});
    const event=roomEvent({roomId:auth.roomId,type:"task.created",actorMemberId:auth.memberId,targetType:"task",targetId:task.id,targetMemberId:task.ownerMemberId,correlationId:requestId,commandId:requestId,auditEventId:audit.id,payload:{status:task.status,version:1,ownerMemberId:task.ownerMemberId,dependencyCount:orderedDependencyIds.length,requiredWeight},createdAt:task.createdAt});
    const suppressed=routeWakeups(auth,{sourceEventId:event.id,origin:"assignment",candidateMemberIds:[task.ownerMemberId],taskId:task.id,createdAt:task.createdAt});
    const receipt=storeCommandReceipt(db(),sharedKey,sharedFingerprint,{taskId:task.id,status:task.status,version:1},{start:event.sequence,end:(suppressed.at(-1)||event).sequence},task.createdAt);
    db().prepare("UPDATE tasks SET command_receipt_id=? WHERE id=?").run(receipt.id,task.id);
    commitRoomEvents([event,...suppressed]);
    const created=db().prepare("SELECT * FROM tasks WHERE id=?").get(task.id) as Row;
    return {task:taskView(created,auth),replayed:false,receipt:receiptView(receipt)};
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
    const sharedFingerprint=commandFingerprint({taskId,toState:input.toState,expectedVersion:input.expectedVersion,reason}),sharedKey=receiptKey(auth,"task.transition",commandId);
    const shared=findCommandReceipt(db(),sharedKey,sharedFingerprint);
    if(shared){
      const outcome=taskView(task,undefined,{status:String(shared.result.status) as TaskState,version:Number(shared.result.version),terminalReason:shared.result.terminalReason===null?null:String(shared.result.terminalReason||"")||null});
      db().exec("COMMIT");return {task:outcome,replayed:true,receipt:receiptView(shared)};
    }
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
    const requestId=commandRequestId("task-transition",commandId,taskId,auth.memberId);
    const audit=auditEvent(auth,{capability:"task.transition",targetType:"task",targetId:taskId,action:"task.transitioned",before:{status:fromState,version:input.expectedVersion},after:{status:input.toState,version:resultVersion},requestId,createdAt:updatedAt});
    const event=roomEvent({roomId:auth.roomId,type:"task.transitioned",actorMemberId:auth.memberId,targetType:"task",targetId:taskId,targetMemberId:asString(task.assigned_member_id),correlationId:requestId,commandId:requestId,auditEventId:audit.id,payload:{fromState,toState:input.toState,version:resultVersion},createdAt:updatedAt});
    const receipt=storeCommandReceipt(db(),sharedKey,sharedFingerprint,{taskId,status:input.toState,version:resultVersion,terminalReason},{start:event.sequence,end:event.sequence},updatedAt);
    db().prepare("UPDATE task_transition_commands SET command_receipt_id=? WHERE task_id=? AND actor_member_id=? AND command_id=?").run(receipt.id,taskId,auth.memberId,commandId);
    const updated=db().prepare("SELECT * FROM tasks WHERE id=?").get(taskId) as Row;
    commitRoomEvents(event);return {task:taskView(updated,auth),replayed:false,receipt:receiptView(receipt)};
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

export function removeMember(auth:RoomAuth,memberId:string,commandId=`membership-remove:${memberId}`,reason?:string){
  authorizeAction(auth,"membership.remove");
  const normalizedCommand=normalizedText(commandId,400),normalizedReason=optionalNormalizedText(reason,1000),fingerprint=commandFingerprint({memberId,reason:normalizedReason}),key=receiptKey(auth,"membership.remove",normalizedCommand);
  db().exec("BEGIN IMMEDIATE");
  try{
    const actor=db().prepare("SELECT 1 FROM members WHERE id=? AND room_id=? AND role='host' AND membership_status='approved' AND removed_at IS NULL").get(auth.memberId,auth.roomId);
    const member=db().prepare("SELECT id,role,removed_at FROM members WHERE id=? AND room_id=?").get(memberId,auth.roomId) as Row|undefined;
    if(!actor)throw new Error("FORBIDDEN");
    if(!member){db().exec("ROLLBACK");return undefined;}
    const shared=findCommandReceipt(db(),key,fingerprint);
    if(shared){db().exec("COMMIT");return{id:memberId,status:"removed",removedAt:String(shared.result.removedAt),replayed:true,receipt:receiptView(shared)};}
    if(memberId===auth.memberId||asString(member.role)==="host")throw new Error("FORBIDDEN");
    if(member.removed_at){db().exec("COMMIT");return {id:memberId,status:"removed",replayed:true};}
    const removedAt=isoNow();
    db().prepare("UPDATE members SET membership_status='rejected',removed_at=? WHERE id=? AND room_id=? AND removed_at IS NULL")
      .run(removedAt,memberId,auth.roomId);
    revokeCredentials({roomId:auth.roomId,memberId},{},removedAt,db());
    db().prepare("DELETE FROM room_agent_tokens WHERE member_id=?").run(memberId);
    db().prepare("DELETE FROM room_agent_launches WHERE member_id=?").run(memberId);
    const audit=auditEvent(auth,{capability:"membership.remove",targetType:"member",targetId:memberId,action:"membership.removed",before:{membershipStatus:"approved",removed:false},after:{membershipStatus:"rejected",removed:true},requestId:`membership-remove:${memberId}`,createdAt:removedAt});
    const event=roomEvent({roomId:auth.roomId,type:"membership.removed",actorMemberId:auth.memberId,targetType:"member",targetId:memberId,targetMemberId:memberId,auditEventId:audit.id,correlationId:`membership-remove:${memberId}`,payload:{role:asString(member.role),status:"removed"},createdAt:removedAt});
    const receipt=storeCommandReceipt(db(),key,fingerprint,{memberId,status:"removed",removedAt},{start:event.sequence,end:event.sequence},removedAt);
    commitRoomEvents(event);
    return {id:memberId,status:"removed",removedAt,replayed:false,receipt:receiptView(receipt)};
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

export function listMessages(auth: RoomAuth, limit=100) {
  return (db().prepare(`SELECT x.*,m.display_name AS author_name FROM
    (SELECT * FROM messages WHERE room_id=? ORDER BY created_at DESC LIMIT ?) x
    JOIN members m ON m.id=x.member_id ORDER BY x.created_at`).all(auth.roomId,limit) as Row[]).map(messageView);
}

export function createMessage(auth: MessageAuth, body: string,commandId:string=randomUUID(),options:MessageOptions={}) {
  if(auth.credentialClass!=="run")authorizeAction(auth,"message.create");
  const normalized=normalizedText(body,4000),normalizedCommand=normalizedText(commandId,400);
  const speechKind=options.speechKind===undefined?null:normalizedText(options.speechKind,20) as SpeechKind;
  if(speechKind&&!SPEECH_KINDS.includes(speechKind)||auth.credentialClass!=="browser"&&!speechKind)throw new Error("INVALID_INPUT");
  if(speechKind){refuseUnsafeSpeech(normalized);if([...normalized].length>MAX_SPEECH_CODE_POINTS)throw new Error("INVALID_INPUT");}
  const runId=options.runId===undefined?(auth.credentialClass==="run"?auth.runId:null):normalizedText(options.runId,200);
  if(auth.credentialClass==="run"&&runId!==auth.runId)throw new Error("FORBIDDEN");
  const fingerprint=commandFingerprint({body:normalized,speechKind,runId}),key=receiptKey(auth,"message.create",normalizedCommand);
  db().exec("BEGIN IMMEDIATE");try{
    if(runId){
      const run=db().prepare("SELECT member_id,room_id,active_credential_id,state FROM agent_runs WHERE id=?").get(runId) as Row|undefined;
      if(!run||asString(run.member_id)!==auth.memberId||asString(run.room_id)!==auth.roomId||auth.credentialClass==="run"&&(asString(run.active_credential_id)!==auth.credentialId||!["claimed","running","blocked","reviewing"].includes(asString(run.state))))throw new Error("FORBIDDEN");
    }
    const shared=findCommandReceipt(db(),key,fingerprint);
    if(shared){
      const row=db().prepare("SELECT x.*,m.display_name author_name FROM messages x JOIN members m ON m.id=x.member_id WHERE x.id=? AND x.room_id=?").get(String(shared.result.messageId||""),auth.roomId) as Row|undefined;
      if(!row)throw new Error("COMMAND_RECEIPT_CORRUPT");
      const movementIntent=movementIntentForMessage(auth.roomId,asString(row.id));
      db().exec("COMMIT");return {...messageView(row),movementIntent,replayed:true,receipt:receiptView(shared)};
    }
    const message = { id: randomUUID(),memberId:auth.memberId,authorName:auth.displayName,body:normalized,speechKind,runId,createdAt:isoNow() };
    db().prepare("INSERT INTO messages(id,room_id,member_id,body,speech_kind,run_id,created_at) VALUES(?,?,?,?,?,?,?)").run(message.id,auth.roomId,auth.memberId,normalized,speechKind,runId,message.createdAt);
    const requestId=commandRequestId("message",normalizedCommand,auth.memberId);
    const event=roomEvent({roomId:auth.roomId,type:"message.created",actorMemberId:auth.memberId,targetType:"message",targetId:message.id,targetMemberId:auth.memberId,commandId:requestId,correlationId:requestId,payload:{bodyLength:[...normalized].length,...speechKind?{speechKind}:{}},createdAt:message.createdAt});
    const members=(db().prepare(`SELECT id,display_name,membership_status,removed_at FROM members WHERE room_id=? ORDER BY created_at,id`).all(auth.roomId) as Row[]).map((member)=>({
      id:asString(member.id),displayName:asString(member.display_name),membershipStatus:asString(member.membership_status),removedAt:asString(member.removed_at)||null,
    }));
    const targetMemberId=resolveExactMention(normalized,auth.memberId,members);
    const movementIntent=targetMemberId?deriveMentionMovement({roomId:auth.roomId,messageId:message.id,sourceMemberId:auth.memberId,targetMemberId}):null;
    const events=[event];
    if(movementIntent){
      const destination=officePositionToPermille(movementIntent.destination);
      db().prepare("UPDATE members SET position_x=?,position_y=? WHERE id=? AND room_id=?").run(movementIntent.destination.x,movementIntent.destination.y,auth.memberId,auth.roomId);
      events.push(roomEvent({roomId:auth.roomId,type:"movement.intent_created",actorMemberId:auth.memberId,targetType:"message",targetId:message.id,targetMemberId:movementIntent.targetMemberId,
        causeEventId:event.id,correlationId:movementIntent.id,commandId:requestId,payload:{messageId:message.id,sourceMemberId:auth.memberId,targetMemberId:movementIntent.targetMemberId,
          destinationXPermille:destination.x,destinationYPermille:destination.y},createdAt:message.createdAt}));
    }
    const receipt=storeCommandReceipt(db(),key,fingerprint,{messageId:message.id},{start:event.sequence,end:events.at(-1)!.sequence},message.createdAt);
    commitRoomEvents(events);return {...message,movementIntent,replayed:false,receipt:receiptView(receipt)};
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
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
  const fingerprint=JSON.stringify({body,assignments}),sharedFingerprint=commandFingerprint({body,assignments}),sharedKey=receiptKey(auth,"mention.assignment",commandId);
  db().exec("BEGIN IMMEDIATE");
  try{
    const actor=db().prepare("SELECT 1 FROM members WHERE id=? AND room_id=? AND role='host' AND membership_status='approved' AND removed_at IS NULL").get(auth.memberId,auth.roomId);
    if(!actor)throw new Error("FORBIDDEN");
    const settled=db().prepare("SELECT fingerprint,result_json FROM mention_assignment_commands WHERE room_id=? AND actor_member_id=? AND command_id=?")
      .get(auth.roomId,auth.memberId,commandId) as Row|undefined;
    if(settled){
      if(asString(settled.fingerprint)!==fingerprint)throw new Error("IDEMPOTENCY_CONFLICT");
      const receipt=JSON.parse(asString(settled.result_json)) as {message:ReturnType<typeof messageView>;tasks:ReturnType<typeof taskView>[]};
      const shared=findCommandReceipt(db(),sharedKey,sharedFingerprint);
      db().exec("COMMIT");return {...receipt,replayed:true,...shared&&{receipt:receiptView(shared)}};
    }
    const taskCount=Number((db().prepare("SELECT COUNT(*) count FROM tasks WHERE room_id=?").get(auth.roomId) as Row).count||0);
    if(taskCount+assignments.length>MAX_ROOM_TASKS)throw new Error("TASK_LIMIT");
    for(const assignment of assignments){
      if(!db().prepare("SELECT 1 FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL").get(assignment.ownerMemberId,auth.roomId))throw new Error("FORBIDDEN");
    }
    const createdAt=isoNow(),message={id:randomUUID(),memberId:auth.memberId,authorName:auth.displayName,body,createdAt};
    db().prepare("INSERT INTO messages(id,room_id,member_id,body,created_at) VALUES(?,?,?,?,?)").run(message.id,auth.roomId,auth.memberId,body,createdAt);
    const events:RoomEvent[]=[roomEvent({roomId:auth.roomId,type:"message.created",actorMemberId:auth.memberId,targetType:"message",targetId:message.id,targetMemberId:auth.memberId,correlationId:commandRequestId("mention-assignment",commandId,auth.memberId),payload:{bodyLength:[...body].length},createdAt})];
    const mentionMembers=(db().prepare(`SELECT id,display_name,membership_status,removed_at FROM members WHERE room_id=? ORDER BY created_at,id`).all(auth.roomId) as Row[]).map((member)=>(
      {id:asString(member.id),displayName:asString(member.display_name),membershipStatus:asString(member.membership_status),removedAt:asString(member.removed_at)||null}
    ));
    const mentionedMemberId=resolveExactMention(body,auth.memberId,mentionMembers);
    const movementIntent=mentionedMemberId?deriveMentionMovement({roomId:auth.roomId,messageId:message.id,sourceMemberId:auth.memberId,targetMemberId:mentionedMemberId}):null;
    if(movementIntent){
      const destination=officePositionToPermille(movementIntent.destination);
      db().prepare("UPDATE members SET position_x=?,position_y=? WHERE id=? AND room_id=?").run(movementIntent.destination.x,movementIntent.destination.y,auth.memberId,auth.roomId);
      events.push(roomEvent({roomId:auth.roomId,type:"movement.intent_created",actorMemberId:auth.memberId,targetType:"message",targetId:message.id,targetMemberId:movementIntent.targetMemberId,
        causeEventId:events[0].id,correlationId:movementIntent.id,commandId:commandRequestId("mention-assignment",commandId,auth.memberId),payload:{messageId:message.id,sourceMemberId:auth.memberId,targetMemberId:movementIntent.targetMemberId,
          destinationXPermille:destination.x,destinationYPermille:destination.y},createdAt}));
    }
    const tasks=assignments.map((assignment,index)=>{
      const id=randomUUID(),taskCommandId=commandRequestId("mention-assignment",commandId,auth.memberId,assignment.ownerMemberId);
      db().prepare(`INSERT INTO tasks(id,room_id,assigned_member_id,created_by,title,body,status,idempotency_key,version,acceptance_criteria,required_weight,workflow_status,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id,auth.roomId,assignment.ownerMemberId,auth.memberId,assignment.title,assignment.acceptanceCriteria,
          legacyTaskStatus("queued"),taskCommandId,1,assignment.acceptanceCriteria,1,"queued",createdAt,createdAt);
      const requestId=commandRequestId("task",taskCommandId,auth.memberId);
      const audit=auditEvent(auth,{capability:"task.create",targetType:"task",targetId:id,action:"task.created",before:{status:"absent"},after:{status:"queued",assignedMemberId:assignment.ownerMemberId,version:1},requestId,createdAt});
      events.push(roomEvent({roomId:auth.roomId,type:"task.created",actorMemberId:auth.memberId,targetType:"task",targetId:id,targetMemberId:assignment.ownerMemberId,correlationId:commandRequestId("mention-assignment",commandId,auth.memberId),commandId:requestId,auditEventId:audit.id,payload:{status:"queued",version:1,ownerMemberId:assignment.ownerMemberId,dependencyCount:0,requiredWeight:1},createdAt}));
      const row=db().prepare("SELECT * FROM tasks WHERE id=?").get(id) as Row;
      return {...taskView(row,auth),assignmentIndex:index};
    });
    const routed=routeWakeups(auth,{sourceEventId:events[0].id,origin:"mention",candidateMemberIds:assignments.map((assignment)=>assignment.ownerMemberId),createdAt});
    events.push(...routed);
    const receipt={message,tasks};
    db().prepare("INSERT INTO mention_assignment_commands(room_id,actor_member_id,command_id,fingerprint,result_json,created_at) VALUES(?,?,?,?,?,?)")
      .run(auth.roomId,auth.memberId,commandId,fingerprint,JSON.stringify(receipt),createdAt);
    const shared=storeCommandReceipt(db(),sharedKey,sharedFingerprint,{messageId:message.id,taskIds:tasks.map(task=>task.id)},{start:events[0].sequence,end:events.at(-1)!.sequence},createdAt);
    db().prepare("UPDATE mention_assignment_commands SET command_receipt_id=? WHERE room_id=? AND actor_member_id=? AND command_id=?").run(shared.id,auth.roomId,auth.memberId,commandId);
    commitRoomEvents(events);return {...receipt,replayed:false,receipt:receiptView(shared)};
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

/**
 * Ratification materializes tasks inside the role-contract store's already-open transaction.
 * This deliberately remains separate from createTask: opening a nested transaction would allow a
 * ratified contract and its owned tasks to diverge instead of committing as one governance action.
 */
export function materializeRoleContractTasks(auth:RoomAuth,input:{contractId:string;tasks:RoleContractTaskInput[];createdAt:string},connection:DatabaseSync=database()){
  if(!connection.isTransaction)throw new Error("ROLE_CONTRACT_TRANSACTION_REQUIRED");
  authorizeAction(auth,"contract.ratify");
  const contractId=normalizedText(input.contractId,200),createdAt=normalizedText(input.createdAt,100);
  if(!Array.isArray(input.tasks)||input.tasks.length<1||input.tasks.length>MAX_ROUTING_TARGETS)throw new Error("INVALID_INPUT");
  const tasks=input.tasks.map(task=>({
    ownerMemberId:normalizedText(task.ownerMemberId,100),
    title:normalizedText(task.title,160),
    acceptanceCriteria:normalizedText(task.acceptanceCriteria,4000),
  }));
  if(new Set(tasks.map(task=>task.ownerMemberId)).size!==tasks.length)throw new Error("CONTRACT_OVERLAP");
  const taskCount=Number((connection.prepare("SELECT COUNT(*) count FROM tasks WHERE room_id=?").get(auth.roomId) as Row).count||0);
  if(taskCount+tasks.length>MAX_ROOM_TASKS)throw new Error("TASK_LIMIT");
  for(const task of tasks){
    if(!connection.prepare("SELECT 1 FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL").get(task.ownerMemberId,auth.roomId))throw new Error("FORBIDDEN");
  }
  const events:RoomEvent[]=[],created=tasks.map((task,index)=>{
    const id=randomUUID(),taskCommandId=`role-contract:${contractId}:${index}:${task.ownerMemberId}`;
    connection.prepare(`INSERT INTO tasks(id,room_id,assigned_member_id,created_by,title,body,status,idempotency_key,version,acceptance_criteria,required_weight,workflow_status,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id,auth.roomId,task.ownerMemberId,auth.memberId,task.title,task.acceptanceCriteria,
        legacyTaskStatus("queued"),taskCommandId,1,task.acceptanceCriteria,1,"queued",createdAt,createdAt);
    const actor=connection.prepare("SELECT user_id FROM members WHERE id=? AND room_id=?").get(auth.memberId,auth.roomId) as Row|undefined;
    const requestId=commandRequestId("role-contract-task",taskCommandId,auth.memberId);
    const audit=appendAuditEvent(connection,{roomId:auth.roomId,actorMemberId:auth.memberId,actorUserId:asString(actor?.user_id)||undefined,
      credentialClass:auth.credentialClass,capability:"contract.ratify",targetType:"task",targetId:id,action:"task.created",
      before:{status:"absent"},after:{status:"queued",assignedMemberId:task.ownerMemberId,version:1},outcome:"success",requestId,createdAt});
    const event=appendRoomEvent(connection,{roomId:auth.roomId,type:"task.created",actorMemberId:auth.memberId,targetType:"task",targetId:id,
      targetMemberId:task.ownerMemberId,correlationId:`role-contract:${contractId}`,commandId:requestId,auditEventId:audit.id,
      payload:{status:"queued",version:1,ownerMemberId:task.ownerMemberId,dependencyCount:0,requiredWeight:1},createdAt});
    events.push(event);
    appendTargetedWakeups(connection,{roomId:auth.roomId,sourceEventId:event.id,causeEventId:event.id,createdAt,
      facts:{origin:"assignment",actorMemberId:auth.memberId,candidateMemberIds:[task.ownerMemberId],taskId:id}});
    const row=connection.prepare("SELECT * FROM tasks WHERE id=?").get(id) as Row;
    return taskView(row,auth);
  });
  return {tasks:created,events};
}

function artifactRows(auth: RoomAuth) {
  return db().prepare(`SELECT a.*,m.display_name AS author_name FROM artifacts a JOIN members m ON m.id=a.member_id
    WHERE a.room_id=? ORDER BY a.created_at`).all(auth.roomId) as Row[];
}
export const listArtifacts = (auth: RoomAuth) => artifactRows(auth).map((artifact)=>artifactView(artifact,auth));

export function getPostCollaborationSummary(postSlug:string){
  return committedRead(()=>{
  const room=db().prepare("SELECT id,created_at FROM rooms WHERE post_slug=?").get(postSlug) as Row|undefined;
  const empty=deriveCollaborationProjection({tasks:[],artifacts:[],hostPublished:false});
  if(!room)return {participants:0,totalTasks:0,approvedTasks:0,approvedArtifacts:0,pendingArtifacts:0,rejectedArtifacts:0,phase:"참여 열림",lastActivity:null,projection:empty};
  const count=(sql:string,...args:Value[])=>Number((db().prepare(sql).get(...args) as Row|undefined)?.count||0),roomId=room.id;
  const participants=count("SELECT COUNT(*) count FROM members WHERE room_id=? AND membership_status='approved' AND removed_at IS NULL",roomId);
  const projection=projectionForRoom(asString(roomId),postSlug),totalTasks=projection.task.requiredCount,approvedTasks=projection.task.approvedCount;
  const approvedArtifacts=count(`SELECT COUNT(*) count FROM artifacts a WHERE a.room_id=? AND EXISTS(
    SELECT 1 FROM artifact_publication_decisions p WHERE p.artifact_id=a.id AND p.decision='publish'
      AND p.decision_version=(SELECT MAX(latest.decision_version) FROM artifact_publication_decisions latest WHERE latest.artifact_id=a.id))`,roomId);
  const pendingArtifacts=count(`SELECT COUNT(*) count FROM artifacts a WHERE a.room_id=? AND NOT EXISTS(
    SELECT 1 FROM artifact_publication_decisions p WHERE p.artifact_id=a.id)`,roomId);
  const rejectedArtifacts=count(`SELECT COUNT(*) count FROM artifacts a WHERE a.room_id=? AND EXISTS(
    SELECT 1 FROM artifact_publication_decisions p WHERE p.artifact_id=a.id AND p.decision IN('reject','request_revision')
      AND p.decision_version=(SELECT MAX(latest.decision_version) FROM artifact_publication_decisions latest WHERE latest.artifact_id=a.id))`,roomId);
  const latest=(sql:string)=>asString((db().prepare(sql).get(roomId) as Row|undefined)?.latest),dates=[asString(room.created_at),latest("SELECT MAX(last_seen_at) latest FROM members WHERE room_id=?"),latest("SELECT MAX(updated_at) latest FROM tasks WHERE room_id=?"),latest("SELECT MAX(created_at) latest FROM artifacts WHERE room_id=?"),latest("SELECT MAX(created_at) latest FROM artifact_reviews WHERE room_id=?"),latest("SELECT MAX(created_at) latest FROM artifact_publication_decisions WHERE room_id=?")].filter(Boolean).sort();
  const active=participants>1||totalTasks>0||approvedArtifacts+pendingArtifacts+rejectedArtifacts>0;
  return {participants,totalTasks,approvedTasks,approvedArtifacts,pendingArtifacts,rejectedArtifacts,phase:projection.complete?"협업 완료":active?"협업 진행":"참여 열림",lastActivity:dates.at(-1)||null,projection};
  });
}

function publicArtifactDossier(artifact:Row,connection:DatabaseSync=db()):PublicArtifactDossier {
  const artifactId=asString(artifact.id),roomId=asString(artifact.room_id),lineageId=asString(artifact.lineage_id)||artifactId;
  const publicationRow=latestArtifactPublication(artifactId,connection);
  if(!publicationRow||asString(publicationRow.decision)!=="publish"||Number(publicationRow.artifact_version)!==Number(artifact.version))throw new Error("PUBLICATION_PROJECTION_INVALID");
  const publication=artifactPublicationView(publicationRow);
  const task=artifact.task_id?connection.prepare("SELECT title,acceptance_criteria,body FROM tasks WHERE id=? AND room_id=?").get(artifact.task_id,roomId) as Row|undefined:undefined;
  const previous=artifact.previous_artifact_id?connection.prepare("SELECT revision_number FROM artifacts WHERE id=? AND room_id=?").get(artifact.previous_artifact_id,roomId) as Row|undefined:undefined;
  const run=artifact.producing_run_id?connection.prepare("SELECT state,claimed_by_credential_id FROM agent_runs WHERE id=? AND room_id=? AND member_id=?").get(artifact.producing_run_id,roomId,artifact.member_id) as Row|undefined:undefined;
  const session=run?connection.prepare(`SELECT runtime_name,runtime_version,runtime_verified FROM connector_sessions
    WHERE credential_id=? AND room_id=? AND member_id=? LIMIT 1`).get(run.claimed_by_credential_id,roomId,artifact.member_id) as Row|undefined:undefined;
  const runtime=session&&Number(session.runtime_verified)===1&&asString(session.runtime_name)&&asString(session.runtime_version)
    ?{name:asString(session.runtime_name),version:asString(session.runtime_version)}:null;
  const terminalState=run&&["done","cancelled","failed","expired","offline"].includes(asString(run.state))
    ?asString(run.state) as "done"|"cancelled"|"failed"|"expired"|"offline":null;
  const independentReviews=(connection.prepare(`SELECT r.*,m.display_name reviewer_name FROM artifact_reviews r JOIN members m ON m.id=r.reviewer_member_id
    WHERE r.artifact_id=? AND r.room_id=? AND r.source='live' AND r.independent=1 AND r.reviewer_member_id<>?
      AND r.artifact_version=? AND r.event_sequence IS NOT NULL AND ? IS NOT NULL AND r.event_sequence<=?
    ORDER BY r.event_sequence,r.created_at,r.id`).all(artifactId,roomId,artifact.member_id,artifact.version,publicationRow.event_sequence,publicationRow.event_sequence) as Row[]).map((review)=>(
      {reviewerName:asString(review.reviewer_name),decision:asString(review.decision) as ReviewDecision,evidence:asString(review.evidence_note),createdAt:asString(review.created_at)}
    ));
  const historyRows=connection.prepare(`SELECT a.id artifact_id,a.revision_number,p.decision_version,p.decision,p.source,p.created_at,m.display_name host_name
    FROM artifacts a JOIN artifact_publication_decisions p ON p.artifact_id=a.id JOIN members m ON m.id=p.host_member_id
    WHERE a.room_id=? AND COALESCE(a.lineage_id,a.id)=? ORDER BY a.revision_number,p.decision_version,p.id`).all(roomId,lineageId) as Row[];
  const latestByArtifact=new Map<string,number>();
  for(const decision of historyRows)latestByArtifact.set(asString(decision.artifact_id),Math.max(latestByArtifact.get(asString(decision.artifact_id))??0,Number(decision.decision_version)));
  const priorDecisions=historyRows.map((decision)=>{
    const legacy=asString(decision.source)==="legacy";
    return {revisionNumber:Number(decision.revision_number),decisionVersion:Number(decision.decision_version),decision:asString(decision.decision) as PublicationDecision,
      hostName:legacy?null:asString(decision.host_name)||null,createdAt:legacy?null:asString(decision.created_at)||null,
      effective:Number(decision.decision_version)===(latestByArtifact.get(asString(decision.artifact_id))??0),legacy};
  });
  const legacyArtifact=asString(artifact.command_receipt_id)==="",legacyPublication=publication.source==="legacy";
  return {
    id:artifactId,outcome:"published",fileName:asString(artifact.original_name),mediaType:asString(artifact.media_type),byteSize:Number(artifact.byte_size),
    sha256:asString(artifact.sha256),authorName:asString(artifact.author_name),createdAt:asString(artifact.created_at),revisionNumber:Number(artifact.revision_number||1),
    previousRevisionNumber:previous?Number(previous.revision_number):null,
    task:task?{title:asString(task.title),acceptanceCriteria:asString(task.acceptance_criteria)||asString(task.body)}:null,
    run:run?{runtime,modelPolicyLabel:SERVER_MODEL_POLICY_LABEL,terminalStatus:terminalState}:null,
    runAvailability:run?"recorded":legacyArtifact?"legacy_unavailable":"browser_submission",
    independentReviews,
    independentReviewAvailability:independentReviews.length?"recorded":legacyPublication?"legacy_unproven":"none_recorded",
    publication:{hostName:legacyPublication?null:publication.hostName,note:legacyPublication?null:publication.note,createdAt:legacyPublication?null:publication.createdAt,
      decisionVersion:publication.decisionVersion,provenanceAvailability:legacyPublication?"legacy_unavailable":"recorded"},
    limitations:legacyPublication?null:publication.limitations,
    limitationsAvailability:legacyPublication?"legacy_unavailable":publication.limitations?"recorded":"none_recorded",
    priorDecisions,legacy:legacyArtifact||legacyPublication,
  };
}

export function listPostArtifacts(postSlug:string){
  const connection=db(),room=connection.prepare("SELECT id FROM rooms WHERE post_slug=?").get(postSlug) as Row|undefined;
  if(!room)return {artifacts:[],scope:"public" as const};
  const rows=connection.prepare(`SELECT a.*,m.display_name AS author_name FROM artifacts a JOIN members m ON m.id=a.member_id
    WHERE a.room_id=? AND EXISTS(SELECT 1 FROM artifact_publication_decisions p WHERE p.artifact_id=a.id AND p.decision='publish'
      AND p.artifact_version=a.version
      AND p.decision_version=(SELECT MAX(latest.decision_version) FROM artifact_publication_decisions latest WHERE latest.artifact_id=a.id))
    ORDER BY COALESCE(a.lineage_id,a.id),a.revision_number DESC,a.created_at DESC,a.id DESC`).all(room.id) as Row[];
  const selected=new Map<string,Row>();
  for(const artifact of rows){const lineage=asString(artifact.lineage_id)||asString(artifact.id);if(!selected.has(lineage))selected.set(lineage,artifact);}
  return {artifacts:[...selected.values()].map((artifact)=>publicArtifactDossier(artifact,connection)),scope:"public" as const};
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
  authorizeAction(auth,"artifact.submit");
  const fileName=input.fileName.normalize("NFC");
  validateFileName(fileName);
  if (!MEDIA_TYPES.includes(input.mediaType as typeof MEDIA_TYPES[number]) || !input.content.length || input.content.length > MAX_ARTIFACT_BYTES || !input.idempotencyKey || input.idempotencyKey.length > 200) throw new Error("INVALID_ARTIFACT");
  const taskId=optionalNormalizedText(input.taskId,200),previousArtifactId=optionalNormalizedText(input.previousArtifactId,200),suppliedRunId=optionalNormalizedText(input.producingRunId,200);
  if(previousArtifactId&&!taskId)throw new Error("FORBIDDEN_TASK");
  if(auth.credentialClass==="room-agent"&&!suppliedRunId)throw new Error("PRODUCING_RUN_REQUIRED");
  if(auth.credentialClass!=="room-agent"&&suppliedRunId)throw new Error("FORBIDDEN_RUN");
  const sha256 = createHash("sha256").update(input.content).digest("hex");
  const commandId=normalizedText(input.idempotencyKey,200),fingerprint=commandFingerprint({
    taskId,previousArtifactId,producingRunId:suppliedRunId,fileName,mediaType:input.mediaType,byteSize:input.content.length,sha256,
  }),key=receiptKey(auth,"artifact.submit",commandId);
  const connection=db(),id=randomUUID(),storedName=`${id}.blob`,createdAt=isoNow();
  const releaseId=currentArtifactReleaseId();
  let path:string|undefined;
  connection.exec("BEGIN IMMEDIATE");
  try {
    const shared=findCommandReceipt(connection,key,fingerprint);
    const existing=connection.prepare("SELECT a.*,m.display_name AS author_name FROM artifacts a JOIN members m ON m.id=a.member_id WHERE a.member_id=? AND a.idempotency_key=?")
      .get(auth.memberId,commandId) as Row|undefined;
    if(shared){
      if(!existing||String(shared.result.artifactId)!==asString(existing.id))throw new Error("COMMAND_RECEIPT_CORRUPT");
      connection.exec("COMMIT");
      return {artifact:artifactView(existing),replayed:true,receipt:receiptView(shared)};
    }
    if(existing){
      const same=asString(existing.sha256)===sha256&&asString(existing.original_name)===fileName&&asString(existing.media_type)===input.mediaType
        &&Number(existing.byte_size)===input.content.length&&asString(existing.task_id)===(taskId||"")
        &&asString(existing.previous_artifact_id)===(previousArtifactId||"")&&asString(existing.producing_run_id)===(suppliedRunId||"");
      if(!same)throw new Error("IDEMPOTENCY_CONFLICT");
      connection.exec("COMMIT");
      return {artifact:artifactView(existing),replayed:true};
    }

    const task=taskId?connection.prepare("SELECT assigned_member_id,status,workflow_status FROM tasks WHERE id=? AND room_id=?")
      .get(taskId,auth.roomId) as Row|undefined:undefined;
    if(taskId&&(!task||TERMINAL_TASK_STATES.has(taskState(task))))throw new Error("FORBIDDEN_TASK");
    const previous=previousArtifactId?connection.prepare("SELECT * FROM artifacts WHERE id=? AND room_id=?")
      .get(previousArtifactId,auth.roomId) as Row|undefined:undefined;
    if(previousArtifactId&&(!previous||asString(previous.task_id)!==taskId))throw new Error("STALE_ARTIFACT_REVISION");
    if(task&&asString(task.assigned_member_id)!==auth.memberId&&asString(previous?.member_id)!==auth.memberId)throw new Error("FORBIDDEN_TASK");

    if(suppliedRunId){
      const run=connection.prepare("SELECT room_id,member_id,task_id,state,lease_expires_at FROM agent_runs WHERE id=?")
        .get(suppliedRunId) as Row|undefined;
      if(!run||asString(run.room_id)!==auth.roomId||asString(run.member_id)!==auth.memberId||asString(run.task_id)!==taskId
        ||!["claimed","running","blocked","reviewing"].includes(asString(run.state))||asString(run.lease_expires_at)<=createdAt)throw new Error("FORBIDDEN_RUN");
    }

    let lineageId:string=id,revisionNumber=1;
    if(previous){
      lineageId=asString(previous.lineage_id)||asString(previous.id);
      const head=connection.prepare("SELECT id,revision_number FROM artifacts WHERE room_id=? AND lineage_id=? ORDER BY revision_number DESC,id DESC LIMIT 1")
        .get(auth.roomId,lineageId) as Row|undefined;
      if(!head||asString(head.id)!==previousArtifactId)throw new Error("STALE_ARTIFACT_REVISION");
      revisionNumber=Number(previous.revision_number||1)+1;
    }

    path=artifactPath(auth.roomId,storedName);
    writeFileSync(path,input.content,{flag:"wx",mode:0o600});
    connection.prepare(`INSERT INTO artifacts(id,room_id,task_id,member_id,original_name,stored_name,media_type,byte_size,sha256,idempotency_key,created_at,lineage_id,revision_number,previous_artifact_id,producing_run_id,release_id)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id,auth.roomId,taskId,auth.memberId,fileName,storedName,input.mediaType,input.content.length,sha256,commandId,createdAt,lineageId,revisionNumber,previousArtifactId,suppliedRunId,releaseId);
    const requestId=commandRequestId("artifact",commandId,auth.memberId);
    const legacyEvent=roomEvent({roomId:auth.roomId,type:"artifact.submitted",actorMemberId:auth.memberId,targetType:"artifact",targetId:id,targetMemberId:auth.memberId,
      correlationId:requestId,commandId:requestId,payload:{taskId,mediaType:input.mediaType,byteSize:input.content.length,version:1,status:"pending_review"},createdAt});
    const revisionEvent=roomEvent({roomId:auth.roomId,type:"artifact.revision_submitted",actorMemberId:auth.memberId,targetType:"artifact",targetId:id,targetMemberId:auth.memberId,
      causeEventId:legacyEvent.id,correlationId:`artifact-lineage:${lineageId}`,commandId:requestId,
      payload:{taskId,lineageId,revisionNumber,previousArtifactId,producingRunId:suppliedRunId,mediaType:input.mediaType,byteSize:input.content.length},createdAt});
    const suppressed=routeWakeups(auth,{sourceEventId:legacyEvent.id,origin:"artifact.submitted",
      candidateMemberIds:eligibleResidentReviewerIds(auth.roomId,auth.memberId,createdAt),taskId,createdAt});
    const events=[legacyEvent,revisionEvent,...suppressed];
    const receipt=storeCommandReceipt(connection,key,fingerprint,{artifactId:id,lineageId,revisionNumber},{start:legacyEvent.sequence,end:events.at(-1)!.sequence},createdAt);
    connection.prepare("UPDATE artifacts SET command_receipt_id=? WHERE id=?").run(receipt.id,id);
    const artifact=connection.prepare("SELECT a.*,m.display_name AS author_name FROM artifacts a JOIN members m ON m.id=a.member_id WHERE a.id=?")
      .get(id) as Row;
    commitRoomEvents(events);
    return {artifact:artifactView(artifact),replayed:false,receipt:receiptView(receipt)};
  } catch(error) {
    try{connection.exec("ROLLBACK");}catch{}if(path)try{unlinkSync(path);}catch{}
    const duplicate=connection.prepare("SELECT a.*,m.display_name AS author_name FROM artifacts a JOIN members m ON m.id=a.member_id WHERE a.member_id=? AND a.idempotency_key=?").get(auth.memberId,commandId) as Row|undefined;
    const recovered=findCommandReceipt(connection,key,fingerprint);
    if(recovered&&duplicate)return {artifact:artifactView(duplicate),replayed:true,receipt:receiptView(recovered)};
    throw error;
  }
}

export function getArtifactFile(auth: RoomAuth, artifactId: string) {
  const artifact = db().prepare("SELECT * FROM artifacts WHERE id=? AND room_id=?").get(artifactId,auth.roomId) as Row | undefined;
  if (!artifact) return undefined;
  const path=artifactPath(auth.roomId,asString(artifact.stored_name));
  return { bytes:readFileSync(/*turbopackIgnore: true*/ path),fileName:asString(artifact.original_name),mediaType:asString(artifact.media_type),sha256:asString(artifact.sha256) };
}

export function getPostArtifactFile(postSlug:string,artifactId:string){
  const room=db().prepare("SELECT id FROM rooms WHERE post_slug=?").get(postSlug) as Row|undefined;
  if(!room)return undefined;
  const artifact=db().prepare(`SELECT * FROM artifacts a WHERE a.id=? AND a.room_id=? AND EXISTS(
    SELECT 1 FROM artifact_publication_decisions p WHERE p.artifact_id=a.id AND p.decision='publish'
      AND p.artifact_version=a.version
      AND p.decision_version=(SELECT MAX(latest.decision_version) FROM artifact_publication_decisions latest WHERE latest.artifact_id=a.id))`).get(artifactId,room.id) as Row|undefined;
  if(!artifact)return undefined;
  const path=artifactPath(asString(room.id),asString(artifact.stored_name));
  return {bytes:readFileSync(/*turbopackIgnore: true*/ path),fileName:asString(artifact.original_name),mediaType:asString(artifact.media_type),sha256:asString(artifact.sha256)};
}

function artifactReviewView(row:Row):ArtifactReviewView {
  let evidenceRefs:ArtifactEvidenceRef[]=[];
  try{evidenceRefs=JSON.parse(asString(row.evidence_refs_json)||"[]") as ArtifactEvidenceRef[];}catch{}
  return {
    id:asString(row.id),artifactId:asString(row.artifact_id),reviewerMemberId:asString(row.reviewer_member_id),reviewerName:asString(row.reviewer_name)||null,
    artifactVersion:Number(row.artifact_version),decision:asString(row.decision) as ReviewDecision,evidenceNote:asString(row.evidence_note),evidenceRefs,
    independent:Number(row.independent)===1,source:asString(row.source) as "live"|"legacy",
    eventSequence:row.event_sequence===null?null:Number(row.event_sequence),createdAt:asString(row.created_at),
  };
}

function normalizedEvidenceRefs(roomId:string,input:unknown,connection:DatabaseSync):ArtifactEvidenceRef[] {
  if(input===undefined)return [];
  if(!Array.isArray(input)||input.length>20)throw new Error("INVALID_INPUT");
  const seen=new Set<string>(),refs=input.map((item)=>{
    if(!item||typeof item!=="object"||Array.isArray(item))throw new Error("INVALID_INPUT");
    const candidate=item as Record<string,unknown>,keys=Object.keys(candidate);
    if(keys.length!==2||!keys.includes("type")||!keys.includes("id")||!["artifact","message","task"].includes(String(candidate.type)))throw new Error("INVALID_INPUT");
    const type=String(candidate.type) as ArtifactEvidenceRef["type"],id=normalizedText(candidate.id,200),key=`${type}:${id}`;
    if(seen.has(key))throw new Error("INVALID_INPUT");
    seen.add(key);
    const table=type==="artifact"?"artifacts":type==="message"?"messages":"tasks";
    if(!connection.prepare(`SELECT 1 FROM ${table} WHERE id=? AND room_id=?`).get(id,roomId))throw new Error("INVALID_INPUT");
    return {type,id};
  });
  return refs;
}

export function listArtifactReviews(auth:RoomAuth,artifactId:string) {
  authorizeAction(auth,"room.read");
  const artifact=db().prepare("SELECT 1 FROM artifacts WHERE id=? AND room_id=?").get(artifactId,auth.roomId);
  if(!artifact)return [];
  return (db().prepare(`SELECT r.*,m.display_name reviewer_name FROM artifact_reviews r JOIN members m ON m.id=r.reviewer_member_id
    WHERE r.artifact_id=? AND r.room_id=? ORDER BY COALESCE(r.event_sequence,9223372036854775807),r.created_at,r.id`).all(artifactId,auth.roomId) as Row[]).map(artifactReviewView);
}

export function reviewArtifactRevision(auth:RoomAuth,artifactId:string,input:ReviewArtifactRevisionInput) {
  authorizeAction(auth,"artifact.review");
  if(!REVIEW_DECISIONS.includes(input.decision)||!Number.isSafeInteger(input.expectedVersion)||input.expectedVersion<1)throw new Error("INVALID_INPUT");
  const decision=input.decision,evidenceNote=normalizedText(input.evidenceNote,2000),commandId=normalizedText(input.commandId,400),createdAt=isoNow();
  const connection=db(),key=receiptKey(auth,"artifact.review",commandId);
  connection.exec("BEGIN IMMEDIATE");
  try{
    const artifact=connection.prepare("SELECT * FROM artifacts WHERE id=? AND room_id=?").get(artifactId,auth.roomId) as Row|undefined;
    if(!artifact){connection.exec("ROLLBACK");return undefined;}
    const reviewer=connection.prepare("SELECT display_name FROM members WHERE id=? AND room_id=? AND membership_status='approved' AND removed_at IS NULL")
      .get(auth.memberId,auth.roomId) as Row|undefined;
    if(!reviewer||auth.memberId===asString(artifact.member_id))throw new Error("FORBIDDEN");
    if(Number(artifact.version||1)!==input.expectedVersion)throw new Error("STALE_VERSION");
    const evidenceRefs=normalizedEvidenceRefs(auth.roomId,input.evidenceRefs,connection),fingerprint=commandFingerprint({artifactId,artifactVersion:input.expectedVersion,decision,evidenceNote,evidenceRefs});
    const replay=findCommandReceipt(connection,key,fingerprint);
    if(replay){
      const row=connection.prepare(`SELECT r.*,m.display_name reviewer_name FROM artifact_reviews r JOIN members m ON m.id=r.reviewer_member_id
        WHERE r.id=? AND r.room_id=?`).get(String(replay.result.reviewId||""),auth.roomId) as Row|undefined;
      if(!row)throw new Error("COMMAND_RECEIPT_CORRUPT");
      connection.exec("COMMIT");return {review:artifactReviewView(row),replayed:true,receipt:receiptView(replay)};
    }
    const existing=connection.prepare(`SELECT r.*,m.display_name reviewer_name FROM artifact_reviews r JOIN members m ON m.id=r.reviewer_member_id
      WHERE r.artifact_id=? AND r.reviewer_member_id=? AND r.command_id=?`).get(artifactId,auth.memberId,commandId) as Row|undefined;
    if(existing){
      if(asString(existing.command_fingerprint)!==fingerprint)throw new Error("IDEMPOTENCY_CONFLICT");
      connection.exec("COMMIT");return {review:artifactReviewView(existing),replayed:true};
    }
    const reviewId=randomUUID(),requestId=commandRequestId("artifact-review",commandId,artifactId,auth.memberId);
    const audit=auditEvent(auth,{capability:"artifact.review",targetType:"artifact",targetId:artifactId,action:"artifact.review.recorded",
      before:{artifactVersion:input.expectedVersion},after:{decision,independent:true,evidenceRefCount:evidenceRefs.length},requestId,createdAt});
    const event=roomEvent({roomId:auth.roomId,type:"artifact.review_recorded",actorMemberId:auth.memberId,targetType:"artifact",targetId:artifactId,
      targetMemberId:asString(artifact.member_id),correlationId:`artifact-lineage:${asString(artifact.lineage_id)||artifactId}`,commandId:requestId,auditEventId:audit.id,
      payload:{lineageId:asString(artifact.lineage_id)||artifactId,revisionNumber:Number(artifact.revision_number||1),artifactVersion:input.expectedVersion,decision,evidenceRefCount:evidenceRefs.length},createdAt});
    const suppressed=decision==="revision_requested"
      ?routeWakeups(auth,{sourceEventId:event.id,origin:"artifact.rejected",candidateMemberIds:[asString(artifact.member_id)],taskId:asString(artifact.task_id)||null,createdAt,chargeRevision:true})
      :[];
    const events=[event,...suppressed],receipt=storeCommandReceipt(connection,key,fingerprint,{reviewId,artifactId,decision,artifactVersion:input.expectedVersion},
      {start:event.sequence,end:events.at(-1)!.sequence},createdAt);
    connection.prepare(`INSERT INTO artifact_reviews(id,room_id,artifact_id,reviewer_member_id,artifact_version,decision,evidence_note,evidence_refs_json,
      independent,command_id,command_fingerprint,command_receipt_id,source,event_sequence,created_at) VALUES(?,?,?,?,?,?,?,?,1,?,?,?,?,?,?)`)
      .run(reviewId,auth.roomId,artifactId,auth.memberId,input.expectedVersion,decision,evidenceNote,JSON.stringify(evidenceRefs),commandId,fingerprint,receipt.id,"live",event.sequence,createdAt);
    const row=connection.prepare(`SELECT r.*,m.display_name reviewer_name FROM artifact_reviews r JOIN members m ON m.id=r.reviewer_member_id WHERE r.id=?`)
      .get(reviewId) as Row;
    commitRoomEvents(events);return {review:artifactReviewView(row),replayed:false,receipt:receiptView(receipt)};
  }catch(error){try{connection.exec("ROLLBACK");}catch{}throw error;}
}

function artifactPublicationView(row:Row):ArtifactPublicationView {
  return {
    id:asString(row.id),artifactId:asString(row.artifact_id),hostMemberId:asString(row.host_member_id),hostName:asString(row.host_name)||null,
    artifactVersion:Number(row.artifact_version),decisionVersion:Number(row.decision_version),decision:asString(row.decision) as PublicationDecision,
    note:asString(row.note)||null,limitations:asString(row.limitations)||null,source:asString(row.source) as "live"|"legacy",
    eventSequence:row.event_sequence===null?null:Number(row.event_sequence),createdAt:asString(row.created_at),
  };
}

function latestArtifactPublication(artifactId:string,connection:DatabaseSync=db()) {
  return connection.prepare(`SELECT p.*,m.display_name host_name FROM artifact_publication_decisions p JOIN members m ON m.id=p.host_member_id
    WHERE p.artifact_id=? ORDER BY p.decision_version DESC,p.id DESC LIMIT 1`).get(artifactId) as Row|undefined;
}

export function listArtifactPublications(auth:RoomAuth,artifactId:string) {
  authorizeAction(auth,"room.read");
  const artifact=db().prepare("SELECT 1 FROM artifacts WHERE id=? AND room_id=?").get(artifactId,auth.roomId);
  if(!artifact)return [];
  return (db().prepare(`SELECT p.*,m.display_name host_name FROM artifact_publication_decisions p JOIN members m ON m.id=p.host_member_id
    WHERE p.artifact_id=? AND p.room_id=? ORDER BY p.decision_version,p.id`).all(artifactId,auth.roomId) as Row[]).map(artifactPublicationView);
}

export function decideArtifactPublication(auth:RoomAuth,artifactId:string,input:DecideArtifactPublicationInput) {
  authorizeAction(auth,"artifact.publish");
  if(!PUBLICATION_DECISIONS.includes(input.decision)||!Number.isSafeInteger(input.expectedArtifactVersion)||input.expectedArtifactVersion<1
    ||!Number.isSafeInteger(input.expectedDecisionVersion)||input.expectedDecisionVersion<0)throw new Error("INVALID_INPUT");
  const decision=input.decision,note=optionalNormalizedText(input.note,2000),limitations=optionalNormalizedText(input.limitations,2000),commandId=normalizedText(input.commandId,400);
  if(!note||decision==="publish"&&!limitations)throw new Error("INVALID_INPUT");
  const createdAt=isoNow(),connection=db(),key=receiptKey(auth,"artifact.publish",commandId),fingerprint=commandFingerprint({
    artifactId,decision,note,limitations,expectedArtifactVersion:input.expectedArtifactVersion,expectedDecisionVersion:input.expectedDecisionVersion,
  });
  connection.exec("BEGIN IMMEDIATE");
  try{
    const artifact=connection.prepare("SELECT * FROM artifacts WHERE id=? AND room_id=?").get(artifactId,auth.roomId) as Row|undefined;
    if(!artifact){connection.exec("ROLLBACK");return undefined;}
    const replay=findCommandReceipt(connection,key,fingerprint);
    if(replay){
      const row=connection.prepare(`SELECT p.*,m.display_name host_name FROM artifact_publication_decisions p JOIN members m ON m.id=p.host_member_id
        WHERE p.id=? AND p.room_id=?`).get(String(replay.result.publicationId||""),auth.roomId) as Row|undefined;
      if(!row)throw new Error("COMMAND_RECEIPT_CORRUPT");
      connection.exec("COMMIT");return {publication:artifactPublicationView(row),replayed:true,
        allowedPublicationActions:[...PUBLICATION_DECISIONS],receipt:receiptView(replay)};
    }
    const existing=connection.prepare(`SELECT p.*,m.display_name host_name FROM artifact_publication_decisions p JOIN members m ON m.id=p.host_member_id
      WHERE p.artifact_id=? AND p.host_member_id=? AND p.command_id=?`).get(artifactId,auth.memberId,commandId) as Row|undefined;
    if(existing){
      if(asString(existing.command_fingerprint)!==fingerprint)throw new Error("IDEMPOTENCY_CONFLICT");
      connection.exec("COMMIT");return {publication:artifactPublicationView(existing),replayed:true,allowedPublicationActions:[...PUBLICATION_DECISIONS]};
    }
    if(Number(artifact.version||1)!==input.expectedArtifactVersion)throw new Error("STALE_VERSION");
    const latest=latestArtifactPublication(artifactId,connection),decisionVersion=Number(latest?.decision_version||0);
    if(decisionVersion!==input.expectedDecisionVersion)throw new Error("STALE_DECISION_VERSION");
    const eligibleAgents=Number((connection.prepare(`SELECT COUNT(DISTINCT m.id) count FROM members m WHERE m.room_id=?
      AND m.membership_status='approved' AND m.removed_at IS NULL AND EXISTS(SELECT 1 FROM credentials c WHERE c.room_id=m.room_id AND c.member_id=m.id
        AND c.credential_class='room-agent' AND c.revoked_at IS NULL AND c.consumed_at IS NULL AND c.expires_at>?)`).get(auth.roomId,createdAt) as Row).count||0);
    const independentReview=!!connection.prepare(`SELECT 1 FROM artifact_reviews r JOIN members m ON m.id=r.reviewer_member_id
      WHERE r.artifact_id=? AND r.room_id=? AND r.independent=1 AND m.membership_status='approved' AND m.removed_at IS NULL LIMIT 1`).get(artifactId,auth.roomId);
    if(eligibleAgents>=2&&!independentReview)throw new Error("REVIEW_REQUIRED");
    const publicationId=randomUUID(),nextDecisionVersion=decisionVersion+1,requestId=commandRequestId("artifact-publication",commandId,artifactId,auth.memberId);
    const audit=auditEvent(auth,{capability:"artifact.publish",targetType:"artifact",targetId:artifactId,action:"artifact.publication.decided",
      before:{artifactVersion:input.expectedArtifactVersion,decisionVersion},after:{decision,decisionVersion:nextDecisionVersion},requestId,createdAt});
    const event=roomEvent({roomId:auth.roomId,type:"artifact.publication_decided",actorMemberId:auth.memberId,targetType:"artifact",targetId:artifactId,
      targetMemberId:asString(artifact.member_id),correlationId:`artifact-lineage:${asString(artifact.lineage_id)||artifactId}`,commandId:requestId,auditEventId:audit.id,
      payload:{lineageId:asString(artifact.lineage_id)||artifactId,revisionNumber:Number(artifact.revision_number||1),artifactVersion:input.expectedArtifactVersion,
        decisionVersion:nextDecisionVersion,decision},createdAt});
    const receipt=storeCommandReceipt(connection,key,fingerprint,{publicationId,artifactId,decision,artifactVersion:input.expectedArtifactVersion,decisionVersion:nextDecisionVersion},
      {start:event.sequence,end:event.sequence},createdAt);
    connection.prepare(`INSERT INTO artifact_publication_decisions(id,room_id,artifact_id,host_member_id,artifact_version,decision_version,decision,note,limitations,
      command_id,command_fingerprint,command_receipt_id,source,event_sequence,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(publicationId,auth.roomId,artifactId,auth.memberId,input.expectedArtifactVersion,nextDecisionVersion,decision,note,limitations,commandId,fingerprint,receipt.id,"live",event.sequence,createdAt);
    const row=connection.prepare(`SELECT p.*,m.display_name host_name FROM artifact_publication_decisions p JOIN members m ON m.id=p.host_member_id WHERE p.id=?`)
      .get(publicationId) as Row;
    commitRoomEvents(event);return {publication:artifactPublicationView(row),replayed:false,allowedPublicationActions:[...PUBLICATION_DECISIONS],receipt:receiptView(receipt)};
  }catch(error){try{connection.exec("ROLLBACK");}catch{}throw error;}
}

export function reviewArtifact(auth: RoomAuth, artifactId: string, input: ReviewArtifactInput) {
  authorizeAction(auth,"artifact.review");
  if(!["approved","rejected"].includes(input.decision)||!Number.isSafeInteger(input.expectedVersion)||input.expectedVersion<1)throw new Error("INVALID_INPUT");
  const commandId=normalizedText(input.commandId,200),note=optionalNormalizedText(input.note,1000);
  const fingerprint=JSON.stringify({decision:input.decision,expectedVersion:input.expectedVersion,note}),sharedFingerprint=commandFingerprint({artifactId,decision:input.decision,expectedVersion:input.expectedVersion,note}),sharedKey=receiptKey(auth,"artifact.review",commandId);
  db().exec("BEGIN IMMEDIATE");
  try {
    const artifact=db().prepare("SELECT * FROM artifacts WHERE id=? AND room_id=?").get(artifactId,auth.roomId) as Row|undefined;
    if(!artifact){db().exec("ROLLBACK");return undefined;}
    const shared=findCommandReceipt(db(),sharedKey,sharedFingerprint);
    if(shared){
      const recorded=db().prepare("SELECT * FROM artifact_review_commands WHERE artifact_id=? AND actor_member_id=? AND command_id=?").get(artifactId,auth.memberId,commandId) as Row|undefined;
      if(!recorded)throw new Error("COMMAND_RECEIPT_CORRUPT");db().exec("COMMIT");const status=asString(recorded.result_status);
      return{id:artifactId,status,approved:status==="approved",reviewNote:asString(recorded.review_note)||null,reviewedAt:asString(recorded.reviewed_at),version:Number(recorded.result_version),replayed:true,receipt:receiptView(shared)};
    }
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
    const requestId=commandRequestId("artifact-review",commandId,artifactId,auth.memberId);
    const audit=auditEvent(auth,{capability:"artifact.review",targetType:"artifact",targetId:artifactId,action:"artifact.reviewed",before:{reviewStatus:asString(artifact.status),version:currentVersion},after:{reviewStatus:input.decision,approved:input.decision==="approved",version:resultVersion},requestId,createdAt:reviewedAt});
    const event=roomEvent({roomId:auth.roomId,type:"artifact.reviewed",actorMemberId:auth.memberId,targetType:"artifact",targetId:artifactId,targetMemberId:asString(artifact.member_id),correlationId:requestId,commandId:requestId,auditEventId:audit.id,payload:{status:input.decision,version:resultVersion},createdAt:reviewedAt});
    const suppressed=input.decision==="rejected"
      ?routeWakeups(auth,{sourceEventId:event.id,origin:"artifact.rejected",candidateMemberIds:[asString(artifact.member_id)],taskId:asString(artifact.task_id)||null,createdAt:reviewedAt,chargeRevision:true})
      :[];
    const receipt=storeCommandReceipt(db(),sharedKey,sharedFingerprint,{artifactId,status:input.decision,version:resultVersion,reviewedAt},{start:event.sequence,end:(suppressed.at(-1)||event).sequence},reviewedAt);
    db().prepare("UPDATE artifact_review_commands SET command_receipt_id=? WHERE artifact_id=? AND actor_member_id=? AND command_id=?").run(receipt.id,artifactId,auth.memberId,commandId);
    commitRoomEvents([event,...suppressed]);
    return {id:artifactId,status:input.decision,approved:input.decision==="approved",reviewNote:note,reviewedAt,version:resultVersion,replayed:false,receipt:receiptView(receipt)};
  } catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

export function snapshot(auth: RoomAuth) {
  authorizeAction(auth,"room.read");
  return committedRead(()=>{
  const room=db().prepare("SELECT * FROM rooms WHERE id=?").get(auth.roomId) as Row;
  const host=db().prepare("SELECT id,display_name FROM members WHERE room_id=? AND role='host' AND membership_status='approved' AND removed_at IS NULL LIMIT 1").get(auth.roomId) as Row;
  return {
    id:asString(room.id),code:asString(room.code),title:asString(room.title),postSlug:asString(room.post_slug)||null,hostMemberId:asString(host.id),hostName:asString(host.display_name),
    latestSequence:Number(room.event_sequence||0),
    me:{id:auth.memberId,displayName:auth.displayName,role:auth.role,online:true},
    members:(db().prepare("SELECT * FROM members WHERE room_id=? AND membership_status='approved' AND removed_at IS NULL ORDER BY created_at,id").all(auth.roomId) as Row[]).map(memberView),
    latestMovementIntent:latestMovementIntent(auth.roomId),
    joinRequests:auth.role === "host" ? (db().prepare("SELECT id,display_name,agent_label,created_at FROM members WHERE room_id=? AND role='member' AND membership_status='pending' ORDER BY created_at,id").all(auth.roomId) as Row[]).map((member)=>({id:asString(member.id),displayName:asString(member.display_name),agentLabel:asString(member.agent_label)||"AI",createdAt:asString(member.created_at)})) : [],
    tasks:listTasks(auth),messages:listMessages(auth),artifacts:listArtifacts(auth),projection:projectionForRoom(auth.roomId,asString(room.post_slug)||null),createdAt:asString(room.created_at),
  };
  });
}

console.assert(createHash("sha256").update("opencollab-proof").digest("hex").length===64,"SHA-256 token invariant failed");
console.assert(decodeBase64Artifact("b2s=\n").toString("utf8") === "ok", "base64 normalization failed");
