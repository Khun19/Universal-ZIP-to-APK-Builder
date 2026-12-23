/**
 * Trusted Sandbox Supervisor adapter.
 *
 * The adapter accepts structured argv only. It never evaluates a command
 * string, never invokes a shell itself, and never falls back to host execution.
 * Production upload admission remains fail-closed until the installed
 * root-owned supervisor passes the full self-test and adversarial suite.
 */
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

const SUPERVISOR_PATH = '/usr/local/libexec/rz-sandbox-supervisor';
const MAX_MANIFEST_BYTES = 1024 * 1024;
const DEFAULT_MAX_OUTPUT_BYTES = 8 * 1024 * 1024;

export class SandboxUnavailableError extends Error {
  readonly code = 'RZ_SANDBOX_UNAVAILABLE';

  constructor(reason: string) {
    super(`Production build blocked (fail-closed): ${reason}`);
    this.name = 'SandboxUnavailableError';
  }
}

export class SandboxCommandError extends Error {
  readonly code = 'RZ_SANDBOX_COMMAND_FAILED';
  constructor(message: string, readonly exitCode?: number, readonly stdout = '', readonly stderr = '') {
    super(message);
    this.name = 'SandboxCommandError';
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

export type SandboxResourceProfile = 'build' | 'metadata';

export interface SandboxExecutionRequest {
  schemaVersion: 1;
  command: string;
  args: string[];
  cwd: string;
  workspaceRoot: string;
  env: Record<string, string>;
  timeoutMs: number;
  maxOutputBytes?: number;
  resourceProfile: SandboxResourceProfile;
  networkPolicy: 'deny' | 'dependency-proxy';
}

export interface SandboxExecutionResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

function isWithin(root: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative));
}

export function validateSandboxExecutionRequest(request: SandboxExecutionRequest): void {
  if (!request || request.schemaVersion !== 1) throw new TypeError('Unsupported sandbox execution manifest schema.');
  if (typeof request.command !== 'string' || !request.command.trim() || request.command.includes('\0')) {
    throw new TypeError('Sandbox command must be a non-empty executable path/name without NUL bytes.');
  }
  if (!Array.isArray(request.args) || request.args.some(arg => typeof arg !== 'string' || arg.includes('\0'))) {
    throw new TypeError('Sandbox argv must contain only NUL-free strings.');
  }
  if (!path.isAbsolute(request.cwd) || !path.isAbsolute(request.workspaceRoot) || !isWithin(request.workspaceRoot, request.cwd)) {
    throw new TypeError('Sandbox cwd must be an absolute path inside the declared workspace root.');
  }
  if (!Number.isSafeInteger(request.timeoutMs) || request.timeoutMs < 1 || request.timeoutMs > 60 * 60 * 1000) {
    throw new TypeError('Sandbox timeout must be between 1 ms and 1 hour.');
  }
  if (!['build', 'metadata'].includes(request.resourceProfile)) throw new TypeError('Unknown sandbox resource profile.');
  if (!['deny', 'dependency-proxy'].includes(request.networkPolicy)) throw new TypeError('Unknown sandbox network policy.');
  if (!request.env || typeof request.env !== 'object' || Array.isArray(request.env)) throw new TypeError('Sandbox env must be a plain string map.');
  for (const [key, value] of Object.entries(request.env)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || typeof value !== 'string' || value.includes('\0')) {
      throw new TypeError(`Invalid sandbox environment entry: ${key}`);
    }
    if (/(TOKEN|SECRET|PASSWORD|CREDENTIAL|PRIVATE_KEY|ACCESS_KEY|AUTH|PROXY)/i.test(key)) {
      throw new TypeError(`Credential-bearing environment variable is forbidden: ${key}`);
    }
  }
  const outputLimit = request.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
  if (!Number.isSafeInteger(outputLimit) || outputLimit < 1024 || outputLimit > 64 * 1024 * 1024) {
    throw new TypeError('Sandbox output limit must be between 1 KiB and 64 MiB.');
  }
}

