# Universal ZIP-to-APK Builder — Architecture

## 1. Purpose

RZ Builder is intended to be a standalone, phone-friendly Android application for ordinary Android users. Its end-user flow is: select a project ZIP → validate and analyze it → request a real build → track truthful status/logs → download a verified APK → install or share it. End users must not need Termux, Root, an Android SDK, or a command line.

The build platform behind the app is GitHub Actions on Ubuntu. It accepts only supported project types, invokes their real Android build flows, validates the resulting APK, and records provenance. The repository currently contains implementation code, CI workflows, and a UI source/prototype; this document does not claim that the standalone Android product is already production-accepted. Real-device acceptance remains a separate gate when required.

### Canonical three-layer product architecture

The product has exactly three canonical development layers:

1. **Layer 1 — Android Builder UI**
2. **Layer 2 — Termux Environment Setup**
3. **Layer 3 — GitHub Builder Code**

These layers define the product architecture, not execution priority. GitHub Actions on Ubuntu is the canonical APK build/CI executor. Termux is the primary local phone-first environment under ADR 0001 for setup, source inspection, local development, diagnosis, recovery, and explicitly required local-only tasks. A primary local environment does not imply that Termux is the canonical APK build executor or a routine build prerequisite. Do not expand the layers by treating legacy server, database, queue, worker, Docker/container, hosted-backend, or Replit infrastructure as additional product layers.

### Secondary / Legacy boundary

The following may exist for compatibility, history, CI, or cleanup, but are **not part of the canonical product architecture**:

- `artifacts/api-server/`
- `lib/db/`
- `lib/build-queue/`
- `worker/`
- `docker/` and container-specific Android builder infrastructure
- Replit-specific files/infrastructure
- other explicitly retired or legacy deployment components

New development must not depend on these components as required product architecture unless a new ADR explicitly changes this decision.

### Approved artifact-storage and orchestration services

Cloudflare services support Layer 3; they do not create a fourth product layer and do not replace the canonical Ubuntu build executor.

- **Cloudflare R2 — approved artifact storage/distribution:** store completed APKs and related build artifacts. R2 is object storage only; it does not run Gradle, Flutter, React Native, or other build commands.
- **Cloudflare Workers — approved secure orchestration direction:** when implemented, provide a server-side API/control plane for upload admission, authorization, quota enforcement, job coordination, and secure GitHub Actions dispatch. Workers must not execute untrusted project build commands directly.
- **Credential boundary:** GitHub tokens, R2 credentials, signing keys, and other privileged secrets remain in server-side secrets/configuration. Never package them in the Android APK, ZIP input, logs, or public artifacts.
- **Optional services:** D1, Queues, FCM, Sentry, and external backup providers are not mandatory by default. Add them only when a concrete requirement, threat model, and ADR justify them.

The canonical execution sequence remains:

`Android App → secure orchestration → GitHub Actions / Ubuntu build executor → APK validation + provenance → R2 artifact storage/delivery → Android device`

A service integration is not considered implemented merely because its name appears in documentation. Each integration requires code, access-control tests, failure handling, and exact-environment evidence.

Canonical lifecycle:

`Secure Input → Detect → Evidence/Confidence → Strategy → Environment → Build → APK Discovery → APK Validation → Hash → Delivery → Runtime Validation when required`

The master milestone contract is defined only in `/ROADMAP.md`.

## 2. Goal Alignment & Deviation Boundary

Architecture changes must pass a Goal Alignment & Deviation Audit before they are treated as part of the canonical design.

The audit must verify:

- the change supports the current Product Goal and milestone scope;
- the change remains inside the three canonical layers;
- a technically correct implementation does not introduce a wrong architectural direction;
- missing requirements, dependencies, constraints, or acceptance criteria are identified;
- false progress and scope drift are not mistaken for product progress;
- Secondary/Legacy infrastructure is not silently promoted into the main architecture.

An architecture change that creates material deviation requires correction or an explicit ADR before it can become canonical.

