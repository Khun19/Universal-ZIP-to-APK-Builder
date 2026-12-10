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

| Workstream | Candidate / evidence head | CI and artifact evidence | Status / next gate |
|---|---|---|---|
| Node 24 action migration | PR #124, `9c117d1af667f392b7a3729eb92c0add17795555` | 7/7 PASS. M4/M5/M6/Emulator/Community Chat APK hashes and provenance were byte-verified; six relevant logs showed no Node.js 20 deprecation warning. | Draft; M4 runtime and physical-device acceptance NOT_RUN; M6 bare scaffold not device-test eligible. Human review required. |
| Emulator SDK drift fix | PR #135 merged as `03a25d50bb361da11187d5cd4a453ae009c4f91b` | API35 x86_64 Emulator fixture PASS; Emulator 37.3.10 / Platform Tools 37.0.3 recorded. | Merged; fixture only, no physical-device claim. |
| Nested app-root/workspace recovery | PR #134; verified historical head `69564f61dc0a4eed1c4fd38bdde6bebff50da2af`; current candidate `5811ec0f2eb5b432539ab791d1fc5ba08c8b55a9` | Historical 7/7 PASS and Community Chat Emulator runtime PASS. New candidate adds real nested Expo ZIP extraction→project root selection→Builder APK build→API35 install/launch/process-alive evidence test, plus Gradle missing-POM/HTTP429 recovery and M5/M6 retry workflows. | New exact-head CI and nested Expo Emulator test pending. Do not carry prior-head PASS forward. PR #105/#107 remain unresolved until nested ZIP test PASS. |
| Issue–PR governance sync | PR #133, head `3d21deec240b3a826ff3f994589dbbe044e673e7` | Governance Sync PASS after exact-head polling and correctly reported BLOCKED (6/7); CodeQL, Quality Gates, M4, M5 PASS; M6 failed on Maven Central HTTP 429. Failed M6 job has been rerun. | Draft; verify M6 retry, then confirm Governance Sync reports 7/7 on the same head. Ruleset requirement remains disabled. |
| Release/deployment/package policy | PR #136 merged as `f34a10de6af7e0e23359157354476d65092dd1f2` | Exact-head CI and read-only release policy validation PASS. | Merged. #92/#93 superseded; public release remains separately approved. |
| Evidence matrix / provenance | PR #137 evidence head `04d47bcac24b23e63ddc52e366c4daaa2ade00ab` | 5/5 PASS. Quality provenance #16372721428 confirms exact source/base/run. M4 APK SHA-256 `d293c2303cd1ee501b977c4ec90a49d634198a88878d17a8b68f53e3f4a049e5`; M5 APK SHA-256 `c4d7bdfcf7983913f16d8a813b7b01e613030ef9b06383746c5cf2b5b948ed88`; M6 `com.builder.m6reactnative` APK SHA-256 `97343d6048175dc07826f48c5dfdf613e83fcf203af1798317b6fcd66c3cb92b`, identity valid; physical-device acceptance NOT_RUN. M6 retry attempt 2 PASS. | Evidence verified for `04d47bc...`. This matrix refresh creates a new branch head and requires a fresh exact-head run/provenance before merge. |
| Template dependency security | PR #132, current head `58c099242817cddefc002bc4ed32b1468e25f832` | Prior head full OSV scan #48487231303 found 32 affected package instances / 95 advisories: 4 Critical, 40 High, 31 Medium, 20 Low, across root and Community Chat example lockfiles. SARIF #16373208092 uploaded. New root/example patched-version overrides and dual-lockfile regeneration workflow added; full scan and lockfile regeneration pending. | Draft and BLOCKED. Major compatibility migrations remain: fast-xml-parser 4→5, glob 7→14, image-size 1→2, minimatch 10→11, zod 3→4. Zod 3 has no patched release for GHSA-mrhx-c7xc-m3w5. Do not close PR #95 or claim clean scan. |
| SAF WebView/file bridge security | PR #138, `62e8538de1953e41c5aae0a39ccb2553d319689c` | 7/7 CI PASS. Current tests are source-pattern checks only; no hostile Android WebView/SAF runtime execution. | Draft; blocked on hostile navigation/redirect, iframe/script, traversal, SAF read/write/delete isolation, revoked-grant runtime tests, and CSP `unsafe-inline` review. |
| Root lockfile dependency security | PR #95, stale-base Draft | Prior OSV findings overlap current #132 root/example lockfile findings. | Blocked pending current-main port, compatibility tests, current OSV scan and Dependabot inventory. |
| Security alert inventory | Issue #129 / #59 | OSV full scan now produces SARIF, but the connected GitHub tools do not expose a usable Dependabot alerts inventory endpoint. | Blocked until current Dependabot alert export/API inventory is available and every alert is mapped to dependency path, fixed version, and owning PR. |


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
