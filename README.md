# agy-review-popup

Codex pure-white cross-conversation & desktop **native permission approval notifier & one-click round-trip jumper** for Google Antigravity.

[中文文档](./README.zh-CN.md)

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
