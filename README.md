# agy-review-popup

Codex pure-white cross-conversation & desktop **native permission approval notifier & one-click round-trip jumper** for Google Antigravity.

[中文文档](./README.zh-CN.md)

## Preview

> All screenshots below are rendered using synthetic demo data (`Demo`) — no real local conversations, paths, ports, or tokens are included.

### 1. Cross-Conversation Bottom-Right Floating Toast & Return Pill
When another background chat pauses waiting on Antigravity's native prompt, a pure-white Codex toast stacks upward from the bottom-right corner alongside the one-click return pill and the `⚙` permissions shortcut.

![Cross-Conversation Floating Toast](./docs/images/preview-overlay.png)

### 2. Windows Desktop Topmost Pure-White Toast
When Antigravity is minimized or another app is focused, a non-focus-stealing topmost pure-white toast notifies you on the desktop with one-click window restore and navigation.

![Windows Desktop Pure-White Toast](./docs/images/preview-desktop-toast.png)

### 3. Per-Conversation Plugin Permissions Page
Open the standalone pure-white control page (without occupying the side status bar) to toggle **"Always Allow in This Chat"** ON/OFF for installed MCP plugins and built-in tool groups. Critical operations, sensitive files, and `BypassSandbox=true` always stay native.

![Per-Conversation Plugin Permissions Page](./docs/images/preview-permissions.png)

## What's New in v3.2.0

- **Fixes Instant-Disappear Popups**: Raised default routine-tool debounce (`dwellNormalMs`) from `2500ms` to `8000ms` (with automatic `schemaVersion: 2` migration) so fast sandboxed commands finish silently instead of flashing, added a `60s` `completedToolCalls` tombstone map + `lastStopByConv` guard against async `PreToolUse`/`PostToolUse` races, and tightened nameless `PostToolUse` fallback matching.
- **Per-Conversation Plugin Permissions Page**: Open a standalone Codex pure-white control page (via the overlay `⚙` button, `scripts/open-permissions.cmd`, `npm run open:ui`, or `pageUrl` in `runtime.json`) to toggle **"Always Allow in This Chat"** ON/OFF for installed MCP plugins (`agy-fast`, `agy-github`, `usage-monitor`, etc.) and built-in tool groups (`run_command`, file edits, `browser_*`, `run_workflow`) without re-entering the side status bar (`has_web_ui: false`). Critical operations, sensitive files, `BypassSandbox=true`, and stricter plugin hooks remain fail-closed.
- **Leaner Codebase**: Removed legacy v1 `/api/hook/review` and `/sidecar-preload.js` routes, dead `ReviewQueue` alias, unused `allowRemember`/`signature` fields, and dead v1 CSS rules; extracted shared `archiveAlert` and `broadcastState` helpers.

## What's New in v3.1.0

- **Default Bottom-Right Popup**: Both the Codex pure-white in-app floating overlay (`offsetX: 20, offsetY: 20`) and the Windows desktop toast now default to the bottom-right corner with upward card stacking (`column-reverse`) and `z-index: 2147483100` (above desktop pets while keeping idle click-through via `pointer-events: none`).
- **Fast Conversation-Start Sync (`SessionStart`)**: Synchronously warms the Sidecar on conversation start (`overlay.ensureMounted()` + async title pre-cache) while emitting `{}` immediately with zero startup drag.
- **Zero-Overhead Read-Only Filtering & Lean Hooks**: Tightened Go-RE2 `hooks.json` matchers so pure read-only tools spawn 0 processes, prioritized `<1ms` `if exist` check for bundled `Antigravity.exe` in `scripts/hook-entry.cmd`, inlined read-only checks inside `scripts/review-hook.mjs`, added `OverlayBridge` script caching + adaptive polling (`1s` waiting -> `8s` mounted -> `15s` pane-only), and consolidated overlay route timers into a single event-driven watcher.

## What's New in v3.0.0

- **Codex Pure-White Design**: Always pure `#FFFFFF` surface, moderate `360px` width, subtle hairline border, layered soft shadow, dark charcoal `#111827` primary CTA, and pure-white return capsule — independent of OS dark/light mode.
- **4-Scene Context-Aware Routing**:
  - **Source working conversation (focused)**: Zero extra popup — native Antigravity dialog only.
  - **Another working conversation (focused)**: Pure-white in-app top-right floating toast + one-click return pill.
  - **Idle / home / new chat (focused)**: Pure-white in-app top-right floating toast.
  - **Desktop / minimized / another OS app**: Pure-white Windows WPF topmost desktop toast (`ShowActivated=False`, zero focus steal) with one-click restore & jump — even if Antigravity was last on the source chat or `--remote-debugging-port` is absent.
- **Crash Insurance & Zero Conflict**: OS foreground-process probe prevents false desktop popups when interacting with Antigravity's built-in Browser/Sidecar iframe; desktop toast runs in an isolated child process with a parent-PID orphan watchdog and a 3-failure / 5-minute circuit breaker.

## Why v2.0?

Antigravity's native permission prompts live inside the host's security boundary: a third-party `PreToolUse` hook cannot replace or bypass native host/sandbox prompts, so spawning a custom Allow/Deny box creates duplicate popups.

**`agy-review-popup` v2.0** takes a strictly native-first, non-blocking approach:
1. **Zero Duplicate Approval Boxes**: Hooks (`PreToolUse`, `PostToolUse`, `Stop`) always return `{}` in `<50ms` — Antigravity handles 100% of approvals natively.
2. **Smart Dwell Debouncing**: Fast sandboxed tools finish and fire `PostToolUse` before the dwell timer elapses, producing **zero noise**. Only background chats that pause waiting on Antigravity's native dialog trigger a sleek corner toast in your active window.
3. **One-Click Jump & Bounce Back**: Click **"Jump to Native Prompt →"** to hop directly to the waiting conversation, answer Antigravity's native box, and click the floating **"✓ Done — Return to: …"** pill to bounce straight back to your original chat.
4. **Background-Only by Default (`has_web_ui: false`)**: Runs silently in the background with a floating window overlay without opening or occupying Antigravity's side status bar.
5. **Crash-Proof & Conflict-Free**: Strict runtime state validation (`isValidHubState`), silent `ErrorBoundary` isolation, closed Shadow DOM (`#agy-review-popup-host`) with `data-agi18n-ignore="true"`, top-right default corner (avoiding bottom-right desktop pets), and zero interference with `agy-github` or `antigravity-langpack`.

## Installation

```bash
git clone https://github.com/AnYu-2025/agy-review-popup.git
cd agy-review-popup
npm install
npm run build
npm run install:local
```

> Enable `--remote-debugging-port=0` on your Antigravity shortcut so the floating window toast + one-click round-trip jumper mounts automatically. By default (`has_web_ui: false`), `Review Popup` runs headless in the background and does **not** enter the side status bar.

## Verification & Testing

```bash
npm test
npm run build
```

## License

MIT
