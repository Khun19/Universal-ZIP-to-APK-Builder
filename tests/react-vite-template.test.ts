import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const templateRoot = new URL("../templates/react-vite/", import.meta.url);
const packageJson = JSON.parse(readFileSync(new URL("package.json", templateRoot), "utf8"));
const viteConfig = readFileSync(new URL("vite.config.js", templateRoot), "utf8");

test("React/Vite template declares the Node engine required by Vite 7", () => {
  assert.equal(packageJson.engines?.node, "^20.19.0 || >=22.12.0");
});

test("React/Vite template emits relative asset URLs for Android WebView packaging", () => {
  assert.match(viteConfig, /base:\s*['"]\.\/['"]/);
});
