import test from "node:test";
import assert from "node:assert/strict";
import AdmZip from "adm-zip";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { safeExtractAdmZip } from "../lib/security/src/index.ts";
import { resolveProjectLayout } from "../lib/project-layout.ts";
import { handleBuildRequest } from "../lib/server.ts";

const enabled = process.env.RUN_NESTED_EXPO_ZIP_INTEGRATION === "1";

test(
  "builds a nested Expo ZIP through Builder and installs/launches the resulting APK on API 35 Emulator",
  { skip: !enabled, timeout: 55 * 60 * 1000 },
  async () => {
    const fixtureRoot = path.resolve("tests/fixtures/nested-expo-monorepo");
    const fixtureFiles = [
      "package.json",
      "pnpm-workspace.yaml",
      "artifacts/focus-mode/package.json",
      "artifacts/focus-mode/app.json",
      "artifacts/focus-mode/App.js",
      "artifacts/focus-mode/index.js",
    ];

    const zip = new AdmZip();
    for (const relativePath of fixtureFiles) {
      zip.addFile(relativePath, await readFile(path.join(fixtureRoot, relativePath)));
    }
    const archiveBytes = zip.toBuffer();
    const archiveSha256 = createHash("sha256").update(archiveBytes).digest("hex");

    const workspaceRoot = path.resolve(".workspace/nested-expo-zip-emulator");
    await rm(workspaceRoot, { recursive: true, force: true });
    const extracted = await safeExtractAdmZip(zip, workspaceRoot);
    assert.equal(extracted.extractedPath, workspaceRoot);
    assert.ok(extracted.filePaths.includes("artifacts/focus-mode/package.json"));

    const layout = resolveProjectLayout(workspaceRoot);
    assert.equal(layout.status, "selected", layout.error);
    assert.equal(layout.relativeAppRoot, "artifacts/focus-mode");
    assert.equal(layout.relativeWorkspaceRoot, ".");

    const build = await handleBuildRequest({
      projectPath: workspaceRoot,
      filePaths: extracted.filePaths,
    });
    assert.equal(build.success, true, build.error || build.logs.join("\n"));
    assert.equal(build.projectType, "Expo");
    assert.equal(build.strategyName, "react-native");
    assert.ok(build.outputPath?.endsWith(".apk"));
    const apkPath = build.outputPath as string;

    const badging = execFileSync("aapt", ["dump", "badging", apkPath], { encoding: "utf8" });
    assert.match(badging, /package: name='com\.rzbuilder\.fixture\.focusmode'/);
    const apkBytes = await readFile(apkPath);
    const apkSha256 = createHash("sha256").update(apkBytes).digest("hex");
    assert.ok(apkBytes.byteLength > 0);

    const packageId = "com.rzbuilder.fixture.focusmode";
    const adbState = execFileSync("adb", ["get-state"], { encoding: "utf8" }).trim();
    assert.equal(adbState, "device");
    execFileSync("adb", ["install", "-r", apkPath], { encoding: "utf8", stdio: "pipe" });

    const resolved = execFileSync(
      "adb",
      ["shell", "cmd", "package", "resolve-activity", "--brief", "-a",
       "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER", packageId],
      { encoding: "utf8" },
    ).trim().split(/\r?\n/).filter(Boolean).pop() || "";
    assert.match(resolved, /^com\.rzbuilder\.fixture\.focusmode\//);

    execFileSync("adb", ["shell", "am", "force-stop", packageId], { encoding: "utf8" });
    const launch = execFileSync("adb", ["shell", "am", "start", "-W", "-n", resolved], { encoding: "utf8" });
    assert.match(launch, /Status:\s*ok/);

    let pid = "";
    for (let attempt = 0; attempt < 12; attempt += 1) {
      try {
        pid = execFileSync("adb", ["shell", "pidof", packageId], { encoding: "utf8" }).trim();
      } catch {
        pid = "";
      }
      if (/^\d+(?:\s+\d+)*$/.test(pid)) break;
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    assert.match(pid, /^\d+(?:\s+\d+)*$/, "nested Expo app process did not remain alive after launch");

    const apiLevel = execFileSync("adb", ["shell", "getprop", "ro.build.version.sdk"], { encoding: "utf8" }).trim();
    const abi = execFileSync("adb", ["shell", "getprop", "ro.product.cpu.abi"], { encoding: "utf8" }).trim();
    assert.equal(apiLevel, "35");
    assert.equal(abi, "x86_64");

    const outputDir = path.resolve("output");
    const evidenceDir = path.resolve(".ci-evidence");
    await mkdir(outputDir, { recursive: true });
    await mkdir(evidenceDir, { recursive: true });
    const archivedApk = path.join(outputDir, "nested-expo-focus-mode.apk");
    await copyFile(apkPath, archivedApk);
    await writeFile(path.join(evidenceDir, "nested-expo-builder.log"), build.logs.join("\n") + "\n");
    const sourceSha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const evidence = {
      schema_version: 1,
      evidence_type: "nested-expo-zip-emulator-runtime",
      source_commit: sourceSha,
      archive_sha256: archiveSha256,
      extracted_app_root: layout.relativeAppRoot,
      extracted_workspace_root: layout.relativeWorkspaceRoot,
      application_id: packageId,
      apk_path: archivedApk,
      apk_size_bytes: apkBytes.byteLength,
      apk_sha256: apkSha256,
      emulator: { api_level: Number(apiLevel), abi },
      runtime: { install: "PASS", launcher_resolution: "PASS", launch: "PASS", process_alive: "PASS" },
      result: "PASS",
    };
    await writeFile(
      path.join(evidenceDir, "nested-expo-zip-runtime-provenance.json"),
      JSON.stringify(evidence, null, 2) + "\n",
    );
    console.log(JSON.stringify(evidence, null, 2));
  },
);
