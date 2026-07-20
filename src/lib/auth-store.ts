import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { authenticateCredential, credentialForSecret, issueCredential, listCredentials, revokeCredential, revokeCredentialBySecret, revokeCredentials } from "@/lib/credential-store";
import { database } from "@/lib/db";

type Value = string | number | bigint | Uint8Array | null;
type Row = Record<string, Value>;
export type AuthUser = { id: string; githubId: string; login: string; displayName: string; avatarUrl: string };
export type GithubProfileInput = { id: number; login: string; name?: string | null; avatarUrl: string };
export type OAuthAttempt = { state: string; verifier: string; challenge: string; returnTo:string };

export const SESSION_COOKIE = "opencollab_session";
const OAUTH_COOKIE = "opencollab_oauth";
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const OAUTH_SECONDS = 10 * 60;
const START_LIMIT = 10;

const nowIso = () => new Date().toISOString();
const asString = (value: Value | undefined) => value == null ? "" : String(value);

const db = database;

function userView(row: Row): AuthUser {
  return {
    id: asString(row.id), githubId: asString(row.github_id), login: asString(row.login),
    displayName: asString(row.display_name), avatarUrl: asString(row.avatar_url),
  };
}

export function upsertGithubUserAndCreateSession(profile: GithubProfileInput) {
  if (!Number.isSafeInteger(profile.id) || profile.id <= 0 || !/^[A-Za-z0-9-]{1,39}$/.test(profile.login)) throw new Error("INVALID_GITHUB_PROFILE");
  const avatar = new URL(profile.avatarUrl);
  if (avatar.protocol !== "https:" || profile.avatarUrl.length > 2048) throw new Error("INVALID_GITHUB_PROFILE");
  const githubId = String(profile.id), login = profile.login, displayName = profile.name?.trim().slice(0, 100) || login;
  const createdAt = nowIso(), expiresAt = new Date(Date.now() + SESSION_SECONDS * 1000).toISOString();
  db().exec("BEGIN IMMEDIATE");
  try {
    db().prepare(`INSERT INTO users(id,github_id,login,display_name,avatar_url,created_at,updated_at) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(github_id) DO UPDATE SET login=excluded.login,display_name=excluded.display_name,
      avatar_url=excluded.avatar_url,updated_at=excluded.updated_at`)
      .run(randomUUID(),githubId,login,displayName,profile.avatarUrl,createdAt,createdAt);
    const row = db().prepare("SELECT * FROM users WHERE github_id=?").get(githubId) as Row;
    const issued = issueCredential({ credentialClass:"browser",audience:"account",subjectUserId:asString(row.id),purpose:"web-session",scopes:["account.read","credential.manage"],createdAt,expiresAt,secretPrefix:"oas_" },db());
    db().exec("COMMIT");
    return { user: userView(row), token:issued.secret, expiresAt };
  } catch (error) { try { db().exec("ROLLBACK"); } catch {} throw error; }
}

