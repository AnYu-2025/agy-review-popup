import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { AlertManager } from '../src/server/queue.mjs';
import { DEFAULT_SETTINGS, SettingsStore } from '../src/server/settings.mjs';
import { APP_DOCUMENT, OverlayBridge, isAntigravityAppTarget } from '../src/server/cdp-overlay.mjs';

test('skips same-conversation events when crossConversationOnly is enabled and refreshes heartbeat', async () => {
  let fakeNow = 100_000;
  const settings = { ...DEFAULT_SETTINGS, crossConversationOnly: true, dwellHighRiskMs: 10, dwellNormalMs: 10 };
  const mgr = new AlertManager({ getSettings: () => settings, now: () => fakeNow });
  mgr.setActiveConversation('conv-A', 'overlay');

  const r1 = await mgr.onPreToolUse({
    conversationId: 'conv-A',
    toolCall: { id: 'tc-1', name: 'run_command', args: { CommandLine: 'npm test', BypassSandbox: true } },
  });
  assert.equal(r1.tracked, false);
  assert.equal(r1.reason, 'same_conversation');
  assert.equal(mgr.stats.sameChatSkipped, 1);

  // Heartbeat keeps active conversation fresh beyond 60s total
  fakeNow += 50_000;
  mgr.setActiveConversation('conv-A', 'overlay');
  fakeNow += 30_000;
  const r2 = await mgr.onPreToolUse({
    conversationId: 'conv-A',
    toolCall: { id: 'tc-2', name: 'run_command', args: { CommandLine: 'npm test' } },
  });
  assert.equal(r2.tracked, false);
  assert.equal(mgr.stats.sameChatSkipped, 2);

  mgr.setActiveConversation('', 'overlay');
  assert.equal(mgr.snapshot().activeConversationId, '');
  mgr.dispose();
});

test('fast sandboxed tools are auto-canceled by PostToolUse before dwell expires (zero false popups)', async () => {
  const settings = { ...DEFAULT_SETTINGS, dwellHighRiskMs: 120, dwellNormalMs: 120 };
  const mgr = new AlertManager({ getSettings: () => settings });
  mgr.setActiveConversation('conv-active', 'overlay');

  await mgr.onPreToolUse({
    conversationId: 'conv-bg',
    toolCall: { id: 'tc-fast', name: 'run_command', args: { CommandLine: 'echo ok' } },
  });
  // Finishes in 20ms -> before 120ms dwell
  await new Promise((r) => setTimeout(r, 20));
  mgr.onPostToolUse({
    conversationId: 'conv-bg',
    toolCall: { id: 'tc-fast', name: 'run_command' },
  });

  await new Promise((r) => setTimeout(r, 140));
  assert.equal(mgr.snapshot().alerts.length, 0);
  assert.equal(mgr.stats.autoCompletedBeforeAlert, 1);
  assert.equal(mgr.stats.alertsShown, 0);
  mgr.dispose();
});

test('waiting background tool alerts after dwell, supports one-click jump & round-trip return', async () => {
  const settings = { ...DEFAULT_SETTINGS, dwellHighRiskMs: 40, dwellNormalMs: 80, autoReturnPill: true };
  const mgr = new AlertManager({
    getSettings: () => settings,
    resolveTitle: async (id) => (id === 'conv-bg' ? 'Background Deploy' : 'Current Coding Chat'),
  });
  mgr.setActiveConversation('conv-active', 'overlay');

  await mgr.onPreToolUse({
    conversationId: 'conv-bg',
    toolCall: { id: 'tc-wait', name: 'run_command', args: { CommandLine: 'git push origin main', BypassSandbox: true } },
  });
  await new Promise((r) => setTimeout(r, 70));

  const snap1 = mgr.snapshot();
  assert.equal(snap1.alerts.length, 1);
  assert.equal(snap1.alerts[0].conversationTitle, 'Background Deploy');

  // User clicks Jump to Native Prompt
  const jump = await mgr.prepareJump('conv-bg', { fromConversationId: 'conv-active' });
  assert.equal(jump.ok, true);
  assert.equal(jump.targetConversationId, 'conv-bg');
  assert.equal(mgr.snapshot().alerts.length, 0);
  assert.equal(mgr.snapshot().returnTarget.conversationId, 'conv-active');
  assert.equal(mgr.snapshot().returnTarget.conversationTitle, 'Current Coding Chat');
  assert.equal(mgr.snapshot().returnTarget.completed, false);

  // User approves native prompt -> PostToolUse fires -> return pill marks completed
  mgr.onPostToolUse({ conversationId: 'conv-bg', toolCall: { id: 'tc-wait', name: 'run_command' } });
  assert.equal(mgr.snapshot().returnTarget.completed, true);

  // User clicks Return Pill
  const ret = mgr.consumeReturn();
  assert.equal(ret.ok, true);
  assert.equal(ret.targetConversationId, 'conv-active');
  assert.equal(mgr.snapshot().returnTarget, null);
  mgr.dispose();
});

