import { clearSessionCookie,deleteCurrentSession } from "@/lib/auth-store";

export const runtime = "nodejs";

export async function POST(request: Request) {
  deleteCurrentSession(request);
  const headers = new Headers({"Cache-Control":"no-store"});
  headers.append("Set-Cookie",clearSessionCookie(request));
  return new Response(null,{status:204,headers});
}
