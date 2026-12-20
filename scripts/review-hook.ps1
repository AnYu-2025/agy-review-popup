$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

function Write-Pass {
  [Console]::WriteLine('{}')
  exit 0
}

# Parse optional --event <name> fallback from CLI args
$cliEvent = ''
for ($i = 0; $i -lt $args.Count; $i++) {
  if ($args[$i] -eq '--event' -and ($i + 1) -lt $args.Count) {
    $cliEvent = ([string]$args[$i + 1]).Trim().ToLowerInvariant()
  }
}

$raw = [Console]::In.ReadToEnd()
if ([string]::IsNullOrWhiteSpace($raw)) { Write-Pass }

try {
  $payload = $raw | ConvertFrom-Json
} catch {
  Write-Pass
}

$evRaw = if ($payload.hookEventName) { [string]$payload.hookEventName } elseif ($payload.hook_event_name) { [string]$payload.hook_event_name } else { $cliEvent }
$evKey = $evRaw.Trim().ToLowerInvariant()
$event = switch ($evKey) {
  'sessionstart' { 'session_start' }
  'session_start' { 'session_start' }
  'pretooluse' { 'pre_tool_use' }
  'pre_tool_use' { 'pre_tool_use' }
  'posttooluse' { 'post_tool_use' }
  'post_tool_use' { 'post_tool_use' }
  'stop' { 'stop' }
  default { '' }
}
if (-not $event) { Write-Pass }

$candidates = @()
if ($env:AGY_REVIEW_POPUP_DATA_DIR) {
  $candidates += (Join-Path $env:AGY_REVIEW_POPUP_DATA_DIR 'runtime.json')
} else {
  $geminiDir = if ($env:ANTIGRAVITY_GEMINI_DIR) { $env:ANTIGRAVITY_GEMINI_DIR } else { Join-Path $env:USERPROFILE '.gemini' }
  $appDataDir = if ($env:ANTIGRAVITY_APP_DATA_DIR) { $env:ANTIGRAVITY_APP_DATA_DIR } else { 'antigravity' }
  if (-not [System.IO.Path]::IsPathRooted($appDataDir)) {
    $appDataDir = Join-Path $geminiDir $appDataDir
  }
  if ($env:ANTIGRAVITY_EXECUTABLE_DATA_DIR) {
    $candidates += (Join-Path $env:ANTIGRAVITY_EXECUTABLE_DATA_DIR 'runtime.json')
  }
  $candidates += (Join-Path $appDataDir 'sidecar_data\agy-review-popup\review-hub\data\runtime.json')
  if ($env:PLUGIN_DATA) {
    $candidates += (Join-Path $env:PLUGIN_DATA 'runtime.json')
  }
}

$runtimeFile = $candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $runtimeFile) { Write-Pass }

try {
  $rt = Get-Content $runtimeFile -Raw -Encoding UTF8 | ConvertFrom-Json
  $port = [int]$rt.port
  $token = [string]$rt.token
  if ($port -lt 1 -or $port -gt 65535 -or -not $token) { Write-Pass }

  $body = (@{ event = $event; payload = $payload } | ConvertTo-Json -Depth 10 -Compress)
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($body)
  $headers = @{ 'x-review-popup-token' = $token }
  $resp = Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$port/api/hook/event" -ContentType 'application/json; charset=utf-8' -Headers $headers -Body $bytes -TimeoutSec 2
  if ($event -eq 'pre_tool_use' -and $resp -and $resp.decision -eq 'allow') {
    [Console]::WriteLine('{"decision":"allow"}')
    exit 0
  }
} catch {
  # Fail-open silently; native Antigravity prompt handles permissions undisturbed.
}

Write-Pass
