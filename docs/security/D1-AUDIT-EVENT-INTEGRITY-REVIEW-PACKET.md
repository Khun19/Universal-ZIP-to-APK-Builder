# D1 Audit-Event Integrity — Independent Review Packet

**Status:** Draft for independent review scoping; not an audit report or security certification.  
**Prepared:** 2026-12-28  
**Repository:** https://github.com/Khun19/Universal-ZIP-to-APK-Builder  
**Review target:** PR #153 — https://github.com/Khun19/Universal-ZIP-to-APK-Builder/pull/153  
**Initial code evidence commit:** `912d0a1a34b88cdca28529e157c53f352d5a4954`  
**Follow-up all-events-deleted regression test commit:** `39e64d00975eb7ddcc696179f72f883ca3f05194`  
**Branch:** `fix/d1-append-only-build-events`  
**PR base at evidence snapshot:** `c7ae6eb3a620343f781824dca69a82a32a8a471a`  
**Default branch at evidence snapshot:** `025ba9a628baa6f254345b5b2eb64a641c7f0fef`

> The PR is a draft and remains unmerged. The branch is one commit behind the current default branch at this evidence snapshot. Reconcile the base and regenerate exact-head evidence before treating this packet as the final audit target. No production/development D1 migration or Worker deployment is authorized by this document.

## 1. Project and review objective

RZ Builder is an open-source ZIP-to-APK build platform. This packet deliberately scopes the requested review to the Cloudflare D1 control-plane audit-event history change in PR #153. It does not request a full audit of the ZIP-to-APK builder, Android application, GitHub Actions sandbox, Cloudflare Worker authentication, R2 authorization, or artifact provenance system.

**Objective:** independently determine whether the D1 `build_events` history is append-only for ordinary runtime/database DML, whether the migration preserves legacy data and ID allocation behavior, and whether the tests accurately prove the documented guarantees under D1's actual SQLite-compatible execution semantics.

The requested result is a written, reproducible security review with findings, severity/risk rationale, reproduction steps, limitations, and remediation/fix-review recommendations.

## 2. Architecture and assets in scope

### Relevant components

1. `cloudflare/worker/migrations/0001_control_plane_schema.sql` — fresh-install schema and append-only protection.
2. `cloudflare/worker/migrations/0002_immutable_build_events.sql` — upgrade migration for databases that already applied migration 0001.
3. `cloudflare/worker/tests/test_migrations.py` — SQLite migration and adversarial regression tests.
4. `cloudflare/worker/README.md` — migration order, operational instructions, and stated security boundary.
5. Related Worker/D1 assumptions concerning event insertion, build-parent deletion, foreign-key enforcement, migration execution, and transaction behavior.

### Security assets and invariants

- Integrity and retention of each existing `build_events` row.
- Correct association of each event with its parent `build_jobs` row.
- Uniqueness/non-reuse of historical event IDs, including AUTOINCREMENT high-water state after deletion of a previously high ID.
- Correct operation of automatically generated IDs, including when a legacy event with ID `-1` exists.
- Preservation of all seven event columns during migration: `id`, `build_id`, `event_type`, `from_status`, `to_status`, `safe_details_json`, and `created_at`.
- Availability of legitimate append operations after migration.
- Consistency of fresh-install and upgrade paths.

### Threat model

The review should consider:
- An application/runtime defect or compromised ordinary DML writer attempting to update, delete, replace, or orphan an audit event.
- A caller able to cause normal application operations that exercise event insertion and parent build deletion.
- Duplicate, explicit, negative, and automatically generated event IDs.
- A migration applied to a legacy database containing deleted high IDs, existing rows, and normal foreign-key relationships.
- Partial failure, retry, or transaction-boundary behavior during migration.

