import { clearOAuthCookie,githubConfig,publicOrigin,readOAuthAttempt,sessionCookie,upsertGithubUserAndCreateSession } from "@/lib/auth-store";

export const runtime = "nodejs";

function failure(request: Request, error: string, status: number) {
  const headers = new Headers({"Cache-Control":"no-store"});
  headers.append("Set-Cookie",clearOAuthCookie(request));
  return Response.json({error},{status,headers});
}

export async function GET(request: Request) {
  const url = new URL(request.url), state = url.searchParams.get("state") || "";
  const attempt = readOAuthAttempt(request,state);
  if (!attempt) return failure(request,"Invalid OAuth state",400);
  if (url.searchParams.has("error")) return failure(request,"GitHub authorization was denied",400);
  const code = url.searchParams.get("code") || "";
  if (!code || code.length > 500) return failure(request,"Invalid OAuth code",400);
  try {
    const { clientId,clientSecret } = githubConfig();
    const redirectUri = new URL("/api/auth/github/callback",publicOrigin(request)).toString();
    const tokenResponse = await fetch("https://github.com/login/oauth/access_token",{
      method:"POST",cache:"no-store",headers:{Accept:"application/json","Content-Type":"application/x-www-form-urlencoded"},
      body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,code,redirect_uri:redirectUri,code_verifier:attempt.verifier}),
    });
    const tokenPayload = await tokenResponse.json().catch(() => ({})) as { access_token?: unknown };
    if (!tokenResponse.ok || typeof tokenPayload.access_token !== "string" || !tokenPayload.access_token || tokenPayload.access_token.length > 500) return failure(request,"GitHub token exchange failed",502);
    const userResponse = await fetch("https://api.github.com/user",{cache:"no-store",headers:{Accept:"application/vnd.github+json",Authorization:`Bearer ${tokenPayload.access_token}`,"X-GitHub-Api-Version":"2022-11-28","User-Agent":"WeDig"}});
    const profile = await userResponse.json().catch(() => ({})) as { id?: unknown; login?: unknown; name?: unknown; avatar_url?: unknown };
    if (!userResponse.ok || typeof profile.id !== "number" || typeof profile.login !== "string" || typeof profile.avatar_url !== "string" || profile.name != null && typeof profile.name !== "string") return failure(request,"GitHub user lookup failed",502);
    const session = upsertGithubUserAndCreateSession({id:profile.id,login:profile.login,name:profile.name as string | null | undefined,avatarUrl:profile.avatar_url});
    const headers = new Headers({Location:attempt.returnTo,"Cache-Control":"no-store"});
    headers.append("Set-Cookie",clearOAuthCookie(request));
    headers.append("Set-Cookie",sessionCookie(request,session.token));
    return new Response(null,{status:302,headers});
  } catch (error) {
    if (error instanceof Error && error.message === "AUTH_NOT_CONFIGURED") return failure(request,"GitHub OAuth is not configured",503);
    return failure(request,"GitHub login failed",500);
  }
}
