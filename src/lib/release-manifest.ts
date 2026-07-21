import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  SUPPORTED_CONNECTOR_RANGE,
  SUPPORTED_RUNTIMES,
} from "@/lib/connector-session-store";
import { database } from "@/lib/db";

export const RELEASE_VERSION_KEYS = [
  "app",
  "connector",
  "node",
  "codex",
  "modelPolicy",
  "schema",
  "rubric",
] as const;
export const RELEASE_CHECK_KEYS = [
  "application",
  "database",
  "artifactStorage",
  "connectorCompatibility",
  "publicOrigin",
] as const;
export const RELEASE_STATES = ["ready", "partial", "stale", "unavailable", "not_frozen"] as const;
export const RELEASE_CHECK_STATES = ["ready", "failed", "unknown", "stale"] as const;
export const RELEASE_READINESS_MAX_AGE_MS = 5 * 60_000;

export type ReleaseVersionKey = typeof RELEASE_VERSION_KEYS[number];
export type ReleaseCheckKey = typeof RELEASE_CHECK_KEYS[number];
export type ReleaseState = typeof RELEASE_STATES[number];
export type ReleaseCheckState = typeof RELEASE_CHECK_STATES[number];
export type ReleaseVersions = Record<ReleaseVersionKey, string | null>;
export type PublicReleaseSnapshot = {
  state: ReleaseState;
  releaseId: string | null;
  observedAt: string | null;
  versions: ReleaseVersions;
  checks: Array<{ key: ReleaseCheckKey; state: ReleaseCheckState; explanationKey: string }>;
};

type ReleaseManifest = {
  schemaVersion: 1;
  releaseId: string;
  frozen: boolean;
  createdAt: string;
  frozenAt: string | null;
  sourceCommit: string;
  buildId: string;
  versions: Record<ReleaseVersionKey, string>;
  compatibility: { node: string; codex: string; connector: string };
};
type ReadinessSnapshot = {
  schemaVersion: 1;
  releaseId: string;
  observedAt: string;
  checks: Record<ReleaseCheckKey, { state: ReleaseCheckState }>;
};

type ReadOptions = {
  connection?: DatabaseSync;
  manifestPath?: string;
  readinessPath?: string;
  now?: number;
};

const MANIFEST_KEYS = [
  "schemaVersion",
  "releaseId",
  "frozen",
  "createdAt",
  "frozenAt",
  "sourceCommit",
  "buildId",
  "versions",
  "compatibility",
] as const;
const READINESS_KEYS = ["schemaVersion", "releaseId", "observedAt", "checks"] as const;
const COMPATIBILITY_KEYS = ["node", "codex", "connector"] as const;
const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._+:-]{0,199}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const SOURCE_COMMIT_PATTERN = /^[a-f0-9]{40}$/;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const codexRange = SUPPORTED_RUNTIMES.find((runtime) => runtime.name === "codex")!;
const EXPECTED_COMPATIBILITY = {
  node: ">=22.16.0 <25.0.0",
  codex: `>=${codexRange.minimumVersion} <${codexRange.maximumVersionExclusive}`,
  connector: `>=${SUPPORTED_CONNECTOR_RANGE.minimumVersion} <${SUPPORTED_CONNECTOR_RANGE.maximumVersionExclusive}`,
} as const;

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function exactKeys(value: Record<string, unknown>, expected: readonly string[]) {
  const actual = Object.keys(value).sort();
  return actual.length === expected.length && actual.every((key, index) => key === [...expected].sort()[index]);
}

function bounded(value: unknown, maximum = 200) {
  if (typeof value !== "string") return undefined;
  const normalized = value.normalize("NFC").trim();
  if (!normalized || [...normalized].length > maximum || /[\u0000-\u001f\u007f]/.test(normalized)) return undefined;
  return normalized;
}

function iso(value: unknown) {
  const text = bounded(value, 40);
  if (!text || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(text) || !Number.isFinite(Date.parse(text))) return undefined;
  return text;
}

