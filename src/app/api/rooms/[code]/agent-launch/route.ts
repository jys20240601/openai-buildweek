import { issueRoomAgentLaunch } from "@/lib/collab-store";
import { authorize } from "@/app/api/rooms/_shared";

export const runtime="nodejs";
export async function POST(request:Request,{params}:{params:Promise<{code:string}>}){
  const {code}=await params,auth=authorize(request,code);
  if(auth instanceof Response)return auth;
  return Response.json(issueRoomAgentLaunch(auth),{status:201,headers:{"Cache-Control":"no-store"}});
}
