import { fail } from "@/app/api/rooms/_shared";
import { findPost } from "@/lib/data";
import { postMembershipStatus } from "@/lib/collab-store";
import { findCommunityPost } from "@/lib/post-store";

export const runtime="nodejs";
export async function GET(request:Request,{params}:{params:Promise<{slug:string}>}){
  const {slug}=await params;if(!findPost(slug)&&!findCommunityPost(slug))return fail("Post not found",404);
  const header=request.headers.get("authorization")||"",status=postMembershipStatus(slug,header.startsWith("Bearer ")?header.slice(7).trim():"");
  return status?Response.json(status,{headers:{"Cache-Control":"no-store"}}):fail("Unauthorized",401);
}
