@echo off
setlocal
set "HOOK_JS=%~dp0review-hook.mjs"
set "HOOK_PS1=%~dp0review-hook.ps1"

where /q node >nul 2>nul
if %errorlevel%==0 (
  node "%HOOK_JS%" %*
  exit /b 0
)

if exist "%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe" (
  set "ELECTRON_RUN_AS_NODE=1"
  "%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe" "%HOOK_JS%" %*
  exit /b 0
)

if exist "%USERPROFILE%\.antigravity-langpack\.runtime\node\node.exe" (
  "%USERPROFILE%\.antigravity-langpack\.runtime\node\node.exe" "%HOOK_JS%" %*
  exit /b 0
)

where /q powershell.exe >nul 2>nul
if %errorlevel%==0 (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%HOOK_PS1%" %*
  exit /b 0
)

echo {}
exit /b 0
