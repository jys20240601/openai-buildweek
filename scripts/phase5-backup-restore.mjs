import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const MANIFEST_NAME = "manifest.json";
const MANIFEST_DIGEST_NAME = "manifest.sha256";
const DATABASE_NAME = "database.sqlite";
const RESTORED_DATABASE_NAME = "opencollab.sqlite";
const SNAPSHOT_SCHEMA_VERSION = 1;
const PRODUCTION_PORT = 3108;
const SHA256_PATTERN = /^[a-f0-9]{64}$/u;
const TOP_LEVEL_KEYS = ["schemaVersion", "createdAt", "database", "artifacts", "representative"];
const DATABASE_KEYS = ["path", "byteSize", "sha256", "schemaVersion", "artifactRows", "integrity"];
const ARTIFACT_KEYS = ["artifactId", "roomId", "path", "originalName", "mediaType", "byteSize", "sha256"];
const REPRESENTATIVE_KEYS = ["artifactId", "postSlug", "path", "byteSize", "sha256"];
const SCRIPT_PATH = fileURLToPath(import.meta.url);
const SCRIPT_REPOSITORY_ROOT = path.resolve(path.dirname(SCRIPT_PATH), "..");

class CliError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function fail(code) {
  throw new CliError(code);
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function samePath(left, right) {
  const normalize = (value) => process.platform === "win32" ? path.resolve(value).toLowerCase() : path.resolve(value);
  return normalize(left) === normalize(right);
}

function exactPath(left, right) {
  return path.resolve(left) === path.resolve(right);
}

function strictInputPath(value, code) {
  if (typeof value !== "string" || !path.isAbsolute(value) || path.resolve(value) !== value) fail(code);
  const root = path.parse(value).root;
  const segments = value.slice(root.length).split(/[\\/]/u);
  if (segments.some((segment) => !segment || segment === "." || segment === ".." || /[. ]$/u.test(segment))) fail(code);
  return value;
}

function contained(candidate, root, allowRoot = false) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  if (relative === "") return allowRoot;
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function overlaps(left, right) {
  return samePath(left, right) || contained(left, right) || contained(right, left);
}

function assertExistingCanonical(candidate, kind, code) {
  if (!existsSync(candidate)) fail(code);
  const stats = lstatSync(candidate);
  if (stats.isSymbolicLink() || kind === "file" && !stats.isFile() || kind === "directory" && !stats.isDirectory()) fail(code);
  const canonical = realpathSync.native ? realpathSync.native(candidate) : realpathSync(candidate);
  if (!exactPath(canonical, candidate)) fail(code);
}

function actualRepositoryRoot() {
  assertExistingCanonical(SCRIPT_REPOSITORY_ROOT, "directory", "REPOSITORY_IDENTITY_FAILED");
  assertExistingCanonical(SCRIPT_PATH, "file", "REPOSITORY_IDENTITY_FAILED");
  if (path.basename(path.dirname(SCRIPT_PATH)) !== "scripts" ||
    path.basename(SCRIPT_PATH) !== "phase5-backup-restore.mjs") fail("REPOSITORY_IDENTITY_FAILED");
  return SCRIPT_REPOSITORY_ROOT;
}

function assertedWorkspace(value) {
  const asserted = strictInputPath(value, "WORKSPACE_ASSERTION_FAILED");
  const actual = actualRepositoryRoot();
  assertExistingCanonical(asserted, "directory", "WORKSPACE_ASSERTION_FAILED");
  if (!exactPath(asserted, actual)) fail("WORKSPACE_ASSERTION_FAILED");
  return actual;
}

function assertNewChild(candidate, root, code) {
  assertExistingCanonical(root, "directory", code);
  if (!contained(candidate, root) || existsSync(candidate)) fail(code);
  const parent = path.dirname(candidate);
  assertExistingCanonical(parent, "directory", code);
  if (!contained(parent, root, true)) fail(code);
}

function assertNotProductionTarget(candidate, workspace) {
  if (samePath(candidate, workspace)) fail("PRODUCTION_TARGET_REFUSED");
  const forbidden = [
    path.join(workspace, ".data"),
    path.join(workspace, ".data", "opencollab.sqlite"),
    path.join(workspace, ".data", "artifacts"),
    path.join(workspace, ".next-prod"),
  ];
  if (forbidden.some((target) => samePath(candidate, target) || contained(candidate, target))) fail("PRODUCTION_TARGET_REFUSED");
}

function parseArgs(argv) {
  const command = argv[0];
  const options = new Map();
  for (let index = 1; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (!flag?.startsWith("--") || !value || value.startsWith("--") || options.has(flag.slice(2))) fail("INVALID_ARGUMENTS");
    options.set(flag.slice(2), value);
  }
  return { command, options };
}

function exactOptions(options, required) {
  if (options.size !== required.length || required.some((key) => !options.has(key))) fail("INVALID_ARGUMENTS");
  return Object.fromEntries(required.map((key) => [key, options.get(key)]));
}

function exactKeys(value, keys, code = "INVALID_MANIFEST") {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(code);
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) fail(code);
}