function cookieValue(request: Request, name: string) {
  for (const part of (request.headers.get("cookie") || "").split(";")) {
    const index = part.indexOf("=");
    if (index >= 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return "";
}

export function currentUser(request: Request): AuthUser | null {
  const token = cookieValue(request, SESSION_COOKIE);
  if (!/^oas_[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const credential=credentialForSecret(token);
  if(!credential?.subjectUserId)return null;
  const authenticated=authenticateCredential(token,{credentialClass:"browser",audience:"account",subjectUserId:credential.subjectUserId,purpose:"web-session",scopes:["account.read"]});
  const row = authenticated ? db().prepare("SELECT * FROM users WHERE id=?").get(authenticated.subjectUserId) as Row|undefined : undefined;
  return row ? userView(row) : null;
}

export function deleteCurrentSession(request: Request) {
  const token = cookieValue(request, SESSION_COOKIE);
  const credential=/^oas_[A-Za-z0-9_-]{43}$/.test(token)?credentialForSecret(token):undefined;
  if(credential?.subjectUserId)revokeCredentialBySecret(token,{subjectUserId:credential.subjectUserId});
}

export function issueAgentToken(userId:string){
  const createdAt=nowIso(),expiresAt=new Date(Date.now()+30*24*60*60*1000).toISOString();
  const issued=issueCredential({credentialClass:"account-agent",audience:"account",subjectUserId:userId,purpose:"account-agent",scopes:["draft.write"],createdAt,expiresAt,secretPrefix:"ocu_"});
  return{token:issued.secret,credentialId:issued.credential.id,expiresAt};
}

export function currentAgentUser(request:Request):AuthUser|null{
  const header=request.headers.get("authorization")||"";if(!header.startsWith("Bearer "))return null;const token=header.slice(7).trim();
  if(!/^ocu_[A-Za-z0-9_-]{43}$/.test(token))return null;
  const credential=credentialForSecret(token);if(!credential?.subjectUserId)return null;
  const authenticated=authenticateCredential(token,{credentialClass:"account-agent",audience:"account",subjectUserId:credential.subjectUserId,purpose:"account-agent",scopes:["draft.write"]});
  const row=authenticated?db().prepare("SELECT * FROM users WHERE id=?").get(authenticated.subjectUserId) as Row|undefined:undefined;
  return row?userView(row):null;
}

export function createTestUserSession(login:string,displayName:string){
  if(process.env.OPENCOLLAB_TEST_AUTH!=="1"||!/^[a-z0-9-]{2,39}$/.test(login))throw new Error("NOT_FOUND");
  const now=nowIso(),githubId=`test-${login}`,id=randomUUID(),expiresAt=new Date(Date.now()+SESSION_SECONDS*1000).toISOString();
  db().exec("BEGIN IMMEDIATE");try{
    db().prepare(`INSERT INTO users(id,github_id,login,display_name,avatar_url,created_at,updated_at) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(github_id) DO UPDATE SET display_name=excluded.display_name,updated_at=excluded.updated_at`).run(id,githubId,login,displayName.slice(0,100)||login,"",now,now);
    const user=userView(db().prepare("SELECT * FROM users WHERE github_id=?").get(githubId) as Row);
    const issued=issueCredential({credentialClass:"browser",audience:"account",subjectUserId:user.id,purpose:"web-session",scopes:["account.read","credential.manage"],createdAt:now,expiresAt,secretPrefix:"oas_"},db());
    db().exec("COMMIT");return{user,token:issued.secret};
  }catch(error){try{db().exec("ROLLBACK");}catch{}throw error;}
}

export function accountCredentials(request:Request,userId:string){
  const token=cookieValue(request,SESSION_COOKIE);
  const current=credentialForSecret(token);
  if(current?.credentialClass!=="browser"||current.subjectUserId!==userId||!current.scopes.includes("credential.manage"))throw new Error("FORBIDDEN");
  return listCredentials({subjectUserId:userId}).map((credential)=>({...credential,current:credential.id===current?.id}));
}

export function revokeAccountCredential(request:Request,userId:string,credentialId:string,all=false){
  accountCredentials(request,userId);
  return all?revokeCredentials({subjectUserId:userId}):revokeCredential(credentialId,{subjectUserId:userId})?1:0;
}

const safeReturnTo=(value:string)=>{try{const decoded=decodeURIComponent(value);return value.startsWith("/")&&!decoded.startsWith("//")&&!/[\\\r\n]/.test(decoded)&&value.length<=500?value:"/";}catch{return "/";}};
export function createOAuthAttempt(returnTo="/"): OAuthAttempt {
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  return { state, verifier, challenge: createHash("sha256").update(verifier).digest("base64url"), returnTo:safeReturnTo(returnTo) };
}

function sameSecret(left: string, right: string) {
  const a = Buffer.from(left), b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function readOAuthAttempt(request: Request, state: string): OAuthAttempt | null {
  const [storedState, verifier, encodedReturnTo, extra] = cookieValue(request, OAUTH_COOKIE).split(".");
  if (extra !== undefined || !/^[A-Za-z0-9_-]{43}$/.test(storedState || "") || !/^[A-Za-z0-9_-]{43}$/.test(verifier || "") || !sameSecret(storedState, state)) return null;
  let returnTo="/";try{returnTo=safeReturnTo(Buffer.from(encodedReturnTo||"","base64url").toString("utf8"));}catch{}
  return { state: storedState, verifier, challenge: createHash("sha256").update(verifier).digest("base64url"), returnTo };
}

export function isSecureRequest(request: Request) {
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",", 1)[0].trim().toLowerCase();
  return forwarded === "https" || new URL(request.url).protocol === "https:";
}

export function publicOrigin(request: Request) {
  const url = new URL(request.url);
  const protocol = isSecureRequest(request) ? "https:" : url.protocol;
  const host = request.headers.get("x-forwarded-host")?.split(",", 1)[0].trim() || url.host;
  return new URL(`${protocol}//${host}`).origin;
}

function serializeCookie(name: string, value: string, request: Request, maxAge: number, path: string) {
  const expires = new Date(maxAge ? Date.now() + maxAge * 1000 : 0).toUTCString();
  return `${name}=${value}; Path=${path}; Max-Age=${maxAge}; Expires=${expires}; HttpOnly; SameSite=Lax${isSecureRequest(request) ? "; Secure" : ""}`;
}

export const oauthAttemptCookie = (request: Request, attempt: OAuthAttempt) => serializeCookie(OAUTH_COOKIE, `${attempt.state}.${attempt.verifier}.${Buffer.from(attempt.returnTo).toString("base64url")}`, request, OAUTH_SECONDS, "/api/auth/github/callback");
export const clearOAuthCookie = (request: Request) => serializeCookie(OAUTH_COOKIE, "", request, 0, "/api/auth/github/callback");
export const sessionCookie = (request: Request, token: string) => serializeCookie(SESSION_COOKIE, token, request, SESSION_SECONDS, "/");
export const clearSessionCookie = (request: Request) => serializeCookie(SESSION_COOKIE, "", request, 0, "/");

export function githubConfig() {
  const clientId = process.env.GITHUB_CLIENT_ID?.trim(), clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) throw new Error("AUTH_NOT_CONFIGURED");
  return { clientId, clientSecret };
}

type RateBucket = { startedAt: number; count: number };
const runtime = globalThis as typeof globalThis & { __openCollabOAuthStarts?: Map<string, RateBucket> };
const starts = runtime.__openCollabOAuthStarts ??= new Map<string, RateBucket>();

export function allowOAuthStart(request: Request) {
  const now = Date.now(), windowMs = 10 * 60 * 1000;
  if (starts.size > 500) for (const [ip,bucket] of starts) if (now - bucket.startedAt >= windowMs) starts.delete(ip);
  const key = (request.headers.get("x-forwarded-for")?.split(",", 1)[0] || request.headers.get("x-real-ip") || "local").trim().slice(0, 100);
  const current = starts.get(key);
  if (!current || now - current.startedAt >= windowMs) { starts.set(key,{startedAt:now,count:1}); return true; }
  if (current.count >= START_LIMIT) return false;
  current.count += 1;
  return true;
}
