import { createMessage,listMessages,SPEECH_REWRITE_INSTRUCTION } from "@/lib/collab-store";
import { authorize,body,caught,text,writeCommandId } from "../../_shared";

export const runtime="nodejs";
type Context={params:Promise<{code:string}>};

const speechRewrite=()=>Response.json({
  error:"Lifecycle speech contains private local or diagnostic data",
  errorCode:"SPEECH_REWRITE_REQUIRED",
  rewriteInstruction:SPEECH_REWRITE_INSTRUCTION,
},{status:400});

export async function GET(request:Request,{params}:Context){
  const {code}=await params,auth=authorize(request,code);
  if(auth instanceof Response)return auth;
  const limit=Math.min(200,Math.max(1,Number(new URL(request.url).searchParams.get("limit"))||100));
  return Response.json({messages:listMessages(auth,limit)});
}

export async function POST(request:Request,{params}:Context){
  try{
    const {code}=await params,auth=authorize(request,code);
    if(auth instanceof Response)return auth;
    const input=await body(request,12*1024);
    const message=createMessage(auth,text(input,"body",4000),writeCommandId(request,input,undefined,true),{
      speechKind:text(input,"speechKind",20,false)||undefined,
      runId:text(input,"runId",200,false)||undefined,
    });
    return Response.json({message},{status:message.replayed?200:201});
  }catch(error){
    if(error instanceof Error&&error.message==="SPEECH_REWRITE_REQUIRED")return speechRewrite();
    return caught(error);
  }
}
