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
| Node 24 action migration | PR #124, `9c117d1af667f392b7a3729eb92c0add17795555` | 7/7 PASS. M4/M5/M6/Emulator/Community Chat APK hashes and provenance were byte-verified; relevant job logs show no Node.js 20 deprecation warning. | Draft; M4 runtime and physical-device acceptance NOT_RUN; M6 bare scaffold not device-test eligible. Human review required. |
| Emulator SDK drift fix | PR #135 merged as `03a25d50bb361da11187d5cd4a453ae009c4f91b` | API35 x86_64 Emulator fixture PASS; Emulator 37.3.10 / Platform Tools 37.0.3 recorded. | Merged; fixture only, no physical-device claim. |
| Nested app-root/workspace recovery | PR #134, `69564f61dc0a4eed1c4fd38bdde6bebff50da2af` | 7/7 PASS. Emulator artifact #16362912740: API35 x86_64 runtime PASS; package `com.communitychatdemo`; APK SHA-256 `0a3a0f5181a1abcc66ab725995d8675b2468389e23e9c9eb6fc38b085a6e1c01`; source/head/run match. | Draft; unit tests cover nested Expo root/workspace selection, but Emulator exercised Community Chat ZIP—not nested Expo ZIP. Nested ZIP→APK→Emulator end-to-end NOT_RUN. |
| Issue–PR governance sync | PR #133, new head `be4e30756c61660b7b253ec26424e192e22645bc` | Prior head 6/6 PASS. Governance log showed only pull_request lifecycle evaluation (0/6 pending); no workflow_run completion event for this PR. Root cause: workflow_run workflow must already exist on default branch. New head adds exact-head polling for CodeQL, Quality Gates, M4, M5, M6. | Draft; new exact-head CI and polling behavior pending. Do not enable required ruleset check yet. |
| Release/deployment/package policy | PR #136 merged as `f34a10de6af7e0e23359157354476d65092dd1f2` | Exact-head CI and read-only release policy validation PASS. | Merged. #92/#93 superseded; public release remains separately approved. |
| Evidence matrix / provenance | PR #137, `416ed78bf85360668a0f85f48abaa08db931bd8e` | 5/5 PASS: CodeQL #48473886771, Quality Gates #48473886773, M4 #48473886721, M5 #48473886776, M6 #48473886844. Quality provenance #16365989588 confirms source/head, base, run, workflow SHA, Node 22.13.0, pnpm 11.23.0. M5 APK SHA-256 `4592692cad4c1a8fe2bc54aed79a2f344c6f8c52021b0f8c074dbe5835b41a2f`; M6 package `com.builder.m6reactnative`, APK SHA-256 `6c28a4bbc781b2a7ea27ef3c033fd9ead25a03865bb83128ae94a8ce9f06b149`; physical-device acceptance NOT_RUN. | Draft; this evidence matrix update requires a fresh exact-head CI/provenance run. Current logs show Node.js 20 deprecation warnings from v4 actions; PR #124 handles action migration. |
| Template dependency security | PR #132, `99bc5eee4cc91ae3d995ba17aaced04d4a7e3945` | 8/8 PASS after retries. Lockfile artifact #16363945909: exact source/branch, frozen install PASS, no lockfile diff; lockfile SHA-256 `9273d552433485228f4c24f13fbba5f65f92c661c85bc9f3c32c1fa01395721e`. M6 APK `com.builder.m6reactnative`, SHA-256 `bf9150c38a5404908576cf3a3820ff58e75eca5fb3addc32e2ef1be07d322748`, identity gate valid, physical-device NOT_RUN. Emulator API35 x86_64 runtime PASS; Community Chat APK SHA-256 `a80fc40e441585e62a05b37aa50d8565e80ea3446b304f4cf3efd1768cf809b4`. | Draft; lockfile workflow still emits Node.js 20 deprecation warnings from v4 actions. Port to Node24 actions and rerun. Current OSV/Dependabot alert inventory/rescan outstanding. |
| SAF WebView/file bridge security | PR #138, `62e8538de1953e41c5aae0a39ccb2553d319689c` | 7/7 CI PASS. `tests/saf-webview-security.test.ts` currently checks source patterns only; no hostile Android WebView/SAF runtime execution. | Draft; blocked on hostile navigation/redirect, iframe/script, traversal, SAF read/write/delete isolation, revoked-grant runtime tests, and CSP `unsafe-inline` review. |
| Root lockfile dependency security | PR #95, stale-base Draft | Prior OSV scan found Critical/High transitive findings; overlaps dependency changes in #132. | Blocked pending current-main port, lockfile regeneration, compatibility tests, Dependabot inventory, and fresh OSV/Dependabot scan. |
| Security alert inventory | Issue #129 / #59 | No usable Dependabot alerts endpoint is exposed by the connected GitHub tools; lockfile policy/frozen install is not an advisory rescan. | Blocked until current alert export/API inventory is available and each alert is mapped to dependency path, fixed version, and owning PR. |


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