## 3. Approved Official Flow Adapter Principle

Frameworks with an established official/native Android build flow use an **Official Flow Adapter**.

`Official Framework Flow → GitHub Actions Ubuntu Environment → Real Native Build → Validated APK + SHA-256 → Artifact Delivery → Install/Launch → Runtime Validation`

The canonical adapter target is a reproducible Ubuntu GitHub Actions runner with explicit toolchain versions. Termux remains the primary local phone-first environment, but local framework builds are exceptional and must preserve native build semantics; they do not replace canonical CI artifacts. Never use a mock compiler, fake APK, unrelated wrapper, or silent fallback.

Initial priority:

- React Native
- Expo
- Flutter
- Capacitor
- Native Android

A framework is not considered supported merely because a detector recognizes it. Support requires a deterministic strategy, real fixture, real build, APK validation, and the runtime evidence required by its milestone.

## 4. Repository Boundaries

### Layer 1 — Android Builder UI

`artifacts/zip-to-apk-builder` is the primary user-facing React/Vite UI source/prototype. UI state must come from real Builder state; demo fixtures must never establish build evidence.

### Layer 2 — Termux Environment Setup

Termux setup and diagnostic tooling prepares/detects the primary phone-local environment for source inspection, local development, diagnosis, recovery, and explicitly required local-only tasks. Routine canonical APK builds use GitHub Actions Ubuntu and should not require a full local Android SDK. Any local APK build must be labelled and evidenced separately.

### Layer 3 — GitHub Builder Code

Canonical implementation and development code lives in the repository's Builder code, tests, scripts, and documentation. Within this layer:

#### `lib/security`

Untrusted ZIP handling, safe extraction, path/symlink checks, limits, hashing, and APK validation.

#### `lib/analyzer`

Evidence-based project detection, confidence/ambiguity handling, nested-root detection, and strategy selection inputs.

#### `lib/build-engine`

Shared process execution, workspace isolation, time/resource limits, environment handling, artifact discovery, and common build lifecycle.

#### Official Flow Adapter layer

Framework-specific orchestration belongs here or in the strategy registry. An adapter invokes the framework's real tooling rather than reimplementing it.

Conceptually:

```text
Strategy Registry
      |
      +--> Native Android → native Gradle flow
      +--> React Native  → official RN Android flow
      +--> Expo          → official Expo prebuild/native flow
      +--> Flutter       → official Flutter toolchain
      +--> Capacitor     → official Capacitor sync/native flow
      +--> Web           → approved Web-to-APK strategy
```

#### `tests`

Unit, integration, fixture, compatibility, security, and acceptance tests.

#### `scripts` and `docs`

Repository-supported setup/diagnostic tooling and the project documentation source of truth.

### Secondary / Legacy components

These are deliberately outside the three-layer architecture:

- `artifacts/api-server`
- `lib/db`
- `lib/build-queue`
- `worker`
- `docker/android-builder` and related container infrastructure
- Replit-specific infrastructure

They must not be introduced into new product flows merely because they already exist. If a future requirement genuinely needs one, record an ADR and explicitly update the canonical architecture before treating it as a product dependency.

## 5. Build Contract

Every strategy must expose the same high-level contract:

1. Validate input.
2. Detect and record evidence.
3. Select an explicit strategy.
4. Validate/prepare the required environment.
5. Execute the real build flow.
6. Locate the APK deterministically.
7. Validate the APK.
8. Calculate SHA-256.
9. Deliver the artifact.
10. Perform install/launch/runtime validation when the milestone requires it.

A successful process exit code alone is never enough to claim runtime success.

## 6. Status Semantics

`PASS` — every mandatory criterion has evidence and passed.

`FAIL` — a mandatory criterion failed.

`BLOCKED` — an external prerequisite such as a required device/toolchain is unavailable.

`NOT RUN` — verification has not been executed.

**BLOCKED is never PASS.**

CI success, source inspection, APK creation, or compile-only success must not be promoted to a runtime PASS.

