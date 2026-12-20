import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const BUILTIN_PERMISSION_GROUPS = Object.freeze([
  {
    key: 'builtin:run_command',
    id: 'run_command',
    kind: 'builtin',
    displayName: 'Terminal Commands (Sandbox)',
    displayNameZh: '终端命令（沙盒内）',
    description: 'Allow sandboxed run_command calls in this chat (BypassSandbox & critical commands stay locked).',
    descriptionZh: '允许本对话中的常规沙盒命令自动通过（BypassSandbox 沙盒外与极高危命令仍强制确认）。',
    mcpServers: [],
    toolPatterns: ['run_command'],
    toggleable: true,
  },
  {
    key: 'builtin:file_edits',
    id: 'file_edits',
    kind: 'builtin',
    displayName: 'File Write / Edit',
    displayNameZh: '文件写入与编辑',
    description: 'Allow workspace file writes/edits in this chat (sensitive files like .env/config.json stay locked).',
    descriptionZh: '允许本对话中的文件写入与编辑自动通过（.env / 密钥 / 敏感配置仍强制确认）。',
    mcpServers: [],
    toolPatterns: [
      'write_file',
      'edit_file',
      'delete_file',
      'replace_file_content',
      'multi_replace_file_content',
      'write_to_file',
    ],
    toggleable: true,
  },
  {
    key: 'builtin:browser',
    id: 'browser',
    kind: 'builtin',
    displayName: 'Browser Tools',
    displayNameZh: '内置浏览器操作',
    description: 'Allow browser_* tool calls in this chat.',
    descriptionZh: '允许本对话中的浏览器工具调用自动通过。',
    mcpServers: [],
    toolPatterns: ['browser_*'],
    toggleable: true,
  },
  {
    key: 'builtin:workflow',
    id: 'workflow',
    kind: 'builtin',
    displayName: 'Workflow Runner',
    displayNameZh: '工作流执行',
    description: 'Allow run_workflow calls in this chat.',
    descriptionZh: '允许本对话中的工作流执行自动通过。',
    mcpServers: [],
    toolPatterns: ['run_workflow'],
    toggleable: true,
  },
]);

const BUILTIN_FILE_TOOLS = new Set([
  'write_file',
  'edit_file',
  'delete_file',
  'replace_file_content',
  'multi_replace_file_content',
  'write_to_file',
]);

