# Experiment Log

This is the append-only engineering experiment journal for the Universal ZIP-to-APK Builder. It records hypotheses, exact revisions, evidence, failures, root causes, decisions, and lessons. It does not replace `ROADMAP.md`, `docs/TEST-MATRIX.md`, CI logs, acceptance reports, or ADRs.

## Entry format

For each experiment, record:

- ID and date
- Objective and target milestone
- Hypothesis
- Baseline/source commit and candidate commit
- Scope and files changed
- Test fixture identity and SHA-256, when applicable
- Environment/toolchain and exact commands or workflow run
- Expected result and observed result
- Evidence links/logs/artifact hashes
- Result: `PASS`, `FAIL`, `BLOCKED`, or `NOT RUN`
- Root cause for failures/blocks
- Decision, lesson, and next action
- Explicit user gate decision when applicable

Never convert missing evidence into a PASS. Keep build, artifact, install, launch, UI, interaction, and device outcomes separate.

---

## EID-000 — Introduce EID governance records

- Date: 2026-12-18
- Objective: Add a lightweight, repository-specific experiment journal and explicit EID rules without changing the Builder architecture or implementation.
- Hypothesis: The existing roadmap, architecture, validation workflow, and test matrix can remain authoritative while EID adds traceable experiment history and explicit user-controlled gates.
- Baseline: `main` at `f34a10de6af7e0e23359157354476d65092dd1f2`.
- Candidate reviewed by the first PR audit: `1b972b3b58ccd5f2041e5547187fbe7de350cb91` (full SHA; branch `docs/eid-governance-2026-12-18`).
- Scope: documentation only; four EID governance documents.
- Exact-head CI evidence on the reviewed candidate SHA: 5/5 GitHub check runs completed successfully — CodeQL (check run 154571050478), m6-build-test (154570609834), Analyze (actions) (154570608819), Analyze (javascript-typescript) (154570607509), and m5-flutter-build (154570607390). These checks are evidence for that exact PR head only; the M5/M6 checks do not mean this docs-only change itself produced or device-validated an APK.
- Combined commit-status endpoint for the reviewed candidate: `pending`, `total_count: 0`, with no status contexts; this is distinct from the five successful check runs.
- Validation: repository metadata and existing guidance inspected through GitHub. No local tests, APK build, Termux execution, or device test performed.
- Goal Alignment & Deviation Audit: **PASS — no deviation identified.** Scope checked against `AGENTS.md`, `ROADMAP.md`, `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT-WORKFLOW.md`, `docs/VALIDATION-WORKFLOW.md`, `docs/TEST-MATRIX.md`, `docs/BUILD-QUALITY-SECURITY-STANDARDS.md`, and existing ADRs. The four-file documentation-only change adds EID records without changing product source, workflows, dependencies, build configuration, milestone scope, or release behavior. It preserves the three-layer architecture, GitHub Actions on Ubuntu as primary build executor, optional/secondary Termux path, and separate device-acceptance gate. This is a repository/documentation alignment review, not runtime or device acceptance.
- Expected result: EID docs are additive, consistent with the existing three-layer architecture and GitHub Actions-first policy, and do not redefine milestone acceptance.
- Observed result: the five exact-head GitHub check runs listed above succeeded; PR review and user gate remain pending.
- Result: `CI PASS (5/5 checks)` for the reviewed candidate SHA; `NOT RUN` for local/device validation.
- Root cause: not applicable; no failure observed.
- Decision: submit as a separate documentation PR; do not merge or advance to another repository until the user reviews and returns PASS/FAIL.
- Lesson: documentation governance is not product/build acceptance evidence.
- Next action: amend this same PR only to correct status/evidence documentation, then re-check the new exact PR head. Do not merge until explicit user PASS.

## Future entries

Append new experiments below. Do not delete or rewrite prior outcomes; add a dated correction/addendum when new evidence changes an earlier conclusion.
