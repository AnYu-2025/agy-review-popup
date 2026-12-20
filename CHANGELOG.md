# Changelog

## 1.0.0 (2026-12-20)

- Initial release of `agy-review-popup` (Cross-Conversation Permission Review Popup for Antigravity).
- Official `PreToolUse` fail-safe hook (`scripts/review-hook.mjs`) + managed Node.js ESM Sidecar (`sidecars/review-hub/`).
- React 19 + TypeScript Sidecar UI and optional isolated Shadow DOM floating overlay (`dist/ui/`, `dist/overlay/`).
- 4-tier risk classification, secret redaction, critical-op remember lock, and per-conversation session rules.
- Zero-conflict isolation for `antigravity-langpack`, `hagemi-pet-agy`, `agy-fast`, `agy-github`, and `usage-monitor`.
- Full automated test suite (TypeScript, Node.js unit + E2E hook tests, Vitest + Testing Library React & ErrorBoundary tests).
