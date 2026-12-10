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
| Node 24 action migration | PR #124, head `9c117d1af667f392b7a3729eb92c0add17795555` | Current-main merge commit created; new exact-head CI: CodeQL #48464892448 PASS; Quality Gates #48464892412 PASS; M6 Community Chat #48464892484 FAIL; M5 #48464892408, M6 #48464892552, Emulator #48464892414, M4 #48464892711 were pending at last poll. Community Chat failure log shows Maven Central HTTP 429 fetching gson:2.9.1, not an action-runtime failure. | Draft; 12 ahead / 0 behind current main. Retry only failed Community Chat job after registry cooldown; inspect remaining exact-head checks and Node 20 warning absence before review. PR #106 remains superseded/closed. |
| Prior M4/M5/M6/Emulator fixture artifacts | PR #124 previous head `4740f6cfee1db418994f14c8f4e0ad4da09cc194` | Previous M4/M5/M6/Emulator APKs and provenance were inspected and hash-verified on that old head. | Historical only. Do not reuse as evidence for PR #124's reconciled head `9c117d1...`; new artifacts are pending. |
| Emulator SDK drift fix | PR #135 merged to main as `03a25d50bb361da11187d5cd4a453ae009c4f91b` | Exact-head CI and API35 x86_64 Emulator fixture passed; provenance recorded resolved Emulator 37.3.10 and Platform Tools 37.0.3. | MERGED and verified. Fixture only; no physical-device claim. |
| Nested app-root/workspace recovery | Original PR #105; current-main port PR #134, head `69564f61dc0a4eed1c4fd38bdde6bebff50da2af` | Prior head `1dc91a2...` had 7/7 PASS; M5/M6 APK hashes and Emulator Community Chat fixture artifact #16361623948 were inspected. Those results are historical after current-main merge. Current head checks were in progress at last poll. | 14 ahead / 0 behind current main. Nested Expo monorepo resolver/workspace tests exist, but nested ZIP→APK→Emulator end-to-end runtime test is NOT RUN. Keep Draft until exact-head CI passes and dedicated nested ZIP runtime evidence exists. |
| Issue–PR governance / SSOT sync | PR #133, head `27b305d9373f3dcab1627a352bd12a18c6e61519` | Prior head `ff545e8...` had 6/6 PASS with M5/M6 provenance verified; those results are historical after current-main merge. New CodeQL #48465033625, M4 #48465033701, M6 #48465033788, Quality Gates #48465033718, M5 #48465033702 were running; Governance Sync #48465033643 PASS. | 13 ahead / 0 behind current main. Keep Draft. Previous lifecycle event handled pending checks correctly, but no workflow_run completion event was observed; post-completion sync is NOT VERIFIED. Do not enable ruleset requirement. |
| Release / deployment / package policy | PR #136 merged to main as `f34a10de6af7e0e23359157354476d65092dd1f2` | Exact-head CI and read-only source-release policy validation PASS. | MERGED. PRs #92 and #93 closed as superseded. No public Release was published; publication remains separate manual approval. |
| Evidence matrix / quality-gate provenance | PR #137, current-main merge + matrix correction candidate (latest CI head is this commit) | Prior head `589be75...`: M5 retry #48432591432 PASS, APK SHA `60477cd7...6ee388d`, artifact #16363280495; Quality Gates #48432591614 PASS, provenance artifact #16348105706. Both are historical after subsequent commits. Latest matrix correction adds current-head states and adds the matrix to the Quality Gates push path filter. | Draft. Exact-head CI and generated provenance for the corrected matrix commit must pass; inspect new quality-gate provenance artifact before review. |
| SAF WebView / file bridge security | Original PR #82; current-main port PR #138, head `62e8538de1953e41c5aae0a39ccb2553d319689c` | 7/7 CI PASS: Quality Gates #48432036602, CodeQL #48432036793, M4 #48432036692, M5 #48432037429, M6 #48432036745, Emulator #48432036842, Community Chat #48432036772. | 2 ahead / 0 behind current main. Tests are source-pattern assertions only. BLOCKED pending hostile navigation/iframe/script injection, SAF traversal, read/write/delete isolation runtime tests, and CSP `unsafe-inline` review. |
| Template dependency security | PR #132, head `617174bc20bd297e3ba6dd5cb3c277b0f1daf447` | Prior exact-head CI 8/8 PASS; lockfile policy run #48420883451 passed 961 entries and frozen install. | 14 ahead / 2 behind current main. Full current OSV and Dependabot alert inventory/rescan outstanding; keep Draft. |
| Root lockfile dependency security | PR #95, stale-base Draft | Previous OSV scan found Critical/High transitive package findings; PR overlaps dependency changes in #132. | BLOCKED pending current-main port, lockfile regeneration, compatibility tests, live Dependabot alert inventory, and OSV/Dependabot rescan. |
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
