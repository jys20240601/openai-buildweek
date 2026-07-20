import { createRoom } from "@/lib/collab-store";
import { currentUser } from "@/lib/auth-store";
import { body,caught,fail,text,writeCommandId } from "./_shared";
export const runtime="nodejs";
export async function POST(request:Request){
  try{const user=currentUser(request);if(!user)return fail("GitHub login required",401);const input=await body(request,4096),result=createRoom(text(input,"title",100),text(input,"hostName",60),user,writeCommandId(request,input,undefined,true));return Response.json(result,{status:result.replayed?200:201});}
  catch(error){return caught(error);}
}
