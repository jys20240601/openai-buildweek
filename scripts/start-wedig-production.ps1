[CmdletBinding()]
param(
  [string]$SettingsPath,
  [ValidateRange(0, 65535)]
  [int]$ExpectedPort = 0,
  [switch]$Json
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()

function Full-Path {
  param([string]$Value)
  return [IO.Path]::GetFullPath($Value)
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
$serverExecutable = "C:\Program Files\nodejs\npm.cmd"
$serverArguments = @("run", "classroom:prod")
$expectedServerExecutableName = "node.exe"
$expectedServerCommandFragments = @($projectRoot, "next", "start", "--port 3108")
$cloudflaredExecutable = Join-Path $env:LOCALAPPDATA "cloudflared\cloudflared.exe"
$tunnelConfig = Join-Path $env:USERPROFILE ".cloudflared\config.yml"
$tunnelName = "wedig-prod"
$tunnelMetricsPort = 20242
$tunnelMetricsUrl = "http://127.0.0.1:20242/metrics"
$tunnelArguments = @("tunnel", "--config", $tunnelConfig, "--metrics", "127.0.0.1:20242", "run", $tunnelName)
$expectedTunnelExecutableName = "cloudflared.exe"
$expectedTunnelCommandFragments = @($tunnelConfig, $tunnelName, "127.0.0.1:20242")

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
  $expectedServerExecutableName = [string]$settings.server.expectedExecutableName
  $expectedServerCommandFragments = @($settings.server.expectedCommandFragments | ForEach-Object { [string]$_ })
  $cloudflaredExecutable = Full-Path ([string]$settings.tunnel.executable)
  $tunnelConfig = Full-Path ([string]$settings.tunnel.configPath)
  $tunnelName = [string]$settings.tunnel.name
  $tunnelArguments = @($settings.tunnel.arguments | ForEach-Object { [string]$_ })
  $expectedTunnelExecutableName = [string]$settings.tunnel.expectedExecutableName
  $expectedTunnelCommandFragments = @($settings.tunnel.expectedCommandFragments | ForEach-Object { [string]$_ })
  $tunnelMetricsUrl = [string]$settings.tunnel.metricsUrl
}

if ($port -lt 1 -or $port -gt 65535 -or $startupTimeoutSeconds -lt 1 -or $startupTimeoutSeconds -gt 120) {
  throw "The ensure settings are outside supported bounds."
}
if ($ExpectedPort -gt 0 -and $port -ne $ExpectedPort) { throw "The launcher port does not match its registered task action." }
if ($SettingsPath -and $port -eq 3108 -and $projectRoot -cne (Full-Path (Split-Path -Parent $PSScriptRoot))) {
  throw "A custom settings file cannot redirect the production port to another repository."
}

New-Item -ItemType Directory -Force -Path $outputDir | Out-Null
$emptyInput = Join-Path $outputDir "wedig-empty-input.txt"
if (-not (Test-Path -LiteralPath $emptyInput)) { [IO.File]::WriteAllText($emptyInput, "") }

function Write-WeDigLog {
  param([string]$Message)
  $timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss K"
  Add-Content -LiteralPath (Join-Path $outputDir "wedig-startup.log") -Value "[$timestamp] $Message" -Encoding utf8
}

function Join-ProcessArguments {
  param([string[]]$Values)
  return (($Values | ForEach-Object {
    if ($_ -match '[\s"]') { '"' + ($_.Replace('"', '\"')) + '"' } else { $_ }
  }) -join " ")
}

function Test-CommandIdentity {
  param($Process, [string]$ExecutableName, [string[]]$Fragments)
  if (-not $Process -or [string]$Process.Name -ine $ExecutableName) { return $false }
  $command = [string]$Process.CommandLine
  foreach ($fragment in $Fragments) {
    if ([string]::IsNullOrWhiteSpace($fragment) -or $command.IndexOf($fragment, [StringComparison]::OrdinalIgnoreCase) -lt 0) {
      return $false
    }
  }
  return $true
}

function Get-PortProcesses {
  $found = @()
  foreach ($connection in @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)) {
    $process = Get-CimInstance Win32_Process -Filter "ProcessId = $($connection.OwningProcess)" -ErrorAction SilentlyContinue
    if ($process) { $found += $process }
  }
  return @($found | Sort-Object ProcessId -Unique)
}

function Get-WeDigListenerProcess {
  foreach ($process in @(Get-PortProcesses)) {
    if (Test-CommandIdentity $process $expectedServerExecutableName $expectedServerCommandFragments) { return $process }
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
  Start-Process -FilePath $serverExecutable -ArgumentList (Join-ProcessArguments $serverArguments) -WorkingDirectory $projectRoot `
    -WindowStyle Hidden -RedirectStandardInput $emptyInput -RedirectStandardOutput (Join-Path $outputDir "wedig-prod-server.log") `
    -RedirectStandardError (Join-Path $outputDir "wedig-prod-server-error.log") | Out-Null
}

function Get-ExactTunnelProcess {
  foreach ($process in @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -ieq $expectedTunnelExecutableName })) {
    if (Test-CommandIdentity $process $expectedTunnelExecutableName $expectedTunnelCommandFragments) { return $process }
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
  Stop-Process -Id $wedigListener.ProcessId -Force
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
  Stop-Process -Id $namedTunnel.ProcessId -Force
  $namedTunnel = $null
}
if (-not $namedTunnel) {
  Start-Process -FilePath $cloudflaredExecutable -ArgumentList (Join-ProcessArguments $tunnelArguments) -WorkingDirectory $projectRoot `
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
