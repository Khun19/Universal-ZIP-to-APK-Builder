# Production Untrusted-Build Admission Gate

Status: **FAIL-CLOSED / PRODUCTION BUILDS BLOCKED**

Uploaded ZIP projects are untrusted input. Production upload entrypoints must not
extract or execute project-controlled content unless the fixed root-owned
`/usr/local/libexec/rz-sandbox-supervisor` passes its JSON self-test.

The supervisor must independently prove all of these controls:

- User, mount, PID and network namespace isolation.
- Enforced cgroup v2 CPU, memory and PID limits.
- Hard per-build disk and inode quota.
- Default-deny network egress with a controlled dependency registry proxy.
- Complete process-tree termination and verified cleanup.
- Host filesystem and credential isolation.

The admission gate applies to the external HTTP ZIP-upload endpoint before archive extraction. Trusted repository CLI fixtures and internal generated-template builds are not classified as anonymous ZIP uploads. The gate has no environment-variable override and never falls back to direct host execution for the external upload endpoint. Missing helpers, unsafe ownership/permissions, malformed
self-test output, missing controls, or failed self-tests reject the upload.

This milestone adds the protective admission gate only. It does **not** claim
that the supervisor or any OS isolation control has been implemented. Production
builds remain unavailable until a trusted supervisor is installed and its
adversarial acceptance suite passes. Do not merge this gate as a production
feature without the exact-head CI and security evidence.
