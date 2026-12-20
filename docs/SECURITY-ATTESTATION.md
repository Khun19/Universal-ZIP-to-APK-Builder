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

## Untrusted upload build boundary — unresolved blocker

Uploaded ZIP projects and their dependency manifests are untrusted input. The
current `lib/worker.ts` install-plan paths include pnpm commands with
`--dangerously-allow-all-builds`. This allows dependency lifecycle/build scripts
to execute and must not be described as hardened merely because lockfiles are
frozen or workspace discovery is constrained.

Before enabling general user-upload builds in a privileged or persistent worker,
the implementation must demonstrate all of the following:

- Build runs in a disposable, isolated environment with no host credentials.
- No GitHub token, signing identity, deployment secret, or privileged environment
  variable is passed into the untrusted build process.
- Dependency lifecycle scripts are denied by default and only explicitly
  reviewed/allowlisted scripts can run where technically required.
- Network egress is denied by default or restricted to documented dependency
  registries and required build endpoints.
- CPU, memory, disk, process count, and wall-clock limits are enforced.
- The upload is extracted with path traversal, symlink, archive-bomb, and
  oversized-file protections.
- Build outputs are copied out only after validation; the untrusted process
  cannot modify provenance or signing metadata after the trusted step begins.
- Regression tests prove that a malicious lifecycle script cannot read secrets,
  access the host workspace, or exfiltrate data.

Do not weaken these controls to make a fixture pass. React Native/Expo and other
framework-specific native build requirements must be tested against an explicit
allowlist in a disposable runner.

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
