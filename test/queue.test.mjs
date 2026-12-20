import assert from 'node:assert/strict';
import test from 'node:test';
import { ReviewQueue } from '../src/server/queue.mjs';
import { DEFAULT_SETTINGS } from '../src/server/settings.mjs';
import { APP_DOCUMENT, isAntigravityAppTarget } from '../src/server/cdp-overlay.mjs';

test('queue skips same-conversation requests when crossConversationOnly is enabled and refreshes heartbeat', async () => {
  let fakeNow = 100_000;
  let settings = { ...DEFAULT_SETTINGS, crossConversationOnly: true };
  const queue = new ReviewQueue({ getSettings: () => settings, now: () => fakeNow });
  queue.setActiveConversation('conv-A', 'overlay');

  const res = await queue.submit({
    conversationId: 'conv-A',
    toolCall: { name: 'run_command', args: { CommandLine: 'npm test' } },
  });
  assert.equal(res.decision, 'passthrough');
  assert.equal(queue.stats.sameChatSkipped, 1);
  assert.equal(queue.pending.size, 0);

  // Advance 50s and send heartbeat: active conversation stays fresh beyond 60s total
  fakeNow += 50_000;
  queue.setActiveConversation('conv-A', 'overlay');
  fakeNow += 30_000;
  const res2 = await queue.submit({
    conversationId: 'conv-A',
    toolCall: { name: 'run_command', args: { CommandLine: 'npm test' } },
  });
  assert.equal(res2.decision, 'passthrough');
  assert.equal(queue.stats.sameChatSkipped, 2);

  // Navigating away from any conversation clears activeConversationId cleanly
  queue.setActiveConversation('', 'overlay');
  assert.equal(queue.snapshot().activeConversationId, '');
});

test('queue pops up for background conversation, supports allow_session, and blocks remember for critical ops', async () => {
  let settings = { ...DEFAULT_SETTINGS, crossConversationOnly: true, waitTimeoutSec: 30 };
  const queue = new ReviewQueue({
    getSettings: () => settings,
    resolveTitle: async () => 'Background Build Chat',
  });
  queue.setActiveConversation('conv-active', 'overlay');

  // 1. Medium risk background request -> allow_session
  const p1 = queue.submit({
    conversationId: 'conv-bg',
    toolCall: { id: 't1', name: 'run_command', args: { CommandLine: 'npm test' } },
  });
  await new Promise((r) => setTimeout(r, 15));
  const pending1 = queue.snapshot().pending;
  assert.equal(pending1.length, 1);
  assert.equal(pending1[0].conversationTitle, 'Background Build Chat');

  const d1 = queue.decide(pending1[0].id, 'allow_session');
  assert.equal(d1.ok, true);
  assert.equal((await p1).decision, 'allow');

  // 2. Same signature in same background conversation auto-allows via session rule
  const r2 = await queue.submit({
    conversationId: 'conv-bg',
    toolCall: { id: 't2', name: 'run_command', args: { CommandLine: 'npm test --verbose' } },
  });
  assert.equal(r2.decision, 'allow');
  assert.equal(queue.stats.rememberedHits, 1);

  // 3. Critical request cannot be remembered even if allow_session is requested
  const p3 = queue.submit({
    conversationId: 'conv-bg',
    toolCall: { id: 't3', name: 'run_command', args: { CommandLine: 'git push --force origin main' } },
  });
  await new Promise((r) => setTimeout(r, 15));
  const item3 = queue.snapshot().pending[0];
  assert.equal(item3.risk.allowRemember, false);
  const d3 = queue.decide(item3.id, 'allow_session');
  assert.equal(d3.resolution, 'allow_once_high_risk');
  assert.equal((await p3).decision, 'allow');
  assert.equal(queue.snapshot().sessionRules.some((r) => r.signature.includes('push')), false);
});

test('queue fails safe to native ask on timeout and dispose', async () => {
  let settings = { ...DEFAULT_SETTINGS, waitTimeoutSec: 0.08, failSafeMode: 'ask' };
  const queue = new ReviewQueue({ getSettings: () => settings });

  const pTimeout = queue.submit({
    conversationId: 'conv-timeout',
    toolCall: { name: 'write_file', args: { Path: '/tmp/a.txt', Content: 'hi' } },
  });
  const resTimeout = await pTimeout;
  assert.equal(resTimeout.decision, 'ask');
  assert.equal(queue.stats.timedOut, 1);

  settings = { ...DEFAULT_SETTINGS, waitTimeoutSec: 30, failSafeMode: 'ask' };
  const pDispose = queue.submit({
    conversationId: 'conv-dispose',
    toolCall: { name: 'write_file', args: { Path: '/tmp/b.txt', Content: 'hi' } },
  });
  await new Promise((r) => setTimeout(r, 15));
  queue.dispose();
  const resDispose = await pDispose;
  assert.equal(resDispose.decision, 'ask');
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
