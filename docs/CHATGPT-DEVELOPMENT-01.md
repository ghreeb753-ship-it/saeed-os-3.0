# ChatGPT development checkpoint 01 — domain replay (internal)
Base: 2d6e7f4ce4648a58c215bfb3d895469c7e249db0. Existing Android/Windows UI and app identity are unchanged.
## Implemented
- Replay now accepts twelve additional application event names: assignment.create, project.create, task.create, works.edit, works.state, calendar.personal.create, calendar.series.create, calendar.exception.create, calendar.attendance.mark, lecture.postpone, lecture.cancel, study.reorder.
- Calendar postponement/cancellation here handles the application command format (version/reason/times); distinct low-level Core payloads remain blocked. Retains original IDs, reminders, timestamps, version/dependency checks and existing transaction rollback.
- Tests generate events through the actual works/calendar/study command services, verify two separate SQLite databases, exercise a subsequent event over pinned TLS loopback, and verify invalid payloads/concurrent edits/reorders are refused.
- SHA256SUMS regenerated for version-controlled source files only (generated dist and node_modules excluded).
## Evidence
- 318/318 Node tests passed (10 new; sync suite 28/28).
- 8/8 Python build preflight tests passed; Linux package-layout smoke passed.
- Tests ran on Linux, Node 24.24.0. No native Android or Windows execution or real hotspot test.
## Remaining
- No native networking/GUI wiring, QR pairing, secure secret storage, or production builds in this checkpoint.
- Many operations (including study.move/copy, submissions, asset actions, goals, habits, exams, packages and legacy Core calendar payloads) still require explicit replay and conflict handling. Unknown events remain durable and block dependent events instead of falsely acknowledging or dropping them. Existing audit and release-gate flags intentionally remain unchanged.
- No changes to main, signing credentials, original app data, or final acceptance. This is not a release.
