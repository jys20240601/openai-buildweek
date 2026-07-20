import { issueRoomAgentToken,revokeRoomAgentToken } from "@/lib/collab-store";
import { authorize,body,caught,text,writeCommandId } from "@/app/api/rooms/_shared";

type Context={params:Promise<{code:string}>};
const headers={"Cache-Control":"no-store"};

export async function POST(request:Request,{params}:Context){
  try{const {code}=await params,auth=authorize(request,code);if(auth instanceof Response)return auth;
    const input=await body(request,1024),result=issueRoomAgentToken(auth,writeCommandId(request,input,undefined,true),text(input,"replaceCredentialId",200,false)||undefined);
    return Response.json(result,{status:result.replayed?200:201,headers});
  }catch(error){return caught(error);}
}

export async function DELETE(request:Request,{params}:Context){
  try{const {code}=await params,input=await body(request,1024);
    return revokeRoomAgentToken(request,writeCommandId(request,input,undefined,true),code)?new Response(null,{status:204,headers}):Response.json({error:"Token not found"},{status:404,headers});
  }catch(error){return caught(error);}
}
