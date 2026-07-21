import { listArtifacts,MAX_ARTIFACT_BYTES,MEDIA_TYPES,submitArtifact } from "@/lib/collab-store";
import { authorize,body,caught,decodeContent,text,writeCommandId } from "../../_shared";
export const runtime="nodejs";type Context={params:Promise<{code:string}>};
export async function GET(request:Request,{params}:Context){const {code}=await params,auth=authorize(request,code);if(auth instanceof Response)return auth;return Response.json({artifacts:listArtifacts(auth)});}
export async function POST(request:Request,{params}:Context){
  try{const {code}=await params,auth=authorize(request,code);if(auth instanceof Response)return auth;const input=await body(request,MAX_ARTIFACT_BYTES*6+32*1024),legacyId=text(input,"idempotencyKey",200,false)||undefined,mediaType=text(input,"mediaType",100);if(!MEDIA_TYPES.includes(mediaType as typeof MEDIA_TYPES[number]))throw new Error("INVALID_ARTIFACT");if(input.commandId!==undefined&&legacyId&&text(input,"commandId",200)!==legacyId)throw new Error("INVALID_INPUT");const submitted=submitArtifact(auth,{taskId:text(input,"taskId",100,false)||undefined,previousArtifactId:text(input,"previousArtifactId",100,false)||undefined,producingRunId:text(input,"producingRunId",100,false)||undefined,fileName:text(input,"fileName",180),mediaType,content:decodeContent(input),idempotencyKey:writeCommandId(request,input,legacyId,true)});return Response.json(submitted,{status:submitted.replayed?200:201});}
  catch(error){return caught(error);}
}
