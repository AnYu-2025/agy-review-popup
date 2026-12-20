import { isAbsolute, relative, resolve } from 'node:path';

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

const CRITICAL_CMD_PATTERNS = [
  { re: /\brm\s+-[a-z]*r[a-z]*f\b|\brm\s+-[a-z]*f[a-z]*r\b/i, warn: 'Recursive force delete (rm -rf)' },
  { re: /\bRemove-Item\b[^\n]*-Recurse[^\n]*-Force|\bRemove-Item\b[^\n]*-Force[^\n]*-Recurse/i, warn: 'PowerShell recursive force delete' },
  { re: /\bgit\s+push\b[^\n]*(--force|-f\b|--force-with-lease)/i, warn: 'Git force push' },
  { re: /\bgit\s+reset\s+--hard\b/i, warn: 'Git hard reset' },
  { re: /\b(curl|wget|irm|Invoke-RestMethod|Invoke-WebRequest)\b[^\n]*\|\s*(sh|bash|zsh|iex|Invoke-Expression)\b/i, warn: 'Remote script pipe execution' },
  { re: /\b(format|diskpart|bcdedit|shutdown|Restart-Computer)\b/i, warn: 'System/power modification command' },
  { re: /\b(gh\s+auth\s+token|git\s+credential\s+fill|hosts\.yml|mcp_oauth_tokens\.json)\b/i, warn: 'Potential credential/token access' },
  { re: /\b(DROP\s+TABLE|DROP\s+DATABASE|TRUNCATE\s+TABLE)\b/i, warn: 'Destructive database command' },
];

const HIGH_CMD_PATTERNS = [
  { re: /\b(winget|choco|scoop|apt|brew|npm\s+install\s+-g|pip\s+install)\b/i, warn: 'Installs system or global packages' },
  { re: /\b(git\s+push|git\s+branch\s+-D|git\s+tag\s+-d)\b/i, warn: 'Modifies remote or deletes Git refs' },
  { re: /\b(Stop-Process|taskkill|kill\s+-9)\b/i, warn: 'Terminates OS processes' },
  { re: /\b(Set-ExecutionPolicy|reg\s+add|reg\s+delete|sc\.exe)\b/i, warn: 'Modifies Windows registry/services' },
];

const SENSITIVE_FILE_RE = /(?:^|[\\/])(\.env(?:\.[^\\/]+)?|id_rsa|id_ed25519|hosts\.yml|mcp_oauth_tokens\.json|config\.json|hooks\.json)$|\.(pem|key|p12|pfx)$/i;

const SECRET_VALUE_PATTERNS = [
  /(gh[pousr]_[A-Za-z0-9_]{16,})/g,
  /(github_pat_[A-Za-z0-9_]{20,})/g,
  /(AIza[0-9A-Za-z\-_]{24,})/g,
  /(sk-[A-Za-z0-9]{20,})/g,
  /(Bearer\s+[A-Za-z0-9._\-+/=]{16,})/gi,
];

export function redactText(input, maxLen = 2000) {
  let out = String(input ?? '');
  for (const re of SECRET_VALUE_PATTERNS) {
    out = out.replace(re, '[REDACTED]');
  }
  if (out.length > maxLen) {
    out = `${out.slice(0, maxLen)}\n... [truncated ${out.length - maxLen} chars]`;
  }
  return out;
}

