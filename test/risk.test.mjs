import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyToolCall, isQuickReadOnlyTool, redactObject, redactText } from '../src/server/risk.mjs';

test('read-only tools are detected on fast path', () => {
  assert.equal(isQuickReadOnlyTool('read_file', { Path: '/a/b.ts' }), true);
  assert.equal(isQuickReadOnlyTool('mcp_agy-fast_fast_batch_search', {}), true);
  assert.equal(isQuickReadOnlyTool('mcp_agy-github_github_github_api', { method: 'GET', endpoint: '/user' }), true);
  assert.equal(isQuickReadOnlyTool('mcp_agy-github_github_github_api', { method: 'DELETE', endpoint: '/repos/a/b' }), false);
  assert.equal(isQuickReadOnlyTool('run_command', { CommandLine: 'npm test' }), false);
});

test('destructive shell commands are classified critical and cannot be remembered', () => {
  const res = classifyToolCall({
    toolName: 'run_command',
    args: { CommandLine: 'git push --force origin main', BypassSandbox: true },
  });
  assert.equal(res.level, 'critical');
  assert.equal(res.allowRemember, false);
  assert.equal(res.likelyNeedsNativeApproval, true);
  assert.equal(res.readOnly, false);
  assert.ok(res.warnings.some((w) => w.includes('BypassSandbox')));
  assert.ok(res.warnings.some((w) => w.includes('force push')));
});

test('sensitive file writes are critical and non-rememberable', () => {
  const res = classifyToolCall({
    toolName: 'write_file',
    args: { Path: 'C:\\repo\\.env', Content: 'SECRET=ghp_12345678901234567890' },
    workspacePaths: ['C:\\repo'],
  });
  assert.equal(res.level, 'critical');
  assert.equal(res.allowRemember, false);
  assert.ok(!res.detail.includes('ghp_12345678901234567890'));
  assert.ok(res.detail.includes('[REDACTED]'));
});

test('normal sandboxed command is medium and rememberable with command prefix signature', () => {
  const res = classifyToolCall({
    toolName: 'run_command',
    args: { CommandLine: 'npm test -- --watch=false', BypassSandbox: false },
  });
  assert.equal(res.level, 'medium');
  assert.equal(res.allowRemember, true);
  assert.equal(res.likelyNeedsNativeApproval, false);
  assert.equal(res.signature, 'run_command:npm:test');
});

test('secret redaction scrubs tokens in strings and nested objects', () => {
  assert.equal(redactText('Authorization: Bearer abcdefghijklmnopqrstuvwx'), 'Authorization: [REDACTED]');
  const scrubbed = redactObject({ apiKey: 'secret123', nested: { header: 'ghp_1234567890abcdefghij' } });
  assert.equal(scrubbed.apiKey, '[REDACTED]');
  assert.equal(scrubbed.nested.header, '[REDACTED]');
});
