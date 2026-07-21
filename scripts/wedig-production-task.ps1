[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("Install", "Status", "Remove")]
  [string]$Mode,
  [string]$TaskName = "WeDig Production",
  [string]$ProjectRoot = (Split-Path $PSScriptRoot -Parent),
  [string]$LauncherPath = (Join-Path $PSScriptRoot "start-wedig-production.ps1"),
  [string]$PowerShellPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe",
  [ValidateRange(1, 65535)]
  [int]$Port = 3108,
  [string]$PrincipalUser = "$env:USERDOMAIN\$env:USERNAME",
  [PSCredential]$Credential,
  [string]$FixtureStatePath,
  [switch]$Json
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()

function Resolve-LiteralPath {
  param([string]$Value)
  return [IO.Path]::GetFullPath($Value)
}

$ProjectRoot = Resolve-LiteralPath $ProjectRoot
$LauncherPath = Resolve-LiteralPath $LauncherPath
$PowerShellPath = Resolve-LiteralPath $PowerShellPath
if (-not (Test-Path -LiteralPath $LauncherPath -PathType Leaf)) {
  throw "The WeDig launcher is missing."
}

if ($FixtureStatePath) {
  if ($TaskName -eq "WeDig Production" -or $Port -eq 3108) {
    throw "Fixture task operations require a nonproduction task name and port."
  }
  $FixtureStatePath = Resolve-LiteralPath $FixtureStatePath
}
if ($Credential) { $PrincipalUser = $Credential.UserName }

