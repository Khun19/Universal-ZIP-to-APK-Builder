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

## CI trust-boundary implementation

The Ubuntu M6 workflow now separates the build/test job from the attestation
publisher:

- The build/test job has only `contents: read`; it has no OIDC token or
  attestation-write permission.
- APKs, checksums, provenance JSON and identity-gate reports are uploaded as
  build outputs.
- A dependent, fresh Ubuntu job downloads those outputs and alone receives
  `id-token: write` and `attestations: write`.
- The attestation job does not checkout the submitted repository or execute
  uploaded project scripts; it only downloads artifacts, attests and verifies.

This reduces the risk of uploaded build code stealing the attestation job's
OIDC identity. It does not prove the APK is benign: artifact content remains
untrusted and must pass the independent identity/provenance checks. GitHub
artifact transfer is a trust boundary and should be hardened further with
checksums and immutable artifact identity before release.

**Scope limitation:** GitHub-hosted Ubuntu provides a fresh hosted runner VM
per job. The build job is therefore an ephemeral CI execution boundary, not a
per-upload VM that the product orchestrator controls. It does not provide
project-controlled network egress policy or per-build hard resource quotas.
The production worker's uploaded-project subprocesses are not yet isolated by
a VM/microVM. Do not mark the overall Sandbox Isolation gate PASS.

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

## Approved no-cost interim execution target — GitHub-hosted runner

The project has no external cloud account or self-hosted Linux host available.
Use GitHub-hosted ephemeral Ubuntu runners as the interim CI execution target;
do not provision a paid cloud resource and do not require the user to create an
OCI/AWS/GCP account for this milestone.

This is a constrained CI execution environment, not a complete hostile-code
sandbox. GitHub-hosted runner disposal reduces persistence between jobs, but
does not provide this project with a configurable default-deny egress firewall,
a policy-enforcing registry proxy, or operator-defined hard CPU/RAM/disk/inode/
PID quotas. The runner's published resource limits and GitHub platform controls
must not be represented as per-build sandbox enforcement.

### Interim controls to enforce and test

- Use GitHub-hosted Ubuntu runners only; do not fall back to a self-hosted
  runner implicitly.
- Set a finite job timeout and fail closed when it is exceeded.
- Disable checkout credential persistence and do not pass repository,
  cloud, signing or proxy credentials to build subprocesses.
- Keep the build job's GITHUB_TOKEN permissions to the minimum required.
  Attestation/OIDC write permissions must be isolated from untrusted build
  execution in a separate trusted job before this can be considered hardened.
- Preserve lifecycle-script denial and the sanitized subprocess environment.
- Terminate the complete build process tree on cancellation/timeout and verify
  cleanup; a shell timeout alone is not proof of process-tree cleanup.
- Treat generated artifacts as untrusted until an independent trusted job
  validates them.

### Explicitly unavailable in this interim mode

| Control | Interim status |
|---|---|
| Disposable GitHub-hosted job runner | Platform-provided; job-level ephemeral boundary only |
| Project-controlled default-deny egress | NOT_AVAILABLE |
| Controlled registry/dependency proxy | NOT_AVAILABLE |
| Operator-defined hard CPU/RAM/disk/inode/PID quotas | NOT_AVAILABLE |
| Verified process-tree teardown | NOT_VERIFIED until regression evidence exists |
| Full VM/microVM isolation per uploaded build | NOT_IMPLEMENTED |

### Acceptance rule

The GitHub-hosted runner is an interim cost-free execution target only. It does
not close the process-isolation, network-egress or hard-resource-quota gates.
Keep the upload security milestone **BLOCKED** until the missing controls are
implemented and adversarial regression evidence passes. Never label the
interim runner arrangement as complete sandbox isolation.


## Production Worker sandbox admission gate (fail-closed)

Both production upload entrypoints (`lib/server.ts` and `lib/server-http.ts`)
call `assertProductionSandboxAvailable()` before invoking the Worker. The
adapter deliberately rejects production upload builds while no verified OS
sandbox supervisor is integrated.
There is no environment-variable or uploaded-project override.

