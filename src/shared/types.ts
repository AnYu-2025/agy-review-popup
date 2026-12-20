export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';
export type DecisionAction = 'allow' | 'allow_session' | 'deny' | 'handoff';
export type LanguageCode = 'zh-CN' | 'en';
export type CornerPosition = 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';

export interface RiskInfo {
  level: RiskLevel;
  readOnly: boolean;
  allowRemember: boolean;
  summary: string;
  detail: string;
  warnings: string[];
  signature: string;
}

export interface PendingReview {
  id: string;
  createdAt: number;
  expiresAt: number;
  timeoutMs: number;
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
  status: 'pending';
}

export interface SessionRule {
  conversationId: string;
  conversationTitle: string;
  signature: string;
  toolName: string;
  expiresAt: number;
}

export interface HistoryEntry {
  id: string;
  conversationId: string;
  conversationTitle: string;
  toolName: string;
  summary: string;
  riskLevel: RiskLevel;
  decision: string;
  resolution: string;
  reason?: string;
  resolvedAt: number;
}

export interface QueueStats {
  totalReceived: number;
  autoPassed: number;
  rememberedHits: number;
  sameChatSkipped: number;
  approved: number;
  denied: number;
  handedOff: number;
  timedOut: number;
}

export interface QueueSnapshot {
  activeConversationId: string;
  activeConversationSource: string;
  pending: PendingReview[];
  sessionRules: SessionRule[];
  history: HistoryEntry[];
  stats: QueueStats;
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
  failSafeMode: 'ask' | 'passthrough';
  waitTimeoutSec: number;
  floatingOverlay: boolean;
  overlayPosition: OverlayPosition;
  soundEnabled: boolean;
  autoSkipReadOnly: boolean;
  rememberTtlMin: number;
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