export function redactObject(value, depth = 0) {
  if (depth > 5) return '[max-depth]';
  if (typeof value === 'string') return redactText(value, 1200);
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => redactObject(item, depth + 1));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value).slice(0, 30)) {
      if (/token|secret|password|apikey|api_key|authorization/i.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactObject(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

function isOutsideWorkspaces(targetPath, workspacePaths = []) {
  if (!targetPath || !Array.isArray(workspacePaths) || workspacePaths.length === 0) return false;
  const resolvedTarget = resolve(targetPath);
  return !workspacePaths.some((ws) => {
    if (!ws) return false;
    const rel = relative(resolve(ws), resolvedTarget);
    return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
  });
}

function commandSignature(commandLine) {
  const cleaned = String(commandLine || '').trim();
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return 'run_command:empty';
  const bin = tokens[0].replace(/^["']|["']$/g, '').toLowerCase();
  const sub = tokens[1] && !tokens[1].startsWith('-') ? tokens[1].toLowerCase() : '';
  return sub ? `run_command:${bin}:${sub}` : `run_command:${bin}`;
}

export function isQuickReadOnlyTool(toolName, args = {}) {
  if (!toolName) return true;
  if (READ_ONLY_TOOLS.has(toolName)) return true;
  if (toolName === 'mcp_agy-github_github_github_api') {
    const method = String(args?.method || (args?.graphql ? 'POST' : 'GET')).toUpperCase();
    if (method === 'GET' || method === 'HEAD') return true;
    if (args?.graphql && /^\s*query\b/i.test(String(args.graphql))) return true;
  }
  return false;
}

export function classifyToolCall({ toolName = '', args = {}, workspacePaths = [] } = {}) {
  const name = String(toolName || 'unknown_tool');
  const safeArgs = args && typeof args === 'object' ? args : {};
  const warnings = [];

  if (isQuickReadOnlyTool(name, safeArgs)) {
    return {
      level: 'low',
      readOnly: true,
      likelyNeedsNativeApproval: false,
      allowRemember: true,
      summary: `Read-only tool: ${name}`,
      detail: redactText(JSON.stringify(redactObject(safeArgs), null, 2), 800),
      warnings: [],
      signature: `readonly:${name}`,
    };
  }

  let level = 'medium';
  let allowRemember = true;
  let likelyNeedsNativeApproval = false;
  let summary = name;
  let detail = '';
  let signature = `tool:${name}`;

  if (name === 'run_command') {
    const cmd = String(safeArgs.CommandLine || safeArgs.command || '');
    const bypass = Boolean(safeArgs.BypassSandbox);
    summary = safeArgs.toolSummary ? String(safeArgs.toolSummary) : redactText(cmd.split(/\r?\n/)[0] || 'Run shell command', 120);
    detail = redactText(cmd, 1800);
    signature = commandSignature(cmd);

    if (bypass) {
      level = 'high';
      allowRemember = false;
      likelyNeedsNativeApproval = true;
      warnings.push('BypassSandbox=true (runs outside terminal sandbox)');
    }
    for (const rule of HIGH_CMD_PATTERNS) {
      if (rule.re.test(cmd)) {
        if (level === 'medium') level = 'high';
        likelyNeedsNativeApproval = true;
        warnings.push(rule.warn);
      }
    }
    for (const rule of CRITICAL_CMD_PATTERNS) {
      if (rule.re.test(cmd)) {
        level = 'critical';
        allowRemember = false;
        likelyNeedsNativeApproval = true;
        warnings.push(rule.warn);
      }
    }
  } else if (name === 'write_file' || name === 'edit_file') {
    const filePath = String(safeArgs.Path || safeArgs.path || '');
    summary = `${name === 'write_file' ? 'Write' : 'Edit'} ${filePath || 'file'}`;
    signature = `${name}:${filePath ? resolve(filePath).toLowerCase() : 'any'}`;
    if (SENSITIVE_FILE_RE.test(filePath)) {
      level = 'critical';
      allowRemember = false;
      likelyNeedsNativeApproval = true;
      warnings.push('Targets sensitive configuration or credential file');
    } else if (isOutsideWorkspaces(filePath, workspacePaths)) {
      level = 'high';
      likelyNeedsNativeApproval = true;
      warnings.push('File path is outside active workspace');
    }
    if (name === 'edit_file') {
      const edits = Array.isArray(safeArgs.Edits)
        ? safeArgs.Edits
        : [{ Target: safeArgs.Target, Replacement: safeArgs.Replacement }];
      detail = edits
        .slice(0, 5)
        .map((e, i) => `#${i + 1}\n- ${redactText(e?.Target ?? '', 240)}\n+ ${redactText(e?.Replacement ?? '', 240)}`)
        .join('\n\n');
    } else {
      detail = redactText(safeArgs.Content ?? '', 1200);
    }
  } else if (name === 'mcp_agy-fast_fast_apply_edits') {
    const edits = Array.isArray(safeArgs.edits) ? safeArgs.edits : [];
    const paths = edits.map((e) => String(e?.path || '')).filter(Boolean);
    summary = safeArgs.toolSummary || `Batch edit (${paths.length} file${paths.length === 1 ? '' : 's'})`;
    detail = paths.join('\n');
    signature = `apply_edits:${paths.length <= 3 ? paths.join(',') : 'batch'}`;
    if (paths.some((p) => SENSITIVE_FILE_RE.test(p))) {
      level = 'critical';
      allowRemember = false;
      likelyNeedsNativeApproval = true;
      warnings.push('Batch edit includes sensitive config or credential file');
    } else if (paths.some((p) => isOutsideWorkspaces(p, workspacePaths))) {
      level = 'high';
      likelyNeedsNativeApproval = true;
      warnings.push('Batch edit targets path outside workspace');
    }
    if (safeArgs.verify) {
      detail += `\n\nverify: ${redactText(safeArgs.verify, 400)}`;
    }
  } else if (name === 'mcp_agy-fast_fast_run_checks') {
    const cmds = Array.isArray(safeArgs.commands) ? safeArgs.commands : [];
    const combined = cmds.map((c) => String(c?.command || '')).join('\n');
    summary = safeArgs.toolSummary || `Run ${cmds.length} check command(s)`;
    detail = redactText(combined, 1600);
    signature = `run_checks:${cmds.map((c) => commandSignature(c?.command || '')).join('|').slice(0, 120)}`;
    for (const rule of CRITICAL_CMD_PATTERNS) {
      if (rule.re.test(combined)) {
        level = 'critical';
        allowRemember = false;
        likelyNeedsNativeApproval = true;
        warnings.push(rule.warn);
      }
    }
  } else {
    summary = safeArgs.toolSummary ? String(safeArgs.toolSummary) : `Tool call: ${name}`;
    detail = redactText(JSON.stringify(redactObject(safeArgs), null, 2), 1600);
    if (/delete|destroy|drop|purge|force|transfer|secret|publish|merge/i.test(name + ' ' + detail)) {
      level = 'high';
      allowRemember = false;
      likelyNeedsNativeApproval = true;
      warnings.push('Potentially destructive or irreversible external action');
    }
  }

  return {
    level,
    readOnly: false,
    likelyNeedsNativeApproval,
    allowRemember,
    summary,
    detail,
    warnings: [...new Set(warnings)],
    signature,
  };
}
