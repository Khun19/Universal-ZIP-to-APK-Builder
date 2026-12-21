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

### EID-000 post-merge correction — 2026-12-18

- **Correction purpose:** Supersede the pre-merge status and next-action wording above now that PR #142 has been merged. This is an append-only correction; the original experiment record and its historical wording are intentionally preserved.
- **PR outcome:** [PR #142](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/pull/142) is **MERGED**. The merge commit is `f25ea3b23afd8419e0432dd9d4431d11fb2f8c0a`, which is the verified `main` head at the time of this correction.
- **Exact PR-head CI evidence:** PR #142 head `6955b30b66ca575bc1007bb4fb9348b90b8e29a4` passed all five required checks: CodeQL Advanced, Analyze (actions), Analyze (javascript-typescript), M5 Flutter Build Test, and M6 Build Test.
- **Termux evidence:** In a clean detached worktree at the exact PR head, the focused tracked Vite PWA fixture test passed (1/1, approximately 32.7 seconds), and the full test suite passed (114 passed, 0 failed, 8 skipped; 122 total; approximately 69.1 seconds; exit code 0). The worktree was clean.
- **Timeout qualification:** An earlier full-suite attempt timed out at the Vite PWA fixture. The isolated retest and subsequent full-suite retest passed. The root cause of the initial timeout was not established; no causal explanation is asserted here.
- **Validation boundary:** PR #142 was documentation-only. No APK build, APK installation, or physical-device test was required or performed for that PR. These CI and Termux results do not establish M6 runtime/device acceptance and must not be interpreted as M6 PASS.
- **Result:** EID-000 governance documentation PR **MERGED**; its exact-head CI and recorded Termux suite gates passed. This is not a product milestone acceptance.
- **Next action:** Refresh and reconcile the live production-readiness crosswalk in [issue #129](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/issues/129) against the current `main` commit before selecting any implementation milestone. Recheck the listed candidate PRs, their current base/head relationships, exact-head CI, and acceptance evidence. Do not infer current readiness from the older crosswalk or historical roadmap snapshot.

### EID-001 — M6 exact-main acceptance path audit

- **Date:** 2026-12-22
- **Objective:** Establish, from live repository and GitHub state, whether the ROADMAP P0 exact-main M6 device gate can be closed with existing automation, and record the path that would close it. No acceptance is claimed.
- **Hypothesis:** The gate is blocked by the APK identity/behavior-change policy rather than by a build or runtime failure, so no existing workflow can produce exact-main emulator acceptance for `com.builder.m6reactnative` without a code change.
- **Success criteria:** Every gate in the matrix is tied to a named evidence source; the blocker is located to specific files and conditions; the physical-acceptance path and registry schema are written down; nothing is marked PASS without evidence.
- **Scope:** documentation only — `docs/M6-EXACT-MAIN-ACCEPTANCE-PATH.md` (new) and this log entry. No source, workflow, test, registry, or milestone-status file changed.
- **Baseline:** `main` at `326507378989f9637140ca73d17a930c4b9a05fb`.
- **Candidate:** branch `repository-audit-report`; the exact commit SHA is recorded on push. Rollback is deleting the two documentation additions.
- **Risk and rollback:** the only risk is a reader treating the record as milestone acceptance, which §7 of the record and this entry explicitly forbid. No build, artifact, or device state is affected.
- **Validation plan and results:** `git rev-parse` for the baseline; Actions API for runs `50467360805`, `50467360787`, `50467360804` and artifact `17301282866`; `gh pr list --state open`; `gh pr view` check rollups for PRs #139, #141, #145, #146; `gh run view 50699043857 --log-failed`; `rg` over `.github/workflows/*.yml` for attestation steps; `git diff` of the fixture `App.js` across the device-tested commits; read of `scripts/apk-identity-gate.mjs`, `docs/tested-apk-registry.json`, and the three M6-related workflows. No local build, test suite, emulator run, APK download, or device run was performed. The APK SHA-256 and size were **not** recomputed.
- **Observed result:** the blocker is confirmed in `ubuntu-m6-build-test.yml` (empty `origin/main...HEAD` fixture diff on a main push) and in `m6-emulator-acceptance.yml` (explicit refusal plus a `device_test_eligible` assertion). `android-emulator-device-test.yml` is dispatchable on exact `main` but covers `com.communitychatdemo`, not the M6 fixture. Two audit claims were corrected: PR #145 has one green `m6-build-test` on head `6bc06c4…`, and PR #146's CI exists and fails closed on the missing trusted sandbox supervisor rather than being absent.
- **Goal Alignment & Deviation Audit:** **ALIGNED** for this documentation record — it changes no product behaviour, architecture, workflow, or milestone status, and it keeps CI PASS, emulator PASS, and device PASS as separate evidence classes. **The M6 milestone gate itself remains BLOCKED** on the missing eligibility mechanism (§4) and on the unrun emulator and physical-device acceptance.
- **Result:** `DOCUMENTATION CHANGE RECORDED`. M6 acceptance is `NOT_RUN`; signed provenance and source-ZIP→APK binding remain `NOT VERIFIED`.
- **Lesson:** a policy that correctly blocks redundant device retests also blocks baseline verification of the exact main artifact; the two needs must be modelled as separate evidence classes instead of one flag.
- **Next action:** user decision on option A, B, or C in `docs/M6-EXACT-MAIN-ACCEPTANCE-PATH.md` §4. Do not merge, do not start M7, and do not add a registry entry until a device observation exists.
