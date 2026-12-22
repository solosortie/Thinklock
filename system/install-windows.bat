@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-windows.ps1"
if %ERRORLEVEL% NEQ 0 (
  echo.
  echo Setup failed. Review the message above.
)
pause
