# Issue-PR Governance and SSOT Command Center

**Status:** Proposed; activated only after this draft PR is reviewed, merged, and its check is added to the repository ruleset.

## 1. Single Source of Truth

Issue #129 is the live project-level index. This document defines its operating contract; it does not replace the issue as the current status page.

Every workstream entry in #129 must record:

| Field | Meaning |
|---|---|
| Workstream / milestone | Stable scope and acceptance target |
| Canonical Issue | Problem statement and owner of acceptance |
| PR(s) | Implementation candidates, including stacked dependencies |
| Current PR head SHA | Exact revision under review |
| Main baseline SHA / divergence | Rebase or port requirement |
| Blockers | Security, CI, review, environment, or dependency blockers |
| CI run IDs | Exact-head run references and terminal conclusions |
| Artifact evidence | APK/source artifact identity, SHA-256, provenance, retention |
| Acceptance | PASS / FAIL / BLOCKED / NOT RUN, with scope |
| Next action | One concrete owner/action, not an ambiguous status |

Status definitions:
- **PASS**: required evidence is complete for the stated scope and exact revision.
- **FAIL**: a required check ran and failed; root cause and retest are recorded.
- **BLOCKED**: a prerequisite, review, or trustworthy evidence is missing.
- **NOT RUN**: no test was performed; never treat it as PASS.

## 2. Issue-PR synchronization

The Issue-PR Governance Sync workflow listens to PR lifecycle events and completion of the repository's canonical CI workflows. It:
- Reads the exact PR head SHA and its check-runs; ignores the non-required AI review and Copilot review checks so optional reviewer availability cannot block merge readiness.
- Resolves explicit issue references in the PR body (Related / Fixes / Closes / Resolves).
- Updates one bot-owned audit comment per linked issue with PR state, draft state, head SHA, CI counts, blockers, and run ID.
- Includes PR and linked-Issue milestones in the audit comment, and marks merge readiness BLOCKED when those milestones differ.
- Marks merge readiness BLOCKED when the PR is draft, has no explicit issue link, has pending/failed checks, a linked issue has a configured blocker label, or milestone metadata is inconsistent.
- Does **not** close issues. Partial work must remain open; GitHub's native closing keywords apply only after a merge into the default branch.

The workflow currently recognizes the repository's canonical M4/M5/M6, Emulator, Quality Gates, CodeQL, and Community Chat workflows. New required CI workflows must be added to this list.

## 3. Merge-readiness gate

The workflow check name is **Issue-PR sync and merge readiness**. After this PR is validated, configure the main ruleset to require this exact check alongside the existing build, test, security, and identity checks.

The required check is only one layer. The ruleset must also:
- Require pull requests and required reviews appropriate to repository policy.
- Block force pushes and deletion of main.
- Require the exact status checks from the current CI inventory.
- Avoid bypass actors except an explicitly documented emergency process.
- Keep admin bypass disabled where the repository plan/settings allow it.

Ruleset changes are not performed by this PR; they require a separately reviewed administrative action.

## 4. Security and artifact gates

Security remediation is tracked separately from CI success:
- Critical/High dependency findings require a live alert inventory, dependency path, patched version, lockfile regeneration, compatibility tests, and rescan.
- Security PRs remain Draft until their exact-head checks and the complete relevant alert rescan pass.
- A passing build does not prove that all Dependabot or OSV alerts are resolved.

APK/source artifacts must be tied to:
- PR head SHA and workflow run ID/attempt.
- Artifact name and artifact ZIP digest.
- APK package/application identity, APK byte SHA-256, and size (where an APK exists).
- Machine-readable provenance and toolchain versions.
- Runtime/device evidence for the exact APK SHA when required.

Artifact ZIP digest and APK SHA-256 are different values and must never be substituted for each other.

## 5. Stacked PR protocol

1. Identify the parent PR and its exact base/head SHA.
2. Validate and merge the parent first.
3. Retarget the child PR to main only after the parent is accepted.
4. Re-run all required checks against the child's new exact head.
5. Recheck the diff for accidental parent-branch commits or duplicate changes.

Closing a parent PR without merging requires re-evaluating and re-basing/porting the child before it can be considered.

## 6. Reconciliation cadence

- On every PR lifecycle event: synchronize issue comments and evaluate readiness.
- On every canonical workflow completion: re-evaluate the matching PR head.
- Before merge: verify #129, linked Issue status, exact-head CI, security blockers, review, and artifacts.
- After merge/close: confirm the issue state and update #129; never infer that unrelated or partial issues are complete.

## 7. Known limitations / activation checklist

- This draft workflow is not a required branch-protection check until the main ruleset is updated.
- It only recognizes issue links written in the PR body using the documented keywords.
- It currently treats the configured blocker-label set as authoritative; repository labels must be standardized before enforcement.
- GitHub workflow-run events are used for the named canonical workflows. Any new CI workflow must be registered here.
- GitHub only starts a workflow_run-triggered workflow from the default branch. Therefore PR lifecycle behavior can be tested in this draft, but workflow completion synchronization must be tested on a subsequent PR after this workflow is merged to main.
- Validate behavior on a test PR for open, draft, edited issue references, synchronize, CI failure, CI success, close-without-merge, and merge events before making the check required.
