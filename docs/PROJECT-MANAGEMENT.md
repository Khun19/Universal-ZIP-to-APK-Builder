# GitHub Project Management — Universal ZIP-to-APK Builder

## Purpose

The **Universal Builder — Development Control Center** is the operational GitHub Projects V2 board for active Builder work. It is a tracking surface, not a replacement for source-of-truth engineering records.

- **Project board:** tasks, milestones, active issues/PRs, priorities, status, progress, and evidence links.
- **Issue #129:** detailed production-readiness single source of truth (SSOT) and cross-workstream index.
- **Issue #59:** mandatory evidence-ledger and development policy.
- **Pull requests:** implementation diffs, review, and exact-head acceptance.
- **GitHub Actions:** reproducible validation and board synchronization.
- **Repository templates:** repeatable requirements, implementation, test, and closeout records.

## Project board fields

The bootstrap workflow first reuses the exact-name private user-owned Project V2, or a unique existing Project V2 already linked to this repository. It creates a new board only when neither exists; it stops rather than guessing if multiple repository-linked boards exist. The selected board is linked to this repository and renamed **Universal Builder — Development Control Center**, then the workflow ensures these fields exist:

| Field | Type | Purpose |
|---|---|---|
| Status | GitHub default single-select | Todo / In Progress / Done (GitHub default options) |
| Priority | Single-select | Critical / High / Medium / Low |
| Gate | Single-select | NOT RUN / IN PROGRESS / PASS / FAIL / BLOCKED / NOT VERIFIED |
| Progress | Number | Explicitly recorded completion percentage; never inferred from PR state |
| Workstream | Text | Workstream label or category |
| Evidence | Text | Exact CI run, report, or artifact URL |
| Milestone | GitHub issue/PR milestone | Native milestone metadata, not a duplicate custom field |

The board is private by default. Do not make it public unless the repository owner explicitly changes that decision.

## Automation behavior

`.github/workflows/project-management.yml`:

1. On issue and pull-request lifecycle events, finds or creates the corresponding Project V2 item and synchronizes available status, priority, and workstream metadata.
2. On completion of registered canonical CI workflows, finds PRs associated with the exact workflow head SHA and records the gate result and run URL. It does not attach an old run to a newer PR head.
3. On `workflow_dispatch` with `bootstrap`, ensures the board and fields exist.
4. On `workflow_dispatch` with `sync-open-work`, adds currently open repository issues and PRs.
5. Never closes issues, merges PRs, changes branch protection, or claims device acceptance from CI.

The `workflow_run` event is only delivered after this workflow exists on the default branch. Until the PR is merged, lifecycle-event execution is testable but workflow-completion-to-board synchronization remains pending.

## One-time repository setup

The GitHub Projects V2 GraphQL API requires a token with project access; the repository's default `GITHUB_TOKEN` does not provide Projects V2 write access.

1. Create a fine-grained personal access token for the repository owner.
2. Grant **Projects: Read and write** for the owner's projects, plus repository **Contents: Read**, **Issues: Read**, and **Pull requests: Read** access for this repository (repository metadata is also required). Use the minimum available repository scope.
3. Add the token as the repository Actions secret named `GH_PROJECTS_TOKEN`.
4. Open **Actions → Project Management Control Center → Run workflow** on `main`.
5. Choose `bootstrap` and run it. Review the workflow summary and confirm the private Project V2 URL.
6. Run the workflow again with `sync-open-work` to seed all currently open issues and PRs.
7. Open the Project URL and confirm the fields, linked repository, and items.

If the secret is absent, ordinary issue/PR events emit a warning and skip project synchronization. A manual bootstrap fails clearly rather than silently reporting success. No token value belongs in source code, issue comments, workflow logs, or this repository.

## Acceptance gates

| Gate | Required evidence |
|---|---|
| Source integration | Workflow and templates are present on the reviewed branch |
| CI | Exact-head workflow syntax/validation checks pass |
| Board bootstrap | Successful manual run creates or reuses the named Project V2 |
| Field verification | Workflow summary lists all required fields |
| Item synchronization | Test issue and PR appear once in the board with expected fields |
| CI evidence sync | A completed workflow for the exact PR head updates Gate and Evidence |
| Security | Token is stored only as Actions secret; board remains private |
| Governance | No automatic merge, issue closure, branch protection change, or device PASS inference |

**Important:** A green source CI run does not prove the Project V2 board has been bootstrapped. Board acceptance remains **BLOCKED** until the owner adds `GH_PROJECTS_TOKEN` and a successful bootstrap/synchronization run is recorded.

## Development loop

`Create issue → prioritize on Project board → implement one bounded milestone → open PR → exact-head CI → record run/artifact evidence → review → explicit acceptance → next milestone`

Use the feature and evidence templates in `templates/development/`. Keep the existing milestone numbering and three-layer Builder architecture unchanged.
