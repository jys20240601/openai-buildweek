[CmdletBinding()]
param(
  [string]$SettingsPath,
  [ValidateRange(0, 65535)]
  [int]$ExpectedPort = 0,
  [string]$QuoteArgumentsJson,
  [switch]$Json
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()

function Full-Path {
  param([string]$Value)
  return [IO.Path]::GetFullPath($Value)
}

function ConvertTo-WindowsCommandLineArgument {
  param([AllowEmptyString()][string]$Value)
  if ($Value.Length -gt 0 -and $Value -notmatch '[\s"]') { return $Value }
  $builder = [Text.StringBuilder]::new()
  [void]$builder.Append('"')
  $backslashes = 0
  foreach ($character in $Value.ToCharArray()) {
    if ($character -eq '\') {
      $backslashes++
      continue
    }
    if ($character -eq '"') {
      [void]$builder.Append(('\' * (($backslashes * 2) + 1)))
      [void]$builder.Append('"')
    } else {
      if ($backslashes -gt 0) { [void]$builder.Append(('\' * $backslashes)) }
      [void]$builder.Append($character)
    }
    $backslashes = 0
  }
  if ($backslashes -gt 0) { [void]$builder.Append(('\' * ($backslashes * 2))) }
  [void]$builder.Append('"')
  return $builder.ToString()
}

function ConvertTo-WindowsCommandLine {
  param([string[]]$Values)
  return (($Values | ForEach-Object { ConvertTo-WindowsCommandLineArgument $_ }) -join " ")
}

if ($QuoteArgumentsJson) {
  try {
    $parsedQuoteValues = $QuoteArgumentsJson | ConvertFrom-Json
    $quoteValues = @()
    foreach ($value in $parsedQuoteValues) { $quoteValues += [string]$value }
  } catch { throw "The argument quoting fixture is invalid." }
  $quoted = ConvertTo-WindowsCommandLine $quoteValues
  if ($Json) { Write-Output ([ordered]@{ commandLine = $quoted } | ConvertTo-Json -Compress) } else { Write-Output $quoted }
  exit 0
}

$projectRoot = Full-Path (Split-Path -Parent $PSScriptRoot)
$outputDir = Join-Path $projectRoot "02. output"
$port = 3108
$databasePath = Join-Path $projectRoot ".data\opencollab.sqlite"
$artifactRoot = Join-Path $projectRoot ".data\artifacts"
$skipOAuthCheck = $false
$startupTimeoutSeconds = 30
$expectedBuildId = $null
$expectedSchemaVersion = $null
$localOrigin = "http://127.0.0.1:3108"
$publicOrigin = "https://wedig.dev"
$serverExecutable = Full-Path ((Get-Command node.exe -ErrorAction Stop).Source)
$serverArguments = @((Join-Path $projectRoot "node_modules\next\dist\bin\next"), "start", "--hostname", "0.0.0.0", "--port", "3108")
$cloudflaredExecutable = Join-Path $env:LOCALAPPDATA "cloudflared\cloudflared.exe"
$tunnelConfig = Join-Path $env:USERPROFILE ".cloudflared\config.yml"
$tunnelName = "wedig-prod"
$tunnelMetricsPort = 20242
$tunnelMetricsUrl = "http://127.0.0.1:20242/metrics"
$tunnelArguments = @("tunnel", "--config", $tunnelConfig, "--metrics", "127.0.0.1:20242", "run", $tunnelName)
$stopIdentityFixturePath = $null

if ($SettingsPath) {
  $SettingsPath = Full-Path $SettingsPath
  try { $settings = Get-Content -Raw -LiteralPath $SettingsPath | ConvertFrom-Json } catch { throw "The ensure settings file is invalid." }
  $projectRoot = Full-Path ([string]$settings.projectRoot)
  $outputDir = Full-Path ([string]$settings.outputDir)
  $port = [int]$settings.port
  $databasePath = Full-Path ([string]$settings.databasePath)
  $artifactRoot = Full-Path ([string]$settings.artifactRoot)
  $skipOAuthCheck = [bool]$settings.skipOAuthCheck
  $startupTimeoutSeconds = [int]$settings.startupTimeoutSeconds
  $expectedBuildId = [string]$settings.expectedBuildId
  $expectedSchemaVersion = [int]$settings.expectedSchemaVersion
  $localOrigin = ([string]$settings.localOrigin).TrimEnd("/")
  $publicOrigin = ([string]$settings.publicOrigin).TrimEnd("/")
  $serverExecutable = Full-Path ([string]$settings.server.executable)
  $serverArguments = @($settings.server.arguments | ForEach-Object { [string]$_ })
  $cloudflaredExecutable = Full-Path ([string]$settings.tunnel.executable)
  $tunnelConfig = Full-Path ([string]$settings.tunnel.configPath)
  $tunnelName = [string]$settings.tunnel.name
  $tunnelArguments = @($settings.tunnel.arguments | ForEach-Object { [string]$_ })
  $tunnelMetricsUrl = [string]$settings.tunnel.metricsUrl
  if ($settings.stopIdentityFixturePath) { $stopIdentityFixturePath = Full-Path ([string]$settings.stopIdentityFixturePath) }
}

if ($port -lt 1 -or $port -gt 65535 -or $startupTimeoutSeconds -lt 1 -or $startupTimeoutSeconds -gt 120) {
  throw "The ensure settings are outside supported bounds."
}
if ($ExpectedPort -gt 0 -and $port -ne $ExpectedPort) { throw "The launcher port does not match its registered task action." }
if ($SettingsPath -and $port -eq 3108 -and $projectRoot -cne (Full-Path (Split-Path -Parent $PSScriptRoot))) {
  throw "A custom settings file cannot redirect the production port to another repository."
}
if ($stopIdentityFixturePath -and $port -eq 3108) { throw "A stop-identity fixture cannot target the production port." }

New-Item -ItemType Directory -Force -Path $outputDir | Out-Null
$emptyInput = Join-Path $outputDir "wedig-empty-input.txt"
if (-not (Test-Path -LiteralPath $emptyInput)) { [IO.File]::WriteAllText($emptyInput, "") }

function Write-WeDigLog {
  param([string]$Message)
  $timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss K"
  Add-Content -LiteralPath (Join-Path $outputDir "wedig-startup.log") -Value "[$timestamp] $Message" -Encoding utf8
}

if (-not ("WeDig.NativeCommandLine" -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
namespace WeDig {
  public static class NativeCommandLine {
    [DllImport("shell32.dll", SetLastError = true)]
    private static extern IntPtr CommandLineToArgvW([MarshalAs(UnmanagedType.LPWStr)] string commandLine, out int argumentCount);
    [DllImport("kernel32.dll")]
    private static extern IntPtr LocalFree(IntPtr memory);
    public static string[] Split(string commandLine) {
      int count;
      IntPtr argv = CommandLineToArgvW(commandLine, out count);
      if (argv == IntPtr.Zero) throw new InvalidOperationException("Command line parsing failed.");
      try {
        var values = new List<string>(count);
        for (int index = 0; index < count; index++) {
          IntPtr value = Marshal.ReadIntPtr(argv, index * IntPtr.Size);
          values.Add(Marshal.PtrToStringUni(value));
        }
        return values.ToArray();
      } finally { LocalFree(argv); }
    }
  }
}
'@
}

function Get-ProcessIdentity {
  param([int]$ProcessId)
  $process = Get-CimInstance Win32_Process -Filter "ProcessId = $ProcessId" -ErrorAction SilentlyContinue
  if (-not $process -or [string]::IsNullOrWhiteSpace([string]$process.ExecutablePath) -or
      [string]::IsNullOrWhiteSpace([string]$process.CommandLine) -or -not $process.CreationDate) { return $null }
  try {
    $created = if ($process.CreationDate -is [DateTime]) {
      ([DateTime]$process.CreationDate).ToUniversalTime()
    } else {
      [Management.ManagementDateTimeConverter]::ToDateTime([string]$process.CreationDate).ToUniversalTime()
    }
    return [pscustomobject][ordered]@{
      processId = [int]$process.ProcessId
      executablePath = Full-Path ([string]$process.ExecutablePath)
      creationTimeUtc = $created.ToString("o")
      argv = @([WeDig.NativeCommandLine]::Split([string]$process.CommandLine))
    }
  } catch { return $null }
}

function Test-ExactLaunchIdentity {
  param($Identity, [string]$ExecutablePath, [string[]]$Arguments)
  if (-not $Identity -or [string]$Identity.executablePath -ine (Full-Path $ExecutablePath)) { return $false }
  $actual = @($Identity.argv | ForEach-Object { [string]$_ })
  $expected = @((Full-Path $ExecutablePath)) + @($Arguments)
  if ($actual.Count -ne $expected.Count) { return $false }
  for ($index = 0; $index -lt $expected.Count; $index++) {
    if ($index -eq 0) {
      if ([string]$actual[$index] -ine [string]$expected[$index]) { return $false }
    } elseif ([string]$actual[$index] -cne [string]$expected[$index]) { return $false }
  }
  return $true
}

function Test-SameProcessIdentity {
  param($Expected, $Actual)
  if (-not $Expected -or -not $Actual -or [int]$Expected.processId -ne [int]$Actual.processId -or
      [string]$Expected.executablePath -ine [string]$Actual.executablePath -or
      [string]$Expected.creationTimeUtc -cne [string]$Actual.creationTimeUtc) { return $false }
  return (ConvertTo-Json @($Expected.argv) -Compress) -ceq (ConvertTo-Json @($Actual.argv) -Compress)
}

function Read-StopIdentity {
  param($Discovered)
  if (-not $stopIdentityFixturePath) { return $Discovered }
  try { return Get-Content -Raw -LiteralPath $stopIdentityFixturePath | ConvertFrom-Json } catch { throw "The stop-identity fixture is invalid." }
}

function Stop-ExactProcess {
  param($Expected, [string]$ExecutablePath, [string[]]$Arguments)
  $current = Get-ProcessIdentity ([int]$Expected.processId)
  if (-not (Test-SameProcessIdentity $Expected $current) -or -not (Test-ExactLaunchIdentity $current $ExecutablePath $Arguments)) {
    throw "Refused to stop a PID whose executable, creation time, or normalized argv changed."
  }
  Stop-Process -Id ([int]$current.processId) -Force
}

function Get-PortProcesses {
  $found = @()
  foreach ($processId in @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | ForEach-Object { [int]$_.OwningProcess } | Sort-Object -Unique)) {
    $identity = Get-ProcessIdentity $processId
    if ($identity) { $found += $identity }
  }
  return @($found)
}

function Get-WeDigListenerProcess {
  foreach ($identity in @(Get-PortProcesses)) {
    if (Test-ExactLaunchIdentity $identity $serverExecutable $serverArguments) { return $identity }
  }
  return $null
}

function Get-Health {
  param([string]$Origin)
  try {
    $health = Invoke-RestMethod -Method Get -Uri "$($Origin.TrimEnd('/'))/api/health" -TimeoutSec 4
    if ([string]$health.service -cne "wedig") { return $null }
    if ($expectedBuildId -and [string]$health.buildId -cne $expectedBuildId) { return $null }
    if ($expectedSchemaVersion -and [int]$health.schemaVersion -ne $expectedSchemaVersion) { return $null }
    return $health
  } catch { return $null }
}

function Wait-ForHealth {
  param([string]$Origin)
  $deadline = (Get-Date).AddSeconds($startupTimeoutSeconds)
  do {
    $health = Get-Health $Origin
    if ($health) { return $health }
    Start-Sleep -Milliseconds 250
  } while ((Get-Date) -lt $deadline)
  return $null
}

function Start-WeDigServer {
  Start-Process -FilePath $serverExecutable -ArgumentList (ConvertTo-WindowsCommandLine $serverArguments) -WorkingDirectory $projectRoot `
    -WindowStyle Hidden -RedirectStandardInput $emptyInput -RedirectStandardOutput (Join-Path $outputDir "wedig-prod-server.log") `
    -RedirectStandardError (Join-Path $outputDir "wedig-prod-server-error.log") | Out-Null
}

function Get-ExactTunnelProcess {
  $candidateName = [IO.Path]::GetFileName($cloudflaredExecutable).Replace("'", "''")
  foreach ($process in @(Get-CimInstance Win32_Process -Filter "Name = '$candidateName'" -ErrorAction SilentlyContinue)) {
    $identity = Get-ProcessIdentity ([int]$process.ProcessId)
    if (Test-ExactLaunchIdentity $identity $cloudflaredExecutable $tunnelArguments) { return $identity }
  }
  return $null
}

function Get-TunnelConnectionCount {
  try {
    $content = (Invoke-WebRequest -UseBasicParsing -Uri $tunnelMetricsUrl -TimeoutSec 4).Content
    $metrics = if ($content -is [byte[]]) { [Text.Encoding]::UTF8.GetString($content) } else { [string]$content }
    $matches = [regex]::Matches($metrics, '(?m)^cloudflared_tunnel_ha_connections(?:\{[^}]*\})?\s+([0-9]+(?:\.[0-9]+)?)\s*$')
    $total = 0.0
    foreach ($match in $matches) { $total += [double]$match.Groups[1].Value }
    return [int][Math]::Floor($total)
  } catch { return 0 }
}

function Wait-ForTunnel {
  $deadline = (Get-Date).AddSeconds($startupTimeoutSeconds)
  do {
    $count = Get-TunnelConnectionCount
    if ($count -ge 1) { return $count }
    Start-Sleep -Milliseconds 250
  } while ((Get-Date) -lt $deadline)
  return 0
}

if (-not $skipOAuthCheck) {
  $githubClientId = [Environment]::GetEnvironmentVariable("GITHUB_CLIENT_ID", "User")
  $githubClientSecret = [Environment]::GetEnvironmentVariable("GITHUB_CLIENT_SECRET", "User")
  if ([string]::IsNullOrWhiteSpace($githubClientId) -or [string]::IsNullOrWhiteSpace($githubClientSecret)) {
    Write-WeDigLog "Startup aborted: GitHub OAuth user variables are missing."
    throw "Required GitHub OAuth user variables are missing."
  }
  $env:GITHUB_CLIENT_ID = $githubClientId
  $env:GITHUB_CLIENT_SECRET = $githubClientSecret
}
$env:OPENCOLLAB_DB_PATH = $databasePath
$env:OPENCOLLAB_ARTIFACT_DIR = $artifactRoot
$env:NEXT_DIST_DIR = ".next-prod"

if (-not $expectedBuildId) {
  $buildFile = Join-Path $projectRoot ".next-prod\BUILD_ID"
  if (Test-Path -LiteralPath $buildFile) { $expectedBuildId = (Get-Content -Raw -LiteralPath $buildFile).Trim() }
}

$listeners = @(Get-PortProcesses)
$wedigListener = Get-WeDigListenerProcess
if ($listeners.Count -gt 0 -and -not $wedigListener) {
  Write-WeDigLog "Startup refused an occupied port owned by an unexpected process."
  throw "The configured port is occupied by a process outside the exact WeDig command identity."
}

if ($wedigListener -and -not (Get-Health $localOrigin)) {
  Stop-ExactProcess (Read-StopIdentity $wedigListener) $serverExecutable $serverArguments
  $wedigListener = $null
}
if (-not $wedigListener) {
  Start-WeDigServer
  $deadline = (Get-Date).AddSeconds($startupTimeoutSeconds)
  do {
    Start-Sleep -Milliseconds 250
    $wedigListener = Get-WeDigListenerProcess
  } while (-not $wedigListener -and (Get-Date) -lt $deadline)
}
if (-not $wedigListener) { throw "The exact WeDig listener did not start within the bounded deadline." }
$localHealth = Wait-ForHealth $localOrigin
if (-not $localHealth) { throw "The exact WeDig listener did not produce the required local release identity." }
Write-WeDigLog "Verified the exact WeDig production listener."

if (-not (Test-Path -LiteralPath $cloudflaredExecutable -PathType Leaf) -or -not (Test-Path -LiteralPath $tunnelConfig -PathType Leaf)) {
  throw "The configured tunnel executable or config is missing."
}
$namedTunnel = Get-ExactTunnelProcess
if ($namedTunnel -and (Get-TunnelConnectionCount) -lt 1) {
  Stop-ExactProcess (Read-StopIdentity $namedTunnel) $cloudflaredExecutable $tunnelArguments
  $namedTunnel = $null
}
if (-not $namedTunnel) {
  Start-Process -FilePath $cloudflaredExecutable -ArgumentList (ConvertTo-WindowsCommandLine $tunnelArguments) -WorkingDirectory $projectRoot `
    -WindowStyle Hidden -RedirectStandardInput $emptyInput -RedirectStandardOutput (Join-Path $outputDir "wedig-tunnel.log") `
    -RedirectStandardError (Join-Path $outputDir "wedig-tunnel-error.log") | Out-Null
}
$tunnelConnections = Wait-ForTunnel
if ($tunnelConnections -lt 1) { throw "The exact named tunnel did not establish an HA connection within the bounded deadline." }
$publicHealth = Wait-ForHealth $publicOrigin
if (-not $publicHealth -or [string]$publicHealth.buildId -cne [string]$localHealth.buildId -or [int]$publicHealth.schemaVersion -ne [int]$localHealth.schemaVersion) {
  throw "The public origin did not match the exact local build and schema within the bounded deadline."
}
Write-WeDigLog "Verified the exact named tunnel and matching public release identity."

$safe = [ordered]@{
  application = $true
  tunnel = $true
  publicOrigin = $true
  buildMatch = $true
  schemaMatch = $true
}
if ($Json) { Write-Output ($safe | ConvertTo-Json -Compress) } else { Write-Host "WeDig production ensure: ready" -ForegroundColor Green }