function readJsonSafe(filePath) {
  try {
    if (!existsSync(filePath)) return null;
    const raw = readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function normalizeIdToken(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_');
}

function extractMcpServerNames(obj) {
  if (!obj || typeof obj !== 'object') return [];
  const servers = obj.mcpServers;
  if (!servers || typeof servers !== 'object' || Array.isArray(servers)) return [];
  return Object.keys(servers)
    .map((k) => String(k || '').trim())
    .filter(Boolean);
}

/**
 * Read-only scan of installed plugins under `<geminiDir>/config/plugins`.
 * NEVER reads or modifies `config.json`.
 */
export function discoverInstalledPlugins(pluginsDir, { excludeIds = ['agy-review-popup'] } = {}) {
  const excluded = new Set(excludeIds.map((id) => String(id || '').trim().toLowerCase()));
  const plugins = [];

  if (pluginsDir) {
    let entries = [];
    try {
      if (existsSync(pluginsDir)) {
        entries = readdirSync(pluginsDir, { withFileTypes: true });
      }
    } catch {
      entries = [];
    }

    for (const entry of entries) {
      try {
        if (!entry.isDirectory()) continue;
        const pluginId = String(entry.name || '').trim();
        if (!pluginId || excluded.has(pluginId.toLowerCase())) continue;

        const dir = join(pluginsDir, pluginId);
        const manifest = readJsonSafe(join(dir, 'plugin.json')) || {};
        const mcpConfig = readJsonSafe(join(dir, 'mcp_config.json'));
        const dotMcp = readJsonSafe(join(dir, '.mcp.json'));

        const serverSet = new Set([
          ...extractMcpServerNames(manifest),
          ...extractMcpServerNames(mcpConfig),
          ...extractMcpServerNames(dotMcp),
        ]);
        const mcpServers = [...serverSet];

        const prefixSet = new Set();
        const serverIdSet = new Set();
        if (mcpServers.length > 0) {
          const lowerId = pluginId.toLowerCase();
          const normId = normalizeIdToken(pluginId);
          prefixSet.add(`mcp_${lowerId}_`);
          prefixSet.add(`mcp_${normId}_`);
          for (const srv of mcpServers) {
            const lowerSrv = srv.toLowerCase();
            const normSrv = normalizeIdToken(srv);
            prefixSet.add(`mcp_${lowerId}_${lowerSrv}_`);
            prefixSet.add(`mcp_${normId}_${normSrv}_`);
            serverIdSet.add(lowerSrv);
            serverIdSet.add(`${lowerId}_${lowerSrv}`);
            serverIdSet.add(`${normId}_${normSrv}`);
          }
        }

        plugins.push({
          key: `plugin:${pluginId}`,
          id: pluginId,
          kind: 'plugin',
          displayName: String(manifest.displayName || manifest.name || pluginId),
          description: String(manifest.description || ''),
          version: manifest.version ? String(manifest.version) : '',
          mcpServers,
          mcpPrefixes: [...prefixSet],
          serverIdentifiers: [...serverIdSet],
          toggleable: mcpServers.length > 0,
        });
      } catch {
        // Ignore broken plugin directory safely.
      }
    }
  }

  const toggleablePlugins = plugins
    .filter((p) => p.toggleable)
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
  const otherPlugins = plugins
    .filter((p) => !p.toggleable)
    .sort((a, b) => a.displayName.localeCompare(b.displayName));

  return [...toggleablePlugins, ...otherPlugins, ...BUILTIN_PERMISSION_GROUPS.map((g) => ({ ...g }))];
}

export function matchToolToPluginKey(toolName, args = {}, catalog = []) {
  const name = String(toolName || '').trim();
  const lower = name.toLowerCase();
  if (!lower) return '';

  const list = Array.isArray(catalog) ? catalog : [];

  if (lower === 'call_mcp_tool') {
    const server = String(args?.ServerName || args?.serverName || '').trim().toLowerCase();
    if (!server) return '';
    const normServer = normalizeIdToken(server);
    for (const item of list) {
      if (!item || item.kind !== 'plugin' || !item.toggleable) continue;
      const ids = Array.isArray(item.serverIdentifiers) ? item.serverIdentifiers : [];
      if (ids.some((id) => id === server || normalizeIdToken(id) === normServer)) {
        return item.key;
      }
    }
    return '';
  }

  if (lower.startsWith('mcp_')) {
    const normLower = `mcp_${normalizeIdToken(lower.slice(4))}`;
    let bestKey = '';
    let bestLen = -1;
    for (const item of list) {
      if (!item || item.kind !== 'plugin' || !item.toggleable) continue;
      const prefixes = Array.isArray(item.mcpPrefixes) ? item.mcpPrefixes : [];
      for (const prefix of prefixes) {
        const p = String(prefix || '').toLowerCase();
        if (!p) continue;
        if (lower.startsWith(p) || normLower.startsWith(p)) {
          if (p.length > bestLen) {
            bestLen = p.length;
            bestKey = item.key;
          }
        }
      }
    }
    return bestKey;
  }

  if (lower === 'run_command') return 'builtin:run_command';
  if (BUILTIN_FILE_TOOLS.has(lower)) return 'builtin:file_edits';
  if (lower.startsWith('browser_')) return 'builtin:browser';
  if (lower === 'run_workflow') return 'builtin:workflow';
  return '';
}

export class PluginCatalog {
  constructor(pluginsDir, { ttlMs = 10_000, now = Date.now } = {}) {
    this.pluginsDir = pluginsDir;
    this.ttlMs = ttlMs;
    this.now = now;
    this._cache = null;
    this._loadedAt = 0;
  }

  list(forceRefresh = false) {
    const now = this.now();
    if (!forceRefresh && this._cache && now - this._loadedAt < this.ttlMs) {
      return this._cache;
    }
    this._cache = discoverInstalledPlugins(this.pluginsDir);
    this._loadedAt = now;
    return this._cache;
  }
}
