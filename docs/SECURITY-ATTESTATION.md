# M6 Artifact Attestation and Build Security Gate

## Purpose

Define the minimum evidence required before an M6 APK can be treated as a trusted,
device-test-eligible build. A checksum proves byte identity; it does not prove who
built the APK or which workflow produced it. The GitHub artifact attestation is
the cryptographic provenance layer.

## Signed provenance

The M6 build workflow must:

1. Build the APK from the exact workflow source revision.
2. Generate the existing `provenance.json` and SHA-256 checksum.
3. Generate a GitHub build-provenance attestation for each APK subject.
4. Verify each attestation in the same workflow using GitHub CLI.
5. Fail closed if attestation generation or verification fails.

Required workflow permissions are limited to:

- `contents: read`
- `id-token: write` — obtain the GitHub OIDC identity for signing.
- `attestations: write` — publish the build-provenance attestation.

Do not grant `contents: write`, `packages: write`, or repository administration
permissions to the build job unless a separately reviewed requirement exists.

## Independent verification requirements

A release/device-acceptance verifier must independently check:

- Attestation subject digest equals the APK SHA-256 calculated locally.
- Attestation repository identity equals this repository.
- Attestation workflow identity is the approved M6 build workflow.
- Attested source revision equals the expected source commit.
- Attestation belongs to the expected workflow run and attempt.
- The artifact has not been substituted after attestation.
- The APK package ID and APK identity gate report match the intended fixture.

A local checksum match alone is not a substitute for these checks.

## Untrusted upload build boundary

Uploaded ZIP projects and dependency manifests are untrusted input. The worker
currently denies package lifecycle scripts by default for npm, pnpm, Yarn and
Bun installs. It also constructs a minimal subprocess environment through the shared
build-environment helper for React Native dependency install, Expo prebuild,
React Native scaffold and JS bundle, Flutter, Gradle, Web/PWA and Capacitor
build paths. Web/PWA dependency and Workbox helper installs also use the
lifecycle-script default-deny flag. The environment allowlist excludes
GitHub/cloud credentials, arbitrary host variables and proxy credentials, and
places HOME and tool caches under a per-project runtime directory.

These controls are defense-in-depth, not a complete sandbox. A child process
launched by the persistent worker still shares the worker's host kernel, user
identity and filesystem permissions. The current implementation does not yet
enforce a separate process namespace/container/VM, network egress policy, or
hard CPU/memory/disk/PID quotas. A wall-clock command timeout is not a
substitute for those limits.

Before general uploaded-project builds are treated as isolated, the production
execution path must use a disposable per-build isolation boundary (prefer an
ephemeral VM/microVM or a separately provisioned unprivileged sandbox service;
do not require Docker as a product dependency). The sandbox contract must:

- Run uploaded project commands under a dedicated unprivileged identity with
  no access to the builder host filesystem, sockets, credentials or other jobs.
- Mount only the extracted project, required read-only toolchains and a bounded
  writable output/cache area. Destroy the environment after each build.
- Pass only an explicit non-secret environment allowlist. The trusted controller
  must retain all signing, attestation and deployment identities outside it.
- Deny network egress by default. If dependency/build downloads are required,
  route them through a policy-enforcing proxy with documented registry/domain
  allowlists; never expose proxy credentials to the build process.
- Enforce CPU time, memory, disk/inode, PID/process-count and wall-clock limits
  at the VM/hypervisor or kernel/cgroup boundary. Kill the entire process tree
  when any limit is exceeded.
- Copy outputs to a trusted controller only after the sandbox is stopped; validate
  APK structure and digest there, then create provenance and sign/attest outside
  the untrusted environment.

A local child-process wrapper, a working-directory boundary, environment
sanitization, ulimit alone, or --ignore-scripts alone must never be described
as equivalent to this sandbox contract. Framework-specific network requirements
must be tested against explicit egress policy fixtures.

### Current implementation status

| Control | Current evidence | Status |
|---|---|---|
| Lifecycle script denial | npm/pnpm/Yarn/Bun install commands use --ignore-scripts; malicious marker regression test | Implemented; CI verification required |
| Secret minimization | createUntrustedBuildEnvironment; canary-secret and symlink-path tests | Implemented in covered build subprocess paths; CI verification required |
| Process isolation | No per-build VM/kernel sandbox integration | Not implemented |
| Network egress | No enforcing proxy/firewall policy in worker execution path | Not implemented |
| Resource quotas | Command wall-clock timeout exists; no hard CPU/RAM/disk/PID enforcement | Partial |
| Trusted signing boundary | Attestation occurs in CI after build output creation; production controller boundary still needs proof | Partial |

Do not mark the upload security gate PASS until the process, network and resource
controls have enforceable implementations and adversarial regression evidence.
M6 remains blocked while any required gate is pending.
## Acceptance gate

| Gate | Required evidence |
|---|---|
| APK checksum | Local SHA-256 equals provenance and attestation subject digest |
| Signed provenance | GitHub artifact attestation exists and verifies |
| Identity | Approved repository, workflow, source SHA, run ID and attempt |
| APK identity | Package ID and structure validation pass |
| Upload isolation | No secrets or privileged credentials exposed to uploaded code |
| Dependency scripts | Default-deny policy plus tested allowlist |
| Network boundary | Enforced egress policy with regression evidence |
| Resource limits | Enforced limits with test evidence |
| Security regression | Malicious fixture tests pass |

M6 must remain blocked for final acceptance while any required gate is pending.
The attestation workflow change does not, by itself, resolve the untrusted-build
execution boundary.
