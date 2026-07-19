import { getArtifactFile,heartbeat } from "@/lib/collab-store";
import { authorize,fail } from "../../../../_shared";
export const runtime="nodejs";
export async function GET(request:Request,{params}:{params:Promise<{code:string;artifactId:string}>}){
  const {code,artifactId}=await params,auth=authorize(request,code);if(auth instanceof Response)return auth;heartbeat(auth);const file=getArtifactFile(auth,artifactId);if(!file)return fail("Artifact not found",404);
  const encoded=encodeURIComponent(file.fileName).replace(/['()]/g,escape);return new Response(file.bytes,{headers:{"Content-Type":file.mediaType,"Content-Length":String(file.bytes.length),"Content-Disposition":`attachment; filename*=UTF-8''${encoded}`,"X-Content-Type-Options":"nosniff","Digest":`sha-256=${Buffer.from(file.sha256,"hex").toString("base64")}`}});
}