**Explicit exclusions / limitations:**
- A D1 account owner, database administrator, or operator able to alter/drop schema objects, triggers, or replace the database.
- Cloudflare account compromise, platform-level compromise, stolen administrator credentials, and backup-provider compromise.
- Cryptographic tamper evidence, WORM storage, independently immutable backups, and legal/regulatory retention certification.
- A complete audit of all RZ Builder components.

The implementation documentation itself states that schema administrators/operators can alter or drop protections; the reviewer must verify that this limitation is accurate and clearly communicated. Do not describe the table as administrator-proof or cryptographic/WORM storage.

## 3. Required independent review questions

The reviewer is requested to answer each item with evidence, not assumptions:

1. **REPLACE resistance:** Do both `INSERT OR REPLACE` and `REPLACE INTO` fail to replace an existing event when `PRAGMA recursive_triggers=OFF`, with the original event unchanged? Explain the FK-backed event-ID lock behavior and any bypasses.
2. **Automatic ID allocation:** Do normal inserts that omit `id` continue to work when a historical event has ID `-1`? Can an explicit attempt to replace ID `-1` bypass protection?
3. **Migration preservation:** Does migration 0002 preserve every event column and row, foreign-key relationship, and the original `sqlite_sequence` high-water mark when the highest allocated event ID has already been deleted (including the case where all event rows were deleted)?
4. **D1 compatibility:** Are the relevant SQLite behaviors supported by Cloudflare D1? Are D1 foreign-key enforcement, `RESTRICT`, trigger execution, `sqlite_sequence`, and migration transaction boundaries consistent with the assumptions in the SQL and tests?
5. **Failure/retry safety:** What happens if migration execution fails or is retried? Can it leave partial schema/data state, duplicate objects, or an incorrectly recorded migration?
6. **Runtime DML coverage:** Can ordinary DML, conflict clauses, parent-row operations, or other SQL forms alter, remove, replace, or orphan events or lock rows?
7. **Test adequacy:** Do tests reproduce the pre-change schema and realistic historical states? Are negative, duplicate, generated, and deleted-high-ID cases meaningful? Are assertions specific enough to distinguish the intended FK failure from a trigger failure?
8. **Operational controls:** What additional restrictions, backups, monitoring, migration approvals, or restore tests are required to protect against privileged schema/database operators?

## 4. Existing implementation and evidence snapshot

At evidence commit `912d0a1a34b88cdca28529e157c53f352d5a4954`, PR #153 proposes:

- Changing the fresh-install `build_events.build_id` foreign key from `ON DELETE CASCADE` to `ON DELETE RESTRICT`.
- Rejecting event UPDATE and DELETE through triggers.
- Maintaining an immutable child lock row for every event ID, using a foreign key with `ON DELETE RESTRICT`, to prevent REPLACE conflict handling from deleting an existing event when recursive triggers are disabled.
- Rebuilding the existing table in migration 0002, copying event data, preserving the prior `sqlite_sequence` value, installing the same lock mechanism, and changing the parent-delete behavior.
- Python/SQLite regression tests for fresh install, upgrade preservation, generated IDs after a negative ID, UPDATE/DELETE rejection, both REPLACE forms with recursive triggers off, parent-delete restriction, and foreign-key integrity.

### GitHub Actions evidence

The following checks were reported completed successfully for the exact evidence commit:

| Check / workflow | Run ID | Result |
|---|---:|---|
| Builder Quality Gates | 51866135928 | PASS |
| CodeQL Advanced | 51866135890 | PASS |
| Cloudflare Control Plane Tests | 51866135886 | PASS |
| Ubuntu M4 Vite PWA APK Build Test | 51866135931 | PASS |
| M5 Flutter Build Test | 51866135866 | PASS |
| Ubuntu M6 Build Test | 51866135882 | PASS |
| Project Management Control Center | 51866135909 | PASS |

CodeQL reported no new alerts in code changed by this PR. The PR's CodeRabbit check was **NEUTRAL / RATE LIMITED**, not a completed code review. There is no independent human security review recorded in this evidence snapshot.

