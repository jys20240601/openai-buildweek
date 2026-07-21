import { createHash, randomUUID } from "node:crypto";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test, type TestInfo } from "@playwright/test";
import { migrateDatabase } from "../src/lib/db";

const workspaceRoot = path.resolve(".");
const testResultsRoot = path.resolve("test-results");
const cliPath = path.join(workspaceRoot, "scripts", "phase5-backup-restore.mjs");

type CliResult = {
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
};

type Fixture = {
  root: string;
  databasePath: string;
  artifactRoot: string;
  backupRoot: string;
  snapshotPath: string;
  representative: {
    id: string;
    slug: string;
    storedName: string;
    bytes: Buffer;
    sha256: string;
  };
  keeper: DatabaseSync;
};

function contained(candidate: string, root: string) {
  const relative = path.relative(root, candidate);
  return relative === "" || relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function fixtureRoot(_testInfo: TestInfo, label: string) {
  const root = path.resolve(testResultsRoot, `p5-bkp-${label}-${randomUUID().slice(0, 8)}`);
  expect(contained(root, testResultsRoot), `fixture root escaped test-results: ${root}`).toBe(true);
  mkdirSync(root, { recursive: true });
  return root;
}

function sha256(bytes: Buffer | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

function seedFixture(testInfo: TestInfo, label: string): Fixture {
  const root = fixtureRoot(testInfo, label);
  const sourceRoot = path.join(root, "source");
  const databasePath = path.join(sourceRoot, "opencollab.sqlite");
  const artifactRoot = path.join(sourceRoot, "artifacts");
  const backupRoot = path.join(root, "backups");
  const snapshotPath = path.join(backupRoot, "snapshot-001");
  mkdirSync(artifactRoot, { recursive: true });
  mkdirSync(backupRoot, { recursive: true });

  const keeper = new DatabaseSync(databasePath);
  keeper.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000");
  migrateDatabase(keeper);
  const now = "2026-07-21T12:00:00.000Z";
  const slug = "phase5-backup-public-result";
  const bytes = Buffer.from("phase5 representative restored bytes\n", "utf8");
  const digest = sha256(bytes);
  const storedName = "artifact-representative.blob";
  mkdirSync(path.join(artifactRoot, "room-backup"), { recursive: true });
  writeFileSync(path.join(artifactRoot, "room-backup", storedName), bytes);
  keeper.prepare(`INSERT INTO community_posts(
    id,slug,owner_user_id,owner_login,owner_name,title,summary,status,stars,roles_json,license,outline_json,created_at,category,difficulty
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    "post-backup", slug, "user-host", "host", "Backup Host", "Backup proof", "Restore proof", "solved", 0,
    "[]", "MIT", "[]", now, "operations", "standard",
  );
  keeper.prepare("INSERT INTO rooms(id,code,title,post_slug,owner_user_id,created_at) VALUES(?,?,?,?,?,?)")
    .run("room-backup", "BKP001", "Backup room", slug, "user-host", now);
  keeper.prepare(`INSERT INTO members(
    id,room_id,user_id,display_name,role,token_hash,membership_status,last_seen_at,created_at
  ) VALUES(?,?,?,?,?,?,'approved',?,?)`).run(
    "member-backup", "room-backup", "user-host", "Backup Host", "host", "fixture-token-hash", now, now,
  );
  keeper.prepare(`INSERT INTO artifacts(
    id,room_id,member_id,original_name,stored_name,media_type,byte_size,sha256,status,idempotency_key,
    version,created_at,lineage_id,revision_number
  ) VALUES(?,?,?,?,?,?,?,?,'approved',?,1,?,?,1)`).run(
    "artifact-representative", "room-backup", "member-backup", "representative.md", storedName,
    "text/markdown", bytes.length, digest, "fixture-artifact", now, "artifact-representative",
  );
  keeper.prepare(`INSERT INTO artifact_publication_decisions(
    id,room_id,artifact_id,host_member_id,artifact_version,decision_version,decision,note,limitations,
    command_id,command_fingerprint,source,created_at
  ) VALUES(?,?,?,?,1,1,'publish',?,?,?,?, 'live',?)`).run(
    "publication-representative", "room-backup", "artifact-representative", "member-backup",
    "Published for restore proof", "Fixture scope", "publish-fixture", "publish-fixture", now,
  );
  keeper.exec("CREATE TABLE phase5_backup_padding(id INTEGER PRIMARY KEY, bytes BLOB NOT NULL)");
  const insertPadding = keeper.prepare("INSERT INTO phase5_backup_padding(bytes) VALUES(?)");
  for (let index = 0; index < 128; index += 1) insertPadding.run(Buffer.alloc(16 * 1024, index));

  return {
    root,
    databasePath,
    artifactRoot,
    backupRoot,
    snapshotPath,
    representative: { id: "artifact-representative", slug, storedName, bytes, sha256: digest },
    keeper,
  };
}

function backupArgs(fixture: Fixture, destination = fixture.snapshotPath) {
  return [
    "backup",
    "--database", fixture.databasePath,
    "--artifacts", fixture.artifactRoot,
    "--backup-root", fixture.backupRoot,
    "--destination", destination,
    "--workspace", workspaceRoot,
  ];
}

function verifyArgs(snapshotPath: string) {
  return ["verify", "--snapshot", snapshotPath, "--workspace", workspaceRoot];
}

function restoreArgs(fixture: Fixture, target: string, port: number, overrides: string[] = []) {
  return [
    "restore-drill",
    "--snapshot", fixture.snapshotPath,
    "--restore-root", path.join(fixture.root, "restores"),
    "--target", target,
    "--dist", path.join(target, "dist"),
    "--port", String(port),
    "--workspace", workspaceRoot,
    ...overrides,
  ];
}

function runCli(args: string[], timeout = 30_000, commandPath = cliPath, cwd = workspaceRoot): CliResult {
  const result = spawnSync(process.execPath, ["--no-warnings", commandPath, ...args], {
    cwd,
    encoding: "utf8",
    timeout,
  });
  return {
    status: result.status,
    signal: result.signal,
    stdout: result.stdout || "",
    stderr: result.stderr || "",
  };
}

function expectCliSuccess(result: CliResult) {
  expect(result.status, `CLI failed\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`).toBe(0);
}

function expectCliFailure(result: CliResult) {
  expect(result.status, `CLI unexpectedly passed\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`).not.toBe(0);
}

function expectCliRefusal(result: CliResult, error: string) {
  expectCliFailure(result);
  expect(lastJson(result.stderr)).toMatchObject({ error });
}

function lastJson(stdout: string) {
  const lines = stdout.trim().split(/\r?\n/u).filter(Boolean);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    try {
      return JSON.parse(lines[index]) as Record<string, unknown>;
    } catch {
      // Node can append runtime diagnostics after the CLI's structured refusal.
    }
  }
  return JSON.parse(lines.at(-1) || "{}") as Record<string, unknown>;
}

test("CLI refusal parsing tolerates trailing Node diagnostics", () => {
  expect(lastJson('{"error":"WORKSPACE_ASSERTION_FAILED"}\n(Use `node --trace-warnings ...` to show where the warning was created)'))
    .toEqual({ error: "WORKSPACE_ASSERTION_FAILED" });
});

function startCli(args: string[]) {
  const child = spawn(process.execPath, ["--no-warnings", cliPath, ...args], {
    cwd: workspaceRoot,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += String(chunk); });
  child.stderr.on("data", (chunk) => { stderr += String(chunk); });
  const completed = new Promise<CliResult>((resolve) => {
    child.on("close", (status, signal) => resolve({ status, signal, stdout, stderr }));
  });
  return { child, completed, stdout: () => stdout, stderr: () => stderr };
}

async function waitForOutput(
  run: { child: Pick<ChildProcess, "exitCode">; stdout: () => string; stderr: () => string },
  marker: string,
  timeout = 10_000,
) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (run.stdout().includes(marker)) return;
    if (run.child.exitCode !== null) throw new Error(`CLI exited before ${marker}\n${run.stdout()}\n${run.stderr()}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${marker}\n${run.stdout()}\n${run.stderr()}`);
}

function startConcurrentWriter(fixture: Fixture) {
  const ready = path.join(fixture.root, "writer-ready");
  const commit = path.join(fixture.root, "writer-commit");
  const done = path.join(fixture.root, "writer-done");
  const storedName = "artifact-concurrent.blob";
  const bytes = Buffer.from("artifact committed while backup command is active\n", "utf8");
  const code = String.raw`
    const { createHash } = require("node:crypto");
    const { existsSync, mkdirSync, writeFileSync } = require("node:fs");
    const path = require("node:path");
    const { DatabaseSync } = require("node:sqlite");
    const [databasePath, artifactRoot, ready, commit, done, storedName, encoded] = process.argv.slice(1);
    const bytes = Buffer.from(encoded, "base64");
    const database = new DatabaseSync(databasePath, { timeout: 5000 });
    database.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; BEGIN IMMEDIATE");
    mkdirSync(path.join(artifactRoot, "room-backup"), { recursive: true });
    writeFileSync(path.join(artifactRoot, "room-backup", storedName), bytes);
    database.prepare(
      "INSERT INTO artifacts(id,room_id,member_id,original_name,stored_name,media_type,byte_size,sha256,status,idempotency_key,version,created_at,lineage_id,revision_number) " +
      "VALUES(?,?,?,?,?,?,?,?,'pending_review',?,1,?,?,1)"
    ).run(
      "artifact-concurrent", "room-backup", "member-backup", "concurrent.md", storedName, "text/markdown", bytes.length,
      createHash("sha256").update(bytes).digest("hex"), "fixture-concurrent", "2026-07-21T12:00:01.000Z", "artifact-concurrent"
    );
    writeFileSync(ready, "ready");
    const timeout = setTimeout(() => {
      try { database.exec("ROLLBACK"); } catch {}
      database.close();
      process.exit(2);
    }, 15000);
    const interval = setInterval(() => {
      if (!existsSync(commit)) return;
      clearTimeout(timeout);
      clearInterval(interval);
      database.exec("COMMIT");
      database.close();
      writeFileSync(done, "done");
    }, 5);
  `;
  const child = spawn(process.execPath, [
    "-e", code,
    fixture.databasePath,
    fixture.artifactRoot,
    ready,
    commit,
    done,
    storedName,
    bytes.toString("base64"),
  ], { cwd: workspaceRoot, stdio: ["ignore", "pipe", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (chunk) => { stderr += String(chunk); });
  const completed = new Promise<number | null>((resolve) => child.on("close", (status) => resolve(status)));
  return { child, completed, ready, commit, done, stderr: () => stderr, storedName, bytes };
}

async function waitForPath(candidate: string, timeout = 10_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (existsSync(candidate)) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${candidate}`);
}

function treeState(root: string): string {
  if (!existsSync(root)) return "<missing>";
  const entries: Array<Record<string, unknown>> = [];
  const visit = (candidate: string) => {
    const stats = lstatSync(candidate);
    const relative = path.relative(root, candidate).split(path.sep).join("/") || ".";
    if (stats.isSymbolicLink()) {
      entries.push({ relative, type: "symlink", target: readlinkSync(candidate), mtimeMs: stats.mtimeMs });
      return;
    }
    if (stats.isDirectory()) {
      entries.push({ relative, type: "directory", mtimeMs: stats.mtimeMs });
      for (const name of readdirSync(candidate).sort()) visit(path.join(candidate, name));
      return;
    }
    const bytes = readFileSync(candidate);
    entries.push({ relative, type: "file", size: bytes.length, sha256: sha256(bytes), mtimeMs: stats.mtimeMs });
  };
  visit(root);
  return JSON.stringify(entries);
}

function copySnapshot(fixture: Fixture, label: string) {
  const target = path.join(fixture.root, label);
  cpSync(fixture.snapshotPath, target, { recursive: true, errorOnExist: true });
  return target;
}

function rewriteManifest(snapshot: string, change: (manifest: Record<string, unknown>) => void) {
  const manifestPath = path.join(snapshot, "manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, unknown>;
  change(manifest);
  const text = `${JSON.stringify(manifest, null, 2)}\n`;
  writeFileSync(manifestPath, text, "utf8");
  writeFileSync(path.join(snapshot, "manifest.sha256"), `${sha256(text)}\n`, "utf8");
}

function makeDirectoryLink(target: string, link: string) {
  symlinkSync(target, link, process.platform === "win32" ? "junction" : "dir");
}

function createValidSnapshot(testInfo: TestInfo, label: string) {
  const fixture = seedFixture(testInfo, label);
  const result = runCli(backupArgs(fixture));
  expectCliSuccess(result);
  return fixture;
}

function copyCliRepository(fixture: Fixture, label: string) {
  const root = path.join(fixture.root, `repository-${label}`);
  const commandPath = path.join(root, "scripts", "phase5-backup-restore.mjs");
  mkdirSync(path.dirname(commandPath), { recursive: true });
  copyFileSync(cliPath, commandPath);
  return { root, commandPath };
}

function anchoredRestoreArgs(
  fixture: Fixture,
  workspace: string,
  restoreRoot: string,
  target: string,
  port: number,
) {
  return [
    "restore-drill",
    "--snapshot", fixture.snapshotPath,
    "--restore-root", restoreRoot,
    "--target", target,
    "--dist", path.join(target, "dist"),
    "--port", String(port),
    "--workspace", workspace,
  ];
}

test("RED phase5 backup requires missing snapshot implementation", () => {
  const result = runCli(["--help"]);
  expect(result.status, `PHASE5_RED_BACKUP_EXPECTED\n${result.stderr}`).toBe(0);
  expect(result.stdout).toContain("backup");
  expect(result.stdout).toContain("restore-drill");
});

test("backup concurrent snapshot is exact and destination retries are byte immutable", async ({}, testInfo) => {
  const fixture = seedFixture(testInfo, "concurrent");
  const writer = startConcurrentWriter(fixture);
  await waitForPath(writer.ready);
  const backup = startCli(backupArgs(fixture));
  let waitError: unknown;
  try {
    await waitForOutput(backup, '"event":"backup.fence-waiting"');
  } catch (error) {
    waitError = error;
  } finally {
    writeFileSync(writer.commit, "commit");
  }
  const [writerStatus, backupResult] = await Promise.all([writer.completed, backup.completed]);
  try {
    if (waitError) throw waitError;
    expect(writerStatus, writer.stderr()).toBe(0);
    expect(existsSync(writer.done)).toBe(true);
    expectCliSuccess(backupResult);
    const output = lastJson(backupResult.stdout);
    expect(output).toMatchObject({ command: "backup", artifactCount: 2, integrity: "ok" });

    const snapshotDatabase = new DatabaseSync(path.join(fixture.snapshotPath, "database.sqlite"), { readOnly: true });
    try {
      expect(snapshotDatabase.prepare("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
      expect(snapshotDatabase.prepare("SELECT COUNT(*) count FROM artifacts").get()).toEqual({ count: 2 });
      expect(snapshotDatabase.prepare("SELECT stored_name FROM artifacts ORDER BY id").all()).toEqual([
        { stored_name: writer.storedName },
        { stored_name: fixture.representative.storedName },
      ]);
    } finally {
      snapshotDatabase.close();
    }
    expect(readFileSync(path.join(fixture.snapshotPath, "artifacts", "room-backup", writer.storedName))).toEqual(writer.bytes);
    expect(readFileSync(path.join(fixture.snapshotPath, "artifacts", "room-backup", fixture.representative.storedName)))
      .toEqual(fixture.representative.bytes);

    const beforeRetry = treeState(fixture.snapshotPath);
    const retry = runCli(backupArgs(fixture));
    expectCliFailure(retry);
    expect(treeState(fixture.snapshotPath)).toBe(beforeRetry);

    const emptyDestination = path.join(fixture.backupRoot, "already-empty");
    mkdirSync(emptyDestination);
    const emptyBefore = treeState(emptyDestination);
    expectCliFailure(runCli(backupArgs(fixture, emptyDestination)));
    expect(treeState(emptyDestination)).toBe(emptyBefore);

    const escapedDestination = path.join(fixture.backupRoot, "..", "escaped-snapshot");
    expectCliFailure(runCli(backupArgs(fixture, escapedDestination)));
    expect(existsSync(escapedDestination)).toBe(false);
  } finally {
    fixture.keeper.close();
    if (writer.child.exitCode === null) writer.child.kill();
  }
});

test("snapshot verification rejects missing extra tampered manifest and escape inputs", ({}, testInfo) => {
  const fixture = createValidSnapshot(testInfo, "tamper");
  try {
    expectCliSuccess(runCli(verifyArgs(fixture.snapshotPath)));
    const artifactRelative = path.join("artifacts", "room-backup", fixture.representative.storedName);

    const missing = copySnapshot(fixture, "missing");
    rmSync(path.join(missing, artifactRelative));
    expectCliFailure(runCli(verifyArgs(missing)));

    const extra = copySnapshot(fixture, "extra");
    writeFileSync(path.join(extra, "artifacts", "unexpected.bin"), "extra");
    expectCliFailure(runCli(verifyArgs(extra)));

    const tampered = copySnapshot(fixture, "tampered");
    writeFileSync(path.join(tampered, artifactRelative), "tampered");
    expectCliFailure(runCli(verifyArgs(tampered)));

    const manifestTampered = copySnapshot(fixture, "manifest-tampered");
    writeFileSync(path.join(manifestTampered, "manifest.json"), "{}\n", "utf8");
    expectCliFailure(runCli(verifyArgs(manifestTampered)));

    const digestTampered = copySnapshot(fixture, "digest-tampered");
    writeFileSync(path.join(digestTampered, "manifest.sha256"), `${"0".repeat(64)}\n`, "utf8");
    expectCliFailure(runCli(verifyArgs(digestTampered)));

    for (const [label, unsafePath] of [
      ["parent-path", "../outside.blob"],
      ["absolute-path", path.join(fixture.root, "outside.blob")],
      ["windows-absolute-path", "C:\\outside\\artifact.blob"],
    ]) {
      const unsafe = copySnapshot(fixture, label);
      rewriteManifest(unsafe, (manifest) => {
        const artifacts = manifest.artifacts as Array<Record<string, unknown>>;
        artifacts[0].path = unsafePath;
      });
      expectCliFailure(runCli(verifyArgs(unsafe)));
    }

    const linked = copySnapshot(fixture, "symlink-escape");
    const outside = path.join(fixture.root, "outside-artifacts");
    mkdirSync(outside);
    cpSync(path.join(linked, "artifacts", "room-backup"), path.join(outside, "room-backup"), { recursive: true });
    rmSync(path.join(linked, "artifacts", "room-backup"), { recursive: true, force: true });
    makeDirectoryLink(path.join(outside, "room-backup"), path.join(linked, "artifacts", "room-backup"));
    expectCliFailure(runCli(verifyArgs(linked)));

    const linkedDestinationRoot = path.join(fixture.root, "linked-backup-root");
    const outsideDestinationRoot = path.join(fixture.root, "outside-backup-root");
    mkdirSync(outsideDestinationRoot);
    makeDirectoryLink(outsideDestinationRoot, linkedDestinationRoot);
    const linkedDestination = path.join(linkedDestinationRoot, "snapshot");
    const linkedArgs = backupArgs(fixture, linkedDestination).map((value, index, values) =>
      values[index - 1] === "--backup-root" ? linkedDestinationRoot : value,
    );
    expectCliFailure(runCli(linkedArgs));
    expect(readdirSync(outsideDestinationRoot)).toEqual([]);
  } finally {
    fixture.keeper.close();
  }
});

test("restore drill proves representative download in an isolated target", ({}, testInfo) => {
  const fixture = createValidSnapshot(testInfo, "restore");
  const target = path.join(fixture.root, "restores", "candidate-001");
  try {
    const result = runCli(restoreArgs(fixture, target, 31873), 45_000);
    expectCliSuccess(result);
    expect(lastJson(result.stdout)).toMatchObject({
      command: "restore-drill",
      integrity: "ok",
      artifactCount: 1,
      representative: {
        artifactId: fixture.representative.id,
        sha256: fixture.representative.sha256,
        byteSize: fixture.representative.bytes.length,
        downloadVerified: true,
      },
    });
    expect(readFileSync(path.join(target, "data", "artifacts", "room-backup", fixture.representative.storedName)))
      .toEqual(fixture.representative.bytes);
    const restored = new DatabaseSync(path.join(target, "data", "opencollab.sqlite"), { readOnly: true });
    try {
      expect(restored.prepare("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
      expect(restored.prepare("SELECT COUNT(*) count FROM artifacts").get()).toEqual({ count: 1 });
    } finally {
      restored.close();
    }
    expect(existsSync(path.join(target, "dist", "restore-report.json"))).toBe(true);
  } finally {
    fixture.keeper.close();
  }
});

test("restore safety refuses production path port and symlink escape", ({}, testInfo) => {
  const fixture = createValidSnapshot(testInfo, "restore-safety");
  const restoreRoot = path.join(fixture.root, "restores");
  mkdirSync(restoreRoot);
  const liveData = path.join(workspaceRoot, ".data");
  const liveBefore = treeState(liveData);
  const snapshotBefore = treeState(fixture.snapshotPath);
  try {
    const portTarget = path.join(restoreRoot, "port-3108");
    expectCliFailure(runCli(restoreArgs(fixture, portTarget, 3108)));
    expect(existsSync(portTarget)).toBe(false);

    expectCliFailure(runCli(restoreArgs(fixture, fixture.snapshotPath, 31874)));
    expect(treeState(fixture.snapshotPath)).toBe(snapshotBefore);

    const workspaceArgs = restoreArgs(fixture, workspaceRoot, 31875, ["--dist", path.join(workspaceRoot, ".next-test")]);
    expectCliFailure(runCli(workspaceArgs));

    const liveArgs = restoreArgs(fixture, liveData, 31876, ["--dist", path.join(liveData, "dist")]);
    expectCliFailure(runCli(liveArgs));
    expect(treeState(liveData)).toBe(liveBefore);

    const existing = path.join(restoreRoot, "existing-empty");
    mkdirSync(existing);
    const existingBefore = treeState(existing);
    expectCliFailure(runCli(restoreArgs(fixture, existing, 31877)));
    expect(treeState(existing)).toBe(existingBefore);

    const escaped = path.join(restoreRoot, "..", "escaped-restore");
    expectCliFailure(runCli(restoreArgs(fixture, escaped, 31878)));
    expect(existsSync(escaped)).toBe(false);

    const outside = path.join(fixture.root, "outside-restore-root");
    const link = path.join(restoreRoot, "linked");
    mkdirSync(outside);
    makeDirectoryLink(outside, link);
    const linkedTarget = path.join(link, "candidate");
    expectCliFailure(runCli(restoreArgs(fixture, linkedTarget, 31879)));
    expect(readdirSync(outside)).toEqual([]);

    const unsafeDistTarget = path.join(restoreRoot, "unsafe-dist");
    const unsafeDistArgs = restoreArgs(fixture, unsafeDistTarget, 31880, ["--dist", path.join(workspaceRoot, ".next-prod")]);
    expectCliFailure(runCli(unsafeDistArgs));
    expect(existsSync(unsafeDistTarget)).toBe(false);
  } finally {
    fixture.keeper.close();
    expect(treeState(liveData)).toBe(liveBefore);
  }
});

test("repository identity rejects fake workspace and production path aliases", ({}, testInfo) => {
  const fixture = createValidSnapshot(testInfo, "workspace-anchor");
  const fakeWorkspace = path.join(fixture.root, "caller-selected-workspace");
  mkdirSync(fakeWorkspace);
  let nextPort = 31881;
  const runRefusal = (
    label: string,
    workspace: string,
    restoreRootFor: (repositoryRoot: string) => string,
    targetFor: (repositoryRoot: string) => string,
    expectedError: string,
    setup?: (repositoryRoot: string) => void,
    cwd = workspaceRoot,
  ) => {
    const repository = copyCliRepository(fixture, label);
    setup?.(repository.root);
    const before = treeState(repository.root);
    const result = runCli(anchoredRestoreArgs(
      fixture,
      workspace,
      restoreRootFor(repository.root),
      targetFor(repository.root),
      nextPort++,
    ), 45_000, repository.commandPath, cwd);
    expectCliRefusal(result, expectedError);
    expect(treeState(repository.root), `${label} changed the script-anchored repository`).toBe(before);
    return repository;
  };

  try {
    runRefusal(
      "fake-data",
      fakeWorkspace,
      (root) => path.join(root, ".data"),
      (root) => path.join(root, ".data", "candidate"),
      "WORKSPACE_ASSERTION_FAILED",
    );
    runRefusal(
      "fake-database",
      fakeWorkspace,
      (root) => path.join(root, ".data"),
      (root) => path.join(root, ".data", "opencollab.sqlite"),
      "WORKSPACE_ASSERTION_FAILED",
    );
    runRefusal(
      "fake-artifacts",
      fakeWorkspace,
      (root) => path.join(root, ".data", "artifacts"),
      (root) => path.join(root, ".data", "artifacts", "candidate"),
      "WORKSPACE_ASSERTION_FAILED",
      (root) => {
        mkdirSync(path.join(root, ".data", "artifacts"), { recursive: true });
        writeFileSync(path.join(root, ".data", "artifacts", "retained.txt"), "unchanged", "utf8");
      },
    );

    const relativeRepository = copyCliRepository(fixture, "relative-workspace");
    const relativeBefore = treeState(relativeRepository.root);
    const relativeRoot = path.join(relativeRepository.root, "recovery");
    expectCliRefusal(runCli(anchoredRestoreArgs(
      fixture,
      path.relative(fixture.root, relativeRepository.root),
      relativeRoot,
      path.join(relativeRoot, "candidate"),
      nextPort++,
    ), 45_000, relativeRepository.commandPath, fixture.root), "WORKSPACE_ASSERTION_FAILED");
    expect(treeState(relativeRepository.root)).toBe(relativeBefore);

    const directRepository = copyCliRepository(fixture, "direct-production");
    const directBefore = treeState(directRepository.root);
    for (const [restoreRoot, target] of [
      [path.join(directRepository.root, ".data"), path.join(directRepository.root, ".data", "candidate")],
      [path.join(directRepository.root, ".data"), path.join(directRepository.root, ".data", "opencollab.sqlite")],
      [path.join(directRepository.root, ".data", "artifacts"), path.join(directRepository.root, ".data", "artifacts", "candidate")],
    ]) {
      expectCliRefusal(runCli(anchoredRestoreArgs(
        fixture,
        directRepository.root,
        restoreRoot,
        target,
        nextPort++,
      ), 45_000, directRepository.commandPath), "PRODUCTION_TARGET_REFUSED");
    }
    expect(treeState(directRepository.root)).toBe(directBefore);

    const aliasRepository = copyCliRepository(fixture, "symlink-workspace");
    const workspaceLink = path.join(fixture.root, "repository-workspace-link");
    makeDirectoryLink(aliasRepository.root, workspaceLink);
    const aliasBefore = treeState(aliasRepository.root);
    const aliasRestoreRoot = path.join(aliasRepository.root, "recovery");
    expectCliRefusal(runCli(anchoredRestoreArgs(
      fixture,
      workspaceLink,
      aliasRestoreRoot,
      path.join(aliasRestoreRoot, "candidate"),
      nextPort++,
    ), 45_000, aliasRepository.commandPath), "WORKSPACE_ASSERTION_FAILED");
    expect(treeState(aliasRepository.root)).toBe(aliasBefore);

    if (process.platform === "win32") {
      const caseRepository = copyCliRepository(fixture, "case-workspace");
      const caseAlias = path.join(path.dirname(caseRepository.root), path.basename(caseRepository.root).toUpperCase());
      expect(caseAlias).not.toBe(caseRepository.root);
      const caseBefore = treeState(caseRepository.root);
      const caseRestoreRoot = path.join(caseRepository.root, "recovery");
      expectCliRefusal(runCli(anchoredRestoreArgs(
        fixture,
        caseAlias,
        caseRestoreRoot,
        path.join(caseRestoreRoot, "candidate"),
        nextPort++,
      ), 45_000, caseRepository.commandPath), "WORKSPACE_ASSERTION_FAILED");
      expect(treeState(caseRepository.root)).toBe(caseBefore);

      const dottedRepository = copyCliRepository(fixture, "trailing-dot");
      const dottedBefore = treeState(dottedRepository.root);
      const dottedRestoreRoot = path.join(dottedRepository.root, ".data.");
      expectCliRefusal(runCli(anchoredRestoreArgs(
        fixture,
        dottedRepository.root,
        dottedRestoreRoot,
        path.join(dottedRestoreRoot, "candidate"),
        nextPort++,
      ), 45_000, dottedRepository.commandPath), "RESTORE_ROOT_REFUSED");
      expect(treeState(dottedRepository.root)).toBe(dottedBefore);
    }
  } finally {
    fixture.keeper.close();
  }
});
