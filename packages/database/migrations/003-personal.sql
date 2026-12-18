-- Append-only personal contributions, explicit period freezes, and manual grading.
CREATE TABLE goal_contributions (
 id TEXT PRIMARY KEY CHECK(length(id)=36), goal_id TEXT NOT NULL REFERENCES goals(id),
 source_key TEXT NOT NULL, value REAL NOT NULL CHECK(typeof(value) IN ('real','integer') AND value>0),
 occurred_at TEXT NOT NULL, event_id TEXT NOT NULL REFERENCES change_events(event_id), UNIQUE(goal_id,source_key)
);
CREATE TABLE habit_freezes (
 habit_id TEXT NOT NULL REFERENCES habits(id), period_key TEXT NOT NULL,
 event_id TEXT NOT NULL REFERENCES change_events(event_id), PRIMARY KEY(habit_id,period_key)
);
CREATE TABLE exam_manual_scores (
 attempt_id TEXT NOT NULL, exam_id TEXT NOT NULL, revision INTEGER NOT NULL, question_id TEXT NOT NULL,
 score REAL NOT NULL CHECK(typeof(score) IN ('real','integer') AND score>=0), event_id TEXT NOT NULL REFERENCES change_events(event_id),
 PRIMARY KEY(attempt_id,question_id), FOREIGN KEY(attempt_id,exam_id,revision) REFERENCES exam_attempts(id,exam_id,revision),
 FOREIGN KEY(exam_id,revision,question_id) REFERENCES exam_questions(exam_id,revision,question_id)
);
CREATE TRIGGER goal_contribution_immutable_update BEFORE UPDATE ON goal_contributions BEGIN SELECT RAISE(ABORT,'immutable goal contribution'); END;
CREATE TRIGGER goal_contribution_immutable_delete BEFORE DELETE ON goal_contributions BEGIN SELECT RAISE(ABORT,'immutable goal contribution'); END;
CREATE TRIGGER exam_answer_finished_insert BEFORE INSERT ON exam_answers WHEN (SELECT state FROM exam_attempts WHERE id=NEW.attempt_id)<>'in-progress' BEGIN SELECT RAISE(ABORT,'attempt closed'); END;
CREATE TRIGGER exam_answer_finished_update BEFORE UPDATE ON exam_answers WHEN (SELECT state FROM exam_attempts WHERE id=OLD.attempt_id)<>'in-progress' BEGIN SELECT RAISE(ABORT,'attempt closed'); END;
CREATE TRIGGER exam_answer_finished_delete BEFORE DELETE ON exam_answers WHEN (SELECT state FROM exam_attempts WHERE id=OLD.attempt_id)<>'in-progress' BEGIN SELECT RAISE(ABORT,'attempt closed'); END;
CREATE TRIGGER exam_manual_score_limit BEFORE INSERT ON exam_manual_scores WHEN NEW.score>(SELECT max_score FROM exam_questions WHERE exam_id=NEW.exam_id AND revision=NEW.revision AND question_id=NEW.question_id) BEGIN SELECT RAISE(ABORT,'score exceeds question maximum'); END;
CREATE TRIGGER exam_manual_score_limit_update BEFORE UPDATE ON exam_manual_scores WHEN NEW.score>(SELECT max_score FROM exam_questions WHERE exam_id=NEW.exam_id AND revision=NEW.revision AND question_id=NEW.question_id) BEGIN SELECT RAISE(ABORT,'score exceeds question maximum'); END;