This is a protective admission gate, **not a completed sandbox**. It prevents
the current direct `child_process` execution path from processing uploaded
source until all controls below are enforced by one trusted supervisor:

- user, mount, PID and network namespace isolation;
- delegated cgroup v2 CPU, memory and PID limits;
- a genuine hard disk quota or per-build quota filesystem;
- default-deny egress and a controlled dependency registry proxy;
- process-tree termination on completion, timeout and cancellation, followed
  by verification that the build cgroup is empty;
- host filesystem and credential isolation.

A capability probe, PRoot, environment filtering, or GitHub-hosted job
ephemerality does not satisfy these controls. The adapter must not be changed
to admit builds merely because a helper binary exists; the helper must own
all untrusted command execution and pass adversarial regression tests.

**Current production behavior:** uploaded build requests through the production
server entrypoints are rejected with
`RZ_SANDBOX_UNAVAILABLE`. This intentionally blocks production builds until
the enforcement implementation and acceptance tests are complete.


## Capability audit evidence (diagnostic only)

The CI workflow now runs `scripts/sandbox-capability-audit.mjs` and uploads
`rz-sandbox-capability-audit` as a 14-day artifact. It records:

- whether user/mount/PID/network namespaces can be created unprivileged and through non-interactive sudo;
- whether privileged network namespaces have no default route;
- whether sudo can behaviorally enforce CPU throttling, memory OOM limits and
  PID fork limits in a child cgroup, then terminate a process tree with
  cgroup.kill and verify the cgroup is empty;
- whether a newly created network namespace has no IPv4 default route (the probe treats route presence as failure);
- whether a private mount namespace can enforce both tmpfs byte and inode limits
  (RAM-backed; requires cgroup memory limits);
- whether a bounded loopback ext4 filesystem can enforce persistent byte and
  inode exhaustion limits (finite backing image plus bounded inode count);
- cgroup v2 controllers and whether a writable delegated subtree is available;
- whether cgroup.kill is available for reliable teardown;
- root filesystem type and whether project-quota mount options are present;
- whether the trusted supervisor executable is installed.

The audit is deliberately non-authorizing: `productionReady` is always
`false`. Namespace creation alone is not sufficient. A writable cgroup controller check is not itself proof that limits were applied
to a running build; the behavioral probe improves evidence but is still not a
production supervisor or adversarial escape test. A quota mount candidate is not proof that a per-build hard quota was
created and enforced. CI evidence must be inspected before selecting the
supervisor backend. The audit also tests the privileged sudo path and a
1 MiB/16-inode tmpfs quota in a private mount namespace; these probes are
non-authorizing and do not prove the production helper is installed.

### Initial execution-environment feasibility observation

A diagnostic check in the current assistant execution container found:

- user/mount/PID/network namespace creation: PASS;
- cgroup v2 controllers `cpu`, `memory`, `pids` present: PASS;
- writable delegated cgroup v2 subtree: FAIL (cgroup root not writable);
- root filesystem: OverlayFS, not an ext4/XFS project-quota mount;
- Bubblewrap and quota administration tools: unavailable.

This is evidence about the current assistant execution container only, **not**
the production Worker host or GitHub Actions runner. It does not authorize
production builds. Hard disk quota enforcement and cgroup resource enforcement
remain blocked until the actual deployment environment provides the required
delegation and quota-capable filesystem.

### Latest privileged capability evidence — CI #744

The latest diagnostic artifact was produced by workflow run
`50613968685` on exact head
`5b7855d97c7f974b5e5ffb894820c9454f1d0abd` (artifact
`17361262511`, SHA-256
`a4e0fc3212a9fd6054d9d7711404a6e667ab9b017d364f9132955a7f48d9225e`).
The report records:

