import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '../../src/ui/components/ErrorBoundary';
import { ReviewCard } from '../../src/ui/components/ReviewCard';
import type { PendingReview } from '../../src/shared/types';

function makeItem(overrides: Partial<PendingReview> = {}): PendingReview {
  const now = Date.now();
  return {
    id: 'req-1',
    createdAt: now,
    expiresAt: now + 90_000,
    timeoutMs: 90_000,
    conversationId: 'conv-bg-1234',
    conversationTitle: 'Backend Migration Chat',
    stepIdx: 4,
    toolCallId: 'tool-1',
    toolName: 'run_command',
    cwd: 'C:\\repo\\app',
    modelName: 'Gemini 4 Neon',
    lastUserInput: 'Run tests',
    args: { CommandLine: 'npm test' },
    risk: {
      level: 'medium',
      readOnly: false,
      allowRemember: true,
      summary: 'Run unit tests',
      detail: 'npm test',
      warnings: [],
      signature: 'run_command:npm:test',
    },
    status: 'pending',
    ...overrides,
  };
}

describe('ReviewCard', () => {
  it('renders source conversation title, command detail, and triggers allow decision', async () => {
    const onDecide = vi.fn();
    render(<ReviewCard item={makeItem()} language="zh-CN" onDecide={onDecide} />);

    expect(screen.getByText('Backend Migration Chat')).toBeInTheDocument();
    expect(screen.getByText('npm test')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '允许本次' }));
    await waitFor(() => expect(onDecide).toHaveBeenCalledWith('req-1', 'allow', ''));
  });

  it('locks "Allow in Chat" button on critical non-rememberable operations', () => {
    const onDecide = vi.fn();
    const criticalItem = makeItem({
      risk: {
        level: 'critical',
        readOnly: false,
        allowRemember: false,
        summary: 'Force push main',
        detail: 'git push --force origin main',
        warnings: ['Git force push', 'BypassSandbox=true'],
        signature: 'run_command:git:push',
      },
    });
    render(<ReviewCard item={criticalItem} language="zh-CN" onDecide={onDecide} />);

    const rememberBtn = screen.getByRole('button', { name: '本对话同类免审' });
    expect(rememberBtn).toBeDisabled();
    expect(screen.getByText(/Git force push/)).toBeInTheDocument();
  });

  it('supports two-step deny with optional reason and handoff to native', async () => {
    const onDecide = vi.fn();
    render(<ReviewCard item={makeItem()} language="en" onDecide={onDecide} />);

    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));
    const input = screen.getByPlaceholderText(/Optional reason/i);
    fireEvent.change(input, { target: { value: 'Not right now' } });
    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));

    await waitFor(() => expect(onDecide).toHaveBeenCalledWith('req-1', 'deny', 'Not right now'));
  });
});

describe('ErrorBoundary', () => {
  it('catches child render crashes cleanly without taking down the app', () => {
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
    expect(screen.getByText('Simulated widget crash')).toBeInTheDocument();
    spy.mockRestore();
  });
});
