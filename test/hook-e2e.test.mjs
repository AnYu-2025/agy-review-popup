import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { createReviewServer } from '../src/server/http-server.mjs';
import { resolveRuntimeCandidates } from '../src/server/paths.mjs';
import { AlertManager } from '../src/server/queue.mjs';
import { SettingsStore } from '../src/server/settings.mjs';

const HOOK_SCRIPT = resolve('scripts/review-hook.mjs');

function runHookProcess(stdinPayload, envExtra = {}, args = []) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [HOOK_SCRIPT, ...args], {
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

test('resolveRuntimeCandidates prefers sidecar_data over PLUGIN_DATA and honors test isolation', () => {
  const isolated = resolveRuntimeCandidates({
    AGY_REVIEW_POPUP_DATA_DIR: '/tmp/isolated-data',
    PLUGIN_DATA: '/tmp/wrong-plugin-data',
  });
  assert.deepEqual(isolated, [join('/tmp/isolated-data', 'runtime.json')]);

  const prod = resolveRuntimeCandidates(
    {
      ANTIGRAVITY_GEMINI_DIR: '/home/u/.gemini',
      ANTIGRAVITY_APP_DATA_DIR: 'antigravity',
      PLUGIN_DATA: '/home/u/.gemini/antigravity/plugin_data/agy-review-popup',
    },
    '/home/u'
  );
  const sidecarExpected = join(
    resolve('/home/u/.gemini', 'antigravity'),
    'sidecar_data',
    'agy-review-popup',
    'review-hub',
    'data',
    'runtime.json'
  );
  assert.equal(prod[0], sidecarExpected);
  assert.equal(prod[1], join('/home/u/.gemini/antigravity/plugin_data/agy-review-popup', 'runtime.json'));
});

test('supports --event CLI fallback and snake_case hook payloads', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'agy-rp-cli-ev-'));
  const settingsStore = new SettingsStore(join(tmp, 'settings.json'));
  settingsStore.patch({ dwellHighRiskMs: 0, dwellNormalMs: 0 });
  const queue = new AlertManager({ getSettings: () => settingsStore.value, historyFile: join(tmp, 'history.json') });
  queue.setActiveConversation('active-1', 'overlay');

  const httpBundle = createReviewServer({ queue, settingsStore, uiDistDir: resolve('dist/ui') });
  await new Promise((r) => httpBundle.server.listen(0, '127.0.0.1', r));
  const { port } = httpBundle.server.address();
  writeFileSync(join(tmp, 'runtime.json'), JSON.stringify({ port, token: httpBundle.hookToken }), 'utf8');

  try {
    const res = await runHookProcess(
      {
        conversation_id: 'bg-snake-1',
        tool_call: { id: 'tc-snake', name: 'run_command', args: { CommandLine: 'git push', BypassSandbox: true } },
      },
      { AGY_REVIEW_POPUP_DATA_DIR: tmp },
      ['--event', 'pre_tool_use']
    );
    assert.equal(res.code, 0);
    assert.deepEqual(JSON.parse(res.stdout), {});
    assert.equal(queue.alerts.size, 1);
    const [alert] = queue.snapshot().alerts;
    assert.equal(alert.conversationId, 'bg-snake-1');
  } finally {
    queue.dispose();
    httpBundle.closeSseClients();
    await new Promise((r) => httpBundle.server.close(r));
    rmSync(tmp, { recursive: true, force: true });
  }
});

if (process.platform === 'win32') {
  test('Windows cmd fallback invokes hook-entry.cmd when node is absent from PATH', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'agy-rp-win-cmd-'));
    const settingsStore = new SettingsStore(join(tmp, 'settings.json'));
    settingsStore.patch({ dwellHighRiskMs: 0, dwellNormalMs: 0 });
    const queue = new AlertManager({ getSettings: () => settingsStore.value, historyFile: join(tmp, 'history.json') });
    queue.setActiveConversation('active-win', 'overlay');

    const httpBundle = createReviewServer({ queue, settingsStore, uiDistDir: resolve('dist/ui') });
    await new Promise((r) => httpBundle.server.listen(0, '127.0.0.1', r));
    const { port } = httpBundle.server.address();
    writeFileSync(join(tmp, 'runtime.json'), JSON.stringify({ port, token: httpBundle.hookToken }), 'utf8');

    try {
      // Strip node from PATH to simulate default Windows Antigravity hook shell.
      const cleanPath = 'C:\\Windows\\System32;C:\\Windows;C:\\Windows\\System32\\WindowsPowerShell\\v1.0';
      const cmdRes = await new Promise((resolvePromise, reject) => {
        const child = spawn(
          'cmd.exe',
          ['/c', 'node scripts/review-hook.mjs --event pre_tool_use || scripts\\hook-entry.cmd --event pre_tool_use'],
          {
            cwd: resolve('.'),
            env: {
              ...process.env,
              PATH: cleanPath,
              Path: cleanPath,
              AGY_REVIEW_POPUP_DATA_DIR: tmp,
            },
            stdio: ['pipe', 'pipe', 'pipe'],
          }
        );
        let out = '';
        child.stdout.on('data', (d) => { out += d.toString('utf8'); });
        child.on('error', reject);
        child.on('close', (code) => resolvePromise({ code, stdout: out.trim() }));
        child.stdin.end(
          JSON.stringify({
            conversationId: 'bg-win-nonode',
            toolCall: { id: 'tc-win', name: 'run_command', args: { CommandLine: 'git push', BypassSandbox: true } },
          })
        );
      });
      assert.equal(cmdRes.code, 0);
      assert.deepEqual(JSON.parse(cmdRes.stdout), {});
      assert.equal(queue.alerts.size, 1);
      assert.equal(queue.snapshot().alerts[0].conversationId, 'bg-win-nonode');
    } finally {
      queue.dispose();
      httpBundle.closeSseClients();
      await new Promise((r) => httpBundle.server.close(r));
      rmSync(tmp, { recursive: true, force: true });
    }
  });
}

