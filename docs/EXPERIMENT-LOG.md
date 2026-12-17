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
- Candidate: `docs/eid-governance-2026-12-18` (commit SHA recorded after the documentation commit).
- Scope: documentation only; four EID governance documents.
- Validation: repository metadata and existing guidance inspected through GitHub. No local tests, APK build, Termux execution, or device test performed.
- Expected result: EID docs are additive, consistent with the existing three-layer architecture and GitHub Actions-first policy, and do not redefine milestone acceptance.
- Observed result: pending PR review and exact-head checks.
- Result: `NOT RUN` for CI; `NOT RUN` for local/device validation.
- Root cause: not applicable; no failure observed.
- Decision: submit as a separate documentation PR; do not merge or advance to another repository until the user reviews and returns PASS/FAIL.
- Lesson: documentation governance is not product/build acceptance evidence.
- Next action: review this PR and its exact-head checks. If FAIL, amend this same PR only.

## Future entries

Append new experiments below. Do not delete or rewrite prior outcomes; add a dated correction/addendum when new evidence changes an earlier conclusion.
