import { currentUser } from "@/lib/auth-store";
import { getPostDraft } from "@/lib/post-store";
export const runtime="nodejs";
export async function GET(request:Request,{params}:{params:Promise<{draftId:string}>}){const user=currentUser(request);if(!user)return Response.json({error:"Unauthorized"},{status:401});const draft=getPostDraft(user.id,(await params).draftId);return draft?Response.json({draft},{headers:{"Cache-Control":"no-store"}}):Response.json({error:"Draft not found"},{status:404});}