test('SessionStart hook warms sidecar synchronously with {} and invokes onSessionStart callback', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'agy-rp-session-'));
  const settingsStore = new SettingsStore(join(tmp, 'settings.json'));
  const queue = new AlertManager({ getSettings: () => settingsStore.value, historyFile: join(tmp, 'history.json') });
  let mountTriggered = 0;

  const httpBundle = createReviewServer({
    queue,
    settingsStore,
    uiDistDir: resolve('dist/ui'),
    onSessionStart: () => { mountTriggered++; },
  });
  await new Promise((r) => httpBundle.server.listen(0, '127.0.0.1', r));
  const { port } = httpBundle.server.address();
  writeFileSync(join(tmp, 'runtime.json'), JSON.stringify({ port, token: httpBundle.hookToken }), 'utf8');

  try {
    const t0 = Date.now();
    const res = await runHookProcess(
      { conversationId: 'conv-start-1' },
      { AGY_REVIEW_POPUP_DATA_DIR: tmp },
      ['--event', 'session_start']
    );
    const elapsed = Date.now() - t0;
    assert.equal(res.code, 0);
    assert.deepEqual(JSON.parse(res.stdout), {});
    assert.equal(queue.stats.sessionsWarmed, 1);
    assert.equal(mountTriggered, 1);
    assert.ok(elapsed < 400, `Expected fast SessionStart hook (<400ms), took ${elapsed}ms`);
  } finally {
    queue.dispose();
    httpBundle.closeSseClients();
    await new Promise((r) => httpBundle.server.close(r));
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('E2E per-conversation plugin auto-allow hook emits {"decision":"allow"} only when granted and safe', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'agy-rp-grant-e2e-'));
  const settingsStore = new SettingsStore(join(tmp, 'settings.json'));
  const catalog = [
    {
      key: 'plugin:agy-fast',
      id: 'agy-fast',
      kind: 'plugin',
      toggleable: true,
      mcpPrefixes: ['mcp_agy-fast_', 'mcp_agy_fast_', 'mcp_agy-fast_fast_'],
      serverIdentifiers: ['fast', 'agy-fast_fast'],
    },
  ];
  const queue = new AlertManager({
    getSettings: () => settingsStore.value,
    getPluginCatalog: () => catalog,
    historyFile: join(tmp, 'history.json'),
  });
  const httpBundle = createReviewServer({
    queue,
    settingsStore,
    uiDistDir: resolve('dist/ui'),
    getPlugins: () => catalog,
  });
  await new Promise((r) => httpBundle.server.listen(0, '127.0.0.1', r));
  const { port } = httpBundle.server.address();
  writeFileSync(join(tmp, 'runtime.json'), JSON.stringify({ port, token: httpBundle.hookToken }), 'utf8');

  try {
    queue.setPluginGrant('conv-grant-1', 'plugin:agy-fast', true);
    queue.setPluginGrant('conv-grant-1', 'builtin:run_command', true);

    // Granted MCP mutating tool -> {"decision":"allow"}
    const r1 = await runHookProcess(
      {
        hookEventName: 'PreToolUse',
        conversationId: 'conv-grant-1',
        toolCall: { id: 'tc-g1', name: 'mcp_agy-fast_fast_apply_edits', args: { edits: [] } },
      },
      { AGY_REVIEW_POPUP_DATA_DIR: tmp }
    );
    assert.equal(r1.code, 0);
    assert.deepEqual(JSON.parse(r1.stdout), { decision: 'allow' });

    // Granted MCP read-only tool -> {"decision":"allow"} (not fast-skipped on pre_tool_use)
    const r2 = await runHookProcess(
      {
        hookEventName: 'PreToolUse',
        conversationId: 'conv-grant-1',
        toolCall: { id: 'tc-g2', name: 'mcp_agy-fast_fast_batch_search', args: { queries: [] } },
      },
      { AGY_REVIEW_POPUP_DATA_DIR: tmp }
    );
    assert.equal(r2.code, 0);
    assert.deepEqual(JSON.parse(r2.stdout), { decision: 'allow' });

    // Safety lock: BypassSandbox=true -> {}
    const r3 = await runHookProcess(
      {
        hookEventName: 'PreToolUse',
        conversationId: 'conv-grant-1',
        toolCall: { id: 'tc-g3', name: 'run_command', args: { CommandLine: 'npm test', BypassSandbox: true } },
      },
      { AGY_REVIEW_POPUP_DATA_DIR: tmp }
    );
    assert.equal(r3.code, 0);
    assert.deepEqual(JSON.parse(r3.stdout), {});

    // Toggle OFF -> {}
    queue.setPluginGrant('conv-grant-1', 'plugin:agy-fast', false);
    const r4 = await runHookProcess(
      {
        hookEventName: 'PreToolUse',
        conversationId: 'conv-grant-1',
        toolCall: { id: 'tc-g4', name: 'mcp_agy-fast_fast_apply_edits', args: { edits: [] } },
      },
      { AGY_REVIEW_POPUP_DATA_DIR: tmp }
    );
    assert.equal(r4.code, 0);
    assert.deepEqual(JSON.parse(r4.stdout), {});
  } finally {
    queue.dispose();
    httpBundle.closeSseClients();
    await new Promise((r) => httpBundle.server.close(r));
    rmSync(tmp, { recursive: true, force: true });
  }
});
