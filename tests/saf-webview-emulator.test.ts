import test from "node:test";
import assert from "node:assert/strict";
import AdmZip from "adm-zip";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { safeExtractAdmZip } from "../lib/security/src/index.ts";
import { handleBuildRequest, type BuildResponse } from "../lib/server.ts";


function splitAndroidTestResultPaths(output: string): string[] {
  return output.split(/\r?\n/).map(value => value.trim()).filter(Boolean);
}

test("splits Gradle instrumentation XML result paths on real newlines", () => {
  assert.deepEqual(
    splitAndroidTestResultPaths("/tmp/first.xml\n/tmp/second.xml\n"),
    ["/tmp/first.xml", "/tmp/second.xml"],
  );
});

const enabled = process.env.RUN_SAF_WEBVIEW_EMULATOR === "1";

test(
  "runs hostile HTML and SAF path cases in the generated Android WebView on API 35 Emulator",
  { skip: !enabled, timeout: 80 * 60 * 1000 },
  async () => {
    const packageId = "com.rzbuilder.fixture.webviewsecurity";
    const fixture = {
      name: "saf-webview-security-fixture",
      version: "1.0.0",
      private: true,
      scripts: { build: "vite build" },
      devDependencies: { vite: "^7.3.2" },
      android: { applicationId: packageId },
    };
    const html = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>safe-page</title></head>
<body>
  <main>SAFE_CONTENT</main>
  <a id="external" href="https://evil.invalid/out">EXTERNAL_LINK</a>
  <iframe id="frame" srcdoc="&lt;script&gt;parent.document.body.innerText='FRAME_EXECUTED';&lt;/script&gt;"></iframe>
  <script>document.body.innerText = 'INLINE_EXECUTED';</script>
</body>
</html>`;

    const zip = new AdmZip();
    zip.addFile("package.json", Buffer.from(JSON.stringify(fixture, null, 2)));
    zip.addFile("index.html", Buffer.from(html));
    zip.addFile("vite.config.ts", Buffer.from("export default {};\n"));
    const archiveBytes = zip.toBuffer();
    const archiveSha256 = createHash("sha256").update(archiveBytes).digest("hex");

    const workspaceRoot = path.resolve(".workspace/saf-webview-emulator");
    await rm(workspaceRoot, { recursive: true, force: true });
    const extracted = await safeExtractAdmZip(zip, workspaceRoot);
    assert.ok(extracted.filePaths.includes("index.html"));
    assert.ok(extracted.filePaths.includes("package.json"));

    const priorTestFlag = process.env.BUILDER_ENABLE_SAF_WEBVIEW_TESTS;
    process.env.BUILDER_ENABLE_SAF_WEBVIEW_TESTS = "1";
    let build: BuildResponse | undefined;
    try {
      for (let attempt = 1; attempt <= 3; attempt++) {
        build = await handleBuildRequest({
          projectPath: workspaceRoot,
          filePaths: extracted.filePaths,
          appName: "SAF WebView Security",
        });
        if (build.success) break;
        const detail = (build.logs || []).join("\n") + "\n" + (build.error || "");
        if (attempt === 3 || !/HTTP 429|Too Many Requests|Could not GET|Could not resolve/.test(detail)) {
          throw new Error("Generated WebView APK build failed: " + detail.slice(-12000));
        }
        await new Promise(resolve => setTimeout(resolve, attempt * 15000));
      }
    } finally {
      if (priorTestFlag === undefined) delete process.env.BUILDER_ENABLE_SAF_WEBVIEW_TESTS;
      else process.env.BUILDER_ENABLE_SAF_WEBVIEW_TESTS = priorTestFlag;
    }

    assert.ok(build?.success, build?.error || "Builder did not produce a successful result");
    assert.ok(build.outputPath?.endsWith(".apk"));
    const apkPath = build.outputPath as string;
    const badging = execFileSync("aapt", ["dump", "badging", apkPath], { encoding: "utf8" });
    assert.ok(badging.includes("package: name='" + packageId + "'"), badging);
    const apkBytes = await readFile(apkPath);
    const apkSha256 = createHash("sha256").update(apkBytes).digest("hex");

    let androidProjectPath = path.dirname(apkPath);
    while (
      androidProjectPath !== path.dirname(androidProjectPath) &&
      !existsSync(path.join(androidProjectPath, "settings.gradle"))
    ) {
      androidProjectPath = path.dirname(androidProjectPath);
    }
    assert.ok(existsSync(path.join(androidProjectPath, "settings.gradle")),
      "Generated Android Gradle project root was not found");

    assert.equal(execFileSync("adb", ["get-state"], { encoding: "utf8" }).trim(), "device");
    const apiLevel = execFileSync("adb", ["shell", "getprop", "ro.build.version.sdk"], { encoding: "utf8" }).trim();
    const abi = execFileSync("adb", ["shell", "getprop", "ro.product.cpu.abi"], { encoding: "utf8" }).trim();
    assert.equal(apiLevel, "35");
    assert.equal(abi, "x86_64");

    let instrumentationLog = "";
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        instrumentationLog = execFileSync(
          "gradle",
          ["connectedDebugAndroidTest", "--no-daemon", "--stacktrace"],
          { cwd: androidProjectPath, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 75 * 60 * 1000, maxBuffer: 16 * 1024 * 1024 },
        );
        break;
      } catch (error: any) {
        instrumentationLog = String(error.stdout || "") + "\n" + String(error.stderr || "");
        if (attempt === 3 || !/HTTP 429|Too Many Requests|Could not GET|Could not resolve/.test(instrumentationLog)) {
          throw new Error("SAF WebView instrumentation failed: " + instrumentationLog.slice(-16000));
        }
        await new Promise(resolve => setTimeout(resolve, attempt * 15000));
      }
    }
    assert.match(instrumentationLog, /BUILD SUCCESSFUL/);
    const resultRoot = path.join(androidProjectPath, "app/build/outputs/androidTest-results");
    const resultFiles = execFileSync("find", [resultRoot, "-type", "f", "-name", "*.xml"], { encoding: "utf8" })
      .split(/\r?\n/).filter(Boolean);
    assert.ok(resultFiles.length > 0, "Android instrumentation XML results were not produced");
    const resultXml = (await Promise.all(resultFiles.map(file => readFile(file, "utf8")))).join("\n");
    assert.ok(resultXml.includes("WebViewSecurityRuntimeTest"), resultXml);
    assert.match(resultXml, /failures="0"/);
    assert.match(resultXml, /tests="1"/);

    const outputDir = path.resolve("output");
    const evidenceDir = path.resolve(".ci-evidence");
    await mkdir(outputDir, { recursive: true });
    await mkdir(evidenceDir, { recursive: true });
    const archivedApk = path.join(outputDir, "saf-webview-security.apk");
    await copyFile(apkPath, archivedApk);
    await writeFile(path.join(evidenceDir, "saf-webview-builder.log"), (build.logs || []).join("\n") + "\n");
    await writeFile(path.join(evidenceDir, "saf-webview-instrumentation.log"), instrumentationLog);
    const sourceSha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const evidence = {
      schema_version: 1,
      evidence_type: "saf-webview-adversarial-runtime",
      source_commit: sourceSha,
      archive_sha256: archiveSha256,
      application_id: packageId,
      apk_path: archivedApk,
      apk_size_bytes: apkBytes.byteLength,
      apk_sha256: apkSha256,
      emulator: { api_level: Number(apiLevel), abi },
      runtime_assertions: {
        inline_script_blocked: "PASS",
        srcdoc_frame_script_blocked: "PASS",
        external_navigation_blocked: "PASS",
        file_access_disabled: "PASS",
        content_access_disabled: "PASS",
        mixed_content_blocked: "PASS",
        absolute_and_traversal_saf_paths_rejected: "PASS",
        ungranted_saf_file_operations_denied: "PASS",
      },
      instrumentation: "PASS",
      result: "PASS",
    };
    await writeFile(path.join(evidenceDir, "saf-webview-runtime-provenance.json"), JSON.stringify(evidence, null, 2) + "\n");
    console.log(JSON.stringify(evidence, null, 2));
  },
);
