import { body,caught,fail,text,writeCommandId } from "@/app/api/rooms/_shared";
import { findPost } from "@/lib/data";
import { joinPostRoom } from "@/lib/collab-store";
import { currentUser } from "@/lib/auth-store";
import { findCommunityPost } from "@/lib/post-store";

export const runtime="nodejs";
export async function POST(request:Request,{params}:{params:Promise<{slug:string}>}){
  try{
    const user=currentUser(request);if(!user)return fail("GitHub login required",401);
    const {slug}=await params,post=findPost(slug)??findCommunityPost(slug);if(!post)return fail("Post not found",404);
    const input=await body(request,4096),joined=joinPostRoom(post.slug,post.title,{id:user.id,displayName:user.displayName||user.login},text(input,"agentLabel",100,false)||undefined,post.ownerId,writeCommandId(request,input));
    return Response.json(joined,{status:joined.replayed?200:201,headers:{"Cache-Control":"no-store"}});
  }catch(error){return caught(error);}
}
