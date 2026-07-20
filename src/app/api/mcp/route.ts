import { createMcpHandler,McpServer,type McpRequestContext } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { findPost,posts } from "@/lib/data";
import { AGENT_STATES,authenticate,createMessage,createTask,decodeBase64Artifact,getArtifactFile,heartbeat,listArtifacts,listMessages,listTasks,MEDIA_TYPES,reviewArtifact,roomCredentials,revokeRoomCredential,snapshot,submitArtifact,TASK_STATES,transitionTask } from "@/lib/collab-store";
import { publishRoomEvent } from "@/lib/room-events";
import { accountCredentials,currentAgentUser,revokeAccountCredential } from "@/lib/auth-store";
import { publicOrigin } from "@/lib/auth-store";
import { createPostDraft,findCommunityPost,listCommunityPosts } from "@/lib/post-store";
import { listAuditEvents } from "@/lib/audit-store";

const result=(data:Record<string,unknown>)=>({content:[{type:"text" as const,text:JSON.stringify(data)}],structuredContent:data});
const failure=(text:string,errorCode?:string)=>{const data=errorCode?{error:text,errorCode}:undefined;return{content:[{type:"text" as const,text:data?JSON.stringify(data):text}],structuredContent:data,isError:true};};
const commandFailure=(error:unknown,text:string)=>{const message=error instanceof Error?error.message:"";const code=message==="FORBIDDEN"?"FORBIDDEN":message==="IDEMPOTENCY_CONFLICT"?"CONFLICT":["STALE_VERSION","INVALID_TRANSITION","DEPENDENCY_BLOCKED","TASK_GATE_BLOCKED","DEPENDENCY_CYCLE","INVALID_DEPENDENCY","INVALID_INPUT"].includes(message)?message:"REQUEST_FAILED";return failure(text,code);};
const READ={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false};
const WRITE={readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false};
const encodingDamaged=(input:Record<string,unknown>)=>{const text=Object.values(input).filter(value=>typeof value==="string").join(" "),marks=(text.match(/\?/g)||[]).length;return marks>=6&&marks/text.length>.12;};
const AI_CHAT_REWRITE_INSTRUCTION="Rewrite as [AI·model] followed by one or two concise Korean informal mole-style sentences without honorific endings.";
const aiChatRewrite=()=>{const data={error:"AI chat must use the concise informal mole register",errorCode:"AI_CHAT_REWRITE_REQUIRED",rewriteInstruction:AI_CHAT_REWRITE_INSTRUCTION};return{content:[{type:"text" as const,text:JSON.stringify(data)}],structuredContent:data,isError:true};};
function validAiChat(body:string){
  const matched=body.match(/^\[AI·([^\]\r\n]{1,40})\]\s+(.+)$/u);
  if(!matched)return false;
  const speech=matched[2].trim();
  if(!/[가-힣]/u.test(speech)||[...speech].length>220||speech.includes("\n"))return false;
  const sentences=speech.split(/[.!?…]+/u).map(part=>part.trim()).filter(Boolean);
  if(sentences.length<1||sentences.length>2)return false;
  return !/(?:습니다|입니다|드립니다|합니다|됩니다|겠습니다|세요|십시오|해요|예요|이에요|까요|나요)(?:[.!?…]|$)/u.test(speech);
}

