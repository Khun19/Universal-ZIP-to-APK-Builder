from pathlib import Path
import sqlite3
import unittest

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "migrations"


def database():
    connection = sqlite3.connect(":memory:")
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


def seed_fresh_schema(connection):
    connection.execute(
        "INSERT INTO api_clients (id, key_hash, display_name, status, monthly_build_limit) "
        "VALUES ('client-1', 'hash-1', 'test', 'active', 10)"
    )
    connection.execute(
        "INSERT INTO build_jobs (id, client_id, status, idempotency_key) "
        "VALUES ('build-1', 'client-1', 'QUEUED', 'idem-1')"
    )
    connection.execute(
        "INSERT INTO build_events (build_id, event_type, from_status, to_status, "
        "safe_details_json, created_at) VALUES "
        "('build-1', 'created', 'UPLOADING', 'QUEUED', '{\"origin\":\"test\"}', "
        "'2024-01-02T03:04:05.000Z')"
    )
    connection.commit()


def legacy_database_for_upgrade():
    """Reproduce the pre-0002 schema, including its CASCADE FK and old sequence."""
    connection = database()
    connection.executescript("""
        CREATE TABLE build_jobs (id TEXT PRIMARY KEY);
        INSERT INTO build_jobs(id) VALUES ('build-1');
        CREATE TABLE build_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            build_id TEXT NOT NULL REFERENCES build_jobs(id) ON DELETE CASCADE,
            event_type TEXT NOT NULL,
            from_status TEXT,
            to_status TEXT,
            safe_details_json TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );
        INSERT INTO build_events
          (id, build_id, event_type, from_status, to_status, safe_details_json, created_at)
        VALUES
          (1, 'build-1', 'created', 'UPLOADING', 'QUEUED', '{"source":"legacy"}',
           '2023-01-01T00:00:00.000Z'),
          (2, 'build-1', 'progress', 'QUEUED', 'BUILDING', '{"step":2}',
           '2023-01-01T00:01:00.000Z'),
          (3, 'build-1', 'deleted-high-water-mark', 'BUILDING', 'FAILED', '{"deleted":true}',
           '2023-01-01T00:02:00.000Z');
        DELETE FROM build_events WHERE id = 3;
    """)
    return connection


