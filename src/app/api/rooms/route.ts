import { createRoom } from "@/lib/collab-store";
import { body,caught,text } from "./_shared";
export const runtime="nodejs";
export async function POST(request:Request){
  try{const input=await body(request,4096);return Response.json(createRoom(text(input,"title",100),text(input,"hostName",60)),{status:201});}
  catch(error){return caught(error);}
}
