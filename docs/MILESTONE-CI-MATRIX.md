# Current Milestone CI and Evidence Matrix

**Last reconciled:** 2026-12-10  
**Live status authority:** Issue #129. This file is a dated evidence snapshot, not a substitute for the live SSOT.

## Evidence rules

- PASS applies only to the exact source SHA, workflow run, artifact, and scope shown.
- FAIL records a required check that ran and failed; it is not equivalent to a product failure if the cause is infrastructure or test setup.
- BLOCKED means a prerequisite or trustworthy evidence is missing.
- NOT RUN is not PASS.
- Artifact ZIP digest and APK byte SHA-256 are different values.
- CI build success does not prove Emulator or physical-device acceptance.

## Current workstreams

| Workstream | Current candidate | CI / artifact evidence | Acceptance status and next gate |
|---|---|---|---|
| Node 24 action migration | PR #124, current head 4740f6cfee1db418994f14c8f4e0ad4da09cc194 | New exact-head runs queued/in progress: M4 #48429697426, M5 #48429697435, M6 #48429697502, Emulator #48429697504, Community Chat #48429697525, Quality Gates #48429697481, CodeQL #48429697473. Earlier head 56c2df had all checks PASS except Emulator SDK mismatch; those APKs are historical only. | BLOCKED pending all new-head runs and fresh artifact/provenance inspection. PR #135 is merged as 03a25d50bb361da11187d5cd4a453ae009c4f91b. Do not close #106 until current #124 head is fully accepted. |
| M4 fixture APK | PR #124 previous head 56c2df (historical) | Run #48426462417; APK SHA-256 9f09caedabb6b75fa7538729b02fcfbd4434723b994dd7ced820cdcbf230db87; 1,183,910 bytes; package com.builder.m4vitepwafixture; provenance artifact #16342574941; APK artifact #16345640772 | Historical CI APK/provenance PASS only. Must regenerate against PR #124 current head 4740f6c. Runtime/device acceptance was NOT RUN. |
| M5 Flutter fixture APK | PR #124 previous head 56c2df (historical) | Run #48426462276; APK SHA-256 9c8a5b75a885972c474435a128dedbdd770cc8606760a824b96f9d1d407c39a6; 150,293,642 bytes; provenance and sidecar independently matched APK bytes; artifact #16344437400 | Historical CI APK/provenance PASS only. Must regenerate against PR #124 current head 4740f6c. M5 provenance did not include application ID; runtime/device acceptance was NOT RUN. |
| M6 canonical React Native APK | PR #124 previous head 56c2df (historical) | Run #48426462360; package com.builder.m6reactnative; APK SHA-256 bbcb618029494d87c683b214f27cc6fd562b67873bbb55dee9615235f82536eb; 109,260,475 bytes; artifact #16343319921; identity gate valid | Historical CI identity/provenance PASS only. Must regenerate against PR #124 current head 4740f6c. Device acceptance was NOT RUN; human source-diff review still required before device-test sharing. |
| M6 bare scaffold fixture | PR #124 previous head 56c2df (historical) | Same run #48426462360; package com.builderscaffold; APK SHA-256 ad9b6fb225458842237c9cee13bd76ed0970470615306209e4850a93bd043184; 110,564,557 bytes | Identity valid, but device-test eligible false because a behavior-change claim alone does not prove meaningful behavior. |
| Community Chat fixture | PR #124 previous head 56c2df (historical) | Run #48426462314; package com.communitychatdemo; APK SHA-256 6b3115d0705cc0ed604d6433ff20bbafee813dc75f153f6407295c4e8de1984d; 109,698,133 bytes; artifact #16344888474 | CI APK PASS. Workflow states device install/launch/interaction NOT RUN. Fixture is not the Builder product APK. |
| Nested app-root/workspace recovery | Original PR #105; current-main port PR #134, head 9d0e4d329eb3b8e8de5c8e7e5c7662fb2ed4d723 | Quality Gates #48428490290, CodeQL #48428490245, M4 #48428490349, M5 #48428490302, Community Chat retry #48428490418 PASS. M6 #48428490316 failed due Maven Central HTTP 429 for gson:2.9.1. Emulator #48428490199 failed on the old SDK revision gate before PR #135 merged. | BLOCKED. Sync the merged SDK workflow from main and retry the M6 Gradle build after registry cooldown. Keep #105 and stacked #107 open; do not retarget #107 until the accepted port is merged. |
| Emulator SDK drift fix | PR #135 merged to main as 03a25d50bb361da11187d5cd4a453ae009c4f91b | Exact-head CI: CodeQL #48428377407, Quality Gates #48428377474, M4 #48428377931, M5 #48428377757, M6 #48428377671, Emulator #48428377623 all PASS. Emulator artifact #16346656279, digest a42c120184bc1e7c5d5c22b5f8b2630d1cca7380f9bf88ab8ae25330bd11e630; APK package com.communitychatdemo, SHA-256 95c062afca1b3c8c5555dfef546c8c4fdccc510700d9b6672e91e521acd23cdd; 108,563,061 bytes; SDK emulator 37.3.10 / platform-tools 37.0.3. UI install/launch/chat-send/profile/crash tests PASS. | MERGED and verified. Fixture APK only; not the Builder product APK or physical-device acceptance. |
| Issue–PR governance / SSOT sync | PR #133, current head 4d84f8168b7cccae4436198c69c4f1db5bd56f87 | CodeQL #48429368538 and Quality Gates #48429368509 PASS; M4 #48429368516, M5 #48429368474, M6 #48429368470 in progress; latest governance run #48429377226 pending. | BLOCKED pending all exact-head CI and post-merge workflow_run event validation. Ruleset activation remains separate admin action. |
| Evidence matrix / quality-gate provenance | PR #137, previous head bfff103a7e3bf5ca5f00654b3a53b1aabef29cd9 | CodeQL #48428795860, Quality Gates #48428795898, M4 #48428795836, M5 #48428795746, M6 #48428795844 PASS. Provenance artifact #16344673147 (ZIP digest 97b6930cb23be0a124cff7d1b64f50946066cbc0d0762cbbc54659c3a126c69d) inspected: source SHA, workflow SHA, run ID/attempt, runner/toolchain, and input hashes recorded; job_status=success. | Previous exact-head CI/provenance PASS; this matrix refresh creates a new head and requires fresh Quality Gates/CodeQL evidence before final acceptance. |
| Release policy consolidation | PR #136, current head d55303300d62cc87fa09cf2b8fae4505740815b7 | Previous head M6 #48428690252 failed due Maven Central HTTP 429; new head reruns queued: release workflow #48429856174, M4 #48429856170, M5 #48429856418, M6 #48429856237, CodeQL #48429856252, Quality Gates #48429856171. | BLOCKED pending new-head CI and source-release policy check. |
| SAF WebView security | PR #82, stale-base Draft | PR body now explicitly links #129 and #59; static test exists but does not establish runtime bridge isolation or real SAF acceptance. | BLOCKED pending current-main revalidation, security review, and exact APK runtime/device tests. |
| Dependency security | PRs #95 and #132; #82 security workstream | PR bodies explicitly link #129 and #59. #132 covers only React/Vite template dependencies; root transitive Critical/High dependencies remain separate. #95 is stale-base. | BLOCKED pending current-main port, complete live Dependabot alert inventory, lockfile regeneration, compatibility tests, and OSV/Dependabot rescan. |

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
