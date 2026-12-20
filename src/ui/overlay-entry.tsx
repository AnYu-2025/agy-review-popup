import React, { useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { STRINGS } from '../shared/i18n';
import type { DecisionAction, HubStatePayload } from '../shared/types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ReviewCard } from './components/ReviewCard';
import './styles.css';

declare global {
  interface Window {
    __agyReviewPopupSend?: (payload: string) => void;
    __AGY_REVIEW_POPUP_CSS__?: string;
    __AGY_REVIEW_POPUP__?: {
      receive: (msg: { type: string; payload?: HubStatePayload }) => void;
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

const OverlayApp: React.FC<{ subscribe: (cb: (s: HubStatePayload) => void) => () => void }> = ({ subscribe }) => {
  const [state, setState] = useState<HubStatePayload | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => subscribe((next) => setState(next)), [subscribe]);

  const pending = state?.queue.pending || [];
  if (!state || !state.settings.enabled || !state.settings.floatingOverlay || pending.length === 0) {
    return null;
  }

  const lang = state.settings.language || 'zh-CN';
  const t = STRINGS[lang];
  const { corner, offsetX, offsetY } = state.settings.overlayPosition;
  const posStyle: React.CSSProperties = {
    ...(corner.startsWith('top') ? { top: `${offsetY}px` } : { bottom: `${offsetY}px` }),
    ...(corner.endsWith('right') ? { right: `${offsetX}px` } : { left: `${offsetX}px` }),
  };

  const onDecide = (id: string, action: DecisionAction, reason = '') => {
    sendToSidecar({ type: 'decide', id, action, reason });
  };

  return (
    <div className="rp-overlay-anchor" style={posStyle} data-agi18n-ignore="true">
      {collapsed ? (
        <button type="button" className="rp-overlay-pill-btn" onClick={() => setCollapsed(false)}>
          🔔 {t.overlayBadge(pending.length)}
        </button>
      ) : (
        <div className="rp-overlay-shell">
          <div className="rp-overlay-bar">
            <span>🔔 {t.overlayBadge(pending.length)}</span>
            <button
              type="button"
              className="rp-btn rp-btn-ghost rp-btn-xs"
              style={{ color: '#cbd5e1' }}
              onClick={() => setCollapsed(true)}
            >
              {t.collapse}
            </button>
          </div>
          {pending.map((item) => (
            <ErrorBoundary key={item.id} language={lang}>
              <ReviewCard item={item} language={lang} compact onDecide={onDecide} />
            </ErrorBoundary>
          ))}
        </div>
      )}
    </div>
  );
};

function mountOverlay() {
  // Cleanly dispose previous instance on remount (zero duplicate hosts).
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
    <ErrorBoundary>
      <OverlayApp subscribe={subscribe} />
    </ErrorBoundary>
  );

  // Report active conversation ID on SPA route change + periodic 20s heartbeat
  // so long-lived stays in the same chat never expire the same-conversation filter.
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
  const routeTimer = window.setInterval(reportActive, 1000);

  window.__AGY_REVIEW_POPUP__ = {
    receive(msg) {
      if (msg?.type === 'state' && msg.payload) {
        latestState = msg.payload;
        for (const cb of listeners) cb(msg.payload);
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
