$ErrorActionPreference = "SilentlyContinue"
$TaskName = "ThinkLockAwake"
Stop-ScheduledTask -TaskName $TaskName
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false

$StartupLink = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\Startup\ThinkLockAwake.lnk"
if (Test-Path $StartupLink) { Remove-Item $StartupLink -Force }

$DataDir = Join-Path $env:LOCALAPPDATA "ThinkLock"
$PidFile = Join-Path $DataDir "wake.pid"
if (Test-Path $PidFile) {
  $oldPid = Get-Content $PidFile -ErrorAction SilentlyContinue
  if ($oldPid) { Stop-Process -Id ([int]$oldPid) -Force }
  Remove-Item $PidFile -Force
}
Remove-Item (Join-Path $DataDir "wake-status.json") -Force
Write-Output "ThinkLock AWAKE removed."
