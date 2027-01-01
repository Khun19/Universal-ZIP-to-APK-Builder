import { test } from "node:test";
import assert from "node:assert/strict";
import AdmZip from "adm-zip";
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import * as fs from "node:fs";
import { createServer as createNetServer } from "node:net";

const enabled = process.env.RUN_HTTP_UPLOAD_INTEGRATION === "1";

async function getAvailablePort(): Promise<number> {
  const probe = createNetServer();
  await new Promise<void>((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => resolve());
  });
  const address = probe.address();
  if (!address || typeof address === "string") {
    probe.close();
    throw new Error("Could not determine an available localhost port");
  }
  const port = address.port;
  await new Promise<void>((resolve, reject) => probe.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function waitForServer(child: ChildProcess, baseUrl: string): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`HTTP server exited early with code ${child.exitCode}`);
    try {
      const response = await fetch(baseUrl + "/api/templates", { signal: AbortSignal.timeout(500) });
      if (response.status === 200) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("HTTP upload test server did not become ready");
}

function zipWithRawEntryName(name: string): Buffer {
  const nameBytes = Buffer.from(name, "utf8");
  const zip = new AdmZip();
  zip.addFile("x".repeat(nameBytes.length), Buffer.from("malicious payload"));
  const bytes = zip.toBuffer();
  const localHeader = bytes.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  const centralHeader = bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  assert.notEqual(localHeader, -1, "fixture must contain a local file header");
  assert.notEqual(centralHeader, -1, "fixture must contain a central-directory entry");
  assert.equal(bytes.readUInt16LE(localHeader + 26), nameBytes.length);
  assert.equal(bytes.readUInt16LE(centralHeader + 28), nameBytes.length);
  nameBytes.copy(bytes, localHeader + 30);
  nameBytes.copy(bytes, centralHeader + 46);
  return bytes;
}

async function uploadZip(baseUrl: string, zip: AdmZip | Buffer, name: string): Promise<{ status: number; body: any }> {
  const form = new FormData();
  const bytes = Buffer.isBuffer(zip) ? zip : zip.toBuffer();
  form.append("file", new Blob([new Uint8Array(bytes)], { type: "application/zip" }), name);
  const response = await fetch(baseUrl + "/api/upload-zip", {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(120_000),
  });
  return { status: response.status, body: await response.json() };
}

async function stopServer(server: ChildProcess): Promise<void> {
  server.kill("SIGTERM");
  await new Promise<void>((resolve) => {
    if (server.exitCode !== null || server.signalCode !== null) return resolve();
    server.once("exit", () => resolve());
    setTimeout(() => { server.kill("SIGKILL"); resolve(); }, 3_000);
  });
}

function workspaceBuildIds(): string[] {
  return fs.existsSync(".workspace")
    ? fs.readdirSync(".workspace").filter((name) => name.startsWith("zip-build-"))
    : [];
}

function uploadTempFiles(): string[] {
  return fs.existsSync(".workspace/.uploads")
    ? fs.readdirSync(".workspace/.uploads")
    : [];
}

function startStreamingUpload(baseUrl: string, name: string): {
  finish: () => void;
  response: Promise<{ status: number; body: any }>;
} {
  const url = new URL(baseUrl);
  const boundary = `----rz-${randomUUID()}`;
  const request = httpRequest({
    hostname: url.hostname,
    port: Number(url.port),
    path: "/api/upload-zip",
    method: "POST",
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
  });
  const response = new Promise<{ status: number; body: any }>((resolve, reject) => {
    request.once("error", reject);
    request.once("response", (incoming) => {
      const chunks: Buffer[] = [];
      incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
      incoming.once("error", reject);
      incoming.once("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve({ status: incoming.statusCode ?? 0, body: JSON.parse(raw) });
      });
    });
  });
  request.write(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/zip\r\n\r\n`,
  );
  request.write("partial upload");
  return {
    finish: () => request.end(`\r\n--${boundary}--\r\n`),
    response,
  };
}

async function waitForUploadDirectories(count: number): Promise<string[]> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const directories = uploadTempFiles();
    if (directories.length === count) return directories;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Expected ${count} active upload directories, found ${uploadTempFiles().length}`);
}