## 7. Build Isolation

Every build must have:

- unique job/workspace identity;
- controlled input/output directories;
- bounded resource and timeout policy;
- captured stdout/stderr;
- child-process cleanup;
- artifact path tracking;
- cleanup after completion/failure.

One build must not modify another build's workspace.

## 8. Environment Boundary

Do not hard-code SDK, Java, Node, package-manager, NDK, or build-tool paths.

Environment detection reports tool availability and versions.

The orchestration model separates local-environment priority from canonical build-execution priority:

1. **Canonical APK build/CI executor:** GitHub Actions on Ubuntu, tied to the exact source commit and workflow run.
2. **Primary local phone-first environment:** Termux, for setup, source inspection, local development, diagnosis, recovery, and explicitly required local-only checks.
3. **Legacy/exceptional:** other environments only when a documented requirement and ADR justify them.

Environment-specific adaptations belong at the environment boundary. CI artifact, local build, and real-device runtime evidence must remain distinct.

## 9. Web and Hybrid Strategies

Web/PWA projects may use the approved Web-to-APK strategy when their output is suitable for offline Android packaging.

Capacitor/Ionic/Cordova projects retain their native Android semantics and use their real sync/build flows.

A generic WebView wrapper must not silently replace a detected native framework strategy.

## 10. Security Boundary

ZIP content is untrusted.

Required protections include:

- absolute-path rejection;
- traversal rejection;
- Windows drive-path rejection;
- unsafe/NUL path handling;
- symlink escape protection;
- file-count limits;
- uncompressed-size limits;
- compression-ratio controls;
- safe workspace resolution;
- shell/argument safety.

User-controlled filenames must never become shell syntax.

## 11. Artifact Boundary

An APK is successful only after the required validation stage.

Artifact evidence should include where available:

- build ID;
- filename;
- byte size;
- artifact path;
- SHA-256;
- package/application ID;
- validation status;
- runtime result when required.

Invalid or missing APKs must never be reported as SUCCESS.

## 12. Frontend Boundary

The UI should display:

- selected/detected project type;
- compatibility evidence;
- real build phase;
- meaningful logs;
- failure reason;
- artifact metadata;
- download/open/share state.

Do not fabricate percentage progress.

Demo fixtures or local UI mock data, if retained for development, must remain clearly separated from real build state and must never establish build evidence.

## 13. Testing Model

Testing has multiple levels:

1. Unit tests for security, analysis, strategy selection, validation, and utilities.
2. Integration tests for build orchestration.
3. Real fixture tests for each supported project type.
4. CI/reproducibility tests.
5. Termux execution tests.
6. Real-device install/launch/runtime tests for runtime-sensitive milestones.

The test matrix and validation workflow define the evidence required for milestone gates.

## 14. Extension Rules

Adding a framework requires:

- detector evidence;
- explicit strategy/Official Flow Adapter;
- deterministic unsupported diagnostics where necessary;
- real fixture;
- real build command/result;
- validated APK;
- runtime acceptance evidence where applicable.

Do not claim universal support from a detector alone.

## 15. Anti-Patterns

Avoid:

- fake/mock APKs;
- fake build logs or progress;
- compile-only runtime claims;
- silent strategy fallback;
- generic WebView replacement for native frameworks;
- hard-coded environment paths;
- global mutable build state;
- framework-specific hacks in shared security code;
- modifying user source unnecessarily;
- duplicate parallel pipelines without an explicit ADR.

## 16. Source of Truth

- `/ROADMAP.md` — milestone scope and gates.
- `docs/ARCHITECTURE.md` — this architecture.
- `docs/TEST-MATRIX.md` — test/evidence requirements.
- `docs/VALIDATION-WORKFLOW.md` — canonical Ubuntu build, primary local Termux environment, artifact provenance, and real-device validation procedure.
- `docs/ADR/` — long-term architectural decisions.

Do not create a second roadmap or a second architecture document with competing rules.
