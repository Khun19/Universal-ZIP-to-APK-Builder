#!/usr/bin/env node
/**
 * Admit native integration builds only when a root-owned trusted supervisor
 * reports every mandatory control active. This is a readiness check, not a
 * substitute for the supervisor or a way to bypass the production gate.
 */
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const helper = process.env.RZ_SANDBOX_SUPERVISOR_PATH || '/usr/local/libexec/rz-sandbox-supervisor';
const required = [
  'namespaceIsolation',
  'cgroupCpuMemoryPidLimits',
  'hardDiskQuota',
  'defaultDenyEgress',
  'controlledRegistryProxy',
  'processTreeCleanup',
  'hostCredentialIsolation',
];

function reject(reason) {
  console.error(`SANDBOX_SUPERVISOR_NOT_READY: ${reason}`);
  process.exitCode = 1;
}

try {
  for (const directory of ['/usr', '/usr/local', '/usr/local/libexec']) {
    const parent = fs.lstatSync(directory);
    if (!parent.isDirectory() || parent.isSymbolicLink() || parent.uid !== 0 || (parent.mode & 0o022) !== 0) {
      throw new Error(`unsafe supervisor directory: ${directory}`);
    }
  }
  const stat = fs.lstatSync(helper);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('helper must be a regular non-symlink file');
  if (stat.uid !== 0) throw new Error('helper must be owned by root');
  if ((stat.mode & 0o022) !== 0) throw new Error('helper must not be group/world writable');
  if ((stat.mode & 0o4000) === 0) throw new Error('helper must have the root setuid bit so the trusted worker can request privileged isolation');
  if ((stat.mode & 0o111) === 0 || (stat.mode & 0o007) !== 0) throw new Error('helper must be executable and inaccessible to world users');

  const result = spawnSync(helper, ['self-test', '--json'], {
    encoding: 'utf8',
    timeout: 15000,
    maxBuffer: 1024 * 1024,
    env: { PATH: '/usr/sbin:/usr/bin:/sbin:/bin', LANG: 'C', LC_ALL: 'C' },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`self-test exited ${result.status}: ${(result.stderr || '').slice(-2000)}`);

  const report = JSON.parse(result.stdout);
  if (report.schemaVersion !== 1 || typeof report.supervisorVersion !== 'string') {
    throw new Error('unsupported self-test report schema');
  }
  if (!report.controls || required.some((key) => report.controls[key] !== true)) {
    const failed = required.filter((key) => report.controls?.[key] !== true);
    throw new Error(`mandatory controls not verified: ${failed.join(', ')}`);
  }
  console.log(JSON.stringify({ ready: true, supervisorVersion: report.supervisorVersion, controls: report.controls }));
} catch (error) {
  reject(error instanceof Error ? error.message : String(error));
}