function identifier(value: unknown) {
  const text = bounded(value);
  return text && IDENTIFIER_PATTERN.test(text) ? text : undefined;
}

function nullVersions(): ReleaseVersions {
  return Object.fromEntries(RELEASE_VERSION_KEYS.map((key) => [key, null])) as ReleaseVersions;
}

function unknownChecks() {
  return RELEASE_CHECK_KEYS.map((key) => ({ key, state: "unknown" as const, explanationKey: `${key}.unknown` }));
}

function manifestFilePath() {
  return resolve(/*turbopackIgnore: true*/ process.env.WEDIG_RELEASE_MANIFEST_PATH || "release/wedig-release.json");
}

function readinessFilePath() {
  return resolve(/*turbopackIgnore: true*/ process.env.WEDIG_READINESS_PATH || ".data/wedig-readiness.json");
}

function readUtf8(path: string) {
  try {
    return readFileSync(/*turbopackIgnore: true*/ path, "utf8");
  } catch {
    return undefined;
  }
}

export function parseReleaseManifest(value: unknown): ReleaseManifest | undefined {
  const root = record(value);
  if (!root || !exactKeys(root, MANIFEST_KEYS) || root.schemaVersion !== 1 || typeof root.frozen !== "boolean") return undefined;
  const releaseId = identifier(root.releaseId), createdAt = iso(root.createdAt), sourceCommit = bounded(root.sourceCommit, 40), buildId = identifier(root.buildId);
  const frozenAt = root.frozenAt === null ? null : iso(root.frozenAt);
  const versionsInput = record(root.versions), compatibilityInput = record(root.compatibility);
  if (!releaseId || !createdAt || !sourceCommit || !SOURCE_COMMIT_PATTERN.test(sourceCommit) || !buildId || frozenAt === undefined ||
    !versionsInput || !exactKeys(versionsInput, RELEASE_VERSION_KEYS) || !compatibilityInput || !exactKeys(compatibilityInput, COMPATIBILITY_KEYS) ||
    root.frozen !== (frozenAt !== null)) return undefined;
  const versions = {} as Record<ReleaseVersionKey, string>;
  for (const key of RELEASE_VERSION_KEYS) {
    const version = bounded(versionsInput[key]);
    if (!version) return undefined;
    versions[key] = version;
  }
  const compatibility = {
    node: bounded(compatibilityInput.node),
    codex: bounded(compatibilityInput.codex),
    connector: bounded(compatibilityInput.connector),
  };
  if (compatibility.node !== EXPECTED_COMPATIBILITY.node || compatibility.codex !== EXPECTED_COMPATIBILITY.codex ||
    compatibility.connector !== EXPECTED_COMPATIBILITY.connector) return undefined;
  return {
    schemaVersion: 1,
    releaseId,
    frozen: root.frozen,
    createdAt,
    frozenAt,
    sourceCommit,
    buildId,
    versions,
    compatibility: compatibility as ReleaseManifest["compatibility"],
  };
}

function readManifest(path: string) {
  const source = readUtf8(path), detached = readUtf8(`${path}.sha256`)?.trim().toLowerCase();
  if (!source || !detached || !SHA256_PATTERN.test(detached) || createHash("sha256").update(source).digest("hex") !== detached) return undefined;
  try {
    return parseReleaseManifest(JSON.parse(source));
  } catch {
    return undefined;
  }
}

function parseReadiness(value: unknown): ReadinessSnapshot | undefined {
  const root = record(value), checksInput = root ? record(root.checks) : undefined;
  if (!root || !exactKeys(root, READINESS_KEYS) || root.schemaVersion !== 1 || !checksInput || !exactKeys(checksInput, RELEASE_CHECK_KEYS)) return undefined;
  const releaseId = identifier(root.releaseId), observedAt = iso(root.observedAt);
  if (!releaseId || !observedAt) return undefined;
  const checks = {} as Record<ReleaseCheckKey, { state: ReleaseCheckState }>;
  for (const key of RELEASE_CHECK_KEYS) {
    const check = record(checksInput[key]);
    if (!check || !exactKeys(check, ["state"]) || !RELEASE_CHECK_STATES.includes(check.state as ReleaseCheckState)) return undefined;
    checks[key] = { state: check.state as ReleaseCheckState };
  }
  return { schemaVersion: 1, releaseId, observedAt, checks };
}

