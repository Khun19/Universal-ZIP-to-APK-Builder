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

The board is private. The current bootstrap run reused the unique Project V2 already linked to this repository, set it private, verified the required fields, and reported:

- Project: [Universal Builder — Development Control Center](https://github.com/users/Khun19/projects/3)
- Repository: `Khun19/Universal-ZIP-to-APK-Builder`
- Workflow run: [Project Management Control Center #3](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/actions/runs/50463575901)

## Automation behavior

`.github/workflows/project-management.yml`:

1. On issue and pull-request lifecycle events, finds or creates the corresponding Project V2 item and synchronizes available status, priority, and workstream metadata.
2. On completion of registered canonical CI workflows, finds PRs associated with the exact workflow head SHA and records the gate result and run URL. It does not attach an old run to a newer PR head.
3. On `workflow_dispatch` with `bootstrap`, ensures the board and fields exist.
4. On `workflow_dispatch` with `sync-open-work`, adds currently open repository issues and PRs.
5. Never closes issues, merges PRs, changes branch protection, or claims device acceptance from CI.

**Deployment boundary:** `workflow_run` and `workflow_dispatch` synchronization become available only after this workflow is present on the default branch. Before merge, pull-request lifecycle execution can verify board bootstrap and synchronize the triggering PR, but cannot seed every existing open issue/PR or prove later CI-to-board updates. Those two checks remain pending until the workflow is merged under the user's explicit milestone approval and the default-branch workflow is run.

## One-time repository setup

The GitHub Projects V2 GraphQL API requires a token with project access; the repository's default `GITHUB_TOKEN` does not provide Projects V2 write access.

**Verified configuration for this repository:** a classic personal access token with `repo` and `project` scopes was stored as the repository Actions secret `GH_PROJECTS_TOKEN`. The first fine-grained token attempt was rejected by the Projects V2 GraphQL API with `Resource not accessible by personal access token`; do not replace the working secret unless a replacement token has been tested successfully.

1. Keep the verified token in repository Settings → Secrets and variables → Actions → `GH_PROJECTS_TOKEN`.
2. Never paste the token into source files, issue comments, chat, or workflow output.
3. After the workflow is merged to the default branch, use **Actions → Project Management Control Center → Run workflow**.
4. Choose `sync-open-work` to seed all currently open issues and PRs; choose `bootstrap` to re-verify the board and fields.
5. Open the Project URL and inspect the issue/PR items and their fields.

If the secret is absent, ordinary issue/PR events emit a warning and skip project synchronization. A manual bootstrap fails clearly rather than silently reporting success.

## Acceptance gates

| Gate | Current evidence / status |
|---|---|
| Source integration | PASS — workflow, docs, and templates are on PR #144 |
| Exact-head CI | PASS — all six registered checks passed for `5904d556ab2ee37742e241ca15d2295f8d0ca7a2` |
| Board bootstrap | PASS — Project Management Control Center run #3 completed successfully |
| Field verification | PASS — workflow log lists Status, Priority, Gate, Progress, Workstream, and Evidence |
| Repository link / privacy | PASS — existing linked Project V2 reused and explicitly set private |
| Triggering PR synchronization | PASS — PR lifecycle workflow completed without GraphQL item-sync errors |
| Existing open issue/PR synchronization | PENDING — requires default-branch workflow dispatch with `sync-open-work` |
| CI evidence sync into board | PENDING — `workflow_run` activates after this workflow is on the default branch |
| Security | PASS — token is an Actions secret; no token value is committed |
| Governance | PASS — no automatic merge, issue closure, branch protection change, or device PASS inference |

## Development loop

`Create issue → prioritize on Project board → implement one bounded milestone → open PR → exact-head CI → record run/artifact evidence → review → explicit acceptance → next milestone`

Use the feature and evidence templates in `templates/development/`. Keep the existing milestone numbering and three-layer Builder architecture unchanged. Do not advance the next milestone until this milestone is explicitly accepted.
