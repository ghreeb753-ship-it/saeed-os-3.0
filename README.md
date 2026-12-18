# SAEED OS 3.0 — Stage 18 checkpoint

حزمة مصدرية تراكمية لحفظ التقدم، وليست تطبيقًا للتثبيت.

- المرحلة 01: `requirements/requirements.json` — 51 قسمًا و269 مجموعة متطلبات، المعمارية والعقود الأولية.
- المرحلة 02: `packages/database/` — مخطط SQLite وترحيل ومعاملات وسجل أحداث.
- المرحلة 03: `packages/core/` — خدمات النطاق الأولية للمكتبة والوثائق والتقدم والمحاضرات والحضور والتكليفات والمشاريع والتسليم وملخص اليوم.
- المرحلة 04: `packages/vault/` — حفظ فعلي للملفات بالبصمة، إصدارات ثابتة، تصدير متحقق منه، سلة منطقية واستعادة، تحقق من مرفقات التسليم. محول مرجعي Linux فقط.
- `docs/VAULT.md` — التفاصيل والحدود.
- `docs/STAGE04-TESTS.txt` — نتائج 74 اختبارًا محليًا ناجحًا، منها 20 جديدة.
- `docs/STATUS.json` — نقطة الاستئناف التالية موثقة في ملف الحالة المتجدد (المرحلة 19).

## إعادة الفحص
Node.js 22 (node:sqlite)، npm، TypeScript 5.8.3 وPython 3. في بيئة Linux نفذ `npm test` بعد توفر الأدوات. تحقق من الحزمة قبل تعديلها: `sha256sum -c SHA256SUMS`.

## الحدود
لا يوجد APK أو EXE، ولا محول تخزين Android أو Windows بعد. اختبارات محلية فقط، ولم تُختبر الهجرة الحقيقية من S16/S17. لم يكتمل الاستيراد الشامل أو المزامنة أو الواجهات أو النسخ الاحتياطي. لا حذف مادي تلقائي للملفات، ولا إصلاح تلقائي للكائنات التالفة. لا اعتماد نهائي لمتطلبات المنتج.

## Stage 05 — Protocols candidate checkpoint

Cumulative source: stages 01–05. `npm test` passed 102 tests (74 regression, 28 new). `docs/PROTOCOLS.md` documents version 1 candidate contracts; `packages/protocols` contains TypeScript validators, JSON Schemas, browser SDK, self-contained HTML lesson/exam templates, an actual mixed `.saeed` ZIP, update manifest, AI prompt and local read-only ZIP reference adapter. The adapter verifies bytes, hashes and embedded metadata without executing imported HTML. Import planning is read-only, not a full importer. Full domain mappings, persisted attempts, native frame/session isolation, transactional import/rollback and authenticated network synchronization remain pending in their integration phases. No APK or EXE was built. Native toolchains and real S16/S17 source remain unavailable. Next: stage 06 Windows shell.

## Stage 06 — Desktop shell
Implemented trusted shell source, preference model, SQLite Today projection and uncompiled WPF/WebView2 host candidate. 115/115 automated non-browser tests passed; Chromium browser tests were blocked by managed URL policy and .NET tools unavailable. Stage 06 acceptance remains open; no EXE or APK. See `docs/DESKTOP-SHELL.md`, `docs/STAGE06-TESTS.txt`, `docs/STAGE06-BROWSER-BLOCKED.txt`, `docs/STATUS.json`.

## Stage 07 — Desktop study library
Implemented library command/UI and native attachment picker source, with 134/134 local tests passed (19 new). Stage 06 and 07 native/browser acceptance gates remain open. Direct HTML import and reader are next; no binaries delivered. See `docs/DESKTOP-LIBRARY.md`, `docs/STAGE07-TESTS.txt`, `docs/STATUS.json`.

## Stage 08 — Desktop HTML reader
Direct HTML import and verified bytes, progress/session and native WebView2 reader candidate. 149/149 local tests (15 new); native/browser tests not run. Stages 06–08 gates remain open. See `docs/DESKTOP-READER.md`, `docs/STAGE08-TESTS.txt`, `docs/STATUS.json`. Next: stage 09 calendar/attendance. No binaries.