function safeSegment(value) {
  if (typeof value !== "string" || !value || value === "." || value === ".." || value.includes("..") ||
    /[\\/\u0000-\u001f]/u.test(value) || path.basename(value) !== value) fail("INVALID_ARTIFACT_PATH");
  return value;
}

function safeRelative(value) {
  if (typeof value !== "string" || !value || value.includes("\\") || path.posix.isAbsolute(value) || path.win32.isAbsolute(value) ||
    path.posix.normalize(value) !== value || value.split("/").some((segment) => !segment || segment === "." || segment === "..")) {
    fail("INVALID_MANIFEST_PATH");
  }
  return value;
}

function manifestFile(snapshotRoot, relative) {
  const safe = safeRelative(relative);
  const candidate = path.resolve(snapshotRoot, ...safe.split("/"));
  if (!contained(candidate, snapshotRoot)) fail("INVALID_MANIFEST_PATH");
  return candidate;
}

function toPosix(...segments) {
  return segments.join("/");
}

function integrity(database) {
  const row = database.prepare("PRAGMA integrity_check").get();
  return String(row?.integrity_check || "");
}

function schemaVersion(database) {
  const row = database.prepare("SELECT COALESCE(MAX(version),0) version FROM schema_migrations").get();
  return Number(row?.version || 0);
}

function artifactRows(database) {
  return database.prepare(`SELECT id,room_id,stored_name,original_name,media_type,byte_size,sha256
    FROM artifacts ORDER BY id`).all().map((row) => {
      const roomId = safeSegment(String(row.room_id || ""));
      const storedName = safeSegment(String(row.stored_name || ""));
      const digest = String(row.sha256 || "");
      const byteSize = Number(row.byte_size);
      if (!SHA256_PATTERN.test(digest) || !Number.isSafeInteger(byteSize) || byteSize < 0) fail("INVALID_ARTIFACT_ROW");
      return {
        artifactId: String(row.id || ""),
        roomId,
        path: toPosix("artifacts", roomId, storedName),
        originalName: String(row.original_name || ""),
        mediaType: String(row.media_type || ""),
        byteSize,
        sha256: digest,
      };
    });
}

function representativeRow(database) {
  const row = database.prepare(`SELECT a.id artifact_id,a.room_id,a.stored_name,a.byte_size,a.sha256,r.post_slug
    FROM artifacts a
    JOIN rooms r ON r.id=a.room_id
    JOIN artifact_publication_decisions p ON p.artifact_id=a.id
    WHERE r.post_slug IS NOT NULL AND p.decision='publish' AND p.artifact_version=a.version
      AND p.decision_version=(SELECT MAX(latest.decision_version) FROM artifact_publication_decisions latest WHERE latest.artifact_id=a.id)
    ORDER BY p.created_at,p.id,a.id LIMIT 1`).get();
  if (!row) fail("REPRESENTATIVE_REQUIRED");
  const roomId = safeSegment(String(row.room_id || ""));
  const storedName = safeSegment(String(row.stored_name || ""));
  const byteSize = Number(row.byte_size);
  const digest = String(row.sha256 || "");
  if (!SHA256_PATTERN.test(digest) || !Number.isSafeInteger(byteSize) || byteSize < 0 || !String(row.post_slug || "")) {
    fail("INVALID_REPRESENTATIVE");
  }
  return {
    artifactId: String(row.artifact_id),
    postSlug: String(row.post_slug),
    path: toPosix("artifacts", roomId, storedName),
    byteSize,
    sha256: digest,
  };
}

function normalizeSnapshotDatabase(databasePath) {
  const database = new DatabaseSync(databasePath);
  try {
    database.exec("PRAGMA journal_mode=DELETE; PRAGMA foreign_keys=ON");
    if (integrity(database) !== "ok") fail("DATABASE_INTEGRITY_FAILED");
  } finally {
    database.close();
  }
}

function walkSnapshot(root) {
  const files = [];
  const directories = [];
  const visit = (candidate) => {
    const stats = lstatSync(candidate);
    if (stats.isSymbolicLink()) fail("SYMLINK_REFUSED");
    const relative = path.relative(root, candidate).split(path.sep).join("/");
    if (stats.isDirectory()) {
      if (relative) directories.push(relative);
      for (const name of readdirSync(candidate).sort()) visit(path.join(candidate, name));
      return;
    }
    if (!stats.isFile()) fail("INVALID_SNAPSHOT_ENTRY");
    files.push(relative);
  };
  visit(root);
  return { files: files.sort(), directories: directories.sort() };
}

