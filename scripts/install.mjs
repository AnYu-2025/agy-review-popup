#!/usr/bin/env node
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const PLUGIN_NAME = 'agy-review-popup';
const TARGET = join(homedir(), '.gemini', 'config', 'plugins', PLUGIN_NAME);

const PAYLOAD = [
  'plugin.json',
  'hooks.json',
  'LICENSE',
  'README.md',
  'README.zh-CN.md',
  'CHANGELOG.md',
  'assets',
  'rules',
  'sidecars',
  'scripts',
  'src/server',
  'dist',
];

const cmd = process.argv[2] || 'install';

if (cmd === 'uninstall') {
  if (existsSync(TARGET)) {
    rmSync(TARGET, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
    console.log(`Uninstalled ${PLUGIN_NAME} from ${TARGET}`);
  } else {
    console.log(`${PLUGIN_NAME} is not installed at ${TARGET}`);
  }
  process.exit(0);
}

if (cmd === 'status') {
  console.log(JSON.stringify({ installed: existsSync(join(TARGET, 'plugin.json')), target: TARGET }, null, 2));
  process.exit(0);
}

if (cmd === 'install') {
  if (!existsSync(join(ROOT, 'dist', 'ui', 'index.html')) || !existsSync(join(ROOT, 'dist', 'overlay', 'overlay.js'))) {
    console.error('Build artifacts missing under dist/. Run `npm run build` first.');
    process.exit(1);
  }
  mkdirSync(TARGET, { recursive: true });
  const targetDist = join(TARGET, 'dist');
  if (existsSync(targetDist)) {
    rmSync(targetDist, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  for (const rel of PAYLOAD) {
    const src = join(ROOT, rel);
    const dst = join(TARGET, rel);
    if (!existsSync(src)) continue;
    mkdirSync(dirname(dst), { recursive: true });
    cpSync(src, dst, { recursive: true, force: true });
  }
  console.log(`Installed ${PLUGIN_NAME} to ${TARGET}`);
  console.log('Open Antigravity -> Plugins / Customizations -> Installed to confirm Review Popup is enabled.');
  process.exit(0);
}

console.error(`Unknown command: ${cmd}. Use install | uninstall | status`);
process.exit(1);