test("HTTP /api/upload-zip blocks safe ZIPs before extraction when the sandbox supervisor is unavailable", {
  skip: !enabled,
  timeout: 150_000,
}, async () => {
  const port = await getAvailablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const server = spawn("pnpm", ["exec", "tsx", "lib/server-http.ts"], {
    cwd: process.cwd(),
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, PORT: String(port) },
  });
  let logs = "";
  server.stdout?.on("data", (chunk) => { logs += chunk.toString(); });
  server.stderr?.on("data", (chunk) => { logs += chunk.toString(); });
  const before = workspaceBuildIds();
  try {
    await waitForServer(server, baseUrl);
    const uploadTempRoot = ".workspace/.uploads";
    fs.mkdirSync(uploadTempRoot, { recursive: true, mode: 0o700 });
    // Simulate an upgrade with a pre-existing, permissive upload root.
    fs.chmodSync(uploadTempRoot, 0o777);
    const emptyForm = new FormData();
    const emptyResponse = await fetch(baseUrl + "/api/upload-zip", {
      method: "POST",
      body: emptyForm,
      signal: AbortSignal.timeout(30_000),
    });
    assert.equal(emptyResponse.status, 400);
    assert.equal((await emptyResponse.json()).code, "ZIP_FILE_REQUIRED");
    assert.equal(fs.statSync(uploadTempRoot).mode & 0o777, 0o700, "an existing upload root must be tightened to owner-only");
    assert.deepEqual(uploadTempFiles(), [], "request without a ZIP must remove its private temporary directory");


    const malformedBoundary = `----rz-malformed-${randomUUID()}`;
    const malformedResponse = await fetch(baseUrl + "/api/upload-zip", {
      method: "POST",
      headers: { "content-type": `multipart/form-data; boundary=${malformedBoundary}` },
      body: `--${malformedBoundary}\r\nContent-Disposition: form-data; name="file"; filename="broken.zip"\r\nContent-Type: application/zip\r\n\r\ntruncated`,
      signal: AbortSignal.timeout(30_000),
    });
    assert.equal(malformedResponse.status, 400);
    assert.deepEqual(uploadTempFiles(), [], "multipart parser errors must clean the request directory before response headers arrive");
    assert.equal((await malformedResponse.json()).code, "UPLOAD_FAILED");

    const concurrentUploads = [
      startStreamingUpload(baseUrl, "concurrent-a.zip"),
      startStreamingUpload(baseUrl, "concurrent-b.zip"),
    ];
    const activeDirectories = await waitForUploadDirectories(2);
    for (const directory of activeDirectories) {
      const mode = fs.statSync(`.workspace/.uploads/${directory}`).mode & 0o777;
      assert.equal(mode, 0o700, "each active upload directory must be owner-only");
    }
    concurrentUploads.forEach((upload) => upload.finish());
    const concurrentResults = await Promise.all(concurrentUploads.map((upload) => upload.response));
    for (const result of concurrentResults) {
      assert.equal(result.status, 500);
      assert.equal(result.body?.code, "RZ_SANDBOX_UNAVAILABLE");
    }
    assert.deepEqual(uploadTempFiles(), [], "concurrent requests must each clean only their own upload directory");
    assert.deepEqual(workspaceBuildIds(), before, "concurrent rejected uploads must not create build workspaces");

    const zip = new AdmZip();
    zip.addFile("package.json", Buffer.from(JSON.stringify({
      name: "http-upload-fixture",
      private: true,
      scripts: { build: "vite build" },
      devDependencies: { vite: "^7.3.2" },
    })));
    zip.addFile("index.html", Buffer.from("<!doctype html><html><body><h1>HTTP fixture</h1></body></html>"));
    zip.addFile("vite.config.ts", Buffer.from("export default {};\\n"));
    const result = await uploadZip(baseUrl, zip, "safe-vite-fixture.zip");
    assert.equal(
      result.status,
      500,
      `safe ZIP upload must fail closed while the trusted sandbox is unavailable; body=${JSON.stringify(result.body)}, logs=${logs}`,
    );
    assert.equal(
      result.body?.code,
      'RZ_SANDBOX_UNAVAILABLE',
      "safe ZIP must be rejected by the sandbox admission gate before extraction",
    );
    assert.deepEqual(uploadTempFiles(), [], "rejected upload must remove its temporary upload file");
    assert.deepEqual(
      workspaceBuildIds(),
      before,
      "rejected safe ZIP must not create a build workspace or partial output",
    );

    // A pre-existing symlink at the upload root must reject only this request.
    const symlinkTarget = fs.mkdtempSync(`${process.cwd()}/.workspace-upload-root-target-`);
    try {
      fs.rmSync(uploadTempRoot, { recursive: true, force: true });
      fs.symlinkSync(symlinkTarget, uploadTempRoot, "dir");
      const symlinkResponse = await fetch(baseUrl + "/api/upload-zip", {
        method: "POST",
        body: new FormData(),
        signal: AbortSignal.timeout(30_000),
      });
      assert.equal(symlinkResponse.status, 500);
      assert.equal((await symlinkResponse.json()).code, "UPLOAD_STORAGE_UNAVAILABLE");
      assert.equal(fs.lstatSync(uploadTempRoot).isSymbolicLink(), true, "the unsafe upload-root symlink must not be followed or replaced");
      assert.deepEqual(fs.readdirSync(symlinkTarget), [], "no upload files may be written through the unsafe symlink");
      const healthResponse = await fetch(baseUrl + "/api/templates");
      assert.equal(healthResponse.status, 200, "unsafe upload-root setup must not terminate the HTTP server");
    } finally {
      fs.rmSync(uploadTempRoot, { force: true });
      fs.rmSync(symlinkTarget, { recursive: true, force: true });
    }
  } finally {
    await stopServer(server);
  }
});

