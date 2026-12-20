import type { LanguageCode, RiskLevel } from './types';

export interface I18nStrings {
  appTitle: string;
  subtitle: string;
  tabPermissions: string;
  tabPending: string;
  tabHistory: string;
  tabSettings: string;
  permTitle: string;
  permSubtitle: string;
  permConvLabel: string;
  permNoConv: string;
  permCustomConvPlaceholder: string;
  permApplyConv: string;
  permActiveBadge: (n: number) => string;
  permClearAll: string;
  permSectionPlugins: string;
  permSectionBuiltins: string;
  permSectionOther: string;
  permOtherNote: string;
  permSafetyNote: string;
  permEnabledLabel: string;
  permDisabledLabel: string;
  overlayOpenPermissions: string;
  emptyPendingTitle: string;
  emptyPendingDesc: string;
  emptyHistory: string;
  simulateNormal: string;
  simulateCritical: string;
  workingDir: string;
  jumpToNative: string;
  dismiss: string;
  dismissAll: string;
  waitingElapsed: (sec: number) => string;
  returnReady: (title: string) => string;
  returnPending: (title: string) => string;
  returnBtn: string;
  riskLabel: Record<RiskLevel, string>;
  resolutionLabel: Record<string, string>;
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
  settingDesktop: string;
  settingDesktopDesc: string;
  settingDesktopCorner: string;
  settingAutoReturn: string;
  settingAutoReturnDesc: string;
  settingNotifyNormal: string;
  settingNotifyNormalDesc: string;
  settingDwellHigh: string;
  settingDwellNormal: string;
  settingAutoSkipRead: string;
  settingLanguage: string;
  clearHistory: string;
  errorTitle: string;
  errorRecover: string;
  guardrailNote: string;
  overlayBadge: (n: number) => string;
  collapse: string;
  paneOnlyJumpHint: string;
}