The Cloudflare Control Plane Tests run completed successfully and included Worker unit tests and the D1 migration test step. No artifact was uploaded by that workflow run. These CI results establish test execution on the named commit; they do not establish D1 production behavior or an independent security audit.

### Evidence not yet obtained

- No migration has been applied to the development or production D1 database for this PR.
- No D1-native reproduction has been recorded for the REPLACE, negative-ID, migration sequence, foreign-key, and failure/retry cases.
- No independent human reviewer report exists.
- The all-events-deleted AUTOINCREMENT regression test was added after the initial evidence snapshot in commit `39e64d00975eb7ddcc696179f72f883ca3f05194`; it remains unverified until exact-head CI completes.
- No final all-checks evidence exists for a head updated to the current `main` commit.
- No deployment, production data change, or restore/backup drill is part of this evidence packet.

## 5. Required test matrix for reviewer reproduction

| ID | Adversarial / regression case | Expected result | Current evidence status |
|---|---|---|---|
| D1-01 | UPDATE an existing event | Rejected; original row unchanged | SQLite test + CI PASS |
| D1-02 | DELETE an existing event | Rejected; original row unchanged | SQLite test + CI PASS |
| D1-03 | `INSERT OR REPLACE` same event ID with recursive triggers OFF | Rejected by FK protection; original row unchanged | SQLite test + CI PASS |
| D1-04 | `REPLACE INTO` same event ID with recursive triggers OFF | Rejected by FK protection; original row unchanged | SQLite test + CI PASS |
| D1-05 | Append without explicit ID after existing event ID `-1` | Append succeeds with a new generated ID | SQLite test + CI PASS |
| D1-06 | Explicit replace attempt against event ID `-1` | Rejected; original row unchanged | SQLite test + CI PASS |
| D1-07 | Upgrade a legacy schema with a deleted highest allocated ID | Next generated ID is greater than the prior high-water mark | SQLite test + CI PASS |
| D1-07b | Upgrade a legacy schema after every event row has been deleted but sqlite_sequence retains a high-water mark | Next generated ID remains greater than the retained historical high-water mark | Regression test added in commit 39e64d0; exact-head CI pending |
| D1-08 | Upgrade preserves every event column | Exact before/after row equality across all seven columns | SQLite test + CI PASS |
| D1-09 | Delete a parent build that has events | FK `RESTRICT` failure; event rows remain | SQLite test + CI PASS |
| D1-10 | Foreign-key integrity after migration | `PRAGMA foreign_key_check` returns no violations | SQLite test + CI PASS |
| D1-11 | Repeat/failure/partial migration behavior | No partial or incorrectly recorded migration state | NOT VERIFIED on D1 |
| D1-12 | Execute critical cases on a disposable D1 database | Same results as local SQLite, with D1-specific evidence | NOT RUN |
| D1-13 | Schema administrator drops triggers/lock table | Documented as privileged bypass, not claimed prevented | Design limitation; operational review pending |

**Important:** the SQLite test suite is useful evidence, but D1 uses its own execution/API transaction model. A reviewer must not treat local SQLite success as proof of D1-native behavior. D1-native tests should use a disposable database or isolated copy, never the primary database.

## 6. D1-specific verification requirements

Cloudflare's D1 documentation states that D1 enforces foreign keys by default, runs each query in an implicit transaction, and uses `DB.batch([...])` to commit multiple prepared statements together. It also documents that `RESTRICT` prevents parent deletion while child rows exist, and that REPLACE-trigger behavior depends on recursive-trigger configuration.

The reviewer should specifically verify:
- Whether the migration runner executes this complete migration file atomically, and how failures are recorded in `d1_migrations`.
- Whether `sqlite_sequence` reads/writes used by migration 0002 are supported and behave as assumed in D1.
- Whether D1's migration execution differs from Worker binding `batch()` semantics.
- Whether FK constraints and RESTRICT are active for the migration execution path.
- Whether the FK-backed lock mechanism prevents both REPLACE forms under D1's actual `recursive_triggers` setting.
- Whether a failed migration can safely be retried without manual repair.

