import { removeMember } from "@/lib/collab-store";
import { authorize,body,caught,fail,text,writeCommandId } from "../../../_shared";

export const runtime="nodejs";
export async function DELETE(request:Request,{params}:{params:Promise<{code:string;memberId:string}>}){
  try{
    const {code,memberId}=await params,auth=authorize(request,code,"membership.remove");if(auth instanceof Response)return auth;
    const input=await body(request,2048),member=removeMember(auth,memberId,writeCommandId(request,input,undefined,true),text(input,"reason",1000,false)||undefined);return member?Response.json({member}):fail("Member not found",404);
  }catch(error){return caught(error);}
}
