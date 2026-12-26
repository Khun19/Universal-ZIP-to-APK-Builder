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

The board configuration and initial bootstrap below are historical setup evidence. The following table is the latest recorded PR #151 candidate evidence as of 2026-12-26; it is not a milestone acceptance decision.

| Gate | Current evidence / status |
|---|---|
| PR item lifecycle synchronization | PASS — [Project Management Control Center run #51856697132](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/actions/runs/51856697132) completed successfully for candidate head `fe55e485a76d7db704bfac3c448e5b9be2619d65`. |
| Builder Quality Gates | PASS — [run #51856697237](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/actions/runs/51856697237), exact candidate head. |
| CodeQL Advanced | PASS — [run #51856697155](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/actions/runs/51856697155), exact candidate head. |
| M4 Vite PWA fixture build | PASS — [run #51856697148](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/actions/runs/51856697148), exact candidate head; fixture-specific only. |
| M5 Flutter build | IN PROGRESS at snapshot — [run #51856697140](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/actions/runs/51856697140). |
| M6 Ubuntu build | IN PROGRESS at snapshot — [run #51856697170](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/actions/runs/51856697170). |
| M6 Community Chat ZIP-to-APK | IN PROGRESS at snapshot — [run #51856697212](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/actions/runs/51856697212). |
| Android Emulator Device Test | IN PROGRESS at snapshot — [run #51856697131](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/actions/runs/51856697131). |
| Board field-by-field verification for PR #151 | NOT VERIFIED by this run summary; do not infer field values from workflow success alone. |
| Existing open issue/PR synchronization | PENDING — requires the documented default-branch `sync-open-work` dispatch. |
| CI evidence sync via `workflow_run` | PENDING until the workflow is present on the default branch and its post-merge behavior is verified. |
| Production sandbox supervisor | NOT IMPLEMENTED — external ZIP builds remain fail-closed. |
| Independent review of exact candidate SHA | NOT VERIFIED. |
| Physical-device acceptance | NOT RUN. |
| M1 user acceptance / merge | PENDING — PR #151 remains Draft; no merge or next-milestone progression is authorized by CI alone. |

## Development loop

`Create issue → prioritize on Project board → implement one bounded milestone → open PR → exact-head CI → record run/artifact evidence → review → explicit acceptance → next milestone`

Use the feature and evidence templates in `templates/development/`. Keep the existing milestone numbering and three-layer Builder architecture unchanged. Do not advance the next milestone until this milestone is explicitly accepted.
