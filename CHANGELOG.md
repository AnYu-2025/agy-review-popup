# Changelog

## 2.1.0 - 2026-12-20
- **Triple-Layer Same-Conversation Exclusion**: Added per-window `activeWindows` tracking on the server, fail-quiet guard when no window has heartbeated yet, and a strict client-side URL filter in `OverlayApp` so the active working conversation NEVER receives an extra top-right popup (top-right notifications only appear in other working conversations or idle/new chats).
- **Idle Chat Heartbeat & CDP Binding Order Fix**: Fixed `reportActive` to send heartbeats on idle/home pages (`conversationId: ''`) every 15s and registered `Runtime.addBinding` before `Page.createIsolatedWorld` so initial messages never drop.
- **Anti-Flash Tuning**: Raised default high-risk dwell delay to `1200ms` (routine `2500ms`) and blocked demo IDs from triggering broken page navigation.

## 2.0.2 - 2026-12-20
- Configured Sidecar as headless background service (`has_web_ui: false`) so `Review Popup` does not open or occupy Antigravity's side status bar by default while keeping the floating window overlay fully active.

## 2.0.1 - 2026-12-20
- Emitted classic deferred IIFE UI bundle without `type="module"` / `crossorigin` plus SSE polling fallback for `plugin://` custom protocol compatibility.

## 2.0.0 - 2026-12-20

### Architecture Redesign (Native-First, Zero Duplicate Popups)
- Replaced blocking `PreToolUse` approval UI with non-blocking `PreToolUse` + `PostToolUse` + `Stop` lifecycle telemetry hooks that always emit `{}` in `<50ms`.
- Added smart dwell debouncing (`AlertManager`) so fast sandboxed tools auto-cancel on `PostToolUse` without false alerts, while background conversations waiting on Antigravity's native prompt surface a compact floating toast.
- Added one-click jump to the waiting conversation (native sidebar SPA link click with clean fallback navigation) and a one-click **"Return to previous conversation"** pill that turns green automatically once the background tool finishes.

### Stability & Crash Fixes
- Fixed transient render crash caused by unsafe optional chaining (`state?.queue.pending`) when receiving empty/partial state payloads during startup or reconnect; added `isValidHubState` runtime validator and silent `ErrorBoundary` isolation in the floating overlay.
- Added fast overlay remount on `Page.frameNavigated` and prevented empty `{}` state broadcasts in `src/server/index.mjs`.

## 1.0.0 - 2026-12-20
- Initial release with Sidecar React UI, CDP Shadow DOM overlay, and unit/UI/E2E test suite.
