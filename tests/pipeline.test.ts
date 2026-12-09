import { test } from 'node:test';
import assert from 'node:assert';
import { runBuildPipeline } from '../lib/pipeline.ts';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { execFileSync } from 'child_process';

test(
  'Runs complete end-to-end build pipeline successfully',
  { skip: process.env.RUN_ANDROID_INTEGRATION !== '1' },
  async () => {
  const buildInput = {
    buildId: 'test-build-101',
    files: [
      {
        relativePath: 'package.json',
        content: JSON.stringify({
          name: 'react-app',
          version: '1.0.0',
          type: 'module',
          scripts: { build: 'vite build' },
          dependencies: { vite: '^7.3.2' },
        }),
      },
      { relativePath: 'vite.config.ts', content: 'export default {}' },
      { relativePath: 'index.html', content: '<h1>App</h1>' }
    ]
  };

  const result = await runBuildPipeline(buildInput);

  console.log('FULL RESULT:', result);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.projectType, 'React/Vite Web App');
  assert.strictEqual(result.strategyName, 'web-wrapper');
  assert.ok(result.outputPath?.endsWith('.apk'));

  // Clean up test workspace
  const workspaceDir = path.resolve('./.workspace/test-build-101');
  if (fs.existsSync(workspaceDir)) {
    fs.rmSync(workspaceDir, { recursive: true, force: true });
  }
  },
);

test(
  'builds the tracked Vite PWA fixture into a validated Android APK',
  { skip: process.env.RUN_ANDROID_INTEGRATION !== '1', timeout: 12 * 60 * 1000 },
  async () => {
  const fixtureDir = path.resolve('./tests/fixtures/vite-pwa-project');
  const fixtureFiles = [
    'package.json',
    'index.html',
    'vite.config.js',
    'src/main.js',
    'public/icon.svg',
  ];
  const buildInput = {
    buildId: 'm4-vite-pwa-android-integration',
    files: fixtureFiles.map((relativePath) => ({
      relativePath,
      content: fs.readFileSync(path.join(fixtureDir, relativePath), 'utf8'),
    })),
  };

  const result = await runBuildPipeline(buildInput);

  assert.strictEqual(result.success, true, result.error || result.logs.join('\n'));
  assert.strictEqual(result.projectType, 'React/Vite Web App');
  assert.strictEqual(result.strategyName, 'web-wrapper');
  assert.ok(result.outputPath?.endsWith('.apk'));
  assert.ok(result.outputPath && fs.statSync(result.outputPath).size > 0);
  assert.ok(result.logs.some((log) => log.includes('PWA manifest verified')));
  assert.ok(result.logs.some((log) => log.includes('PWA service worker verified')));
  assert.ok(result.logs.some((log) => log.includes('Verified real APK')));

  const apkPath = result.outputPath as string;
  const zipEntries = execFileSync('unzip', ['-Z1', apkPath], { encoding: 'utf8' });
  assert.match(zipEntries, /^AndroidManifest\.xml$/m);

  const badging = execFileSync('aapt', ['dump', 'badging', apkPath], { encoding: 'utf8' });
  assert.match(badging, /package: name='com\.builder\.m4vitepwafixture'/);

  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(apkPath)).digest('hex');
  assert.match(sha256, /^[a-f0-9]{64}$/);
  },
);


test(
  'builds the tracked React/Vite template into a validated Android APK',
  { skip: process.env.RUN_ANDROID_INTEGRATION !== '1', timeout: 12 * 60 * 1000 },
  async () => {
    const templateDir = path.resolve('./templates/react-vite');
    const collectFiles = (directory: string, prefix = ''): Array<{ relativePath: string; content: string }> =>
      fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const relativePath = path.posix.join(prefix, entry.name);
        const absolutePath = path.join(directory, entry.name);
        if (entry.isDirectory()) return collectFiles(absolutePath, relativePath);
        return [{
          relativePath,
          content: fs.readFileSync(absolutePath, 'utf8'),
        }];
      });

    const buildInput = {
      buildId: 'm4-react-vite-template-android-integration',
      files: collectFiles(templateDir),
    };
    const result = await runBuildPipeline(buildInput);

    assert.strictEqual(result.success, true, result.error || result.logs.join('\\n'));
    assert.strictEqual(result.projectType, 'React/Vite Web App');
    assert.strictEqual(result.strategyName, 'web-wrapper');
    assert.ok(result.outputPath?.endsWith('.apk'));
    assert.ok(result.outputPath && fs.statSync(result.outputPath).size > 0);
    assert.ok(result.logs.some((log) => log.includes('Verified real APK')));

    const apkPath = result.outputPath as string;
    const zipEntries = execFileSync('unzip', ['-Z1', apkPath], { encoding: 'utf8' });
    assert.match(zipEntries, /^AndroidManifest\\.xml$/m);

    const badging = execFileSync('aapt', ['dump', 'badging', apkPath], { encoding: 'utf8' });
    assert.match(badging, /^package: name='[^']+'/m);

    const sha256 = crypto.createHash('sha256').update(fs.readFileSync(apkPath)).digest('hex');
    assert.match(sha256, /^[a-f0-9]{64}$/);
  },
);