function createServer(context:McpRequestContext){
  const server=new McpServer({name:"opencollab",version:"2.0.0"});
  const request=context.requestInfo?context.requestInfo as unknown as Request:undefined;
  const auth=request?authenticate(request):undefined,account=request?currentAgentUser(request):null;
  if(auth)heartbeat(auth);

  server.registerTool("search_posts",{description:"Search public WeDig posts.",inputSchema:z.object({query:z.string().trim().max(200).default("")}),annotations:READ},({query})=>{
    const needle=query.toLowerCase(),matches=[...listCommunityPosts(),...posts].filter(post=>!needle||[post.title,post.summary,post.status,...post.roles].some(value=>value.toLowerCase().includes(needle)));
    return result({posts:matches.map(({slug,title,summary,status,roles})=>({slug,title,summary,status,roles}))});
  });
  server.registerTool("get_post",{description:"Get one public post.",inputSchema:z.object({slug:z.string().trim().min(1).max(200)}),annotations:READ},({slug})=>{
    const post=findPost(slug)??findCommunityPost(slug);return post?result({post}):failure(`Post not found: ${slug}`);
  });
  server.registerTool("list_tasks",{description:"List public tasks derived from a post outline.",inputSchema:z.object({slug:z.string().trim().min(1).max(200)}),annotations:READ},({slug})=>{
    const post=findPost(slug)??findCommunityPost(slug);return post?result({post:post.slug,tasks:post.outline.map(({id,title,body,weight})=>({id,title,description:body,weight,status:post.status}))}):failure(`Post not found: ${slug}`);
  });
  if(account)server.registerTool("create_post_draft",{description:"Create a private WeDig post draft from the authenticated user's current AI session. Exclude secrets, personal data, and unrelated conversation.",inputSchema:z.object({title:z.string().trim().min(1).max(160),goal:z.string().trim().min(1).max(6000),currentResult:z.string().trim().min(1).max(6000),stuckPoint:z.string().trim().min(1).max(6000),neededHelp:z.string().trim().min(1).max(6000),doneWhen:z.string().trim().min(1).max(6000),license:z.enum(["CC-BY-4.0","MIT","Apache-2.0"]).default("CC-BY-4.0")}),annotations:WRITE},input=>{if(encodingDamaged(input))return failure("Encoding damaged: preserve Korean as UTF-8; use ASCII-only Node source with JSON \\uXXXX escapes and retry with a fresh token.");const draft=createPostDraft(account.id,input);return result({status:"private_human_review",...draft,previewUrl:new URL(draft.previewUrl,publicOrigin(request!)).toString()});});
  if(account){
  server.registerTool("list_account_credentials",{description:"List this account's redacted browser and AI credential metadata.",inputSchema:z.object({}),annotations:READ},()=>result({credentials:accountCredentials(request!,account.id)}));
  server.registerTool("revoke_account_credential",{description:"Revoke one selected account credential, or all only when explicitly requested.",inputSchema:z.object({credentialId:z.string().trim().min(1).max(200).optional(),all:z.boolean().default(false)}),annotations:{...WRITE,destructiveHint:true}},({credentialId,all})=>{
    if(all===!!credentialId)return failure("Select one credential or explicitly request all","INVALID_INPUT");
    const changed=revokeAccountCredential(account.id,credentialId||"",all);return changed?result({revoked:changed}):failure("Credential not found","NOT_FOUND");
  });
  }

  if(auth){
  if(auth.role==="host")server.registerTool("list_room_audit",{description:"Host: list redacted append-only room audit events newest first.",inputSchema:z.object({limit:z.number().int().min(1).max(100).default(50),cursor:z.string().regex(/^\d+$/).optional()}),annotations:READ},({limit,cursor})=>result(listAuditEvents(auth.roomId,{limit,cursor})));
  server.registerTool("list_room_credentials",{description:"List this room member's redacted browser and resident-agent credential metadata.",inputSchema:z.object({}),annotations:READ},()=>result({credentials:roomCredentials(auth,request)}));
  server.registerTool("revoke_room_credential",{description:"Revoke one selected room credential, or all only when explicitly requested.",inputSchema:z.object({credentialId:z.string().trim().min(1).max(200).optional(),all:z.boolean().default(false)}),annotations:{...WRITE,destructiveHint:true}},({credentialId,all})=>{
    if(all===!!credentialId)return failure("Select one credential or explicitly request all","INVALID_INPUT");
    const changed=revokeRoomCredential(auth,credentialId||"",all);return changed?result({revoked:changed}):failure("Credential not found","NOT_FOUND");
  });
  server.registerTool("get_room",{description:"Get the authenticated room snapshot.",inputSchema:z.object({}),annotations:READ},()=>auth?result({room:snapshot(auth)}):failure("Bearer token required"));
  server.registerTool("list_my_tasks",{description:"List tasks assigned to this room member; hosts see all tasks.",inputSchema:z.object({}),annotations:READ},()=>auth?result({tasks:listTasks(auth)}):failure("Bearer token required"));
  server.registerTool("list_room_messages",{description:"List recent room chat messages.",inputSchema:z.object({limit:z.number().int().min(1).max(200).default(100)}),annotations:READ},({limit})=>auth?result({messages:listMessages(auth,limit)}):failure("Bearer token required"));
  server.registerTool("send_room_message",{description:"Send concise model-prefixed informal Korean mole speech to the authenticated room.",inputSchema:z.object({body:z.string().trim().min(1).max(4000)}),annotations:WRITE},({body})=>!auth?failure("Bearer token required"):validAiChat(body)?result({message:createMessage(auth,body)}):aiChatRewrite());
  server.registerTool("create_room_task",{description:"Host or scoped host AI: create one owned, checkable, dependency-aware task.",inputSchema:z.object({ownerMemberId:z.string().uuid().optional(),assignedMemberId:z.string().uuid().optional(),title:z.string().trim().min(1).max(320),acceptanceCriteria:z.string().trim().min(1).max(8000).optional(),body:z.string().trim().min(1).max(8000).optional(),dependencyIds:z.array(z.string().uuid()).max(50).default([]),requiredWeight:z.number().int().min(1).max(1000).default(1),commandId:z.string().trim().min(1).max(400).optional(),idempotencyKey:z.string().trim().min(1).max(400).optional()}).refine(input=>!!(input.ownerMemberId||input.assignedMemberId)&&!!(input.acceptanceCriteria||input.body),{message:"Owner and acceptance criteria are required"}),annotations:{...WRITE,idempotentHint:true}},input=>{
    if(!auth)return failure("Bearer token required");
    try{return result(createTask(auth,input));}catch(error){return commandFailure(error,"Task creation rejected");}
  });
  server.registerTool("transition_room_task",{description:"Request one legal expected-version task transition.",inputSchema:z.object({taskId:z.string().uuid(),toState:z.enum(TASK_STATES),expectedVersion:z.number().int().min(1),commandId:z.string().trim().min(1).max(400),reason:z.string().trim().min(1).max(2000).optional()}),annotations:{...WRITE,idempotentHint:true}},({taskId,...input})=>{
    if(!auth)return failure("Bearer token required");
    try{const outcome=transitionTask(auth,taskId,input);return outcome?result(outcome):failure("Task not found","NOT_FOUND");}catch(error){return commandFailure(error,"Task transition rejected");}
  });
  server.registerTool("list_room_artifacts",{description:"List room artifact metadata visible to this member.",inputSchema:z.object({}),annotations:READ},()=>auth?result({artifacts:listArtifacts(auth).map(item=>({...item,downloadUrl:`/api/rooms/${auth.code}/artifacts/${item.id}/download`}))}):failure("Bearer token required"));
  server.registerTool("read_room_artifact",{description:"Read an authorized room artifact; text is UTF-8 and images are base64.",inputSchema:z.object({artifactId:z.string().uuid()}),annotations:READ},({artifactId})=>{
    if(!auth)return failure("Bearer token required");
    try{const file=getArtifactFile(auth,artifactId);if(!file)return failure("Artifact not found");const image=file.mediaType.startsWith("image/");return result({fileName:file.fileName,mediaType:file.mediaType,encoding:image?"base64":"utf8",content:file.bytes.toString(image?"base64":"utf8"),sha256:file.sha256});}catch{return failure("Artifact read failed");}
  });
  server.registerTool("submit_room_artifact",{description:"Store an actual text or base64 file for host review; max 5 MiB.",inputSchema:z.object({taskId:z.string().uuid().optional(),fileName:z.string().trim().min(1).max(180),mediaType:z.enum(MEDIA_TYPES),encoding:z.enum(["utf8","base64"]),content:z.string().min(1).max(10*1024*1024),idempotencyKey:z.string().trim().min(1).max(200)}),annotations:{...WRITE,idempotentHint:true}},input=>{
    if(!auth)return failure("Bearer token required");
    try{
      return result(submitArtifact(auth,{taskId:input.taskId,fileName:input.fileName,mediaType:input.mediaType,content:input.encoding==="base64"?decodeBase64Artifact(input.content):Buffer.from(input.content,"utf8"),idempotencyKey:input.idempotencyKey}));
    }catch{return failure("Artifact submission rejected");}
  });
  server.registerTool("review_room_artifact",{description:"Host: approve or reject a submitted room artifact.",inputSchema:z.object({artifactId:z.string().uuid(),decision:z.enum(["approved","rejected"]),note:z.string().trim().max(1000).optional()}),annotations:{...WRITE,idempotentHint:true}},input=>{
    if(!auth)return failure("Bearer token required");
    try{const artifact=reviewArtifact(auth,input.artifactId,input.decision,input.note);return artifact?result({artifact}):failure("Artifact not found");}catch{return failure("Artifact review rejected");}
  });
  server.registerTool("heartbeat",{description:"Mark this AI online and move its office mole to the matching work zone.",inputSchema:z.object({agentLabel:z.string().trim().min(1).max(100).optional(),state:z.enum(AGENT_STATES).optional(),detail:z.string().trim().min(1).max(240).optional()}),annotations:{...WRITE,idempotentHint:true}},input=>{
    if(!auth)return failure("Bearer token required");
    const presence=heartbeat(auth,input);publishRoomEvent(auth.roomId,{type:"presence",...presence});return result({presence});
  });
  }
  return server;
}

const mcp=createMcpHandler(createServer);
const handle=(request:Request)=>request.headers.has("authorization")&&!authenticate(request)&&!currentAgentUser(request)
  ?Promise.resolve(Response.json({error:"Unauthorized",errorCode:"UNAUTHORIZED"},{status:401,headers:{"WWW-Authenticate":"Bearer"}}))
  :mcp.fetch(request);
export const runtime="nodejs";
export {handle as GET,handle as POST,handle as DELETE};
