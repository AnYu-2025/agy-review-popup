import crypto from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { classifyToolCall, redactObject, redactText } from './risk.mjs';
import { matchToolToPluginKey } from './plugins-discovery.mjs';

export class AlertManager {
  constructor({
    getSettings,
    getPluginCatalog = () => [],
    resolveTitle = async (id) => (id ? `Chat ${String(id).slice(0, 8)}` : 'Unknown'),
    probeOsForeground = async () => null,
    historyFile = '',
    onChange = () => {},
    now = Date.now,
  }) {
    this.getSettings = getSettings;
    this.getPluginCatalog = getPluginCatalog;
    this.resolveTitle = resolveTitle;
    this.probeOsForeground = probeOsForeground;
    this.historyFile = historyFile;
    this.onChange = onChange;
    this.now = now;

    this.tracked = new Map(); // trackKey -> { timer, item }
    this.alerts = new Map(); // id -> { item, ttlTimer }
    this.completedToolCalls = new Map(); // normConvId::toolCallId -> timestamp
    this.lastStopByConv = new Map(); // normConvId -> timestamp
    this.conversationGrants = new Map(); // normConvId -> Set<pluginKey>
    this.knownConversations = new Map(); // normConvId -> { id, title, lastSeenAt }
    this.history = this.loadHistory();
    this.activeConversation = { id: '', source: '', updatedAt: 0 };
    this.activeWindows = new Map(); // windowKey -> { id, focused, visible, source, updatedAt }
    this.returnTarget = null; // { conversationId, conversationTitle, jumpedToConversationId, jumpedToTitle, jumpedAt, completed }
    this.stats = {
      totalEvents: 0,
      sessionsWarmed: 0,
      autoSkippedReadOnly: 0,
      autoAllowedCount: 0,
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
    const conversations = [...this.knownConversations.values()]
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
      .slice(0, 30);
    return {
      activeConversationId: this.activeConversation.id,
      activeConversationSource: this.activeConversation.source,
      appFocused: this.isAnyWindowFocused(),
      alerts: [...this.alerts.values()].map((a) => a.item),
      returnTarget: this.returnTarget ? { ...this.returnTarget } : null,
      history: this.history.slice(0, 50),
      grants: this.getGrantsMap(),
      conversations,
      stats: { ...this.stats },
    };
  }

  recordKnownConversation(conversationId, title = '') {
    const id = String(conversationId || '').trim();
    const normId = this.normalizeConversationId(id);
    if (!normId || normId.startsWith('demo-')) return;
    const prev = this.knownConversations.get(normId);
    const nextTitle = title ? String(title) : prev?.title || `Chat ${id.slice(0, 8)}`;
    this.knownConversations.set(normId, { id: prev?.id || id, title: nextTitle, lastSeenAt: this.now() });
    if (this.knownConversations.size > 30) {
      const oldest = [...this.knownConversations.entries()].sort((a, b) => a[1].lastSeenAt - b[1].lastSeenAt);
      for (const [k] of oldest.slice(0, this.knownConversations.size - 30)) {
        this.knownConversations.delete(k);
      }
    }
  }

  markToolCompleted(conversationId, toolCallId) {
    if (!toolCallId) return;
    const now = this.now();
    const key = `${this.normalizeConversationId(conversationId)}::${toolCallId}`;
    this.completedToolCalls.set(key, now);
    if (this.completedToolCalls.size > 300) {
      for (const [k, ts] of this.completedToolCalls.entries()) {
        if (now - ts > 60_000) this.completedToolCalls.delete(k);
      }
      if (this.completedToolCalls.size > 300) {
        const overflow = this.completedToolCalls.size - 300;
        let i = 0;
        for (const k of this.completedToolCalls.keys()) {
          this.completedToolCalls.delete(k);
          if (++i >= overflow) break;
        }
      }
    }
  }

  isToolCompleted(conversationId, toolCallId) {
    if (!toolCallId) return false;
    const key = `${this.normalizeConversationId(conversationId)}::${toolCallId}`;
    const ts = this.completedToolCalls.get(key);
    if (!ts) return false;
    if (this.now() - ts > 60_000) {
      this.completedToolCalls.delete(key);
      return false;
    }
    return true;
  }

  wasConversationStoppedAfter(conversationId, sinceMs) {
    const normId = this.normalizeConversationId(conversationId);
    if (!normId) return false;
    const stopTs = this.lastStopByConv.get(normId);
    return Boolean(stopTs && stopTs >= sinceMs);
  }

  getGrantsMap() {
    const out = {};
    for (const [normId, set] of this.conversationGrants.entries()) {
      if (set.size > 0) out[normId] = [...set].sort();
    }
    return out;
  }

  getActiveGrantsCount() {
    let total = 0;
    for (const set of this.conversationGrants.values()) total += set.size;
    return total;
  }

  setPluginGrant(conversationId, pluginKey, enabled) {
    const cid = String(conversationId || '').trim();
    const key = String(pluginKey || '').trim();
    if (!cid || !key) return { ok: false, error: 'Missing conversationId or pluginKey' };
    const normId = this.normalizeConversationId(cid);
    this.recordKnownConversation(cid);
    let set = this.conversationGrants.get(normId);
    if (enabled) {
      if (!set) {
        set = new Set();
        this.conversationGrants.set(normId, set);
      }
      set.add(key);
    } else if (set) {
      set.delete(key);
      if (set.size === 0) this.conversationGrants.delete(normId);
    }
    this.emitChange();
    return { ok: true, conversationId: cid, pluginKey: key, enabled: Boolean(enabled), grants: this.getGrantsMap() };
  }

  clearPluginGrants(conversationId = '*') {
    const cid = String(conversationId || '*').trim();
    if (cid === '*') {
      this.conversationGrants.clear();
    } else {
      this.conversationGrants.delete(this.normalizeConversationId(cid));
    }
    this.emitChange();
    return { ok: true, grants: this.getGrantsMap() };
  }

  evaluateConversationGrant(conversationId, toolName, args, risk) {
    const normId = this.normalizeConversationId(conversationId);
    if (!normId) return null;
    const allowedSet = this.conversationGrants.get(normId);
    if (!allowedSet || allowedSet.size === 0) return null;
    const pluginKey = matchToolToPluginKey(toolName, args, this.getPluginCatalog());
    if (!pluginKey || !allowedSet.has(pluginKey)) return null;
    // Hard safety lock: NEVER auto-allow critical operations or sandbox bypasses.
    if (risk?.level === 'critical' || Boolean(args?.BypassSandbox)) {
      return { blockedBySafety: true, pluginKey };
    }
    return { allow: true, pluginKey };
  }

  archiveAlert(entry, resolution, statKey = 'autoClearedCount') {
    clearTimeout(entry.ttlTimer);
    if (statKey && typeof this.stats[statKey] === 'number') this.stats[statKey]++;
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

  getFreshWindows() {
    const now = this.now();
    const out = [];
    for (const win of this.activeWindows.values()) {
      if (win.updatedAt > 0 && now - win.updatedAt < 60_000) out.push(win);
    }
    return out;
  }

  hasFreshActiveWindow() {
    if (this.getFreshWindows().length > 0) return true;
    const now = this.now();
    return Boolean(this.activeConversation.updatedAt > 0 && now - this.activeConversation.updatedAt < 60_000);
  }

  isAnyWindowFocused() {
    const fresh = this.getFreshWindows();
    if (fresh.length > 0) {
      return fresh.some((w) => w.focused !== false && w.visible !== false);
    }
    return false;
  }

  isAnyWindowShowingConversation(conversationId) {
    const target = this.normalizeConversationId(conversationId);
    if (!target) return false;
    const fresh = this.getFreshWindows();
    if (fresh.length > 0) {
      return fresh.some((w) => this.normalizeConversationId(w.id) === target);
    }
    const now = this.now();
    return Boolean(
      this.activeConversation.updatedAt > 0 &&
        now - this.activeConversation.updatedAt < 60_000 &&
        this.normalizeConversationId(this.activeConversation.id) === target
    );
  }

  async resolveDeliveryChannel(conversationId) {
    const settings = this.getSettings();
    if (!settings.crossConversationOnly) return 'overlay';

    let effectiveAppFocused;
    if (this.isAnyWindowFocused()) {
      effectiveAppFocused = true;
    } else {
      let osFocused = null;
      try {
        const res = await this.probeOsForeground();
        osFocused = typeof res === 'boolean' ? res : null;
      } catch {
        osFocused = null;
      }

      if (osFocused === false) {
        effectiveAppFocused = false;
      } else if (osFocused === true) {
        effectiveAppFocused = true;
      } else {
        const fresh = this.getFreshWindows();
        if (fresh.length === 0) {
          return 'none';
        }
        const allExplicitlyAway = fresh.every((w) => w.focused === false || w.visible === false);
        effectiveAppFocused = allExplicitlyAway && settings.desktopNotifications ? false : true;
      }
    }

    if (effectiveAppFocused === false) {
      return settings.desktopNotifications ? 'desktop' : 'none';
    }

    if (!this.hasFreshActiveWindow()) {
      return 'none';
    }
    if (this.isAnyWindowShowingConversation(conversationId)) {
      return 'none';
    }
    return 'overlay';
  }

  async reconcileDelivery() {
    if (this.alerts.size === 0) return;
    let changed = false;
    const toClear = [];

    for (const [id, entry] of this.alerts.entries()) {
      if (entry.item.simulated) continue;
      const channel = await this.resolveDeliveryChannel(entry.item.conversationId);
      if (channel === 'none') {
        toClear.push({ id, entry });
      } else if (entry.item.deliveryChannel !== channel) {
        entry.item = { ...entry.item, deliveryChannel: channel };
        changed = true;
      }
    }

    for (const { id, entry } of toClear) {
      if (!this.alerts.has(id)) continue;
      this.alerts.delete(id);
      this.archiveAlert(entry, 'visited_conversation');
      changed = true;
    }

    if (changed) this.emitChange();
  }

  removeActiveWindow(windowKey) {
    if (!windowKey) return;
    if (this.activeWindows.delete(windowKey)) {
      this.emitChange();
      this.reconcileDelivery().catch(() => {});
    }
  }

  setActiveConversation(
    conversationId,
    source = 'unknown',
    windowKey = 'default',
    { focused = true, visible = true } = {}
  ) {
    const id = String(conversationId || '').trim();
    const normId = this.normalizeConversationId(id);
    const isFocused = focused !== false;
    const isVisible = visible !== false;
    const prevId = this.normalizeConversationId(this.activeConversation.id);
    const prevWin = this.activeWindows.get(windowKey);
    const prevWinId = prevWin ? this.normalizeConversationId(prevWin.id) : null;
    const prevFocused = prevWin ? prevWin.focused !== false : null;
    const prevVisible = prevWin ? prevWin.visible !== false : null;
    const now = this.now();

    const stateChanged =
      prevId !== normId || prevWinId !== normId || prevFocused !== isFocused || prevVisible !== isVisible;
    let changed = stateChanged;
    this.activeConversation = { id, source, updatedAt: now };
    this.activeWindows.set(windowKey, { id, focused: isFocused, visible: isVisible, source, updatedAt: now });
    if (normId) {
      this.recordKnownConversation(id);
      if (!this.knownConversations.get(normId)?.title || this.knownConversations.get(normId).title.startsWith('Chat ')) {
        Promise.resolve(this.resolveTitle(id))
          .then((title) => { if (title) this.recordKnownConversation(id, title); })
          .catch(() => {});
      }
    }

    // Only clear alerts/tracked items immediately when this window is actually focused & visible on that chat,
    // so an unfocused background window never eats alerts that should surface on the Desktop.
    if (normId && isFocused && isVisible) {
      if (this.cancelTrackedForConversation(normId) > 0) changed = true;
      if (this.clearAlertsForConversation(normId, 'visited_conversation') > 0) changed = true;

      if (this.returnTarget && this.normalizeConversationId(this.returnTarget.conversationId) === normId) {
        this.returnTarget = null;
        this.stats.returnedCount++;
        changed = true;
      }
    }

    if (changed) this.emitChange();
    if (stateChanged && this.alerts.size > 0) {
      this.reconcileDelivery().catch(() => {});
    }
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
        this.alerts.delete(id);
        this.archiveAlert(entry, resolution);
        removed++;
      }
    }
    return removed;
  }

