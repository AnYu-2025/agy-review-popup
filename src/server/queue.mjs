import crypto from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { classifyToolCall, redactObject, redactText } from './risk.mjs';

export class ReviewQueue {
  constructor({
    getSettings,
    resolveTitle = async (id) => (id ? `Chat ${String(id).slice(0, 8)}` : 'Unknown'),
    historyFile = '',
    onChange = () => {},
    now = Date.now,
  }) {
    this.getSettings = getSettings;
    this.resolveTitle = resolveTitle;
    this.historyFile = historyFile;
    this.onChange = onChange;
    this.now = now;

    this.pending = new Map(); // id -> { item, resolve, timer }
    this.sessionRules = new Map(); // `${conversationId}::${signature}` -> { conversationId, conversationTitle, signature, toolName, expiresAt }
    this.history = this.loadHistory();
    this.activeConversation = { id: '', source: '', updatedAt: 0 };
    this.stats = {
      totalReceived: 0,
      autoPassed: 0,
      rememberedHits: 0,
      sameChatSkipped: 0,
      approved: 0,
      denied: 0,
      handedOff: 0,
      timedOut: 0,
    };
  }

  loadHistory() {
    if (!this.historyFile) return [];
    try {
      if (!existsSync(this.historyFile)) return [];
      const parsed = JSON.parse(readFileSync(this.historyFile, 'utf8'));
      return Array.isArray(parsed) ? parsed.slice(0, 100) : [];
    } catch {
      return [];
    }
  }

  saveHistory() {
    if (!this.historyFile) return;
    try {
      mkdirSync(dirname(this.historyFile), { recursive: true });
      const tmp = `${this.historyFile}.${process.pid}.tmp`;
      writeFileSync(tmp, `${JSON.stringify(this.history, null, 2)}\n`, 'utf8');
      renameSync(tmp, this.historyFile);
    } catch {
      // Non-fatal persistence failure.
    }
  }

  pruneExpiredRules() {
    const t = this.now();
    let changed = false;
    for (const [key, rule] of this.sessionRules.entries()) {
      if (rule.expiresAt <= t) {
        this.sessionRules.delete(key);
        changed = true;
      }
    }
    return changed;
  }

  setActiveConversation(conversationId, source = 'unknown') {
    const id = String(conversationId || '').trim();
    if (!id) return;
    const changed = this.activeConversation.id !== id;
    this.activeConversation = { id, source, updatedAt: this.now() };
    if (changed) this.emitChange();
  }

  clearSessionRules(conversationId = '') {
    const target = String(conversationId || '').trim();
    let removed = 0;
    for (const [key, rule] of this.sessionRules.entries()) {
      if (!target || rule.conversationId === target) {
        this.sessionRules.delete(key);
        removed++;
      }
    }
    if (removed > 0) this.emitChange();
    return removed;
  }

  clearHistory() {
    this.history = [];
    this.saveHistory();
    this.emitChange();
  }

  recordHistory(entry) {
    const maxHistory = this.getSettings().maxHistory || 80;
    this.history = [entry, ...this.history].slice(0, maxHistory);
    this.saveHistory();
  }

  snapshot() {
    this.pruneExpiredRules();
    return {
      activeConversationId: this.activeConversation.id,
      activeConversationSource: this.activeConversation.source,
      pending: [...this.pending.values()].map((p) => p.item),
      sessionRules: [...this.sessionRules.values()],
      history: this.history.slice(0, 50),
      stats: { ...this.stats },
    };
  }

  emitChange() {
    try {
      this.onChange(this.snapshot());
    } catch {
      // Never let listener failure break queue transitions.
    }
  }

