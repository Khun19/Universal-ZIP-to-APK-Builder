# Canonical Build Execution Security Boundary

Status: M1 design specification — implementation and acceptance pending  
Applies to: production ZIP-to-APK builds  
Canonical executor: GitHub Actions on Ubuntu  
Orchestration direction: Cloudflare Workers  
Artifact storage direction: Cloudflare R2

## 1. Security decision

Untrusted ZIP contents must never execute in the Cloudflare Worker, the API process, a persistent application server, or a privileged GitHub Actions control-plane job.

The production path must use a disposable Ubuntu execution environment with enforced isolation. A GitHub Actions workflow is orchestration, not by itself a sandbox. GitHub-hosted runner networking is not assumed to provide default-deny egress. The implementation must prove the selected runner's network and resource controls rather than infer them from workflow YAML or self-reported flags.

Until the controls in this document are implemented and adversarially tested, production external ZIP builds remain blocked. The existing fail-closed HTTP gate remains an interim guard, not proof that the canonical production path is protected.

## 2. Trust zones

### Zone A — Android client

- Uploads a ZIP and receives an opaque build identifier.
- Treats all server-side status as untrusted until verified against the build record.
- Downloads only an artifact authorized for that build and user.
- Contains no GitHub token, R2 account secret, runner credential, signing key, or privileged API secret.

### Zone B — Cloudflare Worker control plane

- Authenticates the user and authorizes project/build ownership.
- Enforces upload byte limits, rate limits, per-user concurrency/usage quotas, and request deadlines.
- Streams the upload to a unique, private, short-lived R2 input object; never extracts or executes it.
- Creates an immutable build record and dispatches only a validated opaque build ID plus immutable input object identity.
- Does not accept arbitrary workflow names, refs, runner labels, shell commands, callback URLs, or artifact paths from the client.
- Does not expose GitHub credentials to the client or to build execution.
- Uses a narrowly scoped dispatch credential held only in Worker secrets. It must not have repository contents write, administration, package publishing, or unrelated permissions.
- Signs or otherwise authenticates runner callbacks; callbacks are bound to build ID, attempt, expiry, and expected state transition.
- Deletes temporary input objects and expires stale build records according to a documented retention policy.

### Zone C — GitHub Actions control plane

- Workflow definitions come only from a protected, reviewed default branch/ref; the caller cannot select arbitrary workflow code or a mutable untrusted ref.
- Dispatch inputs are schema-validated and treated as untrusted identifiers, never as shell fragments.
- Permissions are explicitly minimal at workflow and job level. The untrusted build job receives no repository write permission and no application secrets.
- Actions are pinned to immutable commit SHAs and reviewed.
- Trusted orchestration steps and untrusted build execution are separated. No privileged post-build step runs on the same compromised execution host.
- Workflow logs redact identifiers and never print credentials or signed URLs.

### Zone D — Disposable Ubuntu build executor

- One build per fresh, disposable runner/VM; destroy the execution environment after completion, including failure and timeout.
- No persistent self-hosted runner reuse. If self-hosted ephemeral runners are selected, the runner controller and cloud/network configuration are part of the security boundary and require separate review.
- Run as an unprivileged UID; no Docker socket, host mounts, host home directory, SSH agent, cloud metadata credentials, or privileged device access.
- Enforce CPU, memory, process-count, disk-byte, inode, and wall-clock quotas outside the untrusted process. A timeout that only kills the parent process is insufficient; terminate the complete process tree and destroy the VM.
- Default-deny network egress enforced by the runner's network boundary/firewall, with dependency downloads routed through a controlled allowlisting proxy. If the chosen GitHub-hosted runner cannot enforce this, use an ephemeral isolated Ubuntu runner in a controlled network while retaining GitHub Actions as the canonical orchestrator.
- No signing keys or production credentials in the build environment. Signing, if required, is a separate trusted service/job after APK validation and must not expose signing material to build scripts.
- Do not trust build-produced metadata, filenames, symlinks, file modes, logs, or paths.

## 3. ZIP admission and extraction

Before dispatch:
- Enforce compressed upload size, per-user quota, rate limit, and allowed archive format.
- Reject absolute paths, parent traversal, drive/UNC paths, NUL bytes, duplicate normalized paths, case-folding collisions where relevant, symlink/hardlink entries, special files, and malformed central-directory/local-header inconsistencies.
- Enforce maximum entry count, total expanded bytes, per-entry expanded bytes, path length, and compression-ratio limits.
- Extract only into a newly created per-build workspace with no pre-existing files and no path escape.
- Never follow archive-created links during extraction.
- Preserve the original ZIP hash and record it with the build attempt.

The executor must repeat critical archive validation independently. Admission checks in the Worker are not a substitute for executor-side validation.

## 4. Input and output transfer

