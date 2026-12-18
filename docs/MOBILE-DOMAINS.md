# Stage 15 — Android calendar, works and personal domains (candidate)

## Implemented source

- Android asset preparation reuses the actual desktop calendar and personal services and creates a synchronous metadata-only derivative of the works service, replacing the Node UUID and module paths. `domain-service.js` restricts mobile actions. Existing SQLite schema and Core remain unchanged.
- Calendar: weekly recurrences, exceptional lectures, personal events, subject association, original time preservation, individual postponement/cancellation, pending reminder time adjustments, attendance records/notes and elapsed statistics. Same calendar projection as desktop.
- Works: assignments (including no-file submissions), projects with separate folders, nested folders and notes, independent/project tasks, milestones, title and state edits, project task totals, archive/restore and shared calendar deadlines. No-file submissions are sealed via existing Core and preserve both submitted and recorded times. They remain self-recorded evidence, not independent proof.
- Personal: daily/weekly/monthly habit periods, completion/duration/count/abstinence types, log deduplication, freezing/unfreezing, goals/contributions, notes and archive/restore. Shared Today reads updated database records when refreshed.
- `domain-ui.js` mounts generated bilingual calendar/works/personal panels inside the five-route mobile shell. Mobile CSS makes calendar days stack and controls wrap. Unsupported native work-file and exam buttons are not offered; a visible scope note identifies these gaps. The existing preferences, study FAB policy and isolated study reader are unchanged.
- `generate_study_queries.mjs` extends fixed SQL IDs using executable domain scenarios, including the exact habit-unfreeze DELETE, not arbitrary SQL. Java bridge and JS adapter accept bounded finite real numbers as well as prior integer/string/null values. No new permission or bridge to imported content. The previous SQL allowlist test is extended to recognize DELETE while continuing to reject unregistered statements. All commands execute through one outer native transaction; native behavior not yet verified.

## Tests and limitations

`tests/mobile-domains.test.mjs` runs generated Android domain service assets through the actual fixed-ID adapter and a local Node SQLite surrogate of the native transaction bridge. Tests cover recurrence and subject link, desktop projection parity, postpone and reminder movement, attendance/cancellation, exceptional/personal events, stale rollback, project folder/task totals, foreign project rejection, no-file sealed submission and refusal of unverified attachments, archive/calendar, fractional habit/goal values, idempotency, freeze/unfreeze, note persistence, database reopen, arbitrary SQL/action refusal, and JS source syntax checks. These are not Android runtime or browser tests.

## Gates still open

- No Android SDK/Gradle build or actual Android WebView/SAF test, no APK or EXE. Native typed binding, transaction thread and timeout, navigation/back/lifecycle, Arabic/English rendering, layout and accessibility require real-platform tests. Prior gates 06–14 remain open.
- Native work-file import/version/export and byte verification for submission attachments are not implemented on Android in this stage. Attachment-backed submission is rejected rather than bypassing verification. Mobile work-file trash/restore also pending; previously stored metadata can be viewed. No-file submission only.
- Full series editing, attendance attachments, actual notifications, richer work metadata editing, nested task actions, report export, automatic habit timers/study-time coupling and advanced statistics remain pending. Stage 16 handles exams and import/backup/mobile integration; these gaps must also remain tracked through final acceptance. No claim of 51-section completion or native acceptance.
