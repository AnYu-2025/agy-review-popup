import React, { useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { STRINGS } from '../shared/i18n';
import { isValidHubState, type HubStatePayload } from '../shared/types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ReviewCard } from './components/ReviewCard';
import './styles.css';

declare global {
  interface Window {
    __agyReviewPopupSend?: (payload: string) => void;
    __AGY_REVIEW_POPUP_CSS__?: string;
    __AGY_REVIEW_POPUP__?: {
      receive: (msg: { type: string; payload?: unknown; conversationId?: string }) => void;
      dispose: () => void;
    };
  }
}

function sendToSidecar(msg: Record<string, unknown>) {
  try {
    window.__agyReviewPopupSend?.(JSON.stringify(msg));
  } catch {
    // Binding might be tearing down.
  }
}

function normalizeConvId(value: string | undefined | null): string {
  return String(value || '').trim().toLowerCase();
}

export function parseActiveConversationFromUrl(): string {
  try {
    const pathMatch = window.location.pathname.match(/\/c\/([a-zA-Z0-9_-]+)/);
    if (pathMatch && pathMatch[1]) return pathMatch[1];
    const queryId = new URLSearchParams(window.location.search).get('conversationId');
    return queryId ? queryId.trim() : '';
  } catch {
    return '';
  }
}

function navigateToConversation(conversationId: string) {
  const cid = String(conversationId || '').trim();
  if (!cid || !/^[a-zA-Z0-9_-]+$/.test(cid) || cid.startsWith('demo-')) return;
  if (normalizeConvId(parseActiveConversationFromUrl()) === normalizeConvId(cid)) return;

  const targetPath = `/c/${encodeURIComponent(cid)}`;

  // Step 1: Prefer clicking an existing native Antigravity sidebar link for instant zero-reload SPA routing.
  try {
    const links = document.querySelectorAll('a[href]');
    for (const el of links) {
      const href = el.getAttribute('href') || '';
      if (href === targetPath || href.endsWith(targetPath)) {
        (el as HTMLElement).click();
        break;
      }
    }
  } catch {
    // Ignore DOM query errors and fall through to fallback check.
  }

  // Step 2: If SPA didn't switch within 180ms (e.g., sidebar collapsed or chat not rendered),
  // perform clean standard same-origin navigation.
  window.setTimeout(() => {
    if (normalizeConvId(parseActiveConversationFromUrl()) !== normalizeConvId(cid)) {
      window.location.assign(targetPath);
    }
  }, 180);
}

const OverlayApp: React.FC<{
  subscribe: (cb: (s: HubStatePayload) => void) => () => void;
  subscribeRoute: (cb: (cid: string) => void) => () => void;
}> = ({ subscribe, subscribeRoute }) => {
  const [state, setState] = useState<HubStatePayload | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [currentConvId, setCurrentConvId] = useState<string>(() => parseActiveConversationFromUrl());

  useEffect(() => subscribe((next) => setState(next)), [subscribe]);
  useEffect(() => subscribeRoute((cid) => setCurrentConvId((prev) => (prev === cid ? prev : cid))), [subscribeRoute]);

  if (!isValidHubState(state)) return null;
  if (!state.settings.enabled || !state.settings.floatingOverlay) return null;

  const normCurrent = normalizeConvId(currentConvId);

  // Layer 3 hard guard:
  // 1. Exclude alerts currently routed to Windows Desktop Toast (zero double popup).
  // 2. NEVER render a floating popup for the conversation currently open in THIS window.
  // Bottom-right popup only appears when viewing a DIFFERENT working conversation or an idle/home conversation.
  const visibleAlerts = state.queue.alerts.filter((item) => {
    if (item?.deliveryChannel === 'desktop' && !item.simulated) return false;
    const alertCid = normalizeConvId(item?.conversationId);
    if (!alertCid) return false;
    if (normCurrent && alertCid === normCurrent && !item.simulated) return false;
    return true;
  });

  const rawReturn = state.queue.returnTarget;
  const visibleReturn =
    rawReturn && (!normCurrent || normalizeConvId(rawReturn.conversationId) !== normCurrent)
      ? rawReturn
      : null;

  if (visibleAlerts.length === 0 && !visibleReturn) return null;

  const lang = state.settings.language || 'zh-CN';
  const t = STRINGS[lang] || STRINGS['zh-CN'];
  const corner = state.settings.overlayPosition?.corner || 'bottom-right';
  const offsetX = state.settings.overlayPosition?.offsetX ?? 20;
  const offsetY = state.settings.overlayPosition?.offsetY ?? 20;
  const isBottom = corner.startsWith('bottom');

  const posStyle: React.CSSProperties = {
    ...(corner.startsWith('top') ? { top: `${offsetY}px` } : { bottom: `${offsetY}px` }),
    ...(corner.endsWith('right') ? { right: `${offsetX}px` } : { left: `${offsetX}px` }),
  };

  const onJump = (conversationId: string) => {
    const currentId = parseActiveConversationFromUrl();
    sendToSidecar({
      type: 'jump',
      conversationId,
      fromConversationId: currentId,
    });
  };

  const onDismiss = (id: string) => {
    sendToSidecar({ type: 'dismiss', id });
  };

  const onReturn = () => {
    sendToSidecar({ type: 'return' });
  };

  const onClearReturn = () => {
    sendToSidecar({ type: 'clear_return' });
  };

  return (
    <div className="rp-overlay-anchor" style={posStyle} data-agi18n-ignore="true">
      <div className={`rp-overlay-shell ${isBottom ? 'rp-overlay-shell-bottom' : ''}`}>
        {visibleReturn && (
          <div className={`rp-return-pill ${visibleReturn.completed ? 'rp-return-pill-ready' : ''}`}>
            <button type="button" className="rp-return-pill-main" onClick={onReturn}>
              {visibleReturn.completed
                ? t.returnReady(visibleReturn.conversationTitle)
                : t.returnPending(visibleReturn.conversationTitle)}
            </button>
            <button
              type="button"
              className="rp-return-pill-close"
              aria-label="Close"
              onClick={onClearReturn}
            >
              ×
            </button>
          </div>
        )}

        {visibleAlerts.length > 0 && (
          collapsed ? (
            <button type="button" className="rp-overlay-pill-btn" onClick={() => setCollapsed(false)}>
              🔔 {t.overlayBadge(visibleAlerts.length)}
            </button>
          ) : (
            <>
              <div className="rp-overlay-bar">
                <span>🔔 {t.overlayBadge(visibleAlerts.length)}</span>
                <div className="rp-overlay-bar-actions">
                  <button
                    type="button"
                    className="rp-btn rp-btn-xs rp-overlay-bar-collapse"
                    title={t.overlayOpenPermissions}
                    aria-label={t.overlayOpenPermissions}
                    onClick={() => sendToSidecar({ type: 'open_page' })}
                  >
                    ⚙
                  </button>
                  <button
                    type="button"
                    className="rp-btn rp-btn-xs rp-overlay-bar-collapse"
                    onClick={() => setCollapsed(true)}
                  >
                    {t.collapse}
                  </button>
                </div>
              </div>
              {visibleAlerts.map((item) => (
                <ErrorBoundary key={item.id} language={lang} silentOnError>
                  <ReviewCard
                    item={item}
                    language={lang}
                    compact
                    onJump={onJump}
                    onDismiss={onDismiss}
                  />
                </ErrorBoundary>
              ))}
            </>
          )
        )}
      </div>
    </div>
  );
};

function mountOverlay() {
  window.__AGY_REVIEW_POPUP__?.dispose();

  const existing = document.getElementById('agy-review-popup-host');
  if (existing) existing.remove();

  const host = document.createElement('div');
  host.id = 'agy-review-popup-host';
  host.setAttribute('data-agi18n-ignore', 'true');
  host.style.position = 'fixed';
  host.style.inset = '0';
  host.style.pointerEvents = 'none';
  // Above hagemi-pet-host (2147483000) so alert actions stay clickable while pointer-events: none passes idle clicks through.
  host.style.zIndex = '2147483100';
  document.documentElement.appendChild(host);

  const shadow = host.attachShadow({ mode: 'closed' });
  const styleEl = document.createElement('style');
  styleEl.textContent = window.__AGY_REVIEW_POPUP_CSS__ || '';
  shadow.appendChild(styleEl);

  const mountNode = document.createElement('div');
  mountNode.setAttribute('data-agi18n-ignore', 'true');
  shadow.appendChild(mountNode);

  let latestState: HubStatePayload | null = null;
  let currentRoute = parseActiveConversationFromUrl();
  const listeners = new Set<(s: HubStatePayload) => void>();
  const routeListeners = new Set<(cid: string) => void>();
  const subscribe = (cb: (s: HubStatePayload) => void) => {
    listeners.add(cb);
    if (latestState) cb(latestState);
    return () => { listeners.delete(cb); };
  };
  const subscribeRoute = (cb: (cid: string) => void) => {
    routeListeners.add(cb);
    cb(currentRoute);
    return () => { routeListeners.delete(cb); };
  };

  let root: Root | null = createRoot(mountNode);
  root.render(
    <ErrorBoundary silentOnError>
      <OverlayApp subscribe={subscribe} subscribeRoute={subscribeRoute} />
    </ErrorBoundary>
  );

  // Single consolidated watcher: reports active conversation ID + window focus/visibility
  // on DOM events and one lightweight 600ms fallback check (plus 15s heartbeat).
  let lastStateKey: string | null = null;
  let lastHeartbeatAt = 0;
  const reportActive = () => {
    const cid = parseActiveConversationFromUrl();
    if (cid !== currentRoute) {
      currentRoute = cid;
      for (const cb of routeListeners) cb(cid);
    }
    const focused = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
    const visible = document.visibilityState !== 'hidden';
    const stateKey = `${cid}|${focused ? 1 : 0}|${visible ? 1 : 0}`;
    const now = Date.now();
    if (stateKey !== lastStateKey || now - lastHeartbeatAt >= 15_000) {
      lastStateKey = stateKey;
      lastHeartbeatAt = now;
      sendToSidecar({ type: 'active_conversation', conversationId: cid, focused, visible });
    }
  };

  window.addEventListener('focus', reportActive);
  window.addEventListener('blur', reportActive);
  window.addEventListener('popstate', reportActive);
  window.addEventListener('hashchange', reportActive);
  document.addEventListener('visibilitychange', reportActive);
  const routeTimer = window.setInterval(reportActive, 600);

  window.__AGY_REVIEW_POPUP__ = {
    receive(msg) {
      if (msg?.type === 'state' && isValidHubState(msg.payload)) {
        latestState = msg.payload;
        for (const cb of listeners) cb(msg.payload);
      } else if (msg?.type === 'navigate' && typeof msg.conversationId === 'string') {
        navigateToConversation(msg.conversationId);
      }
    },
    dispose() {
      window.clearInterval(routeTimer);
      window.removeEventListener('focus', reportActive);
      window.removeEventListener('blur', reportActive);
      window.removeEventListener('popstate', reportActive);
      window.removeEventListener('hashchange', reportActive);
      document.removeEventListener('visibilitychange', reportActive);
      try { root?.unmount(); } catch {}
      root = null;
      host.remove();
      delete window.__AGY_REVIEW_POPUP__;
    },
  };

  sendToSidecar({ type: 'ready' });
  reportActive();
}

mountOverlay();
