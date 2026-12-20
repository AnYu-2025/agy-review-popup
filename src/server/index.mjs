import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OverlayBridge } from './cdp-overlay.mjs';
import { ConversationResolver } from './conversations.mjs';
import { DesktopNotifier } from './desktop-notifier.mjs';
import { createReviewServer } from './http-server.mjs';
import { resolvePluginPaths } from './paths.mjs';
import { PluginCatalog } from './plugins-discovery.mjs';
import { AlertManager } from './queue.mjs';
import { SettingsStore } from './settings.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(__dirname, '..', '..');

function readPluginVersion() {
  try {
    const manifest = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'plugin.json'), 'utf8'));
    return String(manifest.version || '3.0.0');
  } catch {
    return '3.0.0';
  }
}

function openBrowserUrl(url) {
  if (!url) return { ok: false };
  try {
    let cmd = '';
    let args = [];
    if (process.platform === 'win32') {
      cmd = 'cmd.exe';
      args = ['/c', 'start', '', url];
    } else if (process.platform === 'darwin') {
      cmd = 'open';
      args = [url];
    } else {
      cmd = 'xdg-open';
      args = [url];
    }
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref?.();
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export async function startSidecar({ env = process.env } = {}) {
  const version = readPluginVersion();
  const paths = resolvePluginPaths(env);
  const log = (msg) => console.log(`[agy-review-popup] ${msg}`);

  try {
    mkdirSync(paths.dataDir, { recursive: true });
    // Move cwd out of the plugin folder so Windows uninstall/update never hits EBUSY.
    process.chdir(paths.dataDir);
  } catch {
    // Non-fatal.
  }

  const settingsStore = new SettingsStore(paths.settingsFile);
  const pluginCatalog = new PluginCatalog(paths.pluginsDir);
  const resolver = new ConversationResolver({ env });
  const hookToken = crypto.randomBytes(24).toString('hex');
  const sidecarUiToken = env.ANTIGRAVITY_SIDECAR_UI_TOKEN || crypto.randomBytes(18).toString('hex');
  const listenPort = Number(env.ANTIGRAVITY_SIDECAR_WEB_PORT || env.AGY_REVIEW_POPUP_PORT) || 0;

  let httpBundle = null;
  let overlay = null;
  let desktopNotifier = null;
  let pageUrl = '';

  function broadcastState() {
    if (!httpBundle) return;
    httpBundle.broadcastSse();
    overlay?.broadcast({ type: 'state', payload: httpBundle.buildPayload() });
  }

  function syncDesktopToast() {
    if (!desktopNotifier) return;
    const settings = settingsStore.value;
    if (!settings.enabled || !settings.desktopNotifications) {
      desktopNotifier.closeAll();
      return;
    }
    const desktopAlerts = [...queue.alerts.values()]
      .map((a) => a.item)
      .filter((item) => item.deliveryChannel === 'desktop');
    if (desktopAlerts.length === 0) {
      desktopNotifier.closeAll();
      return;
    }
    desktopNotifier.show(desktopAlerts[0], {
      extraCount: desktopAlerts.length - 1,
      corner: settings.desktopCorner,
      language: settings.language,
      ttlSec: settings.alertTtlSec,
    });
  }

  desktopNotifier = new DesktopNotifier({
    toastScriptPath: join(PLUGIN_ROOT, 'scripts', 'desktop-toast.ps1'),
    foregroundScriptPath: join(PLUGIN_ROOT, 'scripts', 'win-foreground.ps1'),
    log,
    onAction: ({ action, id, conversationId }) => {
      if (action === 'jump' && conversationId) {
        queue
          .prepareJump(conversationId, { fromConversationId: queue.activeConversation.id })
          .then((res) => {
            if (res.ok) overlay?.navigate(res.targetConversationId);
          })
          .catch(() => {});
      } else if (action === 'dismiss' && id) {
        queue.dismiss(id);
      }
    },
  });

  const queue = new AlertManager({
    getSettings: () => settingsStore.value,
    getPluginCatalog: () => pluginCatalog.list(),
    resolveTitle: (id) => resolver.resolveTitle(id),
    probeOsForeground: () => desktopNotifier.isAntigravityForeground(),
    historyFile: paths.historyFile,
    onChange: () => {
      syncDesktopToast();
      broadcastState();
    },
  });

  const overlayBundlePath = join(PLUGIN_ROOT, 'dist', 'overlay', 'overlay.js');
  const overlayCssPath = join(PLUGIN_ROOT, 'dist', 'overlay', 'agy-review-popup.css');
  overlay = new OverlayBridge({
    overlayBundlePath,
    overlayCssPath,
    enabled: settingsStore.value.floatingOverlay,
    log,
    getStatePayload: () => (httpBundle ? httpBundle.buildPayload() : null),
    onSessionClosed: (session) => {
      queue.removeActiveWindow(session?.url || '');
    },
    onMessage: (msg, session) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'active_conversation' || msg.type === 'window_state') {
        queue.setActiveConversation(msg.conversationId || '', 'overlay', session?.url || 'overlay', {
          focused: msg.focused !== false,
          visible: msg.visible !== false,
        });
      } else if (msg.type === 'jump') {
        queue
          .prepareJump(String(msg.conversationId || ''), {
            fromConversationId: String(msg.fromConversationId || ''),
          })
          .then((res) => {
            if (res.ok) overlay.navigate(res.targetConversationId);
          })
          .catch(() => {});
      } else if (msg.type === 'return') {
        const res = queue.consumeReturn();
        if (res.ok) overlay.navigate(res.targetConversationId);
      } else if (msg.type === 'clear_return') {
        queue.clearReturnTarget();
      } else if (msg.type === 'dismiss') {
        queue.dismiss(String(msg.id || ''));
      } else if (msg.type === 'open_page') {
        openBrowserUrl(pageUrl);
      } else if (msg.type === 'settings') {
        const updated = settingsStore.patch(msg.patch || {});
        overlay.setEnabled(updated.floatingOverlay);
        syncDesktopToast();
        broadcastState();
      }
    },
  });

  httpBundle = createReviewServer({
    queue,
    settingsStore,
    uiDistDir: join(PLUGIN_ROOT, 'dist', 'ui'),
    sidecarUiToken,
    hookToken,
    version,
    getPlugins: (forceRefresh = false) => pluginCatalog.list(forceRefresh),
    getOverlayHealth: () => overlay.health,
    getDesktopHealth: () => desktopNotifier.getHealth(),
    onSettingsChanged: (updated) => {
      overlay.setEnabled(updated.floatingOverlay);
      syncDesktopToast();
      overlay.broadcast({ type: 'state', payload: httpBundle.buildPayload() });
    },
    onSessionStart: () => {
      overlay.ensureMounted();
    },
    onNavigate: (conversationId) => overlay.navigate(conversationId),
    onOpenPage: () => openBrowserUrl(pageUrl),
  });

  await new Promise((resolvePromise, reject) => {
    httpBundle.server.once('error', reject);
    httpBundle.server.listen(listenPort, '127.0.0.1', resolvePromise);
  });

  const address = httpBundle.server.address();
  const actualPort = typeof address === 'object' && address ? address.port : listenPort;
  pageUrl = `http://127.0.0.1:${actualPort}/?token=${sidecarUiToken}`;

  const runtimeTmp = `${paths.runtimeFile}.${process.pid}.tmp`;
  writeFileSync(
    runtimeTmp,
    `${JSON.stringify({ port: actualPort, token: hookToken, pageUrl, pid: process.pid, version, updatedAt: Date.now() }, null, 2)}\n`,
    { mode: 0o600 }
  );
  renameSync(runtimeTmp, paths.runtimeFile);

  overlay.start();
  log(`listening on http://127.0.0.1:${actualPort} (v${version} native-notify mode)`);

  let stopping = false;
  async function shutdown(reason = 'signal') {
    if (stopping) return;
    stopping = true;
    log(`shutting down (${reason})`);
    try {
      rmSync(paths.runtimeFile, { force: true });
    } catch {}
    queue.dispose();
    desktopNotifier?.closeAll();
    httpBundle.closeSseClients();
    await overlay.stop().catch(() => {});
    await new Promise((res) => httpBundle.server.close(() => res()));
    process.exit(0);
  }

  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.once(sig, () => { shutdown(sig); });
  }
  process.on('uncaughtException', (err) => {
    log(`uncaughtException (contained): ${err?.message || err}`);
  });
  process.on('unhandledRejection', (err) => {
    log(`unhandledRejection (contained): ${err?.message || err}`);
  });

  const manifestPath = join(PLUGIN_ROOT, 'plugin.json');
  const orphanTimer = setInterval(() => {
    if (!existsSync(manifestPath)) shutdown('plugin_removed');
  }, 5000);
  orphanTimer.unref?.();

  return { port: actualPort, pageUrl, hookToken, queue, settingsStore, overlay, desktopNotifier, httpBundle, shutdown };
}
