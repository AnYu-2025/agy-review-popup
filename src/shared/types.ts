export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';
export type LanguageCode = 'zh-CN' | 'en';
export type CornerPosition = 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';

export interface RiskInfo {
  level: RiskLevel;
  readOnly: boolean;
  likelyNeedsNativeApproval: boolean;
  allowRemember: boolean;
  summary: string;
  detail: string;
  warnings: string[];
  signature: string;
}

export interface ApprovalAlert {
  id: string;
  startedAt: number;
  alertedAt: number;
  conversationId: string;
  conversationTitle: string;
  stepIdx: number | null;
  toolCallId: string;
  toolName: string;
  cwd: string;
  modelName: string;
  lastUserInput: string;
  args: Record<string, unknown>;
  risk: RiskInfo;
  simulated?: boolean;
}

export interface ReturnTarget {
  conversationId: string;
  conversationTitle: string;
  jumpedToConversationId: string;
  jumpedToTitle: string;
  jumpedAt: number;
  completed: boolean;
}

export interface HistoryEntry {
  id: string;
  conversationId: string;
  conversationTitle: string;
  toolName: string;
  summary: string;
  riskLevel: RiskLevel;
  resolution: string;
  resolvedAt: number;
}

export interface AlertStats {
  totalEvents: number;
  autoSkippedReadOnly: number;
  sameChatSkipped: number;
  autoCompletedBeforeAlert: number;
  alertsShown: number;
  jumpedCount: number;
  returnedCount: number;
  dismissedCount: number;
  autoClearedCount: number;
}

export interface QueueSnapshot {
  activeConversationId: string;
  activeConversationSource: string;
  alerts: ApprovalAlert[];
  returnTarget: ReturnTarget | null;
  history: HistoryEntry[];
  stats: AlertStats;
}

export interface OverlayPosition {
  corner: CornerPosition;
  offsetX: number;
  offsetY: number;
}

export interface PluginSettings {
  enabled: boolean;
  language: LanguageCode;
  crossConversationOnly: boolean;
  floatingOverlay: boolean;
  overlayPosition: OverlayPosition;
  dwellHighRiskMs: number;
  dwellNormalMs: number;
  notifyNormalTools: boolean;
  alertTtlSec: number;
  autoReturnPill: boolean;
  autoSkipReadOnly: boolean;
  maxHistory: number;
}

export interface OverlayHealth {
  state: 'mounted' | 'waiting' | 'disabled' | 'pane_only' | 'retrying';
  windows: number;
  message: string;
}

export interface HubStatePayload {
  version: string;
  queue: QueueSnapshot;
  settings: PluginSettings;
  overlay: OverlayHealth;
  serverTime: number;
}

export function isValidHubState(value: unknown): value is HubStatePayload {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  const q = v.queue as Record<string, unknown> | undefined;
  const s = v.settings as Record<string, unknown> | undefined;
  return Boolean(q && Array.isArray(q.alerts) && s && typeof s.enabled === 'boolean');
}