class ImmutableBuildEventsMigrationTests(unittest.TestCase):
    def test_fresh_schema_enforces_immutability_and_allows_generated_ids(self):
        db = database()
        db.executescript((MIGRATIONS / "0001_control_plane_schema.sql").read_text())
        seed_fresh_schema(db)
        self.assert_immutable(db)

        # A preserved negative ID must not collide with the BEFORE INSERT
        # sentinel used by SQLite for an omitted INTEGER PRIMARY KEY.
        db.execute(
            "INSERT INTO build_events "
            "(id, build_id, event_type, to_status) "
            "VALUES (-1, 'build-1', 'legacy-negative', 'QUEUED')"
        )
        db.commit()
        db.execute(
            "INSERT INTO build_events (build_id, event_type, to_status) "
            "VALUES ('build-1', 'automatic-after-negative', 'BUILDING')"
        )
        db.commit()
        self.assertEqual(
            db.execute(
                "SELECT COUNT(*) FROM build_events "
                "WHERE event_type = 'automatic-after-negative'"
            ).fetchone()[0],
            1,
        )

        with self.assertRaisesRegex(sqlite3.IntegrityError, "FOREIGN KEY constraint failed"):
            db.execute(
                "INSERT OR REPLACE INTO build_events "
                "(id, build_id, event_type, to_status) "
                "VALUES (-1, 'build-1', 'replace-negative', 'FAILED')"
            )
        db.rollback()

    def test_upgrade_preserves_all_columns_and_autoincrement_high_water_mark(self):
        db = legacy_database_for_upgrade()
        before = db.execute(
            "SELECT id, build_id, event_type, from_status, to_status, "
            "safe_details_json, created_at FROM build_events ORDER BY id"
        ).fetchall()
        self.assertEqual(
            db.execute(
                "SELECT seq FROM sqlite_sequence WHERE name = 'build_events'"
            ).fetchone()[0],
            3,
        )

        db.executescript((MIGRATIONS / "0002_immutable_build_events.sql").read_text())

        after = db.execute(
            "SELECT id, build_id, event_type, from_status, to_status, "
            "safe_details_json, created_at FROM build_events ORDER BY id"
        ).fetchall()
        self.assertEqual(after, before)

        db.execute(
            "INSERT INTO build_events (build_id, event_type, to_status) "
            "VALUES ('build-1', 'post-migration', 'QUEUED')"
        )
        db.commit()
        new_id = db.execute(
            "SELECT id FROM build_events WHERE event_type = 'post-migration'"
        ).fetchone()[0]
        self.assertEqual(new_id, 4)

        self.assert_immutable(db)
        with self.assertRaisesRegex(sqlite3.IntegrityError, "FOREIGN KEY constraint failed"):
            db.execute("DELETE FROM build_jobs WHERE id = 'build-1'")
        db.rollback()
        self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])

    def test_upgrade_preserves_autoincrement_high_water_when_all_events_deleted(self):
        db = legacy_database_for_upgrade()
        db.execute("DELETE FROM build_events")
        db.commit()
        self.assertEqual(
            db.execute(
                "SELECT seq FROM sqlite_sequence WHERE name = 'build_events'"
            ).fetchone()[0],
            3,
        )

        db.executescript((MIGRATIONS / "0002_immutable_build_events.sql").read_text())

        db.execute(
            "INSERT INTO build_events (build_id, event_type, to_status) "
            "VALUES ('build-1', 'after-empty-upgrade', 'QUEUED')"
        )
        db.commit()
        new_id = db.execute(
            "SELECT id FROM build_events WHERE event_type = 'after-empty-upgrade'"
        ).fetchone()[0]
        self.assertEqual(new_id, 4)
        self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])

    def assert_immutable(self, db):
        with self.assertRaisesRegex(sqlite3.IntegrityError, "build_events_are_immutable"):
            db.execute("UPDATE build_events SET event_type = 'tampered' WHERE id = 1")
        db.rollback()

        with self.assertRaisesRegex(sqlite3.IntegrityError, "build_events_are_immutable"):
            db.execute("DELETE FROM build_events WHERE id = 1")
        db.rollback()

        db.execute("PRAGMA recursive_triggers = OFF")
        original = db.execute(
            "SELECT id, build_id, event_type, to_status FROM build_events WHERE id = 1"
        ).fetchone()

        for statement in (
            "INSERT OR REPLACE INTO build_events "
            "(id, build_id, event_type, to_status) "
            "VALUES (1, 'build-1', 'replaced', 'FAILED')",
            "REPLACE INTO build_events "
            "(id, build_id, event_type, to_status) "
            "VALUES (1, 'build-1', 'replaced-again', 'FAILED')",
        ):
            with self.assertRaisesRegex(
                sqlite3.IntegrityError, "FOREIGN KEY constraint failed"
            ):
                db.execute(statement)
            db.rollback()
            self.assertEqual(
                db.execute(
                    "SELECT id, build_id, event_type, to_status "
                    "FROM build_events WHERE id = 1"
                ).fetchone(),
                original,
            )

        with self.assertRaisesRegex(
            sqlite3.IntegrityError, "build_event_id_locks_are_immutable"
        ):
            db.execute("DELETE FROM build_event_id_locks WHERE event_id = 1")
        db.rollback()

        with self.assertRaisesRegex(
            sqlite3.IntegrityError, "build_event_id_locks_are_immutable"
        ):
            db.execute(
                "UPDATE build_event_id_locks SET event_id = 99 WHERE event_id = 1"
            )
        db.rollback()

        with self.assertRaisesRegex(
            sqlite3.IntegrityError, "FOREIGN KEY constraint failed"
        ):
            db.execute("DELETE FROM build_jobs WHERE id = 'build-1'")
        db.rollback()

        count_before_append = db.execute(
            "SELECT COUNT(*) FROM build_events"
        ).fetchone()[0]
        db.execute(
            "INSERT INTO build_events (build_id, event_type, to_status) "
            "VALUES ('build-1', 'still-appendable', 'QUEUED')"
        )
        db.commit()
        self.assertEqual(
            db.execute("SELECT COUNT(*) FROM build_events").fetchone()[0],
            count_before_append + 1,
        )
        self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])


if __name__ == "__main__":
    unittest.main()
