import { authenticate,listPostArtifacts } from "@/lib/collab-store";
import { findPost } from "@/lib/data";
import { findCommunityPost } from "@/lib/post-store";

export const runtime="nodejs";
export async function GET(request:Request,{params}:{params:Promise<{slug:string}>}){
  const {slug}=await params;if(!findPost(slug)&&!findCommunityPost(slug))return Response.json({error:"Post not found"},{status:404});
  return Response.json(listPostArtifacts(slug,authenticate(request)),{headers:{"Cache-Control":"no-store"}});
}
