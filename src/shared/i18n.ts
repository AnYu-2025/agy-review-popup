import type { LanguageCode, RiskLevel } from './types';

export interface I18nStrings {
  appTitle: string;
  subtitle: string;
  tabPending: string;
  tabHistory: string;
  tabSettings: string;
  emptyPendingTitle: string;
  emptyPendingDesc: string;
  emptyHistory: string;
  simulateNormal: string;
  simulateCritical: string;
  sourceChat: string;
  workingDir: string;
  allowOnce: string;
  allowSession: string;
  allowSessionLocked: string;
  deny: string;
  handoff: string;
  denyReasonPlaceholder: string;
  remainingSec: (sec: number) => string;
  riskLabel: Record<RiskLevel, string>;
  statusConnected: string;
  statusReconnecting: string;
  overlayMounted: (n: number) => string;
  overlayPaneOnly: string;
  overlayDisabled: string;
  pausedBanner: string;
  resumeBtn: string;
  pauseBtn: string;
  settingEnabled: string;
  settingCrossOnly: string;
  settingCrossOnlyDesc: string;
  settingFloating: string;
  settingFloatingDesc: string;
  settingCorner: string;
  settingFailSafe: string;
  settingFailSafeAsk: string;
  settingFailSafePass: string;
  settingAutoSkipRead: string;
  settingLanguage: string;
  settingTimeout: string;
  activeRulesTitle: string;
  clearAllRules: string;
  clearHistory: string;
  noActiveRules: string;
  errorTitle: string;
  errorRecover: string;
  guardrailNote: string;
  overlayBadge: (n: number) => string;
  collapse: string;
}

