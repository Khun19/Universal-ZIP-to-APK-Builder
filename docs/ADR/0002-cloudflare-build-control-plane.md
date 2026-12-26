# ADR 0002 — Cloudflare Build Control Plane

- Status: Accepted
- Date: 2026-12-26
- Scope: External orchestration infrastructure for RZ Builder

## Context

RZ Builder needs a small authenticated control plane for build-job admission, metadata, artifact coordination, and status reporting. The canonical APK build executor remains GitHub Actions on Ubuntu. R2 is object storage only; it is not an execution environment.

The existing Node/BullMQ/Redis/Docker worker is legacy infrastructure and is not an approved production executor for untrusted ZIP archives.

## Decision

Create a dedicated Cloudflare Worker named `rz-builder-control-plane` as an external orchestration service, backed by:

- Cloudflare D1 database `rz-builder-control-plane-dev` for clients, build records, idempotency, and event metadata.
- Cloudflare R2 bucket `rz-builder-artifacts` for private input ZIPs and output APK artifacts.
- GitHub Actions on Ubuntu as the only canonical APK build executor.

This Worker is supporting infrastructure, not a fourth canonical product layer and not a build executor. It must never extract ZIP files, execute user-controlled commands, invoke Docker, or compile APKs.

## Security requirements

1. Fail closed when required bindings, authentication, quota state, or executor configuration is unavailable.
2. Never accept client-controlled workflow names, refs, runner labels, shell commands, or arbitrary dispatch parameters.
3. Dispatch only an opaque, server-created build identifier to a reviewed workflow on a protected repository ref.
4. Do not expose GitHub tokens, R2 credentials, signing keys, or other long-lived secrets to clients or untrusted build jobs.
5. Keep R2 objects private; use narrowly scoped, short-lived upload/download capabilities only after admission controls are implemented.
6. Validate ZIP metadata and enforce upload size, entry count, expanded size, compression ratio, path, and link policies before dispatch. The Worker must not perform archive extraction.
7. Treat build completion as untrusted until APK structure, application identity, SHA-256, and provenance are verified.
8. Enforce authentication, per-client quotas, idempotency, replay protection, and auditable state transitions.
9. Do not enable production build submission until the GitHub Actions dispatch path, runner isolation, and adversarial tests have passed review.

## Initial deployment boundary

The first deployed version may expose only non-sensitive health/readiness endpoints. Build submission, upload, artifact download, and dispatch routes remain disabled until their dedicated implementation and security acceptance gates pass.

## Consequences

- Cloudflare Worker, D1, and R2 are a separate orchestration/storage boundary around the canonical GitHub Actions executor.
- The legacy BullMQ/Redis/Docker worker remains non-canonical and must not be routed production traffic.
- Worker deployment success is infrastructure evidence only; it does not establish production build acceptance or M1 completion.
