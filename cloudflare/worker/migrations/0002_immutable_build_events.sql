-- Upgrade existing control-plane databases to immutable build-event history.
-- Preserves all existing event rows and prevents parent build deletion while events exist.
-- Apply once after 0001_control_plane_schema.sql.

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

-- Reject duplicate event IDs before conflict handling can replace an existing row.
CREATE TRIGGER trg_build_events_no_duplicate_id
BEFORE INSERT ON build_events
WHEN EXISTS (SELECT 1 FROM build_events WHERE id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'build_events_are_immutable');
END;
