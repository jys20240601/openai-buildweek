import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

const root = process.cwd();
const script = path.join(root, "scripts", "phase5-candidate-cutover.ps1");
const shell = process.platform === "win32"
  ? `${process.env.SystemRoot || "C:\\Windows"}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
  : "pwsh";

function fixture(input) {
  const directory = mkdtempSync(path.join(tmpdir(), "wedig-cutover-"));
  const statePath = path.join(directory, "state.json");
  writeFileSync(statePath, `${JSON.stringify({
    schemaVersion: 1,
    candidateTaskExact: true,
    rollbackTaskExact: true,
    rollbackTaskDisabled: true,
    listener: "previous",
    startResult: "success",
    localHealth: true,
    publicHealth: true,
    releaseState: "not_frozen",
    rollbackResult: true,
    unrelatedProcessCount: 2,
    unrelatedTaskCount: 1,
    tunnelCount: 1,
    ...input,
  })}\n`);
  const result = spawnSync(shell, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, "-FixtureStatePath", statePath, "-Json"], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  rmSync(directory, { recursive: true, force: true });
  assert.equal(result.error, undefined, result.error?.message);
  return { ...result, json: JSON.parse(result.stdout.trim()) };
}

test("candidate cutover succeeds only after exact task listener and public candidate proof", () => {
  const result = fixture({});
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.json, {
    ready: true,
    code: "candidate-ready",
    mutated: true,
    rollback: "not_needed",
    unrelatedProcessesPreserved: true,
    unrelatedTasksPreserved: true,
    tunnelPreserved: true,
  });
});

test("candidate cutover refuses task drift and unexpected listeners before mutation", () => {
  for (const [input, code] of [
    [{ candidateTaskExact: false }, "task-drift"],
    [{ rollbackTaskExact: false }, "task-drift"],
    [{ rollbackTaskDisabled: false }, "task-drift"],
    [{ listener: "unexpected" }, "unexpected-listener"],
    [{ listener: "multiple" }, "unexpected-listener"],
  ]) {
    const result = fixture(input);
    assert.notEqual(result.status, 0);
    assert.equal(result.json.code, code);
    assert.equal(result.json.mutated, false);
    assert.equal(result.json.rollback, "not_needed");
  }
});

test("candidate verification failure performs exact rollback without touching sentinels", () => {
  const restored = fixture({ startResult: "failure" });
  assert.notEqual(restored.status, 0);
  assert.equal(restored.json.code, "candidate-verification-failed");
  assert.equal(restored.json.mutated, true);
  assert.equal(restored.json.rollback, "restored");
  assert.equal(restored.json.unrelatedProcessesPreserved, true);
  assert.equal(restored.json.unrelatedTasksPreserved, true);
  assert.equal(restored.json.tunnelPreserved, true);

  const failed = fixture({ startResult: "failure", rollbackResult: false });
  assert.notEqual(failed.status, 0);
  assert.equal(failed.json.code, "rollback-failed");
  assert.equal(failed.json.rollback, "failed");
});

test("live cutover source contains the fail-closed identity task health release and rollback gates", () => {
  const source = readFileSync(script, "utf8");
  for (const required of [
    "Get-NetTCPConnection -LocalPort 3108",
    "Test-SameIdentity",
    "Stop-Process -Id",
    "Start-ScheduledTask",
    "Invoke-RestMethod",
    'release.state -ceq "not_frozen"',
    "Disable-ScheduledTask",
    "Enable-ScheduledTask",
    '$candidateTaskState.State -ceq "Running"',
    'Fail "rollback-refused"',
  ]) assert.ok(source.includes(required), `missing cutover gate: ${required}`);
  for (const forbidden of ["taskkill", "Stop-Process -Name", "Get-Process node", "Remove-Item"]) {
    assert.ok(!source.includes(forbidden), `unsafe cutover primitive present: ${forbidden}`);
  }
});
