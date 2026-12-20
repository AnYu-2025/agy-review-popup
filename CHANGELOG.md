# Changelog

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
