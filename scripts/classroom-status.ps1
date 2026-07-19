[CmdletBinding()]
param(
  [string]$BaseUrl = "http://127.0.0.1:3108",
  [string]$RoomCode,
  [string]$Token,
  [string]$DataPath = $env:OPENCOLLAB_DB_PATH
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()
$base = $BaseUrl.TrimEnd("/")
$uri = [Uri]$base
$projectRoot = Split-Path $PSScriptRoot -Parent
if (-not $DataPath) { $DataPath = Join-Path $projectRoot ".data\opencollab.sqlite" }

Write-Host "OpenCollab classroom status" -ForegroundColor Cyan
Write-Host "  server : $base"

$listener = Get-NetTCPConnection -State Listen -LocalPort $uri.Port -ErrorAction SilentlyContinue |
  Where-Object { $_.LocalAddress -in @("0.0.0.0", "::") }
if ($listener) {
  $processId = $listener[0].OwningProcess
  $processName = (Get-Process -Id $processId -ErrorAction SilentlyContinue).ProcessName
  Write-Host "  port   : LISTEN ($processName, PID $processId)" -ForegroundColor Green
} else {
  Write-Host "  port   : CLOSED - run: npm run classroom" -ForegroundColor Red
}

$webOk = $false
try {
  $response = Invoke-WebRequest -UseBasicParsing "$base/posts/repair-public-notice-summary#live-room" -TimeoutSec 4
  Write-Host "  web    : HTTP $($response.StatusCode)" -ForegroundColor Green
  $webOk = $response.StatusCode -eq 200
} catch {
  Write-Host "  web    : connection failed - $($_.Exception.Message)" -ForegroundColor Red
}

$addresses = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" -and $_.PrefixOrigin -ne "WellKnown" -and $_.InterfaceAlias -notmatch "Tailscale|vEthernet|Loopback|Virtual|WSL" } |
  Select-Object -ExpandProperty IPAddress -Unique
$lanOk = $false
if ($addresses) {
  Write-Host "  student URLs"
  $addresses | ForEach-Object {
    $studentUrl = "http://${_}:$($uri.Port)/posts/repair-public-notice-summary#live-room"
    try {
      $lanResponse = Invoke-WebRequest -UseBasicParsing $studentUrl -TimeoutSec 4
      if ($lanResponse.StatusCode -eq 200) { $lanOk = $true; Write-Host "    $studentUrl (HTTP 200)" -ForegroundColor Yellow }
    } catch { Write-Host "    $studentUrl (connection failed)" -ForegroundColor Red }
  }
} else {
  Write-Host "  student URL: no active LAN IPv4 found" -ForegroundColor Yellow
}

if (Test-Path -LiteralPath $DataPath) {
  $db = Get-Item -LiteralPath $DataPath
  Write-Host "  data   : $($db.FullName) ($([math]::Round($db.Length / 1KB, 1)) KB)" -ForegroundColor Green
} else {
  Write-Host "  data   : $DataPath (created on first server write)" -ForegroundColor Yellow
}

if ($RoomCode) {
  try {
    $headers = @{}
    if ($Token) { $headers.Authorization = "Bearer $Token" }
    $room = Invoke-RestMethod -Method Get -Uri "$base/api/rooms/$RoomCode" -Headers $headers -TimeoutSec 4
    $snapshot = if ($room.room) { $room.room } else { $room }
    $memberCount = @($snapshot.members).Count
    $messageCount = @($snapshot.messages).Count
    $artifactCount = @($snapshot.artifacts).Count
    Write-Host "  room   : $RoomCode | members $memberCount | messages $messageCount | artifacts $artifactCount" -ForegroundColor Green
  } catch {
    Write-Host "  room   : lookup failed - check -Token and -RoomCode" -ForegroundColor Yellow
  }
}

if (-not $listener -or -not $webOk -or -not $lanOk) { exit 1 }
