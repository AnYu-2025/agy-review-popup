import type { DecisionAction, HubStatePayload, PluginSettings } from '../shared/types';

function readUiToken(): string {
  try {
    return new URLSearchParams(window.location.search).get('token') || '';
  } catch {
    return '';
  }
}

function withToken(path: string): string {
  const token = readUiToken();
  if (!token) return path;
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}token=${encodeURIComponent(token)}`;
}

async function apiPost<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const token = readUiToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['x-sidecar-token'] = token;
  const res = await fetch(withToken(path), {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export async function fetchState(): Promise<HubStatePayload> {
  const res = await fetch(withToken('/api/state'));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<HubStatePayload>;
}

export function subscribeState(
  onState: (state: HubStatePayload) => void,
  onConnection: (connected: boolean) => void
): () => void {
  let closed = false;
  let es: EventSource | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let retryDelay = 1000;

  const connect = () => {
    if (closed) return;
    es = new EventSource(withToken('/api/events'));
    es.addEventListener('state', (evt) => {
      onConnection(true);
      retryDelay = 1000;
      try {
        onState(JSON.parse((evt as MessageEvent).data) as HubStatePayload);
      } catch {
        // Ignore malformed SSE event safely.
      }
    });
    es.onerror = () => {
      onConnection(false);
      es?.close();
      if (!closed) {
        retryTimer = setTimeout(connect, retryDelay);
        retryDelay = Math.min(8000, retryDelay * 1.5);
      }
    };
  };

  connect();
  return () => {
    closed = true;
    if (retryTimer) clearTimeout(retryTimer);
    es?.close();
  };
}

export function sendDecision(id: string, action: DecisionAction, reason = '') {
  return apiPost<{ ok: boolean }>('/api/decide', { id, action, reason });
}

export function updateSettings(patch: Partial<PluginSettings>) {
  return apiPost<{ ok: boolean; settings: PluginSettings }>('/api/settings', patch as Record<string, unknown>);
}

export function clearSessionRules(conversationId = '') {
  return apiPost<{ ok: boolean; removed: number }>('/api/rules/clear', { conversationId });
}

export function clearHistory() {
  return apiPost<{ ok: boolean }>('/api/history/clear', {});
}

export function simulateReview(risk: 'medium' | 'critical') {
  return apiPost<{ ok: boolean }>('/api/simulate', { risk });
}
