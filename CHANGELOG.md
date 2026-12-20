# Changelog

## 3.2.0 - 2026-12-20
- **Fix Instant-Disappear Popup Bugs**:
  - Raised default `dwellNormalMs` from `2500ms` to `8000ms` (with legacy `schemaVersion: 2` migration) so routine 3–7s sandboxed commands complete silently without flashing and immediately vanishing on `PostToolUse`.
  - Added bounded `completedToolCalls` tombstone map (`60s` TTL) and `lastStopByConv` tracking in `AlertManager`, checked both before scheduling a dwell timer and right before promoting an alert so fast tools finishing during async OS/title awaits never spawn ghost popups.
  - Tightened `onPostToolUse` fallback matching so nameless `PostToolUse` events (`!toolCallId`) only clear entries that also lack a `toolCallId`.
- **New Per-Conversation Plugin Auto-Allow Control Page**:
  - Added read-only plugin discovery (`src/server/plugins-discovery.mjs`, scans `<geminiDir>/config/plugins/*/plugin.json` + `mcp_config.json`, never touches `config.json`) plus built-in tool groups (`run_command`, file writes/edits, `browser_*`, `run_workflow`).
  - Added a Codex pure-white **Plugin Permissions** control page (`src/ui/components/PermissionsPanel.tsx`) with per-conversation ON/OFF switches and one-click Disable All, accessible via the overlay `⚙` button, `scripts/open-permissions.cmd`, `npm run open:ui`, or the authenticated `pageUrl` in `runtime.json` while keeping `has_web_ui: false` (never occupies the side status bar).
  - Hard safety lock: critical commands (`rm -rf`, `git push --force`), sensitive files (`.env`, `config.json`, keys), `BypassSandbox=true`, and stricter plugin hooks (e.g. `agy-github` Tier 2/3) ALWAYS stay native and are never auto-allowed.
- **Code Cleanliness & Dead-Code Removal**:
  - Removed legacy v1 endpoints (`POST /api/hook/review`, `GET /sidecar-preload.js`), unused `preloadPath`, dead `ReviewQueue` export alias, duplicate `archiveAlert` history blocks, unused `allowRemember`/`signature` fields in `risk.mjs`, and unused v1 CSS rules.

## 3.1.0 - 2026-12-20
- **Default Bottom-Right Popup**: Changed default `overlayPosition` to `bottom-right` (`offsetX: 20, offsetY: 20`), added upward stacking (`.rp-overlay-shell-bottom`), and raised host `z-index` to `2147483100` (above `hagemi-pet-host` while preserving `pointer-events: none` passthrough when idle).
- **Synchronous Conversation-Start Warmup (`SessionStart`)**: Added `SessionStart` hook triggering `overlay.ensureMounted()` and async `ConversationResolver` title pre-caching while emitting `{}` immediately.
- **Startup Speed & Efficiency Optimizations**:
  - Replaced `".*"` matchers in `hooks.json` with an explicit Go-RE2 mutating/external tool regex (0 process spawns for read-only built-in tools).
  - Reordered `scripts/hook-entry.cmd` to check bundled `Antigravity.exe` via `if exist` first (`<1ms`, skipping `where.exe`).
  - Removed `risk.mjs` import from `scripts/review-hook.mjs`, tightened `readStdin(350)` and fetch timeout to `600ms`.
  - Added `OverlayBridge` mtime-keyed script caching + adaptive polling (`1s` waiting / `8s` mounted / `15s` pane-only), bounded 200-entry title cache (`60s` TTL), and consolidated overlay route timers into a single event-driven watcher (`600ms` fallback).

## 3.0.1 - 2026-12-20
- **Fix Real Antigravity Hook Delivery on Windows Without System Node**: Added `scripts/hook-entry.cmd` (falls back seamlessly to bundled `Antigravity.exe` with `ELECTRON_RUN_AS_NODE=1` in ~14ms, portable Node, or `scripts/review-hook.ps1`) and updated `hooks.json` so hooks fire reliably even when `node` is not in Windows `PATH`.
- **Fix `runtime.json` Discovery Mismatch**: Exported `resolveRuntimeCandidates()` preferring `sidecar_data/.../runtime.json` over mismatched `PLUGIN_DATA`, while keeping `AGY_REVIEW_POPUP_DATA_DIR` strictly isolated for tests.
- **Broader Hook Coverage & Telemetry**: Changed `hooks.json` matchers to `*` (read-only tools still fast-skip inside `review-hook.mjs`), added `--event` CLI fallback + camelCase/snake_case normalization, and exposed `totalEvents` in `/api/health`.

## 3.0.0 - 2026-12-20
- **Codex Pure-White Redesign**: Updated both in-app floating overlay (`360px`, pure `#FFFFFF` surface, `#111827` primary CTA, pure-white return capsule) and native Windows desktop toast to a crisp, OS-theme-independent Codex pure-white aesthetic.
- **4-Scene Context-Aware Routing**:
  - Scene 1 (focused on source chat): silent (native prompt only).
  - Scene 2 (focused on another working chat): pure-white in-app top-right floating toast + return pill.
  - Scene 3 (focused on idle/home/new chat): pure-white in-app top-right floating toast.
  - Scene 4 (Desktop / minimized / another OS app): pure-white Windows WPF topmost desktop toast (`scripts/desktop-toast.ps1`, `ShowActivated=False`, zero focus steal) with one-click window restore & jump.
- **OS Foreground Probe & Crash Insurance**: Added `scripts/win-foreground.ps1` so clicking inside built-in Browser/Sidecar iframes does not trigger false desktop toasts, plus `src/server/desktop-notifier.mjs` with single-instance guarantee, Base64 UTF-8 payload transport, parent-PID watchdog, and 3-failure / 5-minute circuit breaker.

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
