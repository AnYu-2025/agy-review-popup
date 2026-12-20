import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export function resolveRuntimeCandidates(env = process.env, home = homedir()) {
  if (env.AGY_REVIEW_POPUP_DATA_DIR) {
    return [join(env.AGY_REVIEW_POPUP_DATA_DIR, 'runtime.json')];
  }
  const geminiDir = env.ANTIGRAVITY_GEMINI_DIR || join(home, '.gemini');
  const appDataDir = resolve(geminiDir, env.ANTIGRAVITY_APP_DATA_DIR || 'antigravity');
  const raw = [
    env.ANTIGRAVITY_EXECUTABLE_DATA_DIR ? join(env.ANTIGRAVITY_EXECUTABLE_DATA_DIR, 'runtime.json') : '',
    join(appDataDir, 'sidecar_data', 'agy-review-popup', 'review-hub', 'data', 'runtime.json'),
    env.PLUGIN_DATA ? join(env.PLUGIN_DATA, 'runtime.json') : '',
  ].filter(Boolean);
  return [...new Set(raw)];
}

export function resolvePluginPaths(env = process.env, home = homedir()) {
  const geminiDir = env.ANTIGRAVITY_GEMINI_DIR || join(home, '.gemini');
  const appDataDir = resolve(geminiDir, env.ANTIGRAVITY_APP_DATA_DIR || 'antigravity');
  const dataDir =
    env.AGY_REVIEW_POPUP_DATA_DIR ||
    env.ANTIGRAVITY_EXECUTABLE_DATA_DIR ||
    env.PLUGIN_DATA ||
    join(appDataDir, 'sidecar_data', 'agy-review-popup', 'review-hub', 'data');

  return {
    geminiDir,
    appDataDir,
    pluginsDir: join(geminiDir, 'config', 'plugins'),
    dataDir,
    runtimeFile: join(dataDir, 'runtime.json'),
    settingsFile: join(dataDir, 'settings.json'),
    historyFile: join(dataDir, 'history.json'),
  };
}