function assertSupervisorFile(): void {
  try {
    for (const directory of ['/usr', '/usr/local', '/usr/local/libexec']) {
      const parent = fs.lstatSync(directory);
      if (!parent.isDirectory() || parent.isSymbolicLink() || parent.uid !== 0 || (parent.mode & 0o022) !== 0) {
        throw new SandboxUnavailableError('unsafe supervisor directory: ' + directory);
      }
    }
  } catch (error) {
    if (error instanceof SandboxUnavailableError) throw error;
    throw new SandboxUnavailableError('trusted supervisor directory chain is missing or unreadable');
  }
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(SUPERVISOR_PATH);
  } catch {
    throw new SandboxUnavailableError('trusted supervisor is not installed at ' + SUPERVISOR_PATH);
  }
  if (stat.isSymbolicLink() || !stat.isFile() || stat.uid !== 0 || (stat.mode & 0o022) !== 0 || (stat.mode & 0o4000) === 0 || (stat.mode & 0o111) === 0 || (stat.mode & 0o007) !== 0) {
    throw new SandboxUnavailableError('trusted supervisor ownership, file type, permissions or executable mode are invalid');
  }
}

async function verifySupervisorSelfTest(): Promise<void> {
  assertSupervisorFile();
  const result = await new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(SUPERVISOR_PATH, ['self-test', '--json'], {
      cwd: '/',
      env: { PATH: '/usr/sbin:/usr/bin:/sbin:/bin', LANG: 'C.UTF-8' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let bytes = 0;
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new SandboxUnavailableError('trusted supervisor self-test timed out'));
    }, 15_000);
    const collect = (target: 'stdout' | 'stderr', chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > 64 * 1024) {
        child.kill('SIGKILL');
        clearTimeout(timer);
        reject(new SandboxUnavailableError('trusted supervisor self-test output exceeded its limit'));
        return;
      }
      if (target === 'stdout') stdout += chunk.toString('utf8');
      else stderr += chunk.toString('utf8');
    };
    child.stdout.on('data', chunk => collect('stdout', chunk));
    child.stderr.on('data', chunk => collect('stderr', chunk));
    child.on('error', error => {
      clearTimeout(timer);
      reject(new SandboxUnavailableError(`cannot execute supervisor self-test: ${error.message}`));
    });
    child.on('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(new SandboxUnavailableError(`trusted supervisor self-test failed (exit ${String(code)}): ${stderr.slice(-2000)}`));
    });
  });

  let report: any;
  try { report = JSON.parse(result.stdout); }
  catch { throw new SandboxUnavailableError('trusted supervisor self-test did not return valid JSON'); }
  const controls = [
    'namespaceIsolation',
    'cgroupCpuMemoryPidLimits',
    'hardDiskQuota',
    'defaultDenyEgress',
    'controlledRegistryProxy',
    'processTreeCleanup',
    'hostCredentialIsolation',
  ];
  if (report?.schemaVersion !== 1 || typeof report.supervisorVersion !== 'string' ||
      controls.some(control => report.controls?.[control] !== true)) {
    throw new SandboxUnavailableError('trusted supervisor self-test did not prove every required control');
  }
}

export async function runSandboxCommand(request: SandboxExecutionRequest): Promise<SandboxExecutionResult> {
  validateSandboxExecutionRequest(request);
  await verifySupervisorSelfTest();
  const manifest = Buffer.from(JSON.stringify(request), 'utf8');
  if (manifest.length > MAX_MANIFEST_BYTES) throw new TypeError('Sandbox execution manifest exceeds the size limit.');

  return new Promise((resolve, reject) => {
    const child = spawn(SUPERVISOR_PATH, ['run', '--manifest-stdin'], {
      cwd: '/',
      env: { PATH: '/usr/sbin:/usr/bin:/sbin:/bin', LANG: 'C.UTF-8' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const outputLimit = request.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
    let stdout = '';
    let stderr = '';
    let outputBytes = 0;
    let settled = false;
    const settleError = (error: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      settleError(new SandboxCommandError(`Sandbox supervisor exceeded timeout (${request.timeoutMs} ms); supervisor cleanup status is unverified.`, undefined, stdout, stderr));
    }, request.timeoutMs + 10_000);

    const collect = (target: 'stdout' | 'stderr', chunk: Buffer) => {
      outputBytes += chunk.length;
      if (outputBytes > outputLimit) {
        child.kill('SIGKILL');
        settleError(new SandboxCommandError('Sandbox command exceeded its bounded output limit; supervisor cleanup status is unverified.', undefined, stdout, stderr));
        return;
      }
      if (target === 'stdout') stdout += chunk.toString('utf8');
      else stderr += chunk.toString('utf8');
    };
    child.stdout.on('data', chunk => collect('stdout', chunk));
    child.stderr.on('data', chunk => collect('stderr', chunk));
    child.on('error', error => settleError(new SandboxUnavailableError(`cannot launch trusted supervisor: ${error.message}`)));
    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr, exitCode: 0 });
      else reject(new SandboxCommandError(`Sandbox supervisor command failed (exit=${String(code)}, signal=${String(signal)}).`, code ?? undefined, stdout, stderr));
    });
    child.stdin.on('error', error => settleError(new SandboxUnavailableError(`cannot send execution manifest to supervisor: ${error.message}`)));
    child.stdin.end(manifest);
  });
}

