$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

try {
  $src = @'
using System;
using System.Runtime.InteropServices;
public static class AgyFgNative {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
}
'@
  if (-not ('AgyFgNative' -as [type])) {
    Add-Type -TypeDefinition $src -Language CSharp -ErrorAction Stop | Out-Null
  }

  $hwnd = [AgyFgNative]::GetForegroundWindow()
  if ($hwnd -eq [IntPtr]::Zero) {
    [Console]::WriteLine('{"antigravityForeground":false,"processName":"","minimized":false}')
    exit 0
  }

  [uint32]$fgPid = 0
  [void][AgyFgNative]::GetWindowThreadProcessId($hwnd, [ref]$fgPid)
  $isMin = [bool][AgyFgNative]::IsIconic($hwnd)
  $procName = ''
  if ($fgPid -gt 0) {
    $proc = Get-Process -Id $fgPid -ErrorAction SilentlyContinue
    if ($proc) {
      $procName = [string]$proc.ProcessName
    }
  }
  $isAgy = ($procName -ieq 'Antigravity') -and (-not $isMin)
  $out = [ordered]@{
    antigravityForeground = $isAgy
    processName = $procName
    minimized = $isMin
  } | ConvertTo-Json -Compress
  [Console]::WriteLine($out)
} catch {
  $errMsg = $_.Exception.Message -replace '["\r\n]', ' '
  [Console]::WriteLine('{"antigravityForeground":null,"processName":"","error":"' + $errMsg + '"}')
  exit 0
}
