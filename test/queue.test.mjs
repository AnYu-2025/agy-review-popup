import assert from 'node:assert/strict';
import test from 'node:test';
import { AlertManager } from '../src/server/queue.mjs';
import { DEFAULT_SETTINGS } from '../src/server/settings.mjs';
import { APP_DOCUMENT, isAntigravityAppTarget } from '../src/server/cdp-overlay.mjs';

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