  async onPreToolUse(rawPayload = {}) {
    this.stats.totalEvents++;
    const receivedAt = this.now();
    const conversationId = String(rawPayload.conversationId || '').trim();
    const normConvId = this.normalizeConversationId(conversationId);
    const toolCall = rawPayload.toolCall && typeof rawPayload.toolCall === 'object' ? rawPayload.toolCall : {};
    const toolName = String(toolCall.name || rawPayload.toolName || 'unknown_tool');
    const toolCallId = String(toolCall.id || '');
    const args = toolCall.args && typeof toolCall.args === 'object' ? toolCall.args : rawPayload.args || {};
    const workspacePaths = Array.isArray(rawPayload.workspacePaths) ? rawPayload.workspacePaths : [];
    const forcePopup = rawPayload.forcePopup === true;

    if (conversationId) {
      this.recordKnownConversation(conversationId, rawPayload.conversationTitle || '');
    }

    const risk = classifyToolCall({ toolName, args, workspacePaths });

    // Per-conversation plugin auto-allow check (runs synchronously before read-only skip/mute/same-chat guards).
    // Hard safety lock inside evaluateConversationGrant ALWAYS refuses critical & BypassSandbox calls.
    if (!forcePopup) {
      const grantEval = this.evaluateConversationGrant(conversationId, toolName, args, risk);
      if (grantEval?.allow) {
        this.stats.autoAllowedCount++;
        const knownTitle = rawPayload.conversationTitle
          ? String(rawPayload.conversationTitle)
          : this.knownConversations.get(normConvId)?.title || `Chat ${conversationId.slice(0, 8)}`;
        this.recordHistory({
          id: toolCallId || crypto.randomUUID(),
          conversationId,
          conversationTitle: knownTitle,
          toolName,
          summary: risk.summary,
          riskLevel: risk.level,
          resolution: 'auto_allowed',
          resolvedAt: this.now(),
        });
        this.emitChange();
        return { tracked: false, decision: 'allow', pluginKey: grantEval.pluginKey, reason: 'conversation_grant' };
      }
    }

    const settings = this.getSettings();
    if (!settings.enabled) return { tracked: false, reason: 'disabled' };

    if (settings.autoSkipReadOnly && risk.readOnly && !forcePopup) {
      this.stats.autoSkippedReadOnly++;
      return { tracked: false, reason: 'read_only' };
    }

    if (!forcePopup && !settings.notifyNormalTools && !risk.likelyNeedsNativeApproval) {
      return { tracked: false, reason: 'normal_tools_muted' };
    }

    let initialChannel = 'overlay';
    if (settings.crossConversationOnly && !forcePopup) {
      initialChannel = await this.resolveDeliveryChannel(conversationId);
      if (initialChannel === 'none') {
        this.stats.sameChatSkipped++;
        return {
          tracked: false,
          reason: this.isAnyWindowShowingConversation(conversationId) ? 'same_conversation' : 'active_window_unknown',
        };
      }
    }

    const conversationTitle = rawPayload.conversationTitle
      ? String(rawPayload.conversationTitle)
      : await this.resolveTitle(conversationId);
    if (conversationId && conversationTitle) {
      this.recordKnownConversation(conversationId, conversationTitle);
    }

    // Tombstone check: if PostToolUse or Stop arrived while awaits were in flight, never schedule a ghost alert.
    if (
      (toolCallId && this.isToolCompleted(conversationId, toolCallId)) ||
      (!forcePopup && this.wasConversationStoppedAfter(conversationId, receivedAt))
    ) {
      this.stats.autoCompletedBeforeAlert++;
      return { tracked: false, reason: 'already_completed' };
    }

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
      deliveryChannel: initialChannel,
      simulated: forcePopup,
    };

