import { createMentionAssignments } from "@/lib/collab-store";
import { authorize,body,caught,fail,writeCommandId } from "../../_shared";

export const runtime="nodejs";

export async function POST(request:Request,{params}:{params:Promise<{code:string}>}){
  try{
    const {code}=await params,auth=authorize(request,code,"task.create");
    if(auth instanceof Response)return auth;
    const input=await body(request,64*1024);
    if(typeof input.body!=="string"||!Array.isArray(input.assignments))return fail("Invalid input",400);
    const assignments=input.assignments.map((value)=>{
      if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("INVALID_INPUT");
      const assignment=value as Record<string,unknown>;
      if(typeof assignment.ownerMemberId!=="string"||typeof assignment.title!=="string"||typeof assignment.acceptanceCriteria!=="string")throw new Error("INVALID_INPUT");
      return {ownerMemberId:assignment.ownerMemberId,title:assignment.title,acceptanceCriteria:assignment.acceptanceCriteria};
    });
    const result=createMentionAssignments(auth,{body:input.body,commandId:writeCommandId(request,input,undefined,true),assignments});
    return Response.json(result,{status:result.replayed?200:201});
  }catch(error){return caught(error);}
}
