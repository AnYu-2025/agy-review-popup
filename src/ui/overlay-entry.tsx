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

function parseActiveConversationFromUrl(): string {
  try {
    const match = window.location.pathname.match(/\/c\/([a-zA-Z0-9-]+)/);
    return match ? match[1] : '';
  } catch {
    return '';
  }
}

function navigateToConversation(conversationId: string) {
  const cid = String(conversationId || '').trim();
  if (!cid || !/^[a-zA-Z0-9_-]+$/.test(cid)) return;
  if (parseActiveConversationFromUrl() === cid) return;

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
    if (parseActiveConversationFromUrl() !== cid) {
      window.location.assign(targetPath);
    }
  }, 180);
}

const OverlayApp: React.FC<{ subscribe: (cb: (s: HubStatePayload) => void) => () => void }> = ({ subscribe }) => {
  const [state, setState] = useState<HubStatePayload | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => subscribe((next) => setState(next)), [subscribe]);

  if (!isValidHubState(state)) return null;
  if (!state.settings.enabled || !state.settings.floatingOverlay) return null;

  const alerts = state.queue.alerts;
  const returnTarget = state.queue.returnTarget;
  if (alerts.length === 0 && !returnTarget) return null;

  const lang = state.settings.language || 'zh-CN';
  const t = STRINGS[lang] || STRINGS['zh-CN'];
  const corner = state.settings.overlayPosition?.corner || 'top-right';
  const offsetX = state.settings.overlayPosition?.offsetX ?? 20;
  const offsetY = state.settings.overlayPosition?.offsetY ?? 56;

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
      <div className="rp-overlay-shell">
        {returnTarget && (
          <div className={`rp-return-pill ${returnTarget.completed ? 'rp-return-pill-ready' : ''}`}>
            <button type="button" className="rp-return-pill-main" onClick={onReturn}>
              {returnTarget.completed
                ? t.returnReady(returnTarget.conversationTitle)
                : t.returnPending(returnTarget.conversationTitle)}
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

        {alerts.length > 0 && (
          collapsed ? (
            <button type="button" className="rp-overlay-pill-btn" onClick={() => setCollapsed(false)}>
              🔔 {t.overlayBadge(alerts.length)}
            </button>
          ) : (
            <>
              <div className="rp-overlay-bar">
                <span>🔔 {t.overlayBadge(alerts.length)}</span>
                <button
                  type="button"
                  className="rp-btn rp-btn-ghost rp-btn-xs"
                  style={{ color: '#cbd5e1' }}
                  onClick={() => setCollapsed(true)}
                >
                  {t.collapse}
                </button>
              </div>
              {alerts.map((item) => (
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
  host.style.zIndex = '2147483000';
  document.documentElement.appendChild(host);

  const shadow = host.attachShadow({ mode: 'closed' });
  const styleEl = document.createElement('style');
  styleEl.textContent = window.__AGY_REVIEW_POPUP_CSS__ || '';
  shadow.appendChild(styleEl);

  const mountNode = document.createElement('div');
  mountNode.setAttribute('data-agi18n-ignore', 'true');
  shadow.appendChild(mountNode);

  let latestState: HubStatePayload | null = null;
  const listeners = new Set<(s: HubStatePayload) => void>();
  const subscribe = (cb: (s: HubStatePayload) => void) => {
    listeners.add(cb);
    if (latestState) cb(latestState);
    return () => { listeners.delete(cb); };
  };

  let root: Root | null = createRoot(mountNode);
  root.render(
    <ErrorBoundary silentOnError>
      <OverlayApp subscribe={subscribe} />
    </ErrorBoundary>
  );

  // Report active conversation ID on SPA route change + periodic 20s heartbeat.
  let lastConv = '';
  let lastHeartbeatAt = 0;
  const reportActive = () => {
    const cid = parseActiveConversationFromUrl();
    const now = Date.now();
    if (cid !== lastConv || (cid && now - lastHeartbeatAt >= 20_000)) {
      lastConv = cid;
      lastHeartbeatAt = now;
      sendToSidecar({ type: 'active_conversation', conversationId: cid });
    }
  };
  reportActive();
  const routeTimer = window.setInterval(reportActive, 800);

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
      try { root?.unmount(); } catch {}
      root = null;
      host.remove();
      delete window.__AGY_REVIEW_POPUP__;
    },
  };

  sendToSidecar({ type: 'ready' });
}

mountOverlay();
