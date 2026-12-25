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

test('the external HTTP ZIP upload route verifies sandbox before archive extraction and build execution', () => {
  const http = fs.readFileSync(path.resolve('lib/server-http.ts'), 'utf8');
  const admission = http.indexOf('await assertProductionSandboxAvailable();');
  assert.ok(admission >= 0);
  assert.ok(admission < http.indexOf('safeExtract('));
  assert.ok(admission < http.indexOf('await executeBuildJob('));
});

test('trusted internal controller and CLI path is not incorrectly gated as an external ZIP upload', () => {
  const core = fs.readFileSync(path.resolve('lib/server.ts'), 'utf8');
  assert.doesNotMatch(core, /assertProductionSandboxAvailable/);
  assert.match(core, /await executeBuildJob\(/);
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