function readReadiness(path: string) {
  const source = readUtf8(path);
  if (!source) return undefined;
  try {
    return parseReadiness(JSON.parse(source));
  } catch {
    return undefined;
  }
}

function evidenceMatches(postSlug: string, releaseId: string, connection: DatabaseSync) {
  const room = connection.prepare("SELECT id FROM rooms WHERE post_slug=?").get(postSlug) as { id?: string } | undefined;
  if (!room?.id) return false;
  const rows = connection.prepare(`SELECT a.id,a.release_id releaseId,COALESCE(a.lineage_id,a.id) lineageId,a.revision_number revisionNumber FROM artifacts a
    WHERE a.room_id=? AND EXISTS(SELECT 1 FROM artifact_publication_decisions p WHERE p.artifact_id=a.id AND p.decision='publish'
      AND p.artifact_version=a.version
      AND p.decision_version=(SELECT MAX(latest.decision_version) FROM artifact_publication_decisions latest WHERE latest.artifact_id=a.id))
    ORDER BY COALESCE(a.lineage_id,a.id),a.revision_number DESC,a.created_at DESC,a.id DESC`).all(room.id) as Array<{
      releaseId?: string | null;
      lineageId: string;
    }>;
  const effective = new Map<string, { releaseId?: string | null }>();
  for (const row of rows) if (!effective.has(row.lineageId)) effective.set(row.lineageId, row);
  return effective.size > 0 && [...effective.values()].every((row) => row.releaseId === releaseId);
}

export function currentArtifactReleaseId(path = manifestFilePath()) {
  return readManifest(path)?.releaseId ?? null;
}

export function validReleaseSlug(value: string) {
  return value.length <= 160 && SLUG_PATTERN.test(value);
}

export function readPublicRelease(postSlug: string, options: ReadOptions = {}): PublicReleaseSnapshot {
  const connection = options.connection ?? database();
  const manifest = readManifest(resolve(/*turbopackIgnore: true*/ options.manifestPath ?? manifestFilePath()));
  if (!manifest) return { state: "not_frozen", releaseId: null, observedAt: null, versions: nullVersions(), checks: unknownChecks() };

  const readiness = readReadiness(resolve(/*turbopackIgnore: true*/ options.readinessPath ?? readinessFilePath()));
  const readinessMatches = readiness?.releaseId === manifest.releaseId;
  const now = options.now ?? Date.now();
  const observedAt = readinessMatches ? readiness.observedAt : null;
  const observedTime = observedAt ? Date.parse(observedAt) : Number.NaN;
  const stale = Number.isFinite(observedTime) && (observedTime > now + 30_000 || now - observedTime > RELEASE_READINESS_MAX_AGE_MS);
  const checks = RELEASE_CHECK_KEYS.map((key) => {
    const sourceState = readinessMatches ? readiness!.checks[key].state : "unknown";
    const state: ReleaseCheckState = stale && sourceState === "ready" ? "stale" : sourceState;
    return { key, state, explanationKey: `${key}.${state}` };
  });
  const relationMatches = evidenceMatches(postSlug, manifest.releaseId, connection);

  let state: ReleaseState;
  if (!manifest.frozen) state = "not_frozen";
  else if (checks.some((check) => check.state === "failed")) state = "unavailable";
  else if (checks.some((check) => check.state === "stale")) state = "stale";
  else if (!relationMatches || checks.some((check) => check.state === "unknown") || checks.length !== RELEASE_CHECK_KEYS.length) state = "partial";
  else state = "ready";

  return {
    state,
    releaseId: manifest.releaseId,
    observedAt,
    versions: { ...manifest.versions },
    checks,
  };
}
