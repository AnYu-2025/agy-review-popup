import React, { useEffect, useState } from 'react';
import { STRINGS } from '../../shared/i18n';
import type { ApprovalAlert, LanguageCode } from '../../shared/types';

interface ReviewCardProps {
  item: ApprovalAlert;
  language: LanguageCode;
  compact?: boolean;
  onJump: (conversationId: string) => void | Promise<void>;
  onDismiss: (id: string) => void | Promise<void>;
}

export const ReviewCard: React.FC<ReviewCardProps> = ({
  item,
  language,
  compact = false,
  onJump,
  onDismiss,
}) => {
  const t = STRINGS[language] || STRINGS['zh-CN'];
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (!item || !item.risk) return null;

  const elapsedSec = Math.max(0, Math.floor((now - (item.startedAt || now)) / 1000));
  const warnings = Array.isArray(item.risk.warnings) ? item.risk.warnings : [];
  const level = item.risk.level || 'medium';
  const title = item.conversationTitle || (item.conversationId ? item.conversationId.slice(0, 8) : 'Chat');

  const handleJump = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onJump(item.conversationId);
    } finally {
      setBusy(false);
    }
  };

  const handleDismiss = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onDismiss(item.id);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article
      className={`rp-card rp-risk-${level} ${compact ? 'rp-card-compact' : ''}`}
      data-testid={`alert-card-${item.id}`}
    >
      <div className="rp-card-header">
        <div className="rp-chat-meta">
          <span className="rp-chat-badge" title={item.conversationId}>
            {title}
          </span>
          <span className="rp-tool-pill">{item.toolName}</span>
        </div>
        <span className={`rp-risk-badge rp-risk-badge-${level}`}>
          {t.riskLabel[level] || level}
        </span>
      </div>

      <div className="rp-card-summary">{item.risk.summary}</div>

      {warnings.length > 0 && (
        <ul className="rp-warning-list">
          {warnings.slice(0, 2).map((w) => (
            <li key={w} className="rp-warning-item">
              ⚠ {w}
            </li>
          ))}
        </ul>
      )}

      {!compact && item.risk.detail && (
        <pre className="rp-code-preview">{item.risk.detail}</pre>
      )}

      {!compact && item.cwd && (
        <div className="rp-meta-line">
          <span className="rp-meta-label">{t.workingDir}:</span>
          <span className="rp-meta-value" title={item.cwd}>{item.cwd}</span>
        </div>
      )}

      <div className="rp-elapsed-row">
        <span className="rp-pulse-dot" />
        <span className="rp-countdown-text">{t.waitingElapsed(elapsedSec)}</span>
      </div>

      <div className="rp-actions-inline">
        <button
          type="button"
          className="rp-btn rp-btn-primary rp-btn-flex"
          disabled={busy}
          onClick={handleJump}
        >
          {t.jumpToNative}
        </button>
        <button
          type="button"
          className="rp-btn rp-btn-ghost"
          disabled={busy}
          onClick={handleDismiss}
        >
          {t.dismiss}
        </button>
      </div>
    </article>
  );
};
