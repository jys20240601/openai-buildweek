import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { database } from "@/lib/db";

type Value = string | number | bigint | Uint8Array | null;
type Row = Record<string, Value>;
export const CREDENTIAL_CLASSES = ["browser", "account-agent", "room-agent", "launch", "run"] as const;
export type CredentialClass = typeof CREDENTIAL_CLASSES[number];
export type CredentialOwner = { subjectUserId?: string; roomId?: string; memberId?: string };
export type CredentialMetadata = {
  id: string;
  credentialClass: CredentialClass;
  audience: string;
  subjectUserId: string | null;
  roomId: string | null;
  memberId: string | null;
  purpose: string;
  scopes: string[];
  label: string | null;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  consumedAt: string | null;
};
export type CredentialIssueInput = {
  credentialClass: CredentialClass;
  audience: string;
  subjectUserId?: string;
  roomId?: string;
  memberId?: string;
  purpose: string;
  scopes: string[];
  label?: string;
  createdAt?: string;
  expiresAt: string;
  secretPrefix?: string;
};
export type CredentialExpectation = {
  credentialClass: CredentialClass;
  audience: string;
  subjectUserId?: string;
  roomId?: string;
  memberId?: string;
  purpose: string;
  scopes: string[];
  at?: string;
};

const asString = (value: Value | undefined) => value == null ? "" : String(value);
const secretHash = (secret: string) => createHash("sha256").update(secret).digest("hex");
const nowIso = () => new Date().toISOString();
const validText = (value: string, max = 200) => !!value && value.length <= max && !/[\u0000-\u001f]/.test(value);

function parseScopes(value: Value | undefined) {
  try {
    const parsed: unknown = JSON.parse(asString(value));
    return Array.isArray(parsed) && parsed.every((item) => typeof item === "string") ? parsed as string[] : [];
  } catch {
    return [];
  }
}

function view(row: Row): CredentialMetadata {
  return {
    id: asString(row.id),
    credentialClass: asString(row.credential_class) as CredentialClass,
    audience: asString(row.audience),
    subjectUserId: asString(row.subject_user_id) || null,
    roomId: asString(row.room_id) || null,
    memberId: asString(row.member_id) || null,
    purpose: asString(row.purpose),
    scopes: parseScopes(row.scopes_json),
    label: asString(row.label) || null,
    createdAt: asString(row.created_at),
    expiresAt: asString(row.expires_at),
    lastUsedAt: asString(row.last_used_at) || null,
    revokedAt: asString(row.revoked_at) || null,
    consumedAt: asString(row.consumed_at) || null,
  };
}