- privileged user/mount/PID/network namespace creation: PASS;
- privileged network namespace with no default route: PASS;
- behavioral cgroup CPU throttling: PASS;
- memory OOM enforcement: PASS;
- PID fork limit enforcement: PASS;
- process-tree kill using `cgroup.kill` and empty-cgroup verification: PASS;
- bounded tmpfs byte/inode quota: PASS;
- bounded loopback ext4 byte/inode quota: PASS;
- trusted supervisor installed: FAIL;
- unprivileged namespace creation and writable delegated cgroup: FAIL.

Workflow run #744 completed successfully for the diagnostic and security/unit
test job. The dependent attestation job was SKIPPED because supervisor
readiness was false; React Native APK build/provenance and signed attestation
were therefore not accepted as completed evidence. These are GitHub-hosted
runner capability observations obtained through privileged probes. They do
not establish that the production Worker host has these privileges or that a
trusted supervisor enforces them for uploaded builds.

### Production subprocess inventory — static audit

A static source audit at the same PR head found direct subprocess execution
still present in the production build call graph:

| Source | Direct execution sites observed | Current issue |
|---|---:|---|
| `lib/worker.ts` | 13 | Uses `exec` / `execFile` directly for archive inspection, tool checks, dependency installs, Expo prebuild, Flutter, Gradle and scaffolding |
| `lib/web-builder.ts` | 2 | Uses `execFileSync` for Bun detection and `execFile` for build commands |
| `lib/capacitor-builder.ts` | 2 | Uses `execFile` for Capacitor add/sync |
| `lib/react-native-scaffold.ts` | 2 | Uses `execFile` for React Native scaffolding |
| `lib/build-engine/src/index.ts` | 1 | Uses `spawn` for build execution |
| `lib/template.ts` | 2 | Uses Python `execFileSync` and Gradle signing `execSync` |

This is a targeted static inventory, not proof that every indirect or
platform-specific execution path has been found. The Worker and helper modules
have not yet been routed through a single trusted Adapter. The production
upload gate therefore remains fail-closed. Do not remove or weaken it while
any direct execution path remains.

The next implementation must first define one structured execution contract
(`argv`, validated working directory, explicit environment, timeout, resource
profile and bounded output handling), then migrate each production call site
to it. The privileged supervisor must own namespace creation, cgroup placement,
filesystem quota setup, network policy, UID drop, process-tree teardown and
cleanup verification. A shell wrapper that merely launches the existing
commands is not an acceptable adapter.

### Structured execution contract and Adapter migration

The production command contract is now defined in `lib/sandbox-adapter.ts`
as schema version 1. Each request carries:

- executable plus an argv array (the adapter does not interpolate command
  strings into its own shell);
- absolute working directory and declared workspace root, with the working
  directory required to remain inside that root;
- explicit environment map with credential/proxy-like variable names rejected;
- bounded timeout and output bytes;
- a named resource profile and either deny-network or dependency-proxy policy.

The adapter launches only the fixed
`/usr/local/libexec/rz-sandbox-supervisor` path, passes the JSON manifest on
stdin, and never falls back to direct host execution. The helper must be a
regular root-owned executable not writable by group/other. Missing or unsafe
helper state returns `RZ_SANDBOX_UNAVAILABLE`. The current production
admission function remains unconditionally fail-closed; the adapter is not
authorized merely because this contract exists.

The following build paths have been migrated to the Adapter:

- `lib/worker.ts`: Worker command invocations use the Adapter wrapper; APK
  entry inspection uses the in-process ZIP library instead of spawning
  `unzip`.
- `lib/web-builder.ts`, `lib/capacitor-builder.ts`,
  `lib/react-native-scaffold.ts`, `lib/build-engine/src/index.ts`, and
  `lib/template.ts`: command execution is delegated to the Adapter.
- The host user's `~/.android/debug.keystore` is no longer read or modified;
  Gradle's sandbox-scoped HOME is used for its standard debug keystore.

The legacy BullMQ/Docker worker and Docker image build entrypoint were found
to be additional command-execution paths outside the original Worker inventory.
They are now explicitly disabled and return
`RZ_SANDBOX_UNAVAILABLE` until a trusted supervisor owns their execution.
This is an intentional fail-closed compatibility break, not a successful
replacement build path. Docker is not treated as a required product dependency.

