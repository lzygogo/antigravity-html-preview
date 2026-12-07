<div align="center">
  <img src="assets/logo.svg" alt="HTML Preview Logo" width="88" height="88" />
  <h1>Antigravity HTML Preview</h1>
  <p><strong>Interactive local HTML live previewer, selection quoter &amp; AI Q&amp;A workbench for Google Antigravity</strong></p>
  <p>
    <a href="https://github.com/lzygogo/antigravity-html-preview/actions/workflows/ci.yml">
      <img src="https://github.com/lzygogo/antigravity-html-preview/actions/workflows/ci.yml/badge.svg" alt="CI" />
    </a>
    <a href="https://github.com/lzygogo/antigravity-html-preview/releases/latest">
      <img src="https://img.shields.io/badge/Release-v1.1.0-2563eb?style=flat-square" alt="Release" />
    </a>
    <a href="./LICENSE">
      <img src="https://img.shields.io/badge/License-MIT-10b981?style=flat-square" alt="MIT License" />
    </a>
    <img src="https://img.shields.io/badge/Node-%3E%3D20.0.0-0f766e?style=flat-square" alt="Node >= 20" />
    <img src="https://img.shields.io/badge/Dependencies-Zero-6366f1?style=flat-square" alt="Zero Dependencies" />
  </p>
  <p>
    <strong>English</strong> · <a href="./README.zh-CN.md">简体中文</a> · <a href="./CHANGELOG.md">Changelog</a>
  </p>
</div>

**HTML Preview** (`antigravity-html-preview`) is a zero-dependency Google Antigravity `SIDECAR_UI_ENTRYPOINT_AUX_PANE` plugin that renders local `.html` / `.htm` pages and interactive data dashboards directly inside Antigravity's auxiliary side pane—complete with native vector zoom, scroll preservation, staged multi-quote review basket, element picking for SVG charts/tables/cards, and direct AI Q&A.

## Features

- **Workspace Auto-Discovery & Recent History**: Automatically scans active workspace folders for `.html` and `.htm` files (sorted newest first, skipping `node_modules`, `.git`, `.venv`, etc.), remembers up to 10 recently opened files, and supports manual path input for external files.
- **Sandboxed Interactive Rendering & Multi-File Asset Proxy**: Executes page-local scripts, SVG charts, and interactive controls inside an isolated `<iframe sandbox="allow-scripts allow-forms allow-popups allow-modals allow-downloads">` (without `allow-same-origin`). Securely serves relative HTML `src`/`href`, nested CSS `url(...)`/`@import`, and relative `fetch()` data requests (JSON/CSV/TXT) via an authenticated per-process `/api/asset` endpoint.
- **Crisp Native Vector Zoom & Calibration**: Uses document-level Chromium `zoom` (`50%`–`250%` step controls, preset dropdown, and **Fit Width**) with automatic coordinate calibration across Chromium versions and persistent zoom/auto-reload preferences.
- **Auto-Reload with Scroll Preservation & Source Toggle**: Polls the active file every 1.5s, preserves scroll offset across reloads, and switches between **Preview** and **Source** views in one click.
- **Selection Quoting, Element Picker & Staged Notes Basket**:
  - **Text Selection & Element Picker**: Drag-select text in **Preview** or **Source** (`L<start>-L<end>`), or toggle **框选元素 (Pick Element)** to hover-highlight and click any card, table, or SVG chart.
  - **Single or Batch AI Q&A**: Immediately ask AI (`window.sidecar.agent.sendMessage`), attach to the chat composer (`window.sidecar.ui.addArtifactComment`), or stage multiple quotes into the **Staged Notes Basket (`待发批注篮`)** to edit and send together.
- **One-Click External Browser Open**: Launch the current `.html` file in your OS default browser (`ShellExecute` on Windows, `open` on macOS, `xdg-open` on Linux) with full Unicode and special-character path support.

## Requirements

- **Google Antigravity** (2.0 Desktop / IDE supporting `plugin.json` and `SIDECAR_UI_ENTRYPOINT_AUX_PANE`)
- **Node.js >= 20.0.0** (bundled `sidecar_sdk` is loaded from the Antigravity host automatically; zero third-party `npm` packages required)

## Installation

### Option 1: Download Release ZIP (Recommended)

Download `antigravity-html-preview-v1.1.0.zip` from [GitHub Releases](https://github.com/lzygogo/antigravity-html-preview/releases/latest) and extract it into your global Antigravity plugins directory so `plugin.json` sits at `~/.gemini/config/plugins/antigravity-html-preview/plugin.json` (do **not** double-nest folders).

**Windows (PowerShell)**:

```powershell
$pluginsDir = Join-Path $env:USERPROFILE ".gemini\config\plugins"
New-Item -ItemType Directory -Force -Path $pluginsDir | Out-Null
$zipPath = Join-Path $env:TEMP "antigravity-html-preview-v1.1.0.zip"
Invoke-WebRequest -Uri "https://github.com/lzygogo/antigravity-html-preview/releases/latest/download/antigravity-html-preview-v1.1.0.zip" -OutFile $zipPath
Expand-Archive -Path $zipPath -DestinationPath $pluginsDir -Force
Remove-Item $zipPath -Force
```

**macOS / Linux (Bash)**:

```bash
PLUGINS_DIR="$HOME/.gemini/config/plugins"
mkdir -p "$PLUGINS_DIR"
curl -fsSL -o /tmp/antigravity-html-preview.zip \
  "https://github.com/lzygogo/antigravity-html-preview/releases/latest/download/antigravity-html-preview-v1.1.0.zip"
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
- **Asset Boundary Enforcement**: `GET /api/asset` requires a per-process random `ak` key, verifies the base directory is an authorized workspace root or opened HTML parent directory, blocks path traversal and symlink escapes via `realpathSync` (including inside CSS `url(...)`), and restricts served extensions to safe static web assets.
- **No Patching & No Telemetry**: Zero `.asar` patching, zero CDP injection, zero precompiled binaries, and zero external network requests.

## Self-Test

Verify syntax and run the built-in integration test suite locally (automatically uses the host `sidecar_sdk` when present, or a built-in loopback test harness in standalone CI environments):

```bash
node --check ~/.gemini/config/plugins/antigravity-html-preview/sidecars/preview/server.mjs
node ~/.gemini/config/plugins/antigravity-html-preview/sidecars/preview/server.mjs --test
```

## Uninstall

1. Disable **HTML Preview** in Antigravity **Customizations → Plugins**.
2. Delete `~/.gemini/config/plugins/antigravity-html-preview` (`%USERPROFILE%\.gemini\config\plugins\antigravity-html-preview` on Windows).

## License

[MIT](./LICENSE) © 2026 [lzygogo](https://github.com/lzygogo)