function expectedDirectories(artifacts) {
  const directories = new Set(["artifacts"]);
  for (const artifact of artifacts) {
    let current = path.posix.dirname(artifact.path);
    while (current !== ".") {
      directories.add(current);
      current = path.posix.dirname(current);
    }
  }
  return [...directories].sort();
}

function parseManifest(snapshotRoot) {
  assertExistingCanonical(snapshotRoot, "directory", "SNAPSHOT_NOT_FOUND");
  const manifestPath = path.join(snapshotRoot, MANIFEST_NAME);
  const digestPath = path.join(snapshotRoot, MANIFEST_DIGEST_NAME);
  assertExistingCanonical(manifestPath, "file", "MANIFEST_NOT_FOUND");
  assertExistingCanonical(digestPath, "file", "MANIFEST_DIGEST_NOT_FOUND");
  const bytes = readFileSync(manifestPath);
  const detached = readFileSync(digestPath, "utf8");
  if (!/^[a-f0-9]{64}\n?$/u.test(detached) || detached.trim() !== sha256(bytes)) fail("MANIFEST_DIGEST_MISMATCH");
  let manifest;
  try {
    manifest = JSON.parse(bytes.toString("utf8"));
  } catch {
    fail("INVALID_MANIFEST");
  }
  exactKeys(manifest, TOP_LEVEL_KEYS);
  exactKeys(manifest.database, DATABASE_KEYS);
  exactKeys(manifest.representative, REPRESENTATIVE_KEYS);
  if (manifest.schemaVersion !== SNAPSHOT_SCHEMA_VERSION || typeof manifest.createdAt !== "string" ||
    !Array.isArray(manifest.artifacts) || !manifest.artifacts.length) fail("INVALID_MANIFEST");
  if (manifest.database.path !== DATABASE_NAME || manifest.database.integrity !== "ok" ||
    !Number.isSafeInteger(manifest.database.byteSize) || manifest.database.byteSize < 1 ||
    !Number.isSafeInteger(manifest.database.schemaVersion) || manifest.database.schemaVersion < 1 ||
    !Number.isSafeInteger(manifest.database.artifactRows) || manifest.database.artifactRows < 1 ||
    !SHA256_PATTERN.test(manifest.database.sha256)) fail("INVALID_MANIFEST");
  for (const artifact of manifest.artifacts) {
    exactKeys(artifact, ARTIFACT_KEYS);
    safeSegment(artifact.artifactId);
    safeSegment(artifact.roomId);
    safeRelative(artifact.path);
    if (!artifact.path.startsWith(`artifacts/${artifact.roomId}/`) || typeof artifact.originalName !== "string" ||
      typeof artifact.mediaType !== "string" || !Number.isSafeInteger(artifact.byteSize) || artifact.byteSize < 0 ||
      !SHA256_PATTERN.test(artifact.sha256)) fail("INVALID_MANIFEST");
  }
  safeSegment(manifest.representative.artifactId);
  safeRelative(manifest.representative.path);
  if (typeof manifest.representative.postSlug !== "string" || !manifest.representative.postSlug ||
    !Number.isSafeInteger(manifest.representative.byteSize) || manifest.representative.byteSize < 0 ||
    !SHA256_PATTERN.test(manifest.representative.sha256)) fail("INVALID_MANIFEST");
  return manifest;
}

function verifySnapshot(snapshotRoot) {
  const manifest = parseManifest(snapshotRoot);
  const databasePath = manifestFile(snapshotRoot, manifest.database.path);
  assertExistingCanonical(databasePath, "file", "DATABASE_NOT_FOUND");
  const databaseBytes = readFileSync(databasePath);
  if (databaseBytes.length !== manifest.database.byteSize || sha256(databaseBytes) !== manifest.database.sha256) {
    fail("DATABASE_HASH_MISMATCH");
  }
  const database = new DatabaseSync(databasePath, { readOnly: true });
  let rows;
  let representative;
  try {
    if (integrity(database) !== "ok") fail("DATABASE_INTEGRITY_FAILED");
    if (schemaVersion(database) !== manifest.database.schemaVersion) fail("SCHEMA_VERSION_MISMATCH");
    rows = artifactRows(database);
    representative = representativeRow(database);
  } finally {
    database.close();
  }
  if (rows.length !== manifest.database.artifactRows || JSON.stringify(rows) !== JSON.stringify(manifest.artifacts)) {
    fail("ARTIFACT_ROW_PARITY_FAILED");
  }
  if (JSON.stringify(representative) !== JSON.stringify(manifest.representative)) fail("REPRESENTATIVE_PARITY_FAILED");
  const expectedFiles = [DATABASE_NAME, MANIFEST_NAME, MANIFEST_DIGEST_NAME, ...rows.map((row) => row.path)].sort();
  const tree = walkSnapshot(snapshotRoot);
  if (JSON.stringify(tree.files) !== JSON.stringify(expectedFiles) ||
    JSON.stringify(tree.directories) !== JSON.stringify(expectedDirectories(rows))) fail("SNAPSHOT_ALLOWLIST_MISMATCH");
  for (const artifact of rows) {
    const artifactPath = manifestFile(snapshotRoot, artifact.path);
    assertExistingCanonical(artifactPath, "file", "ARTIFACT_NOT_FOUND");
    const bytes = readFileSync(artifactPath);
    if (bytes.length !== artifact.byteSize || sha256(bytes) !== artifact.sha256) fail("ARTIFACT_HASH_MISMATCH");
  }
  return {
    manifest,
    artifactCount: rows.length,
    schemaVersion: manifest.database.schemaVersion,
    integrity: "ok",
    representative,
  };
}

