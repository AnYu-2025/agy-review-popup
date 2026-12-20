@echo off
setlocal
set "OPEN_JS=%~dp0open-permissions.mjs"

if exist "%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe" (
  set "ELECTRON_RUN_AS_NODE=1"
  "%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe" "%OPEN_JS%" %*
  exit /b %errorlevel%
)

if exist "%USERPROFILE%\.antigravity-langpack\.runtime\node\node.exe" (
  "%USERPROFILE%\.antigravity-langpack\.runtime\node\node.exe" "%OPEN_JS%" %*
  exit /b %errorlevel%
)

where /q node >nul 2>nul
if %errorlevel%==0 (
  node "%OPEN_JS%" %*
  exit /b %errorlevel%
)

powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$rt = Join-Path $env:USERPROFILE '.gemini\antigravity\sidecar_data\agy-review-popup\review-hub\data\runtime.json'; if (-not (Test-Path $rt)) { Write-Error 'runtime.json not found'; exit 1 }; $j = Get-Content $rt -Raw | ConvertFrom-Json; $u = if ($j.pageUrl) { [string]$j.pageUrl } else { 'http://127.0.0.1:' + $j.port + '/' }; Write-Output $u; Start-Process $u"
exit /b %errorlevel%
