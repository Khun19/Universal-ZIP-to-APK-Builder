import test from 'node:test';
import assert from 'node:assert/strict';
import { commandProbe, collectSandboxCapabilityReport, hasDefaultRoute } from '../scripts/sandbox-capability-audit.mjs';

test('sandbox capability audit is diagnostic and never authorizes production execution', () => {
  const report = collectSandboxCapabilityReport();
  assert.equal(report.productionReady, false);
  assert.match(report.productionReadyReason, /remains fail-closed/i);
  assert.equal(typeof report.controls.userMountPidNetworkNamespaces, 'boolean');
  assert.equal(typeof report.controls.delegatedWritableCgroupV2, 'boolean');
  assert.equal(typeof report.controls.privilegedNamespaceCreation, 'boolean');
  assert.equal(typeof report.controls.privilegedNetworkNamespaceHasNoDefaultRoute, 'boolean');
  assert.equal(typeof report.controls.privilegedCgroupRootWritable, 'boolean');
  assert.equal(typeof report.controls.privilegedCgroupCpuMemoryPidLimitsEnforced, 'boolean');
  assert.equal(typeof report.controls.boundedTmpfsByteAndInodeQuota, 'boolean');
  assert.equal(typeof report.controls.boundedLoopbackFilesystemByteAndInodeQuota, 'boolean');
  assert.equal(typeof report.controls.cgroupLimitWriteReadback, 'boolean');
  assert.equal(typeof report.controls.hardDiskQuotaMountCandidate, 'boolean');
  assert.equal(typeof report.controls.trustedSupervisorInstalled, 'boolean');
});

test('command probe reports unavailable executables without throwing', () => {
  const result = commandProbe('rz-command-that-must-not-exist', []);
  assert.equal(result.available, false);
  assert.ok(result.error);
});

test('default-route parser detects only actual IPv4 default routes', () => {
  assert.equal(hasDefaultRoute('Iface Destination Gateway Flags RefCnt Use Metric Mask\\neth0 00000000 0102A8C0 0003 0 0 100 00000000'), true);
  assert.equal(hasDefaultRoute('Iface Destination Gateway Flags RefCnt Use Metric Mask\\nlo 000000FF 00000000 0001 0 0 0 000000FF'), false);
  assert.equal(hasDefaultRoute('Iface Destination Gateway Flags RefCnt Use Metric Mask\\n'), false);
});
