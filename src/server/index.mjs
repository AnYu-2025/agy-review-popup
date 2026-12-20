import crypto from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OverlayBridge } from './cdp-overlay.mjs';
import { ConversationResolver } from './conversations.mjs';
import { createReviewServer } from './http-server.mjs';
import { resolvePluginPaths } from './paths.mjs';
import { ReviewQueue } from './queue.mjs';
import { SettingsStore } from './settings.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(__dirname, '..', '..');

function readPluginVersion() {
  try {
    const manifest = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'plugin.json'), 'utf8'));
    return String(manifest.version || '1.0.0');
  } catch {
    return '1.0.0';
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
  const resolver = new ConversationResolver({ env });
  const hookToken = crypto.randomBytes(24).toString('hex');
  const sidecarUiToken = env.ANTIGRAVITY_SIDECAR_UI_TOKEN || '';
  const listenPort = Number(env.ANTIGRAVITY_SIDECAR_WEB_PORT || env.AGY_REVIEW_POPUP_PORT) || 0;
  const preloadPath = join(paths.appDataDir, 'lib', 'node_modules', 'sidecar_sdk', 'preload.js');

  let httpBundle = null;
  let overlay = null;

  const queue = new ReviewQueue({
    getSettings: () => settingsStore.value,
    resolveTitle: (id) => resolver.resolveTitle(id),
    historyFile: paths.historyFile,
    onChange: () => {
      httpBundle?.broadcastSse();
      if (overlay && httpBundle) {
        overlay.broadcast({ type: 'state', payload: httpBundle.buildPayload() });
      }
    },
  });

  const overlayBundlePath = join(PLUGIN_ROOT, 'dist', 'overlay', 'overlay.js');
  const overlayCssPath = join(PLUGIN_ROOT, 'dist', 'overlay', 'agy-review-popup.css');
  overlay = new OverlayBridge({
    overlayBundlePath,
    overlayCssPath,
    enabled: settingsStore.value.floatingOverlay,
    log,
    getStatePayload: () => (httpBundle ? httpBundle.buildPayload() : {}),
    onMessage: (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'active_conversation') {
        queue.setActiveConversation(msg.conversationId || '', 'overlay');
      } else if (msg.type === 'decide') {
        queue.decide(String(msg.id || ''), String(msg.action || ''), { reason: String(msg.reason || '') });
      } else if (msg.type === 'settings') {
        const updated = settingsStore.patch(msg.patch || {});
        overlay.setEnabled(updated.floatingOverlay);
        httpBundle?.broadcastSse();
        overlay.broadcast({ type: 'state', payload: httpBundle.buildPayload() });
      } else if (msg.type === 'clear_rules') {
        queue.clearSessionRules(msg.conversationId || '');
      }
    },
  });

  httpBundle = createReviewServer({
    queue,
    settingsStore,
    uiDistDir: join(PLUGIN_ROOT, 'dist', 'ui'),
    sidecarUiToken,
    hookToken,
    preloadPath,
    version,
    getOverlayHealth: () => overlay.health,
    onSettingsChanged: (updated) => {
      overlay.setEnabled(updated.floatingOverlay);
      overlay.broadcast({ type: 'state', payload: httpBundle.buildPayload() });
    },
  });

  await new Promise((resolvePromise, reject) => {
    httpBundle.server.once('error', reject);
    httpBundle.server.listen(listenPort, '127.0.0.1', resolvePromise);
  });

  const address = httpBundle.server.address();
  const actualPort = typeof address === 'object' && address ? address.port : listenPort;

  // Publish runtime discovery info atomically so review-hook.mjs finds this live sidecar.
  const runtimeTmp = `${paths.runtimeFile}.${process.pid}.tmp`;
  writeFileSync(
    runtimeTmp,
    `${JSON.stringify({ port: actualPort, token: hookToken, pid: process.pid, version, updatedAt: Date.now() }, null, 2)}\n`,
    { mode: 0o600 }
  );
  renameSync(runtimeTmp, paths.runtimeFile);

  overlay.start();
  log(`listening on http://127.0.0.1:${actualPort} (v${version})`);

  let stopping = false;
  async function shutdown(reason = 'signal') {
    if (stopping) return;
    stopping = true;
    log(`shutting down (${reason})`);
    try {
      rmSync(paths.runtimeFile, { force: true });
    } catch {}
    queue.dispose();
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

  // Exit cleanly if plugin files are uninstalled while running on Windows.
  const manifestPath = join(PLUGIN_ROOT, 'plugin.json');
  const orphanTimer = setInterval(() => {
    if (!existsSync(manifestPath)) shutdown('plugin_removed');
  }, 5000);
  orphanTimer.unref?.();

  return { port: actualPort, hookToken, queue, settingsStore, overlay, httpBundle, shutdown };
}
