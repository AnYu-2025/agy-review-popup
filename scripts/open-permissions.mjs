#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolveRuntimeCandidates } from '../src/server/paths.mjs';

const printOnly = process.argv.includes('--print-only');

const candidates = resolveRuntimeCandidates(process.env);
const runtimeFile = candidates.find((p) => p && existsSync(p));
if (!runtimeFile) {
  console.error('[agy-review-popup] Sidecar runtime.json not found. Make sure Review Popup is running.');
  process.exit(1);
}

let runtime;
try {
  runtime = JSON.parse(readFileSync(runtimeFile, 'utf8'));
} catch {
  console.error(`[agy-review-popup] Failed to parse ${runtimeFile}`);
  process.exit(1);
}

const port = Number(runtime?.port);
const pageUrl =
  typeof runtime?.pageUrl === 'string' && runtime.pageUrl.startsWith('http://127.0.0.1:')
    ? runtime.pageUrl
    : Number.isInteger(port) && port > 0
      ? `http://127.0.0.1:${port}/`
      : '';

if (!pageUrl) {
  console.error('[agy-review-popup] No valid pageUrl found in runtime.json.');
  process.exit(1);
}

console.log(pageUrl);
if (printOnly) process.exit(0);

try {
  let cmd = '';
  let args = [];
  if (process.platform === 'win32') {
    cmd = 'cmd.exe';
    args = ['/c', 'start', '', pageUrl];
  } else if (process.platform === 'darwin') {
    cmd = 'open';
    args = [pageUrl];
  } else {
    cmd = 'xdg-open';
    args = [pageUrl];
  }
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref?.();
} catch (err) {
  console.error(`[agy-review-popup] Failed to open browser: ${err?.message || err}`);
  process.exit(1);
}
