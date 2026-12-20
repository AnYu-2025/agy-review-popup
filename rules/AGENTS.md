# Review Popup (`agy-review-popup`) Operating Notes

- `agy-review-popup` v3 is a **non-blocking**, Codex pure-white cross-conversation & desktop native approval notifier and one-click round-trip jumper.
- It routes alerts across **4 contexts** without ever duplicating Antigravity's native dialog:
  1. Focused on the source working conversation -> **silent** (native prompt only).
  2. Focused on another working conversation -> pure-white in-app floating toast (`360px`, bottom-right by default) + return pill.
  3. Focused on an idle / home / new chat -> pure-white in-app floating toast (`360px`, bottom-right by default).
  4. On Desktop / minimized / another OS app -> pure-white Windows WPF topmost desktop toast (`ShowActivated=False`, zero focus steal) with one-click restore & jump.
- It runs silently in the background (`has_web_ui: false`) so it does **not** open or occupy Antigravity's side status bar by default.
- Its `SessionStart`, `PreToolUse`, `PostToolUse`, and `Stop` hooks emit `{}` by default without blocking conversation startup or tool execution. Only when the user explicitly toggles a plugin/tool group ON for the current conversation on the Review Popup Permissions page does `PreToolUse` emit `{"decision":"allow"}` — critical commands, sensitive files, `BypassSandbox=true`, and stricter hooks (such as `agy-github` Tier 2/3) always stay native and fail-closed.
- To open the per-conversation Plugin Permissions page without entering the side status bar (`has_web_ui: false`), click the `⚙` icon on the floating overlay bar or run `scripts/open-permissions.cmd`.
- To enable, disable, or uninstall the plugin, direct the user to `[Review Popup](customization://agy-review-popup)`.
