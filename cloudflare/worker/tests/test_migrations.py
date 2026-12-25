from pathlib import Path
import sqlite3
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "migrations"


def database():
    connection = sqlite3.connect(":memory:")
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


def seed(connection):
    connection.execute(
        "INSERT INTO api_clients (id, key_hash, display_name, status, monthly_build_limit) "
        "VALUES ('client-1', 'hash-1', 'test', 'active', 10)"
    )
    connection.execute(
        "INSERT INTO build_jobs (id, client_id, status, idempotency_key) "
        "VALUES ('build-1', 'client-1', 'QUEUED', 'idem-1')"
    )
    connection.execute(
        "INSERT INTO build_events (build_id, event_type, to_status) "
        "VALUES ('build-1', 'created', 'QUEUED')"
    )
    connection.commit()


class ImmutableBuildEventsMigrationTests(unittest.TestCase):
    def test_fresh_schema_enforces_immutable_events(self):
        db = database()
        db.executescript((MIGRATIONS / "0001_control_plane_schema.sql").read_text())
        seed(db)
        self.assert_immutable(db)

    def test_upgrade_preserves_existing_events_and_enforces_immutability(self):
        db = database()
        db.executescript((MIGRATIONS / "0001_control_plane_schema.sql").read_text())
        seed(db)
        before = db.execute(
            "SELECT id, build_id, event_type, to_status FROM build_events"
        ).fetchall()

        db.executescript((MIGRATIONS / "0002_immutable_build_events.sql").read_text())

        after = db.execute(
            "SELECT id, build_id, event_type, to_status FROM build_events"
        ).fetchall()
        self.assertEqual(after, before)
        self.assert_immutable(db)

    def assert_immutable(self, db):
        with self.assertRaisesRegex(sqlite3.IntegrityError, "build_events_are_immutable"):
            db.execute("UPDATE build_events SET event_type = 'tampered' WHERE id = 1")
        db.rollback()

        with self.assertRaisesRegex(sqlite3.IntegrityError, "build_events_are_immutable"):
            db.execute("DELETE FROM build_events WHERE id = 1")
        db.rollback()

        # D1/SQLite default semantics: REPLACE's implicit delete does not fire
        # DELETE triggers when recursive_triggers is OFF. The INSERT guard must
        # reject the duplicate primary key before conflict replacement occurs.
        db.execute("PRAGMA recursive_triggers = OFF")
        original = db.execute(
            "SELECT id, build_id, event_type, to_status FROM build_events WHERE id = 1"
        ).fetchone()

        with self.assertRaisesRegex(sqlite3.IntegrityError, "build_events_are_immutable"):
            db.execute(
                "INSERT OR REPLACE INTO build_events "
                "(id, build_id, event_type, to_status) "
                "VALUES (1, 'build-1', 'replaced', 'FAILED')"
            )
        db.rollback()
        self.assertEqual(
            db.execute(
                "SELECT id, build_id, event_type, to_status FROM build_events WHERE id = 1"
            ).fetchone(),
            original,
        )

        with self.assertRaisesRegex(sqlite3.IntegrityError, "build_events_are_immutable"):
            db.execute(
                "REPLACE INTO build_events "
                "(id, build_id, event_type, to_status) "
                "VALUES (1, 'build-1', 'replaced-again', 'FAILED')"
            )
        db.rollback()
        self.assertEqual(
            db.execute(
                "SELECT id, build_id, event_type, to_status FROM build_events WHERE id = 1"
            ).fetchone(),
            original,
        )

        with self.assertRaises(sqlite3.IntegrityError):
            db.execute("DELETE FROM build_jobs WHERE id = 'build-1'")
        db.rollback()

        db.execute(
            "INSERT INTO build_events (build_id, event_type, to_status) "
            "VALUES ('build-1', 'still-appendable', 'QUEUED')"
        )
        db.commit()
        self.assertEqual(
            db.execute("SELECT COUNT(*) FROM build_events").fetchone()[0], 2
        )
        self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])


if __name__ == "__main__":
    unittest.main()
