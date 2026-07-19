import { joinRoom } from "@/lib/collab-store";
import { body,caught,fail,text } from "../../_shared";
export const runtime="nodejs";
export async function POST(request:Request,{params}:{params:Promise<{code:string}>}){
  try{const {code}=await params,input=await body(request,4096);const joined=joinRoom(code.toUpperCase(),text(input,"displayName",60),text(input,"agentLabel",100,false)||undefined);return joined?Response.json(joined,{status:201}):fail("Room not found",404);}
  catch(error){return caught(error);}
}
