# Disposable Untrusted Build Sandbox — PR #146

## Objective

Execute uploaded ZIP projects without allowing project-controlled code to
inherit the persistent builder's trust, credentials, filesystem access,
network reachability or resource budget.

This design does not make Docker a product dependency. The production boundary
should be a disposable VM/microVM or an independently operated sandbox service
with a dedicated unprivileged worker identity. A plain child process or a
directory under .workspace is not an isolation boundary.

## Trust zones

1. **Trusted API/controller** — authenticates the request, validates/extracts
   the archive, creates a one-build job, and retains all privileged credentials.
2. **Untrusted build sandbox** — installs dependencies and runs framework
   generators/build commands. It receives no signing keys, GitHub token, cloud
   credentials, host home directory, Docker/container socket or worker secrets.
3. **Trusted artifact verifier** — accepts output only after the sandbox is
   stopped, validates APK structure/package identity and calculates SHA-256.
4. **Attestation publisher** — creates provenance and signed attestation after
   trusted verification. It never runs inside the uploaded-project sandbox.

## Required sandbox contract

- One disposable isolation instance per build; destroy it after completion.
- Dedicated non-root UID, separate PID/mount/user namespaces or a VM boundary.
- Read-only toolchain mounts; only project, bounded cache and output mounts are
  writable. No host workspace or sibling job mounts.
- Explicit environment allowlist. Never pass GITHUB_TOKEN, GH_TOKEN, cloud
  credentials, signing material, arbitrary *_TOKEN, *_SECRET, credential files,
  or authenticated proxy variables.
- Network denied by default. Dependency access, when required, goes through an
  external policy proxy with a narrowly documented registry/domain allowlist.
  Proxy authentication remains on the trusted side and is not injected into
  the build process.
- Enforce CPU, memory, disk bytes/inodes, process count and wall-clock limits at
  the kernel/cgroup or VM layer. Timeout must terminate the complete process tree.
- Stop the sandbox before output transfer. Treat every output as untrusted data;
  validate it in the trusted verifier before provenance or signing.

## Dependency/network phases

Dependency resolution and framework builds may require network access. Do not
solve this by passing host proxy credentials or allowing unrestricted egress.
The runner must support a policy proxy or a controlled dependency-fetch phase.
The exact domains must be established from observed React Native, Expo, Flutter,
Gradle, Maven and Android SDK fixtures, then allowlisted explicitly. Unknown
destinations fail closed and produce an auditable denial record.

## Implemented in this PR branch

- Lifecycle scripts denied by default for supported Node package managers.
- Malicious dependency lifecycle regression fixture.
- Minimal subprocess environment helper with credential-variable stripping,
  per-project HOME/cache directories and symlink checks.
- Covered React Native install/prebuild/scaffold, Flutter, Gradle, Web/PWA and Capacitor subprocess
  paths use the sanitized environment.
- Regression tests for canary secrets, environment overrides and runtime-path
  symlink rejection.

These are defense-in-depth controls. They do not isolate the process from the
host kernel/filesystem and do not enforce network or hard resource quotas.

## Remaining implementation gates

| Gate | Required implementation | Acceptance evidence |
|---|---|---|
| Process isolation | Disposable VM/microVM or separately provisioned sandbox service | Host/sibling filesystem and process escape tests fail safely |
| Secret stripping | Complete environment and mounted-credential audit across every execution path | Canary token/credential file cannot be read |
| Network egress | Default-deny policy proxy/firewall with explicit framework allowlists | External exfiltration and unlisted-domain tests are denied |
| Resource quotas | Kernel/cgroup/VM CPU, memory, disk/inode and PID caps | Each exhaustion fixture is terminated and sandbox destroyed |
| Cleanup | Kill process tree, destroy sandbox, remove temporary data | No process, mount, cache credential or workspace leak remains |
| Trusted output | Copy artifacts after sandbox termination, validate and hash outside | Tampering/substitution tests fail |

## Release rule

The upload security gate remains **BLOCKED** until every remaining gate has an
implementation and adversarial test evidence. Do not claim complete isolation
from lifecycle-script denial or environment sanitization alone.
