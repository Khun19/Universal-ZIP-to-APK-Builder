import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Gradle Maven mirror is registered before settings plugin resolution", async () => {
  const script = await readFile(
    new URL("../scripts/configure-gradle-maven-mirror.sh", import.meta.url),
    "utf8",
  );
  const beforeSettings = script.indexOf("gradle.beforeSettings");
  const pluginRepositories = script.indexOf("settings.pluginManagement.repositories");
  assert.ok(beforeSettings >= 0, "init script must use Gradle beforeSettings");
  assert.ok(pluginRepositories > beforeSettings, "plugin repositories must be configured in beforeSettings");
  assert.match(script, /maven-central\.storage-download\.googleapis\.com\/maven2\//);
  assert.match(script, /GoogleHostedMavenCentralMirror/);
  assert.doesNotMatch(script, /gradle\.settingsEvaluated\s*\{[^}]*pluginManagement/);
});
