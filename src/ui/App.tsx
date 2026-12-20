import React, { useEffect, useState } from 'react';
import { STRINGS } from '../shared/i18n';
import { isValidHubState, type HubStatePayload, type PluginSettings } from '../shared/types';
import {
  clearHistory,
  clearReturnPill,
  dismissAlert,
  fetchState,
  jumpToConversation,
  returnToOriginConversation,
  simulateAlert,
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
  onJumpOverride?: (conversationId: string) => void;
  onDismissOverride?: (id: string) => void;
  onReturnOverride?: () => void;
}

export const App: React.FC<AppProps> = ({
  initialState = null,
  disableNetwork = false,
  onJumpOverride,
  onDismissOverride,
  onReturnOverride,
}) => {
  const [state, setState] = useState<HubStatePayload | null>(
    isValidHubState(initialState) ? initialState : null
  );
  const [connected, setConnected] = useState<boolean>(isValidHubState(initialState));
  const [tab, setTab] = useState<TabKey>('pending');
  const [jumpNotice, setJumpNotice] = useState<string>('');

  useEffect(() => {
    if (disableNetwork) return;
    fetchState()
      .then((data) => {
        if (isValidHubState(data)) {
          setState(data);
          setConnected(true);
        }
      })
      .catch(() => setConnected(false));
    return subscribeState(
      (data) => {
        if (isValidHubState(data)) setState(data);
      },
      (isUp) => setConnected(isUp)
    );
  }, [disableNetwork]);

  const lang = state?.settings?.language || 'zh-CN';
  const t = STRINGS[lang] || STRINGS['zh-CN'];
  const alerts = state?.queue?.alerts || [];
  const history = state?.queue?.history || [];
  const returnTarget = state?.queue?.returnTarget || null;

  const handleJump = async (conversationId: string) => {
    setJumpNotice('');
    if (onJumpOverride) {
      onJumpOverride(conversationId);
      return;
    }
    const res = await jumpToConversation(conversationId);
    if (!res.navigated) {
      setJumpNotice(t.paneOnlyJumpHint);
    }
  };

  const handleDismiss = async (id: string) => {
    if (onDismissOverride) {
      onDismissOverride(id);
      return;
    }
    await dismissAlert(id);
  };

  const handleReturn = async () => {
    if (onReturnOverride) {
      onReturnOverride();
      return;
    }
    await returnToOriginConversation();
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

      {returnTarget && (
        <div className={`rp-return-banner ${returnTarget.completed ? 'rp-return-banner-ready' : ''}`}>
          <button
            type="button"
            className="rp-return-banner-btn"
            onClick={handleReturn}
          >
            {returnTarget.completed
              ? t.returnReady(returnTarget.conversationTitle)
              : t.returnPending(returnTarget.conversationTitle)}
          </button>
          {!disableNetwork && (
            <button
              type="button"
              className="rp-btn rp-btn-ghost rp-btn-xs"
              onClick={() => clearReturnPill()}
            >
              ×
            </button>
          )}
        </div>
      )}

      {jumpNotice && <div className="rp-paused-banner">{jumpNotice}</div>}

      <nav className="rp-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'pending'}
          className={`rp-tab ${tab === 'pending' ? 'rp-tab-active' : ''}`}
          onClick={() => setTab('pending')}
        >
          {t.tabPending}
          {alerts.length > 0 && <span className="rp-count-badge">{alerts.length}</span>}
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
        <ErrorBoundary language={lang} resetKey={state?.serverTime || 0}>
          {tab === 'pending' && (
            <div className="rp-list">
              {alerts.length > 1 && (
                <div className="rp-section-header">
                  <span>{alerts.length}</span>
                  <button
                    type="button"
                    className="rp-btn rp-btn-ghost rp-btn-xs"
                    onClick={() => handleDismiss('*')}
                  >
                    {t.dismissAll}
                  </button>
                </div>
              )}

              {alerts.length === 0 ? (
                <div className="rp-empty">
                  <div className="rp-empty-title">{t.emptyPendingTitle}</div>
                  <p className="rp-empty-desc">{t.emptyPendingDesc}</p>
                  {!disableNetwork && (
                    <div className="rp-demo-actions">
                      <button
                        type="button"
                        className="rp-btn rp-btn-secondary"
                        onClick={() => simulateAlert('high')}
                      >
                        {t.simulateNormal}
                      </button>
                      <button
                        type="button"
                        className="rp-btn rp-btn-danger"
                        onClick={() => simulateAlert('critical')}
                      >
                        {t.simulateCritical}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                alerts.map((item) => (
                  <ErrorBoundary key={item.id} language={lang}>
                    <ReviewCard
                      item={item}
                      language={lang}
                      onJump={handleJump}
                      onDismiss={handleDismiss}
                    />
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
                      <span className="rp-decision-tag rp-dec-ask">
                        {t.resolutionLabel[h.resolution] || h.resolution}
                      </span>
                    </div>
                    <div className="rp-history-summary">
                      <strong>{h.toolName}</strong> · {h.summary}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'settings' && state && (
            <SettingsPanel
              settings={state.settings}
              overlay={state.overlay}
              onPatch={handlePatch}
            />
          )}
        </ErrorBoundary>
      </main>
    </div>
  );
};
