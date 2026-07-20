import { authorize,fail } from "@/app/api/rooms/_shared";
import { snapshot } from "@/lib/collab-store";
import { readRoomEventRange } from "@/lib/room-event-store";

export const runtime="nodejs";

export async function GET(request:Request,{params}:{params:Promise<{code:string}>}){
  const {code}=await params,auth=authorize(request,code,"room.read");
  if(auth instanceof Response)return auth;
  const query=new URL(request.url).searchParams,rawAfter=query.get("after"),rawLimit=query.get("limit"),after=rawAfter===null?undefined:rawAfter!==""&&Number(rawAfter),limit=rawLimit===null?100:Number(rawLimit);
  try{return Response.json(readRoomEventRange(auth.roomId,{after,limit,viewer:{memberId:auth.memberId,role:auth.role}},()=>snapshot(auth)),{headers:{"Cache-Control":"no-store"}});}catch{return fail("Invalid input",400);}
}
