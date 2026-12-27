# RZ Builder Cloudflare Control Plane

Worker name: `rz-builder-control-plane`

## Bindings

| Binding | Resource |
|---|---|
| `DB` | D1 `rz-builder-control-plane-dev` |
| `ARTIFACTS` | R2 `rz-builder-artifacts` |

Account: primary RZ Builder Cloudflare account. The account ID is intentionally not embedded in source.

## Current deployment scope

Version 0.1.0 is a **health/readiness foundation only**:

- `GET /health` reports process-level liveness.
- `GET /ready` verifies D1 and R2 bindings with bounded metadata-only operations.
- `/v1/*` returns HTTP 503 until the build API security controls are implemented and accepted.
- Unknown routes return 404.
- No ZIP is read, parsed, extracted, or executed.
- No GitHub workflow is dispatched.
- No secrets or public object access are configured.

## D1 migration

Migration: `migrations/0001_control_plane_schema.sql`

It defines API clients, build jobs, append-only build events, and GitHub dispatch tracking. It is intentionally separate from Worker deployment; apply and verify it as a distinct database migration step.


### Migration order and audit-event retention

For a new database, apply `migrations/0001_control_plane_schema.sql`.
For a database that already applied 0001, apply `migrations/0002_immutable_build_events.sql` once.

The 0002 migration rebuilds `build_events` while preserving all event columns and the legacy `AUTOINCREMENT` high-water mark, changes its parent reference to `ON DELETE RESTRICT`, and installs immutable child-row ID locks. The locks prevent SQLite `REPLACE` conflict handling from deleting an existing event even when recursive triggers are disabled. The fresh-install 0001 schema installs the same lock mechanism. Triggers reject ordinary updates/deletes of event and lock rows.

This is database-level protection against application/runtime DML, not cryptographic tamper evidence or protection against an account/operator that can alter the schema, drop triggers, or replace the database. Keep D1 migration access restricted and retain independent backups for stronger audit requirements. Do not describe this table as administrator-proof or WORM storage.

## Security boundary

The Worker is orchestration only. GitHub Actions on Ubuntu remains the canonical APK executor. R2 stores private inputs and outputs; it does not execute builds. Never route untrusted ZIPs to the legacy BullMQ/Redis/Docker worker.

## Local tests

Run with Node.js:

```sh
node --test cloudflare/worker/tests/index.test.js
```

## Production enablement blockers

Do not enable build submission until authentication/key lifecycle, quota enforcement, upload size enforcement, ZIP admission checks, scoped R2 capabilities, idempotency/replay protection, protected GitHub Actions dispatch, isolated runner enforcement, artifact validation/provenance, cleanup, and independent security review have passed.
