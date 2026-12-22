# Universal ThinkLock installer for Windows 10/11 (PowerShell 5.1+ / 7+)
# Run: irm https://raw.githubusercontent.com/solosortie/thinklock/main/scripts/install-windows.ps1 | iex

function Install-ThinkLock {
  param(
    [switch]$NoAwake = ($env:THINKLOCK_NO_AWAKE -eq "1"),
    [switch]$NoAutostart = ($env:THINKLOCK_NO_AUTOSTART -eq "1"),
    [switch]$NoRun = ($env:THINKLOCK_NO_RUN -eq "1"),
    [switch]$WithCard = ($env:THINKLOCK_WITH_CARD -eq "1")
  )

  $ErrorActionPreference = "Stop"
  $RepoSlug = if ($env:THINKLOCK_REPO_SLUG) { $env:THINKLOCK_REPO_SLUG } else { "solosortie/thinklock" }
  $RepoUrl = if ($env:THINKLOCK_REPO) { $env:THINKLOCK_REPO } else { "https://github.com/$RepoSlug.git" }
  $Ref = if ($env:THINKLOCK_REF) { $env:THINKLOCK_REF } else { "main" }
  $ZipUrl = if ($env:THINKLOCK_ZIP) { $env:THINKLOCK_ZIP } else { "https://github.com/$RepoSlug/archive/refs/heads/$Ref.zip" }
  $DistZipUrl = if ($env:THINKLOCK_WEB_ZIP) { $env:THINKLOCK_WEB_ZIP } else { "https://github.com/$RepoSlug/releases/latest/download/thinklock-dist.zip" }
  $SrcDir = if ($env:THINKLOCK_SRC) { $env:THINKLOCK_SRC } else { Join-Path $env:LOCALAPPDATA "ThinkLock-src" }
  $DataDir = Join-Path $env:LOCALAPPDATA "ThinkLock"

  function Write-Log($msg) { Write-Host "[thinklock] $msg" }
  function Refresh-Path {
    $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")
  }
  function Get-PythonCmd {
    if (Get-Command py -ErrorAction SilentlyContinue) {
      & py -3 -c "import sys; sys.exit(0 if sys.version_info >= (3,8) else 1)" *> $null
      if ($LASTEXITCODE -eq 0) { return @("py", "-3") }
    }
    if (Get-Command python -ErrorAction SilentlyContinue) {
      & python -c "import sys; sys.exit(0 if sys.version_info >= (3,8) else 1)" *> $null
      if ($LASTEXITCODE -eq 0) { return @("python") }
    }
    return $null
  }
  function Test-NodeOk {
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) { return $false }
    if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { return $false }
    & node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 18 ? 0 : 1)" *> $null
    return ($LASTEXITCODE -eq 0)
  }

  # 1. Ensure Python 3.8+
  $Py = Get-PythonCmd
  if (-not $Py) {
    if (Get-Command winget -ErrorAction SilentlyContinue) {
      Write-Log "Installing Python 3.12 via winget"
      & winget install -e --id Python.Python.3.12 --silent --accept-package-agreements --accept-source-agreements
      Refresh-Path
      $Py = Get-PythonCmd
    }
    if (-not $Py) {
      throw "Python 3.8+ is required. Install it from https://www.python.org/downloads/ and re-run."
    }
  }
  $PyExe = $Py[0]
  $PyPrefix = if ($Py.Length -gt 1) { $Py[1..($Py.Length - 1)] } else { @() }

  # 2. Locate local repo or fetch from GitHub
  $Root = $null
  if ($PSScriptRoot) {
    $Candidate = (Resolve-Path (Join-Path $PSScriptRoot "..") -ErrorAction SilentlyContinue)
    if ($Candidate -and (Test-Path (Join-Path $Candidate.Path "thinklock.py")) -and (Test-Path (Join-Path $Candidate.Path "package.json"))) {
      $Root = $Candidate.Path
    }
  }
  if (-not $Root) {
    if (Get-Command git -ErrorAction SilentlyContinue) {
      if (Test-Path (Join-Path $SrcDir ".git")) {
        Write-Log "Updating $SrcDir"
        & git -C $SrcDir pull --ff-only *> $null
      } else {
        if (Test-Path $SrcDir) { Remove-Item -Recurse -Force $SrcDir }
        Write-Log "Cloning $RepoUrl"
        & git clone --depth 1 --branch $Ref $RepoUrl $SrcDir
      }
      $Root = $SrcDir
    } else {
      Write-Log "Downloading source archive"
      $TmpZip = Join-Path $env:TEMP "thinklock-src.zip"
      $TmpExtract = Join-Path $env:TEMP ("thinklock-extract-" + [guid]::NewGuid().ToString("N"))
      Invoke-WebRequest -UseBasicParsing -Uri $ZipUrl -OutFile $TmpZip
      Expand-Archive -Path $TmpZip -DestinationPath $TmpExtract -Force
      $Inner = Get-ChildItem -Path $TmpExtract -Directory | Select-Object -First 1
      if (-not $Inner) { throw "Downloaded archive was empty." }
      if (Test-Path $SrcDir) { Remove-Item -Recurse -Force $SrcDir }
      Move-Item -Path $Inner.FullName -Destination $SrcDir
      Remove-Item -Force $TmpZip -ErrorAction SilentlyContinue
      Remove-Item -Recurse -Force $TmpExtract -ErrorAction SilentlyContinue
      $Root = $SrcDir
    }
  }

  # 3. Prepare built frontend (release artifact first, else Node build)
  $DistIndex = Join-Path $Root "dist\index.html"
  if (-not (Test-Path $DistIndex)) {
    $GotDist = $false
    $TmpDistZip = Join-Path $env:TEMP "thinklock-dist.zip"
    $TmpDistDir = Join-Path $env:TEMP ("thinklock-dist-" + [guid]::NewGuid().ToString("N"))
    try {
      Invoke-WebRequest -UseBasicParsing -Uri $DistZipUrl -OutFile $TmpDistZip -ErrorAction Stop
      Expand-Archive -Path $TmpDistZip -DestinationPath $TmpDistDir -Force
      $TargetDist = Join-Path $Root "dist"
      if (Test-Path (Join-Path $TmpDistDir "dist\index.html")) {
        if (Test-Path $TargetDist) { Remove-Item -Recurse -Force $TargetDist }
        Move-Item -Path (Join-Path $TmpDistDir "dist") -Destination $TargetDist
        $GotDist = $true
      } elseif (Test-Path (Join-Path $TmpDistDir "index.html")) {
        if (Test-Path $TargetDist) { Remove-Item -Recurse -Force $TargetDist }
        New-Item -ItemType Directory -Force -Path $TargetDist | Out-Null
        Copy-Item -Recurse -Force (Join-Path $TmpDistDir "*") $TargetDist
        $GotDist = $true
      }
      if ($GotDist) { Write-Log "Downloaded prebuilt frontend bundle" }
    } catch {
      $GotDist = $false
    } finally {
      Remove-Item -Force $TmpDistZip -ErrorAction SilentlyContinue
      Remove-Item -Recurse -Force $TmpDistDir -ErrorAction SilentlyContinue
    }

    if (-not $GotDist) {
      if (-not (Test-NodeOk)) {
        if (Get-Command winget -ErrorAction SilentlyContinue) {
          Write-Log "Installing Node.js LTS via winget"
          & winget install -e --id OpenJS.NodeJS.LTS --silent --accept-package-agreements --accept-source-agreements
          Refresh-Path
        }
      }
      if (-not (Test-NodeOk)) {
        throw "Node.js 18+ is required to build the frontend. Install it from https://nodejs.org/ and re-run."
      }
      Write-Log "Building frontend"
      Push-Location $Root
      try {
        if (Test-Path "package-lock.json") {
          & npm ci --no-audit --no-fund
          if ($LASTEXITCODE -ne 0) { & npm install --no-audit --no-fund }
        } else {
          & npm install --no-audit --no-fund
        }
        & npm run build
        if ($LASTEXITCODE -ne 0) { throw "Frontend build failed." }
      } finally {
        Pop-Location
      }
    }
  }

  # 4. Optional frameless rounded card shell
  if ($WithCard) {
    Write-Log "Installing PySide6 for frameless rounded card window"
    try {
      & $PyExe @PyPrefix -m pip install --user --upgrade PySide6
    } catch {
      Write-Warning "PySide6 install failed; ThinkLock will use Chromium app mode."
    }
  }

  # 5. Install app shortcuts and files
  $InstallArgs = @((Join-Path $Root "thinklock.py"), "install")
  if (-not $NoAutostart) { $InstallArgs += "--autostart" }
  Write-Log "Installing ThinkLock to $DataDir"
  & $PyExe @PyPrefix @InstallArgs
  if ($LASTEXITCODE -ne 0) { throw "ThinkLock install failed." }

  # 6. Enable AWAKE (powercfg wake timers + Task Scheduler / Startup fallback)
  if (-not $NoAwake) {
    $WakeScript = Join-Path $DataDir "system\install-windows.ps1"
    if (-not (Test-Path $WakeScript)) { $WakeScript = Join-Path $Root "system\install-windows.ps1" }
    if (Test-Path $WakeScript) {
      Write-Log "Enabling AWAKE"
      try {
        & powershell -NoProfile -ExecutionPolicy Bypass -File $WakeScript
      } catch {
        Write-Warning "AWAKE setup skipped: $($_.Exception.Message)"
      }
    }
  }

  # 7. Launch ThinkLock
  if (-not $NoRun) {
    Write-Log "Starting ThinkLock"
    $AppEntry = Join-Path $DataDir "thinklock.py"
    $PyW = (Get-Command pythonw.exe -ErrorAction SilentlyContinue).Source
    if ($PyW) {
      Start-Process -FilePath $PyW -ArgumentList "`"$AppEntry`"" -WindowStyle Hidden
    } else {
      Start-Process -FilePath $PyExe -ArgumentList ($PyPrefix + @("`"$AppEntry`""))
    }
  }

  Write-Log "Done."
}

Install-ThinkLock @args
