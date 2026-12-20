import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const WORLD_NAME = 'agy-review-popup';
const BINDING_NAME = '__agyReviewPopupSend';
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

export const APP_DOCUMENT = `!!(window.__APP_CONFIG__ && document.querySelector('script[src="/main.js"], script[src^="/main.js?"]'))`;

export function resolveAntigravityProfileDir({ platform = process.platform, env = process.env, home = homedir() } = {}) {
  if (env.AGY_REVIEW_PROFILE_DIR) return env.AGY_REVIEW_PROFILE_DIR;
  if (platform === 'win32') return join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'Antigravity');
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'Antigravity');
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'Antigravity');
}

export function isAntigravityAppTarget(target, port) {
  try {
    const page = new URL(target.url);
    const socket = new URL(target.webSocketDebuggerUrl);
    return (
      target.type === 'page' &&
      ['http:', 'https:'].includes(page.protocol) &&
      LOOPBACK.has(page.hostname) &&
      socket.protocol === 'ws:' &&
      LOOPBACK.has(socket.hostname) &&
      Number(socket.port) === port
    );
  } catch {
    return false;
  }
}

class CdpSession {
  constructor(url, onEvent, onClose) {
    this.url = url;
    this.onEvent = onEvent;
    this.onClose = onClose;
    this.pending = new Map();
    this.nextId = 0;
    this.closed = false;
    this.contextId = null;
    this.mounted = false;
    this.ready = false;
    this.socket = null;
  }

