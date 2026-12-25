import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { assertProductionSandboxAvailable, SandboxUnavailableError } from '../lib/sandbox-adapter.ts';

test('production upload admission fails closed without a trusted supervisor', async () => {
  await assert.rejects(
    () => assertProductionSandboxAvailable(),
    (error: unknown) => {
      assert.ok(error instanceof SandboxUnavailableError);
      assert.equal(error.code, 'RZ_SANDBOX_UNAVAILABLE');
      return true;
    },
  );
});

test('both production upload entrypoints verify sandbox before project build execution', () => {
  const core = fs.readFileSync(path.resolve('lib/server.ts'), 'utf8');
  const http = fs.readFileSync(path.resolve('lib/server-http.ts'), 'utf8');
  assert.ok(core.indexOf('await assertProductionSandboxAvailable();') >= 0);
  assert.ok(core.indexOf('await assertProductionSandboxAvailable();') < core.indexOf('await executeBuildJob('));
  assert.ok(http.indexOf('await assertProductionSandboxAvailable();') >= 0);
  assert.ok(http.indexOf('await assertProductionSandboxAvailable();') < http.indexOf('safeExtract('));
  assert.ok(http.indexOf('await assertProductionSandboxAvailable();') < http.indexOf('await executeBuildJob('));
});

test('sandbox supervisor path and mandatory control list cannot be overridden by environment', () => {
  const source = fs.readFileSync(path.resolve('lib/sandbox-adapter.ts'), 'utf8');
  assert.match(source, /const SUPERVISOR = '\/usr\/local\/libexec\/rz-sandbox-supervisor'/);
  assert.match(source, /namespaceIsolation/);
  assert.match(source, /cgroupCpuMemoryPidLimits/);
  assert.match(source, /hardDiskQuota/);
  assert.match(source, /defaultDenyEgress/);
  assert.match(source, /controlledRegistryProxy/);
  assert.match(source, /processTreeCleanup/);
  assert.match(source, /hostCredentialIsolation/);
  assert.doesNotMatch(source, /RZ_SANDBOX_SUPERVISOR_PATH|process\.env/);
});
