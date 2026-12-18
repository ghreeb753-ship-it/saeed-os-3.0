-- Portable SQLite; caller must enable foreign_keys and wrap in a transaction.
CREATE TABLE devices (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36), label TEXT NOT NULL CHECK(length(trim(label))>0),
 next_sequence INTEGER NOT NULL DEFAULT 1 CHECK(typeof(next_sequence)='integer' AND next_sequence>=1),
 created_at TEXT NOT NULL, revoked_at TEXT
);
CREATE TABLE local_identity (singleton INTEGER PRIMARY KEY CHECK(singleton=1), device_id TEXT NOT NULL UNIQUE REFERENCES devices(id));
CREATE TABLE change_events (
 event_id TEXT PRIMARY KEY NOT NULL CHECK(length(event_id)=36), device_id TEXT NOT NULL REFERENCES devices(id),
 sequence INTEGER NOT NULL CHECK(typeof(sequence)='integer' AND sequence>=1),
 logical_clock INTEGER NOT NULL CHECK(typeof(logical_clock)='integer' AND logical_clock>=1),
 entity_id TEXT NOT NULL CHECK(length(entity_id)=36), operation TEXT NOT NULL CHECK(length(operation)>0),
 occurred_at TEXT NOT NULL, recorded_at TEXT NOT NULL, contract_version INTEGER NOT NULL CHECK(contract_version=1),
 payload_json TEXT NOT NULL, UNIQUE(device_id,sequence)
);
CREATE INDEX change_clock ON change_events(logical_clock);
CREATE INDEX change_entity ON change_events(entity_id,logical_clock);
CREATE TRIGGER event_immutable_update BEFORE UPDATE ON change_events BEGIN SELECT RAISE(ABORT,'immutable event'); END;
CREATE TRIGGER event_immutable_delete BEFORE DELETE ON change_events BEGIN SELECT RAISE(ABORT,'immutable event'); END;
CREATE TABLE event_dependencies (
 event_id TEXT NOT NULL REFERENCES change_events(event_id), depends_on TEXT NOT NULL REFERENCES change_events(event_id),
 PRIMARY KEY(event_id,depends_on), CHECK(event_id<>depends_on)
);
CREATE TABLE entities (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
 kind TEXT NOT NULL CHECK(kind IN ('subject','section','chapter','lesson','folder','html','point','reference','note','exam','question-bank','lecture-series','lecture','attendance','assignment','submission','project','task','habit','habit-log','goal','event','reminder','attachment','study-plan','study-session','bookmark','exam-attempt')),
 parent_id TEXT REFERENCES entities(id), title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 500),
 sort_key INTEGER NOT NULL DEFAULT 0 CHECK(typeof(sort_key)='integer'),
 data_json TEXT NOT NULL DEFAULT '{}', version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version>=1),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, archived_at TEXT,
 last_event_id TEXT NOT NULL REFERENCES change_events(event_id), UNIQUE(id,kind), CHECK(parent_id IS NULL OR parent_id<>id)
);
CREATE INDEX entity_children ON entities(parent_id,deleted_at,sort_key,id);
CREATE INDEX entity_kind ON entities(kind,deleted_at,archived_at);
CREATE TRIGGER entity_no_hard_delete BEFORE DELETE ON entities BEGIN SELECT RAISE(ABORT,'use tombstone'); END;
CREATE TRIGGER entity_identity BEFORE UPDATE OF id,kind ON entities WHEN NEW.id<>OLD.id OR NEW.kind<>OLD.kind BEGIN SELECT RAISE(ABORT,'immutable identity'); END;
CREATE TRIGGER entity_parent_cycle BEFORE UPDATE OF parent_id ON entities WHEN NEW.parent_id IS NOT NULL BEGIN
 SELECT RAISE(ABORT,'parent cycle') WHERE EXISTS(
  WITH RECURSIVE ancestors(id) AS (SELECT NEW.parent_id UNION SELECT e.parent_id FROM entities e JOIN ancestors a ON e.id=a.id WHERE e.parent_id IS NOT NULL)
  SELECT 1 FROM ancestors WHERE id=NEW.id);
END;
CREATE TRIGGER entity_parent_live_insert BEFORE INSERT ON entities WHEN NEW.parent_id IS NOT NULL BEGIN
 SELECT RAISE(ABORT,'parent is deleted') WHERE EXISTS(SELECT 1 FROM entities WHERE id=NEW.parent_id AND deleted_at IS NOT NULL);
END;
CREATE TRIGGER entity_parent_live_move BEFORE UPDATE OF parent_id ON entities WHEN NEW.parent_id IS NOT OLD.parent_id AND NEW.parent_id IS NOT NULL BEGIN
 SELECT RAISE(ABORT,'parent is deleted') WHERE EXISTS(SELECT 1 FROM entities WHERE id=NEW.parent_id AND deleted_at IS NOT NULL);