- R2 input objects are private, immutable per attempt, and addressed by server-generated keys. User filenames are display metadata only.
- Runner input access uses a short-lived, read-only, object-scoped capability or a trusted prefetch step that does not expose credentials to build processes.
- Do not put long-lived R2 credentials in workflow variables, build environment variables, command-line arguments, or logs.
- Output upload is performed by a trusted post-execution component after the untrusted process has stopped and the runner has been isolated/destroyed, or through a separately constrained upload channel that cannot grant access to other objects.
- Output names and paths are generated by the platform. Reject symlinks and path escapes; enforce artifact count and size limits.
- Validate APK structure, manifest/package identity when available, file size, and SHA-256 before publishing an artifact record.
- Store provenance linking input SHA-256, source analyzer/strategy version, workflow run, runner image/toolchain digest, output SHA-256, and validation result.
- Download authorization checks the authenticated owner and build state; R2 object keys are never treated as authorization.

## 5. State machine and replay protection

Allowed transitions must be explicit and monotonic, for example:
`QUEUED → ADMITTED → DISPATCHED → RUNNING → VALIDATING → SUCCESS`
or any nonterminal state to `FAILED` / `CANCELLED`.

- Every dispatch has a unique attempt ID and idempotency key.
- Duplicate dispatches and duplicate callbacks must not create multiple billable builds or overwrite a newer attempt.
- Callback authentication includes build ID, attempt ID, expiry, and a one-time nonce or equivalent replay defense.
- A stale or out-of-order callback cannot mark a build successful.
- A build is successful only after server-side APK validation and durable artifact registration.
- Cleanup failure cannot be reported as success.

## 6. Required adversarial acceptance tests

At minimum, test:
1. ZIP path traversal, absolute paths, link entries, duplicate normalized paths, malformed archives, zip bombs, excessive entry counts, and oversized files.
2. Attempts to read runner environment, workflow tokens, host files, metadata endpoints, mounted sockets, and other build workspaces.
3. Outbound DNS/HTTP/HTTPS attempts to arbitrary destinations; only explicitly approved dependency proxy destinations may succeed.
4. CPU, memory, PID, disk-byte, inode, and wall-clock exhaustion; verify hard enforcement and complete process-tree/VM cleanup.
5. Attempts to persist processes, background jobs, scheduled tasks, modified runner state, or artifacts across jobs.
6. Credential and secret scanning of process environment, filesystem, logs, and build output.
7. Forged, replayed, duplicated, expired, and out-of-order callbacks.
8. Cross-user build ID and artifact access attempts.
9. Malicious APK output, symlink output, oversized output, invalid manifest, and mismatched provenance.
10. Cleanup failures and runner termination during every pipeline stage.

Each test must capture reproducible evidence, expected denial, observed result, and the exact workflow/runner image digest.

## 7. Runner feasibility gate

Before implementation is accepted, document and demonstrate:
- Whether the selected runner is GitHub-hosted or self-hosted ephemeral.
- How network default-deny is enforced outside the build process.
- How dependency allowlisting works without allowing arbitrary egress.
- How CPU, memory, PID, disk, inode, and wall-clock limits are enforced.
- How the runner is destroyed after success, failure, timeout, and cancellation.
- Which credentials exist in each job/process boundary and why untrusted code cannot read them.

A workflow-level boolean, environment variable, container flag, or supervisor self-test assertion is not evidence. Evidence must come from independent negative tests and runner/platform configuration.

## 8. Explicitly rejected designs

- Executing uploaded ZIP contents in Cloudflare Workers.
- Treating R2 as a build executor.
- Passing client-supplied shell commands, workflow names, refs, runner labels, or arbitrary URLs to dispatch.
- Running untrusted builds on persistent shared workers or a reused self-hosted runner.
- Assuming GitHub-hosted Ubuntu runners have default-deny outbound networking.
- Giving untrusted build code repository write tokens, R2 account credentials, signing keys, or production secrets.
- Treating BullMQ/Redis plus Docker bridge networking as the approved production executor.
- Treating a successful test APK, emulator run, or workflow badge as proof of production sandbox security.

## 9. Current repository gap and M1 exit criteria

The repository currently contains a legacy BullMQ/Redis worker that invokes Docker and defaults Web builds to Docker bridge networking. It is not the approved canonical production executor. The existing HTTP upload admission gate protects that legacy HTTP route only; it does not establish the Worker-to-GitHub-Actions production path.

M1 cannot pass until:
- The canonical Worker-to-GitHub-Actions dispatch and R2 transfer path is implemented.
- The runner choice and all isolation controls above are enforced and independently verified.
- The legacy worker is removed from or technically prevented from serving as an untrusted production build path.
- Adversarial tests pass with inspectable evidence.
- Exact-head CI is green, independent security review is complete, and required device/user acceptance gates are satisfied.

Until then, external production ZIP builds must remain fail-closed.
