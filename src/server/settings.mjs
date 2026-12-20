import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  language: 'zh-CN',
  crossConversationOnly: true,
  failSafeMode: 'ask',
  waitTimeoutSec: 110,
  floatingOverlay: true,
  overlayPosition: Object.freeze({ corner: 'top-right', offsetX: 20, offsetY: 56 }),
  soundEnabled: true,
  autoSkipReadOnly: true,
  rememberTtlMin: 30,
  maxHistory: 80,
});

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(Math.min(max, Math.max(min, n)));
}

export function sanitizeSettings(raw = {}, base = DEFAULT_SETTINGS) {
  const pos = raw?.overlayPosition && typeof raw.overlayPosition === 'object' ? raw.overlayPosition : {};
  const corner = ['top-right', 'top-left', 'bottom-right', 'bottom-left'].includes(pos.corner)
    ? pos.corner
    : base.overlayPosition.corner;
  return {
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : base.enabled,
    language: raw?.language === 'en' || raw?.language === 'zh-CN' ? raw.language : base.language,
    crossConversationOnly:
      typeof raw?.crossConversationOnly === 'boolean' ? raw.crossConversationOnly : base.crossConversationOnly,
    failSafeMode: raw?.failSafeMode === 'passthrough' || raw?.failSafeMode === 'ask' ? raw.failSafeMode : base.failSafeMode,
    waitTimeoutSec: clampInt(raw?.waitTimeoutSec, 15, 115, base.waitTimeoutSec),
    floatingOverlay: typeof raw?.floatingOverlay === 'boolean' ? raw.floatingOverlay : base.floatingOverlay,
    overlayPosition: {
      corner,
      offsetX: clampInt(pos.offsetX, 8, 240, base.overlayPosition.offsetX),
      offsetY: clampInt(pos.offsetY, 8, 240, base.overlayPosition.offsetY),
    },
    soundEnabled: typeof raw?.soundEnabled === 'boolean' ? raw.soundEnabled : base.soundEnabled,
    autoSkipReadOnly: typeof raw?.autoSkipReadOnly === 'boolean' ? raw.autoSkipReadOnly : base.autoSkipReadOnly,
    rememberTtlMin: clampInt(raw?.rememberTtlMin, 1, 240, base.rememberTtlMin),
    maxHistory: clampInt(raw?.maxHistory, 10, 300, base.maxHistory),
  };
}

export class SettingsStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.value = this.load();
  }

  load() {
    try {
      if (!existsSync(this.filePath)) return sanitizeSettings({}, DEFAULT_SETTINGS);
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8'));
      return sanitizeSettings(parsed, DEFAULT_SETTINGS);
    } catch {
      return sanitizeSettings({}, DEFAULT_SETTINGS);
    }
  }

  patch(partial) {
    const merged = {
      ...this.value,
      ...(partial && typeof partial === 'object' ? partial : {}),
      overlayPosition: {
        ...this.value.overlayPosition,
        ...(partial?.overlayPosition && typeof partial.overlayPosition === 'object' ? partial.overlayPosition : {}),
      },
    };
    this.value = sanitizeSettings(merged, DEFAULT_SETTINGS);
    this.save();
    return this.value;
  }

  save() {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.${process.pid}.tmp`;
      writeFileSync(tmp, `${JSON.stringify(this.value, null, 2)}\n`, 'utf8');
      renameSync(tmp, this.filePath);
    } catch {
      // Non-fatal: keep in-memory settings running.
    }
  }
}
