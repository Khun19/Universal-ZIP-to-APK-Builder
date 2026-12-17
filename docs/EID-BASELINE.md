# EID Repository Baseline

- Repository: `Khun19/Universal-ZIP-to-APK-Builder`
- Baseline branch: `main`
- Baseline commit: `f34a10de6af7e0e23359157354476d65092dd1f2`
- Baseline commit date: 2026-12-09T23:33:23Z
- Baseline recorded: 2026-12-18
- Migration branch: `docs/eid-governance-2026-12-18`
- Scope: documentation-only EID governance addition.

## Product and architecture constraints observed

The existing repository contract remains authoritative:

- Product goal and milestone scope: `/ROADMAP.md`.
- Canonical architecture: exactly three product layers, documented in `docs/ARCHITECTURE.md`.
- Primary build executor: GitHub Actions on Ubuntu.
- Termux/local execution: optional, secondary recovery/diagnostic path.
- Device installation and runtime acceptance: separate evidence gates.
- Framework detection is not equivalent to verified framework support.
- Legacy API-server, database, queue, worker, Docker/container, and Replit infrastructure must not be promoted into additional canonical product layers without an approved ADR.

This EID migration does not change those decisions, milestone numbering, build paths, source code, workflows, dependencies, or release configuration.

## Existing governance reused

This repository already has substantial development governance. EID supplements rather than replaces:

- `AGENTS.md`
- `ROADMAP.md`
- `docs/ARCHITECTURE.md`
- `docs/DEVELOPMENT-WORKFLOW.md`
- `docs/VALIDATION-WORKFLOW.md`
- `docs/TEST-MATRIX.md`
- `docs/BUILD-QUALITY-SECURITY-STANDARDS.md`
- `docs/ADR/`

Do not create competing milestone definitions or duplicate the test matrix. Use the existing roadmap and test/evidence records as the controlling sources.

## Baseline evidence and limitations

- GitHub API resolved the default branch as `main` and the exact baseline SHA above.
- The baseline commit's combined status endpoint returned `pending` with zero status contexts. This is not a passing CI result.
- The latest listed successful run on that SHA was a Dependabot dynamic workflow on 2026-12-17. It is not evidence that Builder quality gates, APK build, or device acceptance passed.
- The roadmap's current-state snapshot explicitly says the M6 exact-main device gate is blocked, M7 is gated, M11 is partial, and M12 is not gate-pass verified.
- No Termux command, local test suite, APK build, APK installation, or physical-device test was executed as part of this documentation migration.

## Baseline integrity rule

All future experiment records must identify the exact source SHA and, where applicable, fixture SHA-256, workflow run, artifact SHA-256, and device evidence. Historical results from another commit or fixture must not be reused as proof for a new candidate.

The baseline SHA above is historical and immutable for this migration record. If `main` advances before this PR is reviewed or merged, do not silently rewrite this baseline. Rebase/reconcile only through a separate, explicit decision and record both SHAs.