## Stage 09 — Desktop calendar and attendance
Implemented calendar command and UI candidate, weekly recurrence, exceptional and personal appointments, individual postponement/cancellation with original times and pending reminder changes, attendance with notes, elapsed per-subject totals and real database projections. 169/169 local tests (20 new). Stage 06–09 acceptance gates remain open; no native build or browser execution verified. Full series editing/import, actual notification delivery and further integration remain pending. See `docs/DESKTOP-CALENDAR.md`, `docs/STAGE09-TESTS.txt`, `docs/STATUS.json`. Next: stage 10. No binaries.

## Stage 10 — Desktop works
Implemented assignment/project/task services, separate project workspaces, nested folders and notes, real Vault file version operations, verified immutable submissions and export, task totals, archive state, Today/calendar integration and bilingual works UI/native picker candidate. 188/188 local tests (19 new). Gates 06–10 remain open; native build, browser and real Windows tests not executed. See `docs/DESKTOP-WORKS.md`, `docs/STAGE10-TESTS.txt` and `docs/STATUS.json`. Next: stage 11 habits/goals/exams. No binaries.

## Stage 11 — Desktop habits, goals, notes and native exam attempts
Added schema v3, personal command services, cumulative goal records, habit period logs and freezes, standalone notes, native JSON exam revisions, persisted timed/practice attempts, exact/manual grading and wrong-question retry. Bilingual More UI and native bridge source. 210/210 local tests (22 new). No HTML exam execution or native/visual acceptance yet; gates 06–11 remain open. See `docs/DESKTOP-PERSONAL.md`, `docs/STAGE11-TESTS.txt`, `docs/STATUS.json`. Next: stage 12 Windows integration. No APK or EXE.

## Stage 12 — Desktop integration candidate
Implemented transactional import of supported `.saeed` mixed domains and actual assets, global search, archive/trash indexes and statistics, verified database+Vault snapshots and isolated restoration, More/library UI and native picker source. All 226 local automated tests passed (16 new); a real mixed package imported through the CLI and populated seven lecture occurrences. Gates 06–12 remain open. No APK or EXE. See `docs/DESKTOP-INTEGRATION.md`, `docs/STAGE12-TESTS.txt`, `docs/STAGE12-CLI.txt`, `docs/STATUS.json`. Next: stage 13 Android foundation; no unsupported closure claims.

## Stage 13 — Android foundation candidate
Added native Java Android source, shared SQLite migration assets, restricted read-only bridge, actual shared Core progress and Today projection, five bottom routes, six themes, persistent preferences and exclusive FAB policy. 236/236 local tests (10 new); all previous source and requirements preserved. A first full regression run was interrupted by the execution environment, then a complete rerun passed. No native build or browser/device execution, no APK or EXE. Original package, signing and icon assets remain unverified; other mobile sections explicitly pending. See `docs/MOBILE-FOUNDATION.md`, `docs/STAGE13-TESTS.txt` and `docs/STATUS.json`. Next: stage 14, with gates 06–13 open.

## Stage 14 — Android study library candidate
Implemented actual shared library command source, fixed-ID transactional SQLite bridge, contextual picker and native verified-file storage candidate, isolated HTML reader and Core progress tracking, selection and trash UI. Fixed a missing destination binding in the prior move sort-key query; 252/252 local tests passed (16 new), and four Java sources parsed without syntax errors. No Android SDK compilation, device/SAF/WebView execution or APK/EXE; native acceptance gates 06–14 remain open. See `docs/MOBILE-STUDY.md`, `docs/STAGE14-TESTS.txt`, `docs/STAGE14-JAVA-SYNTAX.txt` and `docs/STATUS.json`. Next: stage 15, as dependent source work only.

## Stage 15 — Android calendar, works and personal domains
Shared calendar, works metadata (no-file sealed submissions), project folders/tasks, habits/goals/notes and bilingual mobile panels, fixed-ID SQL bridge with finite decimal values and specific unfreeze deletion. 266/266 local tests passed across two regression groups (14 new), Java syntax parsed only. Native work attachments and actual Android/Windows execution remain pending. No APK/EXE. See `docs/MOBILE-DOMAINS.md`, `docs/STAGE15-TESTS.txt`, `docs/STATUS.json`. Next: Stage 16 mobile integration as dependent source work, with gates 06–15 open.

