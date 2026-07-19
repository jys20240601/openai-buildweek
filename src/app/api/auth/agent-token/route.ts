import { currentUser,issueAgentToken } from "@/lib/auth-store";
export const runtime="nodejs";
export async function POST(request:Request){const user=currentUser(request);return user?Response.json(issueAgentToken(user.id),{status:201,headers:{"Cache-Control":"no-store"}}):Response.json({error:"Unauthorized"},{status:401});}
