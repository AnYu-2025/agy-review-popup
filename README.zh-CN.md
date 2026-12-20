# agy-review-popup

面向 Google Antigravity 的 **Codex 纯白风格 · 跨对话与桌面四场景原生权限审批提醒插件**。

[English README](./README.md)

## 效果预览

> 以下效果图均基于 **100% 虚构演示数据（Demo）** 渲染，不包含任何本机真实对话内容、用户名、路径、端口或令牌。

### 1. 跨对话右下角纯白悬浮提醒 + 一键返回胶囊
当其他后台对话触发 Antigravity 原生权限确认时，当前窗口右下角向上堆叠弹出 Codex 纯白卡片，并附带 **`⚙` 权限页快捷入口** 与 **一键返回原对话胶囊**（处于原对话前台时自动静默不打扰）。

![跨对话右下角纯白悬浮提醒](./docs/images/preview-overlay.png)

### 2. 桌面 / 其他应用置顶纯白弹窗
当 Antigravity 最小化或不在前台时，桌面右下角弹出不抢焦点的纯白置顶提醒，点击即可唤醒窗口并直达等待确认的对话。

![桌面置顶纯白弹窗](./docs/images/preview-desktop-toast.png)

### 3. 本对话插件权限独立开关页
保持纯后台运行不占侧边栏（`has_web_ui: false`），随时可通过悬浮栏 `⚙` 按钮或 `scripts/open-permissions.cmd` 打开独立纯白页面，为当前对话单独开关已安装 MCP 插件与内置高频工具组的“本对话一直允许”权限；极高危命令、敏感文件与 `BypassSandbox=true` 始终保持原生确认。

![本对话插件权限独立开关页](./docs/images/preview-permissions.png)

## v3.2.0 核心升级

- **根治“弹窗还没点就瞬间消失”**：将常规沙盒工具防误报延迟 `dwellNormalMs` 默认从 `2500ms` 提升至 `8000ms`（自动平滑迁移旧版配置），消除 3–7s 常规沙盒命令闪现即消；新增 `60s` `completedToolCalls` 墓碑表与 `lastStopByConv` 守卫，彻底杜绝异步 `PreToolUse`/`PostToolUse` 竞态产生的幽灵弹窗；收紧无 `toolCallId` 的 `PostToolUse` 兜底匹配避免误清其他提醒。
- **新增“本对话插件权限”独立开关页**：在不占用侧边栏（保持 `has_web_ui: false`）的前提下，可通过悬浮栏 `⚙` 按钮、`scripts/open-permissions.cmd`、`npm run open:ui` 或 `runtime.json` 中的 `pageUrl` 一键打开纯白管理页，为当前对话单独开关已安装 MCP 插件与内置高频工具组的“本对话一直允许”权限。极高危命令、敏感文件、`BypassSandbox=true` 及更严格的安全钩子（如 `agy-github` Tier 2/3）始终强制原生确认。
- **代码瘦身去冗余**：移除旧版 v1 `/api/hook/review`、`/sidecar-preload.js`、`ReviewQueue` 废弃别名、`risk.mjs` 冗余 `allowRemember`/`signature` 字段与废弃 CSS，合并 `archiveAlert` 与 `broadcastState` 公共逻辑。

## v3.1.0 核心升级

- **默认右下角弹窗**：应用内 Codex 纯白悬浮层（`offsetX: 20, offsetY: 20`）与 Windows 桌面弹窗默认均停靠右下角，采用向上堆叠布局（`column-reverse`）与 `z-index: 2147483100`（高于桌宠层级，空闲时 `pointer-events: none` 完全穿透不挡点击）。
- **对话启动同步预热（`SessionStart`）**：新对话开始时立即触发 Sidecar 预热（按需唤醒悬浮层挂载 + 异步预缓存对话标题），钩子瞬间返回 `{}`，不拖累对话启动。
- **极速低开销优化**：收敛 Go-RE2 安全 `hooks.json` 匹配范围（纯只读内置工具 0 进程开销）；`scripts/hook-entry.cmd` 优先 `<1ms` 直连内置 `Antigravity.exe`；`scripts/review-hook.mjs` 内联只读名单并缩短超时；`OverlayBridge` 增加脚本 mtime 缓存与自适应轮询（未挂载 `1s` / 已挂载 `8s` / 侧栏模式 `15s`）；合并悬浮层双定时器为单一事件驱动监听器。

