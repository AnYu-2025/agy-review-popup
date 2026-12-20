import React, { useEffect, useState } from 'react';
import { STRINGS } from '../../shared/i18n';
import type { DecisionAction, LanguageCode, PendingReview } from '../../shared/types';

interface ReviewCardProps {
  item: PendingReview;
  language: LanguageCode;
  compact?: boolean;
  onDecide: (id: string, action: DecisionAction, reason?: string) => void | Promise<void>;
}

export const ReviewCard: React.FC<ReviewCardProps> = ({ item, language, compact = false, onDecide }) => {
  const t = STRINGS[language];
  const [denyReason, setDenyReason] = useState('');
  const [showReason, setShowReason] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);

  const remainingMs = Math.max(0, item.expiresAt - now);
  const remainingSec = Math.ceil(remainingMs / 1000);
  const pct = item.timeoutMs > 0 ? Math.max(0, Math.min(100, (remainingMs / item.timeoutMs) * 100)) : 0;

  const trigger = async (action: DecisionAction) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onDecide(item.id, action, action === 'deny' ? denyReason.trim() : '');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <article
      className={`rp-card rp-risk-${item.risk.level} ${compact ? 'rp-card-compact' : ''}`}
      data-testid={`review-card-${item.id}`}
    >
      <div className="rp-card-header">
        <div className="rp-chat-meta">
          <span className="rp-chat-badge" title={item.conversationId}>
            {item.conversationTitle || item.conversationId.slice(0, 8)}
          </span>
          <span className="rp-tool-pill">{item.toolName}</span>
        </div>
        <span className={`rp-risk-badge rp-risk-badge-${item.risk.level}`}>
          {t.riskLabel[item.risk.level]}
        </span>
      </div>

      <div className="rp-card-summary">{item.risk.summary}</div>

      {item.risk.warnings.length > 0 && (
        <ul className="rp-warning-list">
          {item.risk.warnings.map((w) => (
            <li key={w} className="rp-warning-item">
              ⚠ {w}
            </li>
          ))}
        </ul>
      )}

      {item.risk.detail && (
        <pre className="rp-code-preview">{item.risk.detail}</pre>
      )}

      {item.cwd && (
        <div className="rp-meta-line">
          <span className="rp-meta-label">{t.workingDir}:</span>
          <span className="rp-meta-value" title={item.cwd}>{item.cwd}</span>
        </div>
      )}

      <div className="rp-countdown-wrap">
        <div className="rp-countdown-bar">
          <div className="rp-countdown-fill" style={{ width: `${pct}%` }} />
        </div>
        <span className="rp-countdown-text">{t.remainingSec(remainingSec)}</span>
      </div>

      {showReason && (
        <div className="rp-deny-box">
          <input
            type="text"
            className="rp-input"
            value={denyReason}
            onChange={(e) => setDenyReason(e.target.value)}
            placeholder={t.denyReasonPlaceholder}
            onKeyDown={(e) => {
              if (e.key === 'Enter') trigger('deny');
            }}
          />
        </div>
      )}

      <div className="rp-actions">
        <button
          type="button"
          className="rp-btn rp-btn-primary"
          disabled={submitting}
          onClick={() => trigger('allow')}
        >
          {t.allowOnce}
        </button>

        <button
          type="button"
          className="rp-btn rp-btn-secondary"
          disabled={submitting || !item.risk.allowRemember}
          title={!item.risk.allowRemember ? t.allowSessionLocked : item.risk.signature}
          onClick={() => trigger('allow_session')}
        >
          {t.allowSession}
        </button>

        <button
          type="button"
          className="rp-btn rp-btn-danger"
          disabled={submitting}
          onClick={() => {
            if (!showReason) {
              setShowReason(true);
            } else {
              trigger('deny');
            }
          }}
        >
          {t.deny}
        </button>

        <button
          type="button"
          className="rp-btn rp-btn-ghost"
          disabled={submitting}
          onClick={() => trigger('handoff')}
        >
          {t.handoff}
        </button>
      </div>
    </article>
  );
};
