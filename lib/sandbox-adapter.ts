/**
 * Production sandbox admission gate.
 *
 * IMPORTANT: this is deliberately fail-closed. The current Worker still has
 * direct child_process call sites and no verified OS supervisor is installed.
 * Environment sanitization, PRoot, a disposable CI job, or a capability probe
 * is not an acceptable substitute for process/filesystem/network/resource
 * isolation. Do not add an environment-variable bypass.
 *
 * This module becomes the single admission point for the production adapter.
 * It must only be changed to admit builds after the supervisor actually owns
 * command execution and its adversarial tests prove every required control.
 */
export class SandboxUnavailableError extends Error {
  readonly code = 'RZ_SANDBOX_UNAVAILABLE';

  constructor(reason: string) {
    super(`Production build blocked (fail-closed): ${reason}`);
    this.name = 'SandboxUnavailableError';
  }
}

export const REQUIRED_SANDBOX_CONTROLS = [
  'user/mount/pid/network namespace isolation',
  'delegated cgroup v2 CPU, memory and PID limits',
  'hard disk quota or per-build quota filesystem',
  'default-deny egress with a controlled dependency registry proxy',
  'complete process-tree termination and verified cleanup',
  'host filesystem and credential isolation',
] as const;

/**
 * Refuse production execution until a trusted supervisor is integrated.
 * This function intentionally has no env/config override: untrusted project
 * data must never be able to disable the security gate.
 */
export function assertProductionSandboxAvailable(): never {
  throw new SandboxUnavailableError(
    'no verified sandbox supervisor is integrated; required controls: ' +
    REQUIRED_SANDBOX_CONTROLS.join('; '),
  );
}
