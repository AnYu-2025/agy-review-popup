# Review Popup (`agy-review-popup`) Operating Notes

- `agy-review-popup` v2 is a **non-blocking** cross-conversation native approval notifier and one-click round-trip jumper.
- Its `PreToolUse`, `PostToolUse`, and `Stop` hooks always return `{}` immediately (<50ms) and **never** create a duplicate approval dialog, **never** block tool execution, and **never** bypass or interfere with Antigravity's native permission prompts or stricter hooks (such as `agy-github`).
- When a background conversation pauses waiting on Antigravity's native permission dialog, a compact floating notification appears in the active window with one-click jump to the source conversation and a one-click return pill back to your previous conversation.
- To open the Review Popup panel in the side pane, emit `[Review Popup](sidecar://agy-review-popup/review-hub/)`.
