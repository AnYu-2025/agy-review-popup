import React from 'react';
import { STRINGS } from '../../shared/i18n';
import type { CornerPosition, OverlayHealth, PluginSettings, SessionRule } from '../../shared/types';

interface SettingsPanelProps {
  settings: PluginSettings;
  overlay: OverlayHealth;
  sessionRules: SessionRule[];
  onPatch: (patch: Partial<PluginSettings>) => void;
  onClearRules: (conversationId?: string) => void;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  settings,
  overlay,
  sessionRules,
  onPatch,
  onClearRules,
}) => {
  const t = STRINGS[settings.language];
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
            value={settings.overlayPosition.corner}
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
          <label className="rp-field-label">{t.settingFailSafe}</label>
          <select
            className="rp-select"
            value={settings.failSafeMode}
            onChange={(e) => onPatch({ failSafeMode: e.target.value as 'ask' | 'passthrough' })}
          >
            <option value="ask">{t.settingFailSafeAsk}</option>
            <option value="passthrough">{t.settingFailSafePass}</option>
          </select>
        </div>

        <div className="rp-field">
          <label className="rp-field-label">
            {t.settingTimeout}: <strong>{settings.waitTimeoutSec}s</strong>
          </label>
          <input
            type="range"
            min={15}
            max={115}
            step={5}
            value={settings.waitTimeoutSec}
            onChange={(e) => onPatch({ waitTimeoutSec: Number(e.target.value) })}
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

      <div className="rp-setting-group">
        <div className="rp-section-header">
          <span>{t.activeRulesTitle} ({sessionRules.length})</span>
          {sessionRules.length > 0 && (
            <button type="button" className="rp-btn rp-btn-ghost rp-btn-xs" onClick={() => onClearRules()}>
              {t.clearAllRules}
            </button>
          )}
        </div>
        {sessionRules.length === 0 ? (
          <div className="rp-help-text">{t.noActiveRules}</div>
        ) : (
          <ul className="rp-rule-list">
            {sessionRules.map((rule) => (
              <li key={`${rule.conversationId}-${rule.signature}`} className="rp-rule-item">
                <div>
                  <div className="rp-rule-sig">{rule.signature}</div>
                  <div className="rp-help-text">{rule.conversationTitle}</div>
                </div>
                <button
                  type="button"
                  className="rp-btn rp-btn-ghost rp-btn-xs"
                  onClick={() => onClearRules(rule.conversationId)}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rp-health-box">
        <div>Overlay: <code>{overlay.state}</code> ({overlay.windows})</div>
        {overlay.message && <div className="rp-help-text">{overlay.message}</div>}
        <div className="rp-guardrail-note">{t.guardrailNote}</div>
      </div>
    </div>
  );
};