test('visiting the waiting conversation or Stop event clears alerts automatically', async () => {
  const settings = { ...DEFAULT_SETTINGS, dwellHighRiskMs: 0 };
  const mgr = new AlertManager({ getSettings: () => settings });
  mgr.setActiveConversation('conv-active', 'overlay');

  await mgr.onPreToolUse({
    conversationId: 'conv-bg-1',
    toolCall: { id: 'tc-a', name: 'run_command', args: { CommandLine: 'npm run deploy', BypassSandbox: true } },
  });
  assert.equal(mgr.snapshot().alerts.length, 1);

  mgr.setActiveConversation('conv-bg-1', 'overlay');
  assert.equal(mgr.snapshot().alerts.length, 0);

  await mgr.onPreToolUse({
    conversationId: 'conv-bg-2',
    toolCall: { id: 'tc-b', name: 'run_command', args: { CommandLine: 'npm run deploy', BypassSandbox: true } },
  });
  assert.equal(mgr.snapshot().alerts.length, 1);

  mgr.onStop({ conversationId: 'conv-bg-2', terminationReason: 'USER_CANCELED' });
  assert.equal(mgr.snapshot().alerts.length, 0);
  mgr.dispose();
});

test('fails quiet when no active window has reported yet, alerts on idle chat, and tracks multiple windows', async () => {
  const settings = { ...DEFAULT_SETTINGS, crossConversationOnly: true, dwellHighRiskMs: 0 };
  const mgr = new AlertManager({ getSettings: () => settings });

  // 1. Before any overlay reports, never risk popping up in the active conversation
  const unknownRes = await mgr.onPreToolUse({
    conversationId: 'conv-A',
    toolCall: { id: 'tc-u1', name: 'run_command', args: { CommandLine: 'git push', BypassSandbox: true } },
  });
  assert.equal(unknownRes.tracked, false);
  assert.equal(unknownRes.reason, 'active_window_unknown');
  assert.equal(mgr.snapshot().alerts.length, 0);

  // 2. Idle / home page reports '' -> background chat DOES pop up
  mgr.setActiveConversation('', 'overlay', 'win-1');
  const idleRes = await mgr.onPreToolUse({
    conversationId: 'conv-A',
    toolCall: { id: 'tc-i1', name: 'run_command', args: { CommandLine: 'git push', BypassSandbox: true } },
  });
  assert.equal(idleRes.alerted, true);
  assert.equal(mgr.snapshot().alerts.length, 1);

  // 3. Multi-window: win-1 views conv-A (uppercase variant), win-2 views conv-B
  mgr.setActiveConversation('CONV-A', 'overlay', 'win-1');
  assert.equal(mgr.snapshot().alerts.length, 0); // auto-cleared on visit!
  mgr.setActiveConversation('conv-B', 'overlay', 'win-2');

  const skipA = await mgr.onPreToolUse({
    conversationId: 'conv-a',
    toolCall: { id: 'tc-m1', name: 'run_command', args: { CommandLine: 'git push', BypassSandbox: true } },
  });
  assert.equal(skipA.reason, 'same_conversation');

  const alertC = await mgr.onPreToolUse({
    conversationId: 'conv-C',
    toolCall: { id: 'tc-m2', name: 'run_command', args: { CommandLine: 'git push', BypassSandbox: true } },
  });
  assert.equal(alertC.alerted, true);

  // Closing win-1 stops suppressing conv-a (win-2 is still viewing conv-B)
  mgr.removeActiveWindow('win-1');
  mgr.setActiveConversation('conv-B', 'overlay', 'win-2');
  const alertAAfterClose = await mgr.onPreToolUse({
    conversationId: 'conv-a',
    toolCall: { id: 'tc-m3', name: 'run_command', args: { CommandLine: 'git push', BypassSandbox: true } },
  });
  assert.equal(alertAAfterClose.alerted, true);
  mgr.dispose();
});

