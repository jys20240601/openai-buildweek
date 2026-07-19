import { heartbeat,reviewArtifact } from "@/lib/collab-store";
import { authorize,body,caught,fail,text } from "../../../../_shared";
export const runtime="nodejs";
export async function POST(request:Request,{params}:{params:Promise<{code:string;artifactId:string}>}){
  try{const {code,artifactId}=await params,auth=authorize(request,code);if(auth instanceof Response)return auth;const input=await body(request,4096),decision=text(input,"decision",10);if(decision!=="approved"&&decision!=="rejected")return fail("Invalid decision",400);heartbeat(auth);const artifact=reviewArtifact(auth,artifactId,decision,text(input,"note",1000,false)||undefined);return artifact?Response.json({artifact}):fail("Artifact not found",404);}
  catch(error){return caught(error);}
}
