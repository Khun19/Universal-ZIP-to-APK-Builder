import test from "node:test";
import assert from "node:assert/strict";
import {
  isGradleCachedPomMissingFailure,
  isGradleMavenRateLimitFailure,
  ensureMavenCentralMirror,
  hasGoogleMavenCentralMirror,
} from "../lib/worker.ts";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

test("detects a Gradle cache entry that references a missing local POM", () => {
  const error = new Error(
    "Could not parse POM https://repo.maven.apache.org/maven2/commons-logging/commons-logging/1.2/commons-logging-1.2.pom: " +
    "Could not read 'file:/home/runner/.gradle/caches/modules-2/files-2.1/org.apache.commons/commons-parent/34/abc/commons-parent-34.pom' as it does not exist.",
  );
  assert.equal(isGradleCachedPomMissingFailure(error), true);
  assert.equal(isGradleMavenRateLimitFailure(error), false);
});

test("detects the exact FileNotFoundException emitted by Gradle for a missing cached AndroidX POM", () => {
  const error = new Error(
    "Could not resolve androidx.startup:startup-runtime:1.1.1. " +
    "Caused by: java.io.FileNotFoundException: /home/runner/.gradle/caches/modules-2/files-2.1/androidx.startup/startup-runtime/1.1.1/1ee5722679a9f73d27bb12d0ed4711745d4345b9/startup-runtime-1.1.1.pom (No such file or directory)",
  );
  assert.equal(isGradleCachedPomMissingFailure(error), true);
  assert.equal(isGradleMavenRateLimitFailure(error), false);
});

test("detects Maven Central HTTP 429 responses", () => {
  const error = new Error(
    "Could not GET 'https://repo.maven.apache.org/maven2/com/squareup/javapoet/1.10.0/javapoet-1.10.0.pom'. Received status code 429 from server: Too Many Requests",
  );
  assert.equal(isGradleCachedPomMissingFailure(error), false);
  assert.equal(isGradleMavenRateLimitFailure(error), true);
});

test("does not classify unrelated Gradle compilation errors as retryable", () => {
  const error = new Error("Execution failed for task ':app:compileDebugKotlin': compilation error");
  assert.equal(isGradleCachedPomMissingFailure(error), false);
  assert.equal(isGradleMavenRateLimitFailure(error), false);
});

test("accepts only the exact HTTPS Google Maven mirror host and path", () => {
  assert.equal(
    hasGoogleMavenCentralMirror("maven { url 'https://maven-central.storage-download.googleapis.com/maven2/' }"),
    true,
  );
  assert.equal(
    hasGoogleMavenCentralMirror("maven { url 'https://attacker.example/maven-central.storage-download.googleapis.com/maven2/' }"),
    false,
  );
  assert.equal(
    hasGoogleMavenCentralMirror("maven { url 'https://maven-central.storage-download.googleapis.com.attacker.example/maven2/' }"),
    false,
  );
  assert.equal(
    hasGoogleMavenCentralMirror("maven { url 'http://maven-central.storage-download.googleapis.com/maven2/' }"),
    false,
  );
});

test("spoofed mirror text does not suppress insertion of the trusted repository", () => {
  const root = mkdtempSync(path.join(tmpdir(), "builder-gradle-spoofed-mirror-"));
  try {
    writeFileSync(
      path.join(root, "build.gradle"),
      "repositories { maven { url 'https://attacker.example/maven-central.storage-download.googleapis.com/maven2/' } }\\n",
    );
    assert.equal(ensureMavenCentralMirror(root), true);
    const build = readFileSync(path.join(root, "build.gradle"), "utf8");
    assert.match(build, /https:\\/\\/maven-central\\.storage-download\\.googleapis\\.com\\/maven2\\//);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("adds a Google-hosted Maven Central mirror to generated Flutter repositories", () => {
  const root = mkdtempSync(path.join(tmpdir(), "builder-gradle-mirror-"));
  try {
    writeFileSync(path.join(root, "settings.gradle"), `pluginManagement {
  repositories {
    google()
    mavenCentral()
    gradlePluginPortal()
  }
}
dependencyResolutionManagement {
  repositories {
    google()
    mavenCentral()
  }
}
`);
    writeFileSync(path.join(root, "build.gradle"), `allprojects {
  repositories {
    google()
    mavenCentral()
  }
}
`);
    assert.equal(ensureMavenCentralMirror(root), true);
    const settings = readFileSync(path.join(root, "settings.gradle"), "utf8");
    const build = readFileSync(path.join(root, "build.gradle"), "utf8");
    assert.equal((settings.match(/maven-central\.storage-download\.googleapis\.com/g) || []).length, 2);
    assert.equal((build.match(/maven-central\.storage-download\.googleapis\.com/g) || []).length, 1);
    assert.equal(ensureMavenCentralMirror(root), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
