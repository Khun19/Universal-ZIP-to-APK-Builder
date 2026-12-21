# M6 Exact-Main Acceptance Path

**Status: AUDIT RECORD — no source, workflow, artifact, device, or registry change**  
**Recorded:** 2026-12-22  
**Baseline:** `main` at `326507378989f9637140ca73d17a930c4b9a05fb`  
**Fixture in scope:** M6 React Native tracked fixture (`com.builder.m6reactnative`)

This record answers one question: what it would take to close the `ROADMAP.md` P0
"exact-main device gate" for the current `main` commit with the automation that
exists today. It grants no milestone PASS, and it does not authorize M7.

## 1. Claims re-verified against live GitHub state

| Claim | Method used here | Result |
|---|---|---|
| `main` head is `3265073789…` | `git rev-parse HEAD` in the checkout | PASS |
| Builder Quality Gates run `50467360805` | Actions API: `head_sha`, `conclusion` | PASS — success on this SHA |
| Ubuntu M6 Build Test run `50467360787` | Actions API: `head_sha`, `event`, `conclusion` | PASS — success, `push`, this SHA |
| CodeQL Advanced run `50467360804` | Actions API: `head_sha`, `conclusion` | PASS — success on this SHA |
| Artifact `m6-build-apk` `17301282866` exists | Actions artifacts API | PASS — not expired (expires 2027-01-02), ZIP digest `sha256:214754d6…` |
| APK SHA-256 `7bcd9ae0…`, size `109260475` bytes | — | **NOT RECOMPUTED.** The audit environment had no authenticated artifact download, so the APK bytes were never hashed here. The artifact ZIP digest is a different object and cannot stand in. Recompute both values on download before quoting them. |
| 46 open pull requests | `gh pr list --state open` | PASS |
| PR #139 head `e3b5222…`: emulator PASS | `gh pr view 139` check rollup | PASS — 9 checks SUCCESS including "Build with Builder and test on Android Emulator" |
| PR #141: M6 and emulator FAIL | `gh pr view 141` check rollup | PASS — emulator, M4, M5, M6 and builder checks FAILURE; typecheck and CodeQL SUCCESS |
| PR #145: no CI evidence yet | `gh pr view 145` check rollup | **CORRECTION** — `m6-build-test` is SUCCESS on head `6bc06c4…`. Only that one check has run on that head, not the full required set. |
| PR #146: no CI evidence, not mergeable | `gh pr view 146`, `gh run view 50699043857 --log-failed` | **CORRECTION/refinement** — `mergeable: CONFLICTING` is correct, but CI did run and failed: 40 sandbox tests and 8 identity-gate tests passed, then the job stopped with `M6 APK build and attestation are BLOCKED: the trusted root-owned sandbox supervisor is not installed and verified.` The runner probe recorded `unshare: write failed /proc/self/uid_map: Operation not permitted` and no network namespace. That is the intended fail-closed outcome, not a green attestation. |
| No signed attestation on `main` | `rg -i 'attest\|sigstore' .github/workflows/*.yml` | PASS — no match |
| Provenance carries no source-ZIP digest | read the provenance generator in `ubuntu-m6-build-test.yml` | PASS — the record has no source-ZIP field |
| Registry has no current-main APK | `docs/tested-apk-registry.json` | PASS — 3 entries, none equal to the current main APK hash; PR #109's record (`a7958924…`, source `d8cdff4…`, run `40967698817`) is still an **open** PR and therefore not on `main` |
| Fixture `App.js` unchanged since the device-tested commit | `git diff` against `d8cdff4…`, `52e5509…`, `c4db5d4…` | PASS — identical to `d8cdff4…`; differs from the two older commits by +12 lines (the Reset control) |

## 2. Why `device_test_eligible` is `false` on `main`

Two controls, both keyed on a diff of two fixture files:

1. `.github/workflows/ubuntu-m6-build-test.yml`, step "Enforce APK identity and provenance gate",
   diffs `origin/main...HEAD` over `tests/fixtures/react-native-project/App.js` and
   `tests/react-native-pipeline.test.ts`. An empty diff means no `--target-behavior`
   and no `--behavior-change-verified` are passed.
2. `scripts/apk-identity-gate.mjs` then reports
   `device_test_eligible: errors.length === 0 && !prior && behaviorChanged === true && Boolean(targetBehavior?.trim())`,
   so the report is `valid: true` with `device_test_eligible: false`.

On a push to `main`, `HEAD` **is** `origin/main`, so that diff can never be non-empty.
The `false` is the design working as written, not a build defect.

## 3. Can an existing workflow produce exact-main emulator evidence?

| Workflow | Dispatchable on `main`? | Behaviour on the exact main commit | Verdict |
|---|---|---|---|
| `m6-emulator-acceptance.yml` | yes — `workflow_dispatch` with `artifact_run_id`, `artifact_id`, `source_commit` | Refuses twice: `git diff --quiet origin/main "$SOURCE_COMMIT" -- …` exits with "No M6 fixture/test behavior diff from main; refusing device acceptance.", and a later assertion requires `build_gate["device_test_eligible"] is True`, which is `false` on `main` | **Cannot run on exact `main` without a change** |
| `android-emulator-device-test.yml` | yes — `workflow_dispatch` with no inputs; checks out `github.sha` | No behavior-diff or registry gate; builds `examples/react-native-chat-demo` through `lib/cli.ts`, installs it on an API 35 emulator and drives the UI | Runs on exact `main`, but the fixture is `com.communitychatdemo` — **cannot close the M6 gate** |
| `ubuntu-m6-build-test.yml` | yes | Builds the M6 fixture and uploads the APK; no install, launch, or UI step | Produces the artifact, not acceptance |

