import { TASK_STATES,transitionTask,type TaskState } from "@/lib/collab-store";
import { authorize,body,caught,fail,text,writeCommandId } from "../../../_shared";

export const runtime="nodejs";
type Context={params:Promise<{code:string;taskId:string}>};

export async function PATCH(request:Request,{params}:Context){
  try{
    const {code,taskId}=await params,auth=authorize(request,code,"task.transition");
    if(auth instanceof Response)return auth;
    const input=await body(request,4096),toState=text(input,"toState",40) as TaskState;
    if(!TASK_STATES.includes(toState))return fail("Invalid task state",400);
    const expectedVersion=Number(input.expectedVersion);
    const outcome=transitionTask(auth,taskId,{
      toState,expectedVersion,commandId:writeCommandId(request,input,undefined,true),reason:text(input,"reason",2000,false)||undefined,
    });
    return outcome?Response.json(outcome):fail("Task not found",404);
  }catch(error){return caught(error);}
}
