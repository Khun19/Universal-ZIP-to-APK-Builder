import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {
  SandboxUnavailableError,
  assertProductionSandboxAvailable,
  validateSandboxExecutionRequest,
  type SandboxExecutionRequest,
} from '../lib/sandbox-adapter.ts';

function request(overrides: Partial<SandboxExecutionRequest> = {}): SandboxExecutionRequest {
  return {
    schemaVersion: 1,
    command: '/usr/bin/node',
    args: ['--version'],
    cwd: '/workspace/project',
    workspaceRoot: '/workspace',
    env: { PATH: '/usr/bin:/bin', CI: '1' },
    timeoutMs: 30_000,
    resourceProfile: 'build',
    networkPolicy: 'dependency-proxy',
    ...overrides,
  };
}

test('accepts a structured argv request scoped to its workspace', () => {
  assert.doesNotThrow(() => validateSandboxExecutionRequest(request()));
});

test('rejects a cwd outside the declared workspace', () => {
  assert.throws(
    () => validateSandboxExecutionRequest(request({ cwd: '/etc' })),
    /inside the declared workspace root/,
  );
});

test('rejects shell payloads containing NUL bytes in argv', () => {
  assert.throws(
    () => validateSandboxExecutionRequest(request({ args: ['--version\0; touch /tmp/pwned'] })),
    /NUL-free strings/,
  );
});

test('rejects credential and proxy environment variables', () => {
  for (const key of ['GITHUB_TOKEN', 'AWS_SECRET_ACCESS_KEY', 'AWS_ACCESS_KEY_ID', 'HTTPS_PROXY', 'NPM_TOKEN', 'AUTH_HEADER']) {
    assert.throws(
      () => validateSandboxExecutionRequest(request({ env: { PATH: '/usr/bin', [key]: 'canary' } })),
      /Credential-bearing environment variable/,
      key,
    );
  }
});

test('rejects oversized or invalid timeout and output budgets', () => {
  assert.throws(() => validateSandboxExecutionRequest(request({ timeoutMs: 0 })), /timeout/);
  assert.throws(() => validateSandboxExecutionRequest(request({ timeoutMs: 3_600_001 })), /timeout/);
  assert.throws(() => validateSandboxExecutionRequest(request({ maxOutputBytes: 128 })), /output limit/);
});

test('rejects unsupported manifest schema and resource/network policies', () => {
  assert.throws(() => validateSandboxExecutionRequest(request({ schemaVersion: 2 as 1 })), /schema/);
  assert.throws(() => validateSandboxExecutionRequest(request({ resourceProfile: 'root' as 'build' })), /resource profile/);
  assert.throws(() => validateSandboxExecutionRequest(request({ networkPolicy: 'allow-all' as 'deny' })), /network policy/);
});


test('published JSON schema declares the same fail-closed manifest fields', () => {
  const schema = JSON.parse(fs.readFileSync(path.resolve('docs/sandbox-execution-v1.schema.json'), 'utf8'));
  assert.equal(schema.properties.schemaVersion.const, 1);
  for (const field of ['command', 'args', 'cwd', 'workspaceRoot', 'env', 'timeoutMs', 'resourceProfile', 'networkPolicy']) {
    assert.ok(schema.required.includes(field), 'schema must require ' + field);
  }
  assert.equal(schema.additionalProperties, false);
});

test('production admission is asynchronous and rejects an absent or invalid supervisor', async () => {
  const admission = assertProductionSandboxAvailable();
  assert.equal(typeof admission.then, 'function');
  const supervisorPath = '/usr/local/libexec/rz-sandbox-supervisor';
  assert.equal(path.isAbsolute(supervisorPath), true);

  if (fs.existsSync(supervisorPath)) {
    // If a helper is present, it must pass ownership, permission and live
    // self-test checks; mere file existence is never sufficient.
    await assert.doesNotReject(admission);
  } else {
    await assert.rejects(admission, (error: unknown) => {
      assert.ok(error instanceof SandboxUnavailableError);
      assert.equal(error.code, 'RZ_SANDBOX_UNAVAILABLE');
      return true;
    });
  }
});