**Answer:** no existing workflow and no open pull request can produce exact-main
emulator acceptance for `com.builder.m6reactnative`. PR #139's emulator PASS is on
`e3b5222…`, which is not `main`, and `docs/VALIDATION-WORKFLOW.md` forbids
substituting another commit's runtime result.

## 4. The conflict that must be resolved first

- `ROADMAP.md` P0 requires: verify the current main SHA → build from that source →
  record the APK SHA-256 → install → launch → no AppCompat/ReactHost crash → UI
  render → meaningful touch interaction.
- `docs/APK-IDENTITY-GATE.md` requires: a different SHA-256 with **no verified
  behavior change** must not be requested for device retesting.

For the exact-main baseline these two rules exclude each other.
`docs/EID-DEVELOPMENT-RULES.md` §1 requires that such a conflict be resolved
explicitly rather than silently.

Options, smallest first:

**A. Separate baseline-verification evidence class (recommended).** Leave the
candidate rules untouched. Add an explicit opt-in baseline path (for example
`--baseline-verification true` with a required justification) that reports
`baseline_verification_eligible` next to — never instead of — `device_test_eligible`,
and let `m6-emulator-acceptance.yml` accept it only when `SOURCE_COMMIT` equals the
current `origin/main` SHA. Touch points: `scripts/apk-identity-gate.mjs`,
`tests/apk-identity-gate.test.ts`, `.github/workflows/m6-emulator-acceptance.yml`,
`docs/APK-IDENTITY-GATE.md`. This is a code change and needs its own focused pull
request; a documentation-only redefinition cannot make the automation run.

**B. Documentation-only redefinition.** Declare baseline re-verification allowed.
Rejected as a standalone step: the workflow still refuses, so the gate would stay
blocked while the policy claimed otherwise.

**C. Wait for the next real M6 behavior change.** No policy change; the gate closes
on the next candidate that changes the fixture. Slowest, and leaves the current main
APK unverified on any device.

## 5. Physical acceptance runbook (for whichever APK becomes eligible)

None of this has been executed. It is the sequence that satisfies
`docs/APK-IDENTITY-GATE.md` and `docs/VALIDATION-WORKFLOW.md`.

1. Fix the candidate identity: run ID, artifact ID, source commit, and the field that
   authorised the test (`device_test_eligible` or `baseline_verification_eligible`).
2. Download that exact artifact and recompute the APK bytes: `sha256sum app-debug.apk`
   and `stat -c %s`. Both must equal `provenance.json → artifact.sha256` and
   `artifact.size_bytes`.
3. Confirm `apk-identity-gate-report.json` is `valid: true` for that run and that the
   hash is absent from `docs/tested-apk-registry.json`.
4. Install on the Redmi: `adb install -r app-debug.apk`, or the file manager.
5. Record `adb shell getprop ro.product.model`, `ro.build.version.release`,
   `ro.build.version.sdk`, and the install output.
6. Launch and check, in order: app starts → React Native initialises with no
   AppCompat/ReactHost crash → UI renders → `Increment` moves `Tap count: 0` → `1` →
   `Reset tap count` returns it to `0`.
7. Capture a screenshot of each state, `adb logcat -d -v threadtime`, and
   `adb shell pm path com.builder.m6reactnative`.
8. Only after the observation exists, append the registry record against the exact
   APK SHA-256, source commit, and run ID:

```json
{
  "fixture": "M6 React Native exact-main candidate",
  "application_id": "com.builder.m6reactnative",
  "sha256": "<64 hex chars recomputed from the APK bytes>",
  "source_commit": "<40 hex chars>",
  "workflow_run_id": "<build run id>",
  "device_result": "PASS | FAIL",
  "evidence": "<what was observed, by whom, on which device, and which artifacts exist>",
  "target_behavior": "Install and launch; verify RN initialization, UI render, Increment 0->1 and Reset 1->0",
  "device_tested_at": "YYYY-MM-DD"
}
```

Never add a record before the device observation exists, and never carry a result
from another APK forward.

## 6. Gate matrix for `main` `3265073` (unchanged by this record)

| Gate | State | Basis |
|---|---|---|
| CI | PASS | runs 50467360805, 50467360787, 50467360804 on this SHA |
| APK validation | PASS | build workflow structure and provenance checks |
| Build metadata provenance | PASS | fields present in `provenance.json` |
| Signed provenance | NOT VERIFIED | no attestation step in any `main` workflow |
| Source-ZIP → APK binding | NOT VERIFIED | provenance carries no source-ZIP digest |
| Emulator (exact main) | NOT_RUN | blocked by §2 and §3 |
| Physical device (exact main) | NOT_RUN | blocked by §4 |

## 7. Non-claims

- No source, workflow, test, or registry file was changed by this record.
- No emulator run, no device run, no APK download, and no APK hash recomputation happened here.
- No pull request was created, merged, or closed; no milestone status changed.
- M7/Expo remains gated.