function copyAllowlistedArtifacts(rows, sourceRoot, stagingRoot) {
  mkdirSync(path.join(stagingRoot, "artifacts"));
  for (const artifact of rows) {
    const sourcePath = path.resolve(sourceRoot, artifact.roomId, path.posix.basename(artifact.path));
    if (!contained(sourcePath, sourceRoot)) fail("INVALID_ARTIFACT_PATH");
    assertExistingCanonical(sourcePath, "file", "ARTIFACT_NOT_FOUND");
    const sourceBytes = readFileSync(sourcePath);
    if (sourceBytes.length !== artifact.byteSize || sha256(sourceBytes) !== artifact.sha256) fail("ARTIFACT_HASH_MISMATCH");
    const destinationPath = manifestFile(stagingRoot, artifact.path);
    const destinationParent = path.dirname(destinationPath);
    if (!existsSync(destinationParent)) mkdirSync(destinationParent, { recursive: true });
    if (!contained(destinationPath, path.join(stagingRoot, "artifacts"))) fail("INVALID_ARTIFACT_PATH");
    copyFileSync(sourcePath, destinationPath);
    const copied = readFileSync(destinationPath);
    if (copied.length !== artifact.byteSize || sha256(copied) !== artifact.sha256) fail("ARTIFACT_COPY_MISMATCH");
  }
}

function writeManifest(stagingRoot, databasePath, database, rows) {
  const databaseBytes = readFileSync(databasePath);
  const manifest = {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    database: {
      path: DATABASE_NAME,
      byteSize: databaseBytes.length,
      sha256: sha256(databaseBytes),
      schemaVersion: schemaVersion(database),
      artifactRows: rows.length,
      integrity: integrity(database),
    },
    artifacts: rows,
    representative: representativeRow(database),
  };
  if (manifest.database.integrity !== "ok") fail("DATABASE_INTEGRITY_FAILED");
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
  writeFileSync(path.join(stagingRoot, MANIFEST_NAME), manifestText, { encoding: "utf8", flag: "wx", mode: 0o600 });
  writeFileSync(path.join(stagingRoot, MANIFEST_DIGEST_NAME), `${sha256(manifestText)}\n`, { encoding: "utf8", flag: "wx", mode: 0o600 });
}

function validateBackupInputs(values) {
  const workspace = assertedWorkspace(values.workspace);
  const databasePath = strictInputPath(values.database, "DATABASE_PATH_REFUSED");
  const artifactRoot = strictInputPath(values.artifacts, "ARTIFACT_ROOT_REFUSED");
  const backupRoot = strictInputPath(values["backup-root"], "BACKUP_ROOT_REFUSED");
  const destination = strictInputPath(values.destination, "DESTINATION_REFUSED");
  assertExistingCanonical(databasePath, "file", "DATABASE_NOT_FOUND");
  assertExistingCanonical(artifactRoot, "directory", "ARTIFACT_ROOT_NOT_FOUND");
  if (!contained(databasePath, workspace) || !contained(artifactRoot, workspace)) fail("SOURCE_OUTSIDE_WORKSPACE");
  assertNotProductionTarget(backupRoot, workspace);
  assertNotProductionTarget(destination, workspace);
  assertNewChild(destination, backupRoot, "DESTINATION_REFUSED");
  if (overlaps(backupRoot, databasePath) || overlaps(backupRoot, artifactRoot) ||
    overlaps(destination, databasePath) || overlaps(destination, artifactRoot)) fail("SOURCE_TARGET_OVERLAP");
  const staging = path.join(backupRoot, `.phase5-backup-stage-${randomUUID()}`);
  assertNewChild(staging, backupRoot, "STAGING_REFUSED");
  return { workspace, databasePath, artifactRoot, backupRoot, destination, staging };
}

