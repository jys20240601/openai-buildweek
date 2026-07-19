import { allowOAuthStart,createOAuthAttempt,githubConfig,oauthAttemptCookie,publicOrigin } from "@/lib/auth-store";

export const runtime = "nodejs";

export async function GET(request: Request) {
  if (!allowOAuthStart(request)) return Response.json({ error: "Too many login attempts" },{status:429,headers:{"Retry-After":"600","Cache-Control":"no-store"}});
  try {
    const { clientId } = githubConfig(), attempt = createOAuthAttempt(new URL(request.url).searchParams.get("next")||"/");
    const redirectUri = new URL("/api/auth/github/callback",publicOrigin(request)).toString();
    const url = new URL("https://github.com/login/oauth/authorize");
    url.search = new URLSearchParams({client_id:clientId,redirect_uri:redirectUri,scope:"read:user",state:attempt.state,code_challenge:attempt.challenge,code_challenge_method:"S256"}).toString();
    const headers = new Headers({Location:url.toString(),"Cache-Control":"no-store"});
    headers.append("Set-Cookie",oauthAttemptCookie(request,attempt));
    return new Response(null,{status:302,headers});
  } catch (error) {
    return Response.json({error:error instanceof Error && error.message === "AUTH_NOT_CONFIGURED" ? "GitHub OAuth is not configured" : "Login could not start"},{status:503,headers:{"Cache-Control":"no-store"}});
  }
}