  open(timeoutMs = 4000) {
    return new Promise((resolve, reject) => {
      if (typeof WebSocket !== 'function') {
        reject(new Error('Global WebSocket unavailable'));
        return;
      }
      const ws = new WebSocket(this.url);
      this.socket = ws;
      const timer = setTimeout(() => {
        try { ws.close(); } catch {}
        reject(new Error('CDP WebSocket open timeout'));
      }, timeoutMs);
      ws.addEventListener('open', () => { clearTimeout(timer); resolve(this); }, { once: true });
      ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('CDP WebSocket error')); }, { once: true });
      ws.addEventListener('close', () => this.dispose());
      ws.addEventListener('message', (event) => {
        let msg;
        try { msg = JSON.parse(event.data); } catch { return; }
        if (msg.id) {
          const item = this.pending.get(msg.id);
          if (!item) return;
          this.pending.delete(msg.id);
          clearTimeout(item.timer);
          if (msg.error) item.reject(new Error(`${item.method}: ${msg.error.message}`));
          else item.resolve(msg.result || {});
        } else if (msg.method) {
          this.onEvent(this, msg);
        }
      });
    });
  }

  command(method, params = {}, timeoutMs = 6000) {
    if (this.closed || this.socket?.readyState !== 1) {
      return Promise.reject(new Error('CDP session disconnected'));
    }
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} timed out`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  dispose() {
    if (this.closed) return;
    this.closed = true;
    for (const item of this.pending.values()) {
      clearTimeout(item.timer);
      item.reject(new Error('CDP session disposed'));
    }
    this.pending.clear();
    this.onClose(this);
  }

  close() {
    this.dispose();
    try { this.socket?.close(); } catch {}
  }
}

export class OverlayBridge {
  constructor({
    overlayBundlePath,
    overlayCssPath = '',
    onMessage = () => {},
    onSessionClosed = () => {},
    getStatePayload = () => null,
    log = () => {},
    profileDir = resolveAntigravityProfileDir(),
    intervalMs = 1000,
    idleIntervalMs = 8000,
    paneOnlyIntervalMs = 15000,
    enabled = true,
  }) {
    this.overlayBundlePath = overlayBundlePath;
    this.overlayCssPath = overlayCssPath;
    this.onMessage = onMessage;
    this.onSessionClosed = onSessionClosed;
    this.getStatePayload = getStatePayload;
    this.log = log;
    this.profileDir = profileDir;
    this.fastIntervalMs = intervalMs;
    this.idleIntervalMs = idleIntervalMs;
    this.paneOnlyIntervalMs = paneOnlyIntervalMs;
    this.enabled = enabled;

    this.sessions = new Map();
    this.scriptCache = { key: '', source: '' };
    this.timer = null;
    this.busy = false;
    this.stopped = false;
    this.health = { state: enabled ? 'waiting' : 'disabled', windows: 0, message: '' };
  }

  loadOverlayScript() {
    if (!this.overlayBundlePath || !existsSync(this.overlayBundlePath)) {
      throw new Error('Overlay bundle not found; run npm run build:overlay');
    }
    const jsStat = statSync(this.overlayBundlePath);
    const hasCss = Boolean(this.overlayCssPath && existsSync(this.overlayCssPath));
    const cssMtime = hasCss ? statSync(this.overlayCssPath).mtimeMs : 0;
    const cacheKey = `${jsStat.mtimeMs}:${jsStat.size}:${cssMtime}`;
    if (this.scriptCache.key === cacheKey && this.scriptCache.source) {
      return this.scriptCache.source;
    }
    const js = readFileSync(this.overlayBundlePath, 'utf8');
    const css = hasCss ? readFileSync(this.overlayCssPath, 'utf8') : '';
    const source = `window.__AGY_REVIEW_POPUP_CSS__ = ${JSON.stringify(css)};\n${js}`;
    this.scriptCache = { key: cacheKey, source };
    return source;
  }

  getNextPollDelayMs() {
    if (this.health.state === 'pane_only') return this.paneOnlyIntervalMs;
    if (this.sessions.size > 0) return this.idleIntervalMs;
    return this.fastIntervalMs;
  }

  ensureMounted() {
    if (!this.enabled || this.stopped || this.busy || this.sessions.size > 0) return false;
    this.tick();
    return true;
  }

  setEnabled(flag) {
    const next = Boolean(flag);
    if (this.enabled === next) return;
    this.enabled = next;
    if (!next) {
      this.teardownSessions().catch(() => {});
      this.health = { state: 'disabled', windows: 0, message: '' };
    } else {
      this.health = { state: 'waiting', windows: 0, message: '' };
      this.tick();
    }
  }

  async discoverTargets() {
    let text;
    try {
      text = await readFile(join(this.profileDir, 'DevToolsActivePort'), 'utf8');
    } catch (err) {
      if (err?.code === 'ENOENT') {
        const e = new Error('DevToolsActivePort absent; using Sidecar pane mode');
        e.code = 'NO_PORT';
        throw e;
      }
      throw err;
    }
    const port = Number(text.split(/\r?\n/)[0].trim());
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('Invalid DevToolsActivePort');
    }
    const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) throw new Error(`DevTools list HTTP ${res.status}`);
    const list = await res.json();
    return Array.isArray(list) ? list.filter((t) => isAntigravityAppTarget(t, port)) : [];
  }

  async attach(target) {
    const session = new CdpSession(
      target.webSocketDebuggerUrl,
      (s, msg) => this.handleEvent(s, msg),
      (s) => {
        if (this.sessions.get(s.url) === s) this.sessions.delete(s.url);
        this.onSessionClosed(s);
      }
    );
    await session.open();
    const check = await session.command('Runtime.evaluate', { expression: APP_DOCUMENT, returnByValue: true });
    if (check?.result?.value !== true) {
      session.close();
      return null;
    }
    await session.command('Page.enable');
    await session.command('Runtime.enable');
    if (!this.enabled || this.stopped) {
      session.close();
      return null;
    }
    await this.mount(session);
    return session;
  }

  async mount(session) {
    const tree = await session.command('Page.getFrameTree');
    const frameId = tree?.frameTree?.frame?.id;
    if (!frameId) throw new Error('No main frame found');
    session.ready = false;
    // Register binding BEFORE creating/evaluating the isolated world so initial messages never drop.
    await session.command('Runtime.addBinding', { name: BINDING_NAME, executionContextName: WORLD_NAME });
    const world = await session.command('Page.createIsolatedWorld', {
      frameId,
      worldName: WORLD_NAME,
      grantUniveralAccess: false,
    });
    session.contextId = world.executionContextId;
    const source = this.loadOverlayScript();
    const evalRes = await session.command(
      'Runtime.evaluate',
      { expression: source, contextId: session.contextId, awaitPromise: false },
      12000
    );
    if (evalRes?.exceptionDetails) {
      throw new Error(`Overlay mount exception: ${evalRes.exceptionDetails.text}`);
    }
    session.mounted = true;
    session.ready = true;
    const payload = this.getStatePayload();
    if (payload) this.post(session, { type: 'state', payload });
  }

  handleEvent(session, { method, params }) {
    if (method === 'Runtime.bindingCalled' && params?.name === BINDING_NAME) {
      if (params.executionContextId !== session.contextId || typeof params.payload !== 'string' || params.payload.length > 65536) {
        return;
      }
      try {
        const parsed = JSON.parse(params.payload);
        if (parsed?.type === 'ready') {
          session.ready = true;
          const payload = this.getStatePayload();
          if (payload) this.post(session, { type: 'state', payload });
        }
        this.onMessage(parsed, session);
      } catch {
        // Ignore malformed payloads.
      }
    } else if (
      (method === 'Runtime.executionContextDestroyed' && params?.executionContextId === session.contextId) ||
      method === 'Runtime.executionContextsCleared' ||
      (method === 'Page.frameNavigated' && !params?.frame?.parentId)
    ) {
      session.contextId = null;
      session.mounted = false;
      session.ready = false;
      // Fast remount after full-page fallback navigation so return pill reappears quickly.
      if (!this.stopped && this.enabled) {
        setTimeout(() => this.tick(), 350).unref?.();
      }
    }
  }

  post(session, message) {
    if (!session?.contextId || session.closed) return;
    const expr = `window.__AGY_REVIEW_POPUP__ && window.__AGY_REVIEW_POPUP__.receive(${JSON.stringify(message)})`;
    session.command('Runtime.evaluate', { expression: expr, contextId: session.contextId }).catch(() => {});
  }

  broadcast(message) {
    if (!message || (message.type === 'state' && !message.payload)) return;
    for (const session of this.sessions.values()) {
      if (session.ready) this.post(session, message);
    }
  }

  navigate(conversationId) {
    const cid = String(conversationId || '').trim();
    if (!cid) return false;
    let sent = false;
    for (const session of this.sessions.values()) {
      if (session.ready && !session.closed) {
        this.post(session, { type: 'navigate', conversationId: cid });
        sent = true;
      }
    }
    return sent;
  }

  async teardownSessions() {
    for (const session of this.sessions.values()) {
      if (session.contextId && !session.closed) {
        await session
          .command('Runtime.evaluate', {
            expression: 'window.__AGY_REVIEW_POPUP__ && window.__AGY_REVIEW_POPUP__.dispose()',
            contextId: session.contextId,
          })
          .catch(() => {});
      }
      session.close();
    }
    this.sessions.clear();
  }

  async tick() {
    if (this.busy || this.stopped) return;
    if (!this.enabled) {
      this.health = { state: 'disabled', windows: 0, message: '' };
      return;
    }
    this.busy = true;
    try {
      const targets = await this.discoverTargets();
      if (!this.enabled || this.stopped) return;
      const liveUrls = new Set(targets.map((t) => t.webSocketDebuggerUrl));
      for (const [url, session] of this.sessions.entries()) {
        if (!liveUrls.has(url)) session.close();
      }
      for (const target of targets) {
        if (!this.enabled || this.stopped) break;
        if (this.sessions.has(target.webSocketDebuggerUrl)) continue;
        const attached = await this.attach(target);
        if (attached) this.sessions.set(target.webSocketDebuggerUrl, attached);
      }
      for (const session of this.sessions.values()) {
        if (!this.enabled || this.stopped) break;
        if (!session.closed && !session.contextId) await this.mount(session);
      }
      this.health = {
        state: this.sessions.size > 0 ? 'mounted' : 'waiting',
        windows: this.sessions.size,
        message: this.sessions.size > 0 ? '' : 'Waiting for Antigravity main window',
      };
    } catch (err) {
      if (err?.code === 'NO_PORT') {
        await this.teardownSessions();
        this.health = { state: 'pane_only', windows: 0, message: err.message };
      } else {
        this.health = { state: 'retrying', windows: this.sessions.size, message: err?.message || String(err) };
      }
    } finally {
      this.busy = false;
    }
  }

  scheduleNext() {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      Promise.resolve(this.tick()).finally(() => this.scheduleNext());
    }, this.getNextPollDelayMs());
    this.timer.unref?.();
  }

  start() {
    Promise.resolve(this.tick()).finally(() => this.scheduleNext());
  }

  async stop() {
    this.stopped = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    await this.teardownSessions();
  }
}