test('4-scene context routing: source chat silent, other/idle overlay, desktop toast, iframe guard, and live transitions', async () => {
  let osForeground = false; // simulated OS foreground probe result
  const settings = {
    ...DEFAULT_SETTINGS,
    crossConversationOnly: true,
    desktopNotifications: true,
    dwellHighRiskMs: 0,
  };
  const mgr = new AlertManager({
    getSettings: () => settings,
    probeOsForeground: async () => osForeground,
  });

  // Scene 1: Focused on source chat -> silent ('none')
  mgr.setActiveConversation('conv-src', 'overlay', 'win-1', { focused: true, visible: true });
  assert.equal(await mgr.resolveDeliveryChannel('conv-src'), 'none');

  // Scene 2: Focused on another working chat -> 'overlay'
  assert.equal(await mgr.resolveDeliveryChannel('conv-other'), 'overlay');

  // Scene 3: Focused on idle/home chat '' -> 'overlay'
  mgr.setActiveConversation('', 'overlay', 'win-1', { focused: true, visible: true });
  assert.equal(await mgr.resolveDeliveryChannel('conv-src'), 'overlay');

  // Scene 4a: On Desktop / minimized (even though last chat was conv-src!) -> 'desktop'
  osForeground = false;
  mgr.setActiveConversation('conv-src', 'overlay', 'win-1', { focused: false, visible: false });
  assert.equal(await mgr.resolveDeliveryChannel('conv-src'), 'desktop');

  const deskRes = await mgr.onPreToolUse({
    conversationId: 'conv-src',
    toolCall: { id: 'tc-desk', name: 'run_command', args: { CommandLine: 'git push', BypassSandbox: true } },
  });
  assert.equal(deskRes.alerted, true);
  assert.equal(deskRes.deliveryChannel, 'desktop');
  assert.equal(mgr.snapshot().alerts.length, 1);
  assert.equal(mgr.snapshot().alerts[0].deliveryChannel, 'desktop');

  // Scene 4b: DOM blurred inside Antigravity iframe while OS says Antigravity IS foreground -> stays in-app ('none' on source chat, 'overlay' on other)
  osForeground = true;
  assert.equal(await mgr.resolveDeliveryChannel('conv-src'), 'none');
  assert.equal(await mgr.resolveDeliveryChannel('conv-other'), 'overlay');

  // Live transition: Scene 4 -> Scene 1 (user activates Antigravity already on conv-src) -> auto-clears!
  mgr.setActiveConversation('conv-src', 'overlay', 'win-1', { focused: true, visible: true });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mgr.snapshot().alerts.length, 0);

  // Live transition: Scene 2 ('overlay') -> Scene 4 ('desktop') -> back to Scene 2 ('overlay')
  const bgAlert = await mgr.onPreToolUse({
    conversationId: 'conv-bg',
    toolCall: { id: 'tc-trans', name: 'run_command', args: { CommandLine: 'git push', BypassSandbox: true } },
  });
  assert.equal(bgAlert.deliveryChannel, 'overlay');

  osForeground = false;
  mgr.setActiveConversation('conv-src', 'overlay', 'win-1', { focused: false, visible: true });
  await mgr.reconcileDelivery();
  assert.equal(mgr.snapshot().alerts[0].deliveryChannel, 'desktop');

  osForeground = true;
  mgr.setActiveConversation('conv-src', 'overlay', 'win-1', { focused: true, visible: true });
  await mgr.reconcileDelivery();
  assert.equal(mgr.snapshot().alerts[0].deliveryChannel, 'overlay');
  mgr.dispose();

  // Scene 4c: No CDP overlay attached at all
  const headlessMgr = new AlertManager({
    getSettings: () => settings,
    probeOsForeground: async () => osForeground,
  });
  osForeground = false;
  assert.equal(await headlessMgr.resolveDeliveryChannel('conv-bg'), 'desktop');
  osForeground = true;
  assert.equal(await headlessMgr.resolveDeliveryChannel('conv-bg'), 'none');
  headlessMgr.dispose();
});

