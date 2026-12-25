import test from "node:test";
import assert from "node:assert/strict";
import worker from "../cloudflare/worker/src/index.js";

const request = (path: string, method = "GET") =>
  new Request("https://rz-builder-control-plane.test" + path, { method });

test("Cloudflare control plane health is public and minimal", async () => {
  const response = await worker.fetch(request("/health"), {});
  const body = await response.json() as Record<string, unknown>;
  assert.equal(response.status, 200);
  assert.equal(body.service, "rz-builder-control-plane");
  assert.equal(body.status, "alive");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.ok(response.headers.get("x-request-id"));
});

test("Cloudflare readiness fails closed without bindings", async () => {
  const response = await worker.fetch(request("/ready"), {});
  const body = await response.json() as Record<string, unknown>;
  assert.equal(response.status, 503);
  assert.equal(body.status, "not_ready");
  assert.equal(body.reason, "required_binding_missing");
});

test("Cloudflare readiness verifies D1 and R2 bindings", async () => {
  const env = {
    DB: { prepare: () => ({ first: async () => ({ ok: 1 }) }) },
    ARTIFACTS: { list: async ({ limit }: { limit: number }) => {
      assert.equal(limit, 1);
      return { objects: [] };
    } },
  };
  const response = await worker.fetch(request("/ready"), env);
  assert.equal(response.status, 200);
  const body = await response.json() as Record<string, unknown>;
  assert.equal(body.status, "ready");
});

test("Cloudflare dependency errors do not leak stack details", async () => {
  const env = {
    DB: { prepare: () => ({ first: async () => { throw new Error("private-db-detail"); } }) },
    ARTIFACTS: { list: async () => ({ objects: [] }) },
  };
  const response = await worker.fetch(request("/ready"), env);
  const body = await response.text();
  assert.equal(response.status, 503);
  assert.equal(body.includes("private-db-detail"), false);
  assert.equal(body.includes("stack"), false);
});

test("Cloudflare build submission stays disabled", async () => {
  const response = await worker.fetch(request("/v1/builds", "POST"), {});
  assert.equal(response.status, 503);
  const body = await response.json() as Record<string, unknown>;
  assert.equal(body.error, "build_api_not_enabled");
});

test("Cloudflare unknown routes and unsupported methods are rejected", async () => {
  const unknown = await worker.fetch(request("/anything"), {});
  const method = await worker.fetch(request("/health", "POST"), {});
  assert.equal(unknown.status, 404);
  assert.equal(method.status, 405);
});
