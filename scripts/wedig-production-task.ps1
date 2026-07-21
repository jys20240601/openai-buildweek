[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("Install", "Status", "Remove")]
  [string]$Mode,
  [string]$TaskName = "WeDig Production",
  [string]$TaskPath = "\",
  [string]$ProjectRoot = (Split-Path $PSScriptRoot -Parent),
  [string]$LauncherPath = (Join-Path $PSScriptRoot "start-wedig-production.ps1"),
  [string]$PowerShellPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe",
  [ValidateRange(1, 65535)]
  [int]$Port = 3108,
  [Parameter(Mandatory = $true)]
  [string]$SettingsPath,
  [string]$PrincipalUser = "$env:USERDOMAIN\$env:USERNAME",
  [PSCredential]$Credential,
  [string]$FixtureStatePath,
  [string]$FixtureTaskXmlPath,
  [switch]$Json
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()

# Registration emits a boundary one minute ahead; five minutes covers startup and modest host clock skew without accepting dormant schedules.
$StartBoundaryFutureTolerance = [TimeSpan]::FromMinutes(5)
$TimeTriggerRepetitionDuration = [TimeSpan]::FromDays(3650)

function Resolve-LiteralPath {
  param([string]$Value)
  return [IO.Path]::GetFullPath($Value)
}

