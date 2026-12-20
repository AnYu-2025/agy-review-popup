import React, { useMemo, useState } from 'react';
import { STRINGS } from '../../shared/i18n';
import type { KnownConversation, LanguageCode, PluginCatalogItem } from '../../shared/types';

interface PermissionsPanelProps {
  language: LanguageCode;
  activeConversationId: string;
  conversations: KnownConversation[];
  plugins: PluginCatalogItem[];
  grants: Record<string, string[]>;
  onToggleGrant: (conversationId: string, pluginKey: string, enabled: boolean) => void | Promise<void>;
  onClearGrants: (conversationId: string) => void | Promise<void>;
}

function normId(value: string): string {
  return String(value || '').trim().toLowerCase();
}

export const PermissionsPanel: React.FC<PermissionsPanelProps> = ({
  language,
  activeConversationId,
  conversations,
  plugins,
  grants,
  onToggleGrant,
  onClearGrants,
}) => {
  const t = STRINGS[language] || STRINGS['zh-CN'];
  const [manualConvId, setManualConvId] = useState('');
  const [customDraft, setCustomDraft] = useState('');

  const options = useMemo(() => {
    const map = new Map<string, KnownConversation>();
    for (const c of conversations || []) {
      const id = String(c?.id || '').trim();
      const key = normId(id);
      if (!key) continue;
      map.set(key, { id, title: c.title || `Chat ${id.slice(0, 8)}`, lastSeenAt: c.lastSeenAt || 0 });
    }
    const active = String(activeConversationId || '').trim();
    if (active && !map.has(normId(active))) {
      map.set(normId(active), { id: active, title: `Chat ${active.slice(0, 8)}`, lastSeenAt: Date.now() });
    }
    const manual = String(manualConvId || '').trim();
    if (manual && !map.has(normId(manual))) {
      map.set(normId(manual), { id: manual, title: `Chat ${manual.slice(0, 8)}`, lastSeenAt: Date.now() });
    }
    return [...map.values()].sort((a, b) => b.lastSeenAt - a.lastSeenAt);
  }, [activeConversationId, conversations, manualConvId]);

  const selectedConvId = manualConvId || activeConversationId || options[0]?.id || '';
  const selectedNorm = normId(selectedConvId);
  const enabledSet = useMemo(
    () => new Set<string>(selectedNorm && Array.isArray(grants?.[selectedNorm]) ? grants[selectedNorm] : []),
    [grants, selectedNorm]
  );

  const mcpPlugins = plugins.filter((p) => p.kind === 'plugin' && p.toggleable);
  const builtinGroups = plugins.filter((p) => p.kind === 'builtin' && p.toggleable);
  const otherPlugins = plugins.filter((p) => p.kind === 'plugin' && !p.toggleable);

  const handleApplyCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customDraft.trim();
    if (!trimmed) return;
    setManualConvId(trimmed);
    setCustomDraft('');
  };

  const renderRow = (item: PluginCatalogItem) => {
    const checked = enabledSet.has(item.key);
    const title = language === 'zh-CN' && item.displayNameZh ? item.displayNameZh : item.displayName;
    const desc = language === 'zh-CN' && item.descriptionZh ? item.descriptionZh : item.description;
    return (
      <div key={item.key} className={`rp-perm-row ${checked ? 'rp-perm-row-active' : ''}`}>
        <div className="rp-perm-meta">
          <div className="rp-perm-name-line">
            <span className="rp-perm-name">{title}</span>
            {item.mcpServers.length > 0 && (
              <span className="rp-tool-pill">MCP: {item.mcpServers.join(', ')}</span>
            )}
          </div>
          {desc && <div className="rp-perm-desc">{desc}</div>}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          aria-label={title}
          disabled={!selectedConvId}
          className={`rp-switch ${checked ? 'rp-switch-on' : ''}`}
          onClick={() => selectedConvId && onToggleGrant(selectedConvId, item.key, !checked)}
        >
          <span className="rp-switch-thumb" />
        </button>
      </div>
    );
  };

  return (
    <div className="rp-perm-panel">
      <section className="rp-perm-card">
        <div className="rp-perm-header">
          <div>
            <div className="rp-perm-title">{t.permTitle}</div>
            <div className="rp-help-text">{t.permSubtitle}</div>
          </div>
          {selectedConvId && enabledSet.size > 0 && (
            <div className="rp-perm-header-actions">
              <span className="rp-decision-tag rp-dec-allow">{t.permActiveBadge(enabledSet.size)}</span>
              <button
                type="button"
                className="rp-btn rp-btn-ghost rp-btn-xs"
                onClick={() => onClearGrants(selectedConvId)}
              >
                {t.permClearAll}
              </button>
            </div>
          )}
        </div>

        <div className="rp-field">
          <label className="rp-field-label" htmlFor="rp-perm-conv-select">{t.permConvLabel}</label>
          {options.length > 0 ? (
            <select
              id="rp-perm-conv-select"
              className="rp-select"
              value={selectedConvId}
              onChange={(e) => setManualConvId(e.target.value)}
            >
              {options.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.title} ({opt.id.slice(0, 8)})
                </option>
              ))}
            </select>
          ) : (
            <div className="rp-help-text">{t.permNoConv}</div>
          )}

          {options.length === 0 && (
            <form className="rp-actions-inline" onSubmit={handleApplyCustom}>
              <input
                type="text"
                className="rp-input"
                placeholder={t.permCustomConvPlaceholder}
                value={customDraft}
                onChange={(e) => setCustomDraft(e.target.value)}
              />
              <button type="submit" className="rp-btn rp-btn-secondary rp-btn-xs">
                {t.permApplyConv}
              </button>
            </form>
          )}
        </div>
      </section>

      {mcpPlugins.length > 0 && (
        <section className="rp-perm-card">
          <div className="rp-section-header">
            <span>{t.permSectionPlugins}</span>
          </div>
          <div className="rp-perm-list">{mcpPlugins.map(renderRow)}</div>
        </section>
      )}

      {builtinGroups.length > 0 && (
        <section className="rp-perm-card">
          <div className="rp-section-header">
            <span>{t.permSectionBuiltins}</span>
          </div>
          <div className="rp-perm-list">{builtinGroups.map(renderRow)}</div>
        </section>
      )}

      {otherPlugins.length > 0 && (
        <section className="rp-perm-other">
          <div className="rp-section-header">
            <span>{t.permSectionOther}</span>
          </div>
          <div className="rp-help-text">{t.permOtherNote}</div>
          <div className="rp-perm-other-chips">
            {otherPlugins.map((p) => (
              <span key={p.key} className="rp-tool-pill">
                {p.displayName}
              </span>
            ))}
          </div>
        </section>
      )}

      <div className="rp-health-box">
        <div className="rp-guardrail-note">{t.permSafetyNote}</div>
      </div>
    </div>
  );
};