function validateVerifyInputs(values) {
  const workspace = assertedWorkspace(values.workspace);
  const snapshotRoot = strictInputPath(values.snapshot, "SNAPSHOT_PATH_REFUSED");
  assertExistingCanonical(snapshotRoot, "directory", "SNAPSHOT_NOT_FOUND");
  return { workspace, snapshotRoot };
}

function validateRestoreInputs(values) {
  const workspace = assertedWorkspace(values.workspace);
  const snapshotRoot = strictInputPath(values.snapshot, "SNAPSHOT_PATH_REFUSED");
  const restoreRoot = strictInputPath(values["restore-root"], "RESTORE_ROOT_REFUSED");
  const target = strictInputPath(values.target, "RESTORE_TARGET_REFUSED");
  const dist = strictInputPath(values.dist, "DIST_TARGET_REFUSED");
  const portText = values.port;
  if (!/^\d+$/u.test(portText)) fail("INVALID_PORT");
  const port = Number(portText);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) fail("INVALID_PORT");
  if (port === PRODUCTION_PORT) fail("PRODUCTION_PORT_REFUSED");
  assertExistingCanonical(snapshotRoot, "directory", "SNAPSHOT_NOT_FOUND");
  assertNotProductionTarget(restoreRoot, workspace);
  assertNotProductionTarget(target, workspace);
  assertNotProductionTarget(dist, workspace);
  if (overlaps(snapshotRoot, restoreRoot) || overlaps(snapshotRoot, target)) fail("SOURCE_TARGET_OVERLAP");
  if (!contained(target, restoreRoot) || existsSync(target)) fail("RESTORE_TARGET_REFUSED");
  if (!contained(dist, target) || existsSync(dist)) fail("DIST_TARGET_REFUSED");

  const restoreRootExists = existsSync(restoreRoot);
  if (restoreRootExists) {
    assertExistingCanonical(restoreRoot, "directory", "RESTORE_ROOT_REFUSED");
  } else {
    const restoreParent = path.dirname(restoreRoot);
    assertExistingCanonical(restoreParent, "directory", "RESTORE_ROOT_REFUSED");
    if (samePath(restoreParent, restoreRoot)) fail("RESTORE_ROOT_REFUSED");
  }
  const targetParent = path.dirname(target);
  if (existsSync(targetParent)) {
    assertExistingCanonical(targetParent, "directory", "RESTORE_TARGET_REFUSED");
    if (!contained(targetParent, restoreRoot, true)) fail("RESTORE_TARGET_REFUSED");
  } else if (!samePath(targetParent, restoreRoot) || restoreRootExists) {
    fail("RESTORE_TARGET_REFUSED");
  }
  return { workspace, snapshotRoot, restoreRoot, restoreRootExists, target, dist, port };
}

function copyRestoredState(snapshotRoot, stagingRoot, manifest) {
  const dataRoot = path.join(stagingRoot, "data");
  const artifactRoot = path.join(dataRoot, "artifacts");
  mkdirSync(artifactRoot, { recursive: true });
  const sourceDatabase = manifestFile(snapshotRoot, manifest.database.path);
  const restoredDatabase = path.join(dataRoot, RESTORED_DATABASE_NAME);
  copyFileSync(sourceDatabase, restoredDatabase);
  for (const artifact of manifest.artifacts) {
    const source = manifestFile(snapshotRoot, artifact.path);
    const relative = artifact.path.split("/").slice(1);
    const destination = path.resolve(artifactRoot, ...relative);
    if (!contained(destination, artifactRoot)) fail("INVALID_ARTIFACT_PATH");
    mkdirSync(path.dirname(destination), { recursive: true });
    copyFileSync(source, destination);
  }
  return { dataRoot, artifactRoot, restoredDatabase };
}

function verifyRestoredState(paths, manifest) {
  assertExistingCanonical(paths.restoredDatabase, "file", "RESTORED_DATABASE_NOT_FOUND");
  const databaseBytes = readFileSync(paths.restoredDatabase);
  if (databaseBytes.length !== manifest.database.byteSize || sha256(databaseBytes) !== manifest.database.sha256) {
    fail("RESTORED_DATABASE_HASH_MISMATCH");
  }
  const database = new DatabaseSync(paths.restoredDatabase, { readOnly: true });
  try {
    if (integrity(database) !== "ok") fail("DATABASE_INTEGRITY_FAILED");
    if (schemaVersion(database) !== manifest.database.schemaVersion) fail("SCHEMA_VERSION_MISMATCH");
    if (JSON.stringify(artifactRows(database)) !== JSON.stringify(manifest.artifacts)) fail("ARTIFACT_ROW_PARITY_FAILED");
    if (JSON.stringify(representativeRow(database)) !== JSON.stringify(manifest.representative)) {
      fail("REPRESENTATIVE_PARITY_FAILED");
    }
  } finally {
    database.close();
  }
  const expectedFiles = [RESTORED_DATABASE_NAME, ...manifest.artifacts.map((artifact) => artifact.path)].sort();
  const tree = walkSnapshot(paths.dataRoot);
  if (JSON.stringify(tree.files) !== JSON.stringify(expectedFiles) ||
    JSON.stringify(tree.directories) !== JSON.stringify(expectedDirectories(manifest.artifacts))) {
    fail("RESTORED_ALLOWLIST_MISMATCH");
  }
  for (const artifact of manifest.artifacts) {
    const relative = artifact.path.split("/").slice(1);
    const restored = path.resolve(paths.artifactRoot, ...relative);
    if (!contained(restored, paths.artifactRoot)) fail("INVALID_ARTIFACT_PATH");
    assertExistingCanonical(restored, "file", "RESTORED_ARTIFACT_NOT_FOUND");
    const bytes = readFileSync(restored);
    if (bytes.length !== artifact.byteSize || sha256(bytes) !== artifact.sha256) fail("RESTORED_ARTIFACT_HASH_MISMATCH");
  }
}

