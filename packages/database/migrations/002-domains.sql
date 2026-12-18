-- Domain storage foundation; business rules and platform integrations are later stages.
CREATE TABLE lecture_series (
 id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL DEFAULT 'lecture-series' CHECK(kind='lecture-series'),
 subject_id TEXT REFERENCES entities(id), timezone TEXT NOT NULL, recurrence_json TEXT NOT NULL,
 FOREIGN KEY(id,kind) REFERENCES entities(id,kind)
);
CREATE TABLE lecture_sessions (
 id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL DEFAULT 'lecture' CHECK(kind='lecture'),
 series_id TEXT REFERENCES lecture_series(id), original_start TEXT NOT NULL, original_end TEXT NOT NULL,
 starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, timezone TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN('scheduled','postponed','cancelled')), exceptional INTEGER NOT NULL CHECK(exceptional IN(0,1)),
 UNIQUE(series_id,original_start), CHECK(original_end>original_start AND ends_at>starts_at), CHECK(exceptional=0 OR series_id IS NULL),
 FOREIGN KEY(id,kind) REFERENCES entities(id,kind)
);
CREATE INDEX lectures_start ON lecture_sessions(starts_at,status);
CREATE TABLE attendance (
 id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL DEFAULT 'attendance' CHECK(kind='attendance'),
 lecture_id TEXT NOT NULL UNIQUE REFERENCES lecture_sessions(id), state TEXT NOT NULL CHECK(state IN('present','absent','late','excused','unrecorded')),
 recorded_at TEXT NOT NULL, event_id TEXT NOT NULL REFERENCES change_events(event_id), FOREIGN KEY(id,kind) REFERENCES entities(id,kind)
);
CREATE TABLE assignments (
 id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL DEFAULT 'assignment' CHECK(kind='assignment'), subject_id TEXT REFERENCES entities(id),
 assigned_at TEXT, due_at TEXT, status TEXT NOT NULL CHECK(status IN('pending','in-progress','done','archived')),
 FOREIGN KEY(id,kind) REFERENCES entities(id,kind)
);
CREATE TABLE projects (
 id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL DEFAULT 'project' CHECK(kind='project'),
 folder_id TEXT NOT NULL UNIQUE, folder_kind TEXT NOT NULL DEFAULT 'folder' CHECK(folder_kind='folder'),
 status TEXT NOT NULL CHECK(status IN('active','paused','completed','archived')),
 FOREIGN KEY(id,kind) REFERENCES entities(id,kind), FOREIGN KEY(folder_id,folder_kind) REFERENCES entities(id,kind)
);
CREATE TABLE submissions (
 id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL DEFAULT 'submission' CHECK(kind='submission'),
 assignment_id TEXT REFERENCES assignments(id), project_id TEXT REFERENCES projects(id),
 submitted_at TEXT NOT NULL, recorded_at TEXT NOT NULL, method TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
 event_id TEXT NOT NULL REFERENCES change_events(event_id), CHECK((assignment_id IS NULL)<>(project_id IS NULL)),
 FOREIGN KEY(id,kind) REFERENCES entities(id,kind)
);
CREATE TABLE submission_files (
 submission_id TEXT NOT NULL REFERENCES submissions(id), version_id TEXT NOT NULL REFERENCES file_versions(id),
 role TEXT NOT NULL CHECK(role IN('submitted','evidence')), PRIMARY KEY(submission_id,version_id,role)
);
-- A submission is staged and sealed within a single transaction. A sealed snapshot cannot acquire new files.
CREATE TABLE sealed_submissions (submission_id TEXT PRIMARY KEY NOT NULL REFERENCES submissions(id), sealed_event_id TEXT NOT NULL REFERENCES change_events(event_id));
CREATE TRIGGER submission_immutable_update BEFORE UPDATE ON submissions BEGIN SELECT RAISE(ABORT,'immutable submission'); END;
CREATE TRIGGER submission_immutable_delete BEFORE DELETE ON submissions BEGIN SELECT RAISE(ABORT,'immutable submission'); END;
CREATE TRIGGER submission_files_sealed BEFORE INSERT ON submission_files WHEN EXISTS(SELECT 1 FROM sealed_submissions WHERE submission_id=NEW.submission_id) BEGIN SELECT RAISE(ABORT,'sealed submission'); END;
CREATE TRIGGER submission_files_immutable_update BEFORE UPDATE ON submission_files BEGIN SELECT RAISE(ABORT,'immutable submission file'); END;
CREATE TRIGGER submission_files_immutable_delete BEFORE DELETE ON submission_files BEGIN SELECT RAISE(ABORT,'immutable submission file'); END;
CREATE TRIGGER submission_seal_immutable_update BEFORE UPDATE ON sealed_submissions BEGIN SELECT RAISE(ABORT,'immutable seal'); END;
CREATE TRIGGER submission_seal_immutable_delete BEFORE DELETE ON sealed_submissions BEGIN SELECT RAISE(ABORT,'immutable seal'); END;
CREATE TABLE tasks (
 id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL DEFAULT 'task' CHECK(kind='task'), project_id TEXT REFERENCES projects(id),
 due_at TEXT, state TEXT NOT NULL CHECK(state IN('todo','doing','done','cancelled')), FOREIGN KEY(id,kind) REFERENCES entities(id,kind)
);
CREATE TABLE habits (
 id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL DEFAULT 'habit' CHECK(kind='habit'), metric TEXT NOT NULL CHECK(metric IN('completion','duration','count','abstinence')),
 target REAL NOT NULL CHECK(typeof(target) IN('real','integer') AND target>0), schedule_json TEXT NOT NULL, timezone TEXT NOT NULL,
 FOREIGN KEY(id,kind) REFERENCES entities(id,kind)
);
CREATE TABLE habit_logs (
 id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL DEFAULT 'habit-log' CHECK(kind='habit-log'), habit_id TEXT NOT NULL REFERENCES habits(id),
 period_key TEXT NOT NULL, source_key TEXT NOT NULL, value REAL NOT NULL CHECK(typeof(value) IN('real','integer') AND value>=0),
 occurred_at TEXT NOT NULL, event_id TEXT NOT NULL REFERENCES change_events(event_id), UNIQUE(habit_id,period_key,source_key),
 FOREIGN KEY(id,kind) REFERENCES entities(id,kind)
);
CREATE TABLE goals (
 id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL DEFAULT 'goal' CHECK(kind='goal'),
 target REAL NOT NULL CHECK(typeof(target) IN('real','integer') AND target>0), unit TEXT NOT NULL, due_at TEXT, FOREIGN KEY(id,kind) REFERENCES entities(id,kind)
);
CREATE TABLE exams (
 id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL DEFAULT 'exam' CHECK(kind='exam'), FOREIGN KEY(id,kind) REFERENCES entities(id,kind)
);
CREATE TABLE exam_revisions (
 exam_id TEXT NOT NULL REFERENCES exams(id), revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision>=1),
 mode TEXT NOT NULL CHECK(mode IN('html','native')), hash TEXT REFERENCES blobs(hash), config_json TEXT NOT NULL,
 CHECK(mode<>'html' OR hash IS NOT NULL), PRIMARY KEY(exam_id,revision)
);
CREATE TABLE exam_questions (
 exam_id TEXT NOT NULL, revision INTEGER NOT NULL, question_id TEXT NOT NULL CHECK(length(question_id) BETWEEN 1 AND 128),
 body_json TEXT NOT NULL, max_score REAL NOT NULL CHECK(typeof(max_score) IN('real','integer') AND max_score>=0),
 PRIMARY KEY(exam_id,revision,question_id), FOREIGN KEY(exam_id,revision) REFERENCES exam_revisions(exam_id,revision)
);
CREATE TABLE exam_attempts (
 id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL DEFAULT 'exam-attempt' CHECK(kind='exam-attempt'),
 exam_id TEXT NOT NULL, revision INTEGER NOT NULL, started_at TEXT NOT NULL, finished_at TEXT,
 state TEXT NOT NULL CHECK(state IN('in-progress','finished','abandoned')), result_source TEXT CHECK(result_source IN('app-graded','html-reported','manual')),
 score REAL, max_score REAL, CHECK((score IS NULL AND max_score IS NULL) OR (score IS NOT NULL AND max_score IS NOT NULL AND typeof(score) IN('integer','real') AND typeof(max_score) IN('integer','real') AND score>=0 AND max_score>=score)),
 CHECK((state='in-progress' AND finished_at IS NULL) OR (state<>'in-progress' AND finished_at IS NOT NULL)),
 CHECK(finished_at IS NULL OR finished_at>=started_at), UNIQUE(id,exam_id,revision),
 FOREIGN KEY(id,kind) REFERENCES entities(id,kind), FOREIGN KEY(exam_id,revision) REFERENCES exam_revisions(exam_id,revision)
);
CREATE TABLE exam_answers (
 attempt_id TEXT NOT NULL, exam_id TEXT NOT NULL, revision INTEGER NOT NULL, question_id TEXT NOT NULL,
 answer_json TEXT NOT NULL, event_id TEXT NOT NULL REFERENCES change_events(event_id), PRIMARY KEY(attempt_id,question_id),
 FOREIGN KEY(attempt_id,exam_id,revision) REFERENCES exam_attempts(id,exam_id,revision), FOREIGN KEY(exam_id,revision,question_id) REFERENCES exam_questions(exam_id,revision,question_id)
);
CREATE TABLE sync_cursors (
 peer_id TEXT NOT NULL REFERENCES devices(id), origin_id TEXT NOT NULL REFERENCES devices(id),
 contiguous_sequence INTEGER NOT NULL CHECK(typeof(contiguous_sequence)='integer' AND contiguous_sequence>=0), PRIMARY KEY(peer_id,origin_id)
);
CREATE TABLE conflicts (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36), entity_id TEXT NOT NULL CHECK(length(entity_id)=36),
 left_event_id TEXT NOT NULL REFERENCES change_events(event_id), right_event_id TEXT NOT NULL REFERENCES change_events(event_id),
 resolution_event_id TEXT REFERENCES change_events(event_id), details_json TEXT NOT NULL,
 CHECK(left_event_id<>right_event_id), UNIQUE(entity_id,left_event_id,right_event_id)
);
CREATE TABLE reminders (
 id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL DEFAULT 'reminder' CHECK(kind='reminder'), target_id TEXT REFERENCES entities(id),
 due_at TEXT NOT NULL, timezone TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN('pending','cancelled','delivered')),
 FOREIGN KEY(id,kind) REFERENCES entities(id,kind)
);
CREATE INDEX reminders_due ON reminders(state,due_at);
CREATE TABLE study_sessions (
 id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL DEFAULT 'study-session' CHECK(kind='study-session'), document_id TEXT REFERENCES documents(id),
 started_at TEXT NOT NULL, ended_at TEXT, CHECK(ended_at IS NULL OR ended_at>=started_at), FOREIGN KEY(id,kind) REFERENCES entities(id,kind)
);
