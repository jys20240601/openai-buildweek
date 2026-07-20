import { createMessage,heartbeat,listMessages } from "@/lib/collab-store";
import { authorize,body,caught,text,writeCommandId } from "../../_shared";
export const runtime="nodejs";type Context={params:Promise<{code:string}>};
export async function GET(request:Request,{params}:Context){const {code}=await params,auth=authorize(request,code);if(auth instanceof Response)return auth;heartbeat(auth);const limit=Math.min(200,Math.max(1,Number(new URL(request.url).searchParams.get("limit"))||100));return Response.json({messages:listMessages(auth,limit)});}
export async function POST(request:Request,{params}:Context){try{const {code}=await params,auth=authorize(request,code);if(auth instanceof Response)return auth;const input=await body(request,12*1024);heartbeat(auth);const message=createMessage(auth,text(input,"body",4000),writeCommandId(request,input,undefined,true));return Response.json({message},{status:message.replayed?200:201});}catch(error){return caught(error);}}
