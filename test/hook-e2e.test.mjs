import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { createReviewServer } from '../src/server/http-server.mjs';
import { AlertManager } from '../src/server/queue.mjs';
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

test('E2E hook is strictly non-blocking and emits {} even when sidecar is offline', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'agy-rp-offline-'));
  try {
    const t0 = Date.now();
    const res = await runHookProcess(
      {
        hookEventName: 'PreToolUse',
        conversationId: 'c1',
        toolCall: { id: 'tc-1', name: 'run_command', args: { CommandLine: 'npm test' } },
      },
      { AGY_REVIEW_POPUP_DATA_DIR: tmp }
    );
    const elapsed = Date.now() - t0;
    assert.equal(res.code, 0);
    assert.deepEqual(JSON.parse(res.stdout), {});
    assert.ok(elapsed < 3000, `Expected non-blocking hook exit, took ${elapsed}ms`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('E2E non-blocking PreToolUse -> Alert -> Jump -> PostToolUse -> Return full lifecycle', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'agy-rp-live-'));
  const settingsStore = new SettingsStore(join(tmp, 'settings.json'));
  settingsStore.patch({ dwellHighRiskMs: 40, dwellNormalMs: 60 });

  const queue = new AlertManager({
    getSettings: () => settingsStore.value,
    resolveTitle: async (id) => `Title(${id})`,
    historyFile: join(tmp, 'history.json'),
  });
  queue.setActiveConversation('active-conv', 'overlay');

  const navigatedTo = [];
  const uiToken = 'ui-secret-token-123';
  const httpBundle = createReviewServer({
    queue,
    settingsStore,
    uiDistDir: resolve('dist/ui'),
    sidecarUiToken: uiToken,
    onNavigate: (cid) => {
      navigatedTo.push(cid);
      return true;
    },
  });

  await new Promise((r) => httpBundle.server.listen(0, '127.0.0.1', r));
  const { port } = httpBundle.server.address();
  writeFileSync(
    join(tmp, 'runtime.json'),
    JSON.stringify({ port, token: httpBundle.hookToken, pid: process.pid }),
    'utf8'
  );

  try {
    // 1. Auth enforcement
    const unauthHook = await fetch(`http://127.0.0.1:${port}/api/hook/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-review-popup-token': 'wrong' },
      body: '{}',
    });
    assert.equal(unauthHook.status, 401);

    const unauthUi = await fetch(`http://127.0.0.1:${port}/api/state`);
    assert.equal(unauthUi.status, 401);

    // 2. PreToolUse returns {} immediately without blocking
    const preRes = await runHookProcess(
      {
        hookEventName: 'PreToolUse',
        conversationId: 'bg-conv-1',
        toolCall: { id: 'tc-99', name: 'run_command', args: { CommandLine: 'git push origin main', BypassSandbox: true } },
      },
      { AGY_REVIEW_POPUP_DATA_DIR: tmp }
    );
    assert.equal(preRes.code, 0);
    assert.deepEqual(JSON.parse(preRes.stdout), {});

    // 3. Wait past 40ms dwell -> alert appears
    await new Promise((r) => setTimeout(r, 90));
    const state1 = await (await fetch(`http://127.0.0.1:${port}/api/state?token=${uiToken}`)).json();
    assert.equal(state1.queue.alerts.length, 1);
    assert.equal(state1.queue.alerts[0].conversationTitle, 'Title(bg-conv-1)');

    // 4. User clicks Jump -> navigates to bg-conv-1 and stores returnTarget
    const jumpRes = await fetch(`http://127.0.0.1:${port}/api/jump?token=${uiToken}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: 'bg-conv-1', fromConversationId: 'active-conv' }),
    });
    assert.equal(jumpRes.status, 200);
    assert.deepEqual(navigatedTo, ['bg-conv-1']);

    // 5. PostToolUse fires after user approves native dialog -> returnTarget marks completed
    const postRes = await runHookProcess(
      {
        hookEventName: 'PostToolUse',
        conversationId: 'bg-conv-1',
        toolCall: { id: 'tc-99', name: 'run_command' },
      },
      { AGY_REVIEW_POPUP_DATA_DIR: tmp }
    );
    assert.equal(postRes.code, 0);
    assert.deepEqual(JSON.parse(postRes.stdout), {});

    const state2 = await (await fetch(`http://127.0.0.1:${port}/api/state?token=${uiToken}`)).json();
    assert.equal(state2.queue.returnTarget.completed, true);

    // 6. User clicks Return -> navigates back to active-conv
    const retRes = await fetch(`http://127.0.0.1:${port}/api/return?token=${uiToken}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(retRes.status, 200);
    assert.deepEqual(navigatedTo, ['bg-conv-1', 'active-conv']);
  } finally {
    queue.dispose();
    httpBundle.closeSseClients();
    await new Promise((r) => httpBundle.server.close(r));
    rmSync(tmp, { recursive: true, force: true });
  }
});
