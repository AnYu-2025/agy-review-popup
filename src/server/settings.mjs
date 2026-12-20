import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  language: 'zh-CN',
  crossConversationOnly: true,
  floatingOverlay: true,
  overlayPosition: Object.freeze({ corner: 'bottom-right', offsetX: 20, offsetY: 20 }),
  desktopNotifications: true,
  desktopCorner: 'bottom-right',
  dwellHighRiskMs: 1200,
  dwellNormalMs: 8000,
  notifyNormalTools: true,
  alertTtlSec: 300,
  autoReturnPill: true,
  autoSkipReadOnly: true,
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
  const desktopCorner = ['bottom-right', 'top-right', 'bottom-left', 'top-left'].includes(raw?.desktopCorner)
    ? raw.desktopCorner
    : base.desktopCorner;
  return {
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : base.enabled,
    language: raw?.language === 'en' || raw?.language === 'zh-CN' ? raw.language : base.language,
    crossConversationOnly:
      typeof raw?.crossConversationOnly === 'boolean' ? raw.crossConversationOnly : base.crossConversationOnly,
    floatingOverlay: typeof raw?.floatingOverlay === 'boolean' ? raw.floatingOverlay : base.floatingOverlay,
    overlayPosition: {
      corner,
      offsetX: clampInt(pos.offsetX, 8, 240, base.overlayPosition.offsetX),
      offsetY: clampInt(pos.offsetY, 8, 240, base.overlayPosition.offsetY),
    },
    desktopNotifications:
      typeof raw?.desktopNotifications === 'boolean' ? raw.desktopNotifications : base.desktopNotifications,
    desktopCorner,
    dwellHighRiskMs: clampInt(raw?.dwellHighRiskMs, 0, 5000, base.dwellHighRiskMs),
    dwellNormalMs: clampInt(raw?.dwellNormalMs, 300, 20000, base.dwellNormalMs),
    notifyNormalTools: typeof raw?.notifyNormalTools === 'boolean' ? raw.notifyNormalTools : base.notifyNormalTools,
    alertTtlSec: clampInt(raw?.alertTtlSec, 30, 1800, base.alertTtlSec),
    autoReturnPill: typeof raw?.autoReturnPill === 'boolean' ? raw.autoReturnPill : base.autoReturnPill,
    autoSkipReadOnly: typeof raw?.autoSkipReadOnly === 'boolean' ? raw.autoSkipReadOnly : base.autoSkipReadOnly,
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
      const legacySchema = Number(parsed?.schemaVersion || 1) < 2;
      if (legacySchema && parsed?.dwellNormalMs === 2500) {
        const migrated = sanitizeSettings({ ...parsed, dwellNormalMs: DEFAULT_SETTINGS.dwellNormalMs }, DEFAULT_SETTINGS);
        this.value = migrated;
        this.save();
        return migrated;
      }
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
      writeFileSync(tmp, `${JSON.stringify({ ...this.value, schemaVersion: 2 }, null, 2)}\n`, 'utf8');
      renameSync(tmp, this.filePath);
    } catch {
      // Non-fatal: keep in-memory settings running.
    }
  }
}