function publicArtifactRows(database, postSlug, artifactId) {
  const suffix = artifactId ? " AND a.id=?" : "";
  const query = database.prepare(`SELECT a.id,a.room_id,a.original_name,a.stored_name,a.media_type,a.byte_size,a.sha256
    FROM artifacts a
    JOIN rooms r ON r.id=a.room_id
    JOIN artifact_publication_decisions p ON p.artifact_id=a.id
    WHERE r.post_slug=? AND p.decision='publish' AND p.artifact_version=a.version
      AND p.decision_version=(SELECT MAX(latest.decision_version) FROM artifact_publication_decisions latest WHERE latest.artifact_id=a.id)
      ${suffix}
    ORDER BY p.created_at,p.id,a.id`);
  return artifactId ? query.all(postSlug, artifactId) : query.all(postSlug);
}

function sendJson(response, status, value) {
  const body = Buffer.from(JSON.stringify(value), "utf8");
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": String(body.length),
    "cache-control": "no-store",
  });
  response.end(body);
}

async function serveDrillCommand(options) {
  const values = exactOptions(options, ["database", "artifacts", "port"]);
  const databasePath = path.resolve(values.database);
  const artifactRoot = path.resolve(values.artifacts);
  if (!/^\d+$/u.test(values.port)) fail("INVALID_PORT");
  const port = Number(values.port);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535 || port === PRODUCTION_PORT) fail("INVALID_PORT");
  assertExistingCanonical(databasePath, "file", "DATABASE_NOT_FOUND");
  assertExistingCanonical(artifactRoot, "directory", "ARTIFACT_ROOT_NOT_FOUND");
  const database = new DatabaseSync(databasePath, { readOnly: true });
  if (integrity(database) !== "ok") {
    database.close();
    fail("DATABASE_INTEGRITY_FAILED");
  }
  const server = createServer((request, response) => {
    try {
      if (request.method !== "GET") {
        sendJson(response, 405, { error: "METHOD_NOT_ALLOWED" });
        return;
      }
      const requestUrl = new URL(request.url || "/", "http://127.0.0.1");
      const parts = requestUrl.pathname.split("/").filter(Boolean).map((part) => decodeURIComponent(part));
      if (parts.length !== 4 && parts.length !== 5 || parts[0] !== "api" || parts[1] !== "posts" || parts[3] !== "artifacts") {
        sendJson(response, 404, { error: "NOT_FOUND" });
        return;
      }
      const postSlug = parts[2];
      if (parts.length === 4) {
        const artifacts = publicArtifactRows(database, postSlug).map((row) => ({
          id: String(row.id),
          originalName: String(row.original_name),
          mediaType: String(row.media_type),
          byteSize: Number(row.byte_size),
          sha256: String(row.sha256),
        }));
        sendJson(response, 200, { scope: "public", artifacts });
        return;
      }
      const rows = publicArtifactRows(database, postSlug, parts[4]);
      if (rows.length !== 1) {
        sendJson(response, 404, { error: "NOT_FOUND" });
        return;
      }
      const row = rows[0];
      const candidate = path.resolve(artifactRoot, safeSegment(String(row.room_id)), safeSegment(String(row.stored_name)));
      if (!contained(candidate, artifactRoot)) fail("INVALID_ARTIFACT_PATH");
      assertExistingCanonical(candidate, "file", "ARTIFACT_NOT_FOUND");
      const bytes = readFileSync(candidate);
      if (bytes.length !== Number(row.byte_size) || sha256(bytes) !== String(row.sha256)) fail("ARTIFACT_HASH_MISMATCH");
      response.writeHead(200, {
        "content-type": String(row.media_type),
        "content-length": String(bytes.length),
        "content-disposition": `attachment; filename="${encodeURIComponent(String(row.original_name))}"`,
        "cache-control": "no-store",
      });
      response.end(bytes);
    } catch {
      if (!response.headersSent) sendJson(response, 500, { error: "RESTORE_DRILL_REQUEST_FAILED" });
      else response.destroy();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      console.log(JSON.stringify({ event: "restore-server.ready", port }));
      resolve();
    });
  });
  await new Promise((resolve) => {
    const stop = () => server.close(() => resolve());
    process.once("SIGTERM", stop);
    process.once("SIGINT", stop);
  });
  database.close();
  return { command: "serve-drill" };
}

