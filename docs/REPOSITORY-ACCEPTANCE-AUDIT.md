# Professional Repository Acceptance Audit

**Audit date:** 2026-12-07  
**Repository:** `Khun19/Universal-ZIP-to-APK-Builder`  
**Observed default branch:** `main`  
**Observed main HEAD:** `4a6c2eca93cfe3a4500104fc0b88febd7e565d4e`  
**Tracking issue:** [#129 — Production-readiness program](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/issues/129)

## 1. Executive disposition

**Overall status: PARTIAL — NOT PRODUCTION-READY ACCEPTED.**

The repository already has a defined product boundary, canonical three-layer architecture, master roadmap, security standards, test matrix, contribution guidance, Apache-2.0 license, security policy, CodeQL workflow, CODEOWNERS file, and a lockfile. This is a substantial foundation.

The audit does not treat documentation, workflow presence, detector coverage, or a successful compile as proof of production readiness. Exact-head CI, security isolation, real framework fixtures, validated APKs, provenance, and runtime evidence must be demonstrated independently.

## 2. Repository governance and documentation

| Control | Observed status | Notes |
|---|---|---|
| Public repository | PRESENT | Repository visibility is public. |
| README | PRESENT | Defines scope, build path, architecture boundaries, support claims, and acceptance loop. |
| Master roadmap | PRESENT | M1–M12 and evidence-based milestone rules. Historical status snapshots must not be mistaken for current evidence. |
| Agent/developer instructions | PRESENT | `AGENTS.md` includes architecture, safety, validation, and reporting rules. |
| Architecture document | PRESENT | Canonical three-layer architecture and Official Flow Adapter principle. |
| Test matrix | PRESENT | Includes security, analyzer, build engine, APK, UI/API and environment coverage. |
| Security/evidence standards | PRESENT | Normative ZIP, secret, fixture, provenance, APK and runtime requirements. |
| Security policy | PRESENT | Private vulnerability reporting path documented. |
| Contributing guide | PRESENT | Focused PRs and evidence expectations documented. |
| License | PRESENT | Apache License 2.0. |
| CODEOWNERS | PRESENT | `.github/CODEOWNERS`; default ownership assigned to `@Khun19`. |
| Code of Conduct | MISSING | No root `CODE_OF_CONDUCT.md` found. |
| Changelog | MISSING | No root `CHANGELOG.md` found. |
| Dependabot configuration | MISSING | No `.github/dependabot.yml` found in the audited main tree. |
| Dependency review workflow | MISSING | No `.github/workflows/dependency-review.yml` found. |
| Release policy/workflow | MISSING | No `docs/RELEASE-POLICY.md` or `.github/workflows/release.yml` found. |

## 3. Architecture and product-goal alignment

**Status: ALIGNED at the documentation/design level; implementation acceptance remains incomplete.**

The README, roadmap, and architecture documentation agree on:
- Layer 1 — Android Builder UI.
- Layer 2 — Termux Environment Setup.
- Layer 3 — GitHub Builder Code.
- GitHub Actions on Ubuntu as the canonical build executor.
- Framework-native official build flows rather than fake APKs or generic WebView substitutions.
- Runtime/device acceptance as a separate gate from CI and APK compilation.
- Secondary/legacy API, DB, queue, worker, Docker, and Replit infrastructure not being promoted into a fourth product layer without an ADR.

No architecture rewrite is proposed by this audit. All subsequent work must preserve these boundaries.

## 4. Security and ZIP intake

**Status: PARTIAL — NOT ACCEPTED.**

Positive evidence:
- A dedicated security/evidence standard defines archive preflight, streaming limits, fresh extraction workspaces, path and symlink checks, duplicate/case-collision rejection, secret redaction, and adversarial tests.
- The current security test suite includes boundary tests for entry count, total uncompressed bytes, per-entry bytes, compression ratio, path depth, duplicate paths, symlinks, CRC mismatch, malformed archives, archive byte limits, and actual streamed extraction size.
- PR #126 proposes independent real ZIP resource-limit regression fixtures.

Open acceptance gaps:
- Review the actual implementation against the normative standard, especially whether limits are enforced during streaming rather than trusting central-directory metadata.
- Verify decompression/resource limits with independent adversarial ZIP fixtures and exact boundary plus one-over tests.
- Verify cancellation cleanup, partial extraction cleanup, special-file handling, path encoding, and secret redaction.
- Ensure all pre-build extraction steps, including wrapper bootstrap in workflows, use the same bounded/untrusted-input boundary.
- Do not claim archive-bomb resistance until the adversarial regression suite passes on the exact candidate SHA.

## 5. Untrusted build isolation and provenance

**Status: DEVIATION FOUND in the PR #127 workflow review; must be corrected before acceptance.**

The PR #127 automated review identified a trust-boundary problem: untrusted Gradle build logic runs in a workspace where it can potentially modify workflow evidence files and append values to GitHub Actions environment-command files. If build-controlled code can rewrite source hashes, prepared ZIP hashes, toolchain records, or subsequent environment values, the resulting provenance is not trustworthy.

Required remediation:
1. Keep immutable source identity and workflow control values outside the untrusted build's writable scope.
2. Execute untrusted framework builds with least privilege, no repository write token, and no access to secrets.
3. Separate trusted orchestration/evidence collection from the untrusted build workspace.
4. Recompute and verify source/archive/APK hashes from trusted paths after build completion.
5. Record the actual invoked Gradle/toolchain version, not merely the system Gradle version.
6. Upload evidence only after validating the evidence directory contents.
7. Prove that a malicious fixture cannot alter the trusted evidence or workflow state.

The PR review also reported workflow robustness issues involving Gradle wrapper URL handling, missing Flutter wrapper properties, ZIP listing pipelines under `pipefail`, and wrapper bootstrap paths. Reconcile each finding against the current PR head; do not blindly reapply comments from older commits.

## 6. Exact-head CI evidence

**Status: PARTIAL — NOT ACCEPTED.**

Observed PR #127 Android Emulator run:
- Workflow run: `46992725235` (run #183).
- Exact Builder commit checked out: `c8e34940172d6bd956ed2ccd7662d069312fced9`.
- Seven Android-emulator evidence unit tests passed.
- SDK version validation failed before dependency installation, fixture build, APK validation, emulator creation, or runtime test.
- Expected Emulator: `37.2.13`; installed: `37.3.10`.
- Expected Platform Tools: `37.0.1`; installed: `37.0.3`.
- Final disposition: **FAIL** for the workflow; APK build and runtime acceptance are **NOT RUN**.

This is an SDK installation/version-drift failure, not evidence of an application build failure. Fix the SDK installation/pinning and re-run on the exact updated PR head. Do not weaken or silently rewrite the expected toolchain baseline to turn the check green.

## 7. Framework real-build regression

**Status: NOT ACCEPTED as a complete matrix.**

The roadmap names React Native, Expo, Flutter, Capacitor, Native Android, and web/PWA routes. Each framework requires its own immutable real source fixture and independent evidence:
- source commit and ZIP SHA-256;
- expected detector and strategy result;
- pinned framework/package-manager/toolchain versions;
- actual native build command and exit code;
- APK structure, package ID, version metadata, size, and SHA-256;
- provenance bound to the same source and workflow run;
- install/launch/runtime evidence where the framework milestone requires it.

A detector, template generator, workflow YAML, or successful generic sample build does not establish framework support. Maintain a per-framework status of PASS / FAIL / BLOCKED / NOT RUN.

## 8. Dependency and security monitoring

**Status: PARTIAL.**

CodeQL Advanced workflow is present. A pnpm lockfile and package metadata are present. However, the audited main tree did not contain Dependabot configuration or a dependency-review workflow.

Required additions/verification:
- Dependabot updates for pnpm/npm and GitHub Actions.
- Dependency Review on pull requests with an explicit severity policy.
- Scheduled vulnerability scanning and CodeQL.
- Lockfile integrity and frozen-lockfile CI.
- Controlled update grouping and focused PRs.
- Review action pinning and Node runtime compatibility.
- Documented triage and exception process; do not auto-merge security updates without passing checks.

## 9. Release management and versioning

**Status: MISSING / NOT ACCEPTED.**

No release policy, root changelog, or release workflow was found in the audited paths.

Required:
- Define SemVer policy and what constitutes breaking, feature, and patch changes.
- Maintain a human-readable changelog.
- Release only from a validated protected tag.
- Generate release notes from merged changes.
- Publish artifacts with source SHA, workflow run ID, toolchain, APK SHA-256, and provenance.
- Define signing policy; never publish private signing keys.
- Verify release artifacts and checksums before publication.
- Keep prerelease and stable release channels distinct.

## 10. Public documentation and contribution system

**Status: PARTIAL.**

README, CONTRIBUTING, SECURITY, architecture, roadmap, test matrix, and CODEOWNERS exist. Code of Conduct is missing. Add it, and ensure issue templates, pull-request template, support matrix, FAQ/troubleshooting, release notes, and security reporting instructions are consistent with the evidence-based support policy.

## 11. Repository hygiene PR safety

PR #125 is open and has review findings. In particular:
- Branch cleanup must skip branches backing open pull requests.
- Branch names must be safely URL-encoded before API deletion calls.
- Destructive cleanup must remain preview-only until the findings are fixed and the apply path is separately reviewed/tested.

Do not enable cleanup apply mode as part of this audit.

## 12. Phase gates and acceptance order

| Phase | Work | Exit criteria | Initial status |
|---|---|---|---|
| 1 | Repository audit | Gap register and scope baseline committed | IN PROGRESS |
| 2 | Security isolation + ZIP limits | Independent adversarial tests and trusted provenance boundary pass | BLOCKED |
| 3 | Exact-head CI | All required checks pass on one exact candidate SHA | BLOCKED |
| 4 | Framework regression | Each claimed-supported framework has real APK evidence | NOT RUN |
| 5 | Dependency/security monitoring | Scheduled scans and PR dependency gates active | PARTIAL |
| 6 | Release/versioning | SemVer, changelog, protected tag and verified release artifacts | NOT RUN |
| 7 | Public docs/contribution | Code of Conduct and contributor workflows complete | PARTIAL |
| 8 | Reproducibility/provenance | Trusted source/build/APK lineage and repeat-build comparison | BLOCKED |
| 9 | Final acceptance | All mandatory phase gates pass on accepted main/tag | NOT RUN |

## 13. Change-control rules

- Start from the latest validated `main` SHA for each phase.
- Use one focused branch and PR per phase or tightly coupled fix.
- Do not force-push, reset, clean, or rewrite shared branches.
- Do not merge a PR with unresolved security or correctness findings.
- Re-run checks after the last commit; stale CI on an earlier SHA does not count.
- Keep runtime status separate from build status.
- Preserve current architecture, package-manager lockfile, and declared toolchain baselines unless a reviewed ADR explicitly approves a change.
- Record every result with exact SHA, workflow run, job, artifact, and limitations.

## 14. Current conclusion

RZ Builder has a strong documentation and architecture foundation, but the available evidence does not justify a production-ready claim. The immediate engineering priority is the untrusted-build provenance boundary and bounded ZIP handling, followed by exact-head CI stabilization. Framework support and release claims must remain conservative until real artifact and runtime evidence exists.