**Remaining limitations:** the root-owned supervisor executable has not yet
been implemented or installed. The current Worker wrapper still represents
some multi-step framework operations as an explicit `/bin/sh -lc` argv payload;
the shell runs only after the supervisor admits the request, but those
operations should be converted to direct executable/argv calls where possible.
The adapter's timeout-kill path reports cleanup as unverified if the supervisor
does not return normally. Therefore no process-isolation, resource-quota,
network-egress, process-cleanup or production-readiness gate is marked PASS.

### Adapter migration verification boundary

The source migration is not yet accepted until CI verifies typecheck, unit and
cross-framework tests, and a static execution-path audit confirms that the
only production child-process launch remaining is the fixed supervisor
invocation inside `lib/sandbox-adapter.ts`. Test fixtures and trusted
maintenance scripts are audited separately from production upload execution.

The adapter additionally requires the helper to be root-owned, setuid-root,
non-writable by group/other, and not executable by world users. Before each
command it runs `self-test --json` and requires all controls, including a
separate `controlledRegistryProxy` result, to be true. The CI readiness
checker enforces the same file-mode and control contract. This is intentionally
stricter than merely checking that a helper file exists. The helper is not
currently installed, so the production gate remains closed.

### Adapter migration CI verification — run #789

Workflow run `50615926970` verified exact PR head
`9bbc02695a0b9d2434045d35bc0d18e8feeb06da`:

- dependency installation: PASS;
- workspace TypeScript project-reference typecheck: PASS;
- M6 worker/security unit tests, structured-manifest tests and execution-path
  regression tests: PASS;
- sandbox capability audit artifact: `17361454692`, SHA-256
  `fa85610b41b82b44fe4924ad9094cb419bda30d13a201b5b647b36704dcb7de9`;
- workflow job: SUCCESS;
- React Native integration build, APK/provenance gates and attestation job:
  SKIPPED because the supervisor readiness output was false.

The run's diagnostic report shows privileged namespace creation, privileged
network namespace with no default route, behavioral cgroup CPU/memory/PID
enforcement, `cgroup.kill`, bounded tmpfs and bounded loopback ext4 byte/inode
quotas all available on that GitHub-hosted runner. In the same report,
unprivileged namespace creation and delegated writable cgroup access are
unavailable, and `trustedSupervisorInstalled=false`. The report explicitly
sets `productionReady=false`.

This confirms that the adapter migration and its CI tests pass; it does not
confirm a production supervisor. The next gate is implementation and
installation of the privileged helper, including a controlled registry proxy,
on the actual Worker host. Do not interpret the CI job's overall SUCCESS as an
APK build or Production Sandbox PASS.



### Latest exact-head capability evidence — CI #793

