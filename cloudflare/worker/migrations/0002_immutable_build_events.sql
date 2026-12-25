-- Upgrade existing control-plane databases to immutable build-event history.
-- Preserves all existing event rows and prevents parent build deletion while events exist.
-- Apply once after 0001_control_plane_schema.sql.

-- Preserve the legacy AUTOINCREMENT high-water mark. Deleted event IDs must
-- never be reused after the table rebuild.
CREATE TABLE build_events_sequence_backup (seq INTEGER NOT NULL);
INSERT INTO build_events_sequence_backup(seq)
SELECT seq FROM sqlite_sequence WHERE name = 'build_events';

CREATE TABLE build_events_replacement (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  build_id TEXT NOT NULL REFERENCES build_jobs(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  safe_details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO build_events_replacement (
  id, build_id, event_type, from_status, to_status, safe_details_json, created_at
)
SELECT
  id, build_id, event_type, from_status, to_status, safe_details_json, created_at
FROM build_events;

DROP TABLE build_events;
ALTER TABLE build_events_replacement RENAME TO build_events;

UPDATE sqlite_sequence
SET seq = MAX(seq, COALESCE(
  (SELECT MAX(seq) FROM build_events_sequence_backup), 0
))
WHERE name = 'build_events';

INSERT INTO sqlite_sequence(name, seq)
SELECT 'build_events', seq
FROM build_events_sequence_backup
WHERE NOT EXISTS (
  SELECT 1 FROM sqlite_sequence WHERE name = 'build_events'
);

DROP TABLE build_events_sequence_backup;

CREATE INDEX idx_build_events_build_created
  ON build_events(build_id, created_at);

CREATE TRIGGER trg_build_events_no_update
BEFORE UPDATE ON build_events
BEGIN
  SELECT RAISE(ABORT, 'build_events_are_immutable');
END;

CREATE TRIGGER trg_build_events_no_delete
BEFORE DELETE ON build_events
BEGIN
  SELECT RAISE(ABORT, 'build_events_are_immutable');
END;

-- Keep each event ID referenced by an immutable child row. SQLite's REPLACE
-- conflict algorithm must satisfy the FK before it can remove the old event.
CREATE TABLE build_event_id_locks (
  event_id INTEGER PRIMARY KEY REFERENCES build_events(id) ON DELETE RESTRICT
);

INSERT INTO build_event_id_locks(event_id)
SELECT id FROM build_events;

CREATE TRIGGER trg_build_events_lock_id
AFTER INSERT ON build_events
BEGIN
  INSERT INTO build_event_id_locks(event_id) VALUES (NEW.id);
END;

CREATE TRIGGER trg_build_event_id_locks_no_update
BEFORE UPDATE ON build_event_id_locks
BEGIN
  SELECT RAISE(ABORT, 'build_event_id_locks_are_immutable');
END;

CREATE TRIGGER trg_build_event_id_locks_no_delete
BEFORE DELETE ON build_event_id_locks
BEGIN
  SELECT RAISE(ABORT, 'build_event_id_locks_are_immutable');
END;
