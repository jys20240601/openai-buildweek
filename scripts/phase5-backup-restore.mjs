import { createHash, randomUUID } from "node:crypto";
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
import path from "node:path";
import { backup, DatabaseSync } from "node:sqlite";

const MANIFEST_NAME = "manifest.json";
const MANIFEST_DIGEST_NAME = "manifest.sha256";
const DATABASE_NAME = "database.sqlite";
const SNAPSHOT_SCHEMA_VERSION = 1;
const PRODUCTION_PORT = 3108;
const SHA256_PATTERN = /^[a-f0-9]{64}$/u;
const TOP_LEVEL_KEYS = ["schemaVersion", "createdAt", "database", "artifacts", "representative"];
const DATABASE_KEYS = ["path", "byteSize", "sha256", "schemaVersion", "artifactRows", "integrity"];
const ARTIFACT_KEYS = ["artifactId", "roomId", "path", "originalName", "mediaType", "byteSize", "sha256"];
const REPRESENTATIVE_KEYS = ["artifactId", "postSlug", "path", "byteSize", "sha256"];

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
  if (!samePath(realpathSync(candidate), candidate)) fail(code);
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
  const workspace = path.resolve(values.workspace);
  const databasePath = path.resolve(values.database);
  const artifactRoot = path.resolve(values.artifacts);
  const backupRoot = path.resolve(values["backup-root"]);
  const destination = path.resolve(values.destination);
  assertExistingCanonical(workspace, "directory", "WORKSPACE_NOT_FOUND");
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
  if (command !== "backup") fail("UNKNOWN_COMMAND");
  const result = await backupCommand(options);
  console.log(JSON.stringify(result));
}

main().catch((error) => {
  const code = error instanceof CliError ? error.code : "BACKUP_RESTORE_FAILED";
  console.error(JSON.stringify({ error: code }));
  process.exitCode = 1;
});
