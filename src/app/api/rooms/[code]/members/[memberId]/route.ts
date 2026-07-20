import { removeMember } from "@/lib/collab-store";
import { authorize,caught,fail } from "../../../_shared";

export const runtime="nodejs";
export async function DELETE(request:Request,{params}:{params:Promise<{code:string;memberId:string}>}){
  try{
    const {code,memberId}=await params,auth=authorize(request,code,"membership.remove");if(auth instanceof Response)return auth;
    const member=removeMember(auth,memberId);return member?Response.json({member}):fail("Member not found",404);
  }catch(error){return caught(error);}
}
