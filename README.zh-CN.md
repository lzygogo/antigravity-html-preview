<div align="center">
  <img src="assets/logo.svg" alt="HTML Preview Logo" width="88" height="88" />
  <h1>Antigravity HTML Preview</h1>
  <p><strong>面向 Google Antigravity 的本地 HTML 交互式实时预览、选中引用与 AI 提问侧边栏插件</strong></p>
  <p>
    <a href="https://github.com/lzygogo/antigravity-html-preview/actions/workflows/ci.yml">
      <img src="https://github.com/lzygogo/antigravity-html-preview/actions/workflows/ci.yml/badge.svg" alt="CI" />
    </a>
    <a href="https://github.com/lzygogo/antigravity-html-preview/releases/latest">
      <img src="https://img.shields.io/badge/Release-v1.1.1-2563eb?style=flat-square" alt="Release" />
    </a>
    <a href="./LICENSE">
      <img src="https://img.shields.io/badge/License-MIT-10b981?style=flat-square" alt="MIT License" />
    </a>
    <img src="https://img.shields.io/badge/Node-%3E%3D20.0.0-0f766e?style=flat-square" alt="Node >= 20" />
    <img src="https://img.shields.io/badge/Dependencies-Zero-6366f1?style=flat-square" alt="Zero Dependencies" />
  </p>
  <p>
    <a href="./README.md">English</a> · <strong>简体中文</strong> · <a href="./CHANGELOG.md">更新日志</a>
  </p>
</div>

**HTML Preview**（`antigravity-html-preview`）是一个**零第三方依赖**的 Google Antigravity 原生侧边栏插件（`SIDECAR_UI_ENTRYPOINT_AUX_PANE`），支持直接在右侧辅助面板中实时渲染本地 `.html` / `.htm` 页面与交互式数据看板，提供无损矢量缩放、自动刷新滚动记忆、多条待发批注篮、划词/框选元素引用以及与当前 AI 对话的双向提问联动。

## 核心特性

- **工作区 HTML 自动发现与历史记录**：自动扫描当前活跃工作区中的 `.html` / `.htm` 文件（按修改时间倒序排列，自动跳过 `node_modules`、`.git`、`.venv` 等目录），记忆最近打开的 10 个文件，也支持点击「路径」打开工作区外的本地 HTML。
- **沙箱安全渲染 & 多文件相对资源代理**：在隔离的 `<iframe sandbox="allow-scripts allow-forms allow-popups allow-modals allow-downloads">`（不含 `allow-same-origin`）中安全执行页面脚本、SVG 图表与交互控件；通过带单进程随机密钥的 `/api/asset` 接口按权限代理 HTML 相对 `src`/`href`、CSS 内部相对 `url(...)`/`@import`，以及页面内相对 `fetch()` 数据请求（JSON / CSV / TXT 等）。
- **原生矢量缩放自校准 & 偏好持久化**：采用文档级 Chromium 原生 `zoom`（支持 `50%`–`250%` 步进、预设下拉和**自适应宽度**），自动校准不同 Chromium 版本下的高亮框与浮动条坐标，并持久化缩放比例与自动刷新开关。
- **保存自动刷新（保留滚动位置） & 源码切换**：默认每 1.5 秒检测文件改动并保留当前滚动偏移无感重载；支持「预览 / 源码」一键切换。
- **选中引用、框选元素与待发批注篮**：
  - **划词 & 框选元素**：在「预览」或「源码」（附带 `L<start>-L<end>` 行号）拖拽选词弹出浮动条，或点击顶栏「框选元素」高亮选中 SVG 图表、表格与卡片，自动提取可读文本与可选 HTML 结构片段。
  - **单条联动或批量汇总提问**：可立即挂载到对话输入框（`addArtifactComment`）或直接发给 AI（`agent.sendMessage`），也可点击「＋ 待发批注」累加多条到**待发批注篮**，逐条补充说明后一次合并发送给 AI。
- **一键调用外部浏览器**：支持 Windows（`ShellExecute`）、macOS（`open`）与 Linux（`xdg-open`），完整兼容中文、空格、括号与 `&` 等特殊字符路径。

