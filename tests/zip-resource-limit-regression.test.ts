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
    assert.throws(() => new AdmZip(archive) && undefined, /never/); // archive is parseable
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