Workflow run `50697237390` (run #793), exact source/workflow head
`e8f1b121490bcf9ddb88f1dd6314344d87e80129`, produced artifact
`17394772711` (`rz-sandbox-capability-audit`, SHA-256
`7d6dcf2106267a4b218ccfccf13e9472582848913bc13570c4e8013653e369c3`).
The runner reported Ubuntu 24.04.5, kernel
`7.0.0-1020-azure`, x86_64, and an ext4 root filesystem.

Observed diagnostic results:

- Unprivileged user/mount/PID namespace creation: FAIL
  (`uid_map: Operation not permitted`).
- Unprivileged network namespace creation: FAIL
  (`Operation not permitted`).
- Privileged namespace and network namespace creation: PASS.
- Privileged network namespace had no default route: PASS.
- cgroup v2 controllers were present, but the normal job user had no writable
  delegated subtree and no write/readback enforcement.
- Privileged behavioral cgroup CPU throttling, memory OOM, PID limit and
  process-tree termination: PASS.
- Bounded tmpfs byte/inode quota: PASS.
- Bounded loopback ext4 byte/inode quota: PASS.
- Project hard-disk-quota mount candidate: FAIL.
- Trusted supervisor installed at the fixed path: FAIL
  (`/usr/local/libexec` did not exist).
- `productionReady`: false.

The successful privileged probes demonstrate capabilities available to the
privileged diagnostic path on this particular GitHub-hosted runner. They do
not prove that the normal build process can create or control these resources,
that the production Worker host has equivalent privileges, or that uploaded
builds are isolated. In particular, no trusted supervisor owns command
execution, resource placement, network policy, filesystem setup and teardown.
The M6 production admission gate therefore correctly remains closed.

The exact-head validation results were workspace typecheck PASS, security and
worker tests 40/40 PASS, and provenance tests 8/8 PASS. The production
readiness enforcement step failed as expected and the dependent attestation
job was skipped. No APK was produced by this run. Workflow:
https://github.com/Khun19/Universal-ZIP-to-APK-Builder/actions/runs/50697237390

### Supervisor adapter contract review — follow-up blockers

A source review of the current adapter and readiness checker identified additional
requirements that must be resolved before a privileged supervisor can be accepted.
These are review findings, not evidence that the controls are implemented.

1. **Environment override filtering:** the structured request validator
   already rejects environment keys containing `PROXY`, matching the JSON
   Schema. However, the separate `createUntrustedBuildEnvironment()` override
   filter omitted `PROXY`, allowing a caller-supplied proxy override to survive
   that helper. The override filter now rejects proxy-like keys, and the
   regression test supplies an `HTTPS_PROXY` override and verifies it is
   removed. Full schema/runtime parity (including size limits, unknown fields
   and duplicate JSON keys at the broker boundary) remains a separate
   requirement.
2. **Path resolution at the privilege boundary:** lexical containment of
   `cwd` under `workspaceRoot` is not sufficient when symlinks or mount
   changes are possible. The supervisor must resolve and validate workspace
   identity using directory file descriptors / no-follow semantics, reject
   symlink escapes, and prevent time-of-check/time-of-use replacement before
   entering the build namespace.
3. **Supervisor executable trust:** root ownership, mode bits and a successful
   self-test are necessary but not sufficient trust evidence. Installation
   must be performed by a trusted host provisioning mechanism; the deployed
   executable must have an independently verified package/build identity and
   integrity, and updates must be atomic with rollback protection. The
   self-test must not itself execute untrusted input or mutate host state.
4. **Cleanup proof:** the adapter currently kills the supervisor process on
   timeout/output overflow and explicitly reports cleanup as unverified. A
   production supervisor must own the build process tree in a killable cgroup,
   perform teardown on every exit path, and return a verifiable cleanup result.
   If the supervisor is killed or cleanup cannot be proven, the worker must
   quarantine the host/slot and must not admit another build there.
5. **Control evidence semantics:** each `self-test` control must be backed by
   behavioral tests of the active execution path, not configuration presence
   or a self-reported boolean alone. The report should identify the tested
   supervisor build, kernel/runtime, effective UID/GID, cgroup and filesystem
   backends, network policy backend, and test evidence digest.
6. **Privilege model:** the proposed setuid-root executable requires a
   documented threat model and minimal privileged code surface. Prefer a
   dedicated privileged broker/service with a narrow authenticated local IPC
   protocol and an unprivileged build supervisor where feasible. Do not ship a
   setuid helper until privilege-boundary review and adversarial tests pass.

#### Required acceptance tests before production admission

- Schema/runtime validator parity, including credential, proxy, malformed
  Unicode/NUL, oversized manifest and unknown-field cases.
- Symlink, mount replacement, workspace path race and cross-build workspace
  isolation tests.
- Helper integrity, unauthorized replacement, unsafe parent directory,
  downgrade and atomic-update tests.
- Escape attempts across user, mount, PID and network namespaces.
- Default-deny egress tests for direct IP, DNS, IPv6, UDP, loopback, metadata
  endpoints and proxy bypass; dependency access only through the approved proxy.
- Behavioral CPU, memory, disk bytes, inode, PID and wall-clock limit tests.
- Process-tree teardown on success, failure, timeout, output overflow,
  supervisor crash and worker termination, with empty-cgroup verification.
- Host credential, environment, filesystem, socket and metadata-service
  isolation tests.
- Repeated multi-tenant runs proving no cross-build state or artifact leakage.

Production admission remains fail-closed until these requirements are
implemented and independently evidenced on the actual worker host. GitHub-hosted
diagnostic capability probes and a self-test response alone do not satisfy
production acceptance.

## Sandbox Supervisor Protocol v1 — design contract (not implemented)

This section defines the required protocol boundary for a future trusted
supervisor. It is a design specification only. It does not authorize production
execution, install a helper, or change the fail-closed admission gate.

### 1. Trust architecture

The preferred deployment is a small, separately provisioned privileged broker
with a narrow local IPC endpoint and an unprivileged per-build supervisor.
Uploaded project code must never execute in the broker's privilege domain.
The broker owns only the privileged setup/teardown operations: create isolated
namespaces, create and configure the per-build cgroup, provision a bounded
workspace filesystem, apply network policy, drop privileges, terminate the
cgroup and verify cleanup.

The broker endpoint must authenticate the calling worker using OS peer
credentials and an installation-specific policy. It must reject arbitrary
callers, replayed requests and cross-tenant identifiers. The worker-to-broker
channel must be local-only and unavailable inside the build namespace. No
network-facing control endpoint is permitted.

A setuid-root executable is not the default design. If implementation
constraints require one, it needs a separate threat model, minimal audited
privileged code, compiler/build provenance, hardening flags, atomic trusted
installation and an independent security review before use.

### 2. Request contract

The worker submits one bounded UTF-8 JSON request. The protocol version is
explicit and unknown fields are rejected (no silent privilege-affecting
defaults). The request contains:

- `protocolVersion: 1`;
- a unique, unpredictable `requestId` and a worker-issued
  `tenantBuildId` used only for correlation, never as a filesystem path;
- `command` and `args[]` as executable plus argv (no implicit shell);
- `workspaceRoot` and `cwd`, resolved by the broker using directory file
  descriptors and no-follow semantics;
- explicit environment key/value pairs, validated against a shared schema and
  a strict allowlist; credential, proxy, loader-injection and runtime-control
  variables are denied;
- `timeoutMs`, `maxOutputBytes`, a named resource profile and a network
  policy (`deny` or an explicitly configured dependency proxy);
- an optional immutable toolchain profile identifier resolved by trusted host
  configuration, not by uploaded project input.

Hard upper bounds are imposed by the broker regardless of caller-supplied
values. The broker rejects oversized manifests, duplicate JSON keys, invalid
UTF-8, NUL bytes, unknown fields, unsupported protocol versions, invalid
identifiers, non-absolute paths, symlink traversal and workspace identity
changes. The broker does not accept caller-supplied host paths for cgroups,
mounts, namespaces, sockets, proxy endpoints or privileged configuration.

### 3. Transport and output channels

The adapter must use a local authenticated IPC transport to the broker. The
current direct `spawn(SUPERVISOR_PATH, ...)` implementation is a compatibility
placeholder and is not the accepted production transport.

The protocol separates build output from control evidence:
- stdout and stderr carry only bounded build-process output;
- a dedicated control channel carries exactly one bounded terminal response;
- EOF, malformed response, duplicate terminal response, missing response or
  unexpected channel closure is a protocol failure;
- output truncation is explicit and never silently treated as complete output.

The terminal response contains `protocolVersion`, `requestId`,
`supervisorBuildId`, `status`, `exitCode` (nullable where unavailable),
`timedOut`, `outputTruncated`, `cleanup`, `effectiveIdentity`,
`enforcement` and `evidenceDigest`.

`cleanup` must include `attempted`, `complete`, `cgroupEmpty`,
`mountsDetached`, `networkNamespaceReleased` and a bounded list of
cleanup failures. `complete=true` is valid only when all applicable
postconditions were independently checked. A supervisor process exit alone
is not cleanup evidence.

`effectiveIdentity` records the unprivileged build UID/GID and namespace
identities. `enforcement` records effective cgroup limits, filesystem quota
backend and limits, and active egress policy/proxy identity. It must describe
the actual build execution, not merely configured intent.

The adapter returns a successful command result only when the terminal
response is valid, the request ID matches, cleanup is complete, the cgroup is
empty, all required enforcement fields match the approved profile, and the
supervisor exit status is consistent with the reported build status. Otherwise
it returns a fail-closed sandbox error and marks the worker slot quarantined.
The current TypeScript result type does not carry this evidence and must be
extended before this protocol can be implemented.

### 4. Lifecycle and failure semantics

The broker owns the full lifecycle:

1. Authenticate and validate the request.
2. Allocate a unique build slot and immutable workspace identity.
3. Create namespaces, cgroup and bounded filesystem; apply egress policy.
4. Place the build process in the cgroup before untrusted code can execute.
5. Drop to a dedicated unprivileged UID/GID and execute argv directly.
6. Enforce CPU, memory, PID, disk bytes, inode, output and wall-clock limits.
7. On every terminal path, kill remaining processes, verify the cgroup is
   empty, detach mounts, release network state and remove ephemeral secrets.
8. Emit the terminal response only after cleanup verification.

Timeout, output overflow, worker disconnect, broker crash, malformed response,
cleanup failure or inability to prove any required control must fail closed.
If cleanup cannot be verified, the slot/host is quarantined and no subsequent
untrusted build is scheduled there until an external trusted health/recovery
operation proves it safe. The adapter must not attempt to kill only the broker
process and assume the build process tree is gone.

### 5. Self-test contract

`self-test --json` must be a non-mutating diagnostic over the installed
supervisor build and the exact execution backend. It must not run uploaded
input, change host policy, or report a control as true based only on a config
file or capability bit.

The report must include protocol and report schema versions, supervisor build
identity and integrity digest, kernel/runtime identity, broker version,
effective privilege model, namespace backend, cgroup backend, quota filesystem
backend, network policy backend, and a digest of signed/retained behavioral
test evidence. Each mandatory control is true only if a recent behavioral
probe on the same active backend verifies enforcement and teardown. Evidence
expiry or backend/configuration drift makes readiness false.

Self-test is necessary but not sufficient: production admission also requires
independent deployment attestation and the adversarial acceptance suite listed
above on the actual worker host.

### 6. Required adapter changes before protocol implementation

- Replace the direct fixed-path helper invocation with the authenticated broker
  transport selected by trusted host provisioning.
- Add a dedicated control-response channel and strict bounded decoder.
- Extend result types with status, timeout, output truncation, cleanup,
  effective identity, enforcement evidence and evidence digest.
- Make success conditional on verified cleanup and enforcement, not only
  supervisor process exit code.
- Quarantine the worker slot on ambiguous termination or cleanup failure.
- Share one generated/authoritative request schema between TypeScript runtime
  validation, broker validation and test fixtures; reject unknown fields and
  duplicate JSON keys.
- Remove implicit shell execution from all production command requests. Every
  build operation must use direct executable/argv or an explicitly reviewed
  fixed tool wrapper inside the isolated environment.

### 7. Protocol acceptance gate

Protocol v1 is not accepted until tests cover valid round trips; malformed,
oversized and replayed requests; peer-authentication failures; duplicate and
missing control responses; stdout/stderr floods; timeouts; broker and worker
crashes; cleanup failure; cgroup non-empty state; mount detach failure; network
policy bypass; cross-tenant workspace access; and evidence/profile mismatch.
Tests must prove that every failure leaves the production admission gate
closed and quarantines any worker slot whose cleanup cannot be verified.

No production supervisor implementation, setuid helper, privileged host
configuration or production admission change is included in this documentation
milestone.
