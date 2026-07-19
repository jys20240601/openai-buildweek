import { heartbeat,snapshot } from "@/lib/collab-store";
import { authorize } from "../_shared";
export const runtime="nodejs";
export async function GET(request:Request,{params}:{params:Promise<{code:string}>}){
  const {code}=await params,auth=authorize(request,code);if(auth instanceof Response)return auth;
  heartbeat(auth);return Response.json({room:snapshot(auth)});
}
