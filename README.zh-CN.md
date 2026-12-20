# agy-review-popup

面向 Google Antigravity 的**跨对话原生权限审批提醒与一键往返跳转插件**。

[English README](./README.md)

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
