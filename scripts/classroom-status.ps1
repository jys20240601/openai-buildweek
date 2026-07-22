[CmdletBinding()]
param(
  [string]$BaseUrl = "http://127.0.0.1:3108",
  [string]$PublicOrigin = "https://wedig.dev",
  [string]$DataPath = $env:OPENCOLLAB_DB_PATH,
  [string]$ArtifactRoot = $env:OPENCOLLAB_ARTIFACT_DIR,
  [string]$ReleaseManifestPath = $env:WEDIG_RELEASE_MANIFEST_PATH,
  [string]$ReadinessPath = $env:WEDIG_READINESS_PATH,
  [string]$TunnelMetricsUrl = "http://127.0.0.1:20242/metrics",
  [string]$NodeExecutable = "node",
  [string]$NodeExecutableSha256,
  [string]$CodexExecutable = "codex",
  [string]$ObservedNodeVersion,
  [string]$ObservedCodexVersion,
  [string]$ObservedConnectorVersion,
  [string]$SettingsPath,
  [switch]$Candidate,
  [switch]$Json,
  [switch]$SimulatePublishFailure
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()

function Full-Path {
  param([string]$Value)
  return [IO.Path]::GetFullPath($Value)
}

$projectRoot = Full-Path (Split-Path $PSScriptRoot -Parent)
if (-not $DataPath) { $DataPath = Join-Path $projectRoot ".data\opencollab.sqlite" }
if (-not $ArtifactRoot) { $ArtifactRoot = Join-Path $projectRoot ".data\artifacts" }
if (-not $ReleaseManifestPath) { $ReleaseManifestPath = Join-Path $projectRoot "release\wedig-release.json" }
if (-not $ReadinessPath) { $ReadinessPath = Join-Path $projectRoot ".data\wedig-readiness.json" }

if ($SettingsPath) {
  try { $settings = Get-Content -Raw -LiteralPath (Full-Path $SettingsPath) | ConvertFrom-Json } catch { throw "The readiness settings file is invalid." }
  $BaseUrl = [string]$settings.baseUrl
  $PublicOrigin = [string]$settings.publicOrigin
  $DataPath = [string]$settings.dataPath
  $ArtifactRoot = [string]$settings.artifactRoot
  $ReleaseManifestPath = [string]$settings.releaseManifestPath
  $ReadinessPath = [string]$settings.readinessPath
  $TunnelMetricsUrl = [string]$settings.tunnelMetricsUrl
  $NodeExecutable = [string]$settings.nodeExecutable
  $NodeExecutableSha256 = [string]$settings.nodeExecutableSha256
  $ObservedNodeVersion = [string]$settings.observedNodeVersion
  $ObservedCodexVersion = [string]$settings.observedCodexVersion
  $ObservedConnectorVersion = [string]$settings.observedConnectorVersion
}

if ([string]::IsNullOrWhiteSpace($NodeExecutable)) { throw "The readiness Node executable is invalid (missing)." }
try {
  if ($NodeExecutable -notmatch '^(?:[A-Za-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+[\\/])') { throw "node-validation:abs" }
  $NodeExecutable = Full-Path $NodeExecutable
  if (-not (Test-Path -LiteralPath $NodeExecutable -PathType Leaf)) { throw "node-validation:leaf" }
  if ([IO.Path]::GetExtension($NodeExecutable) -ine ".exe" -or
      [IO.Path]::GetFileName($NodeExecutable) -ine "node.exe") { throw "node-validation:name" }
  $NodeExecutable = [string](Resolve-Path -LiteralPath $NodeExecutable).Path
  try {
    $actualNodeExecutableSha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $NodeExecutable).Hash.ToLowerInvariant()
  } catch { throw "node-validation:hash-read" }
  if ($NodeExecutableSha256 -notmatch '^[a-f0-9]{64}$') { throw "node-validation:hash-format" }
  if ($actualNodeExecutableSha256 -cne $NodeExecutableSha256) { throw "node-validation:hash-mismatch" }
} catch {
  $match = [regex]::Match([string]$_.Exception.Message, '^node-validation:(abs|leaf|name|hash-read|hash-format|hash-mismatch)$')
  $reason = if ($match.Success) { $match.Groups[1].Value } else { "path" }
  throw "The readiness Node executable is invalid ($reason)."
}

$BaseUrl = $BaseUrl.TrimEnd("/")
$PublicOrigin = $PublicOrigin.TrimEnd("/")
$DataPath = Full-Path $DataPath
$ArtifactRoot = Full-Path $ArtifactRoot
$ReleaseManifestPath = Full-Path $ReleaseManifestPath
$ReadinessPath = Full-Path $ReadinessPath
$SnapshotPath = if ($Candidate) { "$ReadinessPath.candidate" } else { $ReadinessPath }

