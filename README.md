# agy-review-popup · Cross-Conversation Permission Review Popup for Antigravity

[简体中文](README.zh-CN.md) · **English**

**Review Popup (`agy-review-popup`)** surfaces pending tool & permission review prompts from background Google Antigravity conversations right into your active window (via a React Sidecar panel and an optional isolated Shadow DOM floating overlay), so you can **Allow Once**, **Allow in Chat**, **Deny (with reason)**, or **Hand off to Native** without constantly switching tabs.

---

## Core Design Principles

1. **Feature Completeness (Official Mechanisms Only)**
   - Built on Antigravity's official `PreToolUse` hook (`hooks.json`), managed Sidecar (`sidecars/review-hub/sidecar.json`), official `product.v1.ConversationService` title resolution, and a **React 19 + TypeScript** UI.
   - 4-tier risk classification (`LOW` / `MEDIUM` / `HIGH` / `CRITICAL`) with automatic secret redaction (`ghp_*`, `Bearer`, `AIza*`, `sk-*`, `.env`, private keys).
   - Locks per-conversation remember rules on `CRITICAL` / `BypassSandbox=true` / destructive commands so risky actions always require explicit per-call confirmation.
   - **Never bypasses** Antigravity's built-in sandbox, organization policies, or stricter `PreToolUse` hooks (e.g. `agy-github` Tier 2 `force_ask` / Tier 3 `deny`).

2. **Crash-Proof Fail-Safe Insurance**
   - `sidecar.json` declares `"restart_policy": "always"`.
   - `scripts/review-hook.mjs` fails safe immediately if the sidecar is offline, restarting, unreachable, or times out — handing the decision straight back to Antigravity's native dialog so no conversation ever hangs.
   - React top-level + per-card `ErrorBoundary` isolates any UI exception with one-click recovery.
   - Graceful shutdown immediately resolves all pending hooks to `decision: "ask"` before exiting.

3. **Zero-Conflict Coexistence**
   - **`antigravity-langpack`**: Root containers and Shadow DOM host carry `data-agi18n-ignore="true"`; built-in bilingual (`zh-CN` / `en`) UI prevents DOM translation thrashing.
   - **`hagemi-pet-agy`**: Uses an independent isolated CDP world (`agy-review-popup`), independent host ID (`#agy-review-popup-host`), and defaults to the **top-right** corner away from bottom-right desktop pets.
   - **`agy-fast` & `agy-github`**: Pure read-only tools (`read_file`, `batch_search`, `quick_outline`, `read_slices`, `github_doctor`, GET `github_api`) take a `<10 ms` fast-path skip with zero popups.
   - **Dynamic loopback ports**: Binds exclusively to `127.0.0.1` with dynamic port allocation and `0600` per-run hook auth tokens.

---

## Quick Start

### Install from Local Checkout (Pre-built Zero-Runtime-Dependency Bundle)

```bash
git clone https://github.com/AnYu-2025/agy-review-popup.git
cd agy-review-popup
npm install
npm run build
npm test
npm run install:local
```

Then open **Extensions → Review Popup** from the Antigravity side pane `+` menu (or `⋯` menu).

- **Floating Overlay (Optional)**: When Antigravity is started with `--remote-debugging-port=0`, Review Popup automatically mounts a click-through isolated Shadow DOM floating card whenever background approvals arrive. When the debug port is closed, it degrades cleanly to the Sidecar pane.

---

## Development & Testing

```bash
npm run typecheck      # TypeScript strict check
npm run build          # Build dist/ui (Sidecar React app) + dist/overlay (Shadow DOM IIFE bundle)
npm run test:server    # Node.js unit + real-process Hook <-> HTTP/SSE E2E tests
npm run test:ui        # Vitest + Testing Library React UI & ErrorBoundary tests
npm test               # Run all checks
```

## License

MIT
