# Current Milestone CI and Evidence Matrix

**Last reconciled:** 2026-12-10  
**Current main SHA:** `f34a10de6af7e0e23359157354476d65092dd1f2`  
**Live status authority:** Issue #129. This is a dated evidence snapshot, not a substitute for the live SSOT.

## Evidence rules

- PASS applies only to the exact source SHA, workflow run, artifact, and scope shown.
- FAIL records a required check that ran and failed; infrastructure failure is still FAIL until a successful retry is recorded.
- BLOCKED means a prerequisite or trustworthy evidence is missing.
- NOT RUN is not PASS.
- Artifact ZIP digest and APK byte SHA-256 are different values.
- CI build success does not prove Emulator or physical-device acceptance.
- An artifact from an earlier PR head is historical evidence and must not be reused for a newer head.

## Current workstreams

| Workstream | Candidate / exact head | CI and artifact evidence | Status / next gate |
|---|---|---|---|
| Node 24 action migration | PR #124, `9c117d1af667f392b7a3729eb92c0add17795555` | 12 ahead / 0 behind current main `f34a10d...`; patch confined to nine workflow files/action references. Exact-head 7/7 PASS: CodeQL, Quality Gates, M4, M5, M6, Emulator, Community Chat. APK/provenance SHA checks were verified; relevant action logs had no Node.js 20 deprecation warning. | Draft; no merge. M4 runtime and physical-device acceptance NOT_RUN; M6 bare scaffold not device-test eligible. |
| Emulator SDK drift fix | PR #135 merged as `03a25d50bb361da11187d5cd4a453ae009c4f91b` | API35 x86_64 Emulator fixture PASS; resolved Emulator 37.3.10 / Platform Tools 37.0.3 recorded. | Merged; fixture only, no physical-device claim. |
| Nested app-root / ZIP / workspace recovery | PR #134, head `5811ec0f2eb5b432539ab791d1fc5ba08c8b55a9` | Exact-head 7/7 PASS. Dedicated nested Expo ZIP was safely extracted; selected app root `artifacts/focus-mode`, workspace root `.`; actual Builder built APK package `com.rzbuilder.fixture.focusmode`; API35 x86_64 Emulator installed/launched that APK and confirmed process alive. Archive SHA-256 `bcfa4999b91d63e735101f572d1af36e4fbd85a113ed8f31835664c9ceea521e`; APK SHA-256 `b1b5341283054706f358d65a978d0ac3f8f6a87e93376588bb4c072f9f3d2778`; artifact #16373734405. | Runtime gap closed for #134. Keep Draft pending review. PR #105/#107 not yet closed; wait for remaining governance/security gates. |
| Issue–PR governance sync | PR #133, head `d408f41b8872d0220ee1f2e5712ada7201600128` | Governance Sync waited on pending exact-head checks (initially missing CodeQL and pending Quality/M4/M5/M6); final log reports 7/7 successful/allowed, 0 pending, 0 missing, 0 failed. The sole blocker was Draft status. | Draft; polling loop validated. Ready-for-review guard now blocks if required checks remain pending/missing. Do not enable required ruleset check until default-branch rollout and merge-gate behavior are verified. |
| Release / deployment / package policy | PR #136 merged as `f34a10de6af7e0e23359157354476d65092dd1f2` | Exact-head CI and read-only release policy validation PASS. | Merged. PRs #92/#93 superseded; public release remains separately approved. |
| Evidence matrix / provenance | PR #137, current verified head `d79835d2496cac1e47d554d80b7999553fa9be37` | 5/5 exact-head PASS: M5 #48488224236, M6 #48488224319, CodeQL #48488224298, Quality Gates #48488224203, M4 #48488224219. Quality provenance #16372721428 confirms exact source/base/run. M4 APK SHA-256 `d293c2303cd1ee501b977c4ec90a49d634198a88878d17a8b68f53e3f4a049e5`; M5 APK SHA-256 `c4d7bdfcf7983913f16d8a813b7b01e613030ef9b06383746c5cf2b5b948ed88`; M6 package `com.builder.m6reactnative`, APK SHA-256 `97343d6048175dc07826f48c5dfdf613e83fcf203af1798317b6fcd66c3cb92b`, identity valid; physical-device acceptance NOT_RUN. | This matrix refresh creates a new head and requires fresh exact-head CI/provenance. Keep Draft. |
| Template dependency security | PR #132, current head `37a628c34e928c4bc817ef18c9fe62006fb5ec34` | Full OSV scan #48675199748 PASS; SARIF artifact #16468413105 inspected with 0 results. Root and standalone Community Chat lockfiles contain fast-xml-parser 5.12.1, glob 14.0.6, image-size 2.0.3, minimatch 11.0.10. Lockfile regeneration #48675199058 PASS. Unit-tested Gradle HTTP429/missing-POM recovery ported from #134. | Draft; M4/M5/M6/Emulator/Quality CI is still running on this exact head. M4 retry must pass; no full compatibility acceptance yet. |
| SAF WebView / file bridge security | PR #138, current head `7f661bb5fa58ca62bd0a55e46676809c6c0f0593` | CSP removes script-src `unsafe-inline`, adds `frame-ancestors 'none'`; SAF path validator rejects traversal, absolute and drive-letter paths. Added opt-in generated Android instrumentation for inline script, srcdoc frame, external navigation, file/content access, mixed content, and ungranted SAF operations. Emulator workflow now runs `connectedDebugAndroidTest` and gates final evidence on the security runtime step. | Draft; exact-head CI is running. No adversarial runtime PASS until instrumentation XML reports 1 test / 0 failures and provenance artifact is inspected. |
| Root lockfile dependency security | PR #95, stale-base Draft | Prior OSV findings overlap dependency changes in #132; current root/example OSV scan is clean at #132 head, but #95 itself remains stale. | Keep open until #132 is accepted and dependency fixes are verified on current main; then decide Superseded. |
| Security alert inventory | Issue #129 / #59 | OSV scanner now has zero findings at #132 head. Connected GitHub tools still do not expose a usable Dependabot alerts inventory endpoint. | OSV scan is clean for committed lockfiles; Dependabot alert inventory remains a separate pending evidence item. |


## Required evidence for a PASS

For code/workflow changes:
- Exact PR head SHA and base SHA.
- Typecheck, unit/regression tests, workspace build, CodeQL, and applicable framework workflows.
- Full failed-step logs and a documented root cause for every failure.
- Quality-gate provenance JSON with source SHA, workflow SHA, run ID/attempt, job status, runner/toolchain, and input hashes.

For APK candidates:
- APK package ID, size, byte SHA-256, manifest/structure validation.
- Provenance tying the APK to exact source SHA and workflow run.
- Artifact ID/name and artifact ZIP digest recorded separately.
- Emulator/device evidence tied to the same APK SHA when required.

## Reconciliation rules

1. Update this matrix only from exact-head evidence; never carry old run results forward after a commit.
2. Keep Issue #129 as the live status index and link each workstream to its Issue and PR.
3. Mark partial implementation as partial; do not auto-close parent Issues.
4. Rebase/port stale branches onto current main before review.
5. Merge stacked PRs only after their parent is accepted; retarget children and rerun checks after parent merge.