$checkKeys = @("application", "database", "artifactStorage", "connectorCompatibility", "publicOrigin")
$states = @{}
foreach ($key in $checkKeys) { $states[$key] = "unknown" }
$manifest = $null

function Test-ExactKeys {
  param($Value, [string[]]$Expected)
  if (-not $Value) { return $false }
  $actual = @($Value.PSObject.Properties.Name | Sort-Object)
  $wanted = @($Expected | Sort-Object)
  return ($actual.Count -eq $wanted.Count -and (($actual -join "|") -ceq ($wanted -join "|")))
}

function Test-Identifier {
  param([string]$Value)
  return $Value -match '^[A-Za-z0-9][A-Za-z0-9._+:-]{0,199}$'
}

function Test-IsoUtcTimestamp {
  param([string]$Value)
  if ($Value -notmatch '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$') { return $false }
  $parsed = [DateTimeOffset]::MinValue
  $formats = [string[]]@("yyyy-MM-ddTHH:mm:ssZ", "yyyy-MM-ddTHH:mm:ss.fffZ")
  return [DateTimeOffset]::TryParseExact(
    $Value,
    $formats,
    [Globalization.CultureInfo]::InvariantCulture,
    [Globalization.DateTimeStyles]::AssumeUniversal,
    [ref]$parsed
  )
}

function Read-VerifiedManifest {
  if (-not (Test-Path -LiteralPath $ReleaseManifestPath -PathType Leaf) -or -not (Test-Path -LiteralPath "$ReleaseManifestPath.sha256" -PathType Leaf)) {
    return $null
  }
  try {
    $detached = (Get-Content -Raw -LiteralPath "$ReleaseManifestPath.sha256").Trim().ToLowerInvariant()
    $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $ReleaseManifestPath).Hash.ToLowerInvariant()
    if ($detached -notmatch '^[a-f0-9]{64}$' -or $actual -cne $detached) { return $null }
    $value = Get-Content -Raw -LiteralPath $ReleaseManifestPath | ConvertFrom-Json
    $manifestStateValid = if ($Candidate) {
      [bool]$value.frozen -eq $false -and $null -eq $value.frozenAt
    } else {
      [bool]$value.frozen -eq $true -and $value.frozenAt -and (Test-IsoUtcTimestamp ([string]$value.frozenAt))
    }
    if (-not (Test-ExactKeys $value @("schemaVersion", "releaseId", "frozen", "createdAt", "frozenAt", "sourceCommit", "buildId", "versions", "compatibility")) -or
        [int]$value.schemaVersion -ne 1 -or -not (Test-Identifier ([string]$value.releaseId)) -or -not (Test-Identifier ([string]$value.buildId)) -or
        [string]$value.sourceCommit -notmatch '^[a-f0-9]{40}$' -or
        -not (Test-IsoUtcTimestamp ([string]$value.createdAt)) -or
        -not ($value.frozen -is [bool]) -or
        -not $manifestStateValid -or
        -not (Test-ExactKeys $value.versions @("app", "connector", "node", "codex", "modelPolicy", "schema", "rubric")) -or
        -not (Test-ExactKeys $value.compatibility @("node", "codex", "connector")) -or
        [string]$value.compatibility.node -cne ">=22.16.0 <25.0.0" -or
        [string]$value.compatibility.codex -cne ">=0.144.0 <1.0.0" -or
        [string]$value.compatibility.connector -cne ">=1.0.0 <2.0.0") { return $null }
    foreach ($key in @("app", "connector", "node", "codex", "modelPolicy", "schema", "rubric")) {
      if (-not (Test-Identifier ([string]$value.versions.$key))) { return $null }
    }
    return $value
  } catch { return $null }
}

function Read-Health {
  param([string]$Origin)
  try {
    $value = Invoke-RestMethod -Method Get -Uri "$Origin/api/health" -TimeoutSec 4
    if (-not (Test-ExactKeys $value @("service", "schemaVersion", "buildId")) -or [string]$value.service -cne "wedig") { return $null }
    return $value
  } catch { return $null }
}