END;
CREATE TABLE legacy_ids (
 source TEXT NOT NULL, old_kind TEXT NOT NULL, old_id TEXT NOT NULL, entity_id TEXT NOT NULL REFERENCES entities(id),
 PRIMARY KEY(source,old_kind,old_id)
);
CREATE TABLE entity_links (
 from_id TEXT NOT NULL REFERENCES entities(id), to_id TEXT NOT NULL REFERENCES entities(id),
 role TEXT NOT NULL, removed_at TEXT, last_event_id TEXT NOT NULL REFERENCES change_events(event_id),
 PRIMARY KEY(from_id,to_id,role), CHECK(from_id<>to_id)
);
CREATE INDEX entity_links_target ON entity_links(to_id,role);
CREATE TABLE blobs (
 hash TEXT PRIMARY KEY NOT NULL CHECK(length(hash)=64 AND hash NOT GLOB '*[^0-9a-f]*'),
 size_bytes INTEGER NOT NULL CHECK(typeof(size_bytes)='integer' AND size_bytes>=0), media_type TEXT NOT NULL, created_at TEXT NOT NULL
);
-- Availability is local metadata, not a deletion or sync event.
CREATE TABLE local_blobs (hash TEXT PRIMARY KEY NOT NULL REFERENCES blobs(hash), state TEXT NOT NULL CHECK(state IN ('missing','partial','available','corrupt')), verified_at TEXT);
CREATE TABLE file_versions (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36), owner_id TEXT NOT NULL REFERENCES entities(id),
 hash TEXT NOT NULL REFERENCES blobs(hash), filename TEXT NOT NULL, revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision>=1),
 created_at TEXT NOT NULL, event_id TEXT NOT NULL REFERENCES change_events(event_id), UNIQUE(owner_id,revision)
);
CREATE INDEX file_versions_hash ON file_versions(hash);
CREATE TRIGGER file_version_immutable_update BEFORE UPDATE ON file_versions BEGIN SELECT RAISE(ABORT,'immutable file version'); END;
CREATE TRIGGER file_version_immutable_delete BEFORE DELETE ON file_versions BEGIN SELECT RAISE(ABORT,'immutable file version'); END;
CREATE TABLE documents (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36), created_at TEXT NOT NULL, created_event_id TEXT NOT NULL REFERENCES change_events(event_id)
);
CREATE TABLE document_revisions (
 document_id TEXT NOT NULL REFERENCES documents(id), revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision>=1),
 hash TEXT NOT NULL REFERENCES blobs(hash), protocol_version TEXT, created_at TEXT NOT NULL, event_id TEXT NOT NULL REFERENCES change_events(event_id),
 PRIMARY KEY(document_id,revision)
);
CREATE TABLE document_pages (
 document_id TEXT NOT NULL REFERENCES documents(id), page_id TEXT NOT NULL CHECK(length(page_id) BETWEEN 1 AND 128),
 PRIMARY KEY(document_id,page_id)
);
CREATE TABLE revision_pages (
 document_id TEXT NOT NULL, revision INTEGER NOT NULL, page_id TEXT NOT NULL, ordinal INTEGER NOT NULL CHECK(typeof(ordinal)='integer' AND ordinal>=1),
 PRIMARY KEY(document_id,revision,page_id), UNIQUE(document_id,revision,ordinal),
 FOREIGN KEY(document_id,revision) REFERENCES document_revisions(document_id,revision), FOREIGN KEY(document_id,page_id) REFERENCES document_pages(document_id,page_id)
);
CREATE TABLE document_heads (
 document_id TEXT PRIMARY KEY NOT NULL REFERENCES documents(id), revision INTEGER NOT NULL,
 FOREIGN KEY(document_id,revision) REFERENCES document_revisions(document_id,revision)
);
CREATE TABLE document_links (
 entity_id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL DEFAULT 'html' CHECK(kind='html'), document_id TEXT NOT NULL REFERENCES documents(id),
 FOREIGN KEY(entity_id,kind) REFERENCES entities(id,kind)
);
CREATE INDEX document_links_doc ON document_links(document_id);
CREATE TABLE progress_epochs (
 document_id TEXT NOT NULL REFERENCES documents(id), epoch_id TEXT NOT NULL CHECK(length(epoch_id)=36),
 reset_event_id TEXT NOT NULL REFERENCES change_events(event_id), PRIMARY KEY(document_id,epoch_id)
);
CREATE TABLE progress_heads (
 document_id TEXT PRIMARY KEY NOT NULL, epoch_id TEXT NOT NULL,
 FOREIGN KEY(document_id,epoch_id) REFERENCES progress_epochs(document_id,epoch_id)
);
CREATE TABLE completed_pages (
 document_id TEXT NOT NULL, epoch_id TEXT NOT NULL, page_id TEXT NOT NULL, event_id TEXT NOT NULL REFERENCES change_events(event_id),
 PRIMARY KEY(document_id,epoch_id,page_id), FOREIGN KEY(document_id,epoch_id) REFERENCES progress_epochs(document_id,epoch_id), FOREIGN KEY(document_id,page_id) REFERENCES document_pages(document_id,page_id)
);
CREATE TABLE reading_positions (
 document_id TEXT NOT NULL, epoch_id TEXT NOT NULL, device_id TEXT NOT NULL REFERENCES devices(id), page_id TEXT NOT NULL,
 event_id TEXT NOT NULL REFERENCES change_events(event_id), PRIMARY KEY(document_id,epoch_id,device_id),
 FOREIGN KEY(document_id,epoch_id) REFERENCES progress_epochs(document_id,epoch_id), FOREIGN KEY(document_id,page_id) REFERENCES document_pages(document_id,page_id)
);
CREATE TABLE point_state (
 entity_id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL DEFAULT 'point' CHECK(kind='point'), checked INTEGER NOT NULL CHECK(checked IN(0,1)),
 event_id TEXT NOT NULL REFERENCES change_events(event_id), FOREIGN KEY(entity_id,kind) REFERENCES entities(id,kind)
);
