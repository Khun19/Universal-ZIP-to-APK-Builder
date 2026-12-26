import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { hasGoogleMavenCentralMirror } from "../lib/worker.ts";

test("generated SAF WebView blocks untrusted frames and external content", async () => {
  const source = await readFile(new URL("../lib/template.ts", import.meta.url), "utf8");

  assert.match(source, /addJavascriptInterface\(new DirectoryBridge\(\), "AndroidDirectoryBridge"\)/);
  assert.match(source, /Content-Security-Policy/);
  assert.match(source, /frame-src 'none'/);
  assert.match(source, /script-src 'self';/);
  assert.doesNotMatch(source, /script-src[^;]*'unsafe-inline'/);
  assert.doesNotMatch(source, /script-src[^;]*'unsafe-eval'/);
  assert.match(source, /frame-ancestors 'none'/);
  assert.match(source, /safeInterceptRequest\(assetLoader, request\.getUrl\(\)\)/);
  assert.match(source, /if \(clean\.length\(\) == 0\) return false/);
  assert.ok(source.includes('normalized.startsWith("/")'));
  assert.ok(source.includes('normalized.indexOf(0) >= 0'));
  assert.ok(source.includes('normalized.matches("^[A-Za-z]:.*")'));
  assert.ok(source.includes("BUILDER_ENABLE_SAF_WEBVIEW_TESTS"));
  assert.ok(source.includes("WebViewSecurityRuntimeTest.java"));
  assert.match(source, /safeInterceptRequest\(assetLoader, Uri\.parse\(url\)\)/);
  assert.match(source, /appassets\.androidplatform\.net/);
  assert.match(source, /shouldOverrideUrlLoading/);
  assert.match(source, /setAllowFileAccess\(false\)/);
  assert.match(source, /setAllowContentAccess\(false\)/);
  assert.match(source, /MIXED_CONTENT_NEVER_ALLOW/);
});

test("Google Maven mirror trust requires the exact HTTPS host and repository path", () => {
  assert.equal(
    hasGoogleMavenCentralMirror("maven { url 'https://maven-central.storage-download.googleapis.com/maven2/' }"),
    true,
  );
  assert.equal(
    hasGoogleMavenCentralMirror("maven { url 'https://evil.invalid/maven-central.storage-download.googleapis.com/maven2/' }"),
    false,
  );
  assert.equal(
    hasGoogleMavenCentralMirror("maven { url 'https://maven-central.storage-download.googleapis.com.attacker.invalid/maven2/' }"),
    false,
  );
  assert.equal(
    hasGoogleMavenCentralMirror("maven { url 'http://maven-central.storage-download.googleapis.com/maven2/' }"),
    false,
  );
  assert.equal(
    hasGoogleMavenCentralMirror("maven { url 'https://user@evil.invalid/maven2/' }"),
    false,
  );
});
