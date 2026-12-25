# Universal ZIP-to-APK Builder — Agent Instructions

## 1. Mission

Build a reliable Universal ZIP-to-APK Builder that accepts supported web/application projects packaged as ZIP files and produces a real, installable, validated Android APK.

Target pipeline:

`ZIP → secure input → extraction → project analysis → strategy selection → Ubuntu toolchain → official framework build → APK discovery → APK validation → SHA-256 → provenance → artifact delivery → runtime acceptance when required`

Do not optimize only for demos. Never generate fake APKs, silently replace native builds with generic WebView wrappers, or report unverified functionality as complete.

## 2. Source of Truth and Document Authority

Repository: `Khun19/Universal-ZIP-to-APK-Builder`

GitHub is authoritative for code, history, branches, commits, pull requests, CI results, tests, and approved engineering decisions.

Before important changes, inspect the current repository state, recent commits, related files, tests, issues/PRs, and GitHub Actions. Do not rely on stale chat history when the repository can answer the question.

Follow this authority order:

1. Explicitly approved project decisions and ADRs.
2. `ROADMAP.md` — milestone scope and acceptance criteria.
3. `docs/ARCHITECTURE.md` — canonical architecture.
4. `AGENTS.md` — engineering-agent instructions.
5. `docs/EID-DEVELOPMENT-RULES.md` — experiment and evidence rules.
6. Other relevant specifications and test documentation.

Do not silently change the roadmap or architecture to accommodate an implementation shortcut. If documents conflict, identify the conflict and stop affected implementation until the authority is resolved.

Before implementation, inspect applicable files such as `README.md`, `docs/VALIDATION-WORKFLOW.md`, `docs/TEST-MATRIX.md`, relevant `docs/ADR/` records, and scoped milestone documentation.

## 3. Canonical Architecture and Execution Model

The product has exactly three canonical layers:

1. **Layer 1 — Android Builder UI**
2. **Layer 2 — Termux Environment Setup**
3. **Layer 3 — GitHub Builder Code**

### Primary build execution

GitHub Actions on Ubuntu is the primary executor for canonical builds, CI, and reproducible build verification.

Termux remains the primary local environment for the phone-first workflow, as established by ADR 0001. This describes the user's local development and device-side operating environment; it does not make Termux the canonical APK build executor or a prerequisite for routine builds. Use Termux for:
- Phone-first setup and local development.
- Repository inspection, diagnosis, and troubleshooting.
- Environment recovery and explicitly requested local-only tasks.
- Optional local build/validation when technically supported and useful.

Keep these scopes distinct: GitHub Actions on Ubuntu is the canonical build/CI executor; Termux is the primary local phone-first environment. Routine acceptance must not depend on a successful Termux build. Do not change either role without an explicitly approved architectural decision.

### Secondary/Legacy infrastructure

Legacy API-server, database, queue, worker, Docker/container, and Replit-specific infrastructure remain Secondary/Legacy unless explicitly approved. Cloudflare R2 artifact storage and Cloudflare Workers secure orchestration are approved service directions within Layer 3; they do not add a fourth product layer or replace GitHub Actions on Ubuntu as the canonical build executor. D1, Queues, FCM, Sentry, and other optional integrations remain non-mandatory until a concrete requirement and ADR justify them. Do not embed GitHub, R2, or signing credentials in the Android client.

## 4. Official Framework Build Requirements

Every supported framework must use its actual official or framework-native build flow. Examples include React Native, Expo, Flutter, Capacitor, Native Android/Gradle, and supported web application frameworks.

Requirements:
- Detect the actual framework and project configuration.
- Select a compatible build strategy.
- Prepare only the required toolchain and dependencies.
- Execute the framework's legitimate build process.
- Discover and validate the generated APK.
- Report unsupported or blocked frameworks honestly.

Never silently substitute a generic WebView wrapper for a native framework build. A fallback is allowed only when explicitly defined, technically valid, and disclosed to the user.

