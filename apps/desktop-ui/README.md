# Desktop UI — Stage 06
Actual trusted shell source: `src/index.html`, `shell.css`, `shell.js`, `model.js`. Uses the real Today projection through native WebView2 messaging; the test-only server exposes the same data via HTTP on loopback. Other route workspaces are explicitly pending. Browser tests require Playwright and a permitted Chromium environment. No browser pass is claimed here. See `docs/DESKTOP-SHELL.md`.

Stage 07: `src/library.js` implements the study workspace using the fixed study command bridge; `test/browser.py` includes a UI creation and point-flow test for a permitted browser environment. Native attachment picker is only available in the WPF host. See `docs/DESKTOP-LIBRARY.md`.
