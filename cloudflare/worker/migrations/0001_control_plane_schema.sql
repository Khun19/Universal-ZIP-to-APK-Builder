-- RZ Builder control-plane schema.
-- Apply only to rz-builder-control-plane-dev after reviewing the migration.
-- D1 enforces foreign keys by default; do not attempt to toggle them in a migration.

CREATE TABLE IF NOT EXISTS api_clients (
  id TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'revoked')),
  monthly_build_limit INTEGER NOT NULL CHECK (monthly_build_limit >= 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revoked_at TEXT
);

CREATE TABLE IF NOT EXISTS build_jobs (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES api_clients(id),
  status TEXT NOT NULL CHECK (status IN (
    'ADMITTED', 'UPLOADING', 'QUEUED', 'DISPATCHED',
    'BUILDING', 'VALIDATING', 'SUCCEEDED', 'FAILED', 'REJECTED'
  )),
  idempotency_key TEXT NOT NULL,
  input_object_key TEXT,
  output_object_key TEXT,
  input_sha256 TEXT,
  output_sha256 TEXT,
  input_size_bytes INTEGER CHECK (input_size_bytes IS NULL OR input_size_bytes >= 0),
  output_size_bytes INTEGER CHECK (output_size_bytes IS NULL OR output_size_bytes >= 0),
  application_id TEXT,
  github_run_id TEXT,
  github_run_attempt INTEGER,
  failure_code TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  completed_at TEXT,
  UNIQUE (client_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_build_jobs_client_created
  ON build_jobs(client_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_build_jobs_status_created
  ON build_jobs(status, created_at);

CREATE TABLE IF NOT EXISTS build_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  build_id TEXT NOT NULL REFERENCES build_jobs(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  safe_details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_build_events_build_created
  ON build_events(build_id, created_at);

CREATE TABLE IF NOT EXISTS github_dispatches (
  build_id TEXT PRIMARY KEY REFERENCES build_jobs(id) ON DELETE CASCADE,
  workflow_run_id TEXT,
  workflow_run_attempt INTEGER,
  dispatch_state TEXT NOT NULL CHECK (dispatch_state IN (
    'PENDING', 'ACCEPTED', 'OBSERVED', 'FAILED'
  )),
  dispatch_nonce_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Build events are append-only for ordinary application/runtime DML.
CREATE TRIGGER IF NOT EXISTS trg_build_events_no_update
BEFORE UPDATE ON build_events
BEGIN
  SELECT RAISE(ABORT, 'build_events_are_immutable');
END;

CREATE TRIGGER IF NOT EXISTS trg_build_events_no_delete
BEFORE DELETE ON build_events
BEGIN
  SELECT RAISE(ABORT, 'build_events_are_immutable');
END;

-- A child-row lock prevents REPLACE from deleting an existing audit event.
-- Unlike a BEFORE INSERT rowid check, this also permits automatic IDs and ID -1.
CREATE TABLE IF NOT EXISTS build_event_id_locks (
  event_id INTEGER PRIMARY KEY REFERENCES build_events(id) ON DELETE RESTRICT
);

CREATE TRIGGER IF NOT EXISTS trg_build_events_lock_id
AFTER INSERT ON build_events
BEGIN
  INSERT INTO build_event_id_locks(event_id) VALUES (NEW.id);
END;

CREATE TRIGGER IF NOT EXISTS trg_build_event_id_locks_no_update
BEFORE UPDATE ON build_event_id_locks
BEGIN
  SELECT RAISE(ABORT, 'build_event_id_locks_are_immutable');
END;

CREATE TRIGGER IF NOT EXISTS trg_build_event_id_locks_no_delete
BEFORE DELETE ON build_event_id_locks
BEGIN
  SELECT RAISE(ABORT, 'build_event_id_locks_are_immutable');
END;
