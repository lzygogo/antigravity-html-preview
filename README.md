<div align="center">
  <img src="assets/logo.svg" alt="HTML Preview Logo" width="88" height="88" />
  <h1>Antigravity HTML Preview</h1>
  <p><strong>Interactive local HTML live previewer, selection quoter &amp; AI Q&amp;A workbench for Google Antigravity</strong></p>
  <p>
    <a href="https://github.com/lzygogo/antigravity-html-preview/releases/latest">
      <img src="https://img.shields.io/badge/Release-v1.0.0-2563eb?style=flat-square" alt="Release" />
    </a>
    <a href="./LICENSE">
      <img src="https://img.shields.io/badge/License-MIT-10b981?style=flat-square" alt="MIT License" />
    </a>
    <img src="https://img.shields.io/badge/Node-%3E%3D20.0.0-0f766e?style=flat-square" alt="Node >= 20" />
    <img src="https://img.shields.io/badge/Dependencies-Zero-6366f1?style=flat-square" alt="Zero Dependencies" />
  </p>
  <p>
    <strong>English</strong> · <a href="./README.zh-CN.md">简体中文</a>
  </p>
</div>

**HTML Preview** (`antigravity-html-preview`) is a zero-dependency Google Antigravity `SIDECAR_UI_ENTRYPOINT_AUX_PANE` plugin that renders local `.html` / `.htm` pages and interactive data dashboards directly inside Antigravity's auxiliary side pane—complete with native vector zoom, auto-reload on save, selection quoting, element picking for SVG charts/tables/cards, and direct AI Q&A.

## Features

- **Workspace Auto-Discovery**: Automatically scans active workspace folders for `.html` and `.htm` files (sorted newest first, skipping `node_modules`, `.git`, `.venv`, etc.), plus manual path input for external files.
- **Sandboxed Interactive Rendering**: Executes page-local scripts, SVG charts, and interactive controls inside an isolated `<iframe sandbox="allow-scripts allow-forms allow-popups allow-modals allow-downloads">` (without `allow-same-origin`), while securely serving local relative CSS/JS/image/JSON assets via an authenticated per-process `/api/asset` endpoint.
- **Crisp Native Vector Zoom**: Uses document-level Chromium `zoom` (`50%`–`250%` step controls, preset dropdown, and **Fit Width**) instead of blurry CSS bitmap transforms, preserving sharp text and vector graphics.
- **Auto-Reload on Save & Source Toggle**: Polls the active file every 1.5s and reloads seamlessly when modified; switch between **Preview** and **Source** views in one click.
- **Selection Quoting & Element Picker AI Q&A**:
  - **Text Selection**: Drag-select text in either **Preview** or **Source** view (`L<start>-L<end>`) to pop up a floating action bar (**Ask AI** / **Quote to Composer** / **Copy**).
  - **Element Picker**: Toggle **框选元素 (Pick Element)** to hover-highlight and click any card, table, or SVG chart, extracting readable text plus an optional compact HTML snippet.
  - **Host Integration**: Attach quotes directly to your Antigravity chat composer via `window.sidecar.ui.addArtifactComment`, or send structured questions immediately to the active conversation via `window.sidecar.agent.sendMessage`.
- **One-Click External Browser Open**: Launch the current `.html` file in your OS default browser (`ShellExecute` on Windows, `open` on macOS, `xdg-open` on Linux) with full Unicode and special-character path support.

## Requirements

- **Google Antigravity** (2.0 Desktop / IDE supporting `plugin.json` and `SIDECAR_UI_ENTRYPOINT_AUX_PANE`)
- **Node.js >= 20.0.0** (bundled `sidecar_sdk` is loaded from the Antigravity host automatically; zero third-party `npm` packages required)

## Installation

### Option 1: Download Release ZIP (Recommended)

Download `antigravity-html-preview-v1.0.0.zip` from [GitHub Releases](https://github.com/lzygogo/antigravity-html-preview/releases/latest) and extract it into your global Antigravity plugins directory so `plugin.json` sits at `~/.gemini/config/plugins/antigravity-html-preview/plugin.json` (do **not** double-nest folders).

**Windows (PowerShell)**:

```powershell
$pluginsDir = Join-Path $env:USERPROFILE ".gemini\config\plugins"
New-Item -ItemType Directory -Force -Path $pluginsDir | Out-Null
$zipPath = Join-Path $env:TEMP "antigravity-html-preview-v1.0.0.zip"
Invoke-WebRequest -Uri "https://github.com/lzygogo/antigravity-html-preview/releases/latest/download/antigravity-html-preview-v1.0.0.zip" -OutFile $zipPath
Expand-Archive -Path $zipPath -DestinationPath $pluginsDir -Force
Remove-Item $zipPath -Force
```

**macOS / Linux (Bash)**:

```bash
PLUGINS_DIR="$HOME/.gemini/config/plugins"
mkdir -p "$PLUGINS_DIR"
curl -fsSL -o /tmp/antigravity-html-preview.zip \
  "https://github.com/lzygogo/antigravity-html-preview/releases/latest/download/antigravity-html-preview-v1.0.0.zip"
unzip -oq /tmp/antigravity-html-preview.zip -d "$PLUGINS_DIR"
rm -f /tmp/antigravity-html-preview.zip
```

### Option 2: Clone with Git

```bash
git clone https://github.com/lzygogo/antigravity-html-preview.git ~/.gemini/config/plugins/antigravity-html-preview
```

After installing, open **Customizations → Plugins** in Antigravity (or restart Antigravity once) and verify **HTML Preview** is enabled. Click the **`+`** button in the right-hand auxiliary pane and choose **HTML Preview**, or click a `sidecar://antigravity-html-preview/preview/` link in chat.

## Security & Architecture

- **Loopback-Only Sidecar**: Powered by the official host `sidecar_sdk` binding strictly to `127.0.0.1` with per-session `X-Sidecar-Token` authentication on all `POST` endpoints.
- **Iframe Isolation**: Preview content renders in an opaque-origin `sandbox` iframe **without** `allow-same-origin`, preventing local HTML scripts from accessing the parent sidecar window, host tokens, or `window.sidecar`.
- **Parent-Triggered AI Actions**: `addArtifactComment` and `sendMessage` are invoked strictly from explicit user clicks/keystrokes in the trusted parent UI—never automatically from iframe messages.
- **Asset Boundary Enforcement**: `GET /api/asset` requires a per-process random `ak` key, verifies the base directory is an authorized workspace root or opened HTML parent directory, blocks path traversal and symlink escapes via `realpathSync`, and restricts served extensions to safe static web assets.
- **No Patching & No Telemetry**: Zero `.asar` patching, zero CDP injection, zero precompiled binaries, and zero external network requests.

## Self-Test

Verify syntax and run the built-in integration test suite locally:

```bash
node --check ~/.gemini/config/plugins/antigravity-html-preview/sidecars/preview/server.mjs
node ~/.gemini/config/plugins/antigravity-html-preview/sidecars/preview/server.mjs --test
```

## Uninstall

1. Disable **HTML Preview** in Antigravity **Customizations → Plugins**.
2. Delete `~/.gemini/config/plugins/antigravity-html-preview` (`%USERPROFILE%\.gemini\config\plugins\antigravity-html-preview` on Windows).

## License

[MIT](./LICENSE) © 2026 [lzygogo](https://github.com/lzygogo)
