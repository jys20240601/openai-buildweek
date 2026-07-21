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

function Get-WeDigListenerProcess {
    $connections = @(Get-NetTCPConnection -LocalPort 3108 -State Listen -ErrorAction SilentlyContinue)
    foreach ($connection in $connections) {
        $process = Get-CimInstance Win32_Process -Filter "ProcessId = $($connection.OwningProcess)" -ErrorAction SilentlyContinue
        if ($process -and $process.Name -eq "node.exe" -and
            $process.CommandLine -like "*$projectRoot*" -and
            $process.CommandLine -like "*next*start*" -and
            $process.CommandLine -like "*--port 3108*") {
            return $process
        }
    }
    return $null
}

$portListener = Get-NetTCPConnection -LocalPort 3108 -State Listen -ErrorAction SilentlyContinue
$wedigListener = Get-WeDigListenerProcess
if ($portListener -and -not $wedigListener) {
    Write-WeDigLog "Startup aborted: port 3108 is owned by an unexpected process."
    throw "Port 3108 is already owned by a process that is not the expected WeDig next start command."
}
if (-not $wedigListener) {
    Start-Process -FilePath "C:\Program Files\nodejs\npm.cmd" `
        -ArgumentList @("run", "classroom:prod") `
        -WorkingDirectory $projectRoot `
        -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $outputDir "wedig-prod-server.log") `
        -RedirectStandardError (Join-Path $outputDir "wedig-prod-server-error.log")
    $deadline = (Get-Date).AddSeconds(30)
    do {
        Start-Sleep -Milliseconds 250
        $wedigListener = Get-WeDigListenerProcess
    } while (-not $wedigListener -and (Get-Date) -lt $deadline)
    if (-not $wedigListener) {
        Write-WeDigLog "Startup aborted: the expected WeDig process did not claim port 3108."
        throw "The expected WeDig production process did not become ready on port 3108."
    }
    Write-WeDigLog "Started and verified the WeDig production server on port 3108 (PID $($wedigListener.ProcessId))."
} else {
    Write-WeDigLog "Verified the existing WeDig production server on port 3108 (PID $($wedigListener.ProcessId))."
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