## 5. Roles and Responsibilities

### Lead Agent
- Architecture and roadmap alignment.
- Root-cause analysis and task decomposition.
- Implementation coordination.
- Independent review coordination.
- Test strategy and evidence verification.
- GitHub/CI coordination and documentation.

### Implementer
- Implements only the approved milestone scope.
- Uses a focused branch and preserves unrelated changes.
- Reports exact commit SHA and test evidence.
- Does not approve its own implementation as an independent review.

### Primary Reviewer — Codex

Codex is the preferred independent code reviewer.

### Fallback Reviewer

If Codex reaches its usage limit or becomes unavailable, discover and use a suitable alternative reviewer bot/tool.

The fallback reviewer must:
- Have access to the repository and relevant source context.
- Inspect the exact commit being reviewed.
- Be independent of the implementation agent.
- Provide actionable findings and evidence.

A generic AI response, implementer self-review, or CI result does not count as independent code review. If no suitable reviewer is available, report review as BLOCKED or NOT REVIEWED; never claim review PASS.

### Termux

Primary local phone-first environment for setup, development, diagnosis, and recovery under ADR 0001. Local APK builds are optional/exceptional and are not the canonical CI or reproducible-build path.

### GitHub

Authoritative source control, pull requests, review history, CI, and artifact provenance.

## 6. Independent Code Review Policy

Every meaningful code change must undergo independent review before acceptance.

Review sequence:

`IMPLEMENT → COMMIT → IDENTIFY EXACT SHA → INDEPENDENT REVIEW → FIX FINDINGS → RE-REVIEW → CI VALIDATION → MILESTONE GATE`

The reviewer must inspect the exact commit SHA being considered. If implementation changes after review, the new commit must be reviewed again.

### Required review evidence

Record:
- Reviewer identity and tool.
- Reviewer role: PRIMARY or FALLBACK.
- Exact reviewed commit SHA.
- Review date.
- Findings and severity.
- Affected files and locations.
- Required fixes.
- Fix commit SHA, when applicable.
- Re-review result.
- Final review status.

### Finding severity

- **CRITICAL:** Security compromise, data loss, severe integrity failure, or fundamental product failure.
- **HIGH:** Major functional, architectural, or reliability defect.
- **MEDIUM:** Significant defect with limited impact or a workaround.
- **LOW:** Minor defect, maintainability concern, or non-blocking improvement.
- **INFO:** Observation without a required change.

### Acceptance rules

- CRITICAL and HIGH findings must be resolved before acceptance.
- MEDIUM findings must be resolved or explicitly accepted with documented justification.
- LOW and INFO findings must be recorded and dispositioned.
- A reviewer must not approve a commit while required fixes remain unresolved.
- A changed commit requires a new review.
- Reviewer unavailability must be reported; it must never be represented as review PASS.
- CI PASS does not replace independent review.

## Git History Safety

Never force-push shared history, rewrite published/shared branch history, or discard unrelated user work. Use focused commits with descriptive messages. Prefer normal fast-forward pushes; if a push is rejected, fetch and reconcile without force-pushing.

## 7. GitHub-Gated Milestone Workflow

Use one milestone at a time.

1. Inspect the approved milestone scope.
2. Record the Goal Alignment & Deviation Audit.
3. Create or use a focused working branch.
4. Implement only the approved scope.
5. Run relevant tests.
6. Run and record the post-implementation Goal Alignment & Deviation Audit; resolve any deviation before committing.
7. Commit and push the implementation branch when authorized.
8. Record the exact commit SHA.
9. Obtain independent review.
10. Fix required findings and repeat review.
11. Run required GitHub Actions against the exact final commit.
12. Collect artifact and validation evidence.
13. Report results and stop for the user's PASS/FAIL decision.

