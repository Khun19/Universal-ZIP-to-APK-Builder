# Canonical Release, Deployment, and Package Policy

**Authority:** This policy is the single release/delivery contract for the repository. The master roadmap remains in ROADMAP.md; current execution status remains in Issue #129.

## Product and delivery boundaries

Universal ZIP-to-APK Builder is a framework-aware build orchestrator. GitHub Actions on Ubuntu is the canonical build path. The root workspace is private (version 0.0.0) and is not a public npm package. The repository does not currently define a hosted Builder service.

| GitHub surface | Allowed purpose | Prohibited claim |
|---|---|---|
| Releases | Versioned, source-only release after exact-tag validation and manual publication approval | A source archive is not a Builder APK or proof every framework works |
| Actions artifacts | Temporary APKs, logs, checksums, provenance, and test evidence tied to one run | A run artifact is not a permanent release |
| Deployments | A real named service/environment with URL, source SHA, health checks, and rollback | CI, Emulator, and artifact upload are not deployments |
| Packages | Future separately versioned reusable components with a defined consumer | Do not publish the private root workspace or fixture APKs |

## Versioning and source release

- Use SemVer tags: vMAJOR.MINOR.PATCH; pre-release tags may use -alpha.N, -beta.N, or -rc.N.
- Tag, release notes, provenance version, and source commit must agree.
- The tag must resolve to the exact source commit validated by the release workflow.
- The automated workflow creates a source archive, SHA256SUMS, and machine-readable provenance as a run-scoped artifact.
- The automated workflow does not publish a public GitHub Release or attach an APK. Public release publication is a separate, manually approved governance action after evidence review.
- Never overwrite or move an existing version tag to replace failed evidence; correct the source and use a new version.

## Required source-release evidence

Every candidate must include:
1. Exact tag and source commit SHA.
2. Workflow SHA, run ID, and attempt.
3. Frozen dependency install, typecheck, unit/regression tests, and workspace build outcomes.
4. Source archive byte size and SHA-256.
5. Machine-readable provenance and SHA256SUMS verification.
6. Known limitations and supported-scope statement.

## APK release boundary

An APK may be described as an official Builder APK only when it is built from the exact release source and includes:
- application/package ID and manifest validation;
- APK byte size and SHA-256;
- source SHA, workflow SHA, run ID/attempt, and provenance;
- required Emulator and physical-device acceptance for that exact APK hash.

A Community Chat or other test-fixture APK is never the Builder product APK. If no APK passes the gates, the source release must explicitly contain no APK.

## Development and merge policy

- One focused PR per coherent change; record related Issues in the PR body.
- Re-run exact-head checks after every commit or base change.
- Keep CI build, Emulator, and physical-device results separate.
- Do not merge with unresolved P0/P1 security blockers, failed required checks, unresolved required reviews, mismatched provenance, or missing scope-specific acceptance evidence.
- Partial PRs must not close their parent Issues. Close keywords are reserved for work that fully resolves the Issue after merge.
- Stacked PRs are retargeted to main only after the parent has been accepted and merged.

## Deployment policy

Do not use GitHub Deployments until a real target exists. A valid deployment record must name the environment, source SHA, workflow/run, target URL or resource, health result, and rollback instructions. Documentation hosting, if later introduced, must be labelled documentation-only and not represented as the Builder backend.

## Package policy

Keep the root workspace private. A future distributable package must have its own manifest, package name, SemVer lifecycle, public API/exports, license, supported runtime, install/upgrade/uninstall instructions, security update process, install smoke test, and provenance. GitHub Packages is for reusable libraries/CLI packages, not generic APK storage.

## Governance and SSOT

Issue #129 is the live production-readiness command center. Before a release or merge, update it with the workstream, linked Issue/PR, exact head SHA, CI run IDs/conclusions, blocker state, artifact identifiers/digests, APK hash where applicable, and next action. Use PASS / FAIL / BLOCKED / NOT RUN precisely. The Issue-PR Governance Sync workflow is the automation candidate; its check becomes mandatory only after event tests pass and the main ruleset is explicitly configured.
