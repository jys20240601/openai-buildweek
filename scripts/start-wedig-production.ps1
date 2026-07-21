$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$outputDir = Join-Path $projectRoot "02. output"
$cloudflaredExe = Join-Path $env:LOCALAPPDATA "cloudflared\cloudflared.exe"
$tunnelConfig = Join-Path $env:USERPROFILE ".cloudflared\config.yml"

New-Item -ItemType Directory -Force -Path $outputDir | Out-Null

function Write-WeDigLog {
    param([string]$Message)
    $timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss K"
    Add-Content -LiteralPath (Join-Path $outputDir "wedig-startup.log") -Value "[$timestamp] $Message" -Encoding utf8
}

$githubClientId = [Environment]::GetEnvironmentVariable("GITHUB_CLIENT_ID", "User")
$githubClientSecret = [Environment]::GetEnvironmentVariable("GITHUB_CLIENT_SECRET", "User")
if ([string]::IsNullOrWhiteSpace($githubClientId) -or [string]::IsNullOrWhiteSpace($githubClientSecret)) {
    Write-WeDigLog "Startup aborted: GitHub OAuth user variables are missing."
    throw "GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET must exist in the user environment."
}

$env:GITHUB_CLIENT_ID = $githubClientId
$env:GITHUB_CLIENT_SECRET = $githubClientSecret
$env:OPENCOLLAB_DB_PATH = Join-Path $projectRoot ".data\opencollab.sqlite"
$env:OPENCOLLAB_ARTIFACT_DIR = Join-Path $projectRoot ".data\artifacts"
# Production owns an immutable dist directory. Phase fixtures intentionally rebuild `.next`, so
# sharing that directory with a long-running `next start` can leave its HTML pointing at deleted
# chunks even though the listener and root document still return 200.
$env:NEXT_DIST_DIR = ".next-prod"

$listener = Get-NetTCPConnection -LocalPort 3108 -State Listen -ErrorAction SilentlyContinue
if (-not $listener) {
    Start-Process -FilePath "C:\Program Files\nodejs\npm.cmd" `
        -ArgumentList @("run", "classroom:prod") `
        -WorkingDirectory $projectRoot `
        -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $outputDir "wedig-prod-server.log") `
        -RedirectStandardError (Join-Path $outputDir "wedig-prod-server-error.log")
    Write-WeDigLog "Started the WeDig production server on port 3108."
} else {
    Write-WeDigLog "Production server is already listening on port 3108."
}

if (-not (Test-Path -LiteralPath $cloudflaredExe) -or -not (Test-Path -LiteralPath $tunnelConfig)) {
    Write-WeDigLog "Startup aborted: cloudflared executable or tunnel config is missing."
    throw "cloudflared or its tunnel config is missing."
}

$namedTunnel = Get-CimInstance Win32_Process -Filter "Name = 'cloudflared.exe'" | Where-Object {
    $_.CommandLine -like "*wedig-prod*" -and $_.CommandLine -like "*config.yml*"
}
if (-not $namedTunnel) {
    Start-Process -FilePath $cloudflaredExe `
        -ArgumentList @("tunnel", "--config", $tunnelConfig, "run", "wedig-prod") `
        -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $outputDir "wedig-tunnel.log") `
        -RedirectStandardError (Join-Path $outputDir "wedig-tunnel-error.log")
    Write-WeDigLog "Started the wedig-prod Cloudflare tunnel."
} else {
    Write-WeDigLog "The wedig-prod Cloudflare tunnel is already running."
}
