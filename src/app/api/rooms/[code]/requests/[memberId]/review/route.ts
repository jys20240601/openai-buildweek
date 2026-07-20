import { authorize,body,caught,fail,text,writeCommandId } from "../../../../_shared";
import { reviewMembership } from "@/lib/collab-store";

export const runtime="nodejs";
export async function POST(request:Request,{params}:{params:Promise<{code:string;memberId:string}>}){
  try{
    const {code,memberId}=await params,auth=authorize(request,code,"membership.review");if(auth instanceof Response)return auth;
    const input=await body(request,1024),decision=text(input,"decision",10);if(decision!=="approved"&&decision!=="rejected")return fail("Invalid decision",400);
    const result=reviewMembership(auth,memberId,decision,writeCommandId(request,input,undefined,true));return result?Response.json({request:result}):fail("Request not found",404);
  }catch(error){return caught(error);}
}
