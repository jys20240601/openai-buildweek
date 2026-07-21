import { decideArtifactPublication } from "@/lib/collab-store";
import { authorize,body,caught,fail,text,writeCommandId } from "../../../../_shared";

export const runtime="nodejs";

export async function POST(request:Request,{params}:{params:Promise<{code:string;artifactId:string}>}){
  try{
    const {code,artifactId}=await params,auth=authorize(request,code,"artifact.publish");
    if(auth instanceof Response)return auth;
    const input=await body(request,16*1024),decision=text(input,"decision",40),expectedArtifactVersion=input.expectedArtifactVersion,expectedDecisionVersion=input.expectedDecisionVersion;
    if(!["publish","reject","request_revision"].includes(decision)||!Number.isSafeInteger(expectedArtifactVersion)||Number(expectedArtifactVersion)<1
      ||!Number.isSafeInteger(expectedDecisionVersion)||Number(expectedDecisionVersion)<0)return fail("Invalid publication decision",400);
    const outcome=decideArtifactPublication(auth,artifactId,{
      decision:decision as "publish"|"reject"|"request_revision",note:text(input,"note",2000,false)||undefined,
      limitations:text(input,"limitations",2000,false)||undefined,expectedArtifactVersion:Number(expectedArtifactVersion),
      expectedDecisionVersion:Number(expectedDecisionVersion),commandId:writeCommandId(request,input,undefined,true),
    });
    return outcome?Response.json(outcome):fail("Artifact not found",404);
  }catch(error){return caught(error);}
}
