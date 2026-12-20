# Trusted Sandbox Supervisor — Protocol and Acceptance Contract

Status: **SPECIFIED / IMPLEMENTATION NOT COMPLETE**

This protocol defines the privileged helper required by PR #146. It is not
evidence that a helper is installed or that production builds are isolated.

## Fixed interface

Install the supervisor at:

`/usr/local/libexec/rz-sandbox-supervisor`

The executable must be root-owned, setuid-root, non-writable by group/other,
not executable by world users, and located under root-owned non-writable
directories. The application worker must not be able to replace the helper.

Supported commands:

- `rz-sandbox-supervisor self-test --json`
- `rz-sandbox-supervisor run --manifest-stdin`

The run command reads exactly one UTF-8 JSON manifest from stdin using schema
`docs/sandbox-execution-v1.schema.json`. Unknown fields, oversized input,
invalid paths, unknown policies, unsafe environment entries, or unavailable
kernel controls must fail closed. Never accept a shell command line as the
manifest protocol; the executable and argv are separate fields.

## Self-test response

The helper must emit schema version 1 and a non-empty version string. Every
control below must be independently exercised, not inferred from the existence
of a binary, mount option, kernel feature, or configuration file:

```json
{
  "schemaVersion": 1,
  "supervisorVersion": "1.0.0",
  "controls": {
    "namespaceIsolation": true,
    "cgroupCpuMemoryPidLimits": true,
    "hardDiskQuota": true,
    "defaultDenyEgress": true,
    "controlledRegistryProxy": true,
    "processTreeCleanup": true,
    "hostCredentialIsolation": true
  }
}
```

A false, missing, unknown, or untested control makes the supervisor not ready.
The application adapter and CI readiness check require all seven controls.

## Required execution lifecycle

1. Validate the manifest, workspace identity and canonical paths. Resolve
   symlinks and prove the real working directory remains inside the real
   workspace root. Reject symlinked workspace roots and unsafe path ancestry.
2. Create a unique per-job cgroup v2 subtree before releasing the build process.
   Apply CPU, memory and PID limits; move the child into the cgroup before it
   can execute uploaded code.
3. Create isolated user, mount, PID, IPC, UTS and network namespaces. The
   process must run under a dedicated unprivileged identity. Do not expose the
   host PID namespace, host home, Docker/container sockets, credentials, or
   writable host directories.
4. Provide a minimal root filesystem. Toolchains and SDKs are mounted
   read-only. The build workspace is the only project-writable mount.
5. Create a per-job filesystem with a finite byte capacity and inode capacity.
   A bounded ext4 loopback filesystem is an acceptable candidate only when the
   helper creates, mounts, tests and destroys it per job. tmpfs and directory
   size polling are not substitutes for persistent disk quota.
6. Network is deny-by-default. For `networkPolicy=deny`, no route or usable
   egress path may exist. For `dependency-proxy`, the namespace may reach only
   a controlled registry proxy. The proxy must enforce a domain allowlist for
   npm, pnpm, Yarn, Bun, Maven/Google Maven, Gradle distributions, Flutter and
   Android SDK dependencies. Proxy credentials remain outside the build
   namespace. Unknown destinations are denied and logged.
7. Enforce the manifest timeout inside the supervisor. On completion,
   timeout, cancellation, or signal, terminate the entire cgroup, wait for
   `cgroup.events populated=0`, and refuse successful completion if any
   process remains.
8. Stop the build before copying output to the trusted verifier. Treat all
   output as untrusted. Remove temporary mounts, loop devices, cgroups,
   namespaces, proxy state and temporary files. Verify cleanup before return.

## Process and command rules

- Use argv arrays; never concatenate untrusted values into a shell command.
- If a framework intrinsically requires a shell script, the script must be a
  fixed, reviewed program shipped with the builder, with all variable inputs
  passed as separate argv values. Do not use `sh -lc` with a generated command
  string as a permanent execution interface.
- Resolve executable paths against a fixed toolchain PATH and mounted
  read-only toolchain roots. A submitted project may invoke its own
  `node_modules/.bin` tools only from inside the sandbox.
- Enforce output byte limits while streaming. Truncation or output overflow is
  a failed build and still requires complete cgroup cleanup.
- The helper must not trust environment variables to select an alternate
  helper path, disable controls, increase quotas, or change network policy.

## Adversarial acceptance matrix

| Test | Required evidence |
|---|---|
| Host credential canary | Build cannot read host environment canaries, home files, token files or proxy credentials |
| Filesystem escape | Absolute paths, `..`, symlinks, procfs tricks and mount attempts cannot access host/sibling data |
| Process escape | Forked descendants remain in the job cgroup and are killed on completion/timeout/cancel |
| CPU exhaustion | cgroup CPU limit is behaviorally observed |
| Memory exhaustion | memory limit/OOM behavior is observed and cleanup succeeds |
| PID exhaustion | pids.max blocks additional processes |
| Disk bytes | write past the filesystem capacity fails without filling host disk |
| Disk inodes | inode exhaustion is enforced independently of byte capacity |
| Network exfiltration | arbitrary IP/domain egress is denied |
| Registry access | approved dependency registries work through the controlled proxy; unlisted domains fail |
| Artifact tampering | output is copied only after teardown and independently hashed/validated |
| Supervisor tampering | symlink, wrong owner, writable mode, missing setuid bit or failed self-test is rejected |

Each test must record exact helper version, kernel, cgroup path, filesystem
type, policy, command exit status and cleanup evidence. Unit tests of manifest
validation do not count as adversarial OS-isolation evidence.

## Release gate

The current application admission gate remains unconditionally blocked.
Do not remove it until:

- the helper is implemented and installed on the actual production Worker host;
- all self-test controls are true there;
- all adversarial tests pass on that host;
- all production command call sites use the Adapter;
- CI typecheck and security/cross-framework tests pass on the exact PR head;
- the APK build, identity, provenance and attestation gates are revalidated.

GitHub-hosted runner capability probes are diagnostic only. They do not prove
that the production Worker host can install or operate this helper.