/**
 * Refuse production execution until a trusted supervisor is installed and
 * verified. This admission check deliberately has no env/config override.
 */
export async function assertProductionSandboxAvailable(): Promise<void> {
  // Admission is granted only after checking the fixed root-owned helper and
  // independently exercising every mandatory control. Missing or invalid
  // helpers continue to reject the upload before any project code executes.
  await verifySupervisorSelfTest();
}

const UNTRUSTED_BUILD_ENV_KEYS = [
  'PATH', 'JAVA_HOME', 'ANDROID_HOME', 'ANDROID_SDK_ROOT',
  'ANDROID_NDK_HOME', 'NDK_HOME', 'CMAKE_HOME', 'FLUTTER_ROOT',
  'AAPT2_PATH', 'LANG', 'LC_ALL', 'TERM', 'BUILD_TIMEOUT_MS',
] as const;

/**
 * Construct a minimal environment for commands that process uploaded source.
 * Credentials, CI/GitHub tokens, cloud credentials, proxy credentials and
 * arbitrary host variables are deliberately not inherited.
 *
 * This is secret minimization only; it is NOT an OS process/container sandbox.
 */
export function createUntrustedBuildEnvironment(
  sourceEnv: NodeJS.ProcessEnv,
  projectPath: string,
  overrides: NodeJS.ProcessEnv = {},
): NodeJS.ProcessEnv {
  const runtimeRoot = path.join(path.resolve(projectPath), '.rz-build-runtime');
  const directories = {
    root: runtimeRoot,
    home: path.join(runtimeRoot, 'home'),
    tmp: path.join(runtimeRoot, 'tmp'),
    gradle: path.join(runtimeRoot, 'gradle'),
    android: path.join(runtimeRoot, 'android'),
    npm: path.join(runtimeRoot, 'npm'),
    pub: path.join(runtimeRoot, 'pub'),
  };

  for (const directory of Object.values(directories)) {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const stat = fs.lstatSync(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      throw new Error(`Unsafe build runtime directory (must be a real directory): ${directory}`);
    }
    try { fs.chmodSync(directory, 0o700); } catch { /* platform may not support chmod */ }
  }

  const environment: NodeJS.ProcessEnv = {};
  for (const key of UNTRUSTED_BUILD_ENV_KEYS) {
    const value = sourceEnv[key];
    if (value !== undefined) environment[key] = value;
  }

  const managedEnvironment = {
    HOME: directories.home,
    USERPROFILE: directories.home,
    TMPDIR: directories.tmp,
    TMP: directories.tmp,
    TEMP: directories.tmp,
    GRADLE_USER_HOME: directories.gradle,
    ANDROID_USER_HOME: directories.android,
    npm_config_cache: directories.npm,
    PUB_CACHE: directories.pub,
    CI: 'true',
  };
  Object.assign(environment, managedEnvironment, overrides);

  // Overrides may add non-managed build flags, but cannot replace the
  // selected toolchain or per-project runtime/cache locations.
  for (const key of UNTRUSTED_BUILD_ENV_KEYS) {
    const value = sourceEnv[key];
    if (value === undefined) delete environment[key];
    else environment[key] = value;
  }
  Object.assign(environment, managedEnvironment);

  // Never permit callers to reintroduce credential-like variables via overrides.
  for (const key of Object.keys(environment)) {
    if (/(TOKEN|SECRET|PASSWORD|CREDENTIAL|PRIVATE_KEY|ACCESS_KEY|AUTH|PROXY)/i.test(key)) {
      delete environment[key];
    }
  }
  return environment;
}
