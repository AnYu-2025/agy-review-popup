# Review Popup (`agy-review-popup`) Operating Notes

- `agy-review-popup` v2 is a **non-blocking** cross-conversation native approval notifier and one-click round-trip jumper.
- It runs silently in the background (`has_web_ui: false`) with a floating window toast overlay, so it does **not** open or occupy Antigravity's side status bar by default.
- Its `PreToolUse`, `PostToolUse`, and `Stop` hooks always return `{}` immediately (<50ms) and **never** create a duplicate approval dialog, **never** block tool execution, and **never** interfere with Antigravity's native permission prompts or stricter hooks (such as `agy-github`).
- To enable, disable, or uninstall the plugin, direct the user to `[Review Popup](customization://agy-review-popup)`.
