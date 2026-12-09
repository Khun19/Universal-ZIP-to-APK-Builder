# Current Milestone CI and Evidence Matrix

**Last reconciled:** 2026-12-10  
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
| Node 24 action migration | PR #124, head 4740f6cfee1db418994f14c8f4e0ad4da09cc194 | CodeQL #48429697473 PASS; Quality Gates #48429697481 PASS; M4 #48429697426 PASS; M5 #48429697435 PASS; M6 #48429697502 PASS; Emulator #48429697504 PASS; Community Chat #48429697525 PASS. | READY FOR REVIEW. PR #106 closed as superseded after all 8 shared workflow files were confirmed present in #124 and the unique download-artifact@v8 reference was ported. PR #124 is 2 commits behind current main after #135/#136 merges; recheck mergeability/base alignment before merge. |
| M4 fixture APK | PR #124 head 4740f6... | Run #48429697426; package com.builder.m4vitepwafixture; 1,183,913 B; SHA-256 756cf3958e67d236eceae3eefa8e9d3f6d017ace487316f2a5c20fe476851f00; APK artifact #16347162548; provenance #16345773669. Downloaded APK bytes match provenance. | CI APK/provenance PASS. Runtime/device validation NOT RUN. |
| M5 Flutter fixture APK | PR #124 head 4740f6... | Run #48429697435; 150,293,642 B; SHA-256 301c61a7b268b16ff6c40cdaf8497090cf20281ba9127f22a4bd0c7d66eb97a9; artifact #16345183784. APK bytes, provenance JSON, and checksum sidecar match. | CI APK/provenance PASS. M5 provenance omits application ID; runtime/device validation NOT RUN. |
| M6 canonical React Native APK | PR #124 head 4740f6... | Run #48429697502; package com.builder.m6reactnative; 109,260,475 B; SHA-256 fea1739245428a52805835b513b22a59179d179465280ef5c430cc7684eb26ec; artifact #16344899161. APK bytes, SHA256SUMS, provenance, and identity report match. | CI identity/provenance PASS. Device acceptance NOT RUN; human source-diff review is required before sharing a device-test link. |
| M6 bare scaffold fixture | PR #124 head 4740f6... | Package com.builderscaffold; 110,564,557 B; SHA-256 871177b0a6245400006ed4ab86f66e9708edadcd512eb4b2691fe34d0ebae8fe; same artifact #16344899161. | Identity valid, but device_test_eligible=false because identity alone does not prove meaningful behavior. |
| Emulator fixture | PR #124 head 4740f6... | Run #48429697504; package com.communitychatdemo; 108,563,061 B; SHA-256 75a2cda4f722db61e8c6241f2e401214aa32f63f11fa0ab67c5ee373ced62ab0; artifact #16347557736; ZIP digest 4fd2e1f64d74615c20096c7606f926642193269345804ea329268438faec7cba. Full provenance inspected. | API35 x86_64 Emulator PASS: boot/install/launch, Communities, chat send, Profile, return navigation, crash validation; 72,415 logcat lines with no FATAL EXCEPTION/process death. Fixture only; not physical-device acceptance. |
| Community Chat build fixture | PR #124 head 4740f6... | Run #48429697525; package com.communitychatdemo; 109,698,133 B; SHA-256 111e903bcfb95d539550e61755c7f77b78f519acfce8e9e7e304da5aae5a7678; artifact #16345443491; ZIP digest a30511a39c369ef27328d919e36bd0dd8783bf7e397bb8eae52018e6113f6365. APK bytes match checksum sidecar and badging. | Build PASS. No dedicated provenance JSON; provenance is partial. |
| Emulator SDK drift fix | PR #135 merged to main as 03a25d50bb361da11187d5cd4a453ae009c4f91b | Exact-head CI: CodeQL #48428377407, Quality Gates #48428377474, M4 #48428377931, M5 #48428377757, M6 #48428377671, Emulator #48428377623 all PASS. Artifact #16346656279; fixture APK com.communitychatdemo, 108,563,061 B, SHA-256 95c062afca1b3c8c5555dfef546c8c4fdccc510700d9b6672e91e521acd23cdd. Provenance records emulator 37.3.10 and platform-tools 37.0.3. | MERGED and verified. Emulator UI interaction and crash tests PASS. Fixture only; no physical-device claim. |
| Nested app-root/workspace recovery | Original PR #105; current-main port PR #134, head 9d0e4d329eb3b8e8de5c8e7e5c7662fb2ed4d723 | Quality Gates #48428490290, CodeQL #48428490245, M4 #48428490349, M5 #48428490302, Community Chat retry #48428490418 PASS. M6 #48428490316 failed due Maven Central HTTP 429 for gson:2.9.1. Emulator #48428490199 failed on the old SDK gate before PR #135 merged. | BLOCKED. Sync the merged Android SDK workflow from current main into #134 and rerun exact-head CI; retry M6 after registry cooldown. Keep #105 open and #107 stacked until #134 is accepted and merged. |
| Issue–PR governance / SSOT sync | PR #133, head 4d84f8168b7cccae4436198c69c4f1db5bd56f87 | CodeQL #48429368538, Quality Gates #48429368509, M4 #48429368516, M5 #48429368474, M6 #48429368470 (attempt 2) PASS. M6 artifact #16348010762; canonical APK com.builder.m6reactnative SHA-256 21fb6805247efc4bcd71b4038b3b52bbe5cc3cb26039b5077770f1113b67e06c; identity/provenance match. | READY FOR REVIEW. PR lifecycle event tested; Issue #129/#59 bot comments update exact head, PR/Issue state, CI, blockers, and milestones. workflow_run completion sync requires post-merge validation. Ruleset activation is still separate admin work. |
| Release / deployment / package policy | PR #136 merged to main as f34a10de6af7e0e23359157354476d65092dd1f2 | Exact-head CI and read-only source-release policy validation PASS. Workflow validates exact SemVer tag, frozen install, typecheck, tests, build, source archive, SHA256SUMS, and provenance. | MERGED. PRs #92 and #93 closed as superseded. No public Release was published; publication remains a separate manual approval. |
| Evidence matrix / quality-gate provenance | PR #137, head d99c138b6deb4a2b5daddcbc856f38cbfa694a32 | CodeQL #48430035741, Quality Gates #48430035843, M4 #48430036472, M5 #48430036273, M6 #48430035826 PASS. Quality provenance artifact #16347507362, ZIP digest 369e7839726803684edca9f6bd0665b4650dca8374661bd2827e474babe62b59; M5 artifact #16346658518, ZIP digest 1a4434a3b18ab25f30792d58458c5d675678c72cb98bfc49919bc2b425bfb8d7. Provenance ties source/workflow SHA, run/attempt, job status, runner/toolchain, and package/lockfile hashes. | Exact-head CI and provenance inspected. Matrix refresh in this PR is a dated snapshot; final doc update requires a new Quality Gates/CodeQL run before merge. |
| SAF WebView / file bridge security | Original PR #82; current-main port PR #138, head 62e8538de1953e41c5aae0a39ccb2553d319689c | Quality Gates #48432036602 and CodeQL #48432036793 PASS; M4/M5/M6/Emulator/Community Chat were still running at last inspection. Source tests cover path sanitization, CSP, appassets URL allowlist, and WebView settings. | BLOCKED. Dedicated Android WebView runtime tests for hostile navigation/frames, SAF traversal, and read/write/delete isolation are still required. CSP still permits inline scripts for compatibility review. |
| Template dependency security | PR #132 | Prior exact-head CI 8/8 PASS; PR body links #129/#59. | BLOCKED pending dependency graph review and a full relevant alert rescan. This is not root lockfile remediation. |
| Root lockfile dependency security | PR #95, stale-base Draft | PR body links #129/#59; previous OSV scan found Critical/High transitive package findings. | BLOCKED pending current-main port, lockfile regeneration, compatibility tests, live Dependabot alert inventory, and OSV/Dependabot rescan. |
| Security alert inventory | Issue #129 / Issue #59 | Current connector has not exposed the Dependabot alerts endpoint; prior OSV package scan is not a live Dependabot alert inventory. | BLOCKED until current alert export/API inventory is available and every alert is mapped to a dependency path, fixed version, and owning PR. |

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
