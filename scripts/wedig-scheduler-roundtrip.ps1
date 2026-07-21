[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string]$TaskPath,
  [Parameter(Mandatory = $true)]
  [string]$TaskName,
  [switch]$Json
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [Text.UTF8Encoding]::new()

$guidPattern = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
if ($TaskPath -notmatch "^\\WeDig-Phase5-Fixture-$guidPattern\\$" -or $TaskName -notmatch "^RoundTrip-$guidPattern$") {
  throw "The Scheduler round-trip helper accepts only unique Phase 5 fixture identities."
}
if ($TaskPath -like "*WeDig Production*" -or $TaskName -eq "WeDig Production") { throw "The production task is prohibited." }

function Write-RoundTripResult {
  param($Value)
  if ($Json) { Write-Output ($Value | ConvertTo-Json -Depth 5 -Compress) } else { Write-Host $Value.status }
}

$service = $null
$root = $null
$folder = $null
$registered = $false
$cleanupFailed = $false
$result = $null
$folderName = $TaskPath.Trim("\")

try {
  $service = New-Object -ComObject "Schedule.Service"
  $service.Connect()
  $root = $service.GetFolder("\")
  $folder = $root.CreateFolder($folderName, $null)
  $definition = $service.NewTask(0)
  $definition.RegistrationInfo.Description = "Disposable Phase 5 Scheduler schema round-trip"
  $definition.Settings.Enabled = $true
  $definition.Settings.StartWhenAvailable = $true
  $definition.Principal.UserId = [Security.Principal.WindowsIdentity]::GetCurrent().Name
  $definition.Principal.LogonType = 3
  $definition.Principal.RunLevel = 0
  $trigger = $definition.Triggers.Create(1)
  $trigger.Enabled = $true
  $trigger.StartBoundary = (Get-Date).AddMinutes(10).ToString("yyyy-MM-ddTHH:mm:ss")
  $trigger.Repetition.Interval = "PT1M"
  $trigger.Repetition.Duration = "PT1H"
  $trigger.Repetition.StopAtDurationEnd = $false
  $action = $definition.Actions.Create(0)
  $action.Path = Join-Path $env:SystemRoot "System32\cmd.exe"
  $action.Arguments = "/d /c exit 0"
  [void]$folder.RegisterTaskDefinition($TaskName, $definition, 6, $null, $null, 3, $null)
  $registered = $true

  [xml]$exported = $folder.GetTask($TaskName).Xml
  $namespaces = [Xml.XmlNamespaceManager]::new($exported.NameTable)
  $namespaces.AddNamespace("task", "http://schemas.microsoft.com/windows/2004/02/mit/task")
  $time = $exported.SelectSingleNode("//task:TimeTrigger", $namespaces)
  $repetition = $exported.SelectSingleNode("//task:TimeTrigger/task:Repetition", $namespaces)
  if (-not $time -or -not $repetition) { throw "The Scheduler export omitted the fixture trigger contract." }
  $result = [ordered]@{
    status = "passed"
    timeTriggerOrder = @(($time.ChildNodes | Where-Object { $_.NodeType -eq [Xml.XmlNodeType]::Element }).LocalName)
    repetitionChildren = @(($repetition.ChildNodes | Where-Object { $_.NodeType -eq [Xml.XmlNodeType]::Element }).LocalName)
  }
} catch {
  $code = [int]$_.Exception.HResult
  if ($code -eq -2147024891) {
    $result = [ordered]@{ status = "skipped"; reason = "Task Scheduler permission unavailable" }
  } elseif ($code -in @(-2147221164, -2147023838, -2147023834, -2147216619)) {
    $result = [ordered]@{ status = "skipped"; reason = "Task Scheduler service unavailable" }
  } else {
    throw
  }
} finally {
  if ($folder -and $registered) {
    try { $folder.DeleteTask($TaskName, 0) } catch { $cleanupFailed = $true }
  }
  if ($root -and $folder) {
    try { $root.DeleteFolder("\$folderName", 0) } catch { $cleanupFailed = $true }
  }
}

if ($cleanupFailed) { throw "The isolated Scheduler fixture could not be cleaned up." }
Write-RoundTripResult $result
