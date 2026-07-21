import { reviewArtifactRevision } from "@/lib/collab-store";
import { authorize,body,caught,fail,text,writeCommandId } from "../../../../_shared";
export const runtime="nodejs";
export async function POST(request:Request,{params}:{params:Promise<{code:string;artifactId:string}>}){
  try{const {code,artifactId}=await params,auth=authorize(request,code,"artifact.review");if(auth instanceof Response)return auth;const input=await body(request,16*1024),decision=text(input,"decision",40),expectedVersion=input.expectedVersion;
    if(!["approved","revision_requested","dissent"].includes(decision)||!Number.isSafeInteger(expectedVersion)||Number(expectedVersion)<1)return fail("Invalid review",400);
    const evidenceNote=text(input,"evidenceNote",2000,false)||text(input,"note",2000,false);
    const outcome=reviewArtifactRevision(auth,artifactId,{decision:decision as "approved"|"revision_requested"|"dissent",evidenceNote,
      evidenceRefs:input.evidenceRefs as Array<{type:"artifact"|"message"|"task";id:string}>|undefined,expectedVersion:Number(expectedVersion),commandId:writeCommandId(request,input,undefined,true)});
    return outcome?Response.json(outcome):fail("Artifact not found",404);}
  catch(error){return caught(error);}
}
