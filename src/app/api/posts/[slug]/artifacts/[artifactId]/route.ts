import { getPostArtifactFile,MEDIA_TYPES } from "@/lib/collab-store";
import { findPost } from "@/lib/data";
import { findCommunityPost } from "@/lib/post-store";

export const runtime="nodejs";
export async function GET(request:Request,{params}:{params:Promise<{slug:string;artifactId:string}>}){
  const {slug,artifactId}=await params;if(!findPost(slug)&&!findCommunityPost(slug))return Response.json({error:"Post not found"},{status:404});
  const file=getPostArtifactFile(slug,artifactId);if(!file)return Response.json({error:"Artifact not found"},{status:404});
  const encoded=encodeURIComponent(file.fileName).replace(/['()]/g,escape),known=MEDIA_TYPES.includes(file.mediaType as typeof MEDIA_TYPES[number]);
  const disposition=new URL(request.url).searchParams.has("download")||!known?"attachment":"inline";
  return new Response(file.bytes,{headers:{"Content-Type":known?file.mediaType:"application/octet-stream","Content-Length":String(file.bytes.length),"Content-Disposition":`${disposition}; filename*=UTF-8''${encoded}`,"X-Content-Type-Options":"nosniff","Cache-Control":"no-store","Digest":`sha-256=${Buffer.from(file.sha256,"hex").toString("base64")}`}});
}
