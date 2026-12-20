import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../../src/ui/App';
import type { HubStatePayload } from '../../src/shared/types';

function makeState(): HubStatePayload {
  const now = Date.now();
  return {
    version: '3.2.0',
    serverTime: now,
    overlay: { state: 'mounted', windows: 1, message: '' },
    plugins: [
      {
        key: 'plugin:agy-fast',
        id: 'agy-fast',
        kind: 'plugin',
        displayName: 'AGY Fast',
        description: 'Fast batched tools',
        mcpServers: ['fast'],
        toggleable: true,
      },
      {
        key: 'plugin:hagemi-pet-agy',
        id: 'hagemi-pet-agy',
        kind: 'plugin',
        displayName: 'Hagemi Pet',
        description: 'Desktop pet',
        mcpServers: [],
        toggleable: false,
      },
      {
        key: 'builtin:run_command',
        id: 'run_command',
        kind: 'builtin',
        displayName: 'Terminal Commands (Sandbox)',
        displayNameZh: '终端命令（沙盒内）',
        description: 'Allow sandboxed commands',
        descriptionZh: '允许本对话常规沙盒命令',
        mcpServers: [],
        toggleable: true,
      },
    ],
    settings: {
      enabled: true,
      language: 'zh-CN',
      crossConversationOnly: true,
      floatingOverlay: true,
      overlayPosition: { corner: 'bottom-right', offsetX: 20, offsetY: 20 },
      desktopNotifications: true,
      desktopCorner: 'bottom-right',
      dwellHighRiskMs: 1200,
      dwellNormalMs: 8000,
      notifyNormalTools: true,
      alertTtlSec: 300,
      autoReturnPill: true,
      autoSkipReadOnly: true,
      maxHistory: 80,
    },
    queue: {
      activeConversationId: 'conv-current',
      activeConversationSource: 'overlay',
      conversations: [
        { id: 'conv-current', title: 'Current Coding Chat', lastSeenAt: now },
      ],
      grants: {
        'conv-current': ['builtin:run_command'],
      },
      alerts: [
        {
          id: 'a-1',
          startedAt: now - 4000,
          alertedAt: now - 3000,
          conversationId: 'conv-other',
          conversationTitle: 'Other Agent Chat',
          stepIdx: 2,
          toolCallId: 'tc-2',
          toolName: 'run_command',
          cwd: 'C:\\repo',
          modelName: 'Gemini 4 Neon',
          lastUserInput: 'Push branch',
          args: { CommandLine: 'git push origin main', BypassSandbox: true },
          risk: {
            level: 'high',
            readOnly: false,
            likelyNeedsNativeApproval: true,
            summary: 'Push main branch',
            detail: 'git push origin main',
            warnings: ['BypassSandbox=true'],
          },
        },
      ],
      returnTarget: {
        conversationId: 'conv-origin',
        conversationTitle: 'Origin Coding Chat',
        jumpedToConversationId: 'conv-other',
        jumpedToTitle: 'Other Agent Chat',
        jumpedAt: now - 1000,
        completed: true,
      },
      history: [
        {
          id: 'h-1',
          conversationId: 'conv-old',
          conversationTitle: 'Earlier Chat',
          toolName: 'edit_file',
          summary: 'Edit app.ts',
          riskLevel: 'medium',
          resolution: 'jumped',
          resolvedAt: now - 10_000,
        },
      ],
      stats: {
        totalEvents: 4,
        sessionsWarmed: 1,
        autoSkippedReadOnly: 1,
        sameChatSkipped: 0,
        autoCompletedBeforeAlert: 1,
        alertsShown: 2,
        jumpedCount: 1,
        returnedCount: 0,
        dismissedCount: 0,
        autoClearedCount: 0,
      },
    },
  };
}

describe('App (v2 Native Notifier)', () => {
  it('renders waiting alerts, return banner, switches tabs, and preserves data-agi18n-ignore', () => {
    const onJump = vi.fn();
    const onReturn = vi.fn();
    const { container } = render(
      <App initialState={makeState()} disableNetwork onJumpOverride={onJump} onReturnOverride={onReturn} />
    );

    expect(container.querySelector('[data-agi18n-ignore="true"]')).toBeInTheDocument();
    expect(screen.getByText('Other Agent Chat')).toBeInTheDocument();
    expect(screen.getByText(/悬浮提醒已挂载/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /原对话已处理，返回：Origin Coding Chat/ }));
    expect(onReturn).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '前往原对话确认 →' }));
    expect(onJump).toHaveBeenCalledWith('conv-other');

    fireEvent.click(screen.getByRole('tab', { name: '提醒记录' }));
    expect(screen.getByText('Earlier Chat')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: '设置' }));
    expect(screen.getByText(/原生无侵入承诺/)).toBeInTheDocument();
  });

  it('renders plugin permissions tab, toggles grants, and clears grants for current chat', () => {
    const onToggleGrant = vi.fn();
    const onClearGrants = vi.fn();
    render(
      <App
        initialState={makeState()}
        initialTab="permissions"
        disableNetwork
        onToggleGrantOverride={onToggleGrant}
        onClearGrantsOverride={onClearGrants}
      />
    );

    expect(screen.getByText('本对话插件一直允许')).toBeInTheDocument();
    expect(screen.getByText('AGY Fast')).toBeInTheDocument();
    expect(screen.getByText('Hagemi Pet')).toBeInTheDocument();

    const fastSwitch = screen.getByRole('switch', { name: 'AGY Fast' });
    expect(fastSwitch).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(fastSwitch);
    expect(onToggleGrant).toHaveBeenCalledWith('conv-current', 'plugin:agy-fast', true);

    const cmdSwitch = screen.getByRole('switch', { name: '终端命令（沙盒内）' });
    expect(cmdSwitch).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(screen.getByRole('button', { name: '全部关闭' }));
    expect(onClearGrants).toHaveBeenCalledWith('conv-current');
  });

  it('never crashes when receiving an empty or partial state object during startup/reconnect', () => {
    render(<App initialState={{} as unknown as HubStatePayload} initialTab="pending" disableNetwork />);
    expect(screen.getByText('Review Popup')).toBeInTheDocument();
    expect(screen.getByText('当前没有等待确认的后台对话')).toBeInTheDocument();
  });
});