function Read-DatabaseFacts {
  if (-not (Test-Path -LiteralPath $DataPath -PathType Leaf)) { return $null }
  $probe = @'
const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync(process.argv[1], { readOnly: true, timeout: 5000 });
try {
  const integrity = String(db.prepare("PRAGMA integrity_check").get().integrity_check || "");
  const schema = Number(db.prepare("SELECT COALESCE(MAX(version),0) version FROM schema_migrations").get().version);
  const artifact = db.prepare(`SELECT a.room_id roomId,a.stored_name storedName,a.sha256 sha256
    FROM artifacts a WHERE EXISTS(SELECT 1 FROM artifact_publication_decisions p
      WHERE p.artifact_id=a.id AND p.artifact_version=a.version AND p.decision='publish')
    ORDER BY a.id LIMIT 1`).get() || null;
  process.stdout.write(JSON.stringify({ integrity, schema, artifact }));
} finally { db.close(); }
'@
  try {
    $priorProbe = $env:WEDIG_DB_PROBE
    $env:WEDIG_DB_PROBE = $probe
    $result = & $NodeExecutable --no-warnings -e 'eval(process.env.WEDIG_DB_PROBE)' $DataPath 2>$null
    if ($LASTEXITCODE -ne 0 -or -not $result) { return $null }
    return ([string]$result | ConvertFrom-Json)
  } catch { return $null }
  finally {
    if ($null -eq $priorProbe) { Remove-Item Env:WEDIG_DB_PROBE -ErrorAction SilentlyContinue }
    else { $env:WEDIG_DB_PROBE = $priorProbe }
  }
}

function Test-ArtifactFacts {
  param($Artifact)
  if (-not $Artifact -or [string]$Artifact.sha256 -notmatch '^[a-f0-9]{64}$') { return $false }
  try {
    $root = Full-Path $ArtifactRoot
    $roomRoot = Full-Path (Join-Path $root ([string]$Artifact.roomId))
    $file = Full-Path (Join-Path $roomRoot ([string]$Artifact.storedName))
    if (-not $roomRoot.StartsWith($root + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase) -or
        -not $file.StartsWith($roomRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase) -or
        -not (Test-Path -LiteralPath $file -PathType Leaf)) { return $false }
    return (Get-FileHash -Algorithm SHA256 -LiteralPath $file).Hash.ToLowerInvariant() -ceq ([string]$Artifact.sha256).ToLowerInvariant()
  } catch { return $false }
}

function Normalize-Version {
  param([string]$Value)
  if ($Value -match '(\d+\.\d+\.\d+)') { return $Matches[1] }
  return $null
}

function Read-ExactNodeVersion {
  try {
    $lines = @(& $NodeExecutable --version 2>$null)
    if ($LASTEXITCODE -ne 0 -or $lines.Count -ne 1) { return $null }
    $line = [string]$lines[0]
    if ($line -cnotmatch '^v(\d+\.\d+\.\d+)$') { return $null }
    return [string]$Matches[1]
  } catch { return $null }
}

function Read-TunnelConnections {
  try {
    $content = (Invoke-WebRequest -UseBasicParsing -Uri $TunnelMetricsUrl -TimeoutSec 4).Content
    $metrics = if ($content -is [byte[]]) { [Text.Encoding]::UTF8.GetString($content) } else { [string]$content }
    $matches = [regex]::Matches($metrics, '(?m)^cloudflared_tunnel_ha_connections(?:\{[^}]*\})?\s+([0-9]+(?:\.[0-9]+)?)\s*$')
    $total = 0.0
    foreach ($match in $matches) { $total += [double]$match.Groups[1].Value }
    return [int][Math]::Floor($total)
  } catch { return 0 }
}

function Write-AtomicReadiness {
  param($Snapshot)
  $parent = Split-Path $SnapshotPath -Parent
  New-Item -ItemType Directory -Force -Path $parent | Out-Null
  $temporary = Join-Path $parent (".{0}.{1}.tmp" -f ([IO.Path]::GetFileName($SnapshotPath)), [Guid]::NewGuid().ToString("N"))
  try {
    $source = ($Snapshot | ConvertTo-Json -Depth 8 -Compress) + [Environment]::NewLine
    [IO.File]::WriteAllText($temporary, $source, [Text.UTF8Encoding]::new($false))
    if ($SimulatePublishFailure) { throw "Simulated readiness publication interruption." }
    if (Test-Path -LiteralPath $SnapshotPath) {
      $backup = "$SnapshotPath.$([Guid]::NewGuid().ToString('N')).bak"
      [IO.File]::Replace($temporary, $SnapshotPath, $backup)
      Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue
    } else {
      [IO.File]::Move($temporary, $SnapshotPath)
    }
  } finally {
    if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force }
  }
}

$manifest = Read-VerifiedManifest
$localHealth = Read-Health $BaseUrl
$publicHealth = Read-Health $PublicOrigin
$ProbeNodeVersion = Read-ExactNodeVersion
$databaseFacts = if ($manifest -and $ProbeNodeVersion -ceq [string]$manifest.versions.node) { Read-DatabaseFacts } else { $null }

