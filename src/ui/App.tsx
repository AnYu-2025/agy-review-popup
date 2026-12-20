import React, { useEffect, useState } from 'react';
import { STRINGS } from '../shared/i18n';
import type { DecisionAction, HubStatePayload, PluginSettings } from '../shared/types';
import {
  clearHistory,
  clearSessionRules,
  fetchState,
  sendDecision,
  simulateReview,
  subscribeState,
  updateSettings,
} from './api';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ReviewCard } from './components/ReviewCard';
import { SettingsPanel } from './components/SettingsPanel';

type TabKey = 'pending' | 'history' | 'settings';

export interface AppProps {
  initialState?: HubStatePayload | null;
  disableNetwork?: boolean;
  onDecisionOverride?: (id: string, action: DecisionAction, reason?: string) => void;
}

export const App: React.FC<AppProps> = ({
  initialState = null,
  disableNetwork = false,
  onDecisionOverride,
}) => {
  const [state, setState] = useState<HubStatePayload | null>(initialState);
  const [connected, setConnected] = useState<boolean>(Boolean(initialState));
  const [tab, setTab] = useState<TabKey>('pending');

  useEffect(() => {
    if (disableNetwork) return;
    fetchState()
      .then((data) => {
        setState(data);
        setConnected(true);
      })
      .catch(() => setConnected(false));
    return subscribeState(
      (data) => setState(data),
      (isUp) => setConnected(isUp)
    );
  }, [disableNetwork]);

  const lang = state?.settings.language || 'zh-CN';
  const t = STRINGS[lang];
  const pending = state?.queue.pending || [];
  const history = state?.queue.history || [];
  const rules = state?.queue.sessionRules || [];

  const handleDecide = async (id: string, action: DecisionAction, reason = '') => {
    if (onDecisionOverride) {
      onDecisionOverride(id, action, reason);
      return;
    }
    await sendDecision(id, action, reason);
  };

  const handlePatch = async (patch: Partial<PluginSettings>) => {
    const res = await updateSettings(patch);
    setState((prev) => (prev ? { ...prev, settings: res.settings } : prev));
  };

  const overlayBadge = () => {
    const o = state?.overlay;
    if (!o) return t.overlayPaneOnly;
    if (o.state === 'mounted') return t.overlayMounted(o.windows);
    if (o.state === 'disabled') return t.overlayDisabled;
    return t.overlayPaneOnly;
  };

  return (
    <div className="rp-app" data-agi18n-ignore="true">
      <header className="rp-header">
        <div>
          <h1 className="rp-title">{t.appTitle}</h1>
          <div className="rp-subtitle">{t.subtitle}</div>
        </div>
        <div className="rp-header-right">
          <span className={`rp-dot ${connected ? 'rp-dot-ok' : 'rp-dot-warn'}`} />
          <span className="rp-status-text">{connected ? t.statusConnected : t.statusReconnecting}</span>
        </div>
      </header>

      <div className="rp-subbar">
        <span className="rp-pill">{overlayBadge()}</span>
        {state && (
          <button
            type="button"
            className="rp-btn rp-btn-ghost rp-btn-xs"
            onClick={() => handlePatch({ enabled: !state.settings.enabled })}
          >
            {state.settings.enabled ? t.pauseBtn : t.resumeBtn}
          </button>
        )}
      </div>

      {state && !state.settings.enabled && (
        <div className="rp-paused-banner">{t.pausedBanner}</div>
      )}

      <nav className="rp-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'pending'}
          className={`rp-tab ${tab === 'pending' ? 'rp-tab-active' : ''}`}
          onClick={() => setTab('pending')}
        >
          {t.tabPending}
          {pending.length > 0 && <span className="rp-count-badge">{pending.length}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'history'}
          className={`rp-tab ${tab === 'history' ? 'rp-tab-active' : ''}`}
          onClick={() => setTab('history')}
        >
          {t.tabHistory}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'settings'}
          className={`rp-tab ${tab === 'settings' ? 'rp-tab-active' : ''}`}
          onClick={() => setTab('settings')}
        >
          {t.tabSettings}
        </button>
      </nav>

      <main className="rp-main">
        <ErrorBoundary language={lang}>
          {tab === 'pending' && (
            <div className="rp-list">
              {pending.length === 0 ? (
                <div className="rp-empty">
                  <div className="rp-empty-title">{t.emptyPendingTitle}</div>
                  <p className="rp-empty-desc">{t.emptyPendingDesc}</p>
                  {!disableNetwork && (
                    <div className="rp-demo-actions">
                      <button
                        type="button"
                        className="rp-btn rp-btn-secondary"
                        onClick={() => simulateReview('medium')}
                      >
                        {t.simulateNormal}
                      </button>
                      <button
                        type="button"
                        className="rp-btn rp-btn-danger"
                        onClick={() => simulateReview('critical')}
                      >
                        {t.simulateCritical}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                pending.map((item) => (
                  <ErrorBoundary key={item.id} language={lang}>
                    <ReviewCard item={item} language={lang} onDecide={handleDecide} />
                  </ErrorBoundary>
                ))
              )}
            </div>
          )}

          {tab === 'history' && (
            <div className="rp-list">
              {history.length > 0 && !disableNetwork && (
                <div className="rp-section-header">
                  <span>{history.length}</span>
                  <button type="button" className="rp-btn rp-btn-ghost rp-btn-xs" onClick={() => clearHistory()}>
                    {t.clearHistory}
                  </button>
                </div>
              )}
              {history.length === 0 ? (
                <div className="rp-empty-desc">{t.emptyHistory}</div>
              ) : (
                history.map((h) => (
                  <div key={`${h.id}-${h.resolvedAt}`} className="rp-history-item">
                    <div className="rp-card-header">
                      <span className="rp-chat-badge">{h.conversationTitle}</span>
                      <span className={`rp-decision-tag rp-dec-${h.decision}`}>{h.decision.toUpperCase()}</span>
                    </div>
                    <div className="rp-history-summary">
                      <strong>{h.toolName}</strong> · {h.summary}
                    </div>
                    {h.reason && <div className="rp-help-text">{h.reason}</div>}
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'settings' && state && (
            <SettingsPanel
              settings={state.settings}
              overlay={state.overlay}
              sessionRules={rules}
              onPatch={handlePatch}
              onClearRules={(cid) => clearSessionRules(cid)}
            />
          )}
        </ErrorBoundary>
      </main>
    </div>
  );
};