Do not execute migration 0002 against the existing development or production D1 database as an audit probe. First create or restore an isolated disposable D1 database from a sanitized representative fixture, and record database identity, migration status, query output, and cleanup.

## 7. Security-review deliverables requested

The independent reviewer should provide:

1. Reviewer identity, relevant SQLite/D1 experience, conflict-of-interest statement, and review method.
2. Exact repository, PR, commit SHA, and files reviewed.
3. Threat model and security assumptions.
4. Findings with severity, exploitability, impact, preconditions, reproduction steps, and evidence.
5. Explicit pass/fail/untested status for each question and test-matrix item.
6. D1-specific findings separated from local SQLite-only findings.
7. Recommended fixes and required regression tests.
8. Fix-review confirmation against the remediation commit.
9. A final signed or attributable report suitable for public release after coordinated disclosure.

No reviewer should be described as independent unless the reviewer is external to the implementation and has no material conflict of interest. Automated tools and AI code-review bots are supporting evidence only.

## 8. OSTIF Security Best Practices — Six-Area Readiness Matrix

**Assessment basis:** repository files and GitHub Actions evidence inspected on 2026-12-28. This is a preliminary self-assessment, not an independent audit. A status of `PARTIAL` means some supporting controls exist but the full requirement is not evidenced. `NOT VERIFIED` means the repository evidence available to this review cannot establish the control's live state.

| # | OSTIF area / reviewer requirement | RZ Builder implementation and evidence | Status | Reviewer verification / remediation |
|---:|---|---|---|---|
| 1 | **Private vulnerability reporting** — private reporting route, named handler, clear instructions and expectations | Root `SECURITY.md` instructs reporters not to open public issues and directs them to GitHub Private Vulnerability Reporting. It requests affected component, reproduction, impact and evidence. It does not name a security handler or publish acknowledgement/response targets. The live repository setting enabling Private Vulnerability Reporting was not verified. | **PARTIAL** | Confirm the GitHub private reporting feature is enabled; identify the responsible security contact/role; publish acknowledgement and update expectations without exposing private contact data unnecessarily. |
| 2 | **Vulnerability response process** — acknowledgement, triage/severity, remediation, retest, disclosure and affected-user notification | `SECURITY.md` only says reports will be reviewed and triaged and may be handled through private advisories. No complete response policy with severity criteria, target timelines, escalation, fix validation, coordinated disclosure or affected-user notification was found in the reviewed root policy. | **NOT IMPLEMENTED / NOT EVIDENCED** | Create a response runbook covering intake, acknowledgement, severity, owner, containment, patch/release, independent retest, disclosure coordination, user notification and closure evidence. Define realistic targets rather than unsupported guarantees. |
| 3 | **Secure development and build pipeline** — PR review, integration/edge tests, dependency checks, SAST, secrets and user-data handling | PR #153 exact source commit `52ba594b9b724d91cc1fbb8b1bcfd7d3cea599f3` was checked by 9 successful check runs: M6 React Native build, M5 Flutter build, M4 APK build, Builder Quality Gates, Worker unit tests, CodeQL (Actions and JavaScript/TypeScript), and Project Management synchronization. D1 migration tests passed. M6 produced APKs with identity/provenance gates passing. These CI results do not prove every workflow permission, secret-handling or user-data path has been manually reviewed. | **PARTIAL — CI EVIDENCE PASS** | Reviewer should inspect workflow token permissions, action pinning, PR checkout/fork trust boundaries, secret exposure, artifact retention/access, ZIP and user-data handling, and review edge-case/integration coverage. Record manual PR review separately from automated checks. |
| 4 | **Dependency and security updates** — advisory monitoring, package/tool inventory and timely patching | CodeQL workflow exists and passed on the reviewed PR source commit. The standard `.github/dependabot.yml` path was not found on the PR branch. This does not establish whether Dependabot alerts, GitHub security updates, Renovate or another advisory process is enabled. | **NOT VERIFIED / PARTIAL** | Confirm repository dependency graph, Dependabot alerts/security updates or alternative automation, ecosystem coverage, update grouping, SLA/triage ownership, lockfile review and CI validation for security patches. |
| 5 | **Documentation, knowledgebase and access inventory** — architecture, dependencies/SBOM, secure use, roles/permissions and secrets hygiene | Existing evidence includes `cloudflare/worker/README.md`, migration documentation, security boundary statements and this review packet. The README explicitly states D1 protections do not prevent a privileged operator from altering schema or replacing the database. A complete maintained SBOM/dependency inventory and access/role inventory were not established by this review. | **PARTIAL** | Add/maintain architecture and data-flow diagrams, generated SBOM or dependency inventory, trusted build/toolchain versions, access-role owners and periodic access review evidence. Keep secrets out of public docs and verify secret storage/rotation controls through authorized settings review. |
| 6 | **Security milestones / re-review triggers** — repeat review after major release, permission/dependency change, public exposure increase or sensitive-data handling | The Cloudflare Worker README documents production enablement blockers and the current health/readiness-only deployment boundary. The review packet scopes a narrow D1 integrity review. A formal trigger matrix requiring threat-model/security review for the listed change categories was not found. | **PARTIAL** | Adopt explicit review triggers for major releases, authentication/authorization or permission changes, new dependencies/toolchains, public endpoints/exposure, sensitive data, storage/migration changes and build isolation changes. Record reviewer, scope, evidence and sign-off per trigger. |

