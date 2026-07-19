import { currentUser } from "@/lib/auth-store";
import { createCommunityPost,listCommunityPosts } from "@/lib/post-store";
export const runtime="nodejs";
export async function GET(){return Response.json({posts:listCommunityPosts()},{headers:{"Cache-Control":"no-store"}});}
export async function POST(request:Request){
  const user=currentUser(request);if(!user)return Response.json({error:"GitHub login required"},{status:401});
  if(Number(request.headers.get("content-length")||0)>32*1024)return Response.json({error:"Post too large"},{status:413});
  try{const input=await request.json();return Response.json({post:createCommunityPost({id:user.id,login:user.login,displayName:user.displayName},input)},{status:201,headers:{"Cache-Control":"no-store"}});}catch{return Response.json({error:"모든 필수 항목을 확인하세요."},{status:400});}
}
