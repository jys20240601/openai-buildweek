import { createTask,heartbeat,listTasks } from "@/lib/collab-store";
import { authorize,body,caught,text } from "../../_shared";
export const runtime="nodejs";type Context={params:Promise<{code:string}>};
export async function GET(request:Request,{params}:Context){const {code}=await params,auth=authorize(request,code);if(auth instanceof Response)return auth;heartbeat(auth);return Response.json({tasks:listTasks(auth)});}
export async function POST(request:Request,{params}:Context){
  try{const {code}=await params,auth=authorize(request,code,"task.create");if(auth instanceof Response)return auth;const input=await body(request,12*1024);heartbeat(auth);const outcome=createTask(auth,{assignedMemberId:text(input,"assignedMemberId",100),title:text(input,"title",160,false)||text(input,"body",4000).slice(0,120),body:text(input,"body",4000),idempotencyKey:text(input,"idempotencyKey",200,false)||undefined});return Response.json(outcome,{status:outcome.replayed?200:201});}
  catch(error){return caught(error);}
}