test("HTTP /api/upload-zip rejects malicious paths before creating workspace output", {
  skip: !enabled,
  timeout: 30_000,
}, async () => {
  const port = await getAvailablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const server = spawn("pnpm", ["exec", "tsx", "lib/server-http.ts"], {
    cwd: process.cwd(),
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, PORT: String(port) },
  });
  let logs = "";
  server.stdout?.on("data", (chunk) => { logs += chunk.toString(); });
  server.stderr?.on("data", (chunk) => { logs += chunk.toString(); });
  const before = workspaceBuildIds();
  try {
    await waitForServer(server, baseUrl);
    for (const [index, unsafeName] of [
      "../outside.txt",
      "nested/../../outside.txt",
      "/absolute.txt",
      "C:/outside.txt",
      "nested\\..\\outside.txt",
      "wild/*.txt",
      "wild/[ab].txt",
    ].entries()) {
      const result = await uploadZip(baseUrl, zipWithRawEntryName(unsafeName), `malicious-${index}.zip`);
      assert.equal(result.status, 500, `${unsafeName}: ${JSON.stringify(result.body)}; logs=${logs}`);
      assert.deepEqual(uploadTempFiles(), [], `rejected upload ${JSON.stringify(unsafeName)} must remove its temporary file`);
      assert.equal(
        result.body?.code,
        'RZ_SANDBOX_UNAVAILABLE',
        `upload must fail closed before extraction when the trusted sandbox is unavailable: ${JSON.stringify(unsafeName)}`,
      );
      assert.deepEqual(
        workspaceBuildIds(),
        before,
        `rejected ZIP ${JSON.stringify(unsafeName)} must not leave a workspace or partial output`,
      );
    }
  } finally {
    await stopServer(server);
  }
});
