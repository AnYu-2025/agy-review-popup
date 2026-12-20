import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { discoverInstalledPlugins, matchToolToPluginKey, PluginCatalog } from '../src/server/plugins-discovery.mjs';

test('discoverInstalledPlugins scans MCP and non-MCP plugins, ignores self and corrupt dirs', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'agy-rp-plugins-'));
  try {
    // MCP plugin with mcp_config.json
    const fastDir = join(tmp, 'agy-fast');
    mkdirSync(fastDir, { recursive: true });
    writeFileSync(
      join(fastDir, 'plugin.json'),
      JSON.stringify({ name: 'agy-fast', displayName: 'AGY Fast', version: '1.0.0', description: 'Fast tools' }),
      'utf8'
    );
    writeFileSync(
      join(fastDir, 'mcp_config.json'),
      JSON.stringify({ mcpServers: { fast: { command: 'node' } } }),
      'utf8'
    );

    // Non-MCP plugin
    const petDir = join(tmp, 'hagemi-pet-agy');
    mkdirSync(petDir, { recursive: true });
    writeFileSync(
      join(petDir, 'plugin.json'),
      JSON.stringify({ name: 'hagemi-pet-agy', displayName: 'Hagemi Pet' }),
      'utf8'
    );

    // Self plugin (must be excluded)
    const selfDir = join(tmp, 'agy-review-popup');
    mkdirSync(selfDir, { recursive: true });
    writeFileSync(join(selfDir, 'plugin.json'), JSON.stringify({ name: 'agy-review-popup' }), 'utf8');

    // Corrupt plugin (must not throw)
    const brokenDir = join(tmp, 'broken-plugin');
    mkdirSync(brokenDir, { recursive: true });
    writeFileSync(join(brokenDir, 'plugin.json'), '{not valid json', 'utf8');
    writeFileSync(join(brokenDir, 'mcp_config.json'), '{also invalid', 'utf8');

    const list = discoverInstalledPlugins(tmp);
    const fast = list.find((p) => p.key === 'plugin:agy-fast');
    assert.ok(fast);
    assert.equal(fast.toggleable, true);
    assert.deepEqual(fast.mcpServers, ['fast']);

    const pet = list.find((p) => p.key === 'plugin:hagemi-pet-agy');
    assert.ok(pet);
    assert.equal(pet.toggleable, false);

    assert.equal(list.some((p) => p.id === 'agy-review-popup'), false);
    assert.ok(list.some((p) => p.key === 'builtin:run_command'));
    assert.ok(list.some((p) => p.key === 'builtin:file_edits'));
    assert.ok(list.some((p) => p.key === 'builtin:browser'));
    assert.ok(list.some((p) => p.key === 'builtin:workflow'));

    // Cache helper check
    const catalog = new PluginCatalog(tmp, { ttlMs: 10_000 });
    assert.equal(catalog.list().length, catalog.list().length);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('matchToolToPluginKey maps mcp_*, call_mcp_tool, and built-in groups accurately', () => {
  const catalog = [
    {
      key: 'plugin:agy-fast',
      id: 'agy-fast',
      kind: 'plugin',
      toggleable: true,
      mcpPrefixes: ['mcp_agy-fast_', 'mcp_agy_fast_', 'mcp_agy-fast_fast_', 'mcp_agy_fast_fast_'],
      serverIdentifiers: ['fast', 'agy-fast_fast', 'agy_fast_fast'],
    },
    {
      key: 'plugin:agy-github',
      id: 'agy-github',
      kind: 'plugin',
      toggleable: true,
      mcpPrefixes: ['mcp_agy-github_', 'mcp_agy_github_', 'mcp_agy-github_github_', 'mcp_agy_github_github_'],
      serverIdentifiers: ['github', 'agy-github_github', 'agy_github_github'],
    },
  ];

  assert.equal(matchToolToPluginKey('mcp_agy-fast_fast_apply_edits', {}, catalog), 'plugin:agy-fast');
  assert.equal(matchToolToPluginKey('mcp_agy-fast_fast_batch_search', {}, catalog), 'plugin:agy-fast');
  assert.equal(matchToolToPluginKey('mcp_agy-github_github_github_api', {}, catalog), 'plugin:agy-github');
  assert.equal(matchToolToPluginKey('call_mcp_tool', { ServerName: 'agy-fast_fast' }, catalog), 'plugin:agy-fast');
  assert.equal(matchToolToPluginKey('call_mcp_tool', { ServerName: 'github' }, catalog), 'plugin:agy-github');
  assert.equal(matchToolToPluginKey('run_command', {}, catalog), 'builtin:run_command');
  assert.equal(matchToolToPluginKey('edit_file', {}, catalog), 'builtin:file_edits');
  assert.equal(matchToolToPluginKey('write_file', {}, catalog), 'builtin:file_edits');
  assert.equal(matchToolToPluginKey('browser_click', {}, catalog), 'builtin:browser');
  assert.equal(matchToolToPluginKey('run_workflow', {}, catalog), 'builtin:workflow');
  assert.equal(matchToolToPluginKey('read_file', {}, catalog), '');
});
