import crypto from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { classifyToolCall, redactObject, redactText } from './risk.mjs';

export class AlertManager {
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

    this.tracked = new Map(); // trackKey -> { timer, item }
    this.alerts = new Map(); // id -> { item, ttlTimer }
    this.history = this.loadHistory();
    this.activeConversation = { id: '', source: '', updatedAt: 0 };
    this.activeWindows = new Map(); // windowKey -> { id, source, updatedAt }
    this.returnTarget = null; // { conversationId, conversationTitle, jumpedToConversationId, jumpedToTitle, jumpedAt, completed }
    this.stats = {
      totalEvents: 0,
      autoSkippedReadOnly: 0,
      sameChatSkipped: 0,
      autoCompletedBeforeAlert: 0,
      alertsShown: 0,
      jumpedCount: 0,
      returnedCount: 0,
      dismissedCount: 0,
      autoClearedCount: 0,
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

  recordHistory(entry) {
    const maxHistory = this.getSettings().maxHistory || 80;
    this.history = [entry, ...this.history].slice(0, maxHistory);
    this.saveHistory();
  }

  clearHistory() {
    this.history = [];
    this.saveHistory();
    this.emitChange();
  }

  snapshot() {
    return {
      activeConversationId: this.activeConversation.id,
      activeConversationSource: this.activeConversation.source,
      alerts: [...this.alerts.values()].map((a) => a.item),
      returnTarget: this.returnTarget ? { ...this.returnTarget } : null,
      history: this.history.slice(0, 50),
      stats: { ...this.stats },
    };
  }

  emitChange() {
    try {
      this.onChange(this.snapshot());
    } catch {
      // Never let listener failure break state transitions.
    }
  }

  normalizeConversationId(value) {
    return String(value || '').trim().toLowerCase();
  }

  hasFreshActiveWindow() {
    const now = this.now();
    if (this.activeConversation.updatedAt > 0 && now - this.activeConversation.updatedAt < 60_000) {
      return true;
    }
    for (const win of this.activeWindows.values()) {
      if (win.updatedAt > 0 && now - win.updatedAt < 60_000) return true;
    }
    return false;
  }

  isViewingConversation(conversationId) {
    const target = this.normalizeConversationId(conversationId);
    if (!target) return false;
    const now = this.now();
    if (
      this.activeConversation.updatedAt > 0 &&
      now - this.activeConversation.updatedAt < 60_000 &&
      this.normalizeConversationId(this.activeConversation.id) === target
    ) {
      return true;
    }
    for (const win of this.activeWindows.values()) {
      if (win.updatedAt > 0 && now - win.updatedAt < 60_000 && this.normalizeConversationId(win.id) === target) {
        return true;
      }
    }
    return false;
  }

  removeActiveWindow(windowKey) {
    if (!windowKey) return;
    if (this.activeWindows.delete(windowKey)) {
      this.emitChange();
    }
  }

  setActiveConversation(conversationId, source = 'unknown', windowKey = 'default') {
    const id = String(conversationId || '').trim();
    const normId = this.normalizeConversationId(id);
    const prevId = this.normalizeConversationId(this.activeConversation.id);
    const prevWin = this.activeWindows.get(windowKey);
    const prevWinId = prevWin ? this.normalizeConversationId(prevWin.id) : null;
    const now = this.now();

    let changed = prevId !== normId || prevWinId !== normId;
    this.activeConversation = { id, source, updatedAt: now };
    this.activeWindows.set(windowKey, { id, source, updatedAt: now });

    // If user navigated into a conversation that had pending alerts, clear them immediately
    // so they never obstruct Antigravity's native permission dialog.
    if (normId) {
      if (this.cancelTrackedForConversation(normId) > 0) changed = true;
      if (this.clearAlertsForConversation(normId, 'visited_conversation') > 0) changed = true;

      // If user returned to the origin chat, clear the return pill automatically.
      if (this.returnTarget && this.normalizeConversationId(this.returnTarget.conversationId) === normId) {
        this.returnTarget = null;
        this.stats.returnedCount++;
        changed = true;
      }
    }

    if (changed) this.emitChange();
  }

  makeTrackKey(conversationId, toolCallId, toolName) {
    if (toolCallId) return `${conversationId}::${toolCallId}`;
    return `${conversationId}::${toolName}::${crypto.randomUUID().slice(0, 8)}`;
  }

  cancelTrackedForConversation(conversationId) {
    const target = this.normalizeConversationId(conversationId);
    let removed = 0;
    for (const [key, entry] of this.tracked.entries()) {
      if (this.normalizeConversationId(entry.item.conversationId) === target) {
        clearTimeout(entry.timer);
        this.tracked.delete(key);
        removed++;
      }
    }
    return removed;
  }

  clearAlertsForConversation(conversationId, resolution = 'auto_cleared') {
    const target = this.normalizeConversationId(conversationId);
    let removed = 0;
    for (const [id, entry] of this.alerts.entries()) {
      if (this.normalizeConversationId(entry.item.conversationId) === target) {
        clearTimeout(entry.ttlTimer);
        this.alerts.delete(id);
        this.stats.autoClearedCount++;
        this.recordHistory({
          id: entry.item.id,
          conversationId: entry.item.conversationId,
          conversationTitle: entry.item.conversationTitle,
          toolName: entry.item.toolName,
          summary: entry.item.risk.summary,
          riskLevel: entry.item.risk.level,
          resolution,
          resolvedAt: this.now(),
        });
        removed++;
      }
    }
    return removed;
  }

  async onPreToolUse(rawPayload = {}) {
    this.stats.totalEvents++;
    const settings = this.getSettings();
    if (!settings.enabled) return { tracked: false, reason: 'disabled' };

    const conversationId = String(rawPayload.conversationId || '').trim();
    const toolCall = rawPayload.toolCall && typeof rawPayload.toolCall === 'object' ? rawPayload.toolCall : {};
    const toolName = String(toolCall.name || rawPayload.toolName || 'unknown_tool');
    const toolCallId = String(toolCall.id || '');
    const args = toolCall.args && typeof toolCall.args === 'object' ? toolCall.args : rawPayload.args || {};
    const workspacePaths = Array.isArray(rawPayload.workspacePaths) ? rawPayload.workspacePaths : [];
    const forcePopup = rawPayload.forcePopup === true;

    const risk = classifyToolCall({ toolName, args, workspacePaths });
    if (settings.autoSkipReadOnly && risk.readOnly && !forcePopup) {
      this.stats.autoSkippedReadOnly++;
      return { tracked: false, reason: 'read_only' };
    }

    if (!forcePopup && !settings.notifyNormalTools && !risk.likelyNeedsNativeApproval) {
      return { tracked: false, reason: 'normal_tools_muted' };
    }

    if (settings.crossConversationOnly && !forcePopup) {
      // Fail-quiet: if we haven't received a fresh window status yet, never risk popping up in the active chat.
      if (!this.hasFreshActiveWindow()) {
        this.stats.sameChatSkipped++;
        return { tracked: false, reason: 'active_window_unknown' };
      }
      if (this.isViewingConversation(conversationId)) {
        this.stats.sameChatSkipped++;
        return { tracked: false, reason: 'same_conversation' };
      }
    }

    const conversationTitle = rawPayload.conversationTitle
      ? String(rawPayload.conversationTitle)
      : await this.resolveTitle(conversationId);

    const id = crypto.randomUUID();
    const startedAt = this.now();
    const item = {
      id,
      startedAt,
      alertedAt: startedAt,
      conversationId,
      conversationTitle,
      stepIdx: Number.isFinite(Number(rawPayload.stepIdx)) ? Number(rawPayload.stepIdx) : null,
      toolCallId,
      toolName,
      cwd: String(rawPayload.cwd || ''),
      modelName: String(rawPayload.modelName || ''),
      lastUserInput: redactText(rawPayload.lastUserInput || '', 200),
      args: redactObject(args),
      risk,
      simulated: forcePopup,
    };

    const dwellMs = forcePopup
      ? 0
      : risk.likelyNeedsNativeApproval
        ? settings.dwellHighRiskMs
        : settings.dwellNormalMs;

    if (dwellMs <= 0) {
      this.promoteToAlert(item);
      return { tracked: true, alerted: true, id };
    }

    const trackKey = this.makeTrackKey(conversationId, toolCallId, toolName);
    const existing = this.tracked.get(trackKey);
    if (existing) clearTimeout(existing.timer);

    const timer = setTimeout(() => {
      this.tracked.delete(trackKey);
      // Re-check right before surfacing: skip if paused or user already switched there.
      const currentSettings = this.getSettings();
      if (!currentSettings.enabled) return;
      if (currentSettings.crossConversationOnly && !item.simulated) {
        if (!this.hasFreshActiveWindow() || this.isViewingConversation(item.conversationId)) {
          this.stats.sameChatSkipped++;
          return;
        }
      }
      this.promoteToAlert(item);
    }, dwellMs);

    this.tracked.set(trackKey, { timer, item });
    return { tracked: true, alerted: false, id, dwellMs };
  }

  promoteToAlert(item) {
    // Keep at most 1 active alert per toolCallId (or replace older alert from the same toolCallId).
    if (item.toolCallId) {
      for (const [existingId, entry] of this.alerts.entries()) {
        if (entry.item.toolCallId === item.toolCallId && entry.item.conversationId === item.conversationId) {
          clearTimeout(entry.ttlTimer);
          this.alerts.delete(existingId);
        }
      }
    }

    const ttlMs = (this.getSettings().alertTtlSec || 300) * 1000;
    const activeItem = { ...item, alertedAt: this.now() };
    const ttlTimer = setTimeout(() => {
      if (!this.alerts.has(activeItem.id)) return;
      this.alerts.delete(activeItem.id);
      this.stats.autoClearedCount++;
      this.recordHistory({
        id: activeItem.id,
        conversationId: activeItem.conversationId,
        conversationTitle: activeItem.conversationTitle,
        toolName: activeItem.toolName,
        summary: activeItem.risk.summary,
        riskLevel: activeItem.risk.level,
        resolution: 'expired',
        resolvedAt: this.now(),
      });
      this.emitChange();
    }, ttlMs);

    this.alerts.set(activeItem.id, { item: activeItem, ttlTimer });
    this.stats.alertsShown++;
    this.emitChange();
  }

  onPostToolUse(rawPayload = {}) {
    this.stats.totalEvents++;
    const conversationId = String(rawPayload.conversationId || '').trim();
    const toolCall = rawPayload.toolCall && typeof rawPayload.toolCall === 'object' ? rawPayload.toolCall : {};
    const toolName = String(toolCall.name || rawPayload.toolName || '');
    const toolCallId = String(toolCall.id || '');
    let changed = false;

    // 1. Cancel any pending dwell timer -> fast sandboxed tool finished without needing an alert!
    for (const [key, entry] of this.tracked.entries()) {
      const idMatch = toolCallId && entry.item.toolCallId === toolCallId;
      const fallbackMatch = !toolCallId && entry.item.conversationId === conversationId && entry.item.toolName === toolName;
      if (idMatch || fallbackMatch) {
        clearTimeout(entry.timer);
        this.tracked.delete(key);
        this.stats.autoCompletedBeforeAlert++;
        changed = true;
      }
    }

    // 2. Auto-dismiss matching visible alert.
    for (const [id, entry] of this.alerts.entries()) {
      const idMatch = toolCallId && entry.item.toolCallId === toolCallId;
      const fallbackMatch = !toolCallId && entry.item.conversationId === conversationId && entry.item.toolName === toolName;
      if (idMatch || fallbackMatch) {
        clearTimeout(entry.ttlTimer);
        this.alerts.delete(id);
        this.stats.autoClearedCount++;
        this.recordHistory({
          id: entry.item.id,
          conversationId: entry.item.conversationId,
          conversationTitle: entry.item.conversationTitle,
          toolName: entry.item.toolName,
          summary: entry.item.risk.summary,
          riskLevel: entry.item.risk.level,
          resolution: rawPayload.error ? 'tool_denied_or_failed' : 'tool_finished',
          resolvedAt: this.now(),
        });
        changed = true;
      }
    }

    // 3. If user jumped into this conversation to handle the native prompt, mark return pill ready!
    if (conversationId && this.returnTarget && this.returnTarget.jumpedToConversationId === conversationId) {
      if (!this.returnTarget.completed) {
        this.returnTarget = { ...this.returnTarget, completed: true };
        changed = true;
      }
    }

    if (changed) this.emitChange();
    return { ok: true };
  }

  onStop(rawPayload = {}) {
    this.stats.totalEvents++;
    const conversationId = String(rawPayload.conversationId || '').trim();
    if (!conversationId) return { ok: true };

    let changed = false;
    if (this.cancelTrackedForConversation(conversationId) > 0) changed = true;
    if (this.clearAlertsForConversation(conversationId, 'turn_stopped') > 0) changed = true;
    if (this.returnTarget && this.returnTarget.jumpedToConversationId === conversationId && !this.returnTarget.completed) {
      this.returnTarget = { ...this.returnTarget, completed: true };
      changed = true;
    }

    if (changed) this.emitChange();
    return { ok: true };
  }

  async prepareJump(targetConversationId, { fromConversationId = '' } = {}) {
    const targetId = String(targetConversationId || '').trim();
    if (!targetId) return { ok: false, error: 'Missing target conversationId' };

    const originId = String(fromConversationId || this.activeConversation.id || '').trim();
    const settings = this.getSettings();

    if (settings.autoReturnPill && originId && originId !== targetId) {
      const [originTitle, targetTitle] = await Promise.all([
        this.resolveTitle(originId),
        this.resolveTitle(targetId),
      ]);
      this.returnTarget = {
        conversationId: originId,
        conversationTitle: originTitle,
        jumpedToConversationId: targetId,
        jumpedToTitle: targetTitle,
        jumpedAt: this.now(),
        completed: false,
      };
    }

    this.cancelTrackedForConversation(targetId);
    this.clearAlertsForConversation(targetId, 'jumped');
    this.stats.jumpedCount++;
    this.emitChange();
    return { ok: true, targetConversationId: targetId, returnTarget: this.returnTarget };
  }

  consumeReturn() {
    if (!this.returnTarget) return { ok: false, error: 'No return conversation stored' };
    const targetId = this.returnTarget.conversationId;
    this.returnTarget = null;
    this.stats.returnedCount++;
    this.emitChange();
    return { ok: true, targetConversationId: targetId };
  }

  clearReturnTarget() {
    if (!this.returnTarget) return { ok: true };
    this.returnTarget = null;
    this.emitChange();
    return { ok: true };
  }

  dismiss(id) {
    if (id === '*') {
      for (const [alertId, entry] of this.alerts.entries()) {
        clearTimeout(entry.ttlTimer);
        this.alerts.delete(alertId);
        this.stats.dismissedCount++;
        this.recordHistory({
          id: entry.item.id,
          conversationId: entry.item.conversationId,
          conversationTitle: entry.item.conversationTitle,
          toolName: entry.item.toolName,
          summary: entry.item.risk.summary,
          riskLevel: entry.item.risk.level,
          resolution: 'dismissed',
          resolvedAt: this.now(),
        });
      }
      this.emitChange();
      return { ok: true };
    }

    const entry = this.alerts.get(id);
    if (!entry) return { ok: false, error: 'Alert not found' };
    clearTimeout(entry.ttlTimer);
    this.alerts.delete(id);
    this.stats.dismissedCount++;
    this.recordHistory({
      id: entry.item.id,
      conversationId: entry.item.conversationId,
      conversationTitle: entry.item.conversationTitle,
      toolName: entry.item.toolName,
      summary: entry.item.risk.summary,
      riskLevel: entry.item.risk.level,
      resolution: 'dismissed',
      resolvedAt: this.now(),
    });
    this.emitChange();
    return { ok: true, id };
  }

  dispose() {
    for (const entry of this.tracked.values()) {
      clearTimeout(entry.timer);
    }
    this.tracked.clear();
    for (const entry of this.alerts.values()) {
      clearTimeout(entry.ttlTimer);
    }
    this.alerts.clear();
    this.emitChange();
  }
}

export { AlertManager as ReviewQueue };
