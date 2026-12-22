$ErrorActionPreference = "Stop"

$DataDir = Join-Path $env:LOCALAPPDATA "ThinkLock"
$SysDir = Join-Path $DataDir "system"
$ScriptPath = Join-Path $SysDir "windows_wake.py"
$LocalScript = Join-Path $PSScriptRoot "windows_wake.py"

New-Item -ItemType Directory -Force -Path $SysDir | Out-Null
$SrcFull = (Resolve-Path $LocalScript).Path
if ((-not (Test-Path $ScriptPath)) -or ($SrcFull -ne (Resolve-Path $ScriptPath).Path)) {
  Copy-Item -Force $LocalScript $ScriptPath
}

$PythonW = (Get-Command pythonw.exe -ErrorAction SilentlyContinue).Source
if (-not $PythonW) {
  $PyCmd = (Get-Command py.exe -ErrorAction SilentlyContinue).Source
  if (-not $PyCmd) { $PyCmd = (Get-Command python.exe -ErrorAction SilentlyContinue).Source }
  if (-not $PyCmd) { throw "Python 3 not found on PATH." }
  $Candidate = Join-Path (Split-Path $PyCmd -Parent) "pythonw.exe"
  $PythonW = if (Test-Path $Candidate) { $Candidate } else { $PyCmd }
}

# Enable Allow wake timers on AC and DC in the active power plan (non-fatal if locked by policy)
& powercfg /SETACVALUEINDEX SCHEME_CURRENT SUB_SLEEP RTCWAKE 1 *> $null
if ($LASTEXITCODE -eq 0) {
  & powercfg /SETDCVALUEINDEX SCHEME_CURRENT SUB_SLEEP RTCWAKE 1 *> $null
  & powercfg /SETACTIVE SCHEME_CURRENT *> $null
} else {
  Write-Warning "Could not update wake timer power setting automatically. Enable it in Power Options if needed."
}

$TaskName = "ThinkLockAwake"
$StartupLink = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\Startup\ThinkLockAwake.lnk"

try {
  $Action = New-ScheduledTaskAction -Execute $PythonW -Argument "`"$ScriptPath`""
  $Trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
  $Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
  Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Force | Out-Null
  Start-ScheduledTask -TaskName $TaskName
  if (Test-Path $StartupLink) { Remove-Item -Force $StartupLink -ErrorAction SilentlyContinue }
  Start-Sleep -Milliseconds 800
  Write-Output "ThinkLock AWAKE installed via Task Scheduler."
} catch {
  # Fallback for non-admin accounts where Register-ScheduledTask is blocked
  $Shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($StartupLink)
  $Shortcut.TargetPath = $PythonW
  $Shortcut.Arguments = "`"$ScriptPath`""
  $Shortcut.Save()
  Start-Process -FilePath $PythonW -ArgumentList "`"$ScriptPath`"" -WindowStyle Hidden
  Start-Sleep -Milliseconds 800
  Write-Output "ThinkLock AWAKE installed via Startup folder (non-admin fallback)."
}
