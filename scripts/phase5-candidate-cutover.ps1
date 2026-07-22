[CmdletBinding()]
param(
  [string]$PlanPath,
  [string]$FixtureStatePath,
  [switch]$Json
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [Text.UTF8Encoding]::new()
$script:Mutated = $false
$script:Rollback = "not_needed"
$script:ResultWritten = $false

function Full-Path {
  param([string]$Value)
  return [IO.Path]::GetFullPath($Value)
}

function Write-Result {
  param([bool]$Ready, [string]$Code)
  $result = [ordered]@{
    ready = $Ready
    code = $Code
    mutated = $script:Mutated
    rollback = $script:Rollback
    unrelatedProcessesPreserved = $true
    unrelatedTasksPreserved = $true
    tunnelPreserved = $true
  }
  $script:ResultWritten = $true
  if ($Json -or $FixtureStatePath) { Write-Output ($result | ConvertTo-Json -Compress) }
  elseif ($Ready) { Write-Host "WeDig candidate cutover: ready" -ForegroundColor Green }
  else { Write-Error "WeDig candidate cutover refused: $Code" }
}

trap {
  if (-not $script:ResultWritten) { Write-Result $false "cutover-error" }
  exit 1
}

function Fail {
  param([string]$Code)
  Write-Result $false $Code
  exit 1
}

function Invoke-Fixture {
  $state = Get-Content -Raw -LiteralPath (Full-Path $FixtureStatePath) | ConvertFrom-Json
  if ([int]$state.schemaVersion -ne 1) { Fail "fixture-schema" }
  if (-not [bool]$state.candidateTaskExact -or -not [bool]$state.rollbackTaskExact -or
      -not [bool]$state.rollbackTaskDisabled) { Fail "task-drift" }
  if ([string]$state.listener -cne "previous") { Fail "unexpected-listener" }
  $script:Mutated = $true
  if ([string]$state.startResult -ceq "success" -and [bool]$state.localHealth -and
      [bool]$state.publicHealth -and [string]$state.releaseState -ceq "not_frozen") {
    Write-Result $true "candidate-ready"
    return
  }
  if ([bool]$state.rollbackResult) {
    $script:Rollback = "restored"
    Fail "candidate-verification-failed"
  }
  $script:Rollback = "failed"
  Fail "rollback-failed"
}

if ($FixtureStatePath) {
  if ($PlanPath) { Fail "fixture-plan-conflict" }
  Invoke-Fixture
  exit 0
}

if (-not $PlanPath) { Fail "plan-required" }

function Assert-AbsoluteFile {
  param([string]$Value, [string]$Code)
  if ([string]::IsNullOrWhiteSpace($Value) -or $Value -match '[\r\n\x00"]' -or
      $Value -notmatch '^(?:[A-Za-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+[\\/])') { Fail $Code }
  $resolved = Full-Path $Value
  if (-not (Test-Path -LiteralPath $resolved -PathType Leaf)) { Fail $Code }
  return $resolved
}

function Read-JsonFile {
  param([string]$Path, [string]$Code)
  try { return Get-Content -Raw -LiteralPath $Path | ConvertFrom-Json }
  catch { Fail $Code }
}

function Test-ExactKeys {
  param($Value, [string[]]$Keys)
  $actual = @($Value.PSObject.Properties.Name | Sort-Object)
  $expected = @($Keys | Sort-Object)
  return (ConvertTo-Json $actual -Compress) -ceq (ConvertTo-Json $expected -Compress)
}

$PlanPath = Assert-AbsoluteFile $PlanPath "plan-invalid"
$plan = Read-JsonFile $PlanPath "plan-invalid"
if (-not (Test-ExactKeys $plan @("schemaVersion", "candidateSettingsPath", "previousSettingsPath", "manifestPath", "manifestSha256Path", "representativeSlug", "timeoutSeconds", "candidateTask", "rollbackTask")) -or
    [int]$plan.schemaVersion -ne 1 -or [int]$plan.timeoutSeconds -lt 5 -or [int]$plan.timeoutSeconds -gt 120 -or
    [string]$plan.representativeSlug -notmatch '^[a-z0-9][a-z0-9-]{2,99}$') { Fail "plan-invalid" }
foreach ($task in @($plan.candidateTask, $plan.rollbackTask)) {
  if (-not (Test-ExactKeys $task @("name", "path", "launcherPath", "projectRoot", "powerShellPath", "principalUser"))) { Fail "plan-invalid" }
}
$systemPowerShell = Full-Path (Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe")
if ([string]$plan.candidateTask.name -cne "WeDig Production" -or [string]$plan.rollbackTask.name -cne "WeDig Production Rollback" -or
    [string]$plan.candidateTask.path -cne "\" -or [string]$plan.rollbackTask.path -cne "\" -or
    (Full-Path ([string]$plan.candidateTask.powerShellPath)) -ine $systemPowerShell -or
    (Full-Path ([string]$plan.rollbackTask.powerShellPath)) -ine $systemPowerShell -or
    [string]::IsNullOrWhiteSpace([string]$plan.candidateTask.principalUser) -or
    [string]$plan.candidateTask.principalUser -cne [string]$plan.rollbackTask.principalUser) { Fail "task-contract" }

$candidateSettingsPath = Assert-AbsoluteFile ([string]$plan.candidateSettingsPath) "candidate-settings-invalid"
$previousSettingsPath = Assert-AbsoluteFile ([string]$plan.previousSettingsPath) "previous-settings-invalid"
$manifestPath = Assert-AbsoluteFile ([string]$plan.manifestPath) "manifest-invalid"
$manifestDigestPath = Assert-AbsoluteFile ([string]$plan.manifestSha256Path) "manifest-digest-invalid"
$candidate = Read-JsonFile $candidateSettingsPath "candidate-settings-invalid"
$previous = Read-JsonFile $previousSettingsPath "previous-settings-invalid"
$manifest = Read-JsonFile $manifestPath "manifest-invalid"
$declaredDigest = (Get-Content -Raw -LiteralPath $manifestDigestPath).Trim()
$actualDigest = (Get-FileHash -Algorithm SHA256 -LiteralPath $manifestPath).Hash.ToLowerInvariant()

if (-not (Test-ExactKeys $manifest @("schemaVersion", "releaseId", "frozen", "createdAt", "frozenAt", "sourceCommit", "buildId", "versions", "compatibility")) -or
    -not (Test-ExactKeys $manifest.versions @("app", "connector", "node", "codex", "modelPolicy", "schema", "rubric")) -or
    -not (Test-ExactKeys $manifest.compatibility @("node", "codex", "connector")) -or
    [int]$manifest.schemaVersion -ne 1 -or $declaredDigest -cnotmatch '^[a-f0-9]{64}$' -or $declaredDigest -cne $actualDigest -or
    [bool]$manifest.frozen -or $null -ne $manifest.frozenAt -or
    [string]$manifest.releaseId -notmatch '^[A-Za-z0-9][A-Za-z0-9._+:-]{0,199}$') { Fail "manifest-invalid" }
foreach ($settings in @($candidate, $previous)) {
  if ([int]$settings.port -ne 3108 -or [string]$settings.localOrigin -cne "http://127.0.0.1:3108" -or
      [string]$settings.publicOrigin -cne "https://wedig.dev" -or [bool]$settings.skipOAuthCheck -or
      [int]$settings.startupTimeoutSeconds -lt 1 -or [int]$settings.startupTimeoutSeconds -gt 120) { Fail "settings-contract" }
}
if ([string]$candidate.expectedBuildId -cne [string]$manifest.buildId -or
    [int]$candidate.expectedSchemaVersion -ne [int]$manifest.versions.schema -or
    (Full-Path ([string]$candidate.projectRoot)) -ine (Full-Path ([string]$plan.candidateTask.projectRoot)) -or
    (Full-Path ([string]$previous.projectRoot)) -ine (Full-Path ([string]$plan.rollbackTask.projectRoot)) -or
    (Full-Path ([string]$plan.candidateTask.launcherPath)) -ine (Join-Path (Full-Path ([string]$candidate.projectRoot)) "scripts\start-wedig-production.ps1") -or
    (Full-Path ([string]$plan.rollbackTask.launcherPath)) -ine (Join-Path (Full-Path ([string]$previous.projectRoot)) "scripts\start-wedig-production.ps1") -or
    (Full-Path ([string]$candidate.databasePath)) -ine (Full-Path ([string]$previous.databasePath)) -or
    (Full-Path ([string]$candidate.artifactRoot)) -ine (Full-Path ([string]$previous.artifactRoot)) -or
    (Full-Path ([string]$candidate.tunnel.executable)) -ine (Full-Path ([string]$previous.tunnel.executable)) -or
    (Full-Path ([string]$candidate.tunnel.configPath)) -ine (Full-Path ([string]$previous.tunnel.configPath)) -or
    [string]$candidate.tunnel.name -cne [string]$previous.tunnel.name -or
    [string]$candidate.tunnel.metricsUrl -cne [string]$previous.tunnel.metricsUrl -or
    (ConvertTo-Json @($candidate.tunnel.arguments) -Compress) -cne (ConvertTo-Json @($previous.tunnel.arguments) -Compress)) { Fail "candidate-binding" }

$taskScript = Join-Path (Split-Path -Parent $PSScriptRoot) "scripts\wedig-production-task.ps1"
function Test-TaskDefinition {
  param($Task, [string]$TaskSettingsPath)
  $taskArguments = @(
    "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", $taskScript,
    "-Mode", "Status", "-TaskName", [string]$Task.name, "-TaskPath", [string]$Task.path,
    "-ProjectRoot", [string]$Task.projectRoot, "-LauncherPath", [string]$Task.launcherPath,
    "-PowerShellPath", [string]$Task.powerShellPath, "-Port", "3108", "-SettingsPath", $TaskSettingsPath,
    "-PrincipalUser", [string]$Task.principalUser, "-Json"
  )
  try {
    $taskOutput = & ([string]$Task.powerShellPath) @taskArguments 2>$null
    return $LASTEXITCODE -eq 0 -and [bool](($taskOutput | ConvertFrom-Json).exact)
  } catch { return $false }
}
if (-not (Test-TaskDefinition $plan.candidateTask $candidateSettingsPath) -or
    -not (Test-TaskDefinition $plan.rollbackTask $previousSettingsPath)) { Fail "task-drift" }
try {
  $candidateTaskState = Get-ScheduledTask -TaskName ([string]$plan.candidateTask.name) -TaskPath ([string]$plan.candidateTask.path)
  $rollbackTaskState = Get-ScheduledTask -TaskName ([string]$plan.rollbackTask.name) -TaskPath ([string]$plan.rollbackTask.path)
  if ([string]$candidateTaskState.State -ceq "Disabled" -or [string]$rollbackTaskState.State -cne "Disabled") { Fail "task-state" }
} catch { Fail "task-state" }

if (-not ("WeDig.CutoverCommandLine" -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
namespace WeDig {
  public static class CutoverCommandLine {
    [DllImport("shell32.dll", SetLastError = true)]
    private static extern IntPtr CommandLineToArgvW([MarshalAs(UnmanagedType.LPWStr)] string commandLine, out int count);
    [DllImport("kernel32.dll")]
    private static extern IntPtr LocalFree(IntPtr memory);
    public static string[] Split(string commandLine) {
      int count;
      IntPtr argv = CommandLineToArgvW(commandLine, out count);
      if (argv == IntPtr.Zero) throw new InvalidOperationException();
      try {
        var values = new List<string>(count);
        for (int i = 0; i < count; i++) values.Add(Marshal.PtrToStringUni(Marshal.ReadIntPtr(argv, i * IntPtr.Size)));
        return values.ToArray();
      } finally { LocalFree(argv); }
    }
  }
}
'@
}

function Get-Identity {
  param([int]$ProcessId)
  $process = Get-CimInstance Win32_Process -Filter "ProcessId = $ProcessId" -ErrorAction SilentlyContinue
  if (-not $process -or -not $process.ExecutablePath -or -not $process.CommandLine -or -not $process.CreationDate) { return $null }
  try {
    $created = if ($process.CreationDate -is [DateTime]) { ([DateTime]$process.CreationDate).ToUniversalTime() }
      else { [Management.ManagementDateTimeConverter]::ToDateTime([string]$process.CreationDate).ToUniversalTime() }
    return [pscustomobject]@{
      processId = [int]$process.ProcessId
      executablePath = Full-Path ([string]$process.ExecutablePath)
      creationTimeUtc = $created.ToString("o")
      argv = @([WeDig.CutoverCommandLine]::Split([string]$process.CommandLine))
    }
  } catch { return $null }
}

function Test-Launch {
  param($Identity, $Settings)
  if (-not $Identity -or [string]$Identity.executablePath -ine (Full-Path ([string]$Settings.server.executable))) { return $false }
  $expected = @((Full-Path ([string]$Settings.server.executable))) + @($Settings.server.arguments | ForEach-Object { [string]$_ })
  $actual = @($Identity.argv | ForEach-Object { [string]$_ })
  if ($actual.Count -ne $expected.Count) { return $false }
  for ($index = 0; $index -lt $expected.Count; $index++) {
    if ($index -eq 0) { if ($actual[$index] -ine $expected[$index]) { return $false } }
    elseif ($actual[$index] -cne $expected[$index]) { return $false }
  }
  return $true
}

function Test-SameIdentity {
  param($Expected, $Actual)
  return $Expected -and $Actual -and [int]$Expected.processId -eq [int]$Actual.processId -and
    [string]$Expected.executablePath -ieq [string]$Actual.executablePath -and
    [string]$Expected.creationTimeUtc -ceq [string]$Actual.creationTimeUtc -and
    (ConvertTo-Json @($Expected.argv) -Compress) -ceq (ConvertTo-Json @($Actual.argv) -Compress)
}

function Get-Listeners {
  $result = @()
  foreach ($processId in @(Get-NetTCPConnection -LocalPort 3108 -State Listen -ErrorAction SilentlyContinue |
      ForEach-Object { [int]$_.OwningProcess } | Sort-Object -Unique)) {
    $identity = Get-Identity $processId
    if ($identity) { $result += $identity }
  }
  return @($result)
}

function Get-Health {
  param($Settings, [string]$Origin)
  try {
    $health = Invoke-RestMethod -Method Get -Uri "$($Origin.TrimEnd('/'))/api/health" -TimeoutSec 4
    if ([string]$health.service -cne "wedig" -or [string]$health.buildId -cne [string]$Settings.expectedBuildId -or
        [int]$health.schemaVersion -ne [int]$Settings.expectedSchemaVersion) { return $null }
    return $health
  } catch { return $null }
}

function Get-CandidateReady {
  $listeners = @(Get-Listeners)
  if ($listeners.Count -ne 1 -or -not (Test-Launch $listeners[0] $candidate)) { return $false }
  if (-not (Get-Health $candidate ([string]$candidate.localOrigin)) -or -not (Get-Health $candidate ([string]$candidate.publicOrigin))) { return $false }
  try {
    $release = Invoke-RestMethod -Method Get -Uri "$(([string]$candidate.publicOrigin).TrimEnd('/'))/api/release?slug=$([Uri]::EscapeDataString([string]$plan.representativeSlug))" -TimeoutSec 4
    return [string]$release.state -ceq "not_frozen" -and [string]$release.releaseId -ceq [string]$manifest.releaseId
  } catch { return $false }
}

function Stop-Exact {
  param($Expected, $Settings)
  $current = Get-Identity ([int]$Expected.processId)
  if (-not (Test-SameIdentity $Expected $current) -or -not (Test-Launch $current $Settings)) { Fail "listener-changed" }
  Stop-Process -Id ([int]$current.processId) -Force
}

$listeners = @(Get-Listeners)
if ($listeners.Count -ne 1 -or -not (Test-Launch $listeners[0] $previous) -or
    -not (Get-Health $previous ([string]$previous.localOrigin)) -or
    -not (Get-Health $previous ([string]$previous.publicOrigin))) { Fail "unexpected-listener" }
$previousIdentity = $listeners[0]
Stop-Exact $previousIdentity $previous
$script:Mutated = $true

try {
  Start-ScheduledTask -TaskName ([string]$plan.candidateTask.name) -TaskPath ([string]$plan.candidateTask.path)
  $deadline = (Get-Date).AddSeconds([int]$plan.timeoutSeconds)
  do {
    if (Get-CandidateReady) { Write-Result $true "candidate-ready"; exit 0 }
    Start-Sleep -Milliseconds 250
  } while ((Get-Date) -lt $deadline)
  throw "candidate-verification-failed"
} catch {
  $script:Rollback = "failed"
  try {
    Stop-ScheduledTask -TaskName ([string]$plan.candidateTask.name) -TaskPath ([string]$plan.candidateTask.path) -ErrorAction Stop
    Disable-ScheduledTask -TaskName ([string]$plan.candidateTask.name) -TaskPath ([string]$plan.candidateTask.path) | Out-Null
    $quiesceDeadline = (Get-Date).AddSeconds([int]$plan.timeoutSeconds)
    do {
      $candidateTaskState = Get-ScheduledTask -TaskName ([string]$plan.candidateTask.name) -TaskPath ([string]$plan.candidateTask.path)
      if ([string]$candidateTaskState.State -cne "Running") { break }
      Start-Sleep -Milliseconds 250
    } while ((Get-Date) -lt $quiesceDeadline)
    if ([string]$candidateTaskState.State -ceq "Running") { Fail "rollback-failed" }
    $candidateListeners = @(Get-Listeners)
    if ($candidateListeners.Count -eq 1 -and (Test-Launch $candidateListeners[0] $candidate)) {
      Stop-Exact $candidateListeners[0] $candidate
    } elseif ($candidateListeners.Count -gt 0) {
      Fail "rollback-refused"
    }
    Enable-ScheduledTask -TaskName ([string]$plan.rollbackTask.name) -TaskPath ([string]$plan.rollbackTask.path) | Out-Null
    Start-ScheduledTask -TaskName ([string]$plan.rollbackTask.name) -TaskPath ([string]$plan.rollbackTask.path)
  } catch { Fail "rollback-failed" }
  $deadline = (Get-Date).AddSeconds([int]$plan.timeoutSeconds)
  do {
    $restored = @(Get-Listeners)
    if ($restored.Count -eq 1 -and (Test-Launch $restored[0] $previous) -and
        (Get-Health $previous ([string]$previous.localOrigin)) -and
        (Get-Health $previous ([string]$previous.publicOrigin))) {
      $script:Rollback = "restored"
      Fail "candidate-verification-failed"
    }
    Start-Sleep -Milliseconds 250
  } while ((Get-Date) -lt $deadline)
  $script:Rollback = "failed"
  Fail "rollback-failed"
}