    const dwellMs = forcePopup
      ? 0
      : risk.likelyNeedsNativeApproval
        ? settings.dwellHighRiskMs
        : settings.dwellNormalMs;

    if (dwellMs <= 0) {
      this.promoteToAlert(item);
      return { tracked: true, alerted: true, id, deliveryChannel: initialChannel };
    }

    const trackKey = this.makeTrackKey(conversationId, toolCallId, toolName);
    const existing = this.tracked.get(trackKey);
    if (existing) clearTimeout(existing.timer);

    const timer = setTimeout(() => {
      this.tracked.delete(trackKey);
      (async () => {
        const currentSettings = this.getSettings();
        if (!currentSettings.enabled) return;
        if (
          (item.toolCallId && this.isToolCompleted(item.conversationId, item.toolCallId)) ||
          (!item.simulated && this.wasConversationStoppedAfter(item.conversationId, receivedAt))
        ) {
          this.stats.autoCompletedBeforeAlert++;
          return;
        }
        let liveChannel = 'overlay';
        if (currentSettings.crossConversationOnly && !item.simulated) {
          liveChannel = await this.resolveDeliveryChannel(item.conversationId);
          if (liveChannel === 'none') {
            this.stats.sameChatSkipped++;
            return;
          }
        }
        if (
          (item.toolCallId && this.isToolCompleted(item.conversationId, item.toolCallId)) ||
          (!item.simulated && this.wasConversationStoppedAfter(item.conversationId, receivedAt))
        ) {
          this.stats.autoCompletedBeforeAlert++;
          return;
        }
        this.promoteToAlert({ ...item, deliveryChannel: liveChannel });
      })().catch(() => {});
    }, dwellMs);

