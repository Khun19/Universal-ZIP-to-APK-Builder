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

| Historical PR #124 head `4740f6c...` | Previous artifact/provenance hashes were verified for the old head. | Historical only after PR #124 current-main reconciliation; new exact-head APK/provenance pending. |
| Historical PR #124 head `4740f6c...` | Previous M5 APK/provenance were verified for the old head. | Historical only after PR #124 current-main reconciliation; new exact-head APK/provenance pending. |
| Historical PR #124 head `4740f6c...` | Previous M6 identity/provenance were verified for the old head. | Historical only after PR #124 current-main reconciliation; new exact-head APK/provenance pending. |
| Historical PR #124 head `4740f6c...` | Previous bare-scaffold identity report was valid but `device_test_eligible=false`. | Historical only after PR #124 current-main reconciliation; new exact-head evidence pending. |
| Historical PR #124 head `4740f6c...` | Prior API35 x86_64 Community Chat fixture passed; artifact #16347557736. | Historical only after PR #124 current-main reconciliation; new exact-head Emulator evidence pending. |
| Historical PR #124 head `4740f6c...` | Prior Community Chat build fixture succeeded; provenance was partial. | Historical only after PR #124 current-main reconciliation; new exact-head evidence pending. |
| Emulator SDK drift fix | PR #135 merged to main as 03a25d50bb361da11187d5cd4a453ae009c4f91b | Exact-head CI: CodeQL #48428377407, Quality Gates #48428377474, M4 #48428377931, M5 #48428377757, M6 #48428377671, Emulator #48428377623 all PASS. Artifact #16346656279; fixture APK com.communitychatdemo, 108,563,061 B, SHA-256 95c062afca1b3c8c5555dfef546c8c4fdccc510700d9b6672e91e521acd23cdd. Provenance records emulator 37.3.10 and platform-tools 37.0.3. | MERGED and verified. Emulator UI interaction and crash tests PASS. Fixture only; no physical-device claim. |
| Original PR #105; current-main port PR #134, reconciled head `69564f61dc0a4eed1c4fd38bdde6bebff50da2af` | Prior head `1dc91a2...` had 7/7 PASS; M5 APK SHA `57e8483c...0c2891`, M6 canonical SHA `690e36b...11c5fc3`, Emulator Community Chat fixture SHA `c5d4de1...45a2e7c`, artifact #16361623948. These are historical after merge commit. | New exact-head CI pending. Nested Expo monorepo resolver/workspace tests exist, but end-to-end nested ZIP→APK→Emulator runtime test is NOT RUN. Branch is now 14 ahead / 0 behind current main. Keep Draft until exact-head CI and dedicated nested ZIP runtime test. |
| PR #133, reconciled head `27b305d9373f3dcab1627a352bd12a18c6e61519` | Prior head `ff545e8...` had 6/6 PASS; M5/M6 APK provenance verified. Those results are historical after current-main merge. | New exact-head CI pending. Prior lifecycle sync passed; workflow_run completion event was not observed, so post-completion synchronization remains NOT VERIFIED. Keep Draft; do not enable ruleset requirement. |
| Release / deployment / package policy | PR #136 merged to main as f34a10de6af7e0e23359157354476d65092dd1f2 | Exact-head CI and read-only source-release policy validation PASS. Workflow validates exact SemVer tag, frozen install, typecheck, tests, build, source archive, SHA256SUMS, and provenance. | MERGED. PRs #92 and #93 closed as superseded. No public Release was published; publication remains a separate manual approval. |
| PR #137, current-main merge head `5c6408941bea99574c51ec66adb64088b50bbfd6` (matrix refresh commit pending) | Prior head `589be75...`: M5 retry #48432591432 PASS, APK SHA `60477cd7...6ee388d`, artifact #16363280495; Quality Gates #48432591614 PASS, provenance artifact #16348105706. These are historical after merge. | Matrix was stale and is being corrected. New exact-head Quality Gates/CodeQL and generated provenance artifact must pass before review. |
| Original PR #82; current-main port PR #138, head `62e8538de1953e41c5aae0a39ccb2553d319689c` | 7/7 CI PASS: Quality Gates #48432036602, CodeQL #48432036793, M4 #48432036692, M5 #48432037429, M6 #48432036745, Emulator #48432036842, Community Chat #48432036772. | Current main compare 2 ahead / 0 behind. Existing tests are source-pattern assertions only. BLOCKED pending hostile navigation/iframe/script injection, SAF traversal, read/write/delete isolation runtime tests, and CSP `unsafe-inline` review. |
| PR #132, head `617174bc20bd297e3ba6dd5cb3c277b0f1daf447` | Prior exact-head CI 8/8 PASS; lockfile policy run #48420883451 passed 961 entries and frozen install. | Branch is 14 ahead / 2 behind current main. Full current OSV and Dependabot alert inventory/rescan outstanding; keep Draft. |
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
