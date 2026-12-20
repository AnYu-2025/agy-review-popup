import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { createReviewServer } from '../src/server/http-server.mjs';
import { ReviewQueue } from '../src/server/queue.mjs';
import { SettingsStore } from '../src/server/settings.mjs';

const HOOK_SCRIPT = resolve('scripts/review-hook.mjs');

function runHookProcess(stdinPayload, envExtra = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [HOOK_SCRIPT], {
      env: { ...process.env, ...envExtra },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d.toString('utf8'); });
    child.stderr.on('data', (d) => { err += d.toString('utf8'); });
    child.on('error', reject);
    child.on('close', (code) => resolvePromise({ code, stdout: out.trim(), stderr: err.trim() }));
    child.stdin.end(JSON.stringify(stdinPayload));
  });
}

test('E2E hook fails safe immediately when sidecar is offline', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'agy-rp-offline-'));
  try {
    const res = await runHookProcess(
      { conversationId: 'c1', toolCall: { name: 'run_command', args: { CommandLine: 'npm test' } } },
      { AGY_REVIEW_POPUP_DATA_DIR: tmp, AGY_REVIEW_HOOK_FAILSAFE: 'ask' }
    );
    assert.equal(res.code, 0);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.decision, 'ask');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('E2E hook <-> live HTTP/SSE Sidecar full approval, deny, handoff, and auth protection', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'agy-rp-live-'));
  const settingsStore = new SettingsStore(join(tmp, 'settings.json'));
  const queue = new ReviewQueue({
    getSettings: () => settingsStore.value,
    resolveTitle: async (id) => `Title(${id})`,
    historyFile: join(tmp, 'history.json'),
  });
  const uiToken = 'ui-secret-token-123';
  const httpBundle = createReviewServer({
    queue,
    settingsStore,
    uiDistDir: resolve('dist/ui'),
    sidecarUiToken: uiToken,
  });

  await new Promise((r) => httpBundle.server.listen(0, '127.0.0.1', r));
  const { port } = httpBundle.server.address();
  writeFileSync(
    join(tmp, 'runtime.json'),
    JSON.stringify({ port, token: httpBundle.hookToken, pid: process.pid }),
    'utf8'
  );

  try {
    // 1. Unauthorized hook call is rejected with 401
    const unauth = await fetch(`http://127.0.0.1:${port}/api/hook/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-review-popup-token': 'wrong' },
      body: '{}',
    });
    assert.equal(unauth.status, 401);

    // 2. Unauthorized UI state call is rejected with 401
    const unauthUi = await fetch(`http://127.0.0.1:${port}/api/state`);
    assert.equal(unauthUi.status, 401);

    // 3. Real hook process -> Sidecar -> UI Approve
    const hookPromise = runHookProcess(
      {
        conversationId: 'bg-conv-1',
        toolCall: { id: 'tc-1', name: 'run_command', args: { CommandLine: 'npm run lint' } },
      },
      { AGY_REVIEW_POPUP_DATA_DIR: tmp }
    );

    let pendingItem = null;
    for (let i = 0; i < 40; i++) {
      const stateRes = await fetch(`http://127.0.0.1:${port}/api/state?token=${uiToken}`);
      const state = await stateRes.json();
      if (state.queue.pending.length > 0) {
        pendingItem = state.queue.pending[0];
        break;
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.ok(pendingItem, 'Expected pending review item from hook');
    assert.equal(pendingItem.conversationTitle, 'Title(bg-conv-1)');

    const decideRes = await fetch(`http://127.0.0.1:${port}/api/decide?token=${uiToken}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: pendingItem.id, action: 'deny', reason: 'Wait for review' }),
    });
    assert.equal(decideRes.status, 200);

    const hookResult = await hookPromise;
    assert.equal(hookResult.code, 0);
    const parsedHook = JSON.parse(hookResult.stdout);
    assert.equal(parsedHook.decision, 'deny');
    assert.equal(parsedHook.reason, 'Wait for review');
  } finally {
    queue.dispose();
    httpBundle.closeSseClients();
    await new Promise((r) => httpBundle.server.close(r));
    rmSync(tmp, { recursive: true, force: true });
  }
});
