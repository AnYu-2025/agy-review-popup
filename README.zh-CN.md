# agy-review-popup · Antigravity 跨对话实时审阅权限弹窗插件

**简体中文** · [English](README.md)

**Review Popup（`agy-review-popup`）** 是一款为 Google Antigravity 设计的跨对话实时权限审阅插件。当后台其他对话触发命令执行或文件写入等操作时，它会在你**当前正在查看的窗口**里实时弹出还原原装交互体验的 React 审阅卡片（支持**侧边栏面板** + **可选窗口悬浮浮层**），让你无需来回切换对话即可完成**允许本次 / 本对话同类免审 / 拒绝（附理由） / 交回原对话原生弹窗**。

---

## 核心设计理念

### 1. 功能完整度优先（100% 遵循官方插件机制）
- 基于 Antigravity 官方 `PreToolUse` Hook（`hooks.json`）、Sidecar（`sidecars/review-hub/sidecar.json`）、官方文档公开的 `ConversationService` 标题解析，以及 **React 19 + TypeScript** 界面构建。
- **4 级风险分级与脱敏**：自动识别 `BypassSandbox=true`、`rm -rf`、`git push --force`、敏感文件（`.env` / 私钥 / `config.json`）等高危操作，并对展示参数中的 Token/密钥自动脱敏。
- **高危防误记保护**：对 `CRITICAL` 或 `BypassSandbox=true` 操作自动锁定“本对话同类免审”按钮，强制逐次人工确认。
- **安全边界声明**：本插件**绝不绕过** Antigravity 系统安全策略或 `agy-github` 等其他插件的更严格护栏（`force_ask` / `deny` 始终生效）。

### 2. 稳定运行与多层崩溃保险
- **Sidecar 自动拉起**：`sidecar.json` 配置 `"restart_policy": "always"`，并对未捕获异常做隔离保护。
- **Hook 绝不卡死保险**：Sidecar 离线、重启、端口不可达或等待超时时，`scripts/review-hook.mjs` 立即安全回退，将决策交回 Antigravity 原生弹窗，绝不会让任何对话卡死或悄悄绕过审阅。
- **React 卡片级 `ErrorBoundary`**：单张异常卡片渲染报错时自动隔离崩溃，不影响整个队列及其他卡片，并支持一键恢复。
- **优雅停机兜底**：Sidecar 退出或卸载瞬间，自动将所有未处理中的挂起请求安全交回原生弹窗（`decision: "ask"`）。

### 3. 多插件与原装功能零冲突设计
- **与 `antigravity-langpack`（汉化插件）兼容**：所有根容器和 Shadow DOM 宿主均标记 `data-agi18n-ignore="true"`，插件自带中英双语切换，彻底避免汉化 `MutationObserver` 冲突。
- **与 `hagemi-pet-agy`（哈基米桌宠）兼容**：独立 CDP 隔离世界名（`agy-review-popup`）、独立宿主 ID（`#agy-review-popup-host`），默认停靠**右上角**以避开桌宠默认的右下角区域。
- **与 `agy-fast` / `agy-github` 兼容**：纯只读工具（`read_file`、`batch_search`、`quick_outline`、`read_slices`、`github_doctor`、`GET github_api`）走 `<10 ms` 快速通道零打扰；且“仅跨对话弹窗”默认开启，在原对话内绝不重复弹出。
- **与 `usage-monitor` 兼容**：全动态回环端口分配（`127.0.0.1`）+ 独立数据目录 + `0600` 随机 Hook 鉴权令牌，绝不冲突。

---

## 快速安装与使用

```bash
git clone https://github.com/AnYu-2025/agy-review-popup.git
cd agy-review-popup
npm install
npm run build
npm test
npm run install:local
```

安装后在 Antigravity 右侧窗格 **+** 菜单（或标题栏 **⋯** 菜单）选择 **Extensions → Review Popup** 打开面板；若 Antigravity 启动时带 `--remote-debugging-port=0`，还会自动在当前窗口右上角挂载悬浮弹窗（未开端口时自动优雅降级到侧边栏模式）。

## 自动化测试

```bash
npm run build   # TypeScript 检查 + React 侧边栏构建 + Shadow DOM 悬浮层构建
npm test        # 后端单元测试 + Hook 真实子进程 E2E 测试 + React 组件与崩溃隔离测试
```

## 开源许可

MIT License
