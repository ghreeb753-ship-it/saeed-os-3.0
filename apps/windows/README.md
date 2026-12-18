# Windows host — Stage 06 candidate
WPF/.NET 8 + WebView2 trusted shell with fixed Node 22 SQLite/Core Today sidecar. No EXE built. See `docs/DESKTOP-SHELL.md`. `build-stage06.ps1` is an untested internal build script, requiring Windows development environment, Node executable and WebView2 runtime. Not an installer or user-facing instruction. Reader isolation and native file/network services are later stages.

Stage 07 adds the study commands and native single-file picker candidate, with local SQLite and attachment bytes tests. The existing build script copies the entire runtime and UI folders. Windows compilation and acceptance remain open. See `docs/DESKTOP-LIBRARY.md`.
