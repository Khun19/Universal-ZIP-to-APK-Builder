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
- Scope: documentation only; four EID governance documents.
- Exact-head CI evidence: see the checks on [PR #142](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/pull/142).
- Baseline CI: the M6 check failed on baseline `f34a10d`; this PR does not grant M6 PASS.
- Validation: repository metadata and existing guidance inspected through GitHub. No local tests, APK build, Termux execution, or device test performed.
- Goal Alignment & Deviation Audit: **PASS — no deviation identified.** Scope checked against `AGENTS.md`, `ROADMAP.md`, `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT-WORKFLOW.md`, `docs/VALIDATION-WORKFLOW.md`, `docs/TEST-MATRIX.md`, `docs/BUILD-QUALITY-SECURITY-STANDARDS.md`, and existing ADRs. The six-file documentation-only PR adds four EID governance documents and integrates them through `AGENTS.md` and `README.md`; it does not change product source, workflows, dependencies, build configuration, milestone scope, or release behavior. It preserves the three-layer architecture, GitHub Actions on Ubuntu as primary build executor, optional/secondary Termux path, and separate device-acceptance gate. This is a repository/documentation alignment review, not runtime or device acceptance.
- Expected result: EID docs are additive, consistent with the existing three-layer architecture and GitHub Actions-first policy, and do not redefine milestone acceptance.
- Observed result: the EID documentation is recorded; exact-head CI evidence is tracked on PR #142, and PR review/user approval remain pending.
- Result: `DOCUMENTATION CHANGE RECORDED`; this entry does not claim M6 PASS. Local/device validation was `NOT RUN`.
- Root cause: No failure was observed in the documentation change. The baseline M6 CI failure is recorded separately and remains outside this PR's scope.
- Decision: submit as a separate documentation PR; do not merge or advance to another repository until the user reviews and returns PASS/FAIL.
- Lesson: documentation governance is not product/build acceptance evidence.
- Next action: see the dated EID-000 correction addendum below; it supersedes this original action.


### EID-000 correction addendum — 2026-12-18

- **File-count clarification:** This PR changes six files: `AGENTS.md`, `README.md`, `docs/EID-BASELINE.md`, `docs/EID-DEVELOPMENT-RULES.md`, `docs/EXPERIMENT-LOG.md`, and `docs/DEVELOPMENT-STATUS.md`. Four are EID governance documents; the other two integrate their policy and documentation references. The PR remains documentation-only.
- **Superseding next action:** The same-PR documentation corrections and exact-head CI re-check have been completed, and PR #142 is Ready for Review. Await the user's explicit PASS/FAIL decision. If FAIL, correct this same PR and rerun all five required checks on the new exact PR head. Do not merge or advance to another repository until explicit user PASS.
- **Gate clarification:** The five green checks are automated CI evidence only. They do not establish local build, APK, Termux, installation, or real-device acceptance, and do not grant M6 PASS.

## Future entries

Append new experiments below. Do not delete or rewrite prior outcomes; add a dated correction/addendum when new evidence changes an earlier conclusion.
