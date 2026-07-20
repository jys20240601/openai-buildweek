import { issueRoomAgentLaunch } from "@/lib/collab-store";
import { authorize,body,caught,text,writeCommandId } from "@/app/api/rooms/_shared";

export const runtime="nodejs";
export async function POST(request:Request,{params}:{params:Promise<{code:string}>}){
  try{const {code}=await params,auth=authorize(request,code);if(auth instanceof Response)return auth;
    const input=await body(request,1024),result=issueRoomAgentLaunch(auth,writeCommandId(request,input,undefined,true),text(input,"replaceCredentialId",200,false)||undefined);
    return Response.json(result,{status:result.replayed?200:201,headers:{"Cache-Control":"no-store"}});
  }catch(error){return caught(error);}
}