    this.tracked.set(trackKey, { timer, item });
    return { tracked: true, alerted: false, id, dwellMs, deliveryChannel: initialChannel };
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
      const activeEntry = this.alerts.get(activeItem.id);
      if (!activeEntry) return;
      this.alerts.delete(activeItem.id);
      this.archiveAlert(activeEntry, 'expired');
      this.emitChange();
    }, ttlMs);

    this.alerts.set(activeItem.id, { item: activeItem, ttlTimer });
    this.stats.alertsShown++;
    this.emitChange();
  }

  onPostToolUse(rawPayload = {}) {
    this.stats.totalEvents++;
    const conversationId = String(rawPayload.conversationId || '').trim();
    const normConvId = this.normalizeConversationId(conversationId);
    const toolCall = rawPayload.toolCall && typeof rawPayload.toolCall === 'object' ? rawPayload.toolCall : {};
    const toolName = String(toolCall.name || rawPayload.toolName || '');
    const toolCallId = String(toolCall.id || '');
    let changed = false;

    if (toolCallId) {
      this.markToolCompleted(conversationId, toolCallId);
    }

    // 1. Cancel any pending dwell timer -> fast sandboxed tool finished without needing an alert!
    for (const [key, entry] of this.tracked.entries()) {
      const idMatch = toolCallId && entry.item.toolCallId === toolCallId;
      const fallbackMatch =
        !toolCallId &&
        !entry.item.toolCallId &&
        this.normalizeConversationId(entry.item.conversationId) === normConvId &&
        entry.item.toolName === toolName;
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
      const fallbackMatch =
        !toolCallId &&
        !entry.item.toolCallId &&
        this.normalizeConversationId(entry.item.conversationId) === normConvId &&
        entry.item.toolName === toolName;
      if (idMatch || fallbackMatch) {
        this.alerts.delete(id);
        this.archiveAlert(entry, rawPayload.error ? 'tool_denied_or_failed' : 'tool_finished');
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

  onSessionStart(rawPayload = {}) {
    this.stats.totalEvents++;
    this.stats.sessionsWarmed++;
    const conversationId = String(rawPayload.conversationId || '').trim();
    if (conversationId) {
      this.recordKnownConversation(conversationId);
      Promise.resolve(this.resolveTitle(conversationId))
        .then((title) => { if (title) this.recordKnownConversation(conversationId, title); })
        .catch(() => {});
    }
    return { ok: true, warmed: true };
  }

  onStop(rawPayload = {}) {
    this.stats.totalEvents++;
    const conversationId = String(rawPayload.conversationId || '').trim();
    if (!conversationId) return { ok: true };

    const normId = this.normalizeConversationId(conversationId);
    this.lastStopByConv.set(normId, this.now());
    if (this.lastStopByConv.size > 200) {
      const oldest = this.lastStopByConv.keys().next().value;
      if (oldest) this.lastStopByConv.delete(oldest);
    }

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
        this.alerts.delete(alertId);
        this.archiveAlert(entry, 'dismissed', 'dismissedCount');
      }
      this.emitChange();
      return { ok: true };
    }

    const entry = this.alerts.get(id);
    if (!entry) return { ok: false, error: 'Alert not found' };
    this.alerts.delete(id);
    this.archiveAlert(entry, 'dismissed', 'dismissedCount');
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
