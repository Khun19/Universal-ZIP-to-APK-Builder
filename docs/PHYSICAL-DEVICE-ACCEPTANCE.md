# Physical Device Acceptance — M6 APK

**Status: NOT_RUN.** Emulator success is not physical-device acceptance. This procedure is separate from CI and must be completed on a real Android device before the M6 runtime claim is promoted.

## Artifact identity gate

Use the `m6-build-apk` artifact from the latest successful M6 workflow run for the exact PR head under review. Extract the APK and `provenance.json`.

Before installation, verify:
- `provenance.json.source_commit` equals the reviewed PR head SHA.
- `provenance.json.run_id` equals the GitHub Actions run ID that produced the artifact.
- `provenance.json.application_id` equals `com.builder.m6reactnative`.
- The APK SHA-256 equals `provenance.json.artifact.sha256` (or the corresponding recorded M6 checksum field for that artifact schema).

Do not install an artifact whose source SHA, run ID, package ID, or checksum does not match.

## Device smoke test

Record the device model, Android API level, CPU ABI, date, PR head SHA, workflow run ID, APK SHA-256 and tester.

On a device with ADB access:

```bash
adb devices -l
adb install -r app-debug.apk
adb shell monkey -p com.builder.m6reactnative 1
adb shell pidof com.builder.m6reactnative
adb shell dumpsys activity activities
```

On an Android phone using Termux + Shizuku, first verify the APK checksum in Termux, then open the Shizuku shell with `rish` and run:

```sh
pm install -r /sdcard/Download/app-debug.apk
monkey -p com.builder.m6reactnative 1
pidof com.builder.m6reactnative
dumpsys activity activities
```

The package must install, resolve to a launcher activity, open successfully and remain alive. Capture logcat immediately before launch and after the smoke test; investigate any app-specific fatal exception, native signal or process death.

## Functional UI acceptance

After launch, manually verify the visible M6 behavior:
1. Initial tap count is displayed.
2. One Tap increments the count by exactly one.
3. Reset returns the count to zero.
4. Repeat Tap and Reset to verify the controls remain responsive.
5. Background and foreground the app; confirm it resumes without a crash.

Capture screenshots showing the initial state, incremented state and reset state. Keep raw logcat and device properties with the evidence.

## Evidence record

Create a JSON record with:
- `schema_version`
- `evidence_type: "physical-device-acceptance"`
- `result: "PASS" | "FAIL" | "NOT_RUN"`
- `source_commit`, `run_id`, `application_id`, `apk_sha256`
- `device: { manufacturer, model, android_api, abi }`
- `runtime: { install, launch, process_alive, crash_free }`
- `functional_ui: { tap_increment, reset_to_zero, repeated_interaction }`
- `screenshots` and `logcat_path`
- `tester` and `tested_at_utc`

A build artifact or Emulator run cannot fill this record on behalf of a physical device. Until a real device test and functional UI checks are captured, the result remains **NOT_RUN**.
