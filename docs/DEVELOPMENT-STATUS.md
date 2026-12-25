# Development Status

**Snapshot date:** 2026-12-26  
**Candidate PR:** [#151 — M1 fail-closed upload admission](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/pull/151)  
**Candidate branch:** `security/m1-production-upload-fail-closed`  
**Candidate source commit at snapshot:** `fe55e485a76d7db704bfac3c448e5b9be2619d65`  
**Authority:** `ROADMAP.md` remains the only milestone-scope source of truth.

This is a dated evidence index, not a roadmap and not a declaration of production readiness. Re-check exact-head workflows and artifacts before reusing this snapshot.

**Evidence scope note:** the automated code-validation results below belong to parent candidate `fe55e485a76d7db704bfac3c448e5b9be2619d65`. Documentation-only follow-on commit `3890442a3be3e5c4403f1264bb2d94076173e139` changed the PR head; all required checks must be re-evaluated on that exact head. Parent-commit PASS results do not automatically transfer to a later commit.

## Current M1 candidate

| Area | Status | Evidence / limitation |
|---|---|---|
| Protective upload admission | IMPLEMENTED — NOT FULL SECURITY ACCEPTANCE | External HTTP ZIP upload is rejected before extraction unless the fixed, trusted sandbox supervisor passes its self-test. |
| Sandbox supervisor | NOT IMPLEMENTED | The required supervisor and OS isolation controls are not present/proven. Production external ZIP builds remain blocked. |
| Builder Quality Gates | PASS | Run [#51856697237](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/actions/runs/51856697237), exact head `fe55e485a76d7db704bfac3c448e5b9be2619d65). Typecheck, unit tests, and workspace build job succeeded. |
| CodeQL Advanced | PASS | Run [#51856697155](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/actions/runs/51856697155), exact head `fe55e485a76d7db704bfac3c448e5b9be2619d65`. |
| Project Management Control Center | PASS — workflow execution | Run [#51856697132](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/actions/runs/51856697132), exact head. This confirms the PR-triggered workflow succeeded; it does not independently prove every board field value. |
| M4 Vite PWA APK workflow | PASS | Run [#51856697148](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/actions/runs/51856697148), exact head. This is fixture-specific CI evidence, not M4 milestone acceptance by itself. |
| M5 Flutter build | IN PROGRESS at snapshot | Run [#51856697140](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/actions/runs/51856697140). |
| M6 Ubuntu build | IN PROGRESS at snapshot | Run [#51856697170](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/actions/runs/51856697170). |
| M6 Community Chat ZIP-to-APK | IN PROGRESS at snapshot | Run [#51856697212](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/actions/runs/51856697212). |
| Android Emulator Device Test | IN PROGRESS at snapshot | Run [#51856697131](https://github.com/Khun19/Universal-ZIP-to-APK-Builder/actions/runs/51856697131). Emulator evidence is not physical-phone evidence. |
| Independent code review | NOT VERIFIED | No independent review result for this exact candidate commit is recorded in this snapshot. |
| Physical Android device acceptance | NOT RUN | No physical-device install/launch/runtime evidence is recorded for this candidate. |
| User milestone decision | PENDING | PR remains Draft. Do not merge or advance to M2 without the required evidence and explicit user PASS. |

## Product architecture and documentation

- End-user target: standalone Android app; users should not need Termux, Root, SDKs, or command-line operations.
- Canonical APK build executor: GitHub Actions on Ubuntu.
- Primary local engineering environment: Termux for setup, development, diagnosis, and recovery; local APK builds remain exceptional.
- Approved artifact storage direction: Cloudflare R2. R2 stores artifacts; it is not a build executor.
- Approved secure orchestration direction: Cloudflare Workers may mediate validation, authorization, quotas, and GitHub Actions dispatch. Privileged credentials remain server-side.
- D1, Queues, FCM, Sentry, and backup integrations remain optional until separately justified.
- SD card is not mandatory; app-private storage is the default and SAF is the user file-access mechanism.

The README and architecture document describe the intended product and service boundaries. Documentation statements do not prove that those integrations or the standalone app are implemented.

## Documentation audit findings

1. The previous status file still described documentation PR #147 and its old source commit as the current snapshot. Replaced with this dated PR #151 candidate evidence index.
2. README described the project exclusively as a developer-focused build orchestrator and explicitly excluded a consumer app. Rewritten to state the approved standalone Android-app target while clearly marking production acceptance as incomplete.
3. Architecture did not record the approved Cloudflare R2 artifact-storage and Workers orchestration direction. Added these within Layer 3 without creating another product layer or changing GitHub Actions as the build executor.
4. Project-management evidence previously presented PR #144 and an older CI SHA as current. Replaced its active acceptance table with dated PR #151 evidence and explicit pending items.
5. Historical snapshots in `ROADMAP.md` remain historical; they must not be reused as current milestone evidence.
6. The generic hosted-backend wording in `AGENTS.md` and `ROADMAP.md` did not distinguish the approved Cloudflare R2/Workers service direction. Both are now explicitly scoped within Layer 3; optional Cloudflare services remain non-mandatory.

## Evidence rules

A status label is a summary, not proof. Evidence must identify the exact source SHA and workflow run. Build evidence must additionally identify the fixture, toolchain, APK size, package identity where available, APK SHA-256, and provenance. Runtime evidence must identify the exact APK hash and device context.

Use `docs/TEST-MATRIX.md` for acceptance requirements and `docs/EXPERIMENT-LOG.md` for experiment history. Do not infer production readiness from documentation, source inspection, typecheck, unit tests, or an unrelated successful workflow.
