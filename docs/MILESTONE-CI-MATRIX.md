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
| Node 24 action migration | PR #124, head 56c2df619337a6ecf203e156ff33876ec01ec677 | CodeQL #48426462305 PASS; Quality Gates #48426462428 PASS; M4 #48426462417 PASS; M5 #48426462276 PASS; M6 #48426462360 PASS; Community Chat #48426462314 PASS; Emulator #48426462495 FAIL before APK build due SDK revision mismatch | BLOCKED. Fix SDK toolchain evidence policy in PR #135, rerun Emulator, inspect artifact. Do not close #106 until #124 is fully accepted. |
| M4 fixture APK | PR #124 exact head | Run #48426462417; APK SHA-256 9f09caedabb6b75fa7538729b02fcfbd4434723b994dd7ced820cdcbf230db87; 1,183,910 bytes; package com.builder.m4vitepwafixture; provenance artifact #16342574941; APK artifact #16345640772 | CI APK/provenance PASS. Runtime/device acceptance NOT RUN. |
| M5 Flutter fixture APK | PR #124 exact head | Run #48426462276; APK SHA-256 9c8a5b75a885972c474435a128dedbdd770cc8606760a824b96f9d1d407c39a6; 150,293,642 bytes; provenance and sidecar independently matched APK bytes; artifact #16344437400 | CI APK/provenance PASS. M5 provenance did not include application ID; runtime/device acceptance NOT RUN. |
| M6 canonical React Native APK | PR #124 exact head | Run #48426462360; package com.builder.m6reactnative; APK SHA-256 bbcb618029494d87c683b214f27cc6fd562b67873bbb55dee9615235f82536eb; 109,260,475 bytes; artifact #16343319921; identity gate valid | CI identity/provenance PASS. Device acceptance NOT RUN; human source-diff review still required before device-test sharing. |
| M6 bare scaffold fixture | PR #124 exact head | Same run #48426462360; package com.builderscaffold; APK SHA-256 ad9b6fb225458842237c9cee13bd76ed0970470615306209e4850a93bd043184; 110,564,557 bytes | Identity valid, but device-test eligible false because a behavior-change claim alone does not prove meaningful behavior. |
| Community Chat fixture | PR #124 exact head | Run #48426462314; package com.communitychatdemo; APK SHA-256 6b3115d0705cc0ed604d6433ff20bbafee813dc75f153f6407295c4e8de1984d; 109,698,133 bytes; artifact #16344888474 | CI APK PASS. Workflow states device install/launch/interaction NOT RUN. Fixture is not the Builder product APK. |
| Nested app-root/workspace recovery | Original PR #105; current-main port PR #134 | Port branch starts from main SHA 4a6c2eca93cfe3a4500104fc0b88febd7e565d4e. First exact-head run failed due missing helper/import after port; follow-up commits restore those references and require fresh CI. | BLOCKED pending latest-head CI. Keep #105 and stacked #107 open; do not retarget #107 until the accepted port is merged. |
| Emulator SDK drift fix | PR #135 | Root cause from #124 run #48426462495: runner had emulator 37.3.10 and platform-tools 37.0.3 while workflow expected 37.2.13 and 37.0.1. | BLOCKED pending exact-head retest and APK/provenance/runtime evidence. |
| Issue–PR governance / SSOT sync | PR #133 | Governance sync job #48427610783 PASS; other exact-head checks were still running or failed at last inspection. | BLOCKED pending full CI, event-behavior validation, and ruleset activation. |
| Release policy consolidation | PR #136 | Current-main policy and source-only candidate workflow drafted from #92/#93; exact-head CI pending. | BLOCKED pending CI and workflow review. |
| SAF WebView security | PR #82 | Prior validation does not establish runtime bridge isolation or real SAF acceptance. | BLOCKED pending security review and exact APK runtime/device tests. |
| Dependency security | PRs #95 and #132; #82 security workstream | #132 covers only React/Vite template dependencies; root transitive Critical/High dependencies remain separate. #95 is stale-base. | BLOCKED pending current-main port, complete live alert inventory, lockfile regeneration, compatibility tests, and rescan. |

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
