#!/usr/bin/env node
// Ultra-lean lifecycle hook for agy-review-popup v3.2.
// Default: emits `{}` so Antigravity handles permissions natively with zero blocking.
// Opt-in grant: emits `{"decision":"allow"}` ONLY when the user explicitly toggled a plugin/tool
// ON for this conversation on the Review Popup permissions page AND Sidecar safety lock passed
// (critical operations & BypassSandbox=true always remain `{}`).
import { existsSync, readFileSync } from 'node:fs';
import { resolveRuntimeCandidates } from '../src/server/paths.mjs';

const MAX_STDIN_BYTES = 512 * 1024;
const READ_ONLY_TOOLS = new Set([
  'read_file',
  'view_file',
  'view_file_outline',
  'view_code_item',
  'list_dir',
  'list_directory',
  'find_by_name',
  'grep_search',
  'code_search',
  'search_web',
  'search_marketplace',
  'list_resources',
  'read_resource',
  'list_plugin_accounts',
  'update_focus',
  'update_steps',
  'mcp_agy-fast_fast_batch_search',
  'mcp_agy-fast_fast_quick_outline',
  'mcp_agy-fast_fast_read_slices',
  'mcp_agy-github_github_github_doctor',
]);

function isQuickReadOnly(toolName, args) {
  if (!toolName) return true;
  if (READ_ONLY_TOOLS.has(toolName)) return true;
  if (toolName === 'mcp_agy-github_github_github_api') {
    const method = String(args?.method || (args?.graphql ? 'POST' : 'GET')).toUpperCase();
    if (method === 'GET' || method === 'HEAD') return true;
    if (args?.graphql && /^\s*query\b/i.test(String(args.graphql))) return true;
  }
  return false;
}

function emitPass() {
  process.stdout.write('{}\n');
}

async function readStdin(timeoutMs = 350) {
  return new Promise((resolve) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    const tryParseComplete = (buf) => {
      const txt = buf.toString('utf8').trim();
      if (!txt.startsWith('{') || !txt.endsWith('}')) return false;
      try {
        JSON.parse(txt);
        return true;
      } catch {
        return false;
      }
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.stdin.off('data', onData);
      process.stdin.off('end', finish);
      process.stdin.off('close', finish);
      process.stdin.off('error', finish);
      process.stdin.pause();
      if (typeof process.stdin.unref === 'function') {
        process.stdin.unref();
      }
      resolve(Buffer.concat(chunks).toString('utf8'));
    };

    const onData = (chunk) => {
      if (settled) return;
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      if (total + buf.length > MAX_STDIN_BYTES) {
        chunks.push(buf.subarray(0, Math.max(0, MAX_STDIN_BYTES - total)));
        finish();
        return;
      }
      chunks.push(buf);
      total += buf.length;
      if (tryParseComplete(Buffer.concat(chunks))) {
        finish();
      }
    };

    const timer = setTimeout(finish, timeoutMs);
    process.stdin.on('data', onData);
    process.stdin.once('end', finish);
    process.stdin.once('close', finish);
    process.stdin.once('error', finish);
    process.stdin.resume();
  });
}

function readCliEvent(argv = process.argv.slice(2)) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--event' && i + 1 < argv.length) {
      return String(argv[i + 1] || '');
    }
  }
  return '';
}

function normalizeEvent(rawName) {
  const s = String(rawName || '').trim().toLowerCase();
  if (s === 'sessionstart' || s === 'session_start') return 'session_start';
  if (s === 'pretooluse' || s === 'pre_tool_use') return 'pre_tool_use';
  if (s === 'posttooluse' || s === 'post_tool_use') return 'post_tool_use';
  if (s === 'stop') return 'stop';
  return '';
}

function parseArgsObject(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {
      return {};
    }
  }
  return {};
}

function normalizePayload(rawPayload) {
  const p = rawPayload && typeof rawPayload === 'object' ? rawPayload : {};
  const rawToolCall =
    p.toolCall && typeof p.toolCall === 'object'
      ? p.toolCall
      : p.tool_call && typeof p.tool_call === 'object'
        ? p.tool_call
        : {};
  const toolName = String(rawToolCall.name || p.tool_name || p.toolName || '');
  const toolArgs = parseArgsObject(rawToolCall.args ?? p.tool_input ?? p.args);
  const toolCall = {
    ...rawToolCall,
    name: toolName,
    args: toolArgs,
  };
  const conversationId = String(p.conversationId || p.conversation_id || '').trim();
  const hookEventName = String(p.hookEventName || p.hook_event_name || '');
  return {
    ...p,
    conversationId,
    hookEventName,
    toolCall,
  };
}

function emitAllow() {
  process.stdout.write('{"decision":"allow"}\n');
}

function isMcpToolCall(toolName) {
  const lower = String(toolName || '').trim().toLowerCase();
  return lower === 'call_mcp_tool' || lower.startsWith('mcp_');
}

async function main() {
  const raw = (await readStdin()).trim();
  if (!raw) {
    emitPass();
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    emitPass();
    return;
  }

  const payload = normalizePayload(parsed);
  const event = normalizeEvent(payload.hookEventName || readCliEvent());
  if (!event) {
    emitPass();
    return;
  }

  // Fast-path (<2ms) skip for purely read-only tool calls.
  // Exception: on pre_tool_use, forward MCP tool calls so user-enabled per-conversation MCP grants can auto-allow.
  if (event === 'pre_tool_use' || event === 'post_tool_use') {
    const toolCall = payload.toolCall && typeof payload.toolCall === 'object' ? payload.toolCall : {};
    const toolName = String(toolCall.name || '');
    const args = toolCall.args && typeof toolCall.args === 'object' ? toolCall.args : {};
    if (isQuickReadOnly(toolName, args) && !(event === 'pre_tool_use' && isMcpToolCall(toolName))) {
      emitPass();
      return;
    }
  }

  const candidates = resolveRuntimeCandidates(process.env);
  const runtimeFile = candidates.find((p) => p && existsSync(p));
  if (!runtimeFile) {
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

  const timeoutMs = Math.max(200, Math.min(2500, Number(process.env.AGY_REVIEW_HOOK_TIMEOUT_MS) || 600));

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/hook/event`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-review-popup-token': token,
      },
      body: JSON.stringify({ event, payload }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (event === 'pre_tool_use' && res.ok) {
      const data = await res.json().catch(() => null);
      if (data && data.decision === 'allow') {
        emitAllow();
        return;
      }
    }
  } catch {
    // Non-fatal: sidecar offline or restarting never disrupts Antigravity.
  }

  emitPass();
}

main().catch(() => {
  emitPass();
});
