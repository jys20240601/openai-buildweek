import { rekeyAgentRunAuthority } from "@/lib/agent-run-store";
import { authorize,body,caught,fail,text,writeCommandId } from "../../../../_shared";

export const runtime="nodejs";
type Context={params:Promise<{code:string;runId:string}>};

export async function POST(request:Request,{params}:Context){
  try{
    const {code,runId}=await params,auth=authorize(request,code,"run.rekey");if(auth instanceof Response)return auth;if(auth.credentialClass!=="room-agent")return fail("Forbidden",403);
    const input=await body(request,4096),result=rekeyAgentRunAuthority(auth,runId,{claimCommandId:text(input,"claimCommandId",400),expectedVersion:Number(input.expectedVersion),expectedFence:Number(input.expectedFence),commandId:writeCommandId(request,input,undefined,true)});
    return Response.json(result,{status:result.run.replayed?200:201,headers:{"Cache-Control":"no-store"}});
  }catch(error){return caught(error);}
}