if ($manifest -and $localHealth -and [string]$localHealth.buildId -ceq [string]$manifest.buildId -and
    [string]$localHealth.schemaVersion -ceq [string]$manifest.versions.schema) {
  $states.application = "ready"
} else { $states.application = "failed" }

if ($manifest -and $databaseFacts -and [string]$databaseFacts.integrity -ceq "ok" -and
    [string]$databaseFacts.schema -ceq [string]$manifest.versions.schema) {
  $states.database = "ready"
} else { $states.database = "failed" }

if ($states.database -eq "ready" -and (Test-ArtifactFacts $databaseFacts.artifact)) {
  $states.artifactStorage = "ready"
} else { $states.artifactStorage = "failed" }

$ObservedNodeVersion = $ProbeNodeVersion
if (-not $ObservedCodexVersion) {
  try { $ObservedCodexVersion = Normalize-Version ([string](& $CodexExecutable --version 2>$null)) } catch { $ObservedCodexVersion = $null }
}
if (-not $ObservedConnectorVersion) {
  try {
    $connectorSource = Get-Content -Raw -LiteralPath (Join-Path $projectRoot "public\wedig-agent.mjs")
    if ($connectorSource -match 'connectorVersion:\s*"(\d+\.\d+\.\d+)"') { $ObservedConnectorVersion = $Matches[1] }
  } catch { $ObservedConnectorVersion = $null }
}
$ObservedNodeVersion = $ProbeNodeVersion
$ObservedCodexVersion = Normalize-Version $ObservedCodexVersion
$ObservedConnectorVersion = Normalize-Version $ObservedConnectorVersion
if ($manifest -and $ObservedNodeVersion -ceq [string]$manifest.versions.node -and
    $ObservedCodexVersion -ceq (Normalize-Version ([string]$manifest.versions.codex)) -and
    $ObservedConnectorVersion -ceq (Normalize-Version ([string]$manifest.versions.connector))) {
  $states.connectorCompatibility = "ready"
} else { $states.connectorCompatibility = "failed" }

$tunnelConnections = Read-TunnelConnections
if ($manifest -and $localHealth -and $publicHealth -and $tunnelConnections -ge 1 -and
    [string]$publicHealth.buildId -ceq [string]$manifest.buildId -and
    [string]$publicHealth.schemaVersion -ceq [string]$manifest.versions.schema -and
    [string]$publicHealth.buildId -ceq [string]$localHealth.buildId -and
    [string]$publicHealth.schemaVersion -ceq [string]$localHealth.schemaVersion) {
  $states.publicOrigin = "ready"
} else { $states.publicOrigin = "failed" }

$observedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ")
$rows = @($checkKeys | ForEach-Object { [ordered]@{ key = $_; state = [string]$states[$_] } })
$allReady = @($rows | Where-Object { $_.state -ne "ready" }).Count -eq 0
$safeResult = [ordered]@{
  mode = if ($Candidate) { "candidate" } else { "frozen" }
  schemaVersion = 1
  releaseId = if ($manifest) { [string]$manifest.releaseId } else { $null }
  observedAt = $observedAt
  ready = $allReady
  versions = if ($manifest) {
    [ordered]@{
      app = [string]$manifest.versions.app
      connector = [string]$manifest.versions.connector
      node = [string]$manifest.versions.node
      codex = [string]$manifest.versions.codex
      modelPolicy = [string]$manifest.versions.modelPolicy
      schema = [string]$manifest.versions.schema
      rubric = [string]$manifest.versions.rubric
    }
  } else { $null }
  rows = $rows
}

if ($manifest) {
  $checks = [ordered]@{}
  foreach ($row in $rows) { $checks[$row.key] = [ordered]@{ state = $row.state } }
  Write-AtomicReadiness ([ordered]@{
    schemaVersion = 1
    releaseId = [string]$manifest.releaseId
    observedAt = $observedAt
    checks = $checks
  })
}

if ($Json) {
  Write-Output ($safeResult | ConvertTo-Json -Depth 8 -Compress)
} else {
  Write-Host "WeDig readiness" -ForegroundColor Cyan
  foreach ($row in $rows) {
    $color = if ($row.state -eq "ready") { "Green" } else { "Red" }
    Write-Host ("  {0,-24} {1}" -f $row.key, $row.state.ToUpperInvariant()) -ForegroundColor $color
  }
  Write-Host ("  release                 {0}" -f $(if ($manifest) { [string]$manifest.releaseId } else { "not verified" }))
}
if (-not $allReady) { exit 1 }
