import { exchangeRoomAgentLaunch } from "@/lib/collab-store";
import { body,caught,text,writeCommandId } from "@/app/api/rooms/_shared";

export const runtime="nodejs";
export async function POST(request:Request){
  try{
    const input=await body(request,1024),result=exchangeRoomAgentLaunch(text(input,"launchCode",100),writeCommandId(request,input,undefined,true),text(input,"recoverCredentialId",200,false)||undefined);
    return result?Response.json(result,{headers:{"Cache-Control":"no-store"}}):Response.json({error:"Launch expired or already used"},{status:410,headers:{"Cache-Control":"no-store"}});
  }catch(error){return caught(error);}
}
