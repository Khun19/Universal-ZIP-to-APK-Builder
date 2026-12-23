import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const productionExecutionFiles = [
  'lib/worker.ts',
  'lib/web-builder.ts',
  'lib/capacitor-builder.ts',
  'lib/react-native-scaffold.ts',
  'lib/build-engine/src/index.ts',
  'lib/template.ts',
];

test('all production build modules delegate subprocess execution to the sandbox adapter', () => {
  for (const relative of productionExecutionFiles) {
    const source = fs.readFileSync(path.join(root, relative), 'utf8');
    assert.ok(source.includes('sandbox-adapter.ts') || source.includes('@workspace/sandbox'), relative + ' must import the sandbox adapter package');
    assert.doesNotMatch(source, /from ['"](?:node:)?child_process['"]|require\(['"]child_process['"]\)/, relative + ' must not import child_process directly');
  }
});

test('the adapter launches only the fixed trusted supervisor path', () => {
  const source = fs.readFileSync(path.join(root, 'lib/sandbox/src/index.ts'), 'utf8');
  assert.match(source, /const SUPERVISOR_PATH = ['"]\/usr\/local\/libexec\/rz-sandbox-supervisor['"]/);
  assert.match(source, /spawn\(SUPERVISOR_PATH, \['run', '--manifest-stdin'\]/);
  assert.doesNotMatch(source, /exec\(|execSync\(|execFileSync\(/);
});

test('the readiness check cannot override the trusted supervisor path via environment', () => {
  const source = fs.readFileSync(path.join(root, 'scripts/verify-sandbox-supervisor.mjs'), 'utf8');
  assert.match(source, /const helper = ['"]\/usr\/local\/libexec\/rz-sandbox-supervisor['"]/);
  assert.doesNotMatch(source, /RZ_SANDBOX_SUPERVISOR_PATH|process\.env/);
});

test('legacy Docker worker and image entrypoint fail closed without spawning commands', () => {
  const worker = fs.readFileSync(path.join(root, 'worker/src/index.ts'), 'utf8');
  const imageEntrypoint = fs.readFileSync(path.join(root, 'docker/android-builder/run-build.mjs'), 'utf8');
  assert.match(worker, /RZ_SANDBOX_UNAVAILABLE/);
  assert.doesNotMatch(worker, /child_process|spawn\(/);
  assert.match(imageEntrypoint, /RZ_SANDBOX_UNAVAILABLE/);
  assert.doesNotMatch(imageEntrypoint, /child_process|spawn\(/);
});

test('both production upload entrypoints await sandbox admission before invoking the worker', () => {
  for (const relative of ['lib/server.ts', 'lib/server-http.ts']) {
    const source = fs.readFileSync(path.join(root, relative), 'utf8');
    const admission = source.indexOf('await assertProductionSandboxAvailable()');
    const workerInvocation = source.indexOf('await executeBuildJob(', admission);
    assert.ok(admission >= 0, relative + ' must await supervisor verification');
    assert.ok(workerInvocation > admission, relative + ' must verify the supervisor before invoking the build worker');
  }
});
