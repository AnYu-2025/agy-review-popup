$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase

# Decode UTF-8 JSON payload from Base64 environment variable (avoids Windows codepage/escaping issues).
$payload = [pscustomobject]@{}
if ($env:AGY_TOAST_PAYLOAD_B64) {
  try {
    $bytes = [System.Convert]::FromBase64String($env:AGY_TOAST_PAYLOAD_B64)
    $json = [System.Text.Encoding]::UTF8.GetString($bytes)
    $payload = $json | ConvertFrom-Json
  } catch {
    $payload = [pscustomobject]@{}
  }
}

$alertId = if ($payload.id) { [string]$payload.id } else { '' }
$conversationId = if ($payload.conversationId) { [string]$payload.conversationId } else { '' }
$conversationTitle = if ($payload.conversationTitle) { [string]$payload.conversationTitle } else { 'Background Chat' }
$toolName = if ($payload.toolName) { [string]$payload.toolName } else { 'tool' }
$riskLevel = if ($payload.riskLevel) { ([string]$payload.riskLevel).ToLowerInvariant() } else { 'medium' }
$summary = if ($payload.summary) { [string]$payload.summary } else { 'Waiting for native permission approval' }
$detail = if ($payload.detail) { [string]$payload.detail } else { '' }
$warnings = @()
if ($payload.warnings) { $warnings = @($payload.warnings) }
$startedAtMs = if ($payload.startedAt) { [double]$payload.startedAt } else { [double][DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
$extraCount = if ($payload.extraCount) { [int]$payload.extraCount } else { 0 }
$parentPid = if ($payload.parentPid) { [int]$payload.parentPid } else { 0 }
$ttlSec = if ($payload.ttlSec -and [int]$payload.ttlSec -gt 0) { [int]$payload.ttlSec } else { 300 }
$corner = if ($payload.corner) { [string]$payload.corner } else { 'bottom-right' }
$language = if ($payload.language -eq 'en') { 'en' } else { 'zh-CN' }

# Minimal Win32 P/Invoke for restoring/activating Antigravity window on Jump click.
try {
  $win32Src = @'
using System;
using System.Runtime.InteropServices;
public static class AgyToastWin32 {
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
}
'@
  if (-not ('AgyToastWin32' -as [type])) {
    Add-Type -TypeDefinition $win32Src -Language CSharp -ErrorAction Stop | Out-Null
  }
} catch {
  # Safe fallback: click action still returns JSON to Node even if Win32 activation fails.
}

function ConvertFrom-HexColor([string]$hex) {
  return [System.Windows.Media.ColorConverter]::ConvertFromString($hex)
}

function New-Brush([string]$hex) {
  $b = New-Object System.Windows.Media.SolidColorBrush (ConvertFrom-HexColor $hex)
  $b.Freeze()
  return $b
}

function Format-Trunc([string]$text, [int]$maxLen) {
  if ([string]::IsNullOrEmpty($text)) { return '' }
  $oneLine = ($text -replace '\r?\n', ' ').Trim()
  if ($oneLine.Length -le $maxLen) { return $oneLine }
  return $oneLine.Substring(0, $maxLen - 1) + '…'
}

function Format-Preview([string]$text) {
  if ([string]::IsNullOrEmpty($text)) { return '' }
  $lines = @($text -split '\r?\n' | Select-Object -First 2)
  $joined = ($lines -join "`n").Trim()
  if ($joined.Length -gt 180) { return $joined.Substring(0, 179) + '…' }
  return $joined
}

function Emit-Action([string]$action) {
  $obj = [ordered]@{
    action = $action
    id = $alertId
    conversationId = $conversationId
  } | ConvertTo-Json -Compress
  [Console]::WriteLine($obj)
}

# Codex pure-white design tokens
$bgWhite = New-Brush '#FFFFFF'
$bgSubtle = New-Brush '#F8FAFC'
$bgBadge = New-Brush '#F1F5F9'
$borderColor = New-Brush '#E2E8F0'
$textPrimary = New-Brush '#0F172A'
$textSecondary = New-Brush '#334155'
$textMuted = New-Brush '#64748B'
$ctaBg = New-Brush '#111827'
$ctaHoverBg = New-Brush '#1F2937'
$warnText = New-Brush '#B91C1C'
$warnBg = New-Brush '#FEF2F2'
$warnBorder = New-Brush '#FECACA'
$amberDot = New-Brush '#D97706'

switch ($riskLevel) {
  'critical' {
    $riskBg = New-Brush '#FEE2E2'
    $riskFg = New-Brush '#B91C1C'
    $riskLabel = if ($language -eq 'en') { 'CRITICAL' } else { '极高风险' }
    $cardBorder = New-Brush '#FCA5A5'
    $dotBrush = New-Brush '#DC2626'
  }
  'high' {
    $riskBg = New-Brush '#FEF3C7'
    $riskFg = New-Brush '#B45309'
    $riskLabel = if ($language -eq 'en') { 'HIGH' } else { '高风险' }
    $cardBorder = New-Brush '#FCD34D'
    $dotBrush = $amberDot
  }
  default {
    $riskBg = New-Brush '#F1F5F9'
    $riskFg = New-Brush '#334155'
    $riskLabel = if ($language -eq 'en') { 'NORMAL' } else { '待确认' }
    $cardBorder = $borderColor
    $dotBrush = $amberDot
  }
}

$jumpLabel = if ($language -eq 'en') { 'Open Antigravity →' } else { '前往 Antigravity 确认 →' }
$dismissLabel = if ($language -eq 'en') { 'Dismiss' } else { '忽略' }

$window = New-Object System.Windows.Window
$window.WindowStyle = [System.Windows.WindowStyle]::None
$window.AllowsTransparency = $true
$window.Background = [System.Windows.Media.Brushes]::Transparent
$window.Topmost = $true
$window.ShowInTaskbar = $false
$window.ShowActivated = $false
$window.ResizeMode = [System.Windows.ResizeMode]::NoResize
$window.SizeToContent = [System.Windows.SizeToContent]::Height
$window.Width = 388
$window.Title = 'Review Popup Notification'
$window.FontFamily = New-Object System.Windows.Media.FontFamily 'Segoe UI, Microsoft YaHei UI, Microsoft YaHei, sans-serif'

# Outer transparent margin container so drop shadow renders cleanly without clipping.
$outerGrid = New-Object System.Windows.Controls.Grid
$outerGrid.Margin = New-Object System.Windows.Thickness 14

$card = New-Object System.Windows.Controls.Border
$card.Width = 360
$card.Background = $bgWhite
$card.BorderBrush = $cardBorder
$card.BorderThickness = New-Object System.Windows.Thickness 1
$card.CornerRadius = New-Object System.Windows.CornerRadius 14
$card.Padding = New-Object System.Windows.Thickness 16, 14, 16, 14

$shadow = New-Object System.Windows.Media.Effects.DropShadowEffect
$shadow.BlurRadius = 22
$shadow.ShadowDepth = 6
$shadow.Direction = 270
$shadow.Opacity = 0.14
$shadow.Color = ConvertFrom-HexColor '#0F172A'
$card.Effect = $shadow

$stack = New-Object System.Windows.Controls.StackPanel
$stack.Orientation = [System.Windows.Controls.Orientation]::Vertical

# Header row
$headerGrid = New-Object System.Windows.Controls.Grid
$headerGrid.Margin = New-Object System.Windows.Thickness 0, 0, 0, 8
$colLeft = New-Object System.Windows.Controls.ColumnDefinition
$colLeft.Width = New-Object System.Windows.GridLength 1, ([System.Windows.GridUnitType]::Star)
$colRight = New-Object System.Windows.Controls.ColumnDefinition
$colRight.Width = [System.Windows.GridLength]::Auto
[void]$headerGrid.ColumnDefinitions.Add($colLeft)
[void]$headerGrid.ColumnDefinitions.Add($colRight)

$metaWrap = New-Object System.Windows.Controls.WrapPanel
$metaWrap.Orientation = [System.Windows.Controls.Orientation]::Horizontal
$metaWrap.VerticalAlignment = [System.Windows.VerticalAlignment]::Center

$chatBadge = New-Object System.Windows.Controls.Border
$chatBadge.Background = $bgBadge
$chatBadge.CornerRadius = New-Object System.Windows.CornerRadius 6
$chatBadge.Padding = New-Object System.Windows.Thickness 7, 2, 7, 2
$chatBadge.Margin = New-Object System.Windows.Thickness 0, 0, 6, 2
$chatText = New-Object System.Windows.Controls.TextBlock
$chatText.Text = Format-Trunc $conversationTitle 20
$chatText.Foreground = $textPrimary
$chatText.FontSize = 11
$chatText.FontWeight = [System.Windows.FontWeights]::SemiBold
$chatText.TextTrimming = [System.Windows.TextTrimming]::CharacterEllipsis
$chatBadge.Child = $chatText
[void]$metaWrap.Children.Add($chatBadge)

$toolBadge = New-Object System.Windows.Controls.Border
$toolBadge.Background = $bgSubtle
$toolBadge.BorderBrush = $borderColor
$toolBadge.BorderThickness = New-Object System.Windows.Thickness 1
$toolBadge.CornerRadius = New-Object System.Windows.CornerRadius 6
$toolBadge.Padding = New-Object System.Windows.Thickness 6, 1, 6, 1
$toolBadge.Margin = New-Object System.Windows.Thickness 0, 0, 6, 2
$toolText = New-Object System.Windows.Controls.TextBlock
$toolText.Text = Format-Trunc $toolName 18
$toolText.Foreground = $textSecondary
$toolText.FontSize = 10.5
$toolText.FontFamily = New-Object System.Windows.Media.FontFamily 'Cascadia Code, Consolas, monospace'
$toolBadge.Child = $toolText
[void]$metaWrap.Children.Add($toolBadge)

if ($extraCount -gt 0) {
  $extraBadge = New-Object System.Windows.Controls.Border
  $extraBadge.Background = $bgBadge
  $extraBadge.CornerRadius = New-Object System.Windows.CornerRadius 999
  $extraBadge.Padding = New-Object System.Windows.Thickness 6, 1, 6, 1
  $extraBadge.Margin = New-Object System.Windows.Thickness 0, 0, 4, 2
  $extraText = New-Object System.Windows.Controls.TextBlock
  $extraText.Text = "+$extraCount"
  $extraText.Foreground = $textMuted
  $extraText.FontSize = 10
  $extraText.FontWeight = [System.Windows.FontWeights]::SemiBold
  $extraBadge.Child = $extraText
  [void]$metaWrap.Children.Add($extraBadge)
}

[System.Windows.Controls.Grid]::SetColumn($metaWrap, 0)
[void]$headerGrid.Children.Add($metaWrap)

$riskBadge = New-Object System.Windows.Controls.Border
$riskBadge.Background = $riskBg
$riskBadge.CornerRadius = New-Object System.Windows.CornerRadius 999
$riskBadge.Padding = New-Object System.Windows.Thickness 8, 2, 8, 2
$riskBadge.VerticalAlignment = [System.Windows.VerticalAlignment]::Center
$riskBadge.Margin = New-Object System.Windows.Thickness 6, 0, 0, 0
$riskText = New-Object System.Windows.Controls.TextBlock
$riskText.Text = $riskLabel
$riskText.Foreground = $riskFg
$riskText.FontSize = 10
$riskText.FontWeight = [System.Windows.FontWeights]::Bold
$riskBadge.Child = $riskText
[System.Windows.Controls.Grid]::SetColumn($riskBadge, 1)
[void]$headerGrid.Children.Add($riskBadge)
[void]$stack.Children.Add($headerGrid)

# Summary
$summaryText = New-Object System.Windows.Controls.TextBlock
$summaryText.Text = Format-Trunc $summary 96
$summaryText.Foreground = $textPrimary
$summaryText.FontSize = 13
$summaryText.FontWeight = [System.Windows.FontWeights]::SemiBold
$summaryText.TextWrapping = [System.Windows.TextWrapping]::Wrap
$summaryText.Margin = New-Object System.Windows.Thickness 0, 0, 0, 6
[void]$stack.Children.Add($summaryText)

# Optional first warning
if ($warnings.Count -gt 0 -and -not [string]::IsNullOrWhiteSpace([string]$warnings[0])) {
  $warnBox = New-Object System.Windows.Controls.Border
  $warnBox.Background = $warnBg
  $warnBox.BorderBrush = $warnBorder
  $warnBox.BorderThickness = New-Object System.Windows.Thickness 1
  $warnBox.CornerRadius = New-Object System.Windows.CornerRadius 8
  $warnBox.Padding = New-Object System.Windows.Thickness 8, 4, 8, 4
  $warnBox.Margin = New-Object System.Windows.Thickness 0, 0, 0, 6
  $warnLine = New-Object System.Windows.Controls.TextBlock
  $warnLine.Text = '⚠ ' + (Format-Trunc ([string]$warnings[0]) 80)
  $warnLine.Foreground = $warnText
  $warnLine.FontSize = 11
  $warnLine.TextWrapping = [System.Windows.TextWrapping]::Wrap
  $warnBox.Child = $warnLine
  [void]$stack.Children.Add($warnBox)
}

# Optional compact command/code preview
$previewStr = Format-Preview $detail
if (-not [string]::IsNullOrWhiteSpace($previewStr)) {
  $codeBox = New-Object System.Windows.Controls.Border
  $codeBox.Background = $bgSubtle
  $codeBox.BorderBrush = $borderColor
  $codeBox.BorderThickness = New-Object System.Windows.Thickness 1
  $codeBox.CornerRadius = New-Object System.Windows.CornerRadius 8
  $codeBox.Padding = New-Object System.Windows.Thickness 8, 5, 8, 5
  $codeBox.Margin = New-Object System.Windows.Thickness 0, 0, 0, 8
  $codeText = New-Object System.Windows.Controls.TextBlock
  $codeText.Text = $previewStr
  $codeText.Foreground = $textSecondary
  $codeText.FontSize = 11
  $codeText.FontFamily = New-Object System.Windows.Media.FontFamily 'Cascadia Code, Consolas, monospace'
  $codeText.TextWrapping = [System.Windows.TextWrapping]::Wrap
  $codeBox.Child = $codeText
  [void]$stack.Children.Add($codeBox)
}

# Elapsed status row
$elapsedPanel = New-Object System.Windows.Controls.StackPanel
$elapsedPanel.Orientation = [System.Windows.Controls.Orientation]::Horizontal
$elapsedPanel.Margin = New-Object System.Windows.Thickness 0, 0, 0, 10

$dot = New-Object System.Windows.Shapes.Ellipse
$dot.Width = 7
$dot.Height = 7
$dot.Fill = $dotBrush
$dot.VerticalAlignment = [System.Windows.VerticalAlignment]::Center
$dot.Margin = New-Object System.Windows.Thickness 0, 0, 6, 0
[void]$elapsedPanel.Children.Add($dot)

function Get-ElapsedLabel {
  $nowMs = [double][DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $sec = [int][Math]::Max(0, [Math]::Floor(($nowMs - $startedAtMs) / 1000))
  if ($language -eq 'en') {
    return "Waiting ${sec}s · Native approval pending"
  }
  return "已等待 ${sec}s · 等待系统原生确认"
}

$elapsedText = New-Object System.Windows.Controls.TextBlock
$elapsedText.Text = Get-ElapsedLabel
$elapsedText.Foreground = $textMuted
$elapsedText.FontSize = 11
$elapsedText.VerticalAlignment = [System.Windows.VerticalAlignment]::Center
[void]$elapsedPanel.Children.Add($elapsedText)
[void]$stack.Children.Add($elapsedPanel)

# Action buttons (Codex dark charcoal primary + clean outline dismiss)
$btnGrid = New-Object System.Windows.Controls.Grid
$bCol1 = New-Object System.Windows.Controls.ColumnDefinition
$bCol1.Width = New-Object System.Windows.GridLength 1, ([System.Windows.GridUnitType]::Star)
$bColGap = New-Object System.Windows.Controls.ColumnDefinition
$bColGap.Width = New-Object System.Windows.GridLength 8
$bCol2 = New-Object System.Windows.Controls.ColumnDefinition
$bCol2.Width = [System.Windows.GridLength]::Auto
[void]$btnGrid.ColumnDefinitions.Add($bCol1)
[void]$btnGrid.ColumnDefinitions.Add($bColGap)
[void]$btnGrid.ColumnDefinitions.Add($bCol2)

function New-RoundedButton([string]$label, $bg, $fg, $br, $hoverBg, [double]$padX) {
  $btn = New-Object System.Windows.Controls.Button
  $btn.Content = $label
  $btn.Background = $bg
  $btn.Foreground = $fg
  $btn.BorderBrush = $br
  $btn.BorderThickness = New-Object System.Windows.Thickness 1
  $btn.FontSize = 12
  $btn.FontWeight = [System.Windows.FontWeights]::SemiBold
  $btn.Padding = New-Object System.Windows.Thickness $padX, 7, $padX, 7
  $btn.Cursor = [System.Windows.Input.Cursors]::Hand

  $tmpl = New-Object System.Windows.Controls.ControlTemplate ([System.Windows.Controls.Button])
  $bdFactory = New-Object System.Windows.FrameworkElementFactory ([System.Windows.Controls.Border])
  $bdFactory.Name = 'bd'
  $bdFactory.SetValue([System.Windows.Controls.Border]::BackgroundProperty, (New-Object System.Windows.TemplateBindingExtension ([System.Windows.Controls.Button]::BackgroundProperty)))
  $bdFactory.SetValue([System.Windows.Controls.Border]::BorderBrushProperty, (New-Object System.Windows.TemplateBindingExtension ([System.Windows.Controls.Button]::BorderBrushProperty)))
  $bdFactory.SetValue([System.Windows.Controls.Border]::BorderThicknessProperty, (New-Object System.Windows.TemplateBindingExtension ([System.Windows.Controls.Button]::BorderThicknessProperty)))
  $bdFactory.SetValue([System.Windows.Controls.Border]::CornerRadiusProperty, (New-Object System.Windows.CornerRadius 9))
  $bdFactory.SetValue([System.Windows.Controls.Border]::PaddingProperty, (New-Object System.Windows.TemplateBindingExtension ([System.Windows.Controls.Button]::PaddingProperty)))

  $cpFactory = New-Object System.Windows.FrameworkElementFactory ([System.Windows.Controls.ContentPresenter])
  $cpFactory.SetValue([System.Windows.Controls.ContentPresenter]::HorizontalAlignmentProperty, [System.Windows.HorizontalAlignment]::Center)
  $cpFactory.SetValue([System.Windows.Controls.ContentPresenter]::VerticalAlignmentProperty, [System.Windows.VerticalAlignment]::Center)
  $bdFactory.AppendChild($cpFactory)
  $tmpl.VisualTree = $bdFactory
  $btn.Template = $tmpl

  $btn.Add_MouseEnter({ $this.Background = $hoverBg }.GetNewClosure())
  $btn.Add_MouseLeave({ $this.Background = $bg }.GetNewClosure())
  return $btn
}

$jumpBtn = New-RoundedButton $jumpLabel $ctaBg $bgWhite $ctaBg $ctaHoverBg 12
$dismissBtn = New-RoundedButton $dismissLabel $bgWhite $textSecondary $borderColor $bgSubtle 14

[System.Windows.Controls.Grid]::SetColumn($jumpBtn, 0)
[System.Windows.Controls.Grid]::SetColumn($dismissBtn, 2)
[void]$btnGrid.Children.Add($jumpBtn)
[void]$btnGrid.Children.Add($dismissBtn)
[void]$stack.Children.Add($btnGrid)

$card.Child = $stack
$outerGrid.Children.Add($card) | Out-Null
$window.Content = $outerGrid

function Set-WindowPosition {
  $work = [System.Windows.SystemParameters]::WorkArea
  $margin = 10
  $w = $window.ActualWidth
  if ($w -le 0) { $w = $window.Width }
  $h = $window.ActualHeight
  if ($h -le 0) { $h = $window.DesiredSize.Height }

  switch ($corner) {
    'top-right' {
      $window.Left = $work.Right - $w - $margin
      $window.Top = $work.Top + $margin
    }
    'top-left' {
      $window.Left = $work.Left + $margin
      $window.Top = $work.Top + $margin
    }
    'bottom-left' {
      $window.Left = $work.Left + $margin
      $window.Top = $work.Bottom - $h - $margin
    }
    default {
      $window.Left = $work.Right - $w - $margin
      $window.Top = $work.Bottom - $h - $margin
    }
  }
}

# Dry-run self-test: construct, measure & arrange full WPF window without flashing on screen.
if ($env:AGY_TOAST_DRY_RUN -eq '1') {
  $avail = New-Object System.Windows.Size 388, 600
  $outerGrid.Measure($avail)
  $outerGrid.Arrange((New-Object System.Windows.Rect 0, 0, $outerGrid.DesiredSize.Width, $outerGrid.DesiredSize.Height))
  $bgHex = [string]$card.Background.Color.ToString()
  $out = [ordered]@{
    selfTest = 'ok'
    background = $bgHex
    cardWidth = [int]$card.Width
    desiredHeight = [int][Math]::Ceiling($outerGrid.DesiredSize.Height)
  } | ConvertTo-Json -Compress
  [Console]::WriteLine($out)
  exit 0
}

$jumpBtn.Add_Click({
  try {
    if ('AgyToastWin32' -as [type]) {
      $agy = Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
      if ($agy) {
        $hwnd = $agy.MainWindowHandle
        if ([AgyToastWin32]::IsIconic($hwnd)) {
          [void][AgyToastWin32]::ShowWindow($hwnd, 9)
        }
        [void][AgyToastWin32]::SetForegroundWindow($hwnd)
      }
    }
  } catch {}
  Emit-Action 'jump'
  $window.Close()
})

$dismissBtn.Add_Click({
  Emit-Action 'dismiss'
  $window.Close()
})

$window.Add_Loaded({ Set-WindowPosition })
$window.Add_SizeChanged({ Set-WindowPosition })

$openedAt = [DateTimeOffset]::UtcNow
$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(500)
$timer.Add_Tick({
  $elapsedText.Text = Get-ElapsedLabel
  if ($parentPid -gt 0) {
    $parentAlive = Get-Process -Id $parentPid -ErrorAction SilentlyContinue
    if (-not $parentAlive) {
      $timer.Stop()
      $window.Close()
      return
    }
  }
  $age = ([DateTimeOffset]::UtcNow - $openedAt).TotalSeconds
  if ($age -ge $ttlSec) {
    $timer.Stop()
    $window.Close()
  }
})
$window.Add_Closed({ try { $timer.Stop() } catch {} })
$timer.Start()

[void]$window.ShowDialog()
