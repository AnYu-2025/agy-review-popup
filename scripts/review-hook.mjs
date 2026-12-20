#!/usr/bin/env node
// Fail-safe PreToolUse Hook for agy-review-popup.
// Strict guarantee: NEVER hangs, NEVER silently bypasses security on crash,
// and gracefully falls back to Antigravity's native dialog whenever sidecar is offline.
import { existsSync, readFileSync } from 'node:fs';
import { resolvePluginPaths } from '../src/server/paths.mjs';
import { isQuickReadOnlyTool } from '../src/server/risk.mjs';

function emit(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function failSafeOutput(reason = 'Review Popup unavailable; handed off to native prompt.') {
  // Emit valid protojson PreToolUseHookResult: empty object lets Antigravity's native policy decide
  // without adding friction when sidecar isn't running, OR explicit 'ask' when configured.
  const mode = process.env.AGY_REVIEW_HOOK_FAILSAFE === 'ask' ? 'ask' : 'passthrough';
  if (mode === 'ask') {
    emit({ decision: 'ask', reason });
  } else {
    emit({});
  }
}

async function readStdin() {
  return new Promise((resolve) => {
    const chunks = [];
    process.stdin.on('data', (c) => chunks.push(c));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', () => resolve(''));
  });
}

async function main() {
  const raw = (await readStdin()).trim();
  if (!raw) {
    emit({});
    return;
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    failSafeOutput('Malformed hook stdin');
    return;
  }

  const toolCall = payload?.toolCall && typeof payload.toolCall === 'object' ? payload.toolCall : {};
  const toolName = String(toolCall.name || '');
  const args = toolCall.args && typeof toolCall.args === 'object' ? toolCall.args : {};

  // Fast-path (<10ms) for strictly read-only tools so agent reads never pay IPC overhead.
  if (isQuickReadOnlyTool(toolName, args)) {
    emit({});
    return;
  }

  const { runtimeFile } = resolvePluginPaths(process.env);
  if (!existsSync(runtimeFile)) {
    failSafeOutput('Sidecar runtime.json not found');
    return;
  }

  let runtime;
  try {
    runtime = JSON.parse(readFileSync(runtimeFile, 'utf8'));
  } catch {
    failSafeOutput('Invalid runtime.json');
    return;
  }

  const port = Number(runtime?.port);
  const token = String(runtime?.token || '');
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !token) {
    failSafeOutput('Incomplete sidecar runtime metadata');
    return;
  }

  const timeoutMs = Math.max(5000, Math.min(115_000, Number(process.env.AGY_REVIEW_HOOK_TIMEOUT_MS) || 114_000));

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/hook/review`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-review-popup-token': token,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      failSafeOutput(`Sidecar returned HTTP ${res.status}`);
      return;
    }

    const decisionObj = await res.json();
    const decision = String(decisionObj?.decision || 'passthrough');
    const reason = typeof decisionObj?.reason === 'string' ? decisionObj.reason : undefined;

    if (decision === 'allow' || decision === 'deny' || decision === 'ask' || decision === 'force_ask') {
      emit(reason ? { decision, reason } : { decision });
    } else {
      // 'passthrough' -> let Antigravity's native policy handle normally
      emit({});
    }
  } catch {
    failSafeOutput('Sidecar unreachable or request timed out');
  }
}

main().catch(() => {
  failSafeOutput('Unexpected hook error');
});
