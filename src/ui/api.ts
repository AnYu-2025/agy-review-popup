import { isValidHubState, type HubStatePayload, type PluginSettings } from '../shared/types';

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
  const data = await res.json();
  if (!isValidHubState(data)) throw new Error('Invalid state payload');
  return data;
}

export function subscribeState(
  onState: (state: HubStatePayload) => void,
  onConnection: (connected: boolean) => void
): () => void {
  let closed = false;
  let es: EventSource | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let retryDelay = 1500;
  let sseHealthy = false;

  const startPollingFallback = () => {
    if (pollTimer || closed) return;
    pollTimer = setInterval(() => {
      if (closed || sseHealthy) return;
      fetchState()
        .then((data) => {
          onConnection(true);
          onState(data);
        })
        .catch(() => onConnection(false));
    }, 1500);
  };

  const connect = () => {
    if (closed) return;
    try {
      es = new EventSource(withToken('/api/events'));
    } catch {
      startPollingFallback();
      return;
    }
    es.addEventListener('state', (evt) => {
      sseHealthy = true;
      onConnection(true);
      retryDelay = 1500;
      try {
        const parsed = JSON.parse((evt as MessageEvent).data);
        if (isValidHubState(parsed)) onState(parsed);
      } catch {
        // Ignore malformed SSE payloads safely.
      }
    });
    es.onerror = () => {
      sseHealthy = false;
      es?.close();
      startPollingFallback();
      if (!closed) {
        retryTimer = setTimeout(connect, retryDelay);
        retryDelay = Math.min(10000, retryDelay * 1.5);
      }
    };
  };

  connect();
  return () => {
    closed = true;
    if (retryTimer) clearTimeout(retryTimer);
    if (pollTimer) clearInterval(pollTimer);
    es?.close();
  };
}

export function jumpToConversation(conversationId: string, fromConversationId = '') {
  return apiPost<{ ok: boolean; navigated: boolean }>('/api/jump', { conversationId, fromConversationId });
}

export function returnToOriginConversation() {
  return apiPost<{ ok: boolean; navigated: boolean }>('/api/return', {});
}

export function clearReturnPill() {
  return apiPost<{ ok: boolean }>('/api/return/clear', {});
}

export function dismissAlert(id: string) {
  return apiPost<{ ok: boolean }>('/api/dismiss', { id });
}

export function updateSettings(patch: Partial<PluginSettings>) {
  return apiPost<{ ok: boolean; settings: PluginSettings }>('/api/settings', patch as Record<string, unknown>);
}

export function clearHistory() {
  return apiPost<{ ok: boolean }>('/api/history/clear', {});
}

export function simulateAlert(risk: 'high' | 'critical') {
  return apiPost<{ ok: boolean }>('/api/simulate', { risk });
}

export function setPluginGrant(conversationId: string, pluginKey: string, enabled: boolean) {
  return apiPost<{ ok: boolean; grants: Record<string, string[]> }>('/api/grants', {
    conversationId,
    pluginKey,
    enabled,
  });
}

export function clearPluginGrants(conversationId: string) {
  return apiPost<{ ok: boolean; grants: Record<string, string[]> }>('/api/grants/clear', {
    conversationId,
  });
}

export function openPermissionsPage() {
  return apiPost<{ ok: boolean }>('/api/open-page', {});
}
