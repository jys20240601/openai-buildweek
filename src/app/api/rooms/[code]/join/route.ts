import { joinRoom } from "@/lib/collab-store";
import { currentUser } from "@/lib/auth-store";
import { body,caught,fail,text,writeCommandId } from "../../_shared";
export const runtime="nodejs";
export async function POST(request:Request,{params}:{params:Promise<{code:string}>}){
  try{const user=currentUser(request);if(!user)return fail("GitHub login required",401);const {code}=await params,input=await body(request,4096);const joined=joinRoom(code.toUpperCase(),text(input,"displayName",60),user,text(input,"agentLabel",100,false)||undefined,writeCommandId(request,input,undefined,true));return joined?Response.json(joined,{status:joined.replayed?200:201}):fail("Room not found",404);}
  catch(error){return caught(error);}
}
