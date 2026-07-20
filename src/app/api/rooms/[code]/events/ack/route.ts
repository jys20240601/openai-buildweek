import { acknowledgeRoomEvents } from "@/lib/room-event-store";
import { authorize,body,caught,fail,text,writeCommandId } from "../../../_shared";

export const runtime="nodejs";

export async function POST(request:Request,{params}:{params:Promise<{code:string}>}){
  try{
    const {code}=await params,auth=authorize(request,code,"room.read");if(auth instanceof Response)return auth;
    if(auth.credentialClass!=="room-agent")return fail("Forbidden",403);
    const input=await body(request,2048),sequence=Number(input.sequence),expectedVersion=Number(input.expectedVersion);
    if(!Number.isSafeInteger(sequence)||sequence<0||!Number.isSafeInteger(expectedVersion)||expectedVersion<0)return fail("Invalid input",400);
    const consumer=acknowledgeRoomEvents(auth,{sequence,expectedVersion,commandId:writeCommandId(request,input,undefined,true)});
    return Response.json({consumer});
  }catch(error){if(error instanceof Error&&error.message==="CURSOR_AHEAD")return fail("Cursor is ahead",409,"CURSOR_AHEAD");return caught(error);}
}
