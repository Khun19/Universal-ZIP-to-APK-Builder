import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createUntrustedBuildEnvironment } from '../lib/build-environment.ts';
import {
  getInstallArgs,
  getPwaWorkboxInstallArgs,
  getPwaLockfileStabilizeArgs,
} from '../lib/web-builder.ts';

test('untrusted build environment strips host credentials and uses private project caches', () => {
  const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'rz-env-security-'));
  try {
    const env = createUntrustedBuildEnvironment({
      PATH: '/usr/bin',
      JAVA_HOME: '/opt/jdk',
      ANDROID_HOME: '/opt/android-sdk',
      GITHUB_TOKEN: 'canary-gh',
      GH_TOKEN: 'canary-gh-cli',
      AWS_SECRET_ACCESS_KEY: 'canary-aws',
      GOOGLE_APPLICATION_CREDENTIALS: '/host/credentials.json',
      HTTPS_PROXY: 'https://user:password@proxy.invalid',
      HOST_CUSTOM_SECRET: 'canary-custom',
    }, projectPath, {
      EXTRA_TOKEN: 'must-not-survive',
      HTTPS_PROXY: 'https://override-user:override-password@proxy.invalid',
    });

    assert.equal(env.PATH, '/usr/bin');
    assert.equal(env.JAVA_HOME, '/opt/jdk');
    assert.equal(env.ANDROID_HOME, '/opt/android-sdk');
    for (const key of ['GITHUB_TOKEN', 'GH_TOKEN', 'AWS_SECRET_ACCESS_KEY',
      'GOOGLE_APPLICATION_CREDENTIALS', 'HTTPS_PROXY', 'HOST_CUSTOM_SECRET', 'EXTRA_TOKEN']) {
      assert.equal(env[key], undefined, `${key} must not enter the untrusted build environment`);
    }
    assert.ok(env.HOME?.startsWith(projectPath));
    assert.ok(env.GRADLE_USER_HOME?.startsWith(projectPath));
    assert.ok(env.TMPDIR?.startsWith(projectPath));
  } finally {
    fs.rmSync(projectPath, { recursive: true, force: true });
  }
});

test('web package manager and PWA install arguments deny lifecycle scripts', () => {
  const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'rz-web-policy-'));
  try {
    fs.writeFileSync(path.join(projectPath, 'package-lock.json'), '{}');
    for (const manager of ['pnpm', 'npm', 'yarn', 'bun'] as const) {
      const args = getInstallArgs(manager, projectPath);
      assert.ok(args.includes('--ignore-scripts'), `${manager} must use default-deny lifecycle policy`);
      assert.ok(!args.includes('--dangerously-allow-all-builds'));
    }
    for (const args of [getPwaWorkboxInstallArgs(), getPwaLockfileStabilizeArgs()]) {
      assert.ok(args.includes('--ignore-scripts'));
      assert.ok(!args.includes('--dangerously-allow-all-builds'));
    }
  } finally {
    fs.rmSync(projectPath, { recursive: true, force: true });
  }
});

test('build environment rejects a symlinked runtime root', () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'rz-env-link-'));
  const projectPath = path.join(parent, 'project');
  const outside = path.join(parent, 'outside');
  fs.mkdirSync(projectPath);
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, path.join(projectPath, '.rz-build-runtime'));
  try {
    assert.throws(() => createUntrustedBuildEnvironment({ PATH: '/usr/bin' }, projectPath), /Unsafe build runtime directory/);
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

test('untrusted build job cannot mint OIDC tokens or publish attestations', () => {
  const workflowPath = path.join(process.cwd(), '.github/workflows/ubuntu-m6-build-test.yml');
  const workflow = fs.readFileSync(workflowPath, 'utf8');
  const buildJob = workflow.match(/  m6-build-test:\n([\s\S]*?)(?=\n  m6-attest:)/)?.[1];
  const attestJob = workflow.match(/  m6-attest:\n([\s\S]*)$/)?.[1];

  assert.ok(buildJob, 'untrusted build job must exist');
  assert.ok(attestJob, 'separate trusted attestation job must exist');
  assert.match(workflow, /permissions:\n  contents: read\n/);
  assert.match(buildJob, /permissions:\n      contents: read/);
  assert.doesNotMatch(buildJob, /id-token:\s*write|attestations:\s*write/);
  assert.match(attestJob, /needs: m6-build-test/);
  assert.match(attestJob, /id-token:\s*write/);
  assert.match(attestJob, /attestations:\s*write/);
  assert.doesNotMatch(attestJob, /pnpm install|tsx --test|RUN_ANDROID_INTEGRATION/);
});
