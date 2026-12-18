# Stage 19 — Engineering audit checkpoint; release blocked

## Evidence and method
Verified the Stage 18 ZIP against its internal SHA256SUMS before extracting/modifying. Its unpacked working directory had an independently modified README, so the archived verified checkpoint was used, not the working directory. The immutable 51-section/269-group requirements baseline remains unchanged. `REQUIREMENTS-AUDIT.csv` and `.json` provide a conservative manual triage for each group, with section evidence references and a section-level open-gap note. The references are navigation aids, not proof of every clause in each group. No native or product acceptance is asserted. The original full conversation/document is not independently available as a verbatim artifact here; this audit covers the preserved baseline.

Counts: 142 groups with partial local reference evidence; 60 candidate-source groups not verified on platforms; 38 missing/blocked; 29 process/document evidence only. These counts are not a project percentage or final completion rating. 0/269 accepted at product level.

## Targeted correction and verification
`apps/windows/runtime/sync-events.mjs`: previously materialized all change_events in JS, then selected a bounded batch. Now SQLite selects only unacknowledged events for the supplied per-origin cursors in deterministic order and applies the limit before JS materialization. This does not establish a fully indexed scalable query, byte-size negotiation, or multi-peer forwarding. Two new sync regression cases: bounded missing batches and independent origin cursor filtering. 18/18 sync cases pass. Reference-only in-memory performance probe with 1000 folder events returned exactly 20 missing events (951–970); recorded timings in STAGE19-PERFORMANCE.txt are not device benchmarks.

Build and baseline check pass. 308 distinct Node test names reported `ok`, 0 `not ok` in the six stage 19 logs. Two groups were interrupted by execution timeouts; remaining cases were run separately. Some tests overlap, counted once. This is not one uninterrupted suite. No new JVM or native UI tests executed. Historical JVM ZIP evidence retained separately.

## Release blockers (in addition to all section gaps in matrix)
1. No Android SDK/Gradle or Windows .NET/WPF build environment, no native compilation, no real WebView/SAF/Windows UI or device network testing. Android candidate ID and icon are not the original, versionCode unverified. Android requires asset generation. Desktop Windows script currently bundles Node but not the Python runtime required for archive operations or the offline WebView2 runtime; no installer. No signed APK, EXE or setup exists.
2. Sync is Linux reference only: 12 event operations, many domains unsupported, pending events can stall origin, no QR/native credentials/discovery/native adapters or conflict UI. Preserve all original data and immutable submission versions.
3. HTML exam integration is not implemented end-to-end. Reader actual native isolation, legacy protocol, resource packages and large HTML, all three Windows view modes, resume and live card updates remain open. Do not claim isolation has passed runtime security tests.
4. Android attachment packages, actual work file ingestion/export, backups and app lock remain incomplete. Desktop backup activation/encryption and notification delivery remain incomplete. Import confirmation, unsupported domain operations and templates need completion.
5. Original S16/S17 package ID, public signing fingerprint, app icon, original cyber animation/function and real database/protocol unavailable. Never request private signing key in chat. Migration is a normalized intermediate reference, not tested on actual old data. Do not require uninstall or overwrite old data.
6. Full UI, accessibility, keyboard/mouse, DPI, real performance, power-loss, adversarial security and cross-device end-to-end validation are still required. This is a source audit, not a comprehensive penetration test or device performance certification.

## Release acceptance round (only after implementation and internal native builds are ready)
| ID | Scenario | Evidence required |
|---|---|---|
| A01 | Android clean install and in-place upgrade, old identity and data | Actual builds, package/cert/version checks, migration reconciliation and rollback |
| A02 | Windows 10 x64 offline installer | Clean Windows install and offline launch including Node/Python/WebView2 dependencies |
| A03 | Both UI designs and 6 themes, RTL/LTR, exclusive FAB, accessibility | Real device screenshots and functional keyboard/touch/DPI checks |
| A04 | Library mixed tree, contextual addition, batch file operations and trash | Actual file bytes, stable IDs, no duplicate progress or misplaced additions |
| A05 | Old/new HTML lesson and assets, interactive CSS/JS, resume and full screen | Real reader sessions, exact progress and native isolation tests |
| A06 | Calendar/attendance with recurring, postponed, cancelled and exceptional lectures | Actual UI results, no duplicate attendance, reminder delivery/rescheduling |
| A07 | Assignments/projects/immutable submissions | Verify original bytes, recorded vs actual timestamp, export and restore on both platforms |
| A08 | Habits/goals/tasks/notes | Timers, freezes, recurrence, linked activity and persistence |
| A09 | JSON and HTML exams | Actual interactive attempts, saved results, manual grading, reported vs verified scores, retry and resume |
| A10 | Mixed .saeed semester, all types, assets, updates, duplicates and invalid archives | Per-domain records on both platforms; atomic rollback and confirmations |
| A11 | Wi-Fi and hotspot with no Internet | Actual native bidirectional pairing/revocation, all domain changes, conflicts, reset/tombstones and interrupted file transfer |
| A12 | Backup/restore, credentials, app lock and untrusted HTML/ZIP | No destructive activation, verified bytes/relations, negative security cases |
| A13 | Performance, crash recovery, source/rebuild/install docs and release hashes | Actual measurements and reproducible builds, complete audit evidence and final binaries |

Do not request preview installations from the owner. Stage 20 can only prepare a build/release candidate workflow after closing implementation gaps and obtaining appropriate build environments. `tools/release_gate.py` currently returns exit code 1 deliberately. This is a conservative procedural check, not a substitute for actual tests or signed artifacts. All open gates remain open.
