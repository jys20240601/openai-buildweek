import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import net from "node:net";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { spawn, spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";

const root = process.cwd();
const lifecyclePath = path.join(root, "scripts", "wedig-production-task.ps1");
const ensurePath = path.join(root, "scripts", "start-wedig-production.ps1");
const readinessPath = path.join(root, "scripts", "classroom-status.ps1");
const isWindows = process.platform === "win32";
const powershell = "powershell.exe";
const fixtureRoot = path.join(root, "test-results", `phase5-readiness-${process.pid}`);
const ownedProcesses = new Map<number, ProcessIdentity>();
test.describe.configure({ mode: "serial" });

type CommandResult = { status: number | null; stdout: string; stderr: string };
type ProcessIdentity = {
  pid: number;
  name: string;
  commandLine: string;
  startedAt: string;
};

function quote(value: string) {
  return `'${value.replaceAll("'", "''")}'`;
}

function runPowerShell(file: string, args: string[], env: Partial<NodeJS.ProcessEnv> = {}): CommandResult {
  mkdirSync(fixtureRoot, { recursive: true });
  const callId = randomUUID();
  const stdoutPath = path.join(fixtureRoot, `${callId}.stdout`);
  const stderrPath = path.join(fixtureRoot, `${callId}.stderr`);
  const stdout = openSync(stdoutPath, "w"), stderr = openSync(stderrPath, "w");
  const result = spawnSync(
    powershell,
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", file, ...args],
    { cwd: root, env: { ...process.env, ...env }, stdio: ["ignore", stdout, stderr] },
  );
  closeSync(stdout); closeSync(stderr);
  const stdoutText = readFileSync(stdoutPath, "utf8"), stderrText = readFileSync(stderrPath, "utf8");
  rmSync(stdoutPath, { force: true }); rmSync(stderrPath, { force: true });
  return {
    status: result.status,
    stdout: stdoutText,
    stderr: stderrText || result.error?.message || "",
  };
}

function parseJson(result: CommandResult) {
  expect(result.status, result.stderr || result.stdout).toBe(0);
  return JSON.parse(result.stdout.trim()) as Record<string, unknown>;
}

async function freePort() {
  const server = net.createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No fixture port");
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return address.port;
}

function waitForFile(file: string, timeout = 8_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (existsSync(file)) return Number(readFileSync(file, "utf8").trim());
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
  }
  throw new Error(`Timed out waiting for ${file}`);
}

function readProcessIdentity(pid: number): ProcessIdentity | null {
  if (!isWindows) return null;
  const script = `$process=Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" -ErrorAction SilentlyContinue;if($null -eq $process){exit 3};[ordered]@{pid=[int]$process.ProcessId;name=[string]$process.Name;commandLine=[string]$process.CommandLine;startedAt=$process.CreationDate.ToUniversalTime().ToString("o")}|ConvertTo-Json -Compress`;
  const result = spawnSync(
    powershell,
    ["-NoProfile", "-NonInteractive", "-Command", script],
    { cwd: root, encoding: "utf8", windowsHide: true },
  );
  if (result.status !== 0 || !result.stdout.trim()) return null;
  return JSON.parse(result.stdout.trim()) as ProcessIdentity;
}

function rememberOwnedProcess(pid: number, requiredCommandFragments: string[]) {
  const identity = readProcessIdentity(pid);
  if (!identity) throw new Error(`Owned fixture process ${pid} disappeared before identity capture`);
  for (const fragment of requiredCommandFragments) {
    if (!identity.commandLine.includes(fragment)) throw new Error(`Fixture process identity mismatch for ${pid}`);
  }
  ownedProcesses.set(pid, identity);
  return identity;
}

function isSameOwnedProcess(expected: ProcessIdentity, actual: ProcessIdentity | null) {
  return Boolean(actual &&
    actual.pid === expected.pid &&
    actual.name === expected.name &&
    actual.commandLine === expected.commandLine &&
    actual.startedAt === expected.startedAt);
}

function stopOwnedProcess(expected: ProcessIdentity) {
  const actual = readProcessIdentity(expected.pid);
  if (!actual) return true;
  if (!isSameOwnedProcess(expected, actual)) return false;
  try { process.kill(expected.pid); return true; } catch { return false; }
}

test.beforeAll(() => {
  rmSync(fixtureRoot, { recursive: true, force: true });
  mkdirSync(fixtureRoot, { recursive: true });
});