## v3.0.0 核心升级

- **Codex 纯白设计**：无论系统深色/浅色主题，始终保持纯白 `#FFFFFF` 卡片、适中 `360px` 宽度、精致细边框、柔和阴影、深炭黑 `#111827` 主按钮与纯白返回胶囊。
- **四场景精准弹窗路由**：
  - **停留在发起请求的原对话（前台）**：完全静默，仅显示系统原装弹窗。
  - **处于其他工作对话（前台）**：右上角纯白悬浮提醒 + 一键往返胶囊。
  - **处于空闲 / 主页 / 新对话（前台）**：右上角纯白悬浮提醒。
  - **切到桌面 / 最小化 / 其他软件**：即使 Antigravity 上次停在原对话或未开调试端口，也会弹出纯白 Windows WPF 桌面置顶提醒（不抢焦点），点击一键唤醒窗口并跳转原对话。
- **崩溃保险与零冲突**：Win32 前台进程探测可准确识别内置浏览器/侧栏 iframe 避免误弹桌面窗；桌面提醒以独立子进程运行，带父进程防孤儿守卫与连续 3 次失败熔断冷却（5 分钟）。

## 为什么升级到 v2.0？

Antigravity 的系统原装权限确认框受宿主安全边界保护，第三方插件无法也不应强行劫持或绕过原生安全校验；如果在 `PreToolUse` 里另开一套“允许/拒绝”选项框，容易与系统原装确认框冲突造成“双重弹窗”。

因此 **`agy-review-popup` v2.0** 采用**原生无侵入、零阻塞**架构：
1. **绝不开第二套审批框**：`PreToolUse / PostToolUse / Stop` 钩子全部在 `<50ms` 内直接返回 `{}` 透传，权限审批 100% 由 Antigravity 系统原装弹窗处理。
2. **智能防误报延迟**：沙盒内自动快速完成的工具会在延迟内触发 `PostToolUse` 自动消警，**零打扰**；只有真正停下来等待原生权限确认的后台对话，才会在当前窗口角落弹出极简提醒。
3. **一键往返跳转**：点击 **「前往原对话点原生确认 →」** 直接切到后台对话点原装框；处理完后（`PostToolUse` 自动高亮绿色）点角落胶囊 **「✓ 原对话已处理，返回：…」** 一键回到刚才正在聊天的对话。
4. **默认不进侧状态栏（`has_web_ui: false`）**：后台静默常驻并直接挂载主窗口悬浮提醒层，启动 Antigravity 后不占用侧边栏空间。
5. **防崩溃与零冲突**：严格的 `isValidHubState` 状态守卫与静默 `ErrorBoundary` 隔离（根治重连瞬间空状态报错）；独立封闭 Shadow DOM（`#agy-review-popup-host` + `data-agi18n-ignore="true"`），默认右上角避让哈基米桌宠，不干扰 `antigravity-langpack` 与 `agy-github`。

## 安装与构建

```bash
git clone https://github.com/AnYu-2025/agy-review-popup.git
cd agy-review-popup
npm install
npm run build
npm run install:local
```

> 为 Antigravity 快捷方式添加 `--remote-debugging-port=0` 即可自动挂载窗口悬浮提醒与一键往返跳转。默认采用纯后台无侧边栏模式（`has_web_ui: false`），开启后不会进入或占用侧状态栏。

## 测试

```bash
npm test
npm run build
```

## 开源协议

MIT