function Normalize-TaskPath {
  param([string]$Value)
  $normalized = $Value.Replace("/", "\")
  if ([string]::IsNullOrWhiteSpace($normalized) -or -not $normalized.StartsWith("\") -or -not $normalized.EndsWith("\") -or $normalized.Contains("..")) {
    throw "The Scheduled Task path must be an absolute exact folder path."
  }
  return $normalized
}

$TaskPath = Normalize-TaskPath $TaskPath
if ([string]::IsNullOrWhiteSpace($TaskName) -or $TaskName.Contains("\") -or $TaskName.Contains("/")) { throw "The Scheduled Task name is invalid." }
$ProjectRoot = Resolve-LiteralPath $ProjectRoot
$LauncherPath = Resolve-LiteralPath $LauncherPath
$PowerShellPath = Resolve-LiteralPath $PowerShellPath
if (-not (Test-Path -LiteralPath $LauncherPath -PathType Leaf)) {
  throw "The WeDig launcher is missing."
}
if ([string]::IsNullOrWhiteSpace($SettingsPath) -or $SettingsPath -match '["\r\n\x00]' -or
    $SettingsPath -notmatch '^(?:[A-Za-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+[\\/])') {
  throw "The external settings path is invalid."
}
$SettingsPath = Resolve-LiteralPath $SettingsPath
$projectBoundary = $ProjectRoot.TrimEnd([char[]]@('\', '/')) + [IO.Path]::DirectorySeparatorChar
if ($SettingsPath -ieq $ProjectRoot -or $SettingsPath.StartsWith($projectBoundary, [StringComparison]::OrdinalIgnoreCase) -or
    -not (Test-Path -LiteralPath $SettingsPath -PathType Leaf)) {
  throw "The external settings path is invalid."
}

if ($FixtureStatePath -and $FixtureTaskXmlPath) { throw "Choose one task fixture source." }
if ($FixtureStatePath -or $FixtureTaskXmlPath) {
  if ($TaskName -eq "WeDig Production" -or $Port -eq 3108) {
    throw "Fixture task operations require a nonproduction task name and port."
  }
  if ($FixtureStatePath) { $FixtureStatePath = Resolve-LiteralPath $FixtureStatePath }
  if ($FixtureTaskXmlPath) { $FixtureTaskXmlPath = Resolve-LiteralPath $FixtureTaskXmlPath }
}
if ($Credential) { $PrincipalUser = $Credential.UserName }

function Get-ExpectedDefinition {
  $arguments = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$LauncherPath`" -SettingsPath `"$SettingsPath`" -ExpectedPort $Port"
  return [ordered]@{
    taskName = $TaskName
    taskPath = $TaskPath
    projectRoot = $ProjectRoot
    port = $Port
    settingsPath = $SettingsPath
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

function Add-TaskXmlElement {
  param([xml]$Document, $Parent, [string]$Name, [string]$Value = $null)
  $element = $Document.CreateElement($Name, "http://schemas.microsoft.com/windows/2004/02/mit/task")
  if ($null -ne $Value) { $element.InnerText = $Value }
  [void]$Parent.AppendChild($element)
  return $element
}

function New-ExactTaskXml {
  $document = [xml]::new()
  $task = $document.CreateElement("Task", "http://schemas.microsoft.com/windows/2004/02/mit/task")
  $task.SetAttribute("version", "1.4")
  [void]$document.AppendChild($task)
  $registration = Add-TaskXmlElement $document $task "RegistrationInfo"
  [void](Add-TaskXmlElement $document $registration "URI" "$TaskPath$TaskName")
  [void](Add-TaskXmlElement $document $registration "Description" "Exact one-shot WeDig production ensure task")
  $triggers = Add-TaskXmlElement $document $task "Triggers"
  $boot = Add-TaskXmlElement $document $triggers "BootTrigger"
  [void](Add-TaskXmlElement $document $boot "Enabled" "true")
  $logon = Add-TaskXmlElement $document $triggers "LogonTrigger"
  [void](Add-TaskXmlElement $document $logon "Enabled" "true")
  [void](Add-TaskXmlElement $document $logon "UserId" $PrincipalUser)
  $time = Add-TaskXmlElement $document $triggers "TimeTrigger"
  [void](Add-TaskXmlElement $document $time "Enabled" "true")
  [void](Add-TaskXmlElement $document $time "StartBoundary" ((Get-Date).AddMinutes(1).ToString("yyyy-MM-ddTHH:mm:ss")))
  $repetition = Add-TaskXmlElement $document $time "Repetition"
  [void](Add-TaskXmlElement $document $repetition "Interval" "PT1M")
  [void](Add-TaskXmlElement $document $repetition "Duration" "P3650D")
  [void](Add-TaskXmlElement $document $repetition "StopAtDurationEnd" "false")
  $principals = Add-TaskXmlElement $document $task "Principals"
  $principal = Add-TaskXmlElement $document $principals "Principal"
  $principal.SetAttribute("id", "Author")
  [void](Add-TaskXmlElement $document $principal "UserId" $PrincipalUser)
  [void](Add-TaskXmlElement $document $principal "LogonType" "Password")
  [void](Add-TaskXmlElement $document $principal "RunLevel" "LeastPrivilege")
  $settings = Add-TaskXmlElement $document $task "Settings"
  foreach ($entry in @(
    @("MultipleInstancesPolicy", "IgnoreNew"), @("DisallowStartIfOnBatteries", "false"), @("StopIfGoingOnBatteries", "false"),
    @("AllowHardTerminate", "true"), @("StartWhenAvailable", "true"), @("RunOnlyIfNetworkAvailable", "false")
  )) { [void](Add-TaskXmlElement $document $settings $entry[0] $entry[1]) }
  $idle = Add-TaskXmlElement $document $settings "IdleSettings"
  [void](Add-TaskXmlElement $document $idle "StopOnIdleEnd" "true")
  [void](Add-TaskXmlElement $document $idle "RestartOnIdle" "false")
  foreach ($entry in @(
    @("AllowStartOnDemand", "true"), @("Enabled", "true"), @("Hidden", "false"), @("RunOnlyIfIdle", "false"),
    @("WakeToRun", "false"), @("ExecutionTimeLimit", "PT5M"), @("Priority", "7")
  )) { [void](Add-TaskXmlElement $document $settings $entry[0] $entry[1]) }
  $restart = Add-TaskXmlElement $document $settings "RestartOnFailure"
  [void](Add-TaskXmlElement $document $restart "Interval" "PT1M")
  [void](Add-TaskXmlElement $document $restart "Count" "3")
  $actions = Add-TaskXmlElement $document $task "Actions"
  $actions.SetAttribute("Context", "Author")
  $execute = Add-TaskXmlElement $document $actions "Exec"
  [void](Add-TaskXmlElement $document $execute "Command" $PowerShellPath)
  [void](Add-TaskXmlElement $document $execute "Arguments" "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$LauncherPath`" -SettingsPath `"$SettingsPath`" -ExpectedPort $Port")
  [void](Add-TaskXmlElement $document $execute "WorkingDirectory" $ProjectRoot)
  return $document.OuterXml
}

function Get-ElementChildren {
  param($Node)
  return @($Node.ChildNodes | Where-Object { $_.NodeType -eq [Xml.XmlNodeType]::Element })
}

function Test-ExactChildNames {
  param($Node, [string[]]$Expected)
  $actual = @(Get-ElementChildren $Node | ForEach-Object { $_.LocalName } | Sort-Object)
  $wanted = @($Expected | Sort-Object)
  return $actual.Count -eq $wanted.Count -and ($actual -join "|") -ceq ($wanted -join "|")
}

function Test-ExactChildOrder {
  param($Node, [string[]]$Expected)
  $actual = @(Get-ElementChildren $Node | ForEach-Object { $_.LocalName })
  return $actual.Count -eq $Expected.Count -and ($actual -join "|") -ceq ($Expected -join "|")
}

function Get-OnlyChild {
  param($Node, [string]$Name)
  $matches = @(Get-ElementChildren $Node | Where-Object { $_.LocalName -ceq $Name })
  if ($matches.Count -ne 1) { return $null }
  return $matches[0]
}

function Test-ExactAttributes {
  param($Node, [string[]]$Expected)
  $actual = @($Node.Attributes | Where-Object { $_.Name -cne "xmlns" -and $_.Prefix -cne "xmlns" } | ForEach-Object { $_.Name } | Sort-Object)
  $wanted = @($Expected | Sort-Object)
  return $actual.Count -eq $wanted.Count -and ($actual -join "|") -ceq ($wanted -join "|")
}

function Test-ChildText {
  param($Node, [string]$Name, [string]$Expected)
  $child = Get-OnlyChild $Node $Name
  return $null -ne $child -and [string]$child.InnerText -ceq $Expected -and (Test-ExactAttributes $child @()) -and (Get-ElementChildren $child).Count -eq 0
}

function Test-ServiceRegistrationMetadata {
  param($Registration)
  $authorNodes = @(Get-ElementChildren $Registration | Where-Object { $_.LocalName -ceq "Author" })
  $dateNodes = @(Get-ElementChildren $Registration | Where-Object { $_.LocalName -ceq "Date" })
  if ($authorNodes.Count -gt 1 -or $dateNodes.Count -gt 1) { return $false }
  if ($authorNodes.Count -eq 1) {
    $author = $authorNodes[0]
    $value = [string]$author.InnerText
    if (-not (Test-ExactAttributes $author @()) -or (Get-ElementChildren $author).Count -ne 0 -or
        $value.Length -lt 1 -or $value.Length -gt 256 -or $value -cne $value.Trim() -or $value -match '[\x00-\x1F\x7F<>]') { return $false }
  }
  if ($dateNodes.Count -eq 1) {
    $date = $dateNodes[0]
    $value = [string]$date.InnerText
    $parsed = [DateTimeOffset]::MinValue
    if (-not (Test-ExactAttributes $date @()) -or (Get-ElementChildren $date).Count -ne 0 -or
        $value -notmatch '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,7})?(?:Z|[+-]\d{2}:\d{2})$' -or
        -not [DateTimeOffset]::TryParse($value, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind, [ref]$parsed)) { return $false }
  }
  return $true
}

function Test-ExactTaskXml {
  param([string]$XmlText)
  if ([string]::IsNullOrWhiteSpace($XmlText)) { return $false }
  try {
    $document = [xml]$XmlText
    $task = $document.DocumentElement
    $namespace = "http://schemas.microsoft.com/windows/2004/02/mit/task"
    if (-not $task -or $task.LocalName -cne "Task" -or $task.NamespaceURI -cne $namespace -or
        -not (Test-ExactAttributes $task @("version")) -or [string]$task.GetAttribute("version") -cne "1.4" -or
        -not (Test-ExactChildNames $task @("RegistrationInfo", "Triggers", "Principals", "Settings", "Actions"))) { return $false }
    foreach ($element in @($document.SelectNodes("//*"))) { if ($element.NamespaceURI -cne $namespace) { return $false } }

    $registration = Get-OnlyChild $task "RegistrationInfo"
    $registrationNames = @(Get-ElementChildren $registration | ForEach-Object { $_.LocalName })
    if (-not (Test-ExactAttributes $registration @()) -or
        @($registrationNames | Where-Object { $_ -cnotin @("URI", "Description", "Author", "Date") }).Count -gt 0 -or
        @($registrationNames | Where-Object { $_ -ceq "URI" }).Count -ne 1 -or
        @($registrationNames | Where-Object { $_ -ceq "Description" }).Count -ne 1 -or
        -not (Test-ChildText $registration "URI" "$TaskPath$TaskName") -or
        -not (Test-ChildText $registration "Description" "Exact one-shot WeDig production ensure task") -or
        -not (Test-ServiceRegistrationMetadata $registration)) { return $false }

    $triggers = Get-OnlyChild $task "Triggers"
    if (-not (Test-ExactAttributes $triggers @()) -or -not (Test-ExactChildNames $triggers @("BootTrigger", "LogonTrigger", "TimeTrigger"))) { return $false }
    $boot = Get-OnlyChild $triggers "BootTrigger"
    $logon = Get-OnlyChild $triggers "LogonTrigger"
    $time = Get-OnlyChild $triggers "TimeTrigger"
    $timeOrder = @((Get-ElementChildren $time | ForEach-Object { $_.LocalName })) -join "|"
    $supportedTimeOrders = @("Enabled|StartBoundary|Repetition", "StartBoundary|Enabled|Repetition", "StartBoundary|Repetition")
    $enabledNodes = @(Get-ElementChildren $time | Where-Object { $_.LocalName -ceq "Enabled" })
    if (-not (Test-ExactAttributes $boot @()) -or -not (Test-ExactChildNames $boot @("Enabled")) -or -not (Test-ChildText $boot "Enabled" "true") -or
        -not (Test-ExactAttributes $logon @()) -or -not (Test-ExactChildNames $logon @("Enabled", "UserId")) -or
        -not (Test-ChildText $logon "Enabled" "true") -or -not (Test-ChildText $logon "UserId" $PrincipalUser) -or
        -not (Test-ExactAttributes $time @()) -or $supportedTimeOrders -cnotcontains $timeOrder -or $enabledNodes.Count -gt 1 -or
        ($enabledNodes.Count -eq 1 -and -not (Test-ChildText $time "Enabled" "true"))) { return $false }
    $boundary = Get-OnlyChild $time "StartBoundary"
    $boundaryText = if ($boundary) { [string]$boundary.InnerText } else { "" }
    $parsedBoundary = [DateTimeOffset]::MinValue
    if (-not $boundary -or -not (Test-ExactAttributes $boundary @()) -or (Get-ElementChildren $boundary).Count -ne 0 -or
        $boundaryText -notmatch '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,7})?(?:Z|[+-]\d{2}:\d{2})?$' -or
        -not [DateTimeOffset]::TryParse($boundaryText, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::None, [ref]$parsedBoundary)) { return $false }
    $boundaryNow = [DateTimeOffset]::Now
    if ($parsedBoundary -gt $boundaryNow.Add($StartBoundaryFutureTolerance) -or
        $parsedBoundary -le $boundaryNow.Subtract($TimeTriggerRepetitionDuration)) { return $false }
    $repetition = Get-OnlyChild $time "Repetition"
    $repetitionNames = @(Get-ElementChildren $repetition | ForEach-Object { $_.LocalName })
    $stopAtDurationEnd = @($repetitionNames | Where-Object { $_ -ceq "StopAtDurationEnd" })
    if (-not (Test-ExactAttributes $repetition @()) -or
        @($repetitionNames | Where-Object { $_ -cnotin @("Interval", "Duration", "StopAtDurationEnd") }).Count -gt 0 -or
        @($repetitionNames | Where-Object { $_ -ceq "Interval" }).Count -ne 1 -or
        @($repetitionNames | Where-Object { $_ -ceq "Duration" }).Count -ne 1 -or $stopAtDurationEnd.Count -gt 1 -or
        -not (Test-ChildText $repetition "Interval" "PT1M") -or -not (Test-ChildText $repetition "Duration" "P3650D") -or
        ($stopAtDurationEnd.Count -eq 1 -and -not (Test-ChildText $repetition "StopAtDurationEnd" "false"))) { return $false }

    $principals = Get-OnlyChild $task "Principals"
    if (-not (Test-ExactAttributes $principals @()) -or -not (Test-ExactChildNames $principals @("Principal"))) { return $false }
    $principal = Get-OnlyChild $principals "Principal"
    if (-not (Test-ExactAttributes $principal @("id")) -or [string]$principal.GetAttribute("id") -cne "Author" -or
        -not (Test-ExactChildNames $principal @("UserId", "LogonType", "RunLevel")) -or
        -not (Test-ChildText $principal "UserId" $PrincipalUser) -or -not (Test-ChildText $principal "LogonType" "Password") -or
        -not (Test-ChildText $principal "RunLevel" "LeastPrivilege")) { return $false }

    $settings = Get-OnlyChild $task "Settings"
    $settingNames = @("MultipleInstancesPolicy", "DisallowStartIfOnBatteries", "StopIfGoingOnBatteries", "AllowHardTerminate", "StartWhenAvailable", "RunOnlyIfNetworkAvailable", "IdleSettings", "AllowStartOnDemand", "Enabled", "Hidden", "RunOnlyIfIdle", "WakeToRun", "ExecutionTimeLimit", "Priority", "RestartOnFailure")
    if (-not (Test-ExactAttributes $settings @()) -or -not (Test-ExactChildNames $settings $settingNames)) { return $false }
    $expectedSettings = [ordered]@{ MultipleInstancesPolicy = "IgnoreNew"; DisallowStartIfOnBatteries = "false"; StopIfGoingOnBatteries = "false"; AllowHardTerminate = "true"; StartWhenAvailable = "true"; RunOnlyIfNetworkAvailable = "false"; AllowStartOnDemand = "true"; Enabled = "true"; Hidden = "false"; RunOnlyIfIdle = "false"; WakeToRun = "false"; ExecutionTimeLimit = "PT5M"; Priority = "7" }
    foreach ($name in $expectedSettings.Keys) { if (-not (Test-ChildText $settings $name $expectedSettings[$name])) { return $false } }
    $idle = Get-OnlyChild $settings "IdleSettings"
    $restart = Get-OnlyChild $settings "RestartOnFailure"
    if (-not (Test-ExactAttributes $idle @()) -or -not (Test-ExactChildNames $idle @("StopOnIdleEnd", "RestartOnIdle")) -or
        -not (Test-ChildText $idle "StopOnIdleEnd" "true") -or -not (Test-ChildText $idle "RestartOnIdle" "false") -or
        -not (Test-ExactAttributes $restart @()) -or -not (Test-ExactChildNames $restart @("Interval", "Count")) -or
        -not (Test-ChildText $restart "Interval" "PT1M") -or -not (Test-ChildText $restart "Count" "3")) { return $false }

    $actions = Get-OnlyChild $task "Actions"
    if (-not (Test-ExactAttributes $actions @("Context")) -or [string]$actions.GetAttribute("Context") -cne "Author" -or
        -not (Test-ExactChildNames $actions @("Exec"))) { return $false }
    $execute = Get-OnlyChild $actions "Exec"
    if (-not (Test-ExactAttributes $execute @()) -or -not (Test-ExactChildNames $execute @("Command", "Arguments", "WorkingDirectory")) -or
        -not (Test-ChildText $execute "Command" $PowerShellPath) -or
        -not (Test-ChildText $execute "Arguments" "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$LauncherPath`" -SettingsPath `"$SettingsPath`" -ExpectedPort $Port") -or
        -not (Test-ChildText $execute "WorkingDirectory" $ProjectRoot)) { return $false }
    return $true
  } catch { return $false }
}

function Get-RegisteredTaskXml {
  $tasks = @(Get-ScheduledTask -TaskPath $TaskPath -TaskName $TaskName -ErrorAction SilentlyContinue)
  if ($tasks.Count -ne 1) { return $null }
  try { return [string](Export-ScheduledTask -TaskPath $TaskPath -TaskName $TaskName -ErrorAction Stop) } catch { return $null }
}

function Register-ExactTask {
  if (-not $Credential) {
    throw "Install requires -Credential (Get-Credential) so Windows stores noninteractive task authority."
  }
  $secret = $Credential.GetNetworkCredential().Password
  try {
    Register-ScheduledTask -TaskPath $TaskPath -TaskName $TaskName -Xml (New-ExactTaskXml) -User $PrincipalUser -Password $secret -Force | Out-Null
  } finally {
    $secret = $null
  }
}

$expected = Get-ExpectedDefinition
if ($FixtureTaskXmlPath) {
  if ($Mode -ne "Status") { throw "The XML task fixture supports Status only." }
  $fixtureXml = if (Test-Path -LiteralPath $FixtureTaskXmlPath -PathType Leaf) { [IO.File]::ReadAllText($FixtureTaskXmlPath) } else { $null }
  $exact = Test-ExactTaskXml $fixtureXml
  Write-Result $exact $false
  if (-not $exact) { exit 2 }
  exit 0
}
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
  $exact = Test-ExactTaskXml (Get-RegisteredTaskXml)
  Write-Result $exact $false
  if (-not $exact) { exit 2 }
  exit 0
}
if ($Mode -eq "Remove") {
  $existing = Get-ScheduledTask -TaskPath $TaskPath -TaskName $TaskName -ErrorAction SilentlyContinue
  if ($existing) { Unregister-ScheduledTask -TaskPath $TaskPath -TaskName $TaskName -Confirm:$false }
  Write-Result $true ([bool]$existing)
  exit 0
}

$current = Get-RegisteredTaskXml
if (Test-ExactTaskXml $current) {
  Write-Result $true $false
  exit 0
}
Register-ExactTask
$exact = Test-ExactTaskXml (Get-RegisteredTaskXml)
Write-Result $exact $true
if (-not $exact) { exit 2 }
