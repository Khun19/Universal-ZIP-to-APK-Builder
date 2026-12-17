# Experimental Iterative Development (EID) Rules

## 1. Purpose and authority

EID is the experiment-management and decision-discipline layer for this repository. It does not replace or override:

1. `ROADMAP.md` for milestone scope and acceptance criteria.
2. `docs/ARCHITECTURE.md` for canonical architecture.
3. `AGENTS.md` for engineering, security, and repository instructions.
4. `docs/VALIDATION-WORKFLOW.md` and `docs/DEVELOPMENT-WORKFLOW.md` for execution and validation.
5. `docs/TEST-MATRIX.md` and acceptance reports for test evidence.
6. `docs/ADR/` for approved architectural decisions.

If EID wording conflicts with a controlling repository document, stop and resolve the conflict explicitly. Do not silently redefine the product or roadmap.

## 2. Experiment contract

Every experiment or milestone change must state:

- **Objective:** the measurable outcome sought.
- **Hypothesis:** what is expected to change and why.
- **Success criteria:** observable, testable conditions.
- **Scope:** one focused experiment/milestone; list files and excluded work.
- **Baseline:** exact starting commit SHA.
- **Risk and rollback:** likely regressions and safe recovery approach.
- **Validation plan:** commands/workflows, fixtures, expected outputs, and evidence required.

Prefer the smallest reversible change that tests the hypothesis. Do not add speculative architecture, dependencies, or unrelated refactors.

## 3. One milestone / one PR gate

1. Work from the latest agreed baseline.
2. Inspect repository guidance, current code, open PRs, issues, and relevant workflow state.
3. Run the Goal Alignment & Deviation Audit required by `AGENTS.md`.
4. Create a focused branch and make one coherent milestone change.
5. Record the exact commit SHA and validation evidence.
6. Open a focused PR. Do not merge it automatically.
7. Wait for the user's explicit review decision: `PASS` or `FAIL`.
8. **PASS:** proceed only when required automated checks, acceptance evidence, and user approval are all satisfied.
9. **FAIL:** keep work on the same milestone/PR, identify root cause, make the smallest corrective change, and repeat validation.
10. **BLOCKED:** do not advance; record the missing prerequisite and the owner/action needed.

A green CI check does not substitute for user approval. User approval does not substitute for required technical evidence.

## 4. Evidence hierarchy and truth labels

Keep these claims distinct:

- `SOURCE REVIEWED` — files and exact source commit inspected.
- `STATIC CHECK PASS` — typecheck/lint or static analysis passed.
- `UNIT TEST PASS` — named tests passed on the exact candidate.
- `CI PASS` — required workflow checks passed on the exact candidate SHA.
- `BUILD PASS` — the intended real build completed for the exact fixture.
- `ARTIFACT VALID PASS` — persisted artifact structure/identity/integrity validated.
- `INSTALL PASS` — exact artifact installed on the target device.
- `RUNTIME PASS` — launch, UI, permissions, and required interactions verified.
- `USER PASS` — user explicitly accepted the current gate.
- `BLOCKED`, `FAIL`, and `NOT RUN` must remain visible when applicable.

No lower evidence tier implies a higher tier. In particular, source review, CI, and APK creation do not prove real-device runtime behavior.

## 5. Experiment journal

Record each experiment in `docs/EXPERIMENT-LOG.md` with the baseline SHA, candidate SHA, hypothesis, scope, fixture identity, toolchain, exact test/workflow references, expected and observed results, failures/root causes, decisions, lessons, and next action.

Keep the log append-only. Correct prior entries with dated addenda; do not erase inconvenient failures or rewrite historical results.

## 6. Development status vs evidence

- `docs/DEVELOPMENT-STATUS.md` is the concise status index.
- `docs/EXPERIMENT-LOG.md` is the chronological experiment record.
- `docs/TEST-MATRIX.md` remains the test acceptance matrix.
- Workflow logs, artifacts, checksums, device observations, and PR reviews remain the primary evidence.

A status page must link or point to evidence and must not claim PASS without it.

## 7. Architecture preservation and goal alignment

For this repository:

- Preserve the canonical three-layer product architecture.
- Keep GitHub Actions on Ubuntu as the primary build executor.
- Keep Termux/local builds optional and secondary, for explicitly justified diagnosis/recovery.
- Keep real-device acceptance separate from CI.
- Preserve Official Flow Adapter semantics; do not substitute fake APKs, mock compilers, or silent WebView fallbacks.
- Detection alone does not establish support.
- Do not promote API-server, database, queue, worker, Docker/container, or Replit legacy infrastructure into canonical product layers without an approved ADR.
- Do not expand to a new framework or milestone while an earlier required gate remains blocked.

Run the Goal Alignment & Deviation Audit before and after meaningful implementation changes.

## 8. Retest and review loop

For a failure:

1. Preserve logs and exact failing SHA.
2. Reproduce the failure where possible.
3. Identify the failing stage and root cause.
4. Define the smallest correction.
5. Add/update a regression test.
6. Re-run the failing check and relevant regression suite.
7. Re-run all required exact-head CI and artifact/device gates.
8. Record results and request user review again.

Do not label a fix complete merely because the patch compiles.

## 9. Completion report

Every gated PR/milestone report must include:

- Status: COMPLETED / PARTIAL / BLOCKED.
- Objective and hypothesis.
- Baseline and candidate commit SHAs.
- Changed files and scope boundaries.
- Checks run and exact results.
- CI workflow/run IDs and links.
- Fixture and artifact hashes where applicable.
- APK/install/runtime status separately.
- Root cause and regression evidence for fixes.
- Known limitations and remaining risks.
- Goal-alignment result.
- User gate decision and next action.

## 10. No autonomous progression

Do not merge, close unrelated PRs, change repository settings, alter the milestone roadmap, or start the next milestone/repository as an implied consequence of this EID documentation. Each action requires its own explicit scope and the applicable user gate.
