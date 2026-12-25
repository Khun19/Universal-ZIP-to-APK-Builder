/**
 * Production upload admission gate.
 *
 * Uploaded projects are untrusted code. This module deliberately refuses
 * production execution unless a fixed, root-owned supervisor proves every
 * required OS isolation control. There is no environment/config bypass.
 */
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';

const SUPERVISOR = '/usr/local/libexec/rz-sandbox-supervisor';
const REQUIRED_CONTROLS = [
  'namespaceIsolation',
  'cgroupCpuMemoryPidLimits',
  'hardDiskQuota',
  'defaultDenyEgress',
  'controlledRegistryProxy',
  'processTreeCleanup',
  'hostCredentialIsolation',
] as const;

export class SandboxUnavailableError extends Error {
  readonly code = 'RZ_SANDBOX_UNAVAILABLE';
  constructor(reason: string) {
    super(`Production build blocked (fail-closed): ${reason}`);
    this.name = 'SandboxUnavailableError';
  }
}

function assertTrustedSupervisorFile(): void {
  for (const directory of ['/usr', '/usr/local', '/usr/local/libexec']) {
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(directory);
    } catch {
      throw new SandboxUnavailableError(`trusted supervisor directory is missing: ${directory}`);
    }
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== 0 || (stat.mode & 0o022) !== 0) {
      throw new SandboxUnavailableError(`unsafe trusted supervisor directory: ${directory}`);
    }
  }

  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(SUPERVISOR);
  } catch {
    throw new SandboxUnavailableError(`trusted supervisor is not installed at ${SUPERVISOR}`);
  }
  if (
    !stat.isFile() || stat.isSymbolicLink() || stat.uid !== 0 ||
    (stat.mode & 0o022) !== 0 || (stat.mode & 0o4000) === 0 ||
    (stat.mode & 0o111) === 0 || (stat.mode & 0o007) !== 0
  ) {
    throw new SandboxUnavailableError('trusted supervisor ownership, permissions or executable mode are invalid');
  }
}

async function verifySupervisor(): Promise<void> {
  assertTrustedSupervisorFile();
  const output = await new Promise<string>((resolve, reject) => {
    const child = spawn(SUPERVISOR, ['self-test', '--json'], {
      cwd: '/',
      env: { PATH: '/usr/sbin:/usr/bin:/sbin:/bin', LANG: 'C.UTF-8' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      if (!settled) {
        settled = true;
        reject(new SandboxUnavailableError('trusted supervisor self-test timed out'));
      }
    }, 15_000);
    const fail = (reason: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new SandboxUnavailableError(reason));
    };
    const collect = (target: 'stdout' | 'stderr', chunk: Buffer) => {
      if (Buffer.byteLength(stdout) + Buffer.byteLength(stderr) + chunk.length > 64 * 1024) {
        child.kill('SIGKILL');
        fail('trusted supervisor self-test output exceeded its limit');
        return;
      }
      if (target === 'stdout') stdout += chunk.toString('utf8');
      else stderr += chunk.toString('utf8');
    };
    child.stdout.on('data', (chunk: Buffer) => collect('stdout', chunk));
    child.stderr.on('data', (chunk: Buffer) => collect('stderr', chunk));
    child.on('error', (error: Error) => fail(`cannot execute trusted supervisor: ${error.message}`));
    child.on('close', (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        reject(new SandboxUnavailableError(`trusted supervisor self-test failed (exit ${String(code)}): ${stderr.slice(-2000)}`));
      } else {
        resolve(stdout);
      }
    });
  });

  let report: unknown;
  try {
    report = JSON.parse(output);
  } catch {
    throw new SandboxUnavailableError('trusted supervisor self-test did not return valid JSON');
  }
  const value = report as { schemaVersion?: unknown; supervisorVersion?: unknown; controls?: Record<string, unknown> };
  if (
    value.schemaVersion !== 1 ||
    typeof value.supervisorVersion !== 'string' ||
    value.supervisorVersion.trim().length === 0 ||
    REQUIRED_CONTROLS.some((control) => value.controls?.[control] !== true)
  ) {
    throw new SandboxUnavailableError('trusted supervisor self-test did not prove every required isolation control');
  }
}

/** No env override or fallback: production uploads stay blocked until verified. */
export async function assertProductionSandboxAvailable(): Promise<void> {
  await verifySupervisor();
}
