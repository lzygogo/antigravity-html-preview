# Changelog

All notable changes to **Antigravity HTML Preview** (`antigravity-html-preview`) are documented in this file.

## [1.1.1] - 2026-12-10

### Changed
- **Disable Automatic Side-Pane Hijacking**: Removed `file_extensions` (`[".html", ".htm"]`) from `sidecars/preview/sidecar.json` so generating or opening `.html` files or `generative_ui` inline artifacts no longer auto-opens or overrides the right-hand side pane. Manual on-demand access via the `+` menu and `sidecar://` preview links remains unchanged.
- **Skip Preview Capsules for Inline Artifacts**: Updated `rules/AGENTS.md` to only emit `sidecar://` preview links for standalone local project `.html`/`.htm` files, skipping `generative_ui` `<agent-embed>` artifacts.

## [1.1.0] - 2026-12-07

### Added
- **Scroll Position Preservation**: Remembers `scrollX` / `scrollY` per file and restores position cleanly after auto-reload or manual refresh.
- **Staged Notes Basket (`待发批注篮`)**: Collect multiple text selections or picked elements across a page, edit per-note comments and a summary instruction, and batch-attach or batch-send all notes to AI in one prompt.
- **Preference & History Persistence**: Persists zoom level, auto-reload toggle, and up to 10 recently opened HTML files in `localStorage` (`html-preview-prefs:v1`).
- **CSS `url(...)` & Relative `fetch()` Proxy**: Rewrites relative `url(...)` / `@import` inside served `.css` assets (with strict directory boundary checks) and proxies relative `fetch()` requests inside the sandboxed preview so multi-file pages and local JSON/CSV dashboards load cleanly.
- **Self-Calibrating Zoom Coordinates**: Automatically calibrates `getBoundingClientRect()` coordinates across Chromium CSS `zoom` implementations so element highlight overlays and floating selection bars stay pixel-aligned at every zoom level.
- **Cross-Platform GitHub Actions CI**: Added `.github/workflows/ci.yml` running syntax checks, manifest validation, security hygiene checks, and `server.mjs --test` across `ubuntu-latest`, `macos-latest`, and `windows-latest` on Node.js 20 & 22.

## [1.0.0] - 2026-12-07

### Added
- Initial public release of **HTML Preview** (`SIDECAR_UI_ENTRYPOINT_AUX_PANE`) with zero third-party npm dependencies.
- Workspace `.html` / `.htm` auto-discovery, sandboxed iframe rendering with authenticated local relative asset serving, native vector zoom (`50%`–`250%` + Fit Width), auto-reload on save, source view toggle, text selection quoting & element picker AI Q&A, and one-click external browser open.