## Stage 16 — Android integration candidate
Shared native JSON exam attempts and grading accessible in More; global literal search, archive/trash and statistics; transactional metadata-only .saeed import with fixed SQL and bounded Java manifest ZIP parser. 278 distinct Node tests passed across groups (12 new); 8 JVM archive cases passed; five Android Java source files syntax-parsed only. Gates 06–16 remain open. Asset packages, HTML exam bridge, native work-file ingestion/export, Android backup/restore and app lock remain pending, as do actual platform builds/tests. No APK or EXE. See `docs/MOBILE-INTEGRATION.md`, `docs/STAGE16-TESTS.txt`, `docs/STATUS.json`. Next: stage 17, dependent source work only.

## Stage 17 — Local sync reference candidate
Allowlisted transactional event replay and durable conflict/pending inbox; explicit trusted peers, pinned TLS 1.3 reference transport, selected resumable verified Vault object download, development CLI. 16 new Node tests passed; 278 prior distinct Node tests passed across regression groups (294 total). Two separate databases exchanged over real loopback TLS, 600,000-byte object resumed and verified. No native Android/Windows integration or Wi-Fi/Hotspot tests. Most domain replay and conflict resolution/QR pairing are pending; stage 17 gate remains open. No APK/EXE. See `docs/LOCAL-SYNC.md`, `docs/STAGE17-TESTS.txt`, `docs/STATUS.json`. Next: stage 18 dependent source work only.

## Stage 18 — compatibility and migration reference
Added strict normalized legacy export inspection and migration to an isolated destination, original HTML byte preservation, ID map, contextual hierarchy and order, deduplication, explicit page mapping and pending-progress report, compatible `.saeed.zip` suffix conversion and backup/restore verification. **306 distinct Node tests observed passing** (12 new), split regression evidence; no native or authentic legacy migration. See `docs/MIGRATION.md`, `docs/STAGE18-TESTS.txt`, `docs/STATUS.json`, `tools/migrate-legacy.mjs` and the synthetic example under `packages/protocols/examples/legacy-normalized`. The migration CLI is not integrated with the native hosts and is not an S16/S17 reader. Stage 18 gate remains open. Next stage 19 comprehensive audit and targeted corrections; no binaries.

## Stage 18 — normalized migration reference
12 new Node cases; 306 distinct cases observed passing across groups. Actual legacy source unavailable; migration is intermediate-format only. See docs/MIGRATION.md and docs/STAGE18-TESTS.txt.

## Stage 19 — comprehensive audit checkpoint (release blocked)
269 groups triaged in docs/REQUIREMENTS-AUDIT.csv and .json; no product acceptance. Fixed bounded sync export; 308 distinct Node cases observed passing across grouped runs (2 new). See docs/STAGE19-AUDIT.md, docs/STAGE19-TESTS.txt and docs/STATUS.json. `python3 tools/release_gate.py` intentionally returns 1. No APK or EXE. Stage 20 cannot be called final without closing blockers.

## Stage 20 — build preparation, release blocked
Verified Stage 19 checkpoint. Added internal Android and Windows build preparation, runtime selection for Windows and a fail-closed prerequisite probe. TypeScript and Android asset generation passed; eight new Python preflight cases, 64 focused existing Node cases and reference packaging-layout smoke passed. No native APK/EXE or installer built; no final product acceptance, all Stage 19 blockers still apply. Read `docs/STAGE20-RELEASE.md` before continuing. This archive is an engineering source handoff, not a user-installable preview or final release.

## Post-stage 20 — cloud build evidence and local sync continuation

GitHub Actions at commit `2d6e7f4ce4648a58c215bfb3d895469c7e249db0` successfully built an **internal Windows x64 installer**, an **unsigned Android release APK**, and a **debug-signed Android APK with the isolated development identity**. These are internal artifacts, not the final approved product. See `docs/STATUS.json` for run/artifact IDs; legacy signing identity, real native device testing, physical Wi-Fi/Hotspot and product requirements are still unverified. The archived Stage 20 statements above describe their historical checkpoint, not current cloud build availability.

Continued work: added conflict-safe sync of the full study sibling order, canonical reorder event payloads, and local-origin-only TLS export to prevent unsupported third-party forwarding. 24 focused local sync cases passed (six added). Full CI for this change remains to be run, and all product acceptance gates remain open. See `docs/LOCAL-SYNC.md`. No schema migrations, signing changes, or release gate bypasses. `SHA256SUMS` belongs to the historical source checkpoint, rather than a live manifest of later Git commits.