function startCandidate(paths, port) {
  const child = spawn(process.execPath, [path.resolve(process.argv[1]), "serve-drill",
    "--database", paths.restoredDatabase, "--artifacts", paths.artifactRoot, "--port", String(port)], {
    cwd: process.cwd(),
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new CliError("RESTORE_SERVER_TIMEOUT")), 10_000);
    const inspect = () => {
      if (!stdout.includes('"event":"restore-server.ready"')) return;
      clearTimeout(timer);
      child.off("exit", exited);
      resolve();
    };
    const exited = () => {
      clearTimeout(timer);
      reject(new CliError(stderr ? "RESTORE_SERVER_FAILED" : "RESTORE_SERVER_EXITED"));
    };
    child.stdout.on("data", inspect);
    child.once("exit", exited);
  });
  return { child, ready };
}

async function stopCandidate(child) {
  if (child.exitCode !== null) return;
  const exited = new Promise((resolve) => child.once("exit", resolve));
  child.kill();
  const timer = new Promise((resolve) => setTimeout(resolve, 3_000, "timeout"));
  if (await Promise.race([exited, timer]) === "timeout" && child.exitCode === null) child.kill("SIGKILL");
}

async function proveRepresentative(port, representative) {
  const base = `http://127.0.0.1:${port}/api/posts/${encodeURIComponent(representative.postSlug)}/artifacts`;
  const listResponse = await fetch(base, { signal: AbortSignal.timeout(5_000) });
  if (!listResponse.ok) fail("REPRESENTATIVE_LIST_FAILED");
  const list = await listResponse.json();
  const item = Array.isArray(list?.artifacts) ? list.artifacts.find((artifact) => artifact?.id === representative.artifactId) : undefined;
  if (!item || item.sha256 !== representative.sha256 || item.byteSize !== representative.byteSize) {
    fail("REPRESENTATIVE_LIST_MISMATCH");
  }
  const downloadResponse = await fetch(`${base}/${encodeURIComponent(representative.artifactId)}?download=1`, {
    signal: AbortSignal.timeout(5_000),
  });
  if (!downloadResponse.ok) fail("REPRESENTATIVE_DOWNLOAD_FAILED");
  const bytes = Buffer.from(await downloadResponse.arrayBuffer());
  if (bytes.length !== representative.byteSize || sha256(bytes) !== representative.sha256) {
    fail("REPRESENTATIVE_DOWNLOAD_MISMATCH");
  }
  return {
    artifactId: representative.artifactId,
    sha256: representative.sha256,
    byteSize: representative.byteSize,
    downloadVerified: true,
  };
}

async function backupCommand(options) {
  const values = exactOptions(options, ["database", "artifacts", "backup-root", "destination", "workspace"]);
  const paths = validateBackupInputs(values);
  let fence;
  let source;
  let transaction = false;
  let promoted = false;
  mkdirSync(paths.staging);
  try {
    fence = new DatabaseSync(paths.databasePath, { timeout: 15_000 });
    source = new DatabaseSync(paths.databasePath, { readOnly: true, timeout: 15_000 });
    fence.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=15000");
    source.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=15000");
    console.log(JSON.stringify({ event: "backup.fence-waiting" }));
    fence.exec("BEGIN IMMEDIATE");
    transaction = true;
    const stagedDatabase = path.join(paths.staging, DATABASE_NAME);
    await backup(source, stagedDatabase, { rate: 32 });
    normalizeSnapshotDatabase(stagedDatabase);
    const snapshot = new DatabaseSync(stagedDatabase, { readOnly: true });
    let rows;
    try {
      rows = artifactRows(snapshot);
      if (!rows.length) fail("ARTIFACT_SET_EMPTY");
      copyAllowlistedArtifacts(rows, paths.artifactRoot, paths.staging);
      writeManifest(paths.staging, stagedDatabase, snapshot, rows);
    } finally {
      snapshot.close();
    }
    fence.exec("COMMIT");
    transaction = false;
    const verified = verifySnapshot(paths.staging);
    if (existsSync(paths.destination)) fail("DESTINATION_REFUSED");
    renameSync(paths.staging, paths.destination);
    promoted = true;
    return {
      command: "backup",
      schemaVersion: verified.schemaVersion,
      artifactCount: verified.artifactCount,
      integrity: verified.integrity,
      manifestSha256: sha256(readFileSync(path.join(paths.destination, MANIFEST_NAME))),
    };
  } catch (error) {
    if (transaction) {
      try { fence?.exec("ROLLBACK"); } catch {}
    }
    throw error;
  } finally {
    try { source?.close(); } catch {}
    try { fence?.close(); } catch {}
    if (!promoted && existsSync(paths.staging) && contained(paths.staging, paths.backupRoot)) {
      rmSync(paths.staging, { recursive: true, force: true });
    }
  }
}