function sameHash(left: string, right: string) {
  const a = Buffer.from(left, "hex"), b = Buffer.from(right, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

function ownerWhere(owner: CredentialOwner) {
  const clauses: string[] = [], values: string[] = [];
  if (owner.subjectUserId) { clauses.push("subject_user_id=?"); values.push(owner.subjectUserId); }
  if (owner.roomId) { clauses.push("room_id=?"); values.push(owner.roomId); }
  if (owner.memberId) { clauses.push("member_id=?"); values.push(owner.memberId); }
  if (!clauses.length) throw new Error("INVALID_OWNER");
  return { sql: clauses.join(" AND "), values };
}

export function issueCredential(input: CredentialIssueInput, connection: DatabaseSync = database()) {
  const createdAt = input.createdAt || nowIso();
  const prefix = input.secretPrefix || "ocx_";
  const scopes = [...new Set(input.scopes)].sort();
  if (!CREDENTIAL_CLASSES.includes(input.credentialClass) || !/^[a-z]{2,8}_$/.test(prefix) ||
    !validText(input.audience) || !validText(input.purpose) || input.expiresAt <= createdAt ||
    !scopes.length || scopes.some((scope) => !/^[a-z][a-z0-9.-]{1,79}$/.test(scope))) throw new Error("INVALID_CREDENTIAL");
  const secret = `${prefix}${randomBytes(32).toString("base64url")}`;
  const credential = {
    id: randomUUID(),
    credentialClass: input.credentialClass,
    audience: input.audience,
    subjectUserId: input.subjectUserId || null,
    roomId: input.roomId || null,
    memberId: input.memberId || null,
    purpose: input.purpose,
    scopes,
    label: input.label?.trim().slice(0, 100) || null,
    createdAt,
    expiresAt: input.expiresAt,
    lastUsedAt: null,
    revokedAt: null,
    consumedAt: null,
  } satisfies CredentialMetadata;
  connection.prepare(`INSERT INTO credentials(
    id,secret_hash,credential_class,audience,subject_user_id,room_id,member_id,purpose,scopes_json,label,created_at,expires_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    credential.id,secretHash(secret),credential.credentialClass,credential.audience,credential.subjectUserId,
    credential.roomId,credential.memberId,credential.purpose,JSON.stringify(scopes),credential.label,createdAt,input.expiresAt,
  );
  return { credential, secret };
}

export function credentialForSecret(secret: string, at = nowIso(), connection: DatabaseSync = database()) {
  if (!secret || secret.length > 256) return undefined;
  const hash = secretHash(secret);
  const row = connection.prepare(`SELECT * FROM credentials
    WHERE secret_hash=? AND revoked_at IS NULL AND consumed_at IS NULL AND expires_at>?`).get(hash,at) as Row | undefined;
  if (!row || !sameHash(hash,asString(row.secret_hash))) return undefined;
  return view(row);
}

export function credentialForSecretRecord(secret:string,connection:DatabaseSync=database()){
  if(!secret||secret.length>256)return undefined;
  const hash=secretHash(secret),row=connection.prepare("SELECT * FROM credentials WHERE secret_hash=?").get(hash) as Row|undefined;
  return row&&sameHash(hash,asString(row.secret_hash))?view(row):undefined;
}

export function authenticateCredential(secret: string, expected: CredentialExpectation, connection: DatabaseSync = database()) {
  const at = expected.at || nowIso();
  const credential = credentialForSecret(secret,at,connection);
  if (!credential || credential.credentialClass !== expected.credentialClass || credential.audience !== expected.audience ||
    credential.purpose !== expected.purpose || expected.subjectUserId !== undefined && credential.subjectUserId !== expected.subjectUserId ||
    expected.roomId !== undefined && credential.roomId !== expected.roomId ||
    expected.memberId !== undefined && credential.memberId !== expected.memberId ||
    expected.scopes.some((scope) => !credential.scopes.includes(scope))) return undefined;
  connection.prepare("UPDATE credentials SET last_used_at=? WHERE id=? AND revoked_at IS NULL").run(at,credential.id);
  return { ...credential, lastUsedAt: at };
}

export function consumeCredential(secret: string, expected: CredentialExpectation, consumedAt = nowIso(), connection: DatabaseSync = database()) {
  const credential = authenticateCredential(secret,{ ...expected, at: consumedAt },connection);
  if (!credential) return undefined;
  const changed = connection.prepare("UPDATE credentials SET consumed_at=? WHERE id=? AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>?")
    .run(consumedAt,credential.id,consumedAt);
  return Number(changed.changes) ? { ...credential, consumedAt } : undefined;
}

export function listCredentials(owner: CredentialOwner, connection: DatabaseSync = database()) {
  const where = ownerWhere(owner);
  return (connection.prepare(`SELECT * FROM credentials WHERE ${where.sql} ORDER BY created_at DESC,id DESC`).all(...where.values) as Row[]).map(view);
}

export function credentialById(credentialId:string,connection:DatabaseSync=database()){
  const row=connection.prepare("SELECT * FROM credentials WHERE id=?").get(credentialId) as Row|undefined;
  return row?view(row):undefined;
}

export function revokeCredential(credentialId: string, owner: CredentialOwner, revokedAt = nowIso(), connection: DatabaseSync = database()) {
  const where = ownerWhere(owner);
  const changed = connection.prepare(`UPDATE credentials SET revoked_at=? WHERE id=? AND ${where.sql} AND revoked_at IS NULL`)
    .run(revokedAt,credentialId,...where.values);
  return Number(changed.changes) > 0;
}

export function revokeCredentials(owner: CredentialOwner, input: { credentialClass?: CredentialClass; purpose?: string } = {}, revokedAt = nowIso(), connection: DatabaseSync = database()) {
  const where = ownerWhere(owner), clauses = [where.sql,"revoked_at IS NULL"], values: Array<string> = [...where.values];
  if (input.credentialClass) { clauses.push("credential_class=?"); values.push(input.credentialClass); }
  if (input.purpose) { clauses.push("purpose=?"); values.push(input.purpose); }
  return Number(connection.prepare(`UPDATE credentials SET revoked_at=? WHERE ${clauses.join(" AND ")}`).run(revokedAt,...values).changes);
}

export function revokeCredentialBySecret(secret: string, owner: CredentialOwner, revokedAt = nowIso(), connection: DatabaseSync = database()) {
  const credential = credentialForSecret(secret,revokedAt,connection);
  return !!credential && revokeCredential(credential.id,owner,revokedAt,connection);
}
