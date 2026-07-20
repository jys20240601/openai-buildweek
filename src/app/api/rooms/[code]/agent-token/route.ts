import { issueRoomAgentToken,revokeRoomAgentToken } from "@/lib/collab-store";
import { authorize } from "@/app/api/rooms/_shared";

type Context={params:Promise<{code:string}>};
const headers={"Cache-Control":"no-store"};

export async function POST(request:Request,{params}:Context){
  const {code}=await params,auth=authorize(request,code);
  if(auth instanceof Response)return auth;
  return Response.json(issueRoomAgentToken(auth),{status:201,headers});
}

export async function DELETE(request:Request,{params}:Context){
  const {code}=await params,auth=authorize(request,code);
  if(auth instanceof Response)return auth;
  return revokeRoomAgentToken(request,auth)?new Response(null,{status:204,headers}):Response.json({error:"Token not found"},{status:404,headers});
}
