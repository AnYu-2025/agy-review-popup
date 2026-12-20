import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../../src/ui/App';
import type { HubStatePayload } from '../../src/shared/types';

function makeState(): HubStatePayload {
  const now = Date.now();
  return {
    version: '1.0.0',
    serverTime: now,
    overlay: { state: 'mounted', windows: 1, message: '' },
    settings: {
      enabled: true,
      language: 'zh-CN',
      crossConversationOnly: true,
      failSafeMode: 'ask',
      waitTimeoutSec: 110,
      floatingOverlay: true,
      overlayPosition: { corner: 'top-right', offsetX: 20, offsetY: 56 },
      soundEnabled: true,
      autoSkipReadOnly: true,
      rememberTtlMin: 30,
      maxHistory: 80,
    },
    queue: {
      activeConversationId: 'conv-current',
      activeConversationSource: 'overlay',
      pending: [
        {
          id: 'p-1',
          createdAt: now,
          expiresAt: now + 100_000,
          timeoutMs: 100_000,
          conversationId: 'conv-other',
          conversationTitle: 'Other Agent Chat',
          stepIdx: 2,
          toolCallId: 'tc-2',
          toolName: 'write_file',
          cwd: 'C:\\repo',
          modelName: 'Gemini 4 Neon',
          lastUserInput: 'Create file',
          args: { Path: 'C:\\repo\\demo.ts' },
          risk: {
            level: 'medium',
            readOnly: false,
            allowRemember: true,
            summary: 'Write demo.ts',
            detail: 'export const ok = true;',
            warnings: [],
            signature: 'write_file:demo.ts',
          },
          status: 'pending',
        },
      ],
      sessionRules: [],
      history: [
        {
          id: 'h-1',
          conversationId: 'conv-old',
          conversationTitle: 'Earlier Chat',
          toolName: 'edit_file',
          summary: 'Edit app.ts',
          riskLevel: 'medium',
          decision: 'allow',
          resolution: 'allow',
          resolvedAt: now - 10_000,
        },
      ],
      stats: {
        totalReceived: 2,
        autoPassed: 0,
        rememberedHits: 0,
        sameChatSkipped: 0,
        approved: 1,
        denied: 0,
        handedOff: 0,
        timedOut: 0,
      },
    },
  };
}

describe('App', () => {
  it('renders pending review queue, switches tabs, and marks data-agi18n-ignore for conflict isolation', () => {
    const onDecision = vi.fn();
    const { container } = render(
      <App initialState={makeState()} disableNetwork onDecisionOverride={onDecision} />
    );

    expect(container.querySelector('[data-agi18n-ignore="true"]')).toBeInTheDocument();
    expect(screen.getByText('Other Agent Chat')).toBeInTheDocument();
    expect(screen.getByText(/悬浮层已挂载/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '交回原对话' }));
    expect(onDecision).toHaveBeenCalledWith('p-1', 'handoff', '');

    fireEvent.click(screen.getByRole('tab', { name: '历史记录' }));
    expect(screen.getByText('Earlier Chat')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: '设置与保险' }));
    expect(screen.getByText(/安全声明/)).toBeInTheDocument();
  });
});
