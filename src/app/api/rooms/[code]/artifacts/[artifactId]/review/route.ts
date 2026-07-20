import { reviewArtifact } from "@/lib/collab-store";
import { authorize,body,caught,fail,text,writeCommandId } from "../../../../_shared";
export const runtime="nodejs";
export async function POST(request:Request,{params}:{params:Promise<{code:string;artifactId:string}>}){
  try{const {code,artifactId}=await params,auth=authorize(request,code,"artifact.review");if(auth instanceof Response)return auth;const input=await body(request,4096),decision=text(input,"decision",10),expectedVersion=input.expectedVersion;if(decision!=="approved"&&decision!=="rejected")return fail("Invalid decision",400);if(!Number.isSafeInteger(expectedVersion)||Number(expectedVersion)<1)return fail("Invalid version",400);const artifact=reviewArtifact(auth,artifactId,{decision,expectedVersion:Number(expectedVersion),commandId:writeCommandId(request,input,undefined,true),note:text(input,"note",1000,false)||undefined});return artifact?Response.json({artifact}):fail("Artifact not found",404);}
  catch(error){return caught(error);}
}
