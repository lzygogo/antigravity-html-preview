# HTML Preview 预览胶囊规则

当你在当前对话中创建、修改或交付独立的本地项目 `.html` 或 `.htm` 文件时，请在回复末尾附带一条可点击的 HTML Preview 预览胶囊链接，方便用户在 Antigravity 右侧辅助面板手动按需交互查看（**若为对话内直接通过 `<agent-embed>` 内嵌渲染的 `generative_ui` 交互图产物，则跳过，避免重复入口**）：

- 格式：`[在 HTML Preview 中预览 <文件名>](sidecar://antigravity-html-preview/preview/?file=<URL编码后的绝对路径>)`
- 绝对路径使用正斜杠 `/`（例如 `D:/path/to/dashboard.html`），并对空格（`%20`）、括号（`%28` / `%29`）、`#`（`%23`）以及非 ASCII 中文字符进行 URL 编码。
- 若同时交付多个独立 HTML 文件，为主要交付文件提供直达链接，或补充通用入口 `[打开 HTML Preview](sidecar://antigravity-html-preview/preview/)`。