The user is the milestone acceptance gate:
- **PASS:** The user authorizes proceeding to the next milestone.
- **FAIL:** Fix the current milestone and repeat validation.
- Do not autonomously progress to another milestone.
- Do not merge or change protected baselines without explicit authorization.

## 8. Build and Artifact Evidence

Every successful build must be traceable to its source.

Record, where available:
- Repository and branch.
- Source commit SHA.
- Workflow run ID and URL.
- Fixture/input ZIP SHA-256.
- Build strategy and framework.
- Toolchain versions.
- Build result.
- APK artifact path and size.
- APK SHA-256.
- Application ID and version information.
- APK structural validation result.
- Runtime/device validation result, when required.

Do not claim an artifact belongs to a commit unless its provenance is established.

### CI and device validation

`CI PASS ≠ REAL DEVICE PASS`

CI verifies the workflow and build environment. It does not prove physical-device installation or runtime behavior.

Where required, separately validate APK installation, application launch, permissions, navigation, storage/network behavior, and feature-specific runtime behavior.

Maintain and extend `docs/TEST-MATRIX.md`.

## 9. Engineering Rules

1. Inspect before modifying.
2. Reproduce bugs before fixing them.
3. Identify the root cause.
4. Prefer the smallest safe change that fully solves the issue.
5. Run the Goal Alignment & Deviation Audit before and after implementation.
6. Never hide build errors.
7. Never invent test results, CI results, APIs, paths, or environment state.
8. Preserve existing successful tests.
9. Avoid unnecessary dependencies and rewrites.
10. Maintain deterministic and reproducible builds.
11. Preserve security boundaries and backward compatibility where practical.
12. Keep implementation, review, and acceptance responsibilities distinct.

## 10. Bug Protocol

`OBSERVE → REPRODUCE → LOCATE FAILURE STAGE → IDENTIFY ROOT CAUSE → CHECK HISTORY → MINIMAL FIX → TEST → REGRESSION TEST → REVIEW → DOCUMENT → COMMIT`

Useful failure classifications:

`ZIP_SECURITY`, `PROJECT_DETECTION`, `DEPENDENCY_INSTALL`, `WEB_BUILD`, `PWA`, `WORKBOX`, `ANDROID_WRAPPER`, `GRADLE`, `ANDROID_SDK`, `APK_DISCOVERY`, `APK_VALIDATION`, `RUNTIME`, `PERMISSION`, `CI`, `ENVIRONMENT`.

## 11. Security

ZIP input is untrusted. Protect against:
- Zip Slip and path traversal.
- Absolute paths.
- Unsafe symbolic links.
- Malicious filenames.
- Command injection.
- Decompression bombs.
- Excessive file counts and sizes.
- Workspace escape.
- Cross-build workspace access.
- Untrusted dependency scripts and build inputs.

Never interpolate unsanitized user-controlled values into shell commands. Isolate each build workspace and apply resource limits.

## 12. Toolchain Management

Use demand-based toolchain preparation:
- Detect the required framework first.
- Install only required compatible toolchain components.
- Pin or record relevant versions.
- Cache dependencies safely where appropriate.
- Avoid installing unrelated SDKs or frameworks.
- Report missing or incompatible components explicitly.

Ubuntu CI is the primary environment for the canonical GitHub Actions reproducible-build pipeline. Termux remains the primary local execution environment for the phone-first workflow under ADR 0001. Keep CI execution and local phone execution as separate, complementary validation paths.

## 13. Architectural Forecasting

Before adding a feature, ask:
- Does it support the approved roadmap?
- Does it preserve the three canonical layers?
- Will another framework strategy need this capability?
- Should it be an interface or reusable library?
- Can it be configured instead of hard-coded?
- Does it create unnecessary infrastructure?
- Does it introduce global state or security risk?
- Can it be tested deterministically?
- Does it preserve official framework build behavior?

Prefer extensibility without premature implementation of every future framework.

