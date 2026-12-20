import React from 'react';
import { STRINGS } from '../../shared/i18n';
import type { CornerPosition, OverlayHealth, PluginSettings } from '../../shared/types';

interface SettingsPanelProps {
  settings: PluginSettings;
  overlay: OverlayHealth;
  onPatch: (patch: Partial<PluginSettings>) => void;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  settings,
  overlay,
  onPatch,
}) => {
  const t = STRINGS[settings.language] || STRINGS['zh-CN'];
  const corners: CornerPosition[] = ['top-right', 'top-left', 'bottom-right', 'bottom-left'];

  return (
    <div className="rp-settings">
      <div className="rp-setting-group">
        <label className="rp-toggle-row">
          <span>{t.settingEnabled}</span>
          <input
            type="checkbox"
            checked={settings.enabled}
            onChange={(e) => onPatch({ enabled: e.target.checked })}
          />
        </label>

        <label className="rp-toggle-row">
          <div>
            <div>{t.settingCrossOnly}</div>
            <div className="rp-help-text">{t.settingCrossOnlyDesc}</div>
          </div>
          <input
            type="checkbox"
            checked={settings.crossConversationOnly}
            onChange={(e) => onPatch({ crossConversationOnly: e.target.checked })}
          />
        </label>

        <label className="rp-toggle-row">
          <div>
            <div>{t.settingFloating}</div>
            <div className="rp-help-text">{t.settingFloatingDesc}</div>
          </div>
          <input
            type="checkbox"
            checked={settings.floatingOverlay}
            onChange={(e) => onPatch({ floatingOverlay: e.target.checked })}
          />
        </label>

        <label className="rp-toggle-row">
          <div>
            <div>{t.settingDesktop}</div>
            <div className="rp-help-text">{t.settingDesktopDesc}</div>
          </div>
          <input
            type="checkbox"
            checked={settings.desktopNotifications}
            onChange={(e) => onPatch({ desktopNotifications: e.target.checked })}
          />
        </label>

        <label className="rp-toggle-row">
          <div>
            <div>{t.settingAutoReturn}</div>
            <div className="rp-help-text">{t.settingAutoReturnDesc}</div>
          </div>
          <input
            type="checkbox"
            checked={settings.autoReturnPill}
            onChange={(e) => onPatch({ autoReturnPill: e.target.checked })}
          />
        </label>

        <label className="rp-toggle-row">
          <div>
            <div>{t.settingNotifyNormal}</div>
            <div className="rp-help-text">{t.settingNotifyNormalDesc}</div>
          </div>
          <input
            type="checkbox"
            checked={settings.notifyNormalTools}
            onChange={(e) => onPatch({ notifyNormalTools: e.target.checked })}
          />
        </label>

        <label className="rp-toggle-row">
          <span>{t.settingAutoSkipRead}</span>
          <input
            type="checkbox"
            checked={settings.autoSkipReadOnly}
            onChange={(e) => onPatch({ autoSkipReadOnly: e.target.checked })}
          />
        </label>
      </div>

      <div className="rp-setting-group">
        <div className="rp-field">
          <label className="rp-field-label">{t.settingCorner}</label>
          <select
            className="rp-select"
            value={settings.overlayPosition?.corner || 'bottom-right'}
            onChange={(e) =>
              onPatch({
                overlayPosition: {
                  ...settings.overlayPosition,
                  corner: e.target.value as CornerPosition,
                },
              })
            }
          >
            {corners.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="rp-field">
          <label className="rp-field-label">{t.settingDesktopCorner}</label>
          <select
            className="rp-select"
            value={settings.desktopCorner || 'bottom-right'}
            onChange={(e) => onPatch({ desktopCorner: e.target.value as CornerPosition })}
          >
            {corners.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="rp-field">
          <label className="rp-field-label">
            {t.settingDwellHigh}: <strong>{settings.dwellHighRiskMs}ms</strong>
          </label>
          <input
            type="range"
            min={0}
            max={3000}
            step={200}
            value={settings.dwellHighRiskMs}
            onChange={(e) => onPatch({ dwellHighRiskMs: Number(e.target.value) })}
          />
        </div>

        <div className="rp-field">
          <label className="rp-field-label">
            {t.settingDwellNormal}: <strong>{settings.dwellNormalMs}ms</strong>
          </label>
          <input
            type="range"
            min={1000}
            max={15000}
            step={500}
            value={settings.dwellNormalMs}
            onChange={(e) => onPatch({ dwellNormalMs: Number(e.target.value) })}
          />
        </div>

        <div className="rp-field">
          <label className="rp-field-label">{t.settingLanguage}</label>
          <select
            className="rp-select"
            value={settings.language}
            onChange={(e) => onPatch({ language: e.target.value as 'zh-CN' | 'en' })}
          >
            <option value="zh-CN">简体中文</option>
            <option value="en">English</option>
          </select>
        </div>
      </div>

      <div className="rp-health-box">
        <div>Overlay: <code>{overlay?.state || 'pane_only'}</code> ({overlay?.windows ?? 0})</div>
        {overlay?.message && <div className="rp-help-text">{overlay.message}</div>}
        <div className="rp-guardrail-note">{t.guardrailNote}</div>
      </div>
    </div>
  );
};
