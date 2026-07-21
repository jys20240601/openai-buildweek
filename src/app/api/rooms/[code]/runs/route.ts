import { claimAgentRun,listAgentRuns,listQueuedAgentWakeups } from "@/lib/agent-run-store";
import { authorize,body,caught,fail,text,writeCommandId } from "../../_shared";

export const runtime="nodejs";
type Context={params:Promise<{code:string}>};

export async function GET(request:Request,{params}:Context){
  try{const {code}=await params,auth=authorize(request,code,"room.read");if(auth instanceof Response)return auth;const value=new URL(request.url).searchParams.get("limit"),limit=value===null?100:Number(value);return Response.json({runs:listAgentRuns(auth,limit),...(auth.credentialClass==="room-agent"?{wakeups:listQueuedAgentWakeups(auth,limit)}:{})});}
  catch(error){return caught(error);}
}

export async function POST(request:Request,{params}:Context){
  try{
    const {code}=await params,auth=authorize(request,code,"run.claim");if(auth instanceof Response)return auth;if(auth.credentialClass!=="room-agent")return fail("Forbidden",403);
    const input=await body(request,4096),result=claimAgentRun(auth,{wakeupId:text(input,"wakeupId",200),expectedVersion:Number(input.expectedVersion),expectedFence:Number(input.expectedFence),commandId:writeCommandId(request,input,undefined,true)});
    return Response.json(result,{status:result.run.replayed?200:201,headers:{"Cache-Control":"no-store"}});
  }catch(error){return caught(error);}
}