  async submit(rawPayload = {}) {
    this.stats.totalReceived++;
    this.pruneExpiredRules();
    const settings = this.getSettings();
    const conversationId = String(rawPayload.conversationId || '').trim();
    const toolCall = rawPayload.toolCall && typeof rawPayload.toolCall === 'object' ? rawPayload.toolCall : {};
    const toolName = String(toolCall.name || rawPayload.toolName || 'unknown_tool');
    const args = toolCall.args && typeof toolCall.args === 'object' ? toolCall.args : rawPayload.args || {};
    const workspacePaths = Array.isArray(rawPayload.workspacePaths) ? rawPayload.workspacePaths : [];

    if (!settings.enabled) {
      this.stats.autoPassed++;
      return { decision: 'passthrough', reason: 'Review Popup is paused' };
    }

    const risk = classifyToolCall({ toolName, args, workspacePaths });
    if (settings.autoSkipReadOnly && risk.readOnly) {
      this.stats.autoPassed++;
      return { decision: 'passthrough', reason: 'Read-only tool auto-skipped' };
    }

    // Cross-conversation filter: if user is already viewing the exact same conversation,
    // hand off to Antigravity's native in-conversation prompt to prevent duplicate popups.
    const activeFresh = this.activeConversation.id && this.now() - this.activeConversation.updatedAt < 60_000;
    if (
      settings.crossConversationOnly &&
      activeFresh &&
      conversationId &&
      conversationId === this.activeConversation.id &&
      rawPayload.forcePopup !== true
    ) {
      this.stats.sameChatSkipped++;
      return { decision: 'passthrough', reason: 'User is already in the source conversation' };
    }

    // Check per-conversation remembered rule (never allowed for critical/non-rememberable tools).
    const ruleKey = `${conversationId}::${risk.signature}`;
    if (risk.allowRemember && conversationId && this.sessionRules.has(ruleKey)) {
      this.stats.rememberedHits++;
      const title = await this.resolveTitle(conversationId);
      this.recordHistory({
        id: crypto.randomUUID(),
        conversationId,
        conversationTitle: title,
        toolName,
        summary: risk.summary,
        riskLevel: risk.level,
        decision: 'allow',
        resolution: 'remembered',
        resolvedAt: this.now(),
      });
      this.emitChange();
      return { decision: 'allow', reason: `Allowed by conversation rule (${risk.signature})` };
    }

    const conversationTitle = rawPayload.conversationTitle
      ? String(rawPayload.conversationTitle)
      : await this.resolveTitle(conversationId);

    const id = crypto.randomUUID();
    const createdAt = this.now();
    const timeoutMs = (settings.waitTimeoutSec || 110) * 1000;
    const expiresAt = createdAt + timeoutMs;

    const item = {
      id,
      createdAt,
      expiresAt,
      timeoutMs,
      conversationId,
      conversationTitle,
      stepIdx: Number.isFinite(Number(rawPayload.stepIdx)) ? Number(rawPayload.stepIdx) : null,
      toolCallId: String(toolCall.id || ''),
      toolName,
      cwd: String(rawPayload.cwd || ''),
      modelName: String(rawPayload.modelName || ''),
      lastUserInput: redactText(rawPayload.lastUserInput || '', 200),
      args: redactObject(args),
      risk,
      status: 'pending',
    };

    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        this.stats.timedOut++;
        const fallback = this.getSettings().failSafeMode === 'passthrough' ? 'passthrough' : 'ask';
        this.recordHistory({
          id,
          conversationId,
          conversationTitle,
          toolName,
          summary: risk.summary,
          riskLevel: risk.level,
          decision: fallback,
          resolution: 'timeout_failsafe',
          resolvedAt: this.now(),
        });
        this.emitChange();
        resolve({
          decision: fallback,
          reason: 'Review popup timed out; handed off safely to Antigravity native prompt.',
        });
      }, timeoutMs);

      this.pending.set(id, { item, resolve, timer });
      this.emitChange();
    });
  }

  decide(id, action, { reason = '' } = {}) {
    const entry = this.pending.get(id);
    if (!entry) return { ok: false, error: 'Review item not found or already resolved' };
    clearTimeout(entry.timer);
    this.pending.delete(id);

    const { item, resolve } = entry;
    const cleanReason = redactText(reason || '', 300).trim();
    let hookResult;
    let resolution = action;

    if (action === 'allow' || action === 'allow_session') {
      this.stats.approved++;
      if (action === 'allow_session' && item.risk.allowRemember && item.conversationId) {
        const ttlMs = (this.getSettings().rememberTtlMin || 30) * 60_000;
        const ruleKey = `${item.conversationId}::${item.risk.signature}`;
        this.sessionRules.set(ruleKey, {
          conversationId: item.conversationId,
          conversationTitle: item.conversationTitle,
          signature: item.risk.signature,
          toolName: item.toolName,
          expiresAt: this.now() + ttlMs,
        });
      } else if (action === 'allow_session' && !item.risk.allowRemember) {
        resolution = 'allow_once_high_risk';
      }
      hookResult = {
        decision: 'allow',
        reason: cleanReason || 'Approved via Review Popup',
      };
    } else if (action === 'deny') {
      this.stats.denied++;
      hookResult = {
        decision: 'deny',
        reason: cleanReason || 'Denied by user via Review Popup',
      };
    } else if (action === 'handoff') {
      this.stats.handedOff++;
      hookResult = {
        decision: 'ask',
        reason: cleanReason || 'Handed off to native Antigravity review dialog',
      };
    } else {
      // Unknown action: fail safe to ask!
      this.stats.handedOff++;
      resolution = 'invalid_action_failsafe';
      hookResult = {
        decision: 'ask',
        reason: 'Unknown action; handed off to native review dialog',
      };
    }

    this.recordHistory({
      id: item.id,
      conversationId: item.conversationId,
      conversationTitle: item.conversationTitle,
      toolName: item.toolName,
      summary: item.risk.summary,
      riskLevel: item.risk.level,
      decision: hookResult.decision,
      resolution,
      reason: cleanReason,
      resolvedAt: this.now(),
    });
    this.emitChange();
    resolve(hookResult);
    return { ok: true, id, decision: hookResult.decision, resolution };
  }

  dispose() {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      this.pending.delete(id);
      entry.resolve({
        decision: 'ask',
        reason: 'Review Popup sidecar shutting down; falling back to native prompt.',
      });
    }
    this.emitChange();
  }
}
