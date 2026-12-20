import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { DesktopNotifier, encodeToastPayload, parseJsonLine } from '../src/server/desktop-notifier.mjs';

function makeFakeChild() {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.killed = false;
  child.kill = () => {
    child.killed = true;
    queueMicrotask(() => child.emit('close', 1));
  };
  return child;
}

function makeAlert(id = 'a-1', overrides = {}) {
  return {
    id,
    conversationId: 'conv-bg',
    conversationTitle: '中文后台对话',
    toolName: 'run_command',
    startedAt: 1_700_000_000_000,
    risk: {
      level: 'high',
      summary: '执行需要确认的命令',
      detail: 'git push origin main',
      warnings: ['BypassSandbox=true'],
    },
    ...overrides,
  };
}

test('encodes UTF-8 Chinese toast payload safely to Base64 and parses trailing JSON lines', () => {
  const b64 = encodeToastPayload({ title: '中文标题', cmd: 'echo 你好' });
  const decoded = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
  assert.equal(decoded.title, '中文标题');
  assert.equal(decoded.cmd, 'echo 你好');

  assert.deepEqual(parseJsonLine('warning log\n{"action":"jump","id":"x"}\n'), { action: 'jump', id: 'x' });
  assert.equal(parseJsonLine('not json'), null);
});

test('enforces single-instance toast replacement, parses jump/dismiss actions, and supports closeAll', () => {
  const spawned = [];
  const actions = [];
  const notifier = new DesktopNotifier({
    platform: 'win32',
    toastScriptPath: '',
    spawnFn: (cmd, args, opts) => {
      const child = makeFakeChild();
      spawned.push({ cmd, args, opts, child });
      return child;
    },
    onAction: (act) => actions.push(act),
  });

  // First show
  assert.equal(notifier.show(makeAlert('a-1'), { extraCount: 0, corner: 'bottom-right', language: 'zh-CN' }), true);
  assert.equal(spawned.length, 1);

  // Check UTF-8 Base64 payload passed via env
  const decoded = JSON.parse(Buffer.from(spawned[0].opts.env.AGY_TOAST_PAYLOAD_B64, 'base64').toString('utf8'));
  assert.equal(decoded.conversationTitle, '中文后台对话');
  assert.equal(decoded.summary, '执行需要确认的命令');

  // Same alert & extraCount -> no duplicate spawn
  assert.equal(notifier.show(makeAlert('a-1'), { extraCount: 0 }), true);
  assert.equal(spawned.length, 1);

  // New alert replaces previous child cleanly (intentional kill does not trigger circuit breaker)
  assert.equal(notifier.show(makeAlert('a-2'), { extraCount: 1 }), true);
  assert.equal(spawned.length, 2);
  assert.equal(spawned[0].child.killed, true);
  assert.equal(notifier.getHealth().consecutiveFailures, 0);

  // Simulate user clicking Jump on second toast
  spawned[1].child.stdout.emit('data', Buffer.from('{"action":"jump","id":"a-2","conversationId":"conv-bg"}\n'));
  spawned[1].child.emit('close', 0);
  assert.deepEqual(actions, [{ action: 'jump', id: 'a-2', conversationId: 'conv-bg' }]);
  assert.equal(notifier.getHealth().active, false);

  // closeAll terminates active toast immediately
  notifier.show(makeAlert('a-3'));
  notifier.closeAll();
  assert.equal(spawned[2].child.killed, true);
  assert.equal(notifier.getHealth().active, false);
});

test('opens circuit breaker after 3 consecutive unexpected crashes and recovers after cooldown', () => {
  let fakeNow = 10_000;
  const spawned = [];
  const notifier = new DesktopNotifier({
    platform: 'win32',
    toastScriptPath: '',
    now: () => fakeNow,
    spawnFn: () => {
      const child = makeFakeChild();
      spawned.push(child);
      return child;
    },
  });

  for (let i = 0; i < 3; i++) {
    assert.equal(notifier.show(makeAlert(`fail-${i}`)), true);
    spawned[i].emit('close', 2); // unexpected non-zero crash
  }

  assert.equal(notifier.getHealth().circuitOpen, true);
  assert.equal(notifier.show(makeAlert('blocked-by-circuit')), false);

  // Advance past 5-minute cooldown -> allowed again
  fakeNow += 5 * 60_000 + 1;
  assert.equal(notifier.getHealth().circuitOpen, false);
  assert.equal(notifier.show(makeAlert('recovered')), true);
});

test('gracefully no-ops on non-Windows platforms', async () => {
  const notifier = new DesktopNotifier({ platform: 'darwin' });
  assert.equal(notifier.supported, false);
  assert.equal(notifier.show(makeAlert('a-mac')), false);
  assert.equal(await notifier.isAntigravityForeground(), null);
});
