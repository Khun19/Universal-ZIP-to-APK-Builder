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
| Node 24 action migration | PR #124, head `9c117d1af667f392b7a3729eb92c0add17795555` | 7/7 PASS: CodeQL #48464892448, Quality Gates #48464892412, M4 #48464892711, M5 #48464892408, M6 #48464892552, Emulator #48464892414, Community Chat #48464892484. M4/M5/M6/Emulator/Community Chat APK hashes and provenance were downloaded and byte-verified. Six relevant job logs contain no Node.js 20 deprecation warning. | Draft; 12 ahead / 0 behind current main. Exact-head CI and artifacts PASS. M4 runtime and physical-device acceptance remain NOT_RUN; M6 bare scaffold is not device-test eligible. Human review before Ready/merge. |
| Prior M4/M5/M6/Emulator fixture artifacts | PR #124 previous head `4740f6cfee1db418994f14c8f4e0ad4da09cc194` | Previous APKs and provenance were inspected on the old head. | Historical only; do not reuse as evidence for reconciled head `9c117d1...`. |
| Emulator SDK drift fix | PR #135 merged to main as `03a25d50bb361da11187d5cd4a453ae009c4f91b` | Exact-head CI and API35 x86_64 Emulator fixture passed; provenance recorded resolved Emulator 37.3.10 and Platform Tools 37.0.3. | MERGED and verified. Fixture only; no physical-device claim. |
| Nested app-root/workspace recovery | Original PR #105; current-main port PR #134, head `69564f61dc0a4eed1c4fd38bdde6bebff50da2af` | 7/7 PASS: CodeQL #48464969445, Quality Gates #48464969425, M4 #48464969384, Community Chat #48464969361, M5 #48464969408, M6 #48464969465, Emulator #48464969420. M4/M5/M6/Community Chat/Emulator artifacts downloaded; APK hashes, identity reports, and provenance match exact head/run. Emulator API35 x86_64 runtime PASS. | 14 ahead / 0 behind current main. Nested Expo monorepo root/workspace selection and recovery have unit/regression coverage, but nested ZIP→APK→Emulator end-to-end runtime is NOT RUN. M4 runtime and physical-device acceptance remain NOT_RUN. Keep Draft until dedicated nested ZIP runtime evidence exists. |
| Issue–PR governance / SSOT sync | PR #133, head `27b305d9373f3dcab1627a352bd12a18c6e61519` | 6/6 PASS: CodeQL #48465033625, Quality Gates #48465033718, M4 #48465033701, Governance Sync #48465033643, M5 #48465033702, M6 #48465033788 attempt 2. M4/M5/M6 artifacts and provenance were downloaded and byte-verified. | 13 ahead / 0 behind current main. Keep Draft. Pull-request lifecycle sync handles pending checks; no workflow_run completion event was observed, so post-completion synchronization is NOT VERIFIED. Do not enable Governance Check ruleset requirement. |
| Release / deployment / package policy | PR #136 merged to main as `f34a10de6af7e0e23359157354476d65092dd1f2` | Exact-head CI and read-only source-release policy validation PASS. | MERGED. PRs #92 and #93 closed as superseded. No public Release was published; publication remains separate manual approval. |
| Evidence matrix / quality-gate provenance | PR #137, evidence baseline head `c2d43ca715b746b908aa90ba122a4cd566e98e9f` | 5/5 PASS: CodeQL #48465242178, Quality Gates #48465242253, M4 #48465242335, M5 #48465242279, M6 #48465242290 attempt 2. Quality provenance artifact #16363985417 (ZIP SHA `be73ab85d9f6b10b74ae1154b7f3d090033a62ceb5180d961c48039eaa0114b4`) and M5/M6 APK provenance/hashes were verified. | 8 ahead / 0 behind current main. This matrix refresh records the latest PR #124/#133/#134/#137 outcomes and PR #132 blocker. The new docs-only refresh commit requires its own exact-head Quality Gates/CodeQL pass; issue #129 remains live SSOT. |
| Template dependency security | PR #132, head `99bc5eee4cc91ae3d995ba17aaced04d4a7e3945` | 6/8 PASS: CodeQL #48466187507, Quality Gates #48466187524, M4 #48466187540, M5 #48466187494, Community Chat #48466187564, Security Lockfile Regeneration #48466187465. M6 #48466187517 and Emulator #48466187530 failed after four attempts each due Maven Central HTTP 429 for gson:2.9.1. Emulator runtime NOT_RUN. Lockfile artifact #16363945909 ties exact source/target branch; frozen install passed and no lockfile commit was needed. Workflow manual-dispatch/main-write risk was removed. | 15 ahead / 0 behind current main. Retest failed M6/Emulator jobs after registry cooldown. Full current OSV and Dependabot alert inventory/rescan outstanding; keep Draft. |
| SAF WebView / file bridge security | Original PR #82; current-main port PR #138, head `62e8538de1953e41c5aae0a39ccb2553d319689c` | 7/7 CI PASS: Quality Gates #48432036602, CodeQL #48432036793, M4 #48432036692, M5 #48432037429, M6 #48432036745, Emulator #48432036842, Community Chat #48432036772. | 2 ahead / 0 behind current main. Tests are source-pattern assertions only. BLOCKED pending hostile navigation/iframe/script injection, SAF traversal, read/write/delete isolation runtime tests, and CSP `unsafe-inline` review. |
| Root lockfile dependency security | PR #95, stale-base Draft | Previous OSV scan found Critical/High transitive package findings; PR overlaps dependency changes in #132. | BLOCKED pending current-main port, lockfile regeneration, compatibility tests, live Dependabot alert inventory, and OSV/Dependabot rescan. |
| Security alert inventory | Issue #129 / Issue #59 | GitHub connector does not expose a usable Dependabot alerts endpoint; prior OSV package scan is not a live Dependabot alert inventory. | BLOCKED until current alert export/API inventory is available and every alert is mapped to a dependency path, fixed version, and owning PR. |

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