test('CDP target filter matches versioned main.js and loopback targets only', () => {
  assert.ok(APP_DOCUMENT.includes('script[src^="/main.js?"]'));
  assert.equal(
    isAntigravityAppTarget(
      { type: 'page', url: 'http://127.0.0.1:5000/c/abc', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/1' },
      9222
    ),
    true
  );
  assert.equal(
    isAntigravityAppTarget(
      { type: 'page', url: 'https://evil.example.com/', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/1' },
      9222
    ),
    false
  );
});

test('defaults both in-app overlay and desktop toast to bottom-right', () => {
  assert.deepEqual(DEFAULT_SETTINGS.overlayPosition, { corner: 'bottom-right', offsetX: 20, offsetY: 20 });
  assert.equal(DEFAULT_SETTINGS.desktopCorner, 'bottom-right');
});

test('onSessionStart warms conversation title asynchronously and tracks sessionsWarmed', async () => {
  const warmed = [];
  const mgr = new AlertManager({
    getSettings: () => DEFAULT_SETTINGS,
    resolveTitle: async (id) => {
      warmed.push(id);
      return `Warm(${id})`;
    },
  });
  const res = mgr.onSessionStart({ conversationId: 'conv-warm-1' });
  assert.equal(res.ok, true);
  assert.equal(res.warmed, true);
  assert.equal(mgr.stats.sessionsWarmed, 1);
  assert.equal(mgr.stats.totalEvents, 1);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(warmed, ['conv-warm-1']);
  mgr.dispose();
});

test('OverlayBridge uses adaptive polling intervals and caches overlay script across unchanged mtimes', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'agy-rp-cache-'));
  const jsPath = join(tmp, 'overlay.js');
  const cssPath = join(tmp, 'overlay.css');
  writeFileSync(jsPath, 'console.log("v1");', 'utf8');
  writeFileSync(cssPath, ':host{color:#000}', 'utf8');
  try {
    const bridge = new OverlayBridge({
      overlayBundlePath: jsPath,
      overlayCssPath: cssPath,
      intervalMs: 1000,
      idleIntervalMs: 8000,
      paneOnlyIntervalMs: 15000,
    });

    assert.equal(bridge.getNextPollDelayMs(), 1000);
    bridge.health = { state: 'pane_only', windows: 0, message: '' };
    assert.equal(bridge.getNextPollDelayMs(), 15000);
    bridge.health = { state: 'mounted', windows: 1, message: '' };
    bridge.sessions.set('ws://mock', {});
    assert.equal(bridge.getNextPollDelayMs(), 8000);

    const s1 = bridge.loadOverlayScript();
    const s2 = bridge.loadOverlayScript();
    assert.equal(s1, s2);
    assert.ok(s1.includes('console.log("v1");'));
    assert.ok(s1.includes(':host{color:#000}'));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('tombstone prevents ghost alert when PostToolUse or Stop arrives during async PreToolUse awaits', async () => {
  const settings = { ...DEFAULT_SETTINGS, dwellHighRiskMs: 0, dwellNormalMs: 0 };
  let releaseTitle;
  const mgr = new AlertManager({
    getSettings: () => settings,
    resolveTitle: () => new Promise((r) => { releaseTitle = () => r('Slow Chat'); }),
  });
  mgr.setActiveConversation('conv-active', 'overlay');

  // Start PreToolUse that blocks awaiting resolveTitle
  const pendingPre = mgr.onPreToolUse({
    conversationId: 'conv-bg',
    toolCall: { id: 'tc-race', name: 'run_command', args: { CommandLine: 'git push', BypassSandbox: true } },
  });
  await new Promise((r) => setTimeout(r, 15));

  // Tool finishes BEFORE resolveTitle resolves!
  mgr.onPostToolUse({ conversationId: 'conv-bg', toolCall: { id: 'tc-race', name: 'run_command' } });
  releaseTitle();
  const res1 = await pendingPre;
  assert.equal(res1.tracked, false);
  assert.equal(res1.reason, 'already_completed');
  assert.equal(mgr.snapshot().alerts.length, 0);

  // Stop arriving mid-flight also suppresses ghost alert
  let releaseTitle2;
  mgr.resolveTitle = () => new Promise((r) => { releaseTitle2 = () => r('Slow Chat 2'); });
  const pendingPre2 = mgr.onPreToolUse({
    conversationId: 'conv-bg-stop',
    toolCall: { id: 'tc-stop-race', name: 'run_command', args: { CommandLine: 'git push', BypassSandbox: true } },
  });
  await new Promise((r) => setTimeout(r, 15));
  mgr.onStop({ conversationId: 'conv-bg-stop' });
  releaseTitle2();
  const res2 = await pendingPre2;
  assert.equal(res2.tracked, false);
  assert.equal(res2.reason, 'already_completed');
  assert.equal(mgr.snapshot().alerts.length, 0);
  mgr.dispose();
});

test('nameless PostToolUse does not clear an active alert with a distinct toolCallId', async () => {
  const settings = { ...DEFAULT_SETTINGS, dwellHighRiskMs: 0 };
  const mgr = new AlertManager({ getSettings: () => settings });
  mgr.setActiveConversation('conv-active', 'overlay');

  await mgr.onPreToolUse({
    conversationId: 'conv-bg',
    toolCall: { id: 'tc-real-123', name: 'run_command', args: { CommandLine: 'npm run deploy', BypassSandbox: true } },
  });
  assert.equal(mgr.snapshot().alerts.length, 1);

  mgr.onPostToolUse({ conversationId: 'conv-bg', toolCall: { name: 'run_command' } });
  assert.equal(mgr.snapshot().alerts.length, 1);
  mgr.dispose();
});

test('defaults dwellNormalMs to 8000 and migrates legacy 2500 setting cleanly', () => {
  assert.equal(DEFAULT_SETTINGS.dwellNormalMs, 8000);
  const tmp = mkdtempSync(join(tmpdir(), 'agy-rp-migrate-'));
  const file = join(tmp, 'settings.json');
  try {
    writeFileSync(file, JSON.stringify({ dwellNormalMs: 2500, enabled: true }), 'utf8');
    const store = new SettingsStore(file);
    assert.equal(store.value.dwellNormalMs, 8000);
    // Reload keeps explicit user value once schemaVersion=2 is written
    store.patch({ dwellNormalMs: 2500 });
    const reloaded = new SettingsStore(file);
    assert.equal(reloaded.value.dwellNormalMs, 2500);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('per-conversation plugin grants auto-allow safe calls, persist across Stop, and enforce hard safety lock', async () => {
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
  const mgr = new AlertManager({
    getSettings: () => DEFAULT_SETTINGS,
    getPluginCatalog: () => catalog,
  });
  mgr.setActiveConversation('conv-1', 'overlay');
  mgr.setPluginGrant('conv-1', 'plugin:agy-fast', true);
  mgr.setPluginGrant('conv-1', 'builtin:run_command', true);

  // Even on active conversation and for MCP read-only tools -> decision: 'allow'
  const allowedMcp = await mgr.onPreToolUse({
    conversationId: 'conv-1',
    toolCall: { id: 'tc-m1', name: 'mcp_agy-fast_fast_batch_search', args: { queries: [] } },
  });
  assert.equal(allowedMcp.decision, 'allow');
  assert.equal(mgr.stats.autoAllowedCount, 1);

  // Safe sandboxed command -> allowed
  const allowedCmd = await mgr.onPreToolUse({
    conversationId: 'conv-1',
    toolCall: { id: 'tc-c1', name: 'run_command', args: { CommandLine: 'npm test', BypassSandbox: false } },
  });
  assert.equal(allowedCmd.decision, 'allow');

  // Grants persist across Stop
  mgr.onStop({ conversationId: 'conv-1' });
  const allowedAfterStop = await mgr.onPreToolUse({
    conversationId: 'conv-1',
    toolCall: { id: 'tc-c2', name: 'run_command', args: { CommandLine: 'npm test', BypassSandbox: false } },
  });
  assert.equal(allowedAfterStop.decision, 'allow');

  // Hard safety lock: BypassSandbox=true NEVER auto-allows
  const bypassRes = await mgr.onPreToolUse({
    conversationId: 'conv-1',
    toolCall: { id: 'tc-b1', name: 'run_command', args: { CommandLine: 'npm test', BypassSandbox: true } },
  });
  assert.notEqual(bypassRes.decision, 'allow');

  // Hard safety lock: critical command NEVER auto-allows
  const critRes = await mgr.onPreToolUse({
    conversationId: 'conv-1',
    toolCall: { id: 'tc-crit', name: 'run_command', args: { CommandLine: 'rm -rf /tmp/x', BypassSandbox: false } },
  });
  assert.notEqual(critRes.decision, 'allow');

  // Different conversation is NOT granted
  const otherConv = await mgr.onPreToolUse({
    conversationId: 'conv-2',
    toolCall: { id: 'tc-o1', name: 'mcp_agy-fast_fast_apply_edits', args: { edits: [] } },
  });
  assert.notEqual(otherConv.decision, 'allow');

  // Disable grant -> returns to normal
  mgr.setPluginGrant('conv-1', 'plugin:agy-fast', false);
  const offRes = await mgr.onPreToolUse({
    conversationId: 'conv-1',
    toolCall: { id: 'tc-off', name: 'mcp_agy-fast_fast_apply_edits', args: { edits: [] } },
  });
  assert.notEqual(offRes.decision, 'allow');
  mgr.dispose();
});
