import { authenticateAgentRunRequest,commandAgentRun,type AgentRunCommandInput,type RunState } from "@/lib/agent-run-store";
import { revokeConnectorAuthority } from "@/lib/connector-session-store";
import { authorize,body,caught,fail,text,writeCommandId } from "../../../_shared";

export const runtime="nodejs";
type Context={params:Promise<{code:string;runId:string}>};
type RunPatchAction=AgentRunCommandInput["action"]|"revoke";

export async function PATCH(request:Request,{params}:Context){
  try{
    const {code,runId}=await params,input=await body(request,4096),action=text(input,"action",20) as RunPatchAction;
    const commandId=writeCommandId(request,input,undefined,true),expectedVersion=Number(input.expectedVersion),expectedFence=Number(input.expectedFence);
    if(action==="revoke"){
      const host=authorize(request,code,"authority.revoke");if(host instanceof Response)return host;
      return Response.json(revokeConnectorAuthority(host,runId,{expectedVersion,expectedFence,commandId}),{headers:{"Cache-Control":"no-store"}});
    }
    const auth=action==="cancel"||action==="retry"?authorize(request,code,"room.read"):authenticateAgentRunRequest(request,code,runId);
    if(auth instanceof Response)return auth;if(!auth)return fail("Unauthorized",401,"UNAUTHORIZED");
    let result;
    try{result=commandAgentRun(auth,runId,{action,toState:text(input,"toState",20,false) as RunState||undefined,expectedVersion,expectedFence,commandId,reason:text(input,"reason",200,false)||undefined,toolActions:input.toolActions===undefined?0:Number(input.toolActions),resumeThreadId:text(input,"resumeThreadId",200,false)||undefined});}
    catch(error){if(auth.credentialClass==="run"&&auth.revokedAt)return fail("Unauthorized",401,"UNAUTHORIZED");throw error;}
    return Response.json(result,{status:action==="retry"&&!result.run.replayed?201:200,headers:{"Cache-Control":"no-store"}});
  }catch(error){return caught(error);}
}
