#!/usr/bin/env node
// Non-blocking lifecycle notifier hook for agy-review-popup v2.
// Strict guarantee: NEVER blocks, NEVER opens a duplicate permission dialog,
// NEVER overrides Antigravity native security prompts or other hooks.
// Always emits `{}` on stdout so Antigravity handles permissions natively.
import { existsSync, readFileSync } from 'node:fs';
import { resolvePluginPaths } from '../src/server/paths.mjs';
import { isQuickReadOnlyTool } from '../src/server/risk.mjs';

function emitPass() {
  process.stdout.write('{}\n');
}

async function readStdin() {
  return new Promise((resolve) => {
    const chunks = [];
    process.stdin.on('data', (c) => chunks.push(c));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', () => resolve(''));
  });
}

function normalizeEvent(rawName) {
  const s = String(rawName || '').trim().toLowerCase();
  if (s === 'pretooluse' || s === 'pre_tool_use') return 'pre_tool_use';
  if (s === 'posttooluse' || s === 'post_tool_use') return 'post_tool_use';
  if (s === 'stop') return 'stop';
  return '';
}

async function main() {
  const raw = (await readStdin()).trim();
  if (!raw) {
    emitPass();
    return;
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    emitPass();
    return;
  }

  const event = normalizeEvent(payload?.hookEventName);
  if (!event) {
    emitPass();
    return;
  }

  // Fast-path (<5ms) skip for purely read-only tool calls.
  if (event === 'pre_tool_use' || event === 'post_tool_use') {
    const toolCall = payload?.toolCall && typeof payload.toolCall === 'object' ? payload.toolCall : {};
    const toolName = String(toolCall.name || '');
    const args = toolCall.args && typeof toolCall.args === 'object' ? toolCall.args : {};
    if (isQuickReadOnlyTool(toolName, args)) {
      emitPass();
      return;
    }
  }

  const { runtimeFile } = resolvePluginPaths(process.env);
  if (!existsSync(runtimeFile)) {
    emitPass();
    return;
  }

  let runtime;
  try {
    runtime = JSON.parse(readFileSync(runtimeFile, 'utf8'));
  } catch {
    emitPass();
    return;
  }

  const port = Number(runtime?.port);
  const token = String(runtime?.token || '');
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !token) {
    emitPass();
    return;
  }

  const timeoutMs = Math.max(300, Math.min(2500, Number(process.env.AGY_REVIEW_HOOK_TIMEOUT_MS) || 1200));

  try {
    await fetch(`http://127.0.0.1:${port}/api/hook/event`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-review-popup-token': token,
      },
      body: JSON.stringify({ event, payload }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    // Non-fatal: sidecar offline or restarting never disrupts Antigravity.
  }

  emitPass();
}

main().catch(() => {
  emitPass();
});
