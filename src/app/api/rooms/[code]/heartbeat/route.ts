import { AGENT_STATES,heartbeat,type AgentState } from "@/lib/collab-store";
import { allowPresenceWrite,publishRoomEvent } from "@/lib/room-events";
import { authorize,body,caught,text,writeCommandId } from "../../_shared";
export const runtime="nodejs";
export async function POST(request:Request,{params}:{params:Promise<{code:string}>}){
  try{
    const {code}=await params,auth=authorize(request,code);if(auth instanceof Response)return auth;
    const input=await body(request,2048),state=text(input,"state",20,false) as AgentState|"";
    if(state&&!AGENT_STATES.includes(state as AgentState))throw new Error("INVALID_INPUT");
    const raw=input.position;
    const position=raw===undefined?undefined:raw&&typeof raw==="object"&&!Array.isArray(raw)
      ?{x:Number((raw as Record<string,unknown>).x),y:Number((raw as Record<string,unknown>).y)}:(()=>{throw new Error("INVALID_INPUT")})();
    if(position&&!allowPresenceWrite(auth.memberId))return Response.json({error:"Too many presence updates"},{status:429});
    const presence=heartbeat(auth,{agentLabel:text(input,"agentLabel",100,false)||undefined,state:state||undefined,detail:text(input,"detail",240,false)||undefined,position},writeCommandId(request,input,undefined,true));
    if(!presence.replayed)publishRoomEvent(auth.roomId,{type:"presence",...presence});
    return Response.json({presence});
  }
  catch(error){return caught(error);}
}