### Reviewer evidence index

- Security reporting policy: [`SECURITY.md`](../../SECURITY.md).
- Control-plane architecture and deployment/security boundary: [`cloudflare/worker/README.md`](../../cloudflare/worker/README.md).
- D1 migration and regression coverage: `cloudflare/worker/migrations/0001_control_plane_schema.sql`, `cloudflare/worker/migrations/0002_immutable_build_events.sql`, and `cloudflare/worker/tests/test_migrations.py`.
- PR review target: [PR #153](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/pull/153).
- Exact source commit: `52ba594b9b724d91cc1fbb8b1bcfd7d3cea599f3`.
- Exact-head M6 run (attempt 2): [run 52178368611](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/actions/runs/52178368611).
- M6 uploaded artifact: artifact ID `18004725057`, name `m6-build-apk`, archive SHA-256 `b04f37abfc8fe6bf899e97814542770459056b3f1314865700224212e626d02e`, expires `2027-01-10T22:15:13Z`.
- Integration APK SHA-256: `4e59d35264736d4680ff20692f3658374d282d4c0512759f3681e8539f935e8d`; application ID `com.builder.m6reactnative`.
- Bare-scaffold APK SHA-256: `f79c697080f28e195c2d790ea589d7a7d270ccca3d4b3d500d4e36b118e9e34c`; application ID `com.builderscaffold`.
- Both M6 APK identity/provenance reports returned `valid: true`. The integration APK is marked device-test eligible subject to human source-diff review; the bare scaffold is not device-test eligible because a specific behavior change was not established.
- Real-device acceptance remains `NOT_RUN`. CI APK generation is not device acceptance.
- The M6 workflow log contains `fatal: origin/main...HEAD: no merge base` during an informational source/workflow identity step, but the job continued and all subsequent APK/provenance gates and artifact upload completed successfully. This warning should be investigated before relying on ancestry-based checks; it does not invalidate the completed APK gates by itself.

### Repository setting verification boundary

The following live settings were not verified through the available repository inspection: Private Vulnerability Reporting enablement, Dependabot alert/update state, secret-scanning state, branch protection/ruleset enforcement and collaborator/team access inventory. Do not mark these disabled or enabled without authoritative settings evidence.

## 9. Independent review sourcing and cost controls

Preferred order:

1. Ask OSTIF to reconsider or advise on future eligibility when RZ Builder has stronger adoption, downstream use, or critical-infrastructure relevance. Keep the correspondence open; do not imply OSTIF accepted the engagement.
2. Explore OpenSSF self-assessment resources and public security tooling as preparation, not as substitutes for manual review.
3. Seek a qualified volunteer reviewer through reputable open-source security communities, with a narrowly scoped request and public deliverables.
4. Prepare for the Alpha-Omega Q1 2027 grant intake (January 1–31, 2027) only if RZ Builder can substantiate OSI-approved licensing, meaningful ecosystem/security impact, and measurable outcomes. It is a possible funding path, not an audit commitment or likely award; Alpha-Omega prioritizes security impact to the open-source ecosystem.
5. Treat the Open Technology Fund (OTF) Security Lab as out of scope unless RZ Builder develops a demonstrable internet-freedom use case; its published remit is internet-freedom tools, not general-purpose build platforms.
6. Consider a commercial reviewer only after receiving a written scope, named reviewer credentials, deliverables, schedule, confidentiality/disclosure terms, and fixed or capped cost.

**No paid engagement, invoice, contract, sponsorship commitment, or database/deployment action is authorized by this packet.** Any proposed cost must be presented to the project maintainer for explicit approval before acceptance.

## 10. Readiness decision

**Current verdict: PREPARATION IN PROGRESS — NOT READY TO CLAIM INDEPENDENTLY REVIEWED.**

- Six-area OSTIF self-assessment matrix: ADDED; areas 1, 3, 5 and 6 are PARTIAL; area 2 is NOT IMPLEMENTED / NOT EVIDENCED; area 4 is NOT VERIFIED / PARTIAL.
- PR source commit: `52ba594b9b724d91cc1fbb8b1bcfd7d3cea599f3`.
- Exact PR-head checks: 9 check runs completed successfully for the source commit.
- M6 retry: PASS, run `52178368611`, attempt 2; both APK identity/provenance gates passed and artifact `18004725057` uploaded.
- Real-device acceptance: NOT RUN.
- CodeRabbit independent review: NOT VERIFIED (previous result neutral / rate limited).
- Independent human security review: NOT RUN.
- D1-native adversarial verification: NOT RUN.
- Migration applied to development/production: NOT RUN (intentionally).
- Worker deployment: NOT RUN (intentionally).
- Merge: NOT RUN; PR #153 remains OPEN / DRAFT.

The PR base branch has advanced relative to the base SHA recorded in the earlier evidence snapshot. Before treating this as the final reviewer target, reconcile the branch with current `main` without rewriting history, rerun required checks on the resulting exact PR head, and refresh commit/run references. Keep PR #153 in draft until independent review and all required evidence are complete.

## References

- OSTIF Security Best Practices Guide: https://github.com/ostif-org/best-practices-guide
- OSTIF audit preparation: https://ostif.org/get-an-audit/
- OSTIF Open Source Security Audit Minimum Standards & Expectations: https://ostif.org/open-source-security-audit-minimum-standards-expectations/
- OpenSSF Security Assessments Guide: https://security-assessments.openssf.org/background/assessments-and-audits/
- Cloudflare D1 migrations: https://developers.cloudflare.com/d1/reference/migrations/
- Cloudflare D1 SQL statements and transaction behavior: https://developers.cloudflare.com/d1/sql-api/sql-statements/
- Cloudflare D1 foreign keys: https://developers.cloudflare.com/d1/sql-api/foreign-keys/
- SQLite ON CONFLICT / REPLACE semantics: https://www.sqlite.org/lang_conflict.html
- OpenSSF Scorecard: https://scorecard.dev/
