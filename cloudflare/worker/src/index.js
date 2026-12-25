const SERVICE = "rz-builder-control-plane";
const VERSION = "0.1.0";

function json(data, status = 200, requestId = crypto.randomUUID()) {
  return new Response(JSON.stringify({ ...data, requestId }), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
      "x-request-id": requestId,
    },
  });
}

async function ready(env) {
  if (!env?.DB || !env?.ARTIFACTS) {
    return { ready: false, reason: "required_binding_missing" };
  }

  try {
    const db = await env.DB.prepare("SELECT 1 AS ok").first();
    if (db?.ok !== 1) return { ready: false, reason: "database_unavailable" };

    // A bounded metadata-only listing verifies the R2 binding without reading object data.
    await env.ARTIFACTS.list({ limit: 1 });
    return { ready: true };
  } catch {
    return { ready: false, reason: "dependency_unavailable" };
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const requestId = crypto.randomUUID();

    if (url.pathname === "/health") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return json({ error: "method_not_allowed" }, 405, requestId);
      }
      return json({
        service: SERVICE,
        version: VERSION,
        status: "alive",
      }, 200, requestId);
    }

    if (url.pathname === "/ready") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return json({ error: "method_not_allowed" }, 405, requestId);
      }
      const state = await ready(env);
      return json({
        service: SERVICE,
        version: VERSION,
        status: state.ready ? "ready" : "not_ready",
        reason: state.reason,
      }, state.ready ? 200 : 503, requestId);
    }

    if (url.pathname.startsWith("/v1/")) {
      // Build APIs deliberately remain disabled until auth, quotas, ZIP admission,
      // D1 state transitions, R2 capabilities, and protected GitHub dispatch exist.
      return json({
        error: "build_api_not_enabled",
        message: "Build submission is disabled until the security controls are accepted.",
      }, 503, requestId);
    }

    return json({ error: "not_found" }, 404, requestId);
  },
};
