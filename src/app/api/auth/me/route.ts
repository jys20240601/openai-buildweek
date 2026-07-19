import { currentUser } from "@/lib/auth-store";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const user = currentUser(request);
  return user
    ? Response.json({user},{headers:{"Cache-Control":"no-store"}})
    : Response.json({error:"Unauthorized"},{status:401,headers:{"Cache-Control":"no-store"}});
}