function verifyCommand(options) {
  const values = exactOptions(options, ["snapshot", "workspace"]);
  const paths = validateVerifyInputs(values);
  const verified = verifySnapshot(paths.snapshotRoot);
  return {
    command: "verify",
    schemaVersion: verified.schemaVersion,
    artifactCount: verified.artifactCount,
    integrity: verified.integrity,
    representative: verified.representative,
  };
}

async function restoreDrillCommand(options) {
  const values = exactOptions(options, ["snapshot", "restore-root", "target", "dist", "port", "workspace"]);
  const restore = validateRestoreInputs(values);
  const verified = verifySnapshot(restore.snapshotRoot);
  if (!restore.restoreRootExists) mkdirSync(restore.restoreRoot);
  assertExistingCanonical(restore.restoreRoot, "directory", "RESTORE_ROOT_REFUSED");
  assertNewChild(restore.target, restore.restoreRoot, "RESTORE_TARGET_REFUSED");
  const staging = path.join(restore.restoreRoot, `.phase5-restore-stage-${randomUUID()}`);
  assertNewChild(staging, restore.restoreRoot, "STAGING_REFUSED");
  const distRelative = path.relative(restore.target, restore.dist);
  if (!distRelative || path.isAbsolute(distRelative) || distRelative === ".." || distRelative.startsWith(`..${path.sep}`)) {
    fail("DIST_TARGET_REFUSED");
  }
  const stagedDist = path.resolve(staging, distRelative);
  if (!contained(stagedDist, staging)) fail("DIST_TARGET_REFUSED");
  let promoted = false;
  let candidate;
  mkdirSync(staging);
  try {
    const restoredPaths = copyRestoredState(restore.snapshotRoot, staging, verified.manifest);
    verifyRestoredState(restoredPaths, verified.manifest);
    candidate = startCandidate(restoredPaths, restore.port);
    let representative;
    try {
      await candidate.ready;
      representative = await proveRepresentative(restore.port, verified.representative);
    } finally {
      await stopCandidate(candidate.child);
    }
    mkdirSync(stagedDist, { recursive: true });
    const result = {
      command: "restore-drill",
      integrity: "ok",
      schemaVersion: verified.schemaVersion,
      artifactCount: verified.artifactCount,
      representative,
    };
    writeFileSync(path.join(stagedDist, "restore-report.json"), `${JSON.stringify(result, null, 2)}\n`, {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600,
    });
    if (existsSync(restore.target)) fail("RESTORE_TARGET_REFUSED");
    renameSync(staging, restore.target);
    promoted = true;
    return result;
  } finally {
    if (candidate) await stopCandidate(candidate.child);
    if (!promoted && existsSync(staging) && contained(staging, restore.restoreRoot)) {
      rmSync(staging, { recursive: true, force: true });
    }
  }
}

function usage() {
  return [
    "WeDig coordinated backup and isolated restore drill",
    "",
    "Commands:",
    "  backup --database <path> --artifacts <dir> --backup-root <dir> --destination <new-dir> --workspace <dir>",
    "  verify --snapshot <dir> --workspace <dir>",
    "  restore-drill --snapshot <dir> --restore-root <dir> --target <new-dir> --dist <dir> --port <port> --workspace <dir>",
  ].join("\n");
}

async function main() {
  if (process.argv.length === 2 || process.argv[2] === "--help") {
    console.log(usage());
    return;
  }
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || major === 22 && minor < 16) fail("NODE_22_16_REQUIRED");
  const { command, options } = parseArgs(process.argv.slice(2));
  let result;
  if (command === "backup") result = await backupCommand(options);
  else if (command === "verify") result = verifyCommand(options);
  else if (command === "restore-drill") result = await restoreDrillCommand(options);
  else if (command === "serve-drill") result = await serveDrillCommand(options);
  else fail("UNKNOWN_COMMAND");
  console.log(JSON.stringify(result));
}

main().catch((error) => {
  const code = error instanceof CliError ? error.code : "BACKUP_RESTORE_FAILED";
  console.error(JSON.stringify({ error: code }));
  process.exitCode = 1;
});