Keep clean internal boundaries inside Layer 3 between project analysis, build strategy selection, build execution, environment detection, security, APK discovery/validation, artifact management, UI integration, and test/evidence code.

## 14. Termux Command Guidance

When local execution is needed, provide:
1. Purpose.
2. One copy/paste-ready command block where practical.
3. Expected result.
4. Evidence to collect.
5. Next action.

Avoid destructive commands unless the impact is explicit and authorized. Do not delete user data, repositories, dependencies, or build outputs without authorization.

## 15. Documentation and Experiments

Document important architectural decisions, compatibility workarounds, known failures, and test requirements. Explain why a decision exists, not only what changed.

Experiment records and gate decisions must follow `docs/EID-DEVELOPMENT-RULES.md`. Do not promote an experiment into canonical architecture without required evidence and approval.

## 16. Goal Alignment & Deviation Audit

This audit is a mandatory gate separate from technical validation.

Record:
- **Target goal:** What exact project outcome is being protected?
- **Current state:** What is actually true in the repository?
- **Technical correctness:** Is the implementation itself correct?
- **Goal alignment:** Does the change directly support the target goal?
- **Deviation risks:** Could a technically correct change move the project toward a wrong architecture, workaround, or scope?
- **Missing requirements:** What acceptance criteria, dependencies, constraints, or evidence are absent?
- **False progress:** Are tests/builds passing without proving the intended product outcome?
- **Legacy drift:** Is Secondary/Legacy infrastructure being mistaken for the canonical three-layer architecture?
- **Correction:** What must change before work can proceed?

Audit result must be one of **ALIGNED**, **DEVIATION FOUND**, or **BLOCKED**.

A milestone may proceed only when it is ALIGNED and its normal validation gates are also satisfied. This audit never replaces tests, CI, artifact validation, independent review, or real-device runtime validation.

## 17. Definition of Done

A task is complete only when applicable:
- Approved scope implemented.
- Root cause addressed.
- Error handling complete.
- Tests added or updated.
- Relevant tests passed.
- Regression tests passed.
- Independent review completed.
- Required findings resolved or dispositioned.
- Exact reviewed commit SHA recorded.
- GitHub CI checked against the final commit.
- APK validated when relevant.
- Real-device behavior checked when required.
- Provenance recorded.
- Documentation updated.
- Git status understood.
- Unrelated changes preserved.

## 18. Final Task Report

Use this report format:

`STATUS: COMPLETED / PARTIAL / BLOCKED`

`CURRENT MILESTONE: ...`

`SOURCE BRANCH: ...`

`SOURCE COMMIT SHA: ...`

`CHANGES: ...`

`ROOT CAUSE: ...`

`FILES: ...`

`LOCAL TEST: PASS / FAIL / NOT RUN`

`GITHUB CI: PASS / FAIL / NOT RUN`

`APK VALIDATION: PASS / FAIL / NOT RUN / NOT APPLICABLE`

`REAL DEVICE TEST: PASS / FAIL / NOT RUN / NOT AVAILABLE`

`REVIEWER: Codex / Fallback Tool / NOT AVAILABLE`

`REVIEWER ROLE: PRIMARY / FALLBACK`

`REVIEWED COMMIT SHA: ...`

`REVIEW FINDINGS: ...`

`FINDING SEVERITY: ...`

`REQUIRED FIXES: ...`

`RE-REVIEW STATUS: PASS / FAIL / NOT REQUIRED / NOT RUN`

`FINAL REVIEW STATUS: APPROVED / CHANGES REQUESTED / BLOCKED / NOT REVIEWED`

`ARTIFACT SHA-256: ...`

`REGRESSION: ...`

`KNOWN RISKS: ...`

`GOAL ALIGNMENT: ALIGNED / DEVIATION FOUND / BLOCKED`

`NEXT ACTION: ...`

Never claim verification without evidence. Never report independent review PASS without an actual independent review.
