import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const request = (path, method = "GET") =>
  new Request("https://rz-builder-control-plane.test" + path, { method });

test("health is public, minimal, and does not require bindings", async () => {
  const response = await worker.fetch(request("/health"), {});
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.service, "rz-builder-control-plane");
  assert.equal(body.status, "alive");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.ok(response.headers.get("x-request-id"));
});

test("readiness fails closed when bindings are missing", async () => {
  const response = await worker.fetch(request("/ready"), {});
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.status, "not_ready");
  assert.equal(body.reason, "required_binding_missing");
});

test("readiness checks D1 and R2 bindings", async () => {
  const env = {
    DB: { prepare: () => ({ first: async () => ({ ok: 1 }) }) },
    ARTIFACTS: { list: async ({ limit }) => {
      assert.equal(limit, 1);
      return { objects: [] };
    } },
  };
  const response = await worker.fetch(request("/ready"), env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, "ready");
});

test("dependency errors do not leak stack traces", async () => {
  const env = {
    DB: { prepare: () => ({ first: async () => { throw new Error("private-db-detail"); } }) },
    ARTIFACTS: { list: async () => ({ objects: [] }) },
  };
  const response = await worker.fetch(request("/ready"), env);
  const text = await response.text();
  assert.equal(response.status, 503);
  assert.equal(text.includes("private-db-detail"), false);
  assert.equal(text.includes("stack"), false);
});

test("build API remains disabled and cannot accept a ZIP", async () => {
  const response = await worker.fetch(request("/v1/builds", "POST"), {});
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "build_api_not_enabled");
});

test("unknown routes and unsupported methods are rejected", async () => {
  const unknown = await worker.fetch(request("/anything"), {});
  const method = await worker.fetch(request("/health", "POST"), {});
  assert.equal(unknown.status, 404);
  assert.equal(method.status, 405);
});
