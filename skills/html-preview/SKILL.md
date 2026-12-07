---
name: html-preview
description: 打开与使用 HTML Preview 侧边栏工作台，用于在 Antigravity 右侧辅助面板实时交互预览本地 .html / .htm 文件（支持沙箱渲染、缩放、保存自动刷新与一键外部浏览器打开）。
---

# HTML Preview 侧边栏预览

`antigravity-html-preview` 是全局启用的 Antigravity 辅助面板插件，专门用于在右侧面板内直接渲染本地 `.html` / `.htm` 交互式页面与数据看板。

## 一键唤起侧边栏与直达指定 HTML 文件

- **打开/切换侧边栏**：
  ```markdown
  [打开 HTML Preview](sidecar://antigravity-html-preview/preview/)
  ```
- **直达预览指定 HTML 文件**：
  ```markdown
  [在 HTML Preview 中预览 <文件名>](sidecar://antigravity-html-preview/preview/?file=<URL编码后的绝对路径>)
  ```
  - 路径统一使用正斜杠 `/`（Windows 如 `D:/path/to/index.html`）。
  - 路径中的空格（`%20`）、括号（`%28`/`%29`）、`#`（`%23`）与中文需做 URL 编码。

## 主要功能

1. **自动发现工作区 HTML**：自动列出活跃工作区内的 `.html` / `.htm` 文件（按修改时间倒序排列），也支持点击「路径」手动输入工作区外的 HTML 文件路径。
2. **安全沙箱渲染与缩放**：在隔离 `iframe` 中执行页面内交互脚本与 SVG/CSS 动画，支持「自适应宽度」及百分比缩放。
3. **保存自动刷新与滚动记忆**：开启「自动刷新」后，文件修改将在 1.5 秒内自动重载，并保留当前滚动浏览位置。
4. **源码切换与外部打开**：支持一键切换查看源码，或通过「浏览器打开」调用系统默认浏览器。
5. **划词/框选引用与提问交互**：在渲染预览或源码视图中拖拽选中文本会弹出浮动操作条（「提问 AI」「直接引用」「＋ 待发批注」「复制」），也支持点击顶栏「框选元素」点选 SVG 图表、表格或卡片；可单条立即发送/挂载，也可加入「待发批注篮」累加多条后一键合并发给 AI。
