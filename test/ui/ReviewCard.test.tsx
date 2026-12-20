import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '../../src/ui/components/ErrorBoundary';
import { ReviewCard } from '../../src/ui/components/ReviewCard';
import type { ApprovalAlert } from '../../src/shared/types';

function makeAlert(overrides: Partial<ApprovalAlert> = {}): ApprovalAlert {
  const now = Date.now();
  return {
    id: 'alert-1',
    startedAt: now - 3000,
    alertedAt: now,
    conversationId: 'conv-bg-1234',
    conversationTitle: 'Backend Migration Chat',
    stepIdx: 4,
    toolCallId: 'tool-1',
    toolName: 'run_command',
    cwd: 'C:\\repo\\app',
    modelName: 'Gemini 4 Neon',
    lastUserInput: 'Deploy build',
    args: { CommandLine: 'npm run deploy', BypassSandbox: true },
    risk: {
      level: 'high',
      readOnly: false,
      likelyNeedsNativeApproval: true,
      allowRemember: false,
      summary: 'Run deployment command',
      detail: 'npm run deploy',
      warnings: ['BypassSandbox=true (runs outside terminal sandbox)'],
      signature: 'run_command:npm:run',
    },
    ...overrides,
  };
}

describe('ReviewCard (v2 Native Alert Card)', () => {
  it('renders source conversation title, warning, and triggers one-click jump without duplicate allow/deny buttons', async () => {
    const onJump = vi.fn();
    const onDismiss = vi.fn();
    render(<ReviewCard item={makeAlert()} language="zh-CN" onJump={onJump} onDismiss={onDismiss} />);

    expect(screen.getByText('Backend Migration Chat')).toBeInTheDocument();
    expect(screen.getByText(/BypassSandbox/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '允许本次' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '前往原对话点原生确认 →' }));
    await waitFor(() => expect(onJump).toHaveBeenCalledWith('conv-bg-1234'));

    fireEvent.click(screen.getByRole('button', { name: '忽略' }));
    await waitFor(() => expect(onDismiss).toHaveBeenCalledWith('alert-1'));
  });

  it('handles malformed or incomplete alert objects safely without throwing', () => {
    const onJump = vi.fn();
    const onDismiss = vi.fn();
    const { container } = render(
      <ReviewCard item={{} as ApprovalAlert} language="zh-CN" onJump={onJump} onDismiss={onDismiss} />
    );
    expect(container.firstChild).toBeNull();
  });
});

describe('ErrorBoundary', () => {
  it('catches child render crashes cleanly and supports silent isolation in floating overlay', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const Crashy: React.FC = () => {
      throw new Error('Simulated widget crash');
    };
    render(
      <ErrorBoundary language="zh-CN">
        <Crashy />
      </ErrorBoundary>
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();

    const { container } = render(
      <ErrorBoundary language="zh-CN" silentOnError>
        <Crashy />
      </ErrorBoundary>
    );
    expect(container.firstChild).toBeNull();
    spy.mockRestore();
  });
});
