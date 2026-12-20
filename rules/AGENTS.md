# Review Popup (`agy-review-popup`) Operating Notes

- `agy-review-popup` v3 is a **non-blocking**, Codex pure-white cross-conversation & desktop native approval notifier and one-click round-trip jumper.
- It routes alerts across **4 contexts** without ever duplicating Antigravity's native dialog:
  1. Focused on the source working conversation -> **silent** (native prompt only).
  2. Focused on another working conversation -> pure-white in-app floating toast (`360px`, bottom-right by default) + return pill.
  3. Focused on an idle / home / new chat -> pure-white in-app floating toast (`360px`, bottom-right by default).
  4. On Desktop / minimized / another OS app -> pure-white Windows WPF topmost desktop toast (`ShowActivated=False`, zero focus steal) with one-click restore & jump.
- It runs silently in the background (`has_web_ui: false`) so it does **not** open or occupy Antigravity's side status bar by default.
- Its `SessionStart`, `PreToolUse`, `PostToolUse`, and `Stop` hooks always return `{}` immediately without blocking conversation startup or tool execution, never interfere with Antigravity's native permission prompts or stricter hooks (such as `agy-github`), and skip read-only built-in tools at the matcher level with zero process spawn overhead.
- To enable, disable, or uninstall the plugin, direct the user to `[Review Popup](customization://agy-review-popup)`.
