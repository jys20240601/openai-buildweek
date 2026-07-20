import { createTask,heartbeat,listTasks } from "@/lib/collab-store";
import { authorize,body,caught,text } from "../../_shared";
export const runtime="nodejs";type Context={params:Promise<{code:string}>};
export async function GET(request:Request,{params}:Context){const {code}=await params,auth=authorize(request,code);if(auth instanceof Response)return auth;heartbeat(auth);return Response.json({tasks:listTasks(auth)});}
export async function POST(request:Request,{params}:Context){
  try{const {code}=await params,auth=authorize(request,code,"task.create");if(auth instanceof Response)return auth;const input=await body(request,16*1024);heartbeat(auth);
    const dependencyIds=input.dependencyIds===undefined?[]:input.dependencyIds;if(!Array.isArray(dependencyIds)||dependencyIds.some((value)=>typeof value!=="string"))throw new Error("INVALID_INPUT");
    const requiredWeight=input.requiredWeight===undefined?1:Number(input.requiredWeight);
    const outcome=createTask(auth,{
      ownerMemberId:text(input,"ownerMemberId",100,false)||text(input,"assignedMemberId",100,false)||undefined,
      title:text(input,"title",400,false)||String(input.acceptanceCriteria??input.body??"").slice(0,160),
      acceptanceCriteria:text(input,"acceptanceCriteria",8000,false)||text(input,"body",8000,false)||undefined,
      dependencyIds:dependencyIds as string[],requiredWeight,
      commandId:text(input,"commandId",400,false)||text(input,"idempotencyKey",400,false)||undefined,
    });return Response.json(outcome,{status:outcome.replayed?200:201});}
  catch(error){return caught(error);}
}
