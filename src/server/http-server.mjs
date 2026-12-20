import http from 'node:http';
import crypto from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function readJsonBody(req, maxBytes = 256 * 1024) {
  return new Promise((resolvePromise, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        resolvePromise(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function constantTimeEq(a, b) {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function createReviewServer({
  queue,
  settingsStore,
  uiDistDir,
  sidecarUiToken = '',
  hookToken = crypto.randomBytes(24).toString('hex'),
  getPlugins = () => [],
  getOverlayHealth = () => ({ state: 'pane_only', windows: 0, message: '' }),
  getDesktopHealth = () => ({ supported: false, active: false, circuitOpen: false }),
  onSettingsChanged = () => {},
  onSessionStart = () => {},
  onNavigate = () => false,
  onOpenPage = () => ({ ok: false }),
  version = '3.2.0',
}) {
  const sseClients = new Set();

  function buildPayload() {
    return {
      version,
      queue: queue.snapshot(),
      settings: settingsStore.value,
      plugins: getPlugins(),
      overlay: getOverlayHealth(),
      desktop: getDesktopHealth(),
      serverTime: Date.now(),
    };
  }

  function broadcastSse() {
    const data = `event: state\ndata: ${JSON.stringify(buildPayload())}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(data);
      } catch {
        sseClients.delete(res);
      }
    }
  }

  function checkUiAuth(req, url) {
    if (!sidecarUiToken) return true;
    const tokenFromQuery = url.searchParams.get('token') || '';
    const tokenFromHeader = String(req.headers['x-sidecar-token'] || '');
    return constantTimeEq(tokenFromQuery, sidecarUiToken) || constantTimeEq(tokenFromHeader, sidecarUiToken);
  }

  function checkHookAuth(req) {
    const header = String(req.headers['x-review-popup-token'] || '');
    return constantTimeEq(header, hookToken);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = url.pathname;

    try {
      if (pathname === '/api/health' && req.method === 'GET') {
        return sendJson(res, 200, {
          ok: true,
          version,
          mode: 'native-notify-v3',
          pid: process.pid,
          alertCount: queue.alerts.size,
          trackedCount: queue.tracked.size,
          hasReturnTarget: Boolean(queue.returnTarget),
          hasFreshActiveWindow: queue.hasFreshActiveWindow(),
          appFocused: queue.isAnyWindowFocused(),
          activeWindowCount: queue.activeWindows.size,
          activeGrantsCount: queue.getActiveGrantsCount(),
          totalEvents: queue.stats.totalEvents,
          sameChatSkipped: queue.stats.sameChatSkipped,
          stats: { ...queue.stats },
          overlay: getOverlayHealth(),
          desktop: getDesktopHealth(),
          sseClients: sseClients.size,
        });
      }

      // Non-blocking Hook event endpoint (PreToolUse / PostToolUse / Stop).
      if (pathname === '/api/hook/event' && req.method === 'POST') {
        if (!checkHookAuth(req)) {
          return sendJson(res, 401, { error: 'Unauthorized hook token' });
        }
        const body = await readJsonBody(req);
        const event = String(body.event || '');
        const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};
        let result = { ok: true };
        if (event === 'session_start') {
          result = queue.onSessionStart(payload);
          try { onSessionStart(payload); } catch {}
        } else if (event === 'pre_tool_use') {
          result = await queue.onPreToolUse(payload);
        } else if (event === 'post_tool_use') {
          result = queue.onPostToolUse(payload);
        } else if (event === 'stop') {
          result = queue.onStop(payload);
        }
        return sendJson(res, 200, { ok: true, ...result });
      }

      // All UI APIs require Sidecar UI token when set.
      if (pathname.startsWith('/api/')) {
        if (!checkUiAuth(req, url)) {
          return sendJson(res, 401, { error: 'Unauthorized UI token' });
        }

        if (pathname === '/api/state' && req.method === 'GET') {
          return sendJson(res, 200, buildPayload());
        }

        if (pathname === '/api/plugins' && req.method === 'GET') {
          return sendJson(res, 200, {
            ok: true,
            plugins: getPlugins(true),
            grants: queue.getGrantsMap(),
          });
        }

        if (pathname === '/api/grants' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const result = queue.setPluginGrant(body.conversationId, body.pluginKey, Boolean(body.enabled));
          if (!result.ok) return sendJson(res, 400, result);
          return sendJson(res, 200, result);
        }

        if (pathname === '/api/grants/clear' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const result = queue.clearPluginGrants(body.conversationId || '*');
          return sendJson(res, 200, result);
        }

        if (pathname === '/api/open-page' && req.method === 'POST') {
          const result = onOpenPage();
          return sendJson(res, 200, { ok: Boolean(result?.ok !== false) });
        }

        if (pathname === '/api/events' && req.method === 'GET') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
          });
          sseClients.add(res);
          res.write(`event: state\ndata: ${JSON.stringify(buildPayload())}\n\n`);
          const ping = setInterval(() => {
            try { res.write(': ping\n\n'); } catch { clearInterval(ping); sseClients.delete(res); }
          }, 15000);
          ping.unref?.();
          req.on('close', () => {
            clearInterval(ping);
            sseClients.delete(res);
          });
          return;
        }

        if (pathname === '/api/jump' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const result = await queue.prepareJump(String(body.conversationId || ''), {
            fromConversationId: String(body.fromConversationId || ''),
          });
          if (!result.ok) return sendJson(res, 400, result);
          const navigated = onNavigate(result.targetConversationId);
          return sendJson(res, 200, { ...result, navigated });
        }

        if (pathname === '/api/return' && req.method === 'POST') {
          const result = queue.consumeReturn();
          if (!result.ok) return sendJson(res, 404, result);
          const navigated = onNavigate(result.targetConversationId);
          return sendJson(res, 200, { ...result, navigated });
        }

        if (pathname === '/api/return/clear' && req.method === 'POST') {
          return sendJson(res, 200, queue.clearReturnTarget());
        }

        if (pathname === '/api/dismiss' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const result = queue.dismiss(String(body.id || ''));
          return sendJson(res, result.ok ? 200 : 404, result);
        }

        if (pathname === '/api/settings' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const updated = settingsStore.patch(body);
          onSettingsChanged(updated);
          broadcastSse();
          return sendJson(res, 200, { ok: true, settings: updated });
        }

        if (pathname === '/api/history/clear' && req.method === 'POST') {
          queue.clearHistory();
          return sendJson(res, 200, { ok: true });
        }

        if (pathname === '/api/active-conversation' && req.method === 'POST') {
          const body = await readJsonBody(req);
          queue.setActiveConversation(body.conversationId || '', body.source || 'ui', 'ui', {
            focused: body.focused !== false,
            visible: body.visible !== false,
          });
          return sendJson(res, 200, { ok: true });
        }

        if (pathname === '/api/simulate' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const riskMode = String(body.risk || 'high');
          const sample =
            riskMode === 'critical'
              ? {
                  conversationId: 'demo-bg-conv-9921',
                  conversationTitle: '后端重构 · 后台对话 (演示)',
                  stepIdx: 12,
                  modelName: 'Gemini 4 Neon',
                  cwd: 'C:\\workspace\\demo-app',
                  forcePopup: true,
                  toolCall: {
                    id: `demo_${Date.now()}`,
                    name: 'run_command',
                    args: {
                      CommandLine: 'git push --force origin main',
                      BypassSandbox: true,
                      toolSummary: 'Force push main branch (Demo)',
                    },
                  },
                }
              : {
                  conversationId: 'demo-bg-conv-4108',
                  conversationTitle: 'API 迁移 · 后台对话 (演示)',
                  stepIdx: 7,
                  modelName: 'Gemini 4 Neon',
                  cwd: 'C:\\workspace\\demo-app',
                  forcePopup: true,
                  toolCall: {
                    id: `demo_${Date.now()}`,
                    name: 'run_command',
                    args: {
                      CommandLine: 'npm run deploy:staging',
                      BypassSandbox: true,
                      toolSummary: 'Run deployment command outside sandbox (Demo)',
                    },
                  },
                };
          const resAlert = await queue.onPreToolUse(sample);
          return sendJson(res, 202, { ok: true, simulated: true, id: resAlert.id });
        }

        return sendJson(res, 404, { error: 'Unknown API endpoint' });
      }

      if (!uiDistDir || !existsSync(uiDistDir)) {
        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Review Popup UI bundle missing. Run npm run build.');
        return;
      }

      const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const fullPath = resolve(uiDistDir, relPath);
      const safeRoot = resolve(uiDistDir);
      if (!fullPath.startsWith(safeRoot)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      const targetFile = existsSync(fullPath) && statSync(fullPath).isFile() ? fullPath : join(safeRoot, 'index.html');
      const ext = extname(targetFile).toLowerCase();
      const raw = readFileSync(targetFile);
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=3600',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(raw);
    } catch (err) {
      sendJson(res, 500, { error: err?.message || 'Internal server error' });
    }
  });

  return {
    server,
    hookToken,
    broadcastSse,
    buildPayload,
    closeSseClients() {
      for (const res of sseClients) {
        try { res.end(); } catch {}
      }
      sseClients.clear();
    },
  };
}