export const STRINGS: Record<LanguageCode, I18nStrings> = {
  'zh-CN': {
    appTitle: 'Review Popup',
    subtitle: '跨对话原生权限提醒 · 一键往返跳转',
    tabPermissions: '插件权限',
    tabPending: '待确认',
    tabHistory: '提醒记录',
    tabSettings: '设置',
    permTitle: '本对话插件一直允许',
    permSubtitle: '仅对下方选中的对话生效，随时可一键打开或关闭。',
    permConvLabel: '目标对话',
    permNoConv: '暂无活跃对话，可手动输入对话 ID 或先在 Antigravity 中打开一个对话。',
    permCustomConvPlaceholder: '输入对话 ID（例如 abc123...）',
    permApplyConv: '应用',
    permActiveBadge: (n) => `已开启 ${n} 项`,
    permClearAll: '全部关闭',
    permSectionPlugins: '已安装插件（MCP 授权）',
    permSectionBuiltins: '内置高频工具组',
    permSectionOther: '其他已安装插件',
    permOtherNote: '以下插件无独立 MCP 授权工具，不会弹出插件审批框。',
    permSafetyNote: '安全底线：极高危命令（如 rm -rf、git push --force）、敏感文件（.env / config.json / 密钥）、沙盒外命令（BypassSandbox=true）以及更严格的插件安全钩子（如 agy-github Tier 2/3）始终保持原生确认，不会被自动放行。',
    permEnabledLabel: '已允许',
    permDisabledLabel: '原生确认',
    overlayOpenPermissions: '打开插件权限页',
    emptyPendingTitle: '当前没有等待确认的后台对话',
    emptyPendingDesc: '当其他后台对话触发 Antigravity 原生权限确认时，这里与当前窗口角落会弹出极简提醒，一键跳转去点原装选项框，点完再一键返回。',
    emptyHistory: '暂无提醒记录。',
    simulateNormal: '预览提醒卡片',
    simulateCritical: '预览高危提醒',
    workingDir: '目录',
    jumpToNative: '前往原对话确认 →',
    dismiss: '忽略',
    dismissAll: '全部忽略',
    waitingElapsed: (sec) => `已等待 ${Math.max(0, sec)}s · 等待原生权限确认`,
    returnReady: (title) => `✓ 原对话已处理，返回：${title}`,
    returnPending: (title) => `← 返回刚才的对话：${title}`,
    returnBtn: '返回',
    riskLabel: {
      low: '低风险',
      medium: '常规操作',
      high: '高风险',
      critical: '极高风险',
    },
    resolutionLabel: {
      auto_allowed: '本对话自动放行',
      jumped: '已跳转',
      tool_finished: '已完成',
      tool_denied_or_failed: '已结束',
      turn_stopped: '对话停止',
      visited_conversation: '已切换查看',
      dismissed: '已忽略',
      expired: '已自动过期',
    },
    statusConnected: '实时运行中',
    statusReconnecting: '重连中（零阻塞，不影响原生审批）',
    overlayMounted: (n) => `悬浮提醒已挂载 (${n} 窗口)`,
    overlayPaneOnly: '侧边栏模式（未开启调试端口）',
    overlayDisabled: '悬浮提醒已关闭',
    pausedBanner: '跨对话提醒已暂停，所有对话保持原生默认行为。',
    resumeBtn: '恢复提醒',
    pauseBtn: '暂停提醒',
    settingEnabled: '启用跨对话原生权限提醒',
    settingCrossOnly: '仅在“其他对话”等待时提醒',
    settingCrossOnlyDesc: '如果你正在当前对话中查看原生弹窗，自动静默不打扰。',
    settingFloating: '启用当前窗口角落悬浮提醒（需 --remote-debugging-port）',
    settingFloatingDesc: '独立 Shadow DOM 隔离挂载，绝不篡改原生界面、避让桌宠且屏蔽汉化。',
    settingCorner: '悬浮提醒停靠角落（默认右下角）',
    settingDesktop: '切到桌面 / 其他应用时弹出桌面纯白提醒',
    settingDesktopDesc: '当 Antigravity 最小化或不在前台时，即使停留在原对话也会在桌面角落弹窗提醒，点一下激活窗口并直达对话。',
    settingDesktopCorner: '桌面提醒停靠角落',
    settingAutoReturn: '跳转后显示“一键返回原对话”胶囊',
    settingAutoReturnDesc: '点完原对话的系统原生确认框后，可一键回到刚才正在聊天的对话。',
    settingNotifyNormal: '也提醒常规写入/沙盒命令（超时未结束时）',
    settingNotifyNormalDesc: '关闭后仅对沙盒外命令、工作区外文件写入及高危工具弹窗提醒。',
    settingDwellHigh: '高风险/沙盒外操作提醒延迟（毫秒）',
    settingDwellNormal: '常规操作防误报延迟（毫秒）',
    settingAutoSkipRead: '自动忽略纯只读工具',
    settingLanguage: '界面语言',
    clearHistory: '清空记录',
    errorTitle: '提醒卡片已自动容错隔离',
    errorRecover: '刷新',
    guardrailNote: '原生无侵入承诺：v3 版本不拦截任何工具调用、不开第二套审批框，100% 由 Antigravity 系统原装弹窗处理权限；按当前所在对话与桌面焦点智能切换提醒渠道，零阻塞且绝不冲突。',
    overlayBadge: (n) => `${n} 个后台对话待确认`,
    collapse: '收起',
    paneOnlyJumpHint: '未检测到窗口悬浮桥接，请在左侧对话列表点击该对话处理原生弹窗。',
  },
  en: {
    appTitle: 'Review Popup',
    subtitle: 'Native Approval Notifier & One-Click Round-Trip',
    tabPermissions: 'Permissions',
    tabPending: 'Waiting',
    tabHistory: 'History',
    tabSettings: 'Settings',
    permTitle: 'Always Allow in This Chat',
    permSubtitle: 'Scoped strictly to the selected conversation. Toggle on or off anytime.',
    permConvLabel: 'Target conversation',
    permNoConv: 'No active chat detected yet. Enter a conversation ID or open a chat in Antigravity.',
    permCustomConvPlaceholder: 'Enter conversation ID (e.g. abc123...)',
    permApplyConv: 'Apply',
    permActiveBadge: (n) => `${n} enabled`,
    permClearAll: 'Disable All',
    permSectionPlugins: 'Installed Plugins (MCP)',
    permSectionBuiltins: 'Built-in Tool Groups',
    permSectionOther: 'Other Installed Plugins',
    permOtherNote: 'These plugins expose no MCP tools that require separate plugin approval.',
    permSafetyNote: 'Safety lock: critical commands (rm -rf, git push --force), sensitive files (.env / config.json / keys), BypassSandbox=true, and stricter hooks (e.g. agy-github Tier 2/3) always require native confirmation.',
    permEnabledLabel: 'Allowed',
    permDisabledLabel: 'Ask Native',
    overlayOpenPermissions: 'Open plugin permissions page',
    emptyPendingTitle: 'No background conversations waiting',
    emptyPendingDesc: 'When a background chat pauses for Antigravity native approval, a lightweight toast appears here and in your active window with one-click jump & return.',
    emptyHistory: 'No notification history yet.',
    simulateNormal: 'Preview Alert',
    simulateCritical: 'Preview Critical Alert',
    workingDir: 'CWD',
    jumpToNative: 'Jump to Chat →',
    dismiss: 'Dismiss',
    dismissAll: 'Dismiss All',
    waitingElapsed: (sec) => `Waiting ${Math.max(0, sec)}s · Native approval pending`,
    returnReady: (title) => `✓ Done — Return to: ${title}`,
    returnPending: (title) => `← Return to: ${title}`,
    returnBtn: 'Return',
    riskLabel: {
      low: 'LOW',
      medium: 'NORMAL',
      high: 'HIGH',
      critical: 'CRITICAL',
    },
    resolutionLabel: {
      auto_allowed: 'Auto-allowed',
      jumped: 'Jumped',
      tool_finished: 'Completed',
      tool_denied_or_failed: 'Ended',
      turn_stopped: 'Stopped',
      visited_conversation: 'Visited',
      dismissed: 'Dismissed',
      expired: 'Expired',
    },
    statusConnected: 'Live',
    statusReconnecting: 'Reconnecting (non-blocking)',
    overlayMounted: (n) => `Overlay Mounted (${n})`,
    overlayPaneOnly: 'Side Pane Mode (no debug port)',
    overlayDisabled: 'Overlay Off',
    pausedBanner: 'Cross-conversation notifications are paused.',
    resumeBtn: 'Resume',
    pauseBtn: 'Pause',
    settingEnabled: 'Enable Cross-Conversation Native Alerts',
    settingCrossOnly: 'Alert only for background conversations',
    settingCrossOnlyDesc: 'Stays silent when you are already viewing the source conversation.',
    settingFloating: 'Enable Floating Window Toast (requires --remote-debugging-port)',
    settingFloatingDesc: 'Isolated Shadow DOM that never mutates native dialogs or conflicts with pets/i18n.',
    settingCorner: 'Toast Corner (default bottom-right)',
    settingDesktop: 'Show pure-white desktop toast when on Desktop / another app',
    settingDesktopDesc: 'When Antigravity is minimized or unfocused, alerts on your desktop even if Antigravity was last on the source chat.',
    settingDesktopCorner: 'Desktop Toast Corner',
    settingAutoReturn: 'Show one-click Return Pill after jumping',
    settingAutoReturnDesc: 'After clicking the native prompt, bounce straight back to your previous chat.',
    settingNotifyNormal: 'Also alert on routine mutating tools if still waiting',
    settingNotifyNormalDesc: 'When off, only alerts on BypassSandbox, outside-workspace writes, and high-risk calls.',
    settingDwellHigh: 'High-risk / BypassSandbox dwell delay (ms)',
    settingDwellNormal: 'Routine tool debounce delay (ms)',
    settingAutoSkipRead: 'Auto-skip pure read-only tools',
    settingLanguage: 'Language',
    clearHistory: 'Clear History',
    errorTitle: 'Notification card safely isolated',
    errorRecover: 'Reload',
    guardrailNote: 'Native-first guarantee: v3 never blocks tool calls or spawns a second approval box. All approvals stay 100% native in Antigravity with smart 4-scene routing across chats and desktop.',
    overlayBadge: (n) => `${n} Background Chat Waiting`,
    collapse: 'Minimize',
    paneOnlyJumpHint: 'Floating overlay not attached; select this chat in the sidebar to answer its native prompt.',
  },
};