export const STRINGS: Record<LanguageCode, I18nStrings> = {
  'zh-CN': {
    appTitle: 'Review Popup',
    subtitle: '跨对话权限审阅中心',
    tabPending: '待审阅',
    tabHistory: '历史记录',
    tabSettings: '设置与保险',
    emptyPendingTitle: '当前没有待审阅的权限请求',
    emptyPendingDesc: '当其他后台对话触发命令执行或文件写入时，审阅选项卡片会实时弹出在这里（以及窗口悬浮层）。',
    emptyHistory: '暂无审阅记录。',
    simulateNormal: '模拟普通审阅',
    simulateCritical: '模拟高危审阅',
    sourceChat: '来源对话',
    workingDir: '目录',
    allowOnce: '允许本次',
    allowSession: '本对话同类免审',
    allowSessionLocked: '高危操作禁止记忆，必须逐次确认',
    deny: '拒绝',
    handoff: '交回原对话',
    denyReasonPlaceholder: '可选：填写拒绝理由发给 Agent...',
    remainingSec: (sec) => `${Math.max(0, sec)}s 后交回原生弹窗`,
    riskLabel: {
      low: '低风险',
      medium: '常规写入',
      high: '高风险',
      critical: '极高风险',
    },
    statusConnected: '实时连接中',
    statusReconnecting: '断线重连中（Hook 自动降级保护）',
    overlayMounted: (n) => `悬浮层已挂载 (${n} 窗口)`,
    overlayPaneOnly: '侧边栏安全模式（未检测到调试端口）',
    overlayDisabled: '悬浮层已关闭',
    pausedBanner: '跨对话拦截已暂停，所有权限将直接由原对话原生弹窗处理。',
    resumeBtn: '恢复拦截',
    pauseBtn: '暂停拦截',
    settingEnabled: '启用跨对话权限弹窗',
    settingCrossOnly: '仅在“其他对话”时弹出',
    settingCrossOnlyDesc: '如果你当前正停留在发起请求的原对话中，直接交由原生弹窗，避免重复弹出。',
    settingFloating: '启用窗口悬浮弹窗（需 --remote-debugging-port）',
    settingFloatingDesc: '通过独立隔离 Shadow DOM 挂载，避让桌宠且屏蔽汉化改写；端口不可用时自动降级到侧边栏。',
    settingCorner: '悬浮弹窗停靠角落（默认右上角避让哈基米桌宠）',
    settingFailSafe: '超时 / 崩溃保险策略',
    settingFailSafeAsk: '交回原生确认弹窗（推荐，安全兜底）',
    settingFailSafePass: '透传交由 Antigravity 默认策略处理',
    settingAutoSkipRead: '自动放行纯只读工具（不打扰）',
    settingLanguage: '界面语言',
    settingTimeout: '单次审阅超时（秒）',
    activeRulesTitle: '当前会话已记忆的放行规则',
    clearAllRules: '清空全部规则',
    clearHistory: '清空历史',
    noActiveRules: '暂无已记忆规则',
    errorTitle: '卡片渲染异常，已自动隔离崩溃',
    errorRecover: '恢复显示',
    guardrailNote: '安全声明：本插件绝不绕过 Antigravity 系统安全策略或 agy-github 等其他插件的强制确认 / 拦截护栏。',
    overlayBadge: (n) => `${n} 条跨对话待审阅`,
    collapse: '收起',
  },
  en: {
    appTitle: 'Review Popup',
    subtitle: 'Cross-Conversation Approval Hub',
    tabPending: 'Pending',
    tabHistory: 'History',
    tabSettings: 'Settings & Fail-Safe',
    emptyPendingTitle: 'No pending permission requests',
    emptyPendingDesc: 'When another background conversation invokes a write or command tool, its review card pops up here in real time.',
    emptyHistory: 'No review history yet.',
    simulateNormal: 'Simulate Normal',
    simulateCritical: 'Simulate Critical',
    sourceChat: 'Source Chat',
    workingDir: 'CWD',
    allowOnce: 'Allow Once',
    allowSession: 'Allow in Chat',
    allowSessionLocked: 'Critical/unsafe operations cannot be remembered',
    deny: 'Deny',
    handoff: 'Hand off to Native',
    denyReasonPlaceholder: 'Optional reason sent back to the agent...',
    remainingSec: (sec) => `Auto handoff in ${Math.max(0, sec)}s`,
    riskLabel: {
      low: 'LOW',
      medium: 'MEDIUM',
      high: 'HIGH',
      critical: 'CRITICAL',
    },
    statusConnected: 'Live Connected',
    statusReconnecting: 'Reconnecting (Fail-safe active)',
    overlayMounted: (n) => `Overlay Mounted (${n})`,
    overlayPaneOnly: 'Side Pane Mode (no debug port)',
    overlayDisabled: 'Overlay Off',
    pausedBanner: 'Cross-conversation popup is paused; requests go directly to native prompts.',
    resumeBtn: 'Resume',
    pauseBtn: 'Pause',
    settingEnabled: 'Enable Cross-Conversation Review Popup',
    settingCrossOnly: 'Popup only for background conversations',
    settingCrossOnlyDesc: 'Skips popup when you are already viewing the source conversation to prevent duplicate dialogs.',
    settingFloating: 'Enable Floating Window Overlay (requires --remote-debugging-port)',
    settingFloatingDesc: 'Isolated Shadow DOM away from desktop pets and i18n observers; degrades gracefully to side pane.',
    settingCorner: 'Overlay Corner (top-right avoids bottom-right pets)',
    settingFailSafe: 'Timeout / Crash Fail-Safe Policy',
    settingFailSafeAsk: 'Hand off to native prompt (Recommended)',
    settingFailSafePass: 'Passthrough to default Antigravity policy',
    settingAutoSkipRead: 'Auto-skip pure read-only tools',
    settingLanguage: 'Display Language',
    settingTimeout: 'Review Wait Timeout (sec)',
    activeRulesTitle: 'Active Per-Conversation Remember Rules',
    clearAllRules: 'Revoke All',
    clearHistory: 'Clear History',
    noActiveRules: 'No active session rules',
    errorTitle: 'Card render error isolated safely',
    errorRecover: 'Recover',
    guardrailNote: 'Safety note: Never bypasses Antigravity security boundaries or stricter PreToolUse guardrails such as agy-github.',
    overlayBadge: (n) => `${n} Pending Review`,
    collapse: 'Minimize',
  },
};
