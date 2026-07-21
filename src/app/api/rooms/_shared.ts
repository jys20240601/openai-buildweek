import { authenticate,decodeBase64Artifact,MAX_ARTIFACT_BYTES,type RoomAuth } from "@/lib/collab-store";
import { authorizeAction,type CollabAction } from "@/lib/collab-policy";
import { recordAuditEvent } from "@/lib/audit-store";
import { randomUUID } from "node:crypto";

const codeForStatus=(status:number)=>status===400?"INVALID_INPUT":status===401?"UNAUTHORIZED":status===403?"FORBIDDEN":status===404?"NOT_FOUND":status===409?"CONFLICT":status===413?"PAYLOAD_TOO_LARGE":"REQUEST_FAILED";
export const fail=(error:string,status:number,errorCode=codeForStatus(status))=>Response.json({error,errorCode},{status});
export async function body(request:Request,max=16*1024){
  const declared=Number(request.headers.get("content-length")||0);
  if(declared>max) throw new Error("PAYLOAD_TOO_LARGE");
  const raw=await request.text();
  if(Buffer.byteLength(raw)>max) throw new Error("PAYLOAD_TOO_LARGE");
  if(!raw.trim()) return {} as Record<string,unknown>;
  const value:unknown=JSON.parse(raw);
  if(!value||typeof value!=="object"||Array.isArray(value)) throw new Error("INVALID_JSON");
  return value as Record<string,unknown>;
}
export function text(input:Record<string,unknown>,key:string,max:number,required=true){
  const value=input[key];
  if(value===undefined&&!required)return "";
  if(typeof value!=="string"||(required&&!value.trim())||value.length>max)throw new Error("INVALID_INPUT");
  return value.trim();
}
export function writeCommandId(request:Request,input:Record<string,unknown>,fallback?:string,required=false){
  const header=request.headers.get("x-wedig-command-id"),value=input.commandId;
  if(value!==undefined&&typeof value!=="string")throw new Error("INVALID_INPUT");
  const fromBody=typeof value==="string"?value.normalize("NFC").trim():"",fromHeader=header?.normalize("NFC").trim()||"";
  if(value!==undefined&&!fromBody||header!==null&&!fromHeader||fromBody&&fromHeader&&fromBody!==fromHeader)throw new Error("INVALID_INPUT");
  if(required&&!fromBody&&!fromHeader&&!fallback)throw new Error("INVALID_INPUT");
  const commandId=fromBody||fromHeader||fallback||randomUUID();
  if([...commandId].length>400||/[\u0000-\u001f\u007f]/.test(commandId))throw new Error("INVALID_INPUT");
  return commandId;
}
export function authorize(request:Request,code:string,action:CollabAction="room.read"):RoomAuth|Response{
  const normalized=code.toUpperCase();
  if(!/^[A-Z0-9]{6}$/.test(normalized))return fail("Room not found",404);
  const auth=authenticate(request,normalized);
  if(!auth)return fail("Unauthorized",401);
  try{return authorizeAction(auth,action);}catch{
    try{recordAuditEvent({roomId:auth.roomId,actorMemberId:auth.memberId,credentialClass:auth.credentialClass,capability:action,targetType:"room",targetId:auth.roomId,action:"authorization.denied",outcome:"denied",requestId:(request.headers.get("x-request-id")||randomUUID()).slice(0,200)});}catch{}
    return fail("Forbidden",403);
  }
}
export function decodeContent(input:Record<string,unknown>){
  const encoding=text(input,"encoding",10);
  const content=input.content;
  if(typeof content!=="string")throw new Error("INVALID_ARTIFACT");
  if(encoding==="utf8"){
    const bytes=Buffer.from(content,"utf8");
    if(bytes.length>MAX_ARTIFACT_BYTES)return (()=>{throw new Error("PAYLOAD_TOO_LARGE")})();
    return bytes;
  }
  if(encoding!=="base64"||content.length>MAX_ARTIFACT_BYTES*2)throw new Error("INVALID_ARTIFACT");
  const bytes=decodeBase64Artifact(content);
  if(!bytes.length||bytes.length>MAX_ARTIFACT_BYTES)throw new Error("INVALID_ARTIFACT");
  return bytes;
}
export function caught(error:unknown){
  const message=error instanceof Error?error.message:"";
  if(message==="PAYLOAD_TOO_LARGE")return fail("Payload too large",413);
  if(message==="FORBIDDEN"||message==="FORBIDDEN_TASK")return fail("Forbidden",403);
  if(message==="IDEMPOTENCY_CONFLICT")return fail("Idempotency key reused with different content",409);
  if(message==="STALE_VERSION")return fail("Task version is stale",409,"STALE_VERSION");
  if(message==="STALE_DECISION_VERSION")return fail("Publication decision version is stale",409,"STALE_DECISION_VERSION");
  if(message==="REVIEW_REQUIRED")return fail("Independent review is required",409,"REVIEW_REQUIRED");
  if(message==="INVALID_TRANSITION")return fail("Task transition is not legal",409,"INVALID_TRANSITION");
  if(message==="DEPENDENCY_BLOCKED")return fail("Task dependencies are not approved",409,"DEPENDENCY_BLOCKED");
  if(message==="TASK_GATE_BLOCKED")return fail("Task transition gate is not satisfied",409,"TASK_GATE_BLOCKED");
  if(message==="DEPENDENCY_CYCLE")return fail("Task dependencies contain a cycle",409,"DEPENDENCY_CYCLE");
  if(message==="CONFLICT")return fail("Conflicting decision",409);
  if(message==="WAKEUP_NOT_FOUND"||message==="RUN_NOT_FOUND")return fail("Run work not found",404,"NOT_FOUND");
  if(message==="MEMBER_NOT_FOUND")return fail("Member not found",404,"NOT_FOUND");
  if(message==="WAKEUP_UNAVAILABLE")return fail("Run work is no longer available",409,"CLAIM_CONFLICT");
  if(message==="FENCE_MISMATCH")return fail("Run fence is stale",409,"STALE_FENCE");
  if(message==="CLAIM_COMMAND_MISMATCH")return fail("Run claim identity does not match",409,"CLAIM_COMMAND_MISMATCH");
  if(message==="LEASE_EXPIRED")return fail("Run lease has expired",409,"LEASE_EXPIRED");
  if(message==="RECOVERY_LIMIT")return fail("Run authority recovery limit reached",409,"RECOVERY_LIMIT");
  if(message==="BUDGET_EXHAUSTED")return fail("Run causal budget is exhausted",409,"BUDGET_EXHAUSTED");
  if(message==="UNSUPPORTED_CONNECTOR")return fail("Connector version is not supported",409,"UNSUPPORTED_CONNECTOR");
  if(message==="CURSOR_AHEAD")return fail("Connector cursor is ahead of the room",409,"CURSOR_AHEAD");
  if(message==="CONNECTOR_SESSION_NOT_FOUND")return fail("Connector session not found",404,"NOT_FOUND");
  if(message==="CONTRACT_NOT_FOUND")return fail("Role contract not found",404,"NOT_FOUND");
  if(message==="CONTRACT_NOT_NEGOTIATING"||message==="CONTRACT_NOT_PROPOSED"||message==="CONTRACT_OVERLAP")return fail("Role contract state is not eligible",409,"CONTRACT_STATE");
  if(message==="INVALID_CONTRACT_OWNER")return fail("Role contract owner is invalid",400,"INVALID_CONTRACT_OWNER");
  if(message==="TASK_LIMIT")return fail("Room task limit reached",409,"TASK_LIMIT");
  if(message==="INVALID_DEPENDENCY")return fail("Invalid task dependency",400,"INVALID_DEPENDENCY");
  if(["INVALID_INPUT","INVALID_JSON","INVALID_MEMBER","INVALID_FILENAME","INVALID_PATH","INVALID_ARTIFACT","INVALID_CREDENTIAL","INVALID_COMMAND_ID"].includes(message))return fail("Invalid input",400);
  return fail("Request failed",500);
}
