# Development Status

**Snapshot date:** 2026-12-18  
**Source baseline:** `main` — `f34a10de6af7e0e23359157354476d65092dd1f2`  
**Authority:** `ROADMAP.md` remains the only milestone-scope source of truth.

This file is a concise status index, not a replacement roadmap or evidence store. Update it only when the controlling source or evidence changes; link the evidence rather than restating unsupported claims.

## Repository-level status

| Area | Current status | Basis / next gate |
|---|---|---|
| Canonical architecture | PRESERVE | Three product layers; GitHub Actions on Ubuntu is the primary build executor. |
| Development governance | EXISTING + EID ADDITIVE | Existing AGENTS, roadmap, architecture, validation workflow, and test matrix remain authoritative. |
| Baseline CI | NOT VERIFIED AS PASS | Baseline combined status returned pending with zero contexts. |
| Physical-device acceptance | NOT VERIFIED BY THIS MIGRATION | No device test was run for this documentation change. |

## Roadmap status carried forward

The following are copied as status references from the roadmap snapshot at the baseline, not newly executed test results:

| Milestone | Status at baseline | Required discipline |
|---|---|---|
| M6 — React Native → APK | IMPLEMENTATION INTEGRATED; CANONICAL-MAIN DEVICE GATE BLOCKED | Build a fresh APK from exact current main, then verify install, launch, UI, and interaction. |
| M7 — Expo → APK | NOT STARTED — GATED | Do not start until M6 gate closes and the compatibility matrix is reviewed. |
| M8 — Capacitor/Ionic/Cordova | NOT GATE-PASS VERIFIED | Require per-framework fixtures, native behavior, and runtime evidence. |
| M9 — Native Kotlin/Java | NOT GATE-PASS VERIFIED | Require both native fixtures and runtime evidence. |
| M10 — Additional frameworks | NOT STARTED AS ACCEPTED SUPPORT | Add one target at a time with a real adapter, fixture, and evidence. |
| M11 — Diagnostics/reliability/security | PARTIAL | Remaining resource limits, isolation, concurrency, recovery, and regression gates need proof. |
| M12 — Standalone Builder / final E2E | NOT GATE-PASS VERIFIED | Required Web, Flutter, and Native E2E acceptance remains. |

For M1–M5 and any more recent changes, consult the current `ROADMAP.md`, `docs/TEST-MATRIX.md`, relevant acceptance reports, exact PRs, and workflow runs. This snapshot intentionally does not infer status from historical or unrelated runs.

## Evidence is separate from status

A status label is a summary, not proof. Evidence must be stored at its source:

- Automated checks: exact candidate commit and GitHub Actions run/job.
- Build result: exact source SHA, fixture SHA-256, toolchain, logs, artifact identity.
- APK validation: persisted APK size, package identity where applicable, and APK SHA-256.
- Device result: exact APK hash, device context, install/launch/UI/interaction observations.
- User decision: explicit PASS/FAIL for the current gated PR or milestone.

Use `docs/EXPERIMENT-LOG.md` for experiment history and `docs/TEST-MATRIX.md` for test acceptance. Do not mark a status PASS merely because documentation, source inspection, typecheck, or an unrelated workflow passed.

## Current EID gate

- Migration PR review: PENDING.
- Exact-head CI: **5/5 check runs SUCCESS** on candidate `1b972b3b58ccd5f2041e5547187fbe7de350cb91` (CodeQL; m6-build-test; Analyze (actions); Analyze (javascript-typescript); m5-flutter-build). These are GitHub check results on the exact PR head; they do not establish this documentation change's APK or device acceptance.
- Combined commit-status endpoint: `pending`, `total_count: 0`, no status contexts. This is a separate endpoint and is not counted as a failed or pending check run.
- Local test suite: NOT RUN (documentation-only change).
- APK build: NOT APPLICABLE.
- Real-device test: NOT APPLICABLE.
- User decision: PENDING.

No merge, milestone advancement, or next-repository migration is authorized by this status page.