## 环境要求

- **Google Antigravity**（支持 `plugin.json` 与 `SIDECAR_UI_ENTRYPOINT_AUX_PANE` 的 Desktop / IDE）
- **Node.js >= 20.0.0**（自动加载宿主自带的 `sidecar_sdk`，无需额外执行 `npm install`）

## 快速安装

### 方式一：下载 Release 离线包（推荐）

前往 [GitHub Releases](https://github.com/lzygogo/antigravity-html-preview/releases/latest) 下载 `antigravity-html-preview-v1.1.1.zip`，解压到 Antigravity 全局插件目录，确保 `plugin.json` 位于 `~/.gemini/config/plugins/antigravity-html-preview/plugin.json`（切勿双层目录嵌套）。

**Windows (PowerShell)**：

```powershell
$pluginsDir = Join-Path $env:USERPROFILE ".gemini\config\plugins"
New-Item -ItemType Directory -Force -Path $pluginsDir | Out-Null
$zipPath = Join-Path $env:TEMP "antigravity-html-preview-v1.1.1.zip"
Invoke-WebRequest -Uri "https://github.com/lzygogo/antigravity-html-preview/releases/latest/download/antigravity-html-preview-v1.1.1.zip" -OutFile $zipPath
Expand-Archive -Path $zipPath -DestinationPath $pluginsDir -Force
Remove-Item $zipPath -Force
```

**macOS / Linux (Bash)**：

```bash
PLUGINS_DIR="$HOME/.gemini/config/plugins"
mkdir -p "$PLUGINS_DIR"
curl -fsSL -o /tmp/antigravity-html-preview.zip \
  "https://github.com/lzygogo/antigravity-html-preview/releases/latest/download/antigravity-html-preview-v1.1.1.zip"
unzip -oq /tmp/antigravity-html-preview.zip -d "$PLUGINS_DIR"
rm -f /tmp/antigravity-html-preview.zip
```

### 方式二：Git 克隆安装

```bash
git clone https://github.com/lzygogo/antigravity-html-preview.git ~/.gemini/config/plugins/antigravity-html-preview
```

安装后在 Antigravity 中打开 **自定义 / 插件（Customizations → Plugins）** 确认 **HTML Preview** 已启用（如侧边栏未立即出现，重启一次 Antigravity 即可）。点击右侧辅助面板顶部 **`+`** 菜单选择 **HTML Preview**，或点击对话中的 `sidecar://antigravity-html-preview/preview/` 链接即可打开。

## 安全与架构说明

- **仅监听本地回环地址**：基于官方 `sidecar_sdk` 仅绑定 `127.0.0.1`，所有 `POST` 接口均校验宿主 `X-Sidecar-Token`。
- **严格 iframe 隔离**：预览页面运行在无 `allow-same-origin` 权限的沙箱 `iframe` 中，页面内脚本无法访问父面板、`window.sidecar` 或宿主 Token。
- **用户主动触发 AI 联动**：`addArtifactComment` 与 `sendMessage` 仅在受信任父页面响应用户显式点击/按键时触发，绝不由 iframe 消息自动执行。
- **静态资源目录边界校验**：`GET /api/asset` 强制校验随机密钥 `ak`、已授权父目录、`realpathSync` 防目录穿越与符号链接逃逸（含 CSS `url(...)` 内部路径），并限制仅放行安全静态资源后缀。
- **零侵入零遥测**：不修改客户端 `.asar` 文件、不做 CDP 注入、不包含任何二进制可执行文件或外部统计上报。

## 本地自测

```bash
node --check ~/.gemini/config/plugins/antigravity-html-preview/sidecars/preview/server.mjs
node ~/.gemini/config/plugins/antigravity-html-preview/sidecars/preview/server.mjs --test
```

## 卸载

1. 在 Antigravity **Customizations → Plugins** 中关闭 **HTML Preview**。
2. 删除 `~/.gemini/config/plugins/antigravity-html-preview`（Windows 为 `%USERPROFILE%\.gemini\config\plugins\antigravity-html-preview`）。

## 开源协议

[MIT](./LICENSE) © 2026 [lzygogo](https://github.com/lzygogo)
