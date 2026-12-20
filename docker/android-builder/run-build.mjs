/**
 * Legacy Docker image entrypoint intentionally disabled.
 *
 * Uploaded project commands must be launched by the trusted Sandbox
 * Supervisor adapter. This image entrypoint has no verified namespace,
 * cgroup, quota, egress-policy or process-tree cleanup integration and must
 * not execute untrusted build scripts.
 */
throw new Error(
  "RZ_SANDBOX_UNAVAILABLE: legacy Docker build entrypoint is disabled; " +
  "use the trusted Sandbox Supervisor execution path.",
);
