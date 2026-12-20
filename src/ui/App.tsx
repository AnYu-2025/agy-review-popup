import React, { useEffect, useState } from 'react';
import { STRINGS } from '../shared/i18n';
import { isValidHubState, type HubStatePayload, type PluginSettings } from '../shared/types';
import {
  clearHistory,
  clearPluginGrants,
  clearReturnPill,
  dismissAlert,
  fetchState,
  jumpToConversation,
  returnToOriginConversation,
  setPluginGrant,
  simulateAlert,
  subscribeState,
  updateSettings,
} from './api';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PermissionsPanel } from './components/PermissionsPanel';
import { ReviewCard } from './components/ReviewCard';
import { SettingsPanel } from './components/SettingsPanel';

type TabKey = 'permissions' | 'pending' | 'history' | 'settings';

export interface AppProps {
  initialState?: HubStatePayload | null;
  initialTab?: TabKey;
  disableNetwork?: boolean;
  onJumpOverride?: (conversationId: string) => void;
  onDismissOverride?: (id: string) => void;
  onReturnOverride?: () => void;
  onToggleGrantOverride?: (conversationId: string, pluginKey: string, enabled: boolean) => void;
  onClearGrantsOverride?: (conversationId: string) => void;
}

function resolveDefaultTab(initialTab: TabKey | undefined, initialState: HubStatePayload | null): TabKey {
  if (initialTab) return initialTab;
  try {
    const q = new URLSearchParams(window.location.search).get('tab');
    if (q === 'permissions' || q === 'pending' || q === 'history' || q === 'settings') return q;
  } catch {
    // Ignore invalid URL context.
  }
  if (isValidHubState(initialState) && initialState.queue.alerts.length > 0) return 'pending';
  return 'permissions';
}

export const App: React.FC<AppProps> = ({
  initialState = null,
  initialTab,
  disableNetwork = false,
  onJumpOverride,
  onDismissOverride,
  onReturnOverride,
  onToggleGrantOverride,
  onClearGrantsOverride,
}) => {
  const [state, setState] = useState<HubStatePayload | null>(
    isValidHubState(initialState) ? initialState : null
  );
  const [connected, setConnected] = useState<boolean>(isValidHubState(initialState));
  const [tab, setTab] = useState<TabKey>(() => resolveDefaultTab(initialTab, initialState));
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
  const plugins = state?.plugins || [];
  const grants = state?.queue?.grants || {};
  const conversations = state?.queue?.conversations || [];

  const handleToggleGrant = async (conversationId: string, pluginKey: string, enabled: boolean) => {
    if (onToggleGrantOverride) {
      onToggleGrantOverride(conversationId, pluginKey, enabled);
      return;
    }
    const res = await setPluginGrant(conversationId, pluginKey, enabled);
    if (res.ok) {
      setState((prev) =>
        prev ? { ...prev, queue: { ...prev.queue, grants: res.grants } } : prev
      );
    }
  };

  const handleClearGrants = async (conversationId: string) => {
    if (onClearGrantsOverride) {
      onClearGrantsOverride(conversationId);
      return;
    }
    const res = await clearPluginGrants(conversationId);
    if (res.ok) {
      setState((prev) =>
        prev ? { ...prev, queue: { ...prev.queue, grants: res.grants } } : prev
      );
    }
  };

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
          aria-selected={tab === 'permissions'}
          className={`rp-tab ${tab === 'permissions' ? 'rp-tab-active' : ''}`}
          onClick={() => setTab('permissions')}
        >
          {t.tabPermissions}
        </button>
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
          {tab === 'permissions' && (
            <PermissionsPanel
              language={lang}
              activeConversationId={state?.queue?.activeConversationId || ''}
              conversations={conversations}
              plugins={plugins}
              grants={grants}
              onToggleGrant={handleToggleGrant}
              onClearGrants={handleClearGrants}
            />
          )}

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
                      <span className={`rp-decision-tag ${h.resolution === 'auto_allowed' ? 'rp-dec-allow' : 'rp-dec-ask'}`}>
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
