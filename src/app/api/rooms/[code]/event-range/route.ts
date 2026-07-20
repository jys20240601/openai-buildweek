import { authorize,fail } from "@/app/api/rooms/_shared";
import { listRoomEvents } from "@/lib/room-event-store";

export const runtime="nodejs";

export async function GET(request:Request,{params}:{params:Promise<{code:string}>}){
  const {code}=await params,auth=authorize(request,code,"room.read");
  if(auth instanceof Response)return auth;
  const query=new URL(request.url).searchParams,after=Number(query.get("after")||0),limit=Number(query.get("limit")||100);
  if(!Number.isSafeInteger(after)||after<0||!Number.isSafeInteger(limit)||limit<1||limit>200)return fail("Invalid input",400);
  try{return Response.json(listRoomEvents(auth.roomId,{after,limit}),{headers:{"Cache-Control":"no-store"}});}catch{return fail("Invalid input",400);}
}
