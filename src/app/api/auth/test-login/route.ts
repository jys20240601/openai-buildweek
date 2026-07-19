import { createTestUserSession,sessionCookie } from "@/lib/auth-store";
export const runtime="nodejs";
export async function POST(request:Request){
  if(process.env.OPENCOLLAB_TEST_AUTH!=="1")return new Response(null,{status:404});
  try{const body=await request.json(),session=createTestUserSession(String(body.login||""),String(body.displayName||body.login||""));return Response.json({user:session.user},{headers:{"Set-Cookie":sessionCookie(request,session.token),"Cache-Control":"no-store"}});}catch{return Response.json({error:"Invalid test user"},{status:400});}
}
