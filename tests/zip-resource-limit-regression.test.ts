import { test } from 'node:test';
import assert from 'node:assert/strict';
import AdmZip from 'adm-zip';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { inspectZip, safeExtract } from '../lib/security/src/index.ts';

function tempRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'zip-resource-regression-'));
}

function createArchive(root: string, entries: Record<string, string>): string {
  const archive = new AdmZip();
  for (const [name, contents] of Object.entries(entries)) archive.addFile(name, Buffer.from(contents));
  const file = path.join(root, 'fixture.zip');
  archive.writeZip(file);
  return file;
}


// AdmZip normalizes unsafe names when writing an archive. Rewrite the fixed
// length filename bytes in both ZIP headers so the fixture contains the exact
// malicious member name that inspectZip must reject.
function rewriteZipEntryName(archivePath: string, fromName: string, toName: string): void {
  const from = Buffer.from(fromName);
  const to = Buffer.from(toName);
  assert.equal(from.length, to.length, 'ZIP fixture name rewrite must preserve header lengths');
  const bytes = fs.readFileSync(archivePath);
  let offset = 0;
  let replacements = 0;
  while ((offset = bytes.indexOf(from, offset)) !== -1) {
    to.copy(bytes, offset);
    offset += from.length;
    replacements += 1;
  }
  assert.equal(replacements, 2, 'ZIP member name must be present in local and central directory headers');
  fs.writeFileSync(archivePath, bytes);
}

const smallLimits = {
  maxBytes: 1024 * 1024,
  maxFiles: 3,
  maxCompressionRatio: 1000,
  maxUncompressedBytes: 12,
  maxEntryBytes: 8,
  maxPathDepth: 8,
};

test('independent real-ZIP fixture: successful extraction stays inside destination and preserves contents', async () => {
  const root = tempRoot();
  try {
    const archive = createArchive(root, { 'src/a.txt': 'hello', 'b.txt': 'world!' });
    const destination = path.join(root, 'out');
    const paths = await safeExtract(archive, destination, smallLimits);
    assert.deepEqual(paths.sort(), ['b.txt', 'src/a.txt']);
    assert.equal(fs.readFileSync(path.join(destination, 'src/a.txt'), 'utf8'), 'hello');
    assert.equal(fs.readFileSync(path.join(destination, 'b.txt'), 'utf8'), 'world!');
    assert.equal(fs.existsSync(path.join(root, 'src', 'a.txt')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('independent real-ZIP fixture: per-entry cap rejects and removes staging output', async () => {
  const root = tempRoot();
  try {
    const archive = createArchive(root, { 'large.bin': '123456789' });
    const destination = path.join(root, 'out');
    await assert.rejects(safeExtract(archive, destination, smallLimits), /per-entry size limit/i);
    assert.equal(fs.existsSync(destination), false);
    assert.equal(fs.readdirSync(root).some(name => name.includes('.extract-')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('independent real-ZIP fixture: aggregate cap rejects and removes staging output', async () => {
  const root = tempRoot();
  try {
    const archive = createArchive(root, { 'a.bin': '12345678', 'b.bin': '12345' });
    const destination = path.join(root, 'out');
    await assert.rejects(safeExtract(archive, destination, { ...smallLimits, maxEntryBytes: 8 }), /uncompressed size exceeds safety limit/i);
    assert.equal(fs.existsSync(destination), false);
    assert.equal(fs.readdirSync(root).some(name => name.includes('.extract-')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('independent real-ZIP fixture: entry-count limit rejects archive before extraction', async () => {
  const root = tempRoot();
  try {
    const archive = createArchive(root, { 'a.txt': 'a', 'b.txt': 'b', 'c.txt': 'c', 'd.txt': 'd' });
    await assert.rejects(inspectZip(archive, { ...smallLimits, maxFiles: 3 }), /too many entries/i);
    assert.equal(fs.existsSync(path.join(root, 'out')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('independent real-ZIP fixture: compressed archive byte cap rejects', async () => {
  const root = tempRoot();
  try {
    const archive = createArchive(root, { 'a.txt': 'payload' });
    await assert.rejects(inspectZip(archive, { ...smallLimits, maxBytes: 1 }), /upload limit/i);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});


test('independent real-ZIP fixture: compression-ratio bomb is rejected before extraction', async () => {
  const { execFileSync } = await import('node:child_process');
  const root = tempRoot();
  try {
    fs.writeFileSync(path.join(root, 'bomb.txt'), 'A'.repeat(64 * 1024));
    execFileSync('zip', ['-q', '-9', '-X', 'ratio-bomb.zip', 'bomb.txt'], { cwd: root });
    const archive = path.join(root, 'ratio-bomb.zip');
    const destination = path.join(root, 'out');
    await assert.rejects(
      inspectZip(archive, { ...smallLimits, maxCompressionRatio: 10, maxEntryBytes: 128 * 1024, maxUncompressedBytes: 128 * 1024 }),
      /compression ratio exceeds safety limit/i,
    );
    assert.equal(fs.existsSync(destination), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('independent real-ZIP fixture: parent-directory traversal is rejected', async () => {
  const root = tempRoot();
  try {
    const archive = createArchive(root, { 'safe.txt': 'blocked' });
    rewriteZipEntryName(archive, 'safe.txt', '../a.txt');
    await assert.rejects(inspectZip(archive, smallLimits), /unsafe archive path/i);
    assert.equal(fs.existsSync(path.join(root, 'outside.txt')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('independent real-ZIP fixture: absolute and Windows drive paths are rejected', async () => {
  const root = tempRoot();
  try {
    const absoluteArchive = createArchive(root, { 'safe.txt': 'blocked' });
    rewriteZipEntryName(absoluteArchive, 'safe.txt', '///a.txt');
    await assert.rejects(inspectZip(absoluteArchive, smallLimits), /unsafe archive path/i);
    fs.rmSync(absoluteArchive, { force: true });
    const driveArchive = createArchive(root, { 'safe.txt': 'blocked' });
    rewriteZipEntryName(driveArchive, 'safe.txt', 'C:/a.txt');
    await assert.rejects(inspectZip(driveArchive, smallLimits), /unsafe archive path/i);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('independent real-ZIP fixture: symbolic-link entries are rejected', async () => {
  const { execFileSync } = await import('node:child_process');
  const root = tempRoot();
  try {
    fs.writeFileSync(path.join(root, 'target.txt'), 'target');
    fs.symlinkSync('target.txt', path.join(root, 'link.txt'));
    execFileSync('zip', ['-q', '-y', 'symlink.zip', 'link.txt'], { cwd: root });
    await assert.rejects(inspectZip(path.join(root, 'symlink.zip'), smallLimits), /symbolic links and special files/i);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