test.afterAll(() => {
  const refused: number[] = [];
  for (const identity of ownedProcesses.values()) {
    if (!stopOwnedProcess(identity)) refused.push(identity.pid);
  }
  const deadline = Date.now() + 3_000;
  while (Date.now() < deadline) {
    const alive = [...ownedProcesses.values()].some((identity) => isSameOwnedProcess(identity, readProcessIdentity(identity.pid)));
    if (!alive) break;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  }
  if (refused.length) throw new Error(`Refused cleanup for reused or changed PID identity: ${refused.join(",")}`);
});

test("task install status remove is exact idempotent and preserves unrelated fixture state", () => {
  if (!existsSync(lifecyclePath)) return;
  const source = existsSync(lifecyclePath) ? readFileSync(lifecyclePath, "utf8") : "";
  for (const contract of [
    "StartWhenAvailable",
    "IgnoreNew",
    "RestartCount",
    "Startup",
    "Logon",
    "PT1M",
    "Register-ScheduledTask",
    "Unregister-ScheduledTask",
  ]) expect(source, contract).toContain(contract);
  expect(source).not.toMatch(/ConvertFrom-SecureString|password\s*=\s*["']/i);
  if (!isWindows) return;

  const statePath = path.join(fixtureRoot, "scheduled-tasks.json");
  const taskName = `WeDig Phase5 Fixture ${randomUUID()}`;
  writeFileSync(statePath, `${JSON.stringify({ tasks: { unrelated: { marker: "preserve" } } }, null, 2)}\n`);
  const common = [
    "-TaskName", taskName,
    "-ProjectRoot", fixtureRoot,
    "-LauncherPath", ensurePath,
    "-Port", "43128",
    "-PrincipalUser", "fixture-user",
    "-FixtureStatePath", statePath,
    "-Json",
  ];
  const installed = parseJson(runPowerShell(lifecyclePath, ["-Mode", "Install", ...common]));
  expect(installed).toMatchObject({ mode: "install", taskName, changed: true, exact: true });
  const repeated = parseJson(runPowerShell(lifecyclePath, ["-Mode", "Install", ...common]));
  expect(repeated).toMatchObject({ mode: "install", taskName, changed: false, exact: true });
  const status = parseJson(runPowerShell(lifecyclePath, ["-Mode", "Status", ...common]));
  expect(status).toMatchObject({ mode: "status", taskName, exact: true });
  expect(JSON.stringify(status)).not.toContain(fixtureRoot);

  const state = JSON.parse(readFileSync(statePath, "utf8")) as { tasks: Record<string, Record<string, unknown>> };
  expect(state.tasks.unrelated).toEqual({ marker: "preserve" });
  expect(JSON.stringify(state)).not.toMatch(/passwordValue|secret|credential/i);
  const fixtureTask = state.tasks[taskName];
  expect(fixtureTask).toMatchObject({
    port: 43128,
    projectRoot: path.resolve(fixtureRoot),
    principal: { userId: "fixture-user", logonType: "Password" },
    settings: {
      startWhenAvailable: true,
      multipleInstances: "IgnoreNew",
      restartCount: 3,
      restartInterval: "PT1M",
    },
  });
  expect(fixtureTask.actions).toHaveLength(1);
  expect((fixtureTask.actions as Array<{ arguments: string }>)[0].arguments).toContain("-ExpectedPort 43128");
  expect((fixtureTask.triggers as Array<{ type: string }>).map((trigger) => trigger.type)).toEqual([
    "Startup",
    "Logon",
    "Repetition",
  ]);

  const extraActionState = JSON.parse(readFileSync(statePath, "utf8")) as { tasks: Record<string, Record<string, unknown>> };
  const actions = extraActionState.tasks[taskName].actions as Array<Record<string, unknown>>;
  actions.push({ ...actions[0] });
  writeFileSync(statePath, `${JSON.stringify(extraActionState, null, 2)}\n`);
  expect(runPowerShell(lifecyclePath, ["-Mode", "Status", ...common]).status).not.toBe(0);
  parseJson(runPowerShell(lifecyclePath, ["-Mode", "Install", ...common]));

  const extraTriggerState = JSON.parse(readFileSync(statePath, "utf8")) as { tasks: Record<string, Record<string, unknown>> };
  (extraTriggerState.tasks[taskName].triggers as Array<Record<string, unknown>>).push({ type: "Unknown", class: "InjectedTrigger" });
  writeFileSync(statePath, `${JSON.stringify(extraTriggerState, null, 2)}\n`);
  expect(runPowerShell(lifecyclePath, ["-Mode", "Status", ...common]).status).not.toBe(0);
  parseJson(runPowerShell(lifecyclePath, ["-Mode", "Install", ...common]));

  const settingState = JSON.parse(readFileSync(statePath, "utf8")) as { tasks: Record<string, Record<string, unknown>> };
  (settingState.tasks[taskName].settings as Record<string, unknown>).restartCount = 9;
  writeFileSync(statePath, `${JSON.stringify(settingState, null, 2)}\n`);
  const driftedSetting = runPowerShell(lifecyclePath, ["-Mode", "Status", ...common]);
  expect(driftedSetting.status).not.toBe(0);
  expect(driftedSetting.stdout).not.toContain(fixtureRoot);
  parseJson(runPowerShell(lifecyclePath, ["-Mode", "Install", ...common]));
  const removed = parseJson(runPowerShell(lifecyclePath, ["-Mode", "Remove", ...common]));
  expect(removed).toMatchObject({ mode: "remove", taskName, changed: true });
  const finalState = JSON.parse(readFileSync(statePath, "utf8")) as { tasks: Record<string, unknown> };
  expect(finalState.tasks[taskName]).toBeUndefined();
  expect(finalState.tasks.unrelated).toEqual({ marker: "preserve" });
});

test("listener refusal and exact server tunnel recovery preserve unrelated children", async () => {
  if (!existsSync(lifecyclePath)) return;
  const source = readFileSync(ensurePath, "utf8");
  for (const contract of [
    "ExpectedServerCommandFragments",
    "TunnelMetricsUrl",
    "ha_connections",
    "ExpectedBuildId",
    "PublicOrigin",
    "WindowStyle Hidden",
  ]) expect(source.toLowerCase(), contract).toContain(contract.toLowerCase());
  if (!isWindows) return;

  const port = await freePort(), metricsPort = await freePort();
  const unrelatedPort = await freePort();
  const serverFile = path.join(fixtureRoot, "fake-server.cjs");
  const tunnelFile = path.join(fixtureRoot, "fake-tunnel.cjs");
  const serverPid = path.join(fixtureRoot, "server.pid");
  const tunnelPid = path.join(fixtureRoot, "tunnel.pid");
  const unrelatedPid = path.join(fixtureRoot, "unrelated.pid");
  writeFileSync(serverFile, `const http=require("node:http"),fs=require("node:fs");const a=Object.fromEntries(process.argv.slice(2).map((v,i,x)=>v.startsWith("--")?[v.slice(2),x[i+1]]:null).filter(Boolean));fs.writeFileSync(a.pid,String(process.pid));http.createServer((q,r)=>{r.setHeader("content-type","application/json");r.end(JSON.stringify(q.url==="/api/health"?{service:"wedig",schemaVersion:Number(a.schema),buildId:a.build}:{ok:true}))}).listen(Number(a.port),"127.0.0.1");`);
  writeFileSync(tunnelFile, `const http=require("node:http"),fs=require("node:fs");const a=Object.fromEntries(process.argv.slice(2).map((v,i,x)=>v.startsWith("--")?[v.slice(2),x[i+1]]:null).filter(Boolean));fs.writeFileSync(a.pid,String(process.pid));http.createServer((q,r)=>{r.end("cloudflared_tunnel_ha_connections 4\\n")}).listen(Number(a.metrics),"127.0.0.1");`);

  const configPath = path.join(fixtureRoot, "ensure.json");
  const tunnelConfig = path.join(fixtureRoot, "tunnel.yml");
  writeFileSync(tunnelConfig, "tunnel: fixture\n");
  const settings = {
    projectRoot: fixtureRoot,
    outputDir: path.join(fixtureRoot, "logs"),
    port,
    databasePath: path.join(fixtureRoot, "fixture.sqlite"),
    artifactRoot: path.join(fixtureRoot, "artifacts"),
    skipOAuthCheck: true,
    startupTimeoutSeconds: 8,
    expectedBuildId: "phase5-build",
    expectedSchemaVersion: 14,
    localOrigin: `http://127.0.0.1:${port}`,
    publicOrigin: `http://127.0.0.1:${port}`,
    server: {
      executable: process.execPath,
      arguments: [serverFile, "--pid", serverPid, "--port", String(port), "--schema", "14", "--build", "phase5-build", "--project-root", fixtureRoot, "next", "start"],
      expectedExecutableName: path.basename(process.execPath),
      expectedCommandFragments: [serverFile, fixtureRoot, "next", "start", String(port)],
    },
    tunnel: {
      executable: process.execPath,
      configPath: tunnelConfig,
      name: "wedig-phase5-fixture",
      arguments: [tunnelFile, "--pid", tunnelPid, "--metrics", String(metricsPort), "--config", tunnelConfig, "tunnel", "run", "wedig-phase5-fixture"],
      expectedExecutableName: path.basename(process.execPath),
      expectedCommandFragments: [tunnelFile, tunnelConfig, "wedig-phase5-fixture", String(metricsPort)],
      metricsUrl: `http://127.0.0.1:${metricsPort}/metrics`,
    },
  };
  writeFileSync(configPath, `${JSON.stringify(settings, null, 2)}\n`);
  const first = runPowerShell(ensurePath, ["-SettingsPath", configPath, "-Json"]);
  expect(first.status, first.stderr || first.stdout).toBe(0);
  const firstServerPid = waitForFile(serverPid), firstTunnelPid = waitForFile(tunnelPid);
  const firstServerIdentity = rememberOwnedProcess(firstServerPid, [serverFile, fixtureRoot, String(port)]);
  const firstTunnelIdentity = rememberOwnedProcess(firstTunnelPid, [tunnelFile, tunnelConfig, String(metricsPort)]);

  spawn(process.execPath, [serverFile, "--pid", unrelatedPid, "--port", String(unrelatedPort), "--schema", "1", "--build", "other"], { stdio: "ignore" });
  const sentinelPid = waitForFile(unrelatedPid);
  const sentinelIdentity = rememberOwnedProcess(sentinelPid, [serverFile, String(unrelatedPort), "other"]);
  expect(stopOwnedProcess({ ...sentinelIdentity, startedAt: "1970-01-01T00:00:00.0000000Z" })).toBe(false);
  expect(() => process.kill(sentinelPid, 0)).not.toThrow();
  expect(stopOwnedProcess(firstServerIdentity)).toBe(true);
  rmSync(serverPid, { force: true });
  const repairedServer = runPowerShell(ensurePath, ["-SettingsPath", configPath, "-Json"]);
  expect(repairedServer.status, repairedServer.stderr || repairedServer.stdout).toBe(0);
  const secondServerPid = waitForFile(serverPid);
  rememberOwnedProcess(secondServerPid, [serverFile, fixtureRoot, String(port)]);
  expect(secondServerPid).not.toBe(firstServerPid);
  expect(() => process.kill(sentinelPid, 0)).not.toThrow();

  expect(stopOwnedProcess(firstTunnelIdentity)).toBe(true);
  rmSync(tunnelPid, { force: true });
  const repairedTunnel = runPowerShell(ensurePath, ["-SettingsPath", configPath, "-Json"]);
  expect(repairedTunnel.status, repairedTunnel.stderr || repairedTunnel.stdout).toBe(0);
  const secondTunnelPid = waitForFile(tunnelPid);
  rememberOwnedProcess(secondTunnelPid, [tunnelFile, tunnelConfig, String(metricsPort)]);
  expect(secondTunnelPid).not.toBe(firstTunnelPid);
  expect(() => process.kill(sentinelPid, 0)).not.toThrow();

  const occupiedSettings = { ...settings, port: unrelatedPort, localOrigin: `http://127.0.0.1:${unrelatedPort}`, server: { ...settings.server, arguments: [...settings.server.arguments.slice(0, 5), String(unrelatedPort), ...settings.server.arguments.slice(6)], expectedCommandFragments: [serverFile, fixtureRoot, "next", "start", String(unrelatedPort)] } };
  const occupiedConfig = path.join(fixtureRoot, "occupied.json");
  writeFileSync(occupiedConfig, `${JSON.stringify(occupiedSettings, null, 2)}\n`);
  const refused = runPowerShell(ensurePath, ["-SettingsPath", occupiedConfig, "-Json"]);
  expect(refused.status).not.toBe(0);
  expect(() => process.kill(sentinelPid, 0)).not.toThrow();
});

test("readiness always emits five safe rows and atomically retains the last complete snapshot", async () => {
  if (!existsSync(lifecyclePath)) return;
  const source = readFileSync(readinessPath, "utf8");
  for (const contract of [
    "WEDIG_READINESS_PATH",
    "artifactStorage",
    "connectorCompatibility",
    "publicOrigin",
    "File]::Replace",
    "integrity_check",
    "ha_connections",
  ]) expect(source, contract).toContain(contract);
  if (!isWindows) return;

  const port = await freePort(), metricsPort = await freePort();
  const artifactRoot = path.join(fixtureRoot, "readiness-artifacts");
  const roomDir = path.join(artifactRoot, "room-fixture");
  mkdirSync(roomDir, { recursive: true });
  const artifactBytes = Buffer.from("phase5 readiness artifact", "utf8");
  const artifactFile = path.join(roomDir, "artifact.txt");
  writeFileSync(artifactFile, artifactBytes);
  const artifactSha = createHash("sha256").update(artifactBytes).digest("hex");
  const databasePath = path.join(fixtureRoot, "readiness.sqlite");
  const database = new DatabaseSync(databasePath);
  database.exec("CREATE TABLE schema_migrations(version INTEGER); INSERT INTO schema_migrations VALUES(14); CREATE TABLE artifacts(id TEXT, room_id TEXT, stored_name TEXT, sha256 TEXT, version INTEGER); CREATE TABLE artifact_publication_decisions(artifact_id TEXT, artifact_version INTEGER, decision_version INTEGER, decision TEXT);");
  database.prepare("INSERT INTO artifacts VALUES(?,?,?,?,?)").run("artifact-fixture", "room-fixture", "artifact.txt", artifactSha, 1);
  database.prepare("INSERT INTO artifact_publication_decisions VALUES(?,?,?,?)").run("artifact-fixture", 1, 1, "publish");
  database.close();

  const releaseId = "wedig-phase5-fixture";
  const manifestPath = path.join(fixtureRoot, "release.json");
  const manifest = {
    schemaVersion: 1,
    releaseId,
    frozen: true,
    createdAt: "2026-07-21T00:00:00.000Z",
    frozenAt: "2026-07-21T00:01:00.000Z",
    sourceCommit: "a".repeat(40),
    buildId: "phase5-build",
    versions: { app: "1.0.0", connector: "1.0.0", node: process.versions.node, codex: "0.144.6", modelPolicy: "codex-room-policy-v1", schema: "14", rubric: "buildweek-evidence-v1" },
    compatibility: { node: ">=22.16.0 <25.0.0", codex: ">=0.144.0 <1.0.0", connector: ">=1.0.0 <2.0.0" },
  };
  const manifestSource = `${JSON.stringify(manifest, null, 2)}\n`;
  writeFileSync(manifestPath, manifestSource);
  writeFileSync(`${manifestPath}.sha256`, `${createHash("sha256").update(manifestSource).digest("hex")}\n`);
  const snapshotPath = path.join(fixtureRoot, "readiness.json");
  const configPath = path.join(fixtureRoot, "readiness-config.json");
  writeFileSync(configPath, `${JSON.stringify({
    baseUrl: `http://127.0.0.1:${port}`,
    publicOrigin: `http://127.0.0.1:${port}`,
    dataPath: databasePath,
    artifactRoot,
    releaseManifestPath: manifestPath,
    readinessPath: snapshotPath,
    tunnelMetricsUrl: `http://127.0.0.1:${metricsPort}/metrics`,
    observedNodeVersion: process.versions.node,
    observedCodexVersion: "0.144.6",
    observedConnectorVersion: "1.0.0",
  }, null, 2)}\n`);
  const serverPid = path.join(fixtureRoot, "readiness-server.pid"), tunnelPid = path.join(fixtureRoot, "readiness-tunnel.pid");
  const serverFile = path.join(fixtureRoot, "fake-server.cjs"), tunnelFile = path.join(fixtureRoot, "fake-tunnel.cjs");
  writeFileSync(serverFile, `const http=require("node:http"),fs=require("node:fs");const a=Object.fromEntries(process.argv.slice(2).map((v,i,x)=>v.startsWith("--")?[v.slice(2),x[i+1]]:null).filter(Boolean));fs.writeFileSync(a.pid,String(process.pid));http.createServer((q,r)=>{r.setHeader("content-type","application/json");r.end(JSON.stringify(q.url==="/api/health"?{service:"wedig",schemaVersion:Number(a.schema),buildId:a.build}:{ok:true}))}).listen(Number(a.port),"127.0.0.1");`);
  writeFileSync(tunnelFile, `const http=require("node:http"),fs=require("node:fs");const a=Object.fromEntries(process.argv.slice(2).map((v,i,x)=>v.startsWith("--")?[v.slice(2),x[i+1]]:null).filter(Boolean));fs.writeFileSync(a.pid,String(process.pid));http.createServer((q,r)=>{r.end("cloudflared_tunnel_ha_connections 4\\n")}).listen(Number(a.metrics),"127.0.0.1");`);
  spawn(process.execPath, [serverFile, "--pid", serverPid, "--port", String(port), "--schema", "14", "--build", "phase5-build"], { stdio: "ignore" });
  spawn(process.execPath, [tunnelFile, "--pid", tunnelPid, "--metrics", String(metricsPort)], { stdio: "ignore" });
  const readinessServerIdentity = rememberOwnedProcess(waitForFile(serverPid), [serverFile, String(port), "phase5-build"]);
  rememberOwnedProcess(waitForFile(tunnelPid), [tunnelFile, String(metricsPort)]);

  const ready = parseJson(runPowerShell(readinessPath, ["-SettingsPath", configPath, "-Json"]));
  expect(ready).toMatchObject({ releaseId, ready: true });
  expect((ready.rows as Array<{ key: string; state: string }>).map((row) => row.key)).toEqual([
    "application", "database", "artifactStorage", "connectorCompatibility", "publicOrigin",
  ]);
  expect((ready.rows as Array<{ state: string }>).every((row) => row.state === "ready")).toBe(true);
  const serialized = JSON.stringify(ready);
  for (const forbidden of [fixtureRoot, String(process.pid), "127.0.0.1", "metrics", "tunnel", "sqlite", "Exception"]) {
    expect(serialized).not.toContain(forbidden);
  }
  const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8"));
  expect(Object.keys(snapshot).sort()).toEqual(["checks", "observedAt", "releaseId", "schemaVersion"]);
  expect(Object.keys(snapshot.checks)).toEqual(["application", "database", "artifactStorage", "connectorCompatibility", "publicOrigin"]);
  expect(Object.values(snapshot.checks).every((value) => JSON.stringify(value) === '{"state":"ready"}')).toBe(true);

  const previous = readFileSync(snapshotPath, "utf8");
  const interrupted = runPowerShell(readinessPath, ["-SettingsPath", configPath, "-Json", "-SimulatePublishFailure"]);
  expect(interrupted.status).not.toBe(0);
  expect(readFileSync(snapshotPath, "utf8")).toBe(previous);

  const unfrozenManifestSource = `${JSON.stringify({ ...manifest, frozen: false, frozenAt: null }, null, 2)}\n`;
  writeFileSync(manifestPath, unfrozenManifestSource);
  writeFileSync(`${manifestPath}.sha256`, `${createHash("sha256").update(unfrozenManifestSource).digest("hex")}\n`);
  const unfrozen = runPowerShell(readinessPath, ["-SettingsPath", configPath, "-Json"]);
  expect(unfrozen.status).not.toBe(0);
  expect(JSON.parse(unfrozen.stdout.trim())).toMatchObject({ releaseId: null, ready: false });
  expect(readFileSync(snapshotPath, "utf8")).toBe(previous);

  const unsafeCanary = `${fixtureRoot}-must-not-leak`;
  const unsafeManifestSource = `${JSON.stringify({ ...manifest, releaseId: unsafeCanary }, null, 2)}\n`;
  writeFileSync(manifestPath, unsafeManifestSource);
  writeFileSync(`${manifestPath}.sha256`, `${createHash("sha256").update(unsafeManifestSource).digest("hex")}\n`);
  const rejected = runPowerShell(readinessPath, ["-SettingsPath", configPath, "-Json"]);
  expect(rejected.status).not.toBe(0);
  const rejectedOutput = JSON.parse(rejected.stdout.trim());
  expect(rejectedOutput).toMatchObject({ releaseId: null, ready: false });
  expect(JSON.stringify(rejectedOutput)).not.toContain(unsafeCanary);
  expect(readFileSync(snapshotPath, "utf8")).toBe(previous);
  writeFileSync(manifestPath, manifestSource);
  writeFileSync(`${manifestPath}.sha256`, `${createHash("sha256").update(manifestSource).digest("hex")}\n`);

  expect(stopOwnedProcess(readinessServerIdentity)).toBe(true);
  const failed = runPowerShell(readinessPath, ["-SettingsPath", configPath, "-Json"]);
  expect(failed.status).not.toBe(0);
  const failedSnapshot = JSON.parse(readFileSync(snapshotPath, "utf8"));
  expect(Object.keys(failedSnapshot.checks)).toHaveLength(5);
  expect(failedSnapshot.checks.application.state).toBe("failed");
});

test("RED phase5 readiness requires missing lifecycle implementation", () => {
  expect(existsSync(lifecyclePath), "PHASE5_RED_READINESS_EXPECTED: lifecycle controller is missing").toBe(true);
});