function Get-ExpectedDefinition {
  $arguments = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$LauncherPath`" -ExpectedPort $Port"
  return [ordered]@{
    taskName = $TaskName
    projectRoot = $ProjectRoot
    port = $Port
    actions = @(
      [ordered]@{
        type = "Execute"
        execute = $PowerShellPath
        arguments = $arguments
        workingDirectory = $ProjectRoot
      }
    )
    principal = [ordered]@{
      userId = $PrincipalUser
      logonType = "Password"
      runLevel = "Limited"
    }
    triggers = @(
      [ordered]@{ type = "Startup" },
      [ordered]@{ type = "Logon"; userId = $PrincipalUser },
      [ordered]@{ type = "Repetition"; interval = "PT1M"; duration = "P3650D" }
    )
    settings = [ordered]@{
      startWhenAvailable = $true
      multipleInstances = "IgnoreNew"
      restartCount = 3
      restartInterval = "PT1M"
      executionTimeLimit = "PT5M"
    }
  }
}

function ConvertTo-CanonicalJson {
  param($Value)
  return ($Value | ConvertTo-Json -Depth 12 -Compress)
}

function Test-ExactDefinition {
  param($Actual)
  if (-not $Actual) { return $false }
  return (ConvertTo-CanonicalJson $Actual) -ceq (ConvertTo-CanonicalJson (Get-ExpectedDefinition))
}

function Write-Result {
  param([bool]$Exact, [bool]$Changed)
  $result = [ordered]@{
    mode = $Mode.ToLowerInvariant()
    taskName = $TaskName
    exact = $Exact
    changed = $Changed
  }
  if ($Json) {
    Write-Output (ConvertTo-CanonicalJson $result)
  } else {
    $state = if ($Exact) { "exact" } else { "drifted or missing" }
    Write-Host "WeDig task '$TaskName': $state; changed=$Changed"
  }
}

function Read-FixtureState {
  if (-not (Test-Path -LiteralPath $FixtureStatePath -PathType Leaf)) {
    return @{ tasks = @{} }
  }
  try {
    $state = Get-Content -Raw -LiteralPath $FixtureStatePath | ConvertFrom-Json
    $tasks = @{}
    if ($state.tasks) {
      foreach ($property in $state.tasks.PSObject.Properties) { $tasks[$property.Name] = $property.Value }
    }
    return @{ tasks = $tasks }
  } catch {
    throw "Fixture task state is invalid."
  }
}

function Write-FixtureState {
  param($State)
  $parent = Split-Path $FixtureStatePath -Parent
  New-Item -ItemType Directory -Force -Path $parent | Out-Null
  $temporary = Join-Path $parent (".{0}.{1}.tmp" -f ([IO.Path]::GetFileName($FixtureStatePath)), [Guid]::NewGuid().ToString("N"))
  try {
    [IO.File]::WriteAllText($temporary, ((ConvertTo-CanonicalJson $State) + [Environment]::NewLine), [Text.UTF8Encoding]::new($false))
    if (Test-Path -LiteralPath $FixtureStatePath) {
      $backup = "$FixtureStatePath.$([Guid]::NewGuid().ToString('N')).bak"
      [IO.File]::Replace($temporary, $FixtureStatePath, $backup)
      Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue
    } else {
      [IO.File]::Move($temporary, $FixtureStatePath)
    }
  } finally {
    if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force }
  }
}

function Get-RegisteredDefinition {
  $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  if (-not $task) { return $null }
  $actions = @()
  foreach ($action in @($task.Actions)) {
    $class = [string]$action.CimClass.CimClassName
    if ($class -like "*ExecAction") {
      try {
        $actions += [ordered]@{
          type = "Execute"
          execute = Resolve-LiteralPath ([string]$action.Execute)
          arguments = [string]$action.Arguments
          workingDirectory = Resolve-LiteralPath ([string]$action.WorkingDirectory)
        }
      } catch {
        $actions += [ordered]@{ type = "Unknown"; class = $class }
      }
    } else {
      $actions += [ordered]@{ type = "Unknown"; class = $class }
    }
  }
  $triggers = @()
  foreach ($trigger in @($task.Triggers)) {
    $class = [string]$trigger.CimClass.CimClassName
    if ($class -like "*BootTrigger") {
      $triggers += [ordered]@{ type = "Startup" }
    } elseif ($class -like "*LogonTrigger") {
      $triggers += [ordered]@{ type = "Logon"; userId = [string]$trigger.UserId }
    } elseif ($class -like "*TimeTrigger" -and $trigger.Repetition) {
      $triggers += [ordered]@{
        type = "Repetition"
        interval = [string]$trigger.Repetition.Interval
        duration = [string]$trigger.Repetition.Duration
      }
    } else {
      $triggers += [ordered]@{ type = "Unknown"; class = $class }
    }
  }
  $orderedTriggers = @()
  foreach ($type in @("Startup", "Logon", "Repetition", "Unknown")) {
    $orderedTriggers += @($triggers | Where-Object { $_.type -eq $type })
  }
  return [ordered]@{
    taskName = $TaskName
    projectRoot = $ProjectRoot
    port = $Port
    actions = $actions
    principal = [ordered]@{
      userId = [string]$task.Principal.UserId
      logonType = [string]$task.Principal.LogonType
      runLevel = [string]$task.Principal.RunLevel
    }
    triggers = $orderedTriggers
    settings = [ordered]@{
      startWhenAvailable = [bool]$task.Settings.StartWhenAvailable
      multipleInstances = [string]$task.Settings.MultipleInstances
      restartCount = [int]$task.Settings.RestartCount
      restartInterval = [string]$task.Settings.RestartInterval
      executionTimeLimit = [string]$task.Settings.ExecutionTimeLimit
    }
  }
}

function Register-ExactTask {
  if (-not $Credential) {
    throw "Install requires -Credential (Get-Credential) so Windows stores noninteractive task authority."
  }
  $action = New-ScheduledTaskAction -Execute $PowerShellPath `
    -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$LauncherPath`" -ExpectedPort $Port" `
    -WorkingDirectory $ProjectRoot
  $startup = New-ScheduledTaskTrigger -AtStartup
  $logon = New-ScheduledTaskTrigger -AtLogOn -User $PrincipalUser
  $repetition = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
    -RepetitionInterval (New-TimeSpan -Minutes 1) `
    -RepetitionDuration (New-TimeSpan -Days 3650)
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew `
    -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
  $principal = New-ScheduledTaskPrincipal -UserId $PrincipalUser -LogonType Password -RunLevel Limited
  $definition = New-ScheduledTask -Action $action -Trigger @($startup, $logon, $repetition) `
    -Settings $settings -Principal $principal -Description "Exact one-shot WeDig production ensure task"
  $secret = $Credential.GetNetworkCredential().Password
  try {
    Register-ScheduledTask -TaskName $TaskName -InputObject $definition -User $PrincipalUser -Password $secret -Force | Out-Null
  } finally {
    $secret = $null
  }
}

$expected = Get-ExpectedDefinition
if ($FixtureStatePath) {
  $state = Read-FixtureState
  $actual = $state.tasks[$TaskName]
  if ($Mode -eq "Status") {
    $exact = Test-ExactDefinition $actual
    Write-Result $exact $false
    if (-not $exact) { exit 2 }
    exit 0
  }
  if ($Mode -eq "Remove") {
    $changed = $state.tasks.ContainsKey($TaskName)
    if ($changed) { $state.tasks.Remove($TaskName) }
    Write-FixtureState $state
    Write-Result (-not $state.tasks.ContainsKey($TaskName)) $changed
    exit 0
  }
  $exact = Test-ExactDefinition $actual
  if (-not $exact) {
    $state.tasks[$TaskName] = $expected
    Write-FixtureState $state
  }
  Write-Result $true (-not $exact)
  exit 0
}

if ($Mode -eq "Status") {
  $exact = Test-ExactDefinition (Get-RegisteredDefinition)
  Write-Result $exact $false
  if (-not $exact) { exit 2 }
  exit 0
}
if ($Mode -eq "Remove") {
  $existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  if ($existing) { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false }
  Write-Result $true ([bool]$existing)
  exit 0
}

$current = Get-RegisteredDefinition
if (Test-ExactDefinition $current) {
  Write-Result $true $false
  exit 0
}
Register-ExactTask
$exact = Test-ExactDefinition (Get-RegisteredDefinition)
Write-Result $exact $true
if (-not $exact) { exit 2 }
