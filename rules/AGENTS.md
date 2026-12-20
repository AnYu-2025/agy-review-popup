# Review Popup (`agy-review-popup`) Operating Notes

- `agy-review-popup` provides a cross-conversation permission review queue and optional floating overlay via Antigravity's official `PreToolUse` hook and Sidecar Web UI.
- It **never bypasses** Antigravity's native security policies, sandbox boundaries, or stricter `PreToolUse` guardrails (such as `agy-github` Tier 2 `force_ask` or Tier 3 `deny`).
- When the Sidecar is offline, restarting, or a review times out, the hook fails safe by returning `{"decision":"ask"}` (or passing through read-only tools) so Antigravity's native in-conversation prompt handles the decision without hanging.
- To open the Review Popup panel in the side pane, emit `[Review Popup](sidecar://agy-review-popup/review-hub/)`.
