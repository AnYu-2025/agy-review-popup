# agy-review-popup

Cross-conversation **native permission approval notifier & one-click round-trip jumper** for Google Antigravity.

[中文文档](./README.zh-CN.md)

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
