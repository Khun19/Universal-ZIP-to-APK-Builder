import { createServer, IncomingMessage, ServerResponse } from 'http';
import formidable from 'formidable';
import * as path from 'path';
import * as fs from 'fs';
import { executeBuildJob } from './worker.ts';
import { assertProductionSandboxAvailable } from './sandbox-adapter.ts';
import {
  analyzeProjectFiles,
} from './analyzer.ts';
import { determineBuildStrategy } from './strategy.ts';
import { URL } from 'url';
import { randomUUID } from 'node:crypto';
import { listTemplates, getTemplate } from './template-registry';
import { generateFromTemplate } from './template-generator';
import { handleBuildRequest } from './server.ts';

const PORT = Number(process.env.PORT || 3000);

const server = createServer((req: IncomingMessage, res: ServerResponse) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // 1. Dashboard ကို Serve လုပ်မည့်အပိုင်း
  if (req.method === 'GET' && (req.url === '/' || req.url === '/index.html')) {
    const htmlPath = path.join(process.cwd(), 'dashboard.html');
    if (fs.existsSync(htmlPath)) {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(fs.readFileSync(htmlPath));
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Dashboard not found.');
    }
    return;
  }

  // Templates list
  if (req.method === 'GET' && req.url === '/api/templates') {
    try {
      const templates = listTemplates();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(templates));
    } catch (e: any) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e?.message || 'Failed to load templates' }));
    }
    return;
  }

  // Template info
  if (req.method === 'GET' && req.url?.startsWith('/api/templates/')) {
    const parts = req.url.split('/');
    const id = parts[parts.length - 1];
    const tmpl = getTemplate(id);
    if (!tmpl) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unknown template' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(tmpl));
    return;
  }

  // POST /api/templates/:id/generate
  if (req.method === 'POST' && req.url?.startsWith('/api/templates/') && req.headers['content-type']?.includes('application/json')) {
    const parts = req.url.split('/');
    const id = parts[parts.length - 2] === 'templates' ? parts[parts.length - 1] : parts[parts.length - 1];
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', async () => {
      try {
        const parsed = JSON.parse(body || '{}');
        const projectName = parsed.projectName;
        const appName = parsed.appName;
        const packageName = parsed.packageName;
        if (!projectName) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'projectName is required' }));
          return;
        }
        const gen = await generateFromTemplate(id, { projectName, appName, packageName });
        if (!gen.success || !gen.projectPath || !gen.filePaths) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: gen.error || 'Generation failed' }));
          return;
        }

        // Now reuse the existing build pipeline
        const buildResp = await handleBuildRequest({ projectPath: gen.projectPath, filePaths: gen.filePaths, appName });
        if (buildResp.success) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Build successful', apkPath: buildResp.outputPath, logs: buildResp.logs }));
        } else {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: buildResp.error, logs: buildResp.logs }));
        }
      } catch (e: any) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e?.message || 'Unknown error' }));
      }
    });
    return;
  }

  // 2. APK ဖိုင်ကို Download ဆွဲရန် Endpoint အသစ်
  if (req.method === 'GET' && req.url?.startsWith('/api/download')) {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const apkPath = url.searchParams.get('path');
    const workspaceRoot = path.resolve(process.cwd(), '.workspace');

    let resolvedApkPath = '';
    try {
      if (apkPath) {
        resolvedApkPath = fs.realpathSync(apkPath);
      }
    } catch {
      resolvedApkPath = '';
    }

    const isInsideWorkspace =
      resolvedApkPath.startsWith(workspaceRoot + path.sep);

    if (
      isInsideWorkspace &&
      fs.existsSync(resolvedApkPath) &&
      resolvedApkPath.endsWith('.apk')
    ) {
      res.writeHead(200, {
        'Content-Type': 'application/vnd.android.package-archive',
        'Content-Disposition': 'attachment; filename="app-wrapper-debug.apk"'
      });
      const stream = fs.createReadStream(resolvedApkPath);
      stream.pipe(res);
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('APK not found or invalid path.');
    }
    return;
  }

  // 3. ZIP Upload လက်ခံမည့်အပိုင်း
  if (req.method === 'POST' && req.url === '/api/upload-zip') {
    // Isolate each multipart request so concurrent uploads cannot share or
    // delete one another's temporary files.
    const uploadTempRoot = path.resolve(process.cwd(), '.workspace', '.uploads');
    const uploadTempDir = path.join(uploadTempRoot, randomUUID());
    try {
      fs.mkdirSync(uploadTempRoot, { recursive: true, mode: 0o700 });
      const uploadTempRootStat = fs.lstatSync(uploadTempRoot);
      if (!uploadTempRootStat.isDirectory() || uploadTempRootStat.isSymbolicLink()) {
        throw new Error('Upload temporary root must be a real directory');
      }
      // mkdir's mode is ignored when the root already exists; tighten legacy roots too.
      fs.chmodSync(uploadTempRoot, 0o700);
      fs.mkdirSync(uploadTempDir, { mode: 0o700 });
    } catch {
      // Unsafe or unavailable upload storage must fail this request, not crash the server.
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Upload storage unavailable', code: 'UPLOAD_STORAGE_UNAVAILABLE' }));
      return;
    }
    const form = formidable({
      uploadDir: uploadTempDir,
      maxFileSize: 50 * 1024 * 1024,
      keepExtensions: true,
    });

    form.parse(req, async (err, fields, files) => {
      let workspaceDir: string | undefined;
      let responseStatus = 500;
      let responseBody: Record<string, unknown> = { error: 'Server Error', code: 'BUILD_REQUEST_FAILED' };
      try {
        if (err) {
          responseStatus = 400;
          responseBody = { error: 'Upload failed', code: 'UPLOAD_FAILED' };
        } else {
          const uploadedFile = Array.isArray(files.file) ? files.file[0] : files.file;
          if (!uploadedFile) {
            responseStatus = 400;
            responseBody = { error: 'No ZIP file provided', code: 'ZIP_FILE_REQUIRED' };
          } else {
            const buildId = `zip-build-${randomUUID()}`;
            workspaceDir = path.join(process.cwd(), '.workspace', buildId);

            // Reject production uploads before extracting or executing untrusted archive content.
            await assertProductionSandboxAvailable();
            console.log(`\\n📦 [${buildId}] Extracting...`);
            const filePaths = await (await import('./security/src/index.ts')).safeExtract(uploadedFile.filepath, workspaceDir);
            // Read only the root manifest through a fixed, workspace-owned path.
            // Archive entry names are untrusted input and must not be used in filesystem joins.
            const parsedPackageJson: unknown = filePaths.includes('package.json')
              ? JSON.parse(fs.readFileSync(path.join(workspaceDir, 'package.json'), 'utf8'))
              : {};
            const packageJson = parsedPackageJson && typeof parsedPackageJson === 'object' && !Array.isArray(parsedPackageJson)
              ? parsedPackageJson as Record<string, unknown>
              : {};

            console.log('🚀 Building APK...');
            const analysis = analyzeProjectFiles(filePaths, packageJson);
            if (analysis.projectType === 'Unknown') {
              throw new Error('Unable to determine project type');
            }

            const strategy = determineBuildStrategy(analysis);
            const uploadedName =
              typeof uploadedFile.originalFilename === 'string'
                ? (uploadedFile.originalFilename.toLowerCase().endsWith('.zip')
                  ? uploadedFile.originalFilename.slice(0, -4)
                  : uploadedFile.originalFilename)
                : 'GeneratedApp';
            const result = await executeBuildJob(workspaceDir, strategy, uploadedName);

            if (result.success) {
              responseStatus = 200;
              responseBody = {
                message: 'APK Build Successful',
                buildId,
                apkPath: result.outputPath,
              };
            } else {
              fs.rmSync(workspaceDir, { recursive: true, force: true });
              responseStatus = 500;
              responseBody = { error: 'APK Build Failed', code: 'APK_BUILD_FAILED', logs: result.logs };
            }
          }
        }
      } catch (error: any) {
        if (workspaceDir) {
          fs.rmSync(workspaceDir, { recursive: true, force: true });
        }
        responseStatus = 500;
        const errorCode = (error as { code?: unknown })?.code;
        responseBody = errorCode === 'RZ_SANDBOX_UNAVAILABLE'
          ? { error: 'Production build blocked', code: 'RZ_SANDBOX_UNAVAILABLE' }
          : { error: 'Server Error', code: 'BUILD_REQUEST_FAILED' };
      } finally {
        try {
          // Removing the request-owned directory also cleans partial uploads
          // left behind when multipart parsing fails or no ZIP field is present.
          fs.rmSync(uploadTempDir, { recursive: true, force: true });
        } catch {
          responseStatus = 500;
          responseBody = { error: 'Upload Cleanup Failed', code: 'UPLOAD_CLEANUP_FAILED' };
        }
      }

      // Send the response only after the request-owned upload directory is gone.
      res.writeHead(responseStatus, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(responseBody));
    });

  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
  }
});

server.listen(PORT, () => {
  console.log(`\n🚀 Server is running on http://localhost:${PORT}`);
});
