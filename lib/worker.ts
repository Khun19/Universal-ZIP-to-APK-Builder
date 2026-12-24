import { exec, execFile } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { BuildStrategy } from './strategy.ts';
import { generateReactNativeAndroidScaffold } from './react-native-scaffold.ts';
import { injectAndroidWrapper } from './template.ts';
import { buildWebProject, findWebProjectRoot } from './web-builder.ts';
import { syncCapacitorAndroid } from './capacitor-builder.ts';
import { parseBuildTimeoutMs } from '@workspace/shared';

const execAsync = promisify(exec);
const execFileAsync = promisify(execFile);
const BUILD_TIMEOUT_MS = parseBuildTimeoutMs(process.env.BUILD_TIMEOUT_MS);

export interface BuildJobResult {
  success: boolean;
  logs: string[];
  outputPath?: string;
  error?: string;
}

/**
 * Recursively find every *.apk file under a directory.
 */
function findApks(directory: string): string[] {
  if (!fs.existsSync(directory)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) results.push(...findApks(full));
    else if (entry.name.endsWith('.apk')) results.push(full);
  }
  return results;
}

export interface NodeInstallPlan {
  command: string;
  cwd: string;
}

function isPathInsideDirectory(directory: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(directory), path.resolve(candidate));
  return relative === '' || (
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

/**
 * Uploaded projects are extracted directly into a child of .workspace. Treat
 * that path as an isolation boundary without depending on host-repository files.
 */
function isBuilderStagedProject(projectPath: string): boolean {
  const resolvedProjectPath = path.resolve(projectPath);
  const stagingDirectory = path.dirname(resolvedProjectPath);
  return path.basename(stagingDirectory) === '.workspace';
}

/**
 * Resolve a pnpm workspace root, optionally stopping at a validated project
 * boundary. A submitted pnpm-workspace.yaml is authoritative; host ancestors
 * are never considered when the caller supplies the extraction boundary.
 */
export function findPnpmWorkspaceRoot(
  projectPath: string,
  boundaryRoot?: string,
): string | undefined {
  let current = path.resolve(projectPath);
  const resolvedBoundary = boundaryRoot ? path.resolve(boundaryRoot) : undefined;
  if (resolvedBoundary && !isPathInsideDirectory(resolvedBoundary, current)) {
    return undefined;
  }

  let workspaceRoot: string | undefined;
  for (let depth = 0; depth <= 4; depth += 1) {
    if (
      fs.existsSync(path.join(current, 'pnpm-workspace.yaml')) &&
      (!resolvedBoundary || isPathInsideDirectory(resolvedBoundary, current))
    ) {
      workspaceRoot = current;
    }

    if (resolvedBoundary && current === resolvedBoundary) break;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  return workspaceRoot;
}

export function nodeInstallCommand(projectPath: string): NodeInstallPlan {
  const resolvedProjectPath = path.resolve(projectPath);
  const isStagedProject = isBuilderStagedProject(resolvedProjectPath);
  // The extraction directory is the validated boundary for uploaded files.
  // Tracked fixture packages still discover their owning repository workspace.
  const workspaceRoot = findPnpmWorkspaceRoot(
    resolvedProjectPath,
    isStagedProject ? resolvedProjectPath : undefined,
  );

  if (isStagedProject) {
    if (fs.existsSync(path.join(resolvedProjectPath, 'pnpm-lock.yaml'))) {
      // pnpm otherwise walks above the extraction boundary and adopts the
      // builder's workspace/lockfile. Keep a workspace only when the upload
      // itself declares one at its validated root.
      const ignoreParentWorkspace = workspaceRoot !== resolvedProjectPath;
      return {
        command: 'pnpm install --config.node-linker=hoisted --frozen-lockfile --dangerously-allow-all-builds' +
          (ignoreParentWorkspace ? ' --ignore-workspace' : ''),
        cwd: resolvedProjectPath,
      };
    }
    if (fs.existsSync(path.join(resolvedProjectPath, 'yarn.lock'))) {
      return { command: 'yarn install --frozen-lockfile', cwd: resolvedProjectPath };
    }
    if (fs.existsSync(path.join(resolvedProjectPath, 'bun.lockb')) || fs.existsSync(path.join(resolvedProjectPath, 'bun.lock'))) {
      return { command: 'bun install', cwd: resolvedProjectPath };
    }
    return { command: 'npm install --no-audit --no-fund', cwd: resolvedProjectPath };
  }
  const workspaceLockfile = workspaceRoot
    ? path.join(workspaceRoot, 'pnpm-lock.yaml')
    : undefined;

  // A workspace package/fixture does not need its own lockfile. When the
  // owning pnpm workspace has a lockfile, install from that root so workspace
  // dependencies and hoisted Metro resolution remain consistent.
  if (workspaceRoot && workspaceLockfile && fs.existsSync(workspaceLockfile)) {
    return {
      command:
        'pnpm install --config.node-linker=hoisted --frozen-lockfile --dangerously-allow-all-builds',
      cwd: workspaceRoot,
    };
  }

  if (fs.existsSync(path.join(projectPath, 'pnpm-lock.yaml'))) {
    return {
      command: 'pnpm install --config.node-linker=hoisted --frozen-lockfile --dangerously-allow-all-builds',
      cwd: projectPath,
    };
  }

  if (fs.existsSync(path.join(projectPath, 'yarn.lock'))) {
    return { command: 'yarn install --frozen-lockfile', cwd: projectPath };
  }

  if (fs.existsSync(path.join(projectPath, 'bun.lockb')) || fs.existsSync(path.join(projectPath, 'bun.lock'))) {
    return { command: 'bun install', cwd: projectPath };
  }

  return { command: 'npm install --no-audit --no-fund', cwd: projectPath };
}

function isAndroidProject(directory: string): boolean {
  return (
    fs.existsSync(path.join(directory, 'app')) &&
    (fs.existsSync(path.join(directory, 'settings.gradle')) ||
      fs.existsSync(path.join(directory, 'settings.gradle.kts')))
  );
}

/**
 * Accept both a Gradle project at the ZIP root and projects nested under
 * android/ or a single top-level directory.
 */
function findAndroidProjectRoot(projectPath: string): string | undefined {
  if (isAndroidProject(projectPath)) return projectPath;

  const androidPath = path.join(projectPath, 'android');
  if (isAndroidProject(androidPath)) return androidPath;

  const queue: Array<{ directory: string; depth: number }> = [
    { directory: projectPath, depth: 0 },
  ];

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || current.depth >= 2) continue;

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current.directory, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (
        !entry.isDirectory() ||
        entry.name === 'node_modules' ||
        entry.name === '.gradle' ||
        entry.name === 'build'
      ) {
        continue;
      }

      const child = path.join(current.directory, entry.name);
      if (isAndroidProject(child)) return child;
      queue.push({ directory: child, depth: current.depth + 1 });
    }
  }

  return undefined;
}

/**
 * Termux ships a native AAPT2 binary that must be selected explicitly for
 * Android Gradle Plugin builds. Apply the same override to existing native
 * projects as the generated WebView template uses.
 */
export function ensureAapt2Override(androidProjectPath: string): boolean {
  const configuredAapt2 =
    process.env.AAPT2_PATH || '/data/data/com.termux/files/usr/bin/aapt2';

  if (!fs.existsSync(configuredAapt2)) return false;

  const propertiesPath = path.join(androidProjectPath, 'gradle.properties');
  const current = fs.existsSync(propertiesPath)
    ? fs.readFileSync(propertiesPath, 'utf8')
    : '';
  const overrideLine = `android.aapt2FromMavenOverride=${configuredAapt2}`;
  const lines = current.split(/\r?\n/);
  const overrideIndex = lines.findIndex((line) =>
    line.trim().startsWith('android.aapt2FromMavenOverride='),
  );

  if (overrideIndex >= 0) {
    lines[overrideIndex] = overrideLine;
  } else {
    while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
    lines.push(overrideLine);
  }

  fs.writeFileSync(propertiesPath, `${lines.join('\n')}\n`);
  return true;
}

/**
 * Some native projects define a custom debug signing config that expects
 * debug.keystore at the Gradle root instead of Android's usual ~/.android
 * location. Make that existing local debug keystore available without
 * changing the project's signing configuration.
 */
export function ensureReferencedDebugKeystore(
  androidProjectPath: string,
): boolean {
  const expectedPath = path.join(androidProjectPath, 'debug.keystore');
  if (fs.existsSync(expectedPath)) return true;

  const gradleFiles = [
    path.join(androidProjectPath, 'build.gradle'),
    path.join(androidProjectPath, 'build.gradle.kts'),
    path.join(androidProjectPath, 'app', 'build.gradle'),
    path.join(androidProjectPath, 'app', 'build.gradle.kts'),
  ];
  const referencesKeystore = gradleFiles.some((filePath) => {
    if (!fs.existsSync(filePath)) return false;
    const content = fs.readFileSync(filePath, 'utf8');
    return /debug\.keystore|debugConfig/.test(content);
  });

  if (!referencesKeystore) return false;

  const homeDir = process.env.HOME || '/data/data/com.termux/files/home';
  const sourcePath = path.join(homeDir, '.android', 'debug.keystore');
  if (!fs.existsSync(sourcePath)) return false;

  fs.copyFileSync(sourcePath, expectedPath);
  return true;
}

/**
 * Verify that a file is an actual, non-empty, valid Android APK
 * (a real zip archive containing AndroidManifest.xml) rather than a
 * placeholder. Throws if validation fails.
 */
/**
 * React Native 0.76+ uses native-library merging. A Hermes APK must ship
 * the merged RN runtime libraries rather than the legacy libjscexecutor.so
 * layout used by older React Native releases.
 *
 * This is an artifact-level guard only; device launch/runtime still requires
 * the real Termux/device validation gate.
 */
export async function validateReactNativeApkNativeRuntime(
  filePath: string,
  hermesEnabled: boolean,
): Promise<string[]> {
  const { stdout } = await execAsync(`unzip -Z1 "${filePath}"`, {
    maxBuffer: 2 * 1024 * 1024,
  });
  const entries = stdout.split(/\r?\n/).filter(Boolean);
  const arm64 = (name: string) => entries.includes(`lib/arm64-v8a/${name}`);

  const required = hermesEnabled
    ? ['libreactnative.so', 'libjsi.so', 'libhermes.so']
    : ['libreactnative.so', 'libjsi.so', 'libjsc.so', 'libjsctooling.so'];

  const missing = required.filter((name) => !arm64(name));
  if (missing.length > 0) {
    throw new Error(
      `React Native Android native runtime libraries are incomplete for ${hermesEnabled ? 'Hermes' : 'JSC'}: missing ${missing.join(', ')} in arm64-v8a.`,
    );
  }

  return required;
}

async function assertRealApk(filePath: string): Promise<{ size: number; sha256: string }> {
  const info = fs.statSync(filePath);
  if (!info.isFile() || info.size <= 0) {
    throw new Error(`APK artifact at ${filePath} is missing or empty`);  }

  const { stdout } = await execAsync(`unzip -Z1 "${filePath}"`, { maxBuffer: 2 * 1024 * 1024 });
  if (!stdout.split(/\r?\n/).includes('AndroidManifest.xml')) {
    throw new Error(`File at ${filePath} is not a valid APK (no AndroidManifest.xml found)`);
  }

  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return { size: info.size, sha256: hash.digest('hex') };
}

function commandErrorText(error: unknown): string {
  if (!error || typeof error !== 'object') return String(error ?? '');
  const value = error as {
    message?: unknown;
    stdout?: unknown;
    stderr?: unknown;
  };
  return [value.message, value.stdout, value.stderr]
    .filter((part) => part !== undefined && part !== null)
    .map(String)
    .join('\n');
}

/**
 * A wrapper bootstrap failure is different from a Gradle project failure.
 * Only the former is safe to retry with the installed Termux Gradle.
 */
export function isGradleWrapperBootstrapFailure(error: unknown): boolean {
  const text = commandErrorText(error);
  const wrapperBootstrap = /GradleWrapperMain|org\.gradle\.wrapper\.Install|Downloading .*gradle.*distribution|Could not install Gradle distribution/i.test(text);
  const networkFailure = /Connection refused|UnknownHostException|SocketTimeoutException|timed out|network is unreachable|unable to access/i.test(text);
  return wrapperBootstrap && networkFailure;
}

function findJavaHome(version: 17 | 21): string | undefined {
  const prefix = process.env.PREFIX;
  const versionHome = version === 21
    ? 'java-21-openjdk'
    : 'java-17-openjdk';

  const envHome = version === 21
    ? process.env.JAVA_21_HOME
    : process.env.JAVA_17_HOME;

  const candidates = [
    envHome,
    prefix ? path.join(prefix, `lib/jvm/${versionHome}`) : undefined,
    `/usr/lib/jvm/${versionHome}`,
    `/usr/lib/jvm/${versionHome}-amd64`,
    `/usr/lib/jvm/${versionHome}-arm64`,
  ].filter((candidate): candidate is string => Boolean(candidate));

  return candidates.find((candidate) =>
    fs.existsSync(path.join(candidate, 'bin', 'java')),
  );
}

/**
 * Detect the Java source/target requirement from Android Gradle files.
 *
 * Capacitor 7 / modern Android projects may require Java 21, while older
 * Android projects commonly require Java 17. Prefer the highest explicit
 * requirement found in the project, but only when that JDK is installed.
 */
function detectProjectJavaVersion(androidProjectPath: string): 17 | 21 {
  const gradleFiles: string[] = [];

  const collectGradleFiles = (directory: string, depth = 0): void => {
    if (depth > 3 || !fs.existsSync(directory)) return;

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (
        entry.name === 'build' ||
        entry.name === '.gradle' ||
        entry.name === 'node_modules'
      ) {
        continue;
      }

      const fullPath = path.join(directory, entry.name);

      if (
        entry.isFile() &&
        (entry.name === 'build.gradle' ||
          entry.name === 'build.gradle.kts')
      ) {
        gradleFiles.push(fullPath);
      } else if (entry.isDirectory()) {
        collectGradleFiles(fullPath, depth + 1);
      }
    }
  };

  collectGradleFiles(androidProjectPath);

  let highestRequired: 17 | 21 = 17;

  for (const filePath of gradleFiles) {
    let content: string;
    try {
      content = fs.readFileSync(filePath, 'utf8');
    } catch {
      continue;
    }

    // JavaVersion.VERSION_21 / JavaLanguageVersion.of(21)
    if (
      /VERSION_21|JavaLanguageVersion\.of\(\s*21\s*\)|sourceCompatibility\s*[=:]\s*['"]?21\b|targetCompatibility\s*[=:]\s*['"]?21\b/i.test(
        content,
      )
    ) {
      highestRequired = 21;
    }
  }

  return highestRequired;
}

/**
 * Detect the modern Flutter Gradle plugin structure before building. Older
 * or hand-authored android/ trees can be rejected by newer Flutter releases.
 */
function isFlutterAndroidProjectCompatible(androidProjectPath: string): boolean {
  const settingsCandidates = [
    path.join(androidProjectPath, 'settings.gradle'),
    path.join(androidProjectPath, 'settings.gradle.kts'),
  ];
  const appBuildCandidates = [
    path.join(androidProjectPath, 'app', 'build.gradle'),
    path.join(androidProjectPath, 'app', 'build.gradle.kts'),
  ];

  const settings = settingsCandidates.find((filePath) => fs.existsSync(filePath));
  const appBuild = appBuildCandidates.find((filePath) => fs.existsSync(filePath));
  if (!settings || !appBuild) return false;

  let settingsText = '';
  let appBuildText = '';
  try {
    settingsText = fs.readFileSync(settings, 'utf8');
    appBuildText = fs.readFileSync(appBuild, 'utf8');
  } catch {
    return false;
  }

  return /dev\.flutter\.flutter-plugin-loader/.test(settingsText) &&
    /dev\.flutter\.flutter-gradle-plugin/.test(appBuildText);
}

/**
 * Regenerate only android/ using a temporary Flutter scaffold.
 * The original pubspec.yaml, lib/, assets and other project files are not
 * passed through flutter create and therefore cannot be overwritten by it.
 */
async function regenerateFlutterAndroidPlatform(
  projectPath: string,
  logs: string[],
  flutterExecutor: FlutterExecutor,
): Promise<void> {
  const existingAndroidPath = path.join(projectPath, 'android');
  const parentDir = path.dirname(projectPath);
  const scaffoldPath = path.join(
    parentDir,
    '.flutter-android-scaffold-' + path.basename(projectPath),
  );
  const backupRoot = path.join(projectPath, '.builder');
  const backupPath = path.join(backupRoot, 'flutter-android-backup');

  fs.rmSync(scaffoldPath, { recursive: true, force: true });
  fs.mkdirSync(backupRoot, { recursive: true });
  if (fs.existsSync(backupPath)) {
    fs.rmSync(backupPath, { recursive: true, force: true });
  }

  if (fs.existsSync(existingAndroidPath)) {
    fs.renameSync(existingAndroidPath, backupPath);
    logs.push('Backed up unsupported Flutter Android platform to ' + backupPath + '.');
  }

  try {
    logs.push('Generating a fresh Flutter Android platform in a temporary scaffold.');
    // Use execFile so scaffoldPath is passed as one argv element and never
    // interpreted by a shell, even when it contains spaces or metacharacters.
    await execFileAsync(
      flutterExecutor.executable,
      [
        ...flutterExecutor.prefixArgs,
        'create',
        '-t',
        'app',
        '--project-name',
        'builder_android_scaffold',
        '--platforms=android',
        scaffoldPath,
      ],
      { cwd: projectPath, timeout: BUILD_TIMEOUT_MS, env: process.env },
    );

    const generatedAndroidPath = path.join(scaffoldPath, 'android');
    if (!fs.existsSync(path.join(generatedAndroidPath, 'app'))) {
      throw new Error(
        'Flutter generated an Android scaffold without an android/app module.',
      );
    }

    fs.cpSync(generatedAndroidPath, existingAndroidPath, {
      recursive: true,
      force: true,
    });
    logs.push('Replaced unsupported android/ with the Flutter SDK-generated Android platform.');
  } catch (error) {
    fs.rmSync(existingAndroidPath, { recursive: true, force: true });
    if (fs.existsSync(backupPath)) {
      fs.renameSync(backupPath, existingAndroidPath);
      logs.push('Restored the original android/ platform after regeneration failure.');
    }
    throw error;
  } finally {
    fs.rmSync(scaffoldPath, { recursive: true, force: true });
  }
}
export function ensureReactNativeHermesCommand(
  projectPath: string,
  androidProjectPath: string,
  logs?: string[],
): boolean {
  const prefix = process.env.PREFIX || '/data/data/com.termux/files/usr';
  const qemu = path.join(prefix, 'bin', 'qemu-x86_64');
  if (!fs.existsSync(qemu)) return false;

  const scriptPath = path.join(projectPath, 'hermesc-termux.sh');
  const script = `#!/bin/sh
set -eu

PROJECT_ROOT="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
QEMU_X86_64="\${PREFIX:-/data/data/com.termux/files/usr}/bin/qemu-x86_64"

if [ ! -x "$QEMU_X86_64" ]; then
  echo "qemu-x86_64 is required to run the React Native Linux x86-64 Hermes compiler on ARM64 Termux." >&2
  exit 1
fi

RN_PACKAGE_JSON="$(node -p "require.resolve('react-native/package.json', {paths: [process.argv[1]]})" "$PROJECT_ROOT")"
RN_ROOT="$(dirname "$RN_PACKAGE_JSON")"
HERMESC="$RN_ROOT/sdks/hermesc/linux64-bin/hermesc"

if [ ! -x "$HERMESC" ]; then
  echo "React Native bundled Linux x86-64 hermesc was not found at $HERMESC." >&2
  exit 1
fi
exec "$QEMU_X86_64" "$HERMESC" "$@"
`;
  fs.writeFileSync(scriptPath, script);
  fs.chmodSync(scriptPath, 0o755);

  const appBuildCandidates = [
    path.join(androidProjectPath, 'app', 'build.gradle'),
    path.join(androidProjectPath, 'app', 'build.gradle.kts'),
  ];
  const appBuildPath = appBuildCandidates.find((candidate) => fs.existsSync(candidate));
  if (!appBuildPath) return false;

  let content = fs.readFileSync(appBuildPath, 'utf8');
  const hermesLine = "    hermesCommand = file('../../hermesc-termux.sh').absolutePath";
  if (content.includes('hermesCommand =')) {
    content = content.replace(/^\s*hermesCommand\s*=.*$/m, hermesLine);
  } else {
    const reactBlock = content.match(/react\s*\{[\s\S]*?\n\}/m);
    if (reactBlock) {
      content = content.replace(reactBlock[0], reactBlock[0].replace(/\n\}/, `\n${hermesLine}\n}`));
    } else {
      content = content.replace(/^(plugins\s*\{[\s\S]*?\n\})/m, `\$1\n\nreact {\n${hermesLine}\n}\n`);
    }
  }
  fs.writeFileSync(appBuildPath, content);
  logs?.push(`Using Termux QEMU Hermes compiler wrapper: ${scriptPath}`);
  return true;
}


/**
 * Android Gradle Plugin invokes the SDK's Linux x86-64 CMake/Ninja binaries
 * directly. On ARM64 Termux those ELF files are not executable by the host
 * shell, but they are usable inside the x86_64 PRoot/QEMU Debian environment.
 *
 * Use local.properties' supported cmake.dir hook to point AGP at thin host
 * wrappers. The wrappers enter the x86_64 guest and execute the real SDK
 * CMake/Ninja there.
 */
export function ensureReactNativeTermuxCmakeTooling(
  projectPath: string,
  androidProjectPath: string,
  logs?: string[],
): boolean {
  const prefix = process.env.PREFIX || '/data/data/com.termux/files/usr';
  const qemu = process.env.BUILDER_QEMU_X86_64 || path.join(prefix, 'bin', 'qemu-x86_64');
  const prootDistro = process.env.BUILDER_PROOT_DISTRO_BIN || path.join(prefix, 'bin', 'proot-distro');
  const distro = process.env.BUILDER_X86_64_PROOT_DISTRO || 'm6-x86_64';
  const sdkPath = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (!fs.existsSync(qemu) || !fs.existsSync(prootDistro) || !sdkPath) return false;

  const cmakeRoot = path.join(sdkPath, 'cmake');
  if (!fs.existsSync(cmakeRoot)) return false;

  let cmakeDirs: string[] = [];
  try {
    cmakeDirs = fs
      .readdirSync(cmakeRoot, { withFileTypes: true })
      .filter((entry) =>
        entry.isDirectory() &&
        fs.existsSync(path.join(cmakeRoot, entry.name, 'bin', 'cmake')) &&
        fs.existsSync(path.join(cmakeRoot, entry.name, 'bin', 'ninja')),
      )
      .map((entry) => entry.name);
  } catch {
    return false;
  }

  if (!cmakeDirs.length) return false;

  const appBuildCandidates = [
    path.join(androidProjectPath, 'app', 'build.gradle'),
    path.join(androidProjectPath, 'app', 'build.gradle.kts'),
  ];
  const appBuildPath = appBuildCandidates.find((candidate) => fs.existsSync(candidate));
  let appBuild = '';
  if (appBuildPath) {
    try {
      appBuild = fs.readFileSync(appBuildPath, 'utf8');
    } catch {
      appBuild = '';
    }
  }

  const requestedVersion =
    appBuild.match(/externalNativeBuild[\s\S]*?cmake[\s\S]*?version\s*[=(]?\s*['"]([^'"]+)['"]/i)?.[1] ??
    process.env.BUILDER_CMAKE_VERSION;

  const preferred = requestedVersion
    ? cmakeDirs.find((dir) => dir === requestedVersion || dir.startsWith(requestedVersion + '.'))
    : undefined;
  const realCmakeDir =
    (preferred ? path.join(cmakeRoot, preferred) : undefined) ??
    (cmakeDirs.includes('3.22.1-2') ? path.join(cmakeRoot, '3.22.1-2') : undefined);

  if (!realCmakeDir) return false;

  const wrapperDir = path.join(androidProjectPath, '.builder', 'termux-x86_64-cmake');
  const binDir = path.join(wrapperDir, 'bin');
  fs.mkdirSync(binDir, { recursive: true });

  const quoteForShell = (value: string) => "'" + value.replace(/'/g, "'\\''") + "'";
  const realCmake = path.join(realCmakeDir, 'bin', 'cmake');
  const realNinja = path.join(realCmakeDir, 'bin', 'ninja');
  const wrapperCmake = path.join(binDir, 'cmake');
  const wrapperNinja = path.join(binDir, 'ninja');

  const common = [
    '#!/bin/sh',
    'set -eu',
    `PROOT_DISTRO=${quoteForShell(prootDistro)}`,
    `DISTRO=${quoteForShell(distro)}`,
    `REAL_CMAKE=${quoteForShell(realCmake)}`,
    `REAL_NINJA=${quoteForShell(realNinja)}`,
    `WRAPPER_DIR=${quoteForShell(wrapperDir)}`,
    'HOST_HOME="\${HOME:-/data/data/com.termux/files/home}"',
    'HOST_CWD="$PWD"',
    '',
  ].join('\n');

  const cmakeScript = `${common}exec "$PROOT_DISTRO" login "$DISTRO" \\
  --bind "$HOST_HOME:$HOST_HOME" \\
  --bind ${quoteForShell(projectPath)}:${quoteForShell(projectPath)} \\
  --bind ${quoteForShell(sdkPath)}:${quoteForShell(sdkPath)} \\
  --work-dir "$HOST_CWD" -- bash -lc '
set -eu
cd "$1"
shift
REAL_CMAKE="$1"
REAL_NINJA="$2"
WRAPPER_DIR="$3"
shift 3
args=()
for arg in "$@"; do
  if [ "$arg" = "-DCMAKE_MAKE_PROGRAM=$WRAPPER_DIR/bin/ninja" ]; then
    args+=("-DCMAKE_MAKE_PROGRAM=$REAL_NINJA")
  else
    args+=("$arg")
  fi
done
exec "$REAL_CMAKE" "\${args[@]}"
' -- "$HOST_CWD" "$REAL_CMAKE" "$REAL_NINJA" "$WRAPPER_DIR" "$@"
`;

  const ninjaScript = `${common}exec "$PROOT_DISTRO" login "$DISTRO" \\
  --bind "$HOST_HOME:$HOST_HOME" \\
  --bind ${quoteForShell(projectPath)}:${quoteForShell(projectPath)} \\
  --bind ${quoteForShell(sdkPath)}:${quoteForShell(sdkPath)} \\
  --work-dir "$HOST_CWD" -- "$REAL_NINJA" "$@"
`;

  fs.writeFileSync(wrapperCmake, cmakeScript);
  fs.writeFileSync(wrapperNinja, ninjaScript);
  fs.chmodSync(wrapperCmake, 0o755);
  fs.chmodSync(wrapperNinja, 0o755);

  const propertiesPath = path.join(androidProjectPath, 'local.properties');
  const current = fs.existsSync(propertiesPath)
    ? fs.readFileSync(propertiesPath, 'utf8')
    : '';
  const lines = current.split(/\r?\n/).filter((line) => !line.trim().startsWith('cmake.dir='));
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  lines.push(`cmake.dir=${wrapperDir}`);
  fs.writeFileSync(propertiesPath, `${lines.join('\n')}\n`);

  logs?.push(`Using x86_64 PRoot CMake/Ninja wrappers: ${wrapperDir}`);
  logs?.push(`CMake guest toolchain: ${realCmakeDir}`);
  return true;
}


/**
 * Recognize only the exact HTTPS Google-hosted Maven Central mirror origin.
 * Uploaded Gradle files are untrusted; a hostname-looking substring in a
 * path or attacker-controlled hostname must never suppress trusted insertion.
 */
type GradleToken = { kind: 'identifier' | 'string' | 'punctuation'; value: string; start: number; end: number };

/**
 * Tokenize the Gradle/Groovy surface needed for repository inspection.
 * Comments are discarded and quoted strings remain atomic, so text inside a
 * comment or unrelated string cannot masquerade as executable DSL.
 */
function tokenizeGradle(content: string): GradleToken[] {
  const tokens: GradleToken[] = [];
  let index = 0;

  while (index < content.length) {
    const current = content[index];
    const next = content[index + 1];

    if (/\s/.test(current)) {
      index += 1;
      continue;
    }
    if (current === '/' && next === '/') {
      index += 2;
      while (index < content.length && content[index] !== '\n') index += 1;
      continue;
    }
    if (current === '/' && next === '*') {
      index += 2;
      while (index < content.length && !(content[index] === '*' && content[index + 1] === '/')) index += 1;
      index = Math.min(content.length, index + 2);
      continue;
    }

    // Groovy dollar-slashy strings begin with $/ and end with /$.
    if (current === '
      const tokenStart = index;
      const quote = current;
      const triple = content.slice(index, index + 3) === quote.repeat(3);
      index += triple ? 3 : 1;
      let value = '';
      while (index < content.length) {
        if (triple && content.slice(index, index + 3) === quote.repeat(3)) {
          index += 3;
          break;
        }
        if (!triple && content[index] === quote) {
          index += 1;
          break;
        }
        if (content[index] === '\\' && index + 1 < content.length) {
          value += content[index + 1];
          index += 2;
        } else {
          value += content[index];
          index += 1;
        }
      }
      tokens.push({ kind: 'string', value, start: tokenStart, end: index });
      continue;
    }
    if (/[A-Za-z_$]/.test(current)) {
      const tokenStart = index;
      index += 1;
      while (index < content.length && /[A-Za-z0-9_$]/.test(content[index])) index += 1;
      tokens.push({ kind: 'identifier', value: content.slice(tokenStart, index), start: tokenStart, end: index });
      continue;
    }

    tokens.push({ kind: 'punctuation', value: current, start: index, end: index + 1 });
    index += 1;
  }

  return tokens;
}

function isTrustedGoogleMavenUrl(candidate: string): boolean {
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'https:' &&
      parsed.hostname.toLowerCase() === 'maven-central.storage-download.googleapis.com' &&
      parsed.pathname.replace(/\/+$/, '') === '/maven2' &&
      !parsed.username &&
      !parsed.password &&
      !parsed.port;
  } catch {
    return false;
  }
}

/**
 * A mirror counts only when its URL is a literal value assigned to url
 * inside an executable Maven declaration. Comments, unrelated strings,
 * mavenCentral(), and attacker-controlled hosts do not qualify.
 */
export function hasGoogleMavenCentralMirror(content: string): boolean {
  const tokens = tokenizeGradle(content);

  for (let index = 0; index < tokens.length - 1; index += 1) {
    if (tokens[index].kind !== 'identifier' || tokens[index].value !== 'maven') continue;
    if (tokens[index + 1].value !== '{') continue;

    let depth = 1;
    let end = index + 2;
    for (; end < tokens.length && depth > 0; end += 1) {
      if (tokens[end].value === '{') depth += 1;
      else if (tokens[end].value === '}') depth -= 1;
    }
    if (depth !== 0) continue;

    const block = tokens.slice(index + 2, end - 1);
    // Gradle applies the last url assignment in a Maven repository block.
    // A later dynamic/non-literal assignment must invalidate an earlier
    // trusted literal rather than being ignored.
    let effectiveUrl: string | undefined;
    let sawUrlAssignment = false;
    for (let cursor = 0; cursor < block.length; cursor += 1) {
      if (block[cursor].kind !== 'identifier' || block[cursor].value !== 'url') continue;
      if (cursor > 0 && block[cursor - 1].value === '.') continue;

      let valueIndex = cursor + 1;
      if (block[valueIndex]?.value === '=') valueIndex += 1;
      if (block[valueIndex]?.kind === 'identifier' && block[valueIndex].value === 'uri') {
        if (block[valueIndex + 1]?.value !== '(') {
          sawUrlAssignment = true;
          effectiveUrl = undefined;
          continue;
        }
        valueIndex += 2;
      }

      const value = block[valueIndex];
      sawUrlAssignment = true;
      effectiveUrl = value?.kind === 'string' ? value.value : undefined;
    }

    if (sawUrlAssignment && effectiveUrl && isTrustedGoogleMavenUrl(effectiveUrl)) return true;
    index = end - 1;
  }

  return false;
}

/**
 * Find executable repositories { ... } blocks. Token positions come from the
 * comment/string-aware lexer, so commented examples and string contents are
 * never considered insertion targets. Nested project scopes are all retained.
 */
function findGradleRepositoryBlocks(content: string): Array<{
  openingEnd: number;
  bodyStart: number;
  bodyEnd: number;
}> {
  const tokens = tokenizeGradle(content);
  const blocks: Array<{ openingEnd: number; bodyStart: number; bodyEnd: number }> = [];

  for (let index = 0; index < tokens.length - 1; index += 1) {
    const name = tokens[index];
    const opening = tokens[index + 1];
    if (
      name.kind !== 'identifier' ||
      name.value !== 'repositories' ||
      opening.value !== '{'
    ) continue;

    let depth = 1;
    let end = index + 2;
    for (; end < tokens.length && depth > 0; end += 1) {
      if (tokens[end].value === '{') depth += 1;
      else if (tokens[end].value === '}') depth -= 1;
    }
    if (depth !== 0) continue;

    const closing = tokens[end - 1];
    blocks.push({
      openingEnd: opening.end,
      bodyStart: opening.end,
      bodyEnd: closing.start,
    });
    index += 1;
  }

  return blocks;
}

function hasGoogleMavenCentralMirrorInRepositoryScope(
  content: string,
  scope: { bodyStart: number; bodyEnd: number },
  allScopes: Array<{ bodyStart: number; bodyEnd: number }>,
): boolean {
  // Exclude nested repositories blocks: each repository scope must prove its
  // own mirror declaration rather than inheriting one from a child scope.
  const nestedScopes = allScopes
    .filter((candidate) =>
      candidate.bodyStart > scope.bodyStart &&
      candidate.bodyEnd < scope.bodyEnd
    )
    .filter((candidate, _index, candidates) =>
      !candidates.some((other) =>
        other !== candidate &&
        other.bodyStart > scope.bodyStart &&
        other.bodyEnd < candidate.bodyStart &&
        other.bodyEnd > candidate.bodyEnd
      )
    )
    .sort((left, right) => left.bodyStart - right.bodyStart);

  let cursor = scope.bodyStart;
  for (const nested of nestedScopes) {
    if (nested.bodyStart > cursor &&
        hasGoogleMavenCentralMirror(content.slice(cursor, nested.bodyStart))) {
      return true;
    }
    cursor = Math.max(cursor, nested.bodyEnd);
  }

  return cursor < scope.bodyEnd &&
    hasGoogleMavenCentralMirror(content.slice(cursor, scope.bodyEnd));
}

/**
 * Insert a trusted Maven Central mirror before existing repositories in the
 * generated Android Gradle project. Only executable, balanced repository
 * blocks are edited; comments and strings are ignored by the lexer.
 */
export function ensureMavenCentralMirror(androidProjectPath: string): boolean {
  const files = [
    path.join(androidProjectPath, 'settings.gradle'),
    path.join(androidProjectPath, 'settings.gradle.kts'),
    path.join(androidProjectPath, 'build.gradle'),
    path.join(androidProjectPath, 'build.gradle.kts'),
    path.join(androidProjectPath, 'app', 'build.gradle'),
    path.join(androidProjectPath, 'app', 'build.gradle.kts'),
  ];
  let updated = false;
  for (const filePath of files) {
    if (!fs.existsSync(filePath)) continue;
    const content = fs.readFileSync(filePath, 'utf8');
    const kotlinDsl = filePath.endsWith('.kts');
    const repository = kotlinDsl
      ? 'maven { url = uri("https://maven-central.storage-download.googleapis.com/maven2/") }'
      : 'maven { url "https://maven-central.storage-download.googleapis.com/maven2/" }';

    const insertions = findGradleRepositoryBlocks(content)
      .filter((block, _index, allBlocks) =>
        !hasGoogleMavenCentralMirrorInRepositoryScope(content, block, allBlocks)
      )
      .map((block) => block.openingEnd)
      .sort((left, right) => right - left);

    let next = content;
    for (const position of insertions) {
      next = next.slice(0, position) + '\n        ' + repository + next.slice(position);
    }
    if (next !== content) {
      fs.writeFileSync(filePath, next);
      updated = true;
    }
  }
  return updated;
}

function getGradleEnvironment(androidProjectPath: string): NodeJS.ProcessEnv {
  const requiredVersion = detectProjectJavaVersion(androidProjectPath);

  // Use the project's required JDK when it is installed.
  // If Java 21 is required but unavailable, fall back to Java 17 only so
  // the actual Gradle/Javac error is preserved instead of failing silently.
  const selectedHome =
    findJavaHome(requiredVersion) ??
    (requiredVersion === 21 ? findJavaHome(17) : undefined);

  if (!selectedHome) return process.env;

  return {
    ...process.env,
    JAVA_HOME: selectedHome,
    PATH: `${path.join(selectedHome, 'bin')}${path.delimiter}${process.env.PATH || ''}`,
  };
}
export function isGradleJavaCompatibilityFailure(error: unknown): boolean {
  const text = commandErrorText(error);
  return /Unsupported class file major version|requires Java .* to run|Could not determine java version/i.test(text);
}

function shellQuote(value: string): string {
  return "'" + value.replace(/'/g, "'\\''") + "'";
}

export interface FlutterExecutor {
  mode: 'native' | 'ubuntu-proot';
  commandPrefix: string;
  displayCommand: string;
  executable: string;
  prefixArgs: string[];
}

/**
 * Resolve a Flutter executable that can actually run in the current Termux
 * environment. A Flutter checkout can exist on the Termux filesystem while
 * its bundled Dart ELF cannot execute there. In that case use the working
 * Ubuntu PRoot Flutter SDK instead of repeatedly invoking the broken host
 * SDK.
 */
async function resolveFlutterExecutor(projectPath: string): Promise<FlutterExecutor> {
  const prootDistro = process.env.FLUTTER_PROOT_DISTRO || 'ubuntu';
  const prootFlutter = process.env.FLUTTER_PROOT_PATH || '/opt/flutter/bin/flutter';

  try {
    await execAsync('command -v flutter', { cwd: projectPath, timeout: 5_000, maxBuffer: 64 * 1024 });
    const dartPath = path.join(process.env.HOME || '', 'flutter', 'bin', 'cache', 'dart-sdk', 'bin', 'dart');

    // Termux Flutter commonly leaves a script on PATH even when the bundled
    // Dart ELF is not executable. Prefer the known-good Ubuntu PRoot SDK when
    // that broken-Dart signature is present.
    if (dartPath && fs.existsSync(dartPath)) {
      try {
        await execAsync('timeout 12s flutter --version', {
          cwd: projectPath,
          timeout: 15_000,
          maxBuffer: 128 * 1024,
        });
        return { mode: 'native', commandPrefix: 'flutter', displayCommand: 'flutter', executable: 'flutter', prefixArgs: [] };
      } catch {
        // Fall through to the Ubuntu PRoot Flutter SDK.
      }
    } else {
      return { mode: 'native', commandPrefix: 'flutter', displayCommand: 'flutter', executable: 'flutter', prefixArgs: [] };
    }
  } catch {
    // No native Flutter command; try the configured Ubuntu PRoot SDK.
  }

  try {
    await execAsync(
      'proot-distro login ' + shellQuote(prootDistro) + ' -- ' + shellQuote(prootFlutter) + ' --version',
      { cwd: projectPath, timeout: 30_000, maxBuffer: 128 * 1024 },
    );
  } catch (error) {
    throw new Error(
      'No runnable Flutter SDK found. Native Termux Flutter is unavailable/broken and ' +
      prootDistro + ':' + prootFlutter + ' could not be executed: ' + commandErrorText(error),
    );
  }

  const inner = [
    'export ANDROID_HOME=/opt/android-sdk',
    'export ANDROID_SDK_ROOT=/opt/android-sdk',
    'if command -v java >/dev/null 2>&1; then export JAVA_HOME="$(dirname "$(dirname "$(readlink -f "$(command -v java)")")")"; fi',
    'cd ' + shellQuote(projectPath),
    shellQuote(prootFlutter) + ' "$@"',
  ].join('; ');

  return {
    mode: 'ubuntu-proot',
    commandPrefix: 'proot-distro login ' + shellQuote(prootDistro) + ' -- sh -lc ' + shellQuote(inner) + ' --',
    displayCommand: 'proot-distro login ' + prootDistro + ' -- ' + prootFlutter,
    executable: 'proot-distro',
    prefixArgs: ['login', prootDistro, '--', 'sh', '-lc', inner, '--'],
  };
}

export function flutterCommand(executor: FlutterExecutor, command: string | string[]): string {
  if (typeof command === 'string') {
    // These call sites use fixed, application-authored Flutter subcommands.
    if (executor.mode === 'native') return executor.commandPrefix + ' ' + command;
    return executor.commandPrefix + ' ' + command.split(' ').map(shellQuote).join(' ');
  }

  // Keep each argument distinct and quote it for both native-shell and PRoot
  // execution. In particular, generated filesystem paths must never be
  // concatenated into a shell command as raw user-influenced text.
  return executor.commandPrefix + ' ' + command.map(shellQuote).join(' ');
}

export async function executeBuildJob(
  projectPath: string,
  strategy: BuildStrategy,
  appName?: string,
): Promise<BuildJobResult> {
  const logs: string[] = [];
  let syncedAndroidProjectPath: string | undefined;

  if (strategy.strategyName === 'unknown') {
    return {
      success: false,
      logs: ['Error: Unknown build strategy.'],
      error: 'Invalid strategy'
    };
  }

  try {
    if (!fs.existsSync(projectPath)) {
      fs.mkdirSync(projectPath, { recursive: true });
    }

    logs.push(`Starting build execution for strategy: ${strategy.strategyName}`);

    // If Web Wrapper strategy, build web app first then inject Android template
    if (strategy.strategyName === 'web-wrapper') {
      logs.push('Building web application before Android wrapper...');

      const webProjectPath = findWebProjectRoot(projectPath);
      if (webProjectPath !== projectPath) {
        logs.push(`Nested web project detected: ${webProjectPath}`);
      }

      const webBuild = await buildWebProject(webProjectPath);
      logs.push(...webBuild.logs);

      if (!webBuild.success || !webBuild.outputDir) {
        const error = webBuild.error || 'Web build failed';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      logs.push('Injecting Android WebView Wrapper Template...');
      injectAndroidWrapper(
        projectPath,
        webBuild.outputDir,
        appName || 'GeneratedApp',
      );
      logs.push('Android WebView template successfully generated.');
    }

    if (strategy.strategyName === 'capacitor') {
      logs.push('Building Capacitor web assets before Android sync...');

      const webProjectPath = findWebProjectRoot(projectPath);
      if (webProjectPath !== projectPath) {
        logs.push(`Nested Capacitor project detected: ${webProjectPath}`);
      }

      const webBuild = await buildWebProject(webProjectPath);
      logs.push(...webBuild.logs);

      if (!webBuild.success || !webBuild.outputDir) {
        const error = webBuild.error || 'Capacitor web build failed';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      try {
        const syncResult = await syncCapacitorAndroid(webProjectPath);
        logs.push(...syncResult.logs);
        syncedAndroidProjectPath = syncResult.androidProjectPath;
        logs.push(`Capacitor Android project ready at ${syncedAndroidProjectPath}.`);
      } catch (syncError: any) {
        const error = `Capacitor Android sync failed: ${syncError.message}`;
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }
    }

    if (strategy.strategyName === 'react-native') {
      const packageJsonPath = path.join(projectPath, 'package.json');
      let packageJson: Record<string, unknown> = {};
      try {
        packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) as Record<string, unknown>;
      } catch (error: any) {
        const message = `React Native dependency setup failed: ${error.message}`;
        logs.push(`Error: ${message}`);
        return { success: false, logs, error: message };
      }

      const dependencies = {
        ...((packageJson.dependencies as Record<string, unknown> | undefined) ?? {}),
        ...((packageJson.devDependencies as Record<string, unknown> | undefined) ?? {}),
      };
      // app.json is also used by plain React Native projects and is not
      // sufficient evidence that Expo is installed. Only invoke Expo prebuild
      // when the project explicitly declares the Expo runtime dependency.
      const usesExpo = typeof dependencies.expo === 'string';

      const installPlan = nodeInstallCommand(projectPath);
      logs.push(
        `Installing React Native dependencies from ${installPlan.cwd}: ${installPlan.command}`,
      );
      try {
        const installResult = await execAsync(installPlan.command, {
          cwd: installPlan.cwd,
          timeout: BUILD_TIMEOUT_MS,
          env: process.env,
        });
        if (installResult.stdout) logs.push(`[Dependency stdout]: ${installResult.stdout.slice(-4000)}`);
        if (installResult.stderr) logs.push(`[Dependency stderr]: ${installResult.stderr.slice(-2000)}`);
      } catch (installError: any) {
        const message = `React Native dependency installation failed: ${commandErrorText(installError)}`;
        logs.push(`Error: ${message}`);
        return { success: false, logs, error: message };
      }

      if (!findAndroidProjectRoot(projectPath) && usesExpo) {
        logs.push('Expo Android project missing; running local Expo prebuild.');
        try {
          const prebuild = await execAsync('npx expo prebuild --platform android --no-install --non-interactive', {
            cwd: projectPath,
            timeout: BUILD_TIMEOUT_MS,
            env: process.env,
          });
          if (prebuild.stdout) logs.push(`[Expo prebuild stdout]: ${prebuild.stdout.slice(-4000)}`);
          if (prebuild.stderr) logs.push(`[Expo prebuild stderr]: ${prebuild.stderr.slice(-2000)}`);
        } catch (prebuildError: any) {
          const message = `Expo Android prebuild failed: ${commandErrorText(prebuildError)}`;
          logs.push(`Error: ${message}`);
          return { success: false, logs, error: message };
        }
      }

      if (!findAndroidProjectRoot(projectPath) && !usesExpo) {
        logs.push('Bare React Native Android platform missing; generating it with the version-pinned React Native Community CLI.');
        try {
          const generated = await generateReactNativeAndroidScaffold(
            projectPath,
            dependencies['react-native'],
          );
          logs.push(`Generated Android platform with React Native ${generated.reactNativeVersion} / Community CLI ${generated.cliVersion} at ${generated.androidPath}.`);
        } catch (scaffoldError: any) {
          const message = `Bare React Native Android scaffold generation failed: ${commandErrorText(scaffoldError)}`;
          logs.push(`Error: ${message}`);
          return { success: false, logs, error: message };
        }
      }

      if (!findAndroidProjectRoot(projectPath)) {
        const message = usesExpo
          ? 'Expo prebuild completed without producing an Android Gradle project.'
          : 'Bare React Native scaffold generation completed without producing a usable Android Gradle project.';
        logs.push(`Error: ${message}`);
        return { success: false, logs, error: message };
      }

      const reactNativeAndroidProject = findAndroidProjectRoot(projectPath);
      if (reactNativeAndroidProject) {
        ensureReactNativeHermesCommand(projectPath, reactNativeAndroidProject, logs);
        ensureReactNativeTermuxCmakeTooling(projectPath, reactNativeAndroidProject, logs);
        const reactNativeMirrorUpdated = ensureMavenCentralMirror(reactNativeAndroidProject);
        logs.push(`React Native Gradle mirror setup: ${reactNativeMirrorUpdated ? 'inserted trusted mirror' : 'already present or no repository block changed'}.`);
      }
      if (reactNativeAndroidProject && !fs.existsSync(path.join(reactNativeAndroidProject, 'gradlew'))) {
        const reactNativePluginRoot = path.join(projectPath, 'node_modules', '@react-native', 'gradle-plugin');
        const pluginWrapper = path.join(reactNativePluginRoot, 'gradlew');
        const pluginWrapperDir = path.join(reactNativePluginRoot, 'gradle');
        if (fs.existsSync(pluginWrapper) && fs.existsSync(pluginWrapperDir)) {
          fs.copyFileSync(pluginWrapper, path.join(reactNativeAndroidProject, 'gradlew'));
          fs.cpSync(pluginWrapperDir, path.join(reactNativeAndroidProject, 'gradle'), { recursive: true, force: true });
          fs.chmodSync(path.join(reactNativeAndroidProject, 'gradlew'), 0o755);
          logs.push('Using the React Native Gradle plugin wrapper for a compatible Gradle toolchain.');
        }
      }
      logs.push('React Native project dependencies are ready for the Android Gradle build.');
    }

    // Flutter projects must be built through the Flutter CLI so Flutter owns
    // Android project configuration, plugin resolution, and the Gradle invocation.
    // Do not route Flutter through the generic Gradle strategy.
    if (strategy.strategyName === 'flutter') {
      const flutterAndroidPath = path.join(projectPath, 'android');

      let flutterExecutor: FlutterExecutor;
      try {
        flutterExecutor = await resolveFlutterExecutor(projectPath);
      } catch (resolveErr: any) {
        const error = resolveErr.message || 'Flutter SDK could not be resolved.';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      if (flutterExecutor.mode === 'ubuntu-proot') {
        logs.push('Native Termux Flutter is not runnable; using Ubuntu PRoot Flutter SDK.');
        logs.push('Flutter PRoot SDK: /opt/flutter/bin/flutter');
        logs.push('Flutter Android SDK: /opt/android-sdk');
      } else {
        logs.push('Using the native Flutter SDK.');
      }

      try {
        if (!fs.existsSync(flutterAndroidPath)) {
          logs.push(
            'Flutter Android platform missing; generating it with flutter create --platforms=android.',
          );
          await regenerateFlutterAndroidPlatform(projectPath, logs, flutterExecutor);
        } else if (!isFlutterAndroidProjectCompatible(flutterAndroidPath)) {
          logs.push(
            'Existing Flutter Android platform is unsupported by the installed Flutter SDK.',
          );
          await regenerateFlutterAndroidPlatform(projectPath, logs, flutterExecutor);
        } else {
          logs.push('Existing Flutter Android platform is Flutter-compatible.');
        }
      } catch (flutterCreateErr: any) {
        const error = 'Flutter Android platform generation/recovery failed: ' + flutterCreateErr.message;
        logs.push('Error: ' + error);
        return { success: false, logs, error };
      }

      if (!fs.existsSync(path.join(projectPath, 'android', 'app'))) {
        const error = 'Flutter Android platform is not available after compatibility recovery: android/app is missing.';
        logs.push('Error: ' + error);
        return { success: false, logs, error };
      }
      const flutterAndroidProjectPath = path.join(projectPath, 'android');
      const flutterMirrorUpdated = ensureMavenCentralMirror(flutterAndroidProjectPath);
      logs.push(`Flutter Gradle mirror setup: ${flutterMirrorUpdated ? 'inserted trusted mirror' : 'already present or no repository block changed'}.`);
      const sdkPath = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
      const localPropertiesPath = path.join(flutterAndroidProjectPath, 'local.properties');

      if (sdkPath) {
        fs.writeFileSync(localPropertiesPath, `sdk.dir=${sdkPath}\n`);
        logs.push('Generated local.properties from ANDROID_HOME.');
      }

      if (ensureAapt2Override(flutterAndroidProjectPath)) {
        logs.push(
          `Using AAPT2 override: ${process.env.AAPT2_PATH || '/data/data/com.termux/files/usr/bin/aapt2'}`,
        );
      }

      const flutterEnvironment = getGradleEnvironment(flutterAndroidProjectPath);
      logs.push(`Flutter Android build environment: JAVA_HOME=${flutterEnvironment.JAVA_HOME || 'default'}`);

      const flutterPubGetCommand = flutterCommand(flutterExecutor, 'pub get');
      const flutterBuildCommand = flutterCommand(flutterExecutor, 'build apk --debug');
      logs.push(`Executing Flutter command: ${flutterExecutor.displayCommand} pub get && ${flutterExecutor.displayCommand} build apk --debug`);

      try {
        const { stdout, stderr } = await execAsync(flutterPubGetCommand + ' && ' + flutterBuildCommand, {
          cwd: projectPath,
          timeout: BUILD_TIMEOUT_MS,
          env: flutterEnvironment,
        });
        if (stdout) logs.push(`[Flutter Output]: ${stdout.slice(-4000)}`);
        if (stderr) logs.push(`[Flutter Stderr]: ${stderr.slice(-2000)}`);
      } catch (flutterErr: any) {
        const stdout = flutterErr.stdout ? String(flutterErr.stdout).slice(-4000) : '';
        const stderr = flutterErr.stderr ? String(flutterErr.stderr).slice(-4000) : '';
        logs.push(`[Flutter Failure]: ${flutterErr.message}`);
        if (stdout) logs.push(`[Flutter Output]: ${stdout}`);
        if (stderr) logs.push(`[Flutter Stderr]: ${stderr}`);
        return {
          success: false,
          logs,
          error: `Flutter APK build failed: ${flutterErr.message}`,
        };
      }

      const flutterApks = findApks(path.join(projectPath, 'build', 'app', 'outputs', 'flutter-apk'));
      if (!flutterApks.length) {
        const error = 'Flutter completed without errors but no APK was found in build/app/outputs/flutter-apk/.';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      const apkPath = flutterApks.find(p => p.endsWith('app-debug.apk')) ?? flutterApks.find(p => p.includes('debug')) ?? flutterApks[0];

      let validated: { size: number; sha256: string };
      try {
        validated = await assertRealApk(apkPath);
      } catch (validationErr: any) {
        logs.push(`Error: ${validationErr.message}`);
        return { success: false, logs, error: validationErr.message };
      }

      logs.push(
        `Build finished. Verified real Flutter APK at ${apkPath} (${validated.size} bytes, SHA-256 ${validated.sha256}).`,
      );

      return {
        success: true,
        logs,
        outputPath: apkPath,
      };
    }
    const androidProjectPath =
      syncedAndroidProjectPath && fs.existsSync(path.join(syncedAndroidProjectPath, 'app'))
        ? syncedAndroidProjectPath
        : findAndroidProjectRoot(projectPath);
    if (!androidProjectPath) {
      const error =
        'No Android Gradle project with an app/ module was found.';
      logs.push(`Error: ${error}`);
      return { success: false, logs, error };
    }

    // A real native Android build requires an app/ module to exist.
    // If it doesn't, there is nothing to build — fail honestly instead
    // of pretending a build happened.
    const appDir = path.join(androidProjectPath, 'app');
    if (!fs.existsSync(appDir)) {
      const error = 'No Android app module (app/) found — cannot run a Gradle build.';
      logs.push(`Error: ${error}`);
      return { success: false, logs, error };
    }

    const androidMirrorUpdated = ensureMavenCentralMirror(androidProjectPath);
    logs.push(`Android Gradle mirror setup: ${androidMirrorUpdated ? 'inserted trusted mirror' : 'already present or no repository block changed'}.`);

    const sdkPath = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
    const localPropertiesPath = path.join(
      androidProjectPath,
      'local.properties',
    );
    if (sdkPath && !fs.existsSync(localPropertiesPath)) {
      fs.writeFileSync(localPropertiesPath, `sdk.dir=${sdkPath}\n`);
      logs.push('Generated local.properties from ANDROID_HOME.');
    }

    if (ensureAapt2Override(androidProjectPath)) {
      logs.push(
        `Using AAPT2 override: ${process.env.AAPT2_PATH || '/data/data/com.termux/files/usr/bin/aapt2'}`,
      );
    } else {
      logs.push(
        'AAPT2 override not applied because the configured AAPT2 binary was not found.',
      );
    }

    if (ensureReferencedDebugKeystore(androidProjectPath)) {
      logs.push(
        'Referenced debug.keystore was made available at the Gradle project root.',
      );
    }

    const gradlewPath = path.join(androidProjectPath, 'gradlew');
    let gradleCommand = 'gradle';

    if (fs.existsSync(gradlewPath)) {
      try {
        fs.chmodSync(gradlewPath, 0o755);
      } catch {
        // Non-fatal: chmod can fail on some filesystems; bash below can still
        // execute a readable wrapper script.
      }
      gradleCommand = 'bash ./gradlew';
      logs.push('Using the project Gradle Wrapper.');
    } else {
      // Do not generate a wrapper with a hard-coded version. Android projects
      // may require a newer Gradle than the builder template, especially when
      // they use a newer Android Gradle Plugin. The installed Gradle version
      // is the user's explicit build environment and is used as-is.
      logs.push(
        'gradlew not found — using the installed Gradle version without generating a wrapper.',
      );
      try {
        const { stdout } = await execAsync('gradle --version', {
          cwd: androidProjectPath,
          timeout: 30_000,
          maxBuffer: 256 * 1024,
        });
        const versionLine = stdout
          .split(/\r?\n/)
          .find((line) => line.trim().startsWith('Gradle '));
        logs.push(`Installed Gradle detected: ${versionLine?.trim() || 'unknown version'}`);
      } catch (gradleErr: any) {
        const error = `No project Gradle Wrapper and installed Gradle is unavailable: ${gradleErr.message}`;
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }
    }

    const command = `${gradleCommand} assembleDebug --no-daemon --stacktrace`;
    logs.push(`Executing Gradle command: ${command}`);
    const gradleEnvironment =
      strategy.strategyName === 'react-native' || gradleCommand === 'bash ./gradlew'
        ? getGradleEnvironment(androidProjectPath)
        : process.env;
    if (gradleEnvironment.JAVA_HOME !== process.env.JAVA_HOME) {
      logs.push(`Using Gradle Java runtime: ${gradleEnvironment.JAVA_HOME}`);
    }
    try {
      const { stdout, stderr } = await execAsync(command, {
        cwd: androidProjectPath,
        timeout: BUILD_TIMEOUT_MS,
        env: gradleEnvironment,
      });
      if (stdout) logs.push(`[Gradle Output]: ${stdout.slice(-2000)}`);
      if (stderr) logs.push(`[Gradle Stderr]: ${stderr.slice(-1000)}`);
    } catch (cmdErr: any) {
      const stdout = cmdErr.stdout ? String(cmdErr.stdout).slice(-2000) : '';
      const stderr = cmdErr.stderr ? String(cmdErr.stderr).slice(-2000) : '';
      logs.push(`[Gradle Failure]: ${cmdErr.message}`);
      if (stdout) logs.push(`[Gradle Output]: ${stdout}`);
      if (stderr) logs.push(`[Gradle Stderr]: ${stderr}`);

      // A project Gradle wrapper may be present but unusable because its
      // distribution is not cached or cannot be downloaded on Termux.
      // Preserve wrapper-first behavior, but recover with the installed
      // Gradle only for an identifiable wrapper bootstrap/network failure.
      if (
        !isGradleWrapperBootstrapFailure(cmdErr) &&
        !isGradleJavaCompatibilityFailure(cmdErr)
      ) {
        return {
          success: false,
          logs,
          error: `Gradle build failed: ${cmdErr.message}`,
        };
      }

      logs.push(
        'Gradle Wrapper bootstrap failed; checking the installed Gradle fallback.',
      );

      try {
        const { stdout: versionOutput } = await execAsync('gradle --version', {
          cwd: androidProjectPath,
          timeout: 30_000,
          maxBuffer: 256 * 1024,
        });
        const versionLine = versionOutput
          .split(/\r?\n/)
          .find((line) => line.trim().startsWith('Gradle '));
        logs.push(
          `Installed Gradle fallback available: ${versionLine?.trim() || 'unknown version'}`,
        );

        const fallbackCommand = 'gradle assembleDebug --no-daemon --stacktrace';
        logs.push(`Executing fallback Gradle command: ${fallbackCommand}`);
        const fallbackResult = await execAsync(fallbackCommand, {
          cwd: androidProjectPath,
          timeout: BUILD_TIMEOUT_MS,
        });
        if (fallbackResult.stdout) {
          logs.push(`[Fallback Gradle Output]: ${String(fallbackResult.stdout).slice(-2000)}`);
        }
        if (fallbackResult.stderr) {
          logs.push(`[Fallback Gradle Stderr]: ${String(fallbackResult.stderr).slice(-1000)}`);
        }
        logs.push('Installed Gradle fallback completed successfully.');
      } catch (fallbackErr: any) {
        const fallbackStdout = fallbackErr.stdout
          ? String(fallbackErr.stdout).slice(-2000)
          : '';
        const fallbackStderr = fallbackErr.stderr
          ? String(fallbackErr.stderr).slice(-2000)
          : '';
        logs.push(`[Fallback Gradle Failure]: ${fallbackErr.message}`);
        if (fallbackStdout) logs.push(`[Fallback Gradle Output]: ${fallbackStdout}`);
        if (fallbackStderr) logs.push(`[Fallback Gradle Stderr]: ${fallbackStderr}`);
        return {
          success: false,
          logs,
          error: `Gradle wrapper and installed Gradle fallback failed: ${fallbackErr.message}`,
        };
      }
    }

    // Locate the actual APK produced by Gradle. Do not assume a filename —
    // search the real output tree.
    const apks = findApks(path.join(androidProjectPath, 'app/build/outputs/apk'));
    if (!apks.length) {
      const error = 'Gradle finished without errors but no APK was found in app/build/outputs/apk/. The build did not actually produce an artifact.';
      logs.push(`Error: ${error}`);
      return { success: false, logs, error };
    }

    // Prefer a debug APK if multiple were produced (e.g. flavors).
    const apkPath = apks.find(p => p.includes('debug')) ?? apks[0];

    let validated: { size: number; sha256: string };
    try {
      validated = await assertRealApk(apkPath);
    } catch (validationErr: any) {
      logs.push(`Error: ${validationErr.message}`);
      return { success: false, logs, error: validationErr.message };
    }

    if (strategy.strategyName === 'react-native') {
      const propertiesPath = path.join(androidProjectPath, 'gradle.properties');
      const properties = fs.existsSync(propertiesPath)
        ? fs.readFileSync(propertiesPath, 'utf8')
        : '';
      const hermesEnabled = /^hermesEnabled\s*=\s*true\s*$/im.test(properties);

      try {
        const nativeLibraries = await validateReactNativeApkNativeRuntime(
          apkPath,
          hermesEnabled,
        );
        logs.push(
          `React Native native runtime artifact check passed: ${nativeLibraries.join(', ')} (arm64-v8a).`,
        );
      } catch (runtimeArtifactError: any) {
        const error = runtimeArtifactError.message || String(runtimeArtifactError);
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }
    }

    logs.push(
      `Build finished. Verified real APK at ${apkPath} (${validated.size} bytes, SHA-256 ${validated.sha256}).`
    );

    return {
      success: true,
      logs,
      outputPath: apkPath
    };
  } catch (err: any) {
    logs.push(`Fatal build failure: ${err.message}`);
    return {
      success: false,
      logs,
      error: err.message
    };
  }
}
 && next === '/') {
      const tokenStart = index;
      index += 2;
      let value = '';
      while (index < content.length) {
        if (content[index] === '/' && content[index + 1] === '
      const tokenStart = index;
      const quote = current;
      const triple = content.slice(index, index + 3) === quote.repeat(3);
      index += triple ? 3 : 1;
      let value = '';
      while (index < content.length) {
        if (triple && content.slice(index, index + 3) === quote.repeat(3)) {
          index += 3;
          break;
        }
        if (!triple && content[index] === quote) {
          index += 1;
          break;
        }
        if (content[index] === '\\' && index + 1 < content.length) {
          value += content[index + 1];
          index += 2;
        } else {
          value += content[index];
          index += 1;
        }
      }
      tokens.push({ kind: 'string', value, start: tokenStart, end: index });
      continue;
    }
    if (/[A-Za-z_$]/.test(current)) {
      const tokenStart = index;
      index += 1;
      while (index < content.length && /[A-Za-z0-9_$]/.test(content[index])) index += 1;
      tokens.push({ kind: 'identifier', value: content.slice(tokenStart, index), start: tokenStart, end: index });
      continue;
    }

    tokens.push({ kind: 'punctuation', value: current, start: index, end: index + 1 });
    index += 1;
  }

  return tokens;
}

function isTrustedGoogleMavenUrl(candidate: string): boolean {
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'https:' &&
      parsed.hostname.toLowerCase() === 'maven-central.storage-download.googleapis.com' &&
      parsed.pathname.replace(/\/+$/, '') === '/maven2' &&
      !parsed.username &&
      !parsed.password &&
      !parsed.port;
  } catch {
    return false;
  }
}

/**
 * A mirror counts only when its URL is a literal value assigned to url
 * inside an executable Maven declaration. Comments, unrelated strings,
 * mavenCentral(), and attacker-controlled hosts do not qualify.
 */
export function hasGoogleMavenCentralMirror(content: string): boolean {
  const tokens = tokenizeGradle(content);

  for (let index = 0; index < tokens.length - 1; index += 1) {
    if (tokens[index].kind !== 'identifier' || tokens[index].value !== 'maven') continue;
    if (tokens[index + 1].value !== '{') continue;

    let depth = 1;
    let end = index + 2;
    for (; end < tokens.length && depth > 0; end += 1) {
      if (tokens[end].value === '{') depth += 1;
      else if (tokens[end].value === '}') depth -= 1;
    }
    if (depth !== 0) continue;

    const block = tokens.slice(index + 2, end - 1);
    for (let cursor = 0; cursor < block.length; cursor += 1) {
      if (block[cursor].kind !== 'identifier' || block[cursor].value !== 'url') continue;
      if (cursor > 0 && block[cursor - 1].value === '.') continue;

      let valueIndex = cursor + 1;
      if (block[valueIndex]?.value === '=') valueIndex += 1;
      if (block[valueIndex]?.kind === 'identifier' && block[valueIndex].value === 'uri') {
        if (block[valueIndex + 1]?.value !== '(') continue;
        valueIndex += 2;
      }

      const value = block[valueIndex];
      if (value?.kind === 'string' && isTrustedGoogleMavenUrl(value.value)) return true;
    }

    index = end - 1;
  }

  return false;
}

/**
 * Find executable repositories { ... } blocks. Token positions come from the
 * comment/string-aware lexer, so commented examples and string contents are
 * never considered insertion targets. Nested project scopes are all retained.
 */
function findGradleRepositoryBlocks(content: string): Array<{
  openingEnd: number;
  bodyStart: number;
  bodyEnd: number;
}> {
  const tokens = tokenizeGradle(content);
  const blocks: Array<{ openingEnd: number; bodyStart: number; bodyEnd: number }> = [];

  for (let index = 0; index < tokens.length - 1; index += 1) {
    const name = tokens[index];
    const opening = tokens[index + 1];
    if (
      name.kind !== 'identifier' ||
      name.value !== 'repositories' ||
      opening.value !== '{'
    ) continue;

    let depth = 1;
    let end = index + 2;
    for (; end < tokens.length && depth > 0; end += 1) {
      if (tokens[end].value === '{') depth += 1;
      else if (tokens[end].value === '}') depth -= 1;
    }
    if (depth !== 0) continue;

    const closing = tokens[end - 1];
    blocks.push({
      openingEnd: opening.end,
      bodyStart: opening.end,
      bodyEnd: closing.start,
    });
    index += 1;
  }

  return blocks;
}

function hasGoogleMavenCentralMirrorInRepositoryScope(
  content: string,
  scope: { bodyStart: number; bodyEnd: number },
  allScopes: Array<{ bodyStart: number; bodyEnd: number }>,
): boolean {
  // Exclude nested repositories blocks: each repository scope must prove its
  // own mirror declaration rather than inheriting one from a child scope.
  const nestedScopes = allScopes
    .filter((candidate) =>
      candidate.bodyStart > scope.bodyStart &&
      candidate.bodyEnd < scope.bodyEnd
    )
    .filter((candidate, _index, candidates) =>
      !candidates.some((other) =>
        other !== candidate &&
        other.bodyStart > scope.bodyStart &&
        other.bodyEnd < candidate.bodyStart &&
        other.bodyEnd > candidate.bodyEnd
      )
    )
    .sort((left, right) => left.bodyStart - right.bodyStart);

  let cursor = scope.bodyStart;
  for (const nested of nestedScopes) {
    if (nested.bodyStart > cursor &&
        hasGoogleMavenCentralMirror(content.slice(cursor, nested.bodyStart))) {
      return true;
    }
    cursor = Math.max(cursor, nested.bodyEnd);
  }

  return cursor < scope.bodyEnd &&
    hasGoogleMavenCentralMirror(content.slice(cursor, scope.bodyEnd));
}

/**
 * Insert a trusted Maven Central mirror before existing repositories in the
 * generated Android Gradle project. Only executable, balanced repository
 * blocks are edited; comments and strings are ignored by the lexer.
 */
export function ensureMavenCentralMirror(androidProjectPath: string): boolean {
  const files = [
    path.join(androidProjectPath, 'settings.gradle'),
    path.join(androidProjectPath, 'settings.gradle.kts'),
    path.join(androidProjectPath, 'build.gradle'),
    path.join(androidProjectPath, 'build.gradle.kts'),
    path.join(androidProjectPath, 'app', 'build.gradle'),
    path.join(androidProjectPath, 'app', 'build.gradle.kts'),
  ];
  let updated = false;
  for (const filePath of files) {
    if (!fs.existsSync(filePath)) continue;
    const content = fs.readFileSync(filePath, 'utf8');
    const kotlinDsl = filePath.endsWith('.kts');
    const repository = kotlinDsl
      ? 'maven { url = uri("https://maven-central.storage-download.googleapis.com/maven2/") }'
      : 'maven { url "https://maven-central.storage-download.googleapis.com/maven2/" }';

    const insertions = findGradleRepositoryBlocks(content)
      .filter((block, _index, allBlocks) =>
        !hasGoogleMavenCentralMirrorInRepositoryScope(content, block, allBlocks)
      )
      .map((block) => block.openingEnd)
      .sort((left, right) => right - left);

    let next = content;
    for (const position of insertions) {
      next = next.slice(0, position) + '\n        ' + repository + next.slice(position);
    }
    if (next !== content) {
      fs.writeFileSync(filePath, next);
      updated = true;
    }
  }
  return updated;
}

function getGradleEnvironment(androidProjectPath: string): NodeJS.ProcessEnv {
  const requiredVersion = detectProjectJavaVersion(androidProjectPath);

  // Use the project's required JDK when it is installed.
  // If Java 21 is required but unavailable, fall back to Java 17 only so
  // the actual Gradle/Javac error is preserved instead of failing silently.
  const selectedHome =
    findJavaHome(requiredVersion) ??
    (requiredVersion === 21 ? findJavaHome(17) : undefined);

  if (!selectedHome) return process.env;

  return {
    ...process.env,
    JAVA_HOME: selectedHome,
    PATH: `${path.join(selectedHome, 'bin')}${path.delimiter}${process.env.PATH || ''}`,
  };
}
export function isGradleJavaCompatibilityFailure(error: unknown): boolean {
  const text = commandErrorText(error);
  return /Unsupported class file major version|requires Java .* to run|Could not determine java version/i.test(text);
}

function shellQuote(value: string): string {
  return "'" + value.replace(/'/g, "'\\''") + "'";
}

export interface FlutterExecutor {
  mode: 'native' | 'ubuntu-proot';
  commandPrefix: string;
  displayCommand: string;
  executable: string;
  prefixArgs: string[];
}

/**
 * Resolve a Flutter executable that can actually run in the current Termux
 * environment. A Flutter checkout can exist on the Termux filesystem while
 * its bundled Dart ELF cannot execute there. In that case use the working
 * Ubuntu PRoot Flutter SDK instead of repeatedly invoking the broken host
 * SDK.
 */
async function resolveFlutterExecutor(projectPath: string): Promise<FlutterExecutor> {
  const prootDistro = process.env.FLUTTER_PROOT_DISTRO || 'ubuntu';
  const prootFlutter = process.env.FLUTTER_PROOT_PATH || '/opt/flutter/bin/flutter';

  try {
    await execAsync('command -v flutter', { cwd: projectPath, timeout: 5_000, maxBuffer: 64 * 1024 });
    const dartPath = path.join(process.env.HOME || '', 'flutter', 'bin', 'cache', 'dart-sdk', 'bin', 'dart');

    // Termux Flutter commonly leaves a script on PATH even when the bundled
    // Dart ELF is not executable. Prefer the known-good Ubuntu PRoot SDK when
    // that broken-Dart signature is present.
    if (dartPath && fs.existsSync(dartPath)) {
      try {
        await execAsync('timeout 12s flutter --version', {
          cwd: projectPath,
          timeout: 15_000,
          maxBuffer: 128 * 1024,
        });
        return { mode: 'native', commandPrefix: 'flutter', displayCommand: 'flutter', executable: 'flutter', prefixArgs: [] };
      } catch {
        // Fall through to the Ubuntu PRoot Flutter SDK.
      }
    } else {
      return { mode: 'native', commandPrefix: 'flutter', displayCommand: 'flutter', executable: 'flutter', prefixArgs: [] };
    }
  } catch {
    // No native Flutter command; try the configured Ubuntu PRoot SDK.
  }

  try {
    await execAsync(
      'proot-distro login ' + shellQuote(prootDistro) + ' -- ' + shellQuote(prootFlutter) + ' --version',
      { cwd: projectPath, timeout: 30_000, maxBuffer: 128 * 1024 },
    );
  } catch (error) {
    throw new Error(
      'No runnable Flutter SDK found. Native Termux Flutter is unavailable/broken and ' +
      prootDistro + ':' + prootFlutter + ' could not be executed: ' + commandErrorText(error),
    );
  }

  const inner = [
    'export ANDROID_HOME=/opt/android-sdk',
    'export ANDROID_SDK_ROOT=/opt/android-sdk',
    'if command -v java >/dev/null 2>&1; then export JAVA_HOME="$(dirname "$(dirname "$(readlink -f "$(command -v java)")")")"; fi',
    'cd ' + shellQuote(projectPath),
    shellQuote(prootFlutter) + ' "$@"',
  ].join('; ');

  return {
    mode: 'ubuntu-proot',
    commandPrefix: 'proot-distro login ' + shellQuote(prootDistro) + ' -- sh -lc ' + shellQuote(inner) + ' --',
    displayCommand: 'proot-distro login ' + prootDistro + ' -- ' + prootFlutter,
    executable: 'proot-distro',
    prefixArgs: ['login', prootDistro, '--', 'sh', '-lc', inner, '--'],
  };
}

export function flutterCommand(executor: FlutterExecutor, command: string | string[]): string {
  if (typeof command === 'string') {
    // These call sites use fixed, application-authored Flutter subcommands.
    if (executor.mode === 'native') return executor.commandPrefix + ' ' + command;
    return executor.commandPrefix + ' ' + command.split(' ').map(shellQuote).join(' ');
  }

  // Keep each argument distinct and quote it for both native-shell and PRoot
  // execution. In particular, generated filesystem paths must never be
  // concatenated into a shell command as raw user-influenced text.
  return executor.commandPrefix + ' ' + command.map(shellQuote).join(' ');
}

export async function executeBuildJob(
  projectPath: string,
  strategy: BuildStrategy,
  appName?: string,
): Promise<BuildJobResult> {
  const logs: string[] = [];
  let syncedAndroidProjectPath: string | undefined;

  if (strategy.strategyName === 'unknown') {
    return {
      success: false,
      logs: ['Error: Unknown build strategy.'],
      error: 'Invalid strategy'
    };
  }

  try {
    if (!fs.existsSync(projectPath)) {
      fs.mkdirSync(projectPath, { recursive: true });
    }

    logs.push(`Starting build execution for strategy: ${strategy.strategyName}`);

    // If Web Wrapper strategy, build web app first then inject Android template
    if (strategy.strategyName === 'web-wrapper') {
      logs.push('Building web application before Android wrapper...');

      const webProjectPath = findWebProjectRoot(projectPath);
      if (webProjectPath !== projectPath) {
        logs.push(`Nested web project detected: ${webProjectPath}`);
      }

      const webBuild = await buildWebProject(webProjectPath);
      logs.push(...webBuild.logs);

      if (!webBuild.success || !webBuild.outputDir) {
        const error = webBuild.error || 'Web build failed';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      logs.push('Injecting Android WebView Wrapper Template...');
      injectAndroidWrapper(
        projectPath,
        webBuild.outputDir,
        appName || 'GeneratedApp',
      );
      logs.push('Android WebView template successfully generated.');
    }

    if (strategy.strategyName === 'capacitor') {
      logs.push('Building Capacitor web assets before Android sync...');

      const webProjectPath = findWebProjectRoot(projectPath);
      if (webProjectPath !== projectPath) {
        logs.push(`Nested Capacitor project detected: ${webProjectPath}`);
      }

      const webBuild = await buildWebProject(webProjectPath);
      logs.push(...webBuild.logs);

      if (!webBuild.success || !webBuild.outputDir) {
        const error = webBuild.error || 'Capacitor web build failed';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      try {
        const syncResult = await syncCapacitorAndroid(webProjectPath);
        logs.push(...syncResult.logs);
        syncedAndroidProjectPath = syncResult.androidProjectPath;
        logs.push(`Capacitor Android project ready at ${syncedAndroidProjectPath}.`);
      } catch (syncError: any) {
        const error = `Capacitor Android sync failed: ${syncError.message}`;
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }
    }

    if (strategy.strategyName === 'react-native') {
      const packageJsonPath = path.join(projectPath, 'package.json');
      let packageJson: Record<string, unknown> = {};
      try {
        packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) as Record<string, unknown>;
      } catch (error: any) {
        const message = `React Native dependency setup failed: ${error.message}`;
        logs.push(`Error: ${message}`);
        return { success: false, logs, error: message };
      }

      const dependencies = {
        ...((packageJson.dependencies as Record<string, unknown> | undefined) ?? {}),
        ...((packageJson.devDependencies as Record<string, unknown> | undefined) ?? {}),
      };
      // app.json is also used by plain React Native projects and is not
      // sufficient evidence that Expo is installed. Only invoke Expo prebuild
      // when the project explicitly declares the Expo runtime dependency.
      const usesExpo = typeof dependencies.expo === 'string';

      const installPlan = nodeInstallCommand(projectPath);
      logs.push(
        `Installing React Native dependencies from ${installPlan.cwd}: ${installPlan.command}`,
      );
      try {
        const installResult = await execAsync(installPlan.command, {
          cwd: installPlan.cwd,
          timeout: BUILD_TIMEOUT_MS,
          env: process.env,
        });
        if (installResult.stdout) logs.push(`[Dependency stdout]: ${installResult.stdout.slice(-4000)}`);
        if (installResult.stderr) logs.push(`[Dependency stderr]: ${installResult.stderr.slice(-2000)}`);
      } catch (installError: any) {
        const message = `React Native dependency installation failed: ${commandErrorText(installError)}`;
        logs.push(`Error: ${message}`);
        return { success: false, logs, error: message };
      }

      if (!findAndroidProjectRoot(projectPath) && usesExpo) {
        logs.push('Expo Android project missing; running local Expo prebuild.');
        try {
          const prebuild = await execAsync('npx expo prebuild --platform android --no-install --non-interactive', {
            cwd: projectPath,
            timeout: BUILD_TIMEOUT_MS,
            env: process.env,
          });
          if (prebuild.stdout) logs.push(`[Expo prebuild stdout]: ${prebuild.stdout.slice(-4000)}`);
          if (prebuild.stderr) logs.push(`[Expo prebuild stderr]: ${prebuild.stderr.slice(-2000)}`);
        } catch (prebuildError: any) {
          const message = `Expo Android prebuild failed: ${commandErrorText(prebuildError)}`;
          logs.push(`Error: ${message}`);
          return { success: false, logs, error: message };
        }
      }

      if (!findAndroidProjectRoot(projectPath) && !usesExpo) {
        logs.push('Bare React Native Android platform missing; generating it with the version-pinned React Native Community CLI.');
        try {
          const generated = await generateReactNativeAndroidScaffold(
            projectPath,
            dependencies['react-native'],
          );
          logs.push(`Generated Android platform with React Native ${generated.reactNativeVersion} / Community CLI ${generated.cliVersion} at ${generated.androidPath}.`);
        } catch (scaffoldError: any) {
          const message = `Bare React Native Android scaffold generation failed: ${commandErrorText(scaffoldError)}`;
          logs.push(`Error: ${message}`);
          return { success: false, logs, error: message };
        }
      }

      if (!findAndroidProjectRoot(projectPath)) {
        const message = usesExpo
          ? 'Expo prebuild completed without producing an Android Gradle project.'
          : 'Bare React Native scaffold generation completed without producing a usable Android Gradle project.';
        logs.push(`Error: ${message}`);
        return { success: false, logs, error: message };
      }

      const reactNativeAndroidProject = findAndroidProjectRoot(projectPath);
      if (reactNativeAndroidProject) {
        ensureReactNativeHermesCommand(projectPath, reactNativeAndroidProject, logs);
        ensureReactNativeTermuxCmakeTooling(projectPath, reactNativeAndroidProject, logs);
        const reactNativeMirrorUpdated = ensureMavenCentralMirror(reactNativeAndroidProject);
        logs.push(`React Native Gradle mirror setup: ${reactNativeMirrorUpdated ? 'inserted trusted mirror' : 'already present or no repository block changed'}.`);
      }
      if (reactNativeAndroidProject && !fs.existsSync(path.join(reactNativeAndroidProject, 'gradlew'))) {
        const reactNativePluginRoot = path.join(projectPath, 'node_modules', '@react-native', 'gradle-plugin');
        const pluginWrapper = path.join(reactNativePluginRoot, 'gradlew');
        const pluginWrapperDir = path.join(reactNativePluginRoot, 'gradle');
        if (fs.existsSync(pluginWrapper) && fs.existsSync(pluginWrapperDir)) {
          fs.copyFileSync(pluginWrapper, path.join(reactNativeAndroidProject, 'gradlew'));
          fs.cpSync(pluginWrapperDir, path.join(reactNativeAndroidProject, 'gradle'), { recursive: true, force: true });
          fs.chmodSync(path.join(reactNativeAndroidProject, 'gradlew'), 0o755);
          logs.push('Using the React Native Gradle plugin wrapper for a compatible Gradle toolchain.');
        }
      }
      logs.push('React Native project dependencies are ready for the Android Gradle build.');
    }

    // Flutter projects must be built through the Flutter CLI so Flutter owns
    // Android project configuration, plugin resolution, and the Gradle invocation.
    // Do not route Flutter through the generic Gradle strategy.
    if (strategy.strategyName === 'flutter') {
      const flutterAndroidPath = path.join(projectPath, 'android');

      let flutterExecutor: FlutterExecutor;
      try {
        flutterExecutor = await resolveFlutterExecutor(projectPath);
      } catch (resolveErr: any) {
        const error = resolveErr.message || 'Flutter SDK could not be resolved.';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      if (flutterExecutor.mode === 'ubuntu-proot') {
        logs.push('Native Termux Flutter is not runnable; using Ubuntu PRoot Flutter SDK.');
        logs.push('Flutter PRoot SDK: /opt/flutter/bin/flutter');
        logs.push('Flutter Android SDK: /opt/android-sdk');
      } else {
        logs.push('Using the native Flutter SDK.');
      }

      try {
        if (!fs.existsSync(flutterAndroidPath)) {
          logs.push(
            'Flutter Android platform missing; generating it with flutter create --platforms=android.',
          );
          await regenerateFlutterAndroidPlatform(projectPath, logs, flutterExecutor);
        } else if (!isFlutterAndroidProjectCompatible(flutterAndroidPath)) {
          logs.push(
            'Existing Flutter Android platform is unsupported by the installed Flutter SDK.',
          );
          await regenerateFlutterAndroidPlatform(projectPath, logs, flutterExecutor);
        } else {
          logs.push('Existing Flutter Android platform is Flutter-compatible.');
        }
      } catch (flutterCreateErr: any) {
        const error = 'Flutter Android platform generation/recovery failed: ' + flutterCreateErr.message;
        logs.push('Error: ' + error);
        return { success: false, logs, error };
      }

      if (!fs.existsSync(path.join(projectPath, 'android', 'app'))) {
        const error = 'Flutter Android platform is not available after compatibility recovery: android/app is missing.';
        logs.push('Error: ' + error);
        return { success: false, logs, error };
      }
      const flutterAndroidProjectPath = path.join(projectPath, 'android');
      const flutterMirrorUpdated = ensureMavenCentralMirror(flutterAndroidProjectPath);
      logs.push(`Flutter Gradle mirror setup: ${flutterMirrorUpdated ? 'inserted trusted mirror' : 'already present or no repository block changed'}.`);
      const sdkPath = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
      const localPropertiesPath = path.join(flutterAndroidProjectPath, 'local.properties');

      if (sdkPath) {
        fs.writeFileSync(localPropertiesPath, `sdk.dir=${sdkPath}\n`);
        logs.push('Generated local.properties from ANDROID_HOME.');
      }

      if (ensureAapt2Override(flutterAndroidProjectPath)) {
        logs.push(
          `Using AAPT2 override: ${process.env.AAPT2_PATH || '/data/data/com.termux/files/usr/bin/aapt2'}`,
        );
      }

      const flutterEnvironment = getGradleEnvironment(flutterAndroidProjectPath);
      logs.push(`Flutter Android build environment: JAVA_HOME=${flutterEnvironment.JAVA_HOME || 'default'}`);

      const flutterPubGetCommand = flutterCommand(flutterExecutor, 'pub get');
      const flutterBuildCommand = flutterCommand(flutterExecutor, 'build apk --debug');
      logs.push(`Executing Flutter command: ${flutterExecutor.displayCommand} pub get && ${flutterExecutor.displayCommand} build apk --debug`);

      try {
        const { stdout, stderr } = await execAsync(flutterPubGetCommand + ' && ' + flutterBuildCommand, {
          cwd: projectPath,
          timeout: BUILD_TIMEOUT_MS,
          env: flutterEnvironment,
        });
        if (stdout) logs.push(`[Flutter Output]: ${stdout.slice(-4000)}`);
        if (stderr) logs.push(`[Flutter Stderr]: ${stderr.slice(-2000)}`);
      } catch (flutterErr: any) {
        const stdout = flutterErr.stdout ? String(flutterErr.stdout).slice(-4000) : '';
        const stderr = flutterErr.stderr ? String(flutterErr.stderr).slice(-4000) : '';
        logs.push(`[Flutter Failure]: ${flutterErr.message}`);
        if (stdout) logs.push(`[Flutter Output]: ${stdout}`);
        if (stderr) logs.push(`[Flutter Stderr]: ${stderr}`);
        return {
          success: false,
          logs,
          error: `Flutter APK build failed: ${flutterErr.message}`,
        };
      }

      const flutterApks = findApks(path.join(projectPath, 'build', 'app', 'outputs', 'flutter-apk'));
      if (!flutterApks.length) {
        const error = 'Flutter completed without errors but no APK was found in build/app/outputs/flutter-apk/.';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      const apkPath = flutterApks.find(p => p.endsWith('app-debug.apk')) ?? flutterApks.find(p => p.includes('debug')) ?? flutterApks[0];

      let validated: { size: number; sha256: string };
      try {
        validated = await assertRealApk(apkPath);
      } catch (validationErr: any) {
        logs.push(`Error: ${validationErr.message}`);
        return { success: false, logs, error: validationErr.message };
      }

      logs.push(
        `Build finished. Verified real Flutter APK at ${apkPath} (${validated.size} bytes, SHA-256 ${validated.sha256}).`,
      );

      return {
        success: true,
        logs,
        outputPath: apkPath,
      };
    }
    const androidProjectPath =
      syncedAndroidProjectPath && fs.existsSync(path.join(syncedAndroidProjectPath, 'app'))
        ? syncedAndroidProjectPath
        : findAndroidProjectRoot(projectPath);
    if (!androidProjectPath) {
      const error =
        'No Android Gradle project with an app/ module was found.';
      logs.push(`Error: ${error}`);
      return { success: false, logs, error };
    }

    // A real native Android build requires an app/ module to exist.
    // If it doesn't, there is nothing to build — fail honestly instead
    // of pretending a build happened.
    const appDir = path.join(androidProjectPath, 'app');
    if (!fs.existsSync(appDir)) {
      const error = 'No Android app module (app/) found — cannot run a Gradle build.';
      logs.push(`Error: ${error}`);
      return { success: false, logs, error };
    }

    const androidMirrorUpdated = ensureMavenCentralMirror(androidProjectPath);
    logs.push(`Android Gradle mirror setup: ${androidMirrorUpdated ? 'inserted trusted mirror' : 'already present or no repository block changed'}.`);

    const sdkPath = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
    const localPropertiesPath = path.join(
      androidProjectPath,
      'local.properties',
    );
    if (sdkPath && !fs.existsSync(localPropertiesPath)) {
      fs.writeFileSync(localPropertiesPath, `sdk.dir=${sdkPath}\n`);
      logs.push('Generated local.properties from ANDROID_HOME.');
    }

    if (ensureAapt2Override(androidProjectPath)) {
      logs.push(
        `Using AAPT2 override: ${process.env.AAPT2_PATH || '/data/data/com.termux/files/usr/bin/aapt2'}`,
      );
    } else {
      logs.push(
        'AAPT2 override not applied because the configured AAPT2 binary was not found.',
      );
    }

    if (ensureReferencedDebugKeystore(androidProjectPath)) {
      logs.push(
        'Referenced debug.keystore was made available at the Gradle project root.',
      );
    }

    const gradlewPath = path.join(androidProjectPath, 'gradlew');
    let gradleCommand = 'gradle';

    if (fs.existsSync(gradlewPath)) {
      try {
        fs.chmodSync(gradlewPath, 0o755);
      } catch {
        // Non-fatal: chmod can fail on some filesystems; bash below can still
        // execute a readable wrapper script.
      }
      gradleCommand = 'bash ./gradlew';
      logs.push('Using the project Gradle Wrapper.');
    } else {
      // Do not generate a wrapper with a hard-coded version. Android projects
      // may require a newer Gradle than the builder template, especially when
      // they use a newer Android Gradle Plugin. The installed Gradle version
      // is the user's explicit build environment and is used as-is.
      logs.push(
        'gradlew not found — using the installed Gradle version without generating a wrapper.',
      );
      try {
        const { stdout } = await execAsync('gradle --version', {
          cwd: androidProjectPath,
          timeout: 30_000,
          maxBuffer: 256 * 1024,
        });
        const versionLine = stdout
          .split(/\r?\n/)
          .find((line) => line.trim().startsWith('Gradle '));
        logs.push(`Installed Gradle detected: ${versionLine?.trim() || 'unknown version'}`);
      } catch (gradleErr: any) {
        const error = `No project Gradle Wrapper and installed Gradle is unavailable: ${gradleErr.message}`;
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }
    }

    const command = `${gradleCommand} assembleDebug --no-daemon --stacktrace`;
    logs.push(`Executing Gradle command: ${command}`);
    const gradleEnvironment =
      strategy.strategyName === 'react-native' || gradleCommand === 'bash ./gradlew'
        ? getGradleEnvironment(androidProjectPath)
        : process.env;
    if (gradleEnvironment.JAVA_HOME !== process.env.JAVA_HOME) {
      logs.push(`Using Gradle Java runtime: ${gradleEnvironment.JAVA_HOME}`);
    }
    try {
      const { stdout, stderr } = await execAsync(command, {
        cwd: androidProjectPath,
        timeout: BUILD_TIMEOUT_MS,
        env: gradleEnvironment,
      });
      if (stdout) logs.push(`[Gradle Output]: ${stdout.slice(-2000)}`);
      if (stderr) logs.push(`[Gradle Stderr]: ${stderr.slice(-1000)}`);
    } catch (cmdErr: any) {
      const stdout = cmdErr.stdout ? String(cmdErr.stdout).slice(-2000) : '';
      const stderr = cmdErr.stderr ? String(cmdErr.stderr).slice(-2000) : '';
      logs.push(`[Gradle Failure]: ${cmdErr.message}`);
      if (stdout) logs.push(`[Gradle Output]: ${stdout}`);
      if (stderr) logs.push(`[Gradle Stderr]: ${stderr}`);

      // A project Gradle wrapper may be present but unusable because its
      // distribution is not cached or cannot be downloaded on Termux.
      // Preserve wrapper-first behavior, but recover with the installed
      // Gradle only for an identifiable wrapper bootstrap/network failure.
      if (
        !isGradleWrapperBootstrapFailure(cmdErr) &&
        !isGradleJavaCompatibilityFailure(cmdErr)
      ) {
        return {
          success: false,
          logs,
          error: `Gradle build failed: ${cmdErr.message}`,
        };
      }

      logs.push(
        'Gradle Wrapper bootstrap failed; checking the installed Gradle fallback.',
      );

      try {
        const { stdout: versionOutput } = await execAsync('gradle --version', {
          cwd: androidProjectPath,
          timeout: 30_000,
          maxBuffer: 256 * 1024,
        });
        const versionLine = versionOutput
          .split(/\r?\n/)
          .find((line) => line.trim().startsWith('Gradle '));
        logs.push(
          `Installed Gradle fallback available: ${versionLine?.trim() || 'unknown version'}`,
        );

        const fallbackCommand = 'gradle assembleDebug --no-daemon --stacktrace';
        logs.push(`Executing fallback Gradle command: ${fallbackCommand}`);
        const fallbackResult = await execAsync(fallbackCommand, {
          cwd: androidProjectPath,
          timeout: BUILD_TIMEOUT_MS,
        });
        if (fallbackResult.stdout) {
          logs.push(`[Fallback Gradle Output]: ${String(fallbackResult.stdout).slice(-2000)}`);
        }
        if (fallbackResult.stderr) {
          logs.push(`[Fallback Gradle Stderr]: ${String(fallbackResult.stderr).slice(-1000)}`);
        }
        logs.push('Installed Gradle fallback completed successfully.');
      } catch (fallbackErr: any) {
        const fallbackStdout = fallbackErr.stdout
          ? String(fallbackErr.stdout).slice(-2000)
          : '';
        const fallbackStderr = fallbackErr.stderr
          ? String(fallbackErr.stderr).slice(-2000)
          : '';
        logs.push(`[Fallback Gradle Failure]: ${fallbackErr.message}`);
        if (fallbackStdout) logs.push(`[Fallback Gradle Output]: ${fallbackStdout}`);
        if (fallbackStderr) logs.push(`[Fallback Gradle Stderr]: ${fallbackStderr}`);
        return {
          success: false,
          logs,
          error: `Gradle wrapper and installed Gradle fallback failed: ${fallbackErr.message}`,
        };
      }
    }

    // Locate the actual APK produced by Gradle. Do not assume a filename —
    // search the real output tree.
    const apks = findApks(path.join(androidProjectPath, 'app/build/outputs/apk'));
    if (!apks.length) {
      const error = 'Gradle finished without errors but no APK was found in app/build/outputs/apk/. The build did not actually produce an artifact.';
      logs.push(`Error: ${error}`);
      return { success: false, logs, error };
    }

    // Prefer a debug APK if multiple were produced (e.g. flavors).
    const apkPath = apks.find(p => p.includes('debug')) ?? apks[0];

    let validated: { size: number; sha256: string };
    try {
      validated = await assertRealApk(apkPath);
    } catch (validationErr: any) {
      logs.push(`Error: ${validationErr.message}`);
      return { success: false, logs, error: validationErr.message };
    }

    if (strategy.strategyName === 'react-native') {
      const propertiesPath = path.join(androidProjectPath, 'gradle.properties');
      const properties = fs.existsSync(propertiesPath)
        ? fs.readFileSync(propertiesPath, 'utf8')
        : '';
      const hermesEnabled = /^hermesEnabled\s*=\s*true\s*$/im.test(properties);

      try {
        const nativeLibraries = await validateReactNativeApkNativeRuntime(
          apkPath,
          hermesEnabled,
        );
        logs.push(
          `React Native native runtime artifact check passed: ${nativeLibraries.join(', ')} (arm64-v8a).`,
        );
      } catch (runtimeArtifactError: any) {
        const error = runtimeArtifactError.message || String(runtimeArtifactError);
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }
    }

    logs.push(
      `Build finished. Verified real APK at ${apkPath} (${validated.size} bytes, SHA-256 ${validated.sha256}).`
    );

    return {
      success: true,
      logs,
      outputPath: apkPath
    };
  } catch (err: any) {
    logs.push(`Fatal build failure: ${err.message}`);
    return {
      success: false,
      logs,
      error: err.message
    };
  }
}
) {
          index += 2;
          break;
        }
        if (content[index] === '
      const tokenStart = index;
      const quote = current;
      const triple = content.slice(index, index + 3) === quote.repeat(3);
      index += triple ? 3 : 1;
      let value = '';
      while (index < content.length) {
        if (triple && content.slice(index, index + 3) === quote.repeat(3)) {
          index += 3;
          break;
        }
        if (!triple && content[index] === quote) {
          index += 1;
          break;
        }
        if (content[index] === '\\' && index + 1 < content.length) {
          value += content[index + 1];
          index += 2;
        } else {
          value += content[index];
          index += 1;
        }
      }
      tokens.push({ kind: 'string', value, start: tokenStart, end: index });
      continue;
    }
    if (/[A-Za-z_$]/.test(current)) {
      const tokenStart = index;
      index += 1;
      while (index < content.length && /[A-Za-z0-9_$]/.test(content[index])) index += 1;
      tokens.push({ kind: 'identifier', value: content.slice(tokenStart, index), start: tokenStart, end: index });
      continue;
    }

    tokens.push({ kind: 'punctuation', value: current, start: index, end: index + 1 });
    index += 1;
  }

  return tokens;
}

function isTrustedGoogleMavenUrl(candidate: string): boolean {
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'https:' &&
      parsed.hostname.toLowerCase() === 'maven-central.storage-download.googleapis.com' &&
      parsed.pathname.replace(/\/+$/, '') === '/maven2' &&
      !parsed.username &&
      !parsed.password &&
      !parsed.port;
  } catch {
    return false;
  }
}

/**
 * A mirror counts only when its URL is a literal value assigned to url
 * inside an executable Maven declaration. Comments, unrelated strings,
 * mavenCentral(), and attacker-controlled hosts do not qualify.
 */
export function hasGoogleMavenCentralMirror(content: string): boolean {
  const tokens = tokenizeGradle(content);

  for (let index = 0; index < tokens.length - 1; index += 1) {
    if (tokens[index].kind !== 'identifier' || tokens[index].value !== 'maven') continue;
    if (tokens[index + 1].value !== '{') continue;

    let depth = 1;
    let end = index + 2;
    for (; end < tokens.length && depth > 0; end += 1) {
      if (tokens[end].value === '{') depth += 1;
      else if (tokens[end].value === '}') depth -= 1;
    }
    if (depth !== 0) continue;

    const block = tokens.slice(index + 2, end - 1);
    for (let cursor = 0; cursor < block.length; cursor += 1) {
      if (block[cursor].kind !== 'identifier' || block[cursor].value !== 'url') continue;
      if (cursor > 0 && block[cursor - 1].value === '.') continue;

      let valueIndex = cursor + 1;
      if (block[valueIndex]?.value === '=') valueIndex += 1;
      if (block[valueIndex]?.kind === 'identifier' && block[valueIndex].value === 'uri') {
        if (block[valueIndex + 1]?.value !== '(') continue;
        valueIndex += 2;
      }

      const value = block[valueIndex];
      if (value?.kind === 'string' && isTrustedGoogleMavenUrl(value.value)) return true;
    }

    index = end - 1;
  }

  return false;
}

/**
 * Find executable repositories { ... } blocks. Token positions come from the
 * comment/string-aware lexer, so commented examples and string contents are
 * never considered insertion targets. Nested project scopes are all retained.
 */
function findGradleRepositoryBlocks(content: string): Array<{
  openingEnd: number;
  bodyStart: number;
  bodyEnd: number;
}> {
  const tokens = tokenizeGradle(content);
  const blocks: Array<{ openingEnd: number; bodyStart: number; bodyEnd: number }> = [];

  for (let index = 0; index < tokens.length - 1; index += 1) {
    const name = tokens[index];
    const opening = tokens[index + 1];
    if (
      name.kind !== 'identifier' ||
      name.value !== 'repositories' ||
      opening.value !== '{'
    ) continue;

    let depth = 1;
    let end = index + 2;
    for (; end < tokens.length && depth > 0; end += 1) {
      if (tokens[end].value === '{') depth += 1;
      else if (tokens[end].value === '}') depth -= 1;
    }
    if (depth !== 0) continue;

    const closing = tokens[end - 1];
    blocks.push({
      openingEnd: opening.end,
      bodyStart: opening.end,
      bodyEnd: closing.start,
    });
    index += 1;
  }

  return blocks;
}

function hasGoogleMavenCentralMirrorInRepositoryScope(
  content: string,
  scope: { bodyStart: number; bodyEnd: number },
  allScopes: Array<{ bodyStart: number; bodyEnd: number }>,
): boolean {
  // Exclude nested repositories blocks: each repository scope must prove its
  // own mirror declaration rather than inheriting one from a child scope.
  const nestedScopes = allScopes
    .filter((candidate) =>
      candidate.bodyStart > scope.bodyStart &&
      candidate.bodyEnd < scope.bodyEnd
    )
    .filter((candidate, _index, candidates) =>
      !candidates.some((other) =>
        other !== candidate &&
        other.bodyStart > scope.bodyStart &&
        other.bodyEnd < candidate.bodyStart &&
        other.bodyEnd > candidate.bodyEnd
      )
    )
    .sort((left, right) => left.bodyStart - right.bodyStart);

  let cursor = scope.bodyStart;
  for (const nested of nestedScopes) {
    if (nested.bodyStart > cursor &&
        hasGoogleMavenCentralMirror(content.slice(cursor, nested.bodyStart))) {
      return true;
    }
    cursor = Math.max(cursor, nested.bodyEnd);
  }

  return cursor < scope.bodyEnd &&
    hasGoogleMavenCentralMirror(content.slice(cursor, scope.bodyEnd));
}

/**
 * Insert a trusted Maven Central mirror before existing repositories in the
 * generated Android Gradle project. Only executable, balanced repository
 * blocks are edited; comments and strings are ignored by the lexer.
 */
export function ensureMavenCentralMirror(androidProjectPath: string): boolean {
  const files = [
    path.join(androidProjectPath, 'settings.gradle'),
    path.join(androidProjectPath, 'settings.gradle.kts'),
    path.join(androidProjectPath, 'build.gradle'),
    path.join(androidProjectPath, 'build.gradle.kts'),
    path.join(androidProjectPath, 'app', 'build.gradle'),
    path.join(androidProjectPath, 'app', 'build.gradle.kts'),
  ];
  let updated = false;
  for (const filePath of files) {
    if (!fs.existsSync(filePath)) continue;
    const content = fs.readFileSync(filePath, 'utf8');
    const kotlinDsl = filePath.endsWith('.kts');
    const repository = kotlinDsl
      ? 'maven { url = uri("https://maven-central.storage-download.googleapis.com/maven2/") }'
      : 'maven { url "https://maven-central.storage-download.googleapis.com/maven2/" }';

    const insertions = findGradleRepositoryBlocks(content)
      .filter((block, _index, allBlocks) =>
        !hasGoogleMavenCentralMirrorInRepositoryScope(content, block, allBlocks)
      )
      .map((block) => block.openingEnd)
      .sort((left, right) => right - left);

    let next = content;
    for (const position of insertions) {
      next = next.slice(0, position) + '\n        ' + repository + next.slice(position);
    }
    if (next !== content) {
      fs.writeFileSync(filePath, next);
      updated = true;
    }
  }
  return updated;
}

function getGradleEnvironment(androidProjectPath: string): NodeJS.ProcessEnv {
  const requiredVersion = detectProjectJavaVersion(androidProjectPath);

  // Use the project's required JDK when it is installed.
  // If Java 21 is required but unavailable, fall back to Java 17 only so
  // the actual Gradle/Javac error is preserved instead of failing silently.
  const selectedHome =
    findJavaHome(requiredVersion) ??
    (requiredVersion === 21 ? findJavaHome(17) : undefined);

  if (!selectedHome) return process.env;

  return {
    ...process.env,
    JAVA_HOME: selectedHome,
    PATH: `${path.join(selectedHome, 'bin')}${path.delimiter}${process.env.PATH || ''}`,
  };
}
export function isGradleJavaCompatibilityFailure(error: unknown): boolean {
  const text = commandErrorText(error);
  return /Unsupported class file major version|requires Java .* to run|Could not determine java version/i.test(text);
}

function shellQuote(value: string): string {
  return "'" + value.replace(/'/g, "'\\''") + "'";
}

export interface FlutterExecutor {
  mode: 'native' | 'ubuntu-proot';
  commandPrefix: string;
  displayCommand: string;
  executable: string;
  prefixArgs: string[];
}

/**
 * Resolve a Flutter executable that can actually run in the current Termux
 * environment. A Flutter checkout can exist on the Termux filesystem while
 * its bundled Dart ELF cannot execute there. In that case use the working
 * Ubuntu PRoot Flutter SDK instead of repeatedly invoking the broken host
 * SDK.
 */
async function resolveFlutterExecutor(projectPath: string): Promise<FlutterExecutor> {
  const prootDistro = process.env.FLUTTER_PROOT_DISTRO || 'ubuntu';
  const prootFlutter = process.env.FLUTTER_PROOT_PATH || '/opt/flutter/bin/flutter';

  try {
    await execAsync('command -v flutter', { cwd: projectPath, timeout: 5_000, maxBuffer: 64 * 1024 });
    const dartPath = path.join(process.env.HOME || '', 'flutter', 'bin', 'cache', 'dart-sdk', 'bin', 'dart');

    // Termux Flutter commonly leaves a script on PATH even when the bundled
    // Dart ELF is not executable. Prefer the known-good Ubuntu PRoot SDK when
    // that broken-Dart signature is present.
    if (dartPath && fs.existsSync(dartPath)) {
      try {
        await execAsync('timeout 12s flutter --version', {
          cwd: projectPath,
          timeout: 15_000,
          maxBuffer: 128 * 1024,
        });
        return { mode: 'native', commandPrefix: 'flutter', displayCommand: 'flutter', executable: 'flutter', prefixArgs: [] };
      } catch {
        // Fall through to the Ubuntu PRoot Flutter SDK.
      }
    } else {
      return { mode: 'native', commandPrefix: 'flutter', displayCommand: 'flutter', executable: 'flutter', prefixArgs: [] };
    }
  } catch {
    // No native Flutter command; try the configured Ubuntu PRoot SDK.
  }

  try {
    await execAsync(
      'proot-distro login ' + shellQuote(prootDistro) + ' -- ' + shellQuote(prootFlutter) + ' --version',
      { cwd: projectPath, timeout: 30_000, maxBuffer: 128 * 1024 },
    );
  } catch (error) {
    throw new Error(
      'No runnable Flutter SDK found. Native Termux Flutter is unavailable/broken and ' +
      prootDistro + ':' + prootFlutter + ' could not be executed: ' + commandErrorText(error),
    );
  }

  const inner = [
    'export ANDROID_HOME=/opt/android-sdk',
    'export ANDROID_SDK_ROOT=/opt/android-sdk',
    'if command -v java >/dev/null 2>&1; then export JAVA_HOME="$(dirname "$(dirname "$(readlink -f "$(command -v java)")")")"; fi',
    'cd ' + shellQuote(projectPath),
    shellQuote(prootFlutter) + ' "$@"',
  ].join('; ');

  return {
    mode: 'ubuntu-proot',
    commandPrefix: 'proot-distro login ' + shellQuote(prootDistro) + ' -- sh -lc ' + shellQuote(inner) + ' --',
    displayCommand: 'proot-distro login ' + prootDistro + ' -- ' + prootFlutter,
    executable: 'proot-distro',
    prefixArgs: ['login', prootDistro, '--', 'sh', '-lc', inner, '--'],
  };
}

export function flutterCommand(executor: FlutterExecutor, command: string | string[]): string {
  if (typeof command === 'string') {
    // These call sites use fixed, application-authored Flutter subcommands.
    if (executor.mode === 'native') return executor.commandPrefix + ' ' + command;
    return executor.commandPrefix + ' ' + command.split(' ').map(shellQuote).join(' ');
  }

  // Keep each argument distinct and quote it for both native-shell and PRoot
  // execution. In particular, generated filesystem paths must never be
  // concatenated into a shell command as raw user-influenced text.
  return executor.commandPrefix + ' ' + command.map(shellQuote).join(' ');
}

export async function executeBuildJob(
  projectPath: string,
  strategy: BuildStrategy,
  appName?: string,
): Promise<BuildJobResult> {
  const logs: string[] = [];
  let syncedAndroidProjectPath: string | undefined;

  if (strategy.strategyName === 'unknown') {
    return {
      success: false,
      logs: ['Error: Unknown build strategy.'],
      error: 'Invalid strategy'
    };
  }

  try {
    if (!fs.existsSync(projectPath)) {
      fs.mkdirSync(projectPath, { recursive: true });
    }

    logs.push(`Starting build execution for strategy: ${strategy.strategyName}`);

    // If Web Wrapper strategy, build web app first then inject Android template
    if (strategy.strategyName === 'web-wrapper') {
      logs.push('Building web application before Android wrapper...');

      const webProjectPath = findWebProjectRoot(projectPath);
      if (webProjectPath !== projectPath) {
        logs.push(`Nested web project detected: ${webProjectPath}`);
      }

      const webBuild = await buildWebProject(webProjectPath);
      logs.push(...webBuild.logs);

      if (!webBuild.success || !webBuild.outputDir) {
        const error = webBuild.error || 'Web build failed';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      logs.push('Injecting Android WebView Wrapper Template...');
      injectAndroidWrapper(
        projectPath,
        webBuild.outputDir,
        appName || 'GeneratedApp',
      );
      logs.push('Android WebView template successfully generated.');
    }

    if (strategy.strategyName === 'capacitor') {
      logs.push('Building Capacitor web assets before Android sync...');

      const webProjectPath = findWebProjectRoot(projectPath);
      if (webProjectPath !== projectPath) {
        logs.push(`Nested Capacitor project detected: ${webProjectPath}`);
      }

      const webBuild = await buildWebProject(webProjectPath);
      logs.push(...webBuild.logs);

      if (!webBuild.success || !webBuild.outputDir) {
        const error = webBuild.error || 'Capacitor web build failed';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      try {
        const syncResult = await syncCapacitorAndroid(webProjectPath);
        logs.push(...syncResult.logs);
        syncedAndroidProjectPath = syncResult.androidProjectPath;
        logs.push(`Capacitor Android project ready at ${syncedAndroidProjectPath}.`);
      } catch (syncError: any) {
        const error = `Capacitor Android sync failed: ${syncError.message}`;
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }
    }

    if (strategy.strategyName === 'react-native') {
      const packageJsonPath = path.join(projectPath, 'package.json');
      let packageJson: Record<string, unknown> = {};
      try {
        packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) as Record<string, unknown>;
      } catch (error: any) {
        const message = `React Native dependency setup failed: ${error.message}`;
        logs.push(`Error: ${message}`);
        return { success: false, logs, error: message };
      }

      const dependencies = {
        ...((packageJson.dependencies as Record<string, unknown> | undefined) ?? {}),
        ...((packageJson.devDependencies as Record<string, unknown> | undefined) ?? {}),
      };
      // app.json is also used by plain React Native projects and is not
      // sufficient evidence that Expo is installed. Only invoke Expo prebuild
      // when the project explicitly declares the Expo runtime dependency.
      const usesExpo = typeof dependencies.expo === 'string';

      const installPlan = nodeInstallCommand(projectPath);
      logs.push(
        `Installing React Native dependencies from ${installPlan.cwd}: ${installPlan.command}`,
      );
      try {
        const installResult = await execAsync(installPlan.command, {
          cwd: installPlan.cwd,
          timeout: BUILD_TIMEOUT_MS,
          env: process.env,
        });
        if (installResult.stdout) logs.push(`[Dependency stdout]: ${installResult.stdout.slice(-4000)}`);
        if (installResult.stderr) logs.push(`[Dependency stderr]: ${installResult.stderr.slice(-2000)}`);
      } catch (installError: any) {
        const message = `React Native dependency installation failed: ${commandErrorText(installError)}`;
        logs.push(`Error: ${message}`);
        return { success: false, logs, error: message };
      }

      if (!findAndroidProjectRoot(projectPath) && usesExpo) {
        logs.push('Expo Android project missing; running local Expo prebuild.');
        try {
          const prebuild = await execAsync('npx expo prebuild --platform android --no-install --non-interactive', {
            cwd: projectPath,
            timeout: BUILD_TIMEOUT_MS,
            env: process.env,
          });
          if (prebuild.stdout) logs.push(`[Expo prebuild stdout]: ${prebuild.stdout.slice(-4000)}`);
          if (prebuild.stderr) logs.push(`[Expo prebuild stderr]: ${prebuild.stderr.slice(-2000)}`);
        } catch (prebuildError: any) {
          const message = `Expo Android prebuild failed: ${commandErrorText(prebuildError)}`;
          logs.push(`Error: ${message}`);
          return { success: false, logs, error: message };
        }
      }

      if (!findAndroidProjectRoot(projectPath) && !usesExpo) {
        logs.push('Bare React Native Android platform missing; generating it with the version-pinned React Native Community CLI.');
        try {
          const generated = await generateReactNativeAndroidScaffold(
            projectPath,
            dependencies['react-native'],
          );
          logs.push(`Generated Android platform with React Native ${generated.reactNativeVersion} / Community CLI ${generated.cliVersion} at ${generated.androidPath}.`);
        } catch (scaffoldError: any) {
          const message = `Bare React Native Android scaffold generation failed: ${commandErrorText(scaffoldError)}`;
          logs.push(`Error: ${message}`);
          return { success: false, logs, error: message };
        }
      }

      if (!findAndroidProjectRoot(projectPath)) {
        const message = usesExpo
          ? 'Expo prebuild completed without producing an Android Gradle project.'
          : 'Bare React Native scaffold generation completed without producing a usable Android Gradle project.';
        logs.push(`Error: ${message}`);
        return { success: false, logs, error: message };
      }

      const reactNativeAndroidProject = findAndroidProjectRoot(projectPath);
      if (reactNativeAndroidProject) {
        ensureReactNativeHermesCommand(projectPath, reactNativeAndroidProject, logs);
        ensureReactNativeTermuxCmakeTooling(projectPath, reactNativeAndroidProject, logs);
        const reactNativeMirrorUpdated = ensureMavenCentralMirror(reactNativeAndroidProject);
        logs.push(`React Native Gradle mirror setup: ${reactNativeMirrorUpdated ? 'inserted trusted mirror' : 'already present or no repository block changed'}.`);
      }
      if (reactNativeAndroidProject && !fs.existsSync(path.join(reactNativeAndroidProject, 'gradlew'))) {
        const reactNativePluginRoot = path.join(projectPath, 'node_modules', '@react-native', 'gradle-plugin');
        const pluginWrapper = path.join(reactNativePluginRoot, 'gradlew');
        const pluginWrapperDir = path.join(reactNativePluginRoot, 'gradle');
        if (fs.existsSync(pluginWrapper) && fs.existsSync(pluginWrapperDir)) {
          fs.copyFileSync(pluginWrapper, path.join(reactNativeAndroidProject, 'gradlew'));
          fs.cpSync(pluginWrapperDir, path.join(reactNativeAndroidProject, 'gradle'), { recursive: true, force: true });
          fs.chmodSync(path.join(reactNativeAndroidProject, 'gradlew'), 0o755);
          logs.push('Using the React Native Gradle plugin wrapper for a compatible Gradle toolchain.');
        }
      }
      logs.push('React Native project dependencies are ready for the Android Gradle build.');
    }

    // Flutter projects must be built through the Flutter CLI so Flutter owns
    // Android project configuration, plugin resolution, and the Gradle invocation.
    // Do not route Flutter through the generic Gradle strategy.
    if (strategy.strategyName === 'flutter') {
      const flutterAndroidPath = path.join(projectPath, 'android');

      let flutterExecutor: FlutterExecutor;
      try {
        flutterExecutor = await resolveFlutterExecutor(projectPath);
      } catch (resolveErr: any) {
        const error = resolveErr.message || 'Flutter SDK could not be resolved.';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      if (flutterExecutor.mode === 'ubuntu-proot') {
        logs.push('Native Termux Flutter is not runnable; using Ubuntu PRoot Flutter SDK.');
        logs.push('Flutter PRoot SDK: /opt/flutter/bin/flutter');
        logs.push('Flutter Android SDK: /opt/android-sdk');
      } else {
        logs.push('Using the native Flutter SDK.');
      }

      try {
        if (!fs.existsSync(flutterAndroidPath)) {
          logs.push(
            'Flutter Android platform missing; generating it with flutter create --platforms=android.',
          );
          await regenerateFlutterAndroidPlatform(projectPath, logs, flutterExecutor);
        } else if (!isFlutterAndroidProjectCompatible(flutterAndroidPath)) {
          logs.push(
            'Existing Flutter Android platform is unsupported by the installed Flutter SDK.',
          );
          await regenerateFlutterAndroidPlatform(projectPath, logs, flutterExecutor);
        } else {
          logs.push('Existing Flutter Android platform is Flutter-compatible.');
        }
      } catch (flutterCreateErr: any) {
        const error = 'Flutter Android platform generation/recovery failed: ' + flutterCreateErr.message;
        logs.push('Error: ' + error);
        return { success: false, logs, error };
      }

      if (!fs.existsSync(path.join(projectPath, 'android', 'app'))) {
        const error = 'Flutter Android platform is not available after compatibility recovery: android/app is missing.';
        logs.push('Error: ' + error);
        return { success: false, logs, error };
      }
      const flutterAndroidProjectPath = path.join(projectPath, 'android');
      const flutterMirrorUpdated = ensureMavenCentralMirror(flutterAndroidProjectPath);
      logs.push(`Flutter Gradle mirror setup: ${flutterMirrorUpdated ? 'inserted trusted mirror' : 'already present or no repository block changed'}.`);
      const sdkPath = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
      const localPropertiesPath = path.join(flutterAndroidProjectPath, 'local.properties');

      if (sdkPath) {
        fs.writeFileSync(localPropertiesPath, `sdk.dir=${sdkPath}\n`);
        logs.push('Generated local.properties from ANDROID_HOME.');
      }

      if (ensureAapt2Override(flutterAndroidProjectPath)) {
        logs.push(
          `Using AAPT2 override: ${process.env.AAPT2_PATH || '/data/data/com.termux/files/usr/bin/aapt2'}`,
        );
      }

      const flutterEnvironment = getGradleEnvironment(flutterAndroidProjectPath);
      logs.push(`Flutter Android build environment: JAVA_HOME=${flutterEnvironment.JAVA_HOME || 'default'}`);

      const flutterPubGetCommand = flutterCommand(flutterExecutor, 'pub get');
      const flutterBuildCommand = flutterCommand(flutterExecutor, 'build apk --debug');
      logs.push(`Executing Flutter command: ${flutterExecutor.displayCommand} pub get && ${flutterExecutor.displayCommand} build apk --debug`);

      try {
        const { stdout, stderr } = await execAsync(flutterPubGetCommand + ' && ' + flutterBuildCommand, {
          cwd: projectPath,
          timeout: BUILD_TIMEOUT_MS,
          env: flutterEnvironment,
        });
        if (stdout) logs.push(`[Flutter Output]: ${stdout.slice(-4000)}`);
        if (stderr) logs.push(`[Flutter Stderr]: ${stderr.slice(-2000)}`);
      } catch (flutterErr: any) {
        const stdout = flutterErr.stdout ? String(flutterErr.stdout).slice(-4000) : '';
        const stderr = flutterErr.stderr ? String(flutterErr.stderr).slice(-4000) : '';
        logs.push(`[Flutter Failure]: ${flutterErr.message}`);
        if (stdout) logs.push(`[Flutter Output]: ${stdout}`);
        if (stderr) logs.push(`[Flutter Stderr]: ${stderr}`);
        return {
          success: false,
          logs,
          error: `Flutter APK build failed: ${flutterErr.message}`,
        };
      }

      const flutterApks = findApks(path.join(projectPath, 'build', 'app', 'outputs', 'flutter-apk'));
      if (!flutterApks.length) {
        const error = 'Flutter completed without errors but no APK was found in build/app/outputs/flutter-apk/.';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      const apkPath = flutterApks.find(p => p.endsWith('app-debug.apk')) ?? flutterApks.find(p => p.includes('debug')) ?? flutterApks[0];

      let validated: { size: number; sha256: string };
      try {
        validated = await assertRealApk(apkPath);
      } catch (validationErr: any) {
        logs.push(`Error: ${validationErr.message}`);
        return { success: false, logs, error: validationErr.message };
      }

      logs.push(
        `Build finished. Verified real Flutter APK at ${apkPath} (${validated.size} bytes, SHA-256 ${validated.sha256}).`,
      );

      return {
        success: true,
        logs,
        outputPath: apkPath,
      };
    }
    const androidProjectPath =
      syncedAndroidProjectPath && fs.existsSync(path.join(syncedAndroidProjectPath, 'app'))
        ? syncedAndroidProjectPath
        : findAndroidProjectRoot(projectPath);
    if (!androidProjectPath) {
      const error =
        'No Android Gradle project with an app/ module was found.';
      logs.push(`Error: ${error}`);
      return { success: false, logs, error };
    }

    // A real native Android build requires an app/ module to exist.
    // If it doesn't, there is nothing to build — fail honestly instead
    // of pretending a build happened.
    const appDir = path.join(androidProjectPath, 'app');
    if (!fs.existsSync(appDir)) {
      const error = 'No Android app module (app/) found — cannot run a Gradle build.';
      logs.push(`Error: ${error}`);
      return { success: false, logs, error };
    }

    const androidMirrorUpdated = ensureMavenCentralMirror(androidProjectPath);
    logs.push(`Android Gradle mirror setup: ${androidMirrorUpdated ? 'inserted trusted mirror' : 'already present or no repository block changed'}.`);

    const sdkPath = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
    const localPropertiesPath = path.join(
      androidProjectPath,
      'local.properties',
    );
    if (sdkPath && !fs.existsSync(localPropertiesPath)) {
      fs.writeFileSync(localPropertiesPath, `sdk.dir=${sdkPath}\n`);
      logs.push('Generated local.properties from ANDROID_HOME.');
    }

    if (ensureAapt2Override(androidProjectPath)) {
      logs.push(
        `Using AAPT2 override: ${process.env.AAPT2_PATH || '/data/data/com.termux/files/usr/bin/aapt2'}`,
      );
    } else {
      logs.push(
        'AAPT2 override not applied because the configured AAPT2 binary was not found.',
      );
    }

    if (ensureReferencedDebugKeystore(androidProjectPath)) {
      logs.push(
        'Referenced debug.keystore was made available at the Gradle project root.',
      );
    }

    const gradlewPath = path.join(androidProjectPath, 'gradlew');
    let gradleCommand = 'gradle';

    if (fs.existsSync(gradlewPath)) {
      try {
        fs.chmodSync(gradlewPath, 0o755);
      } catch {
        // Non-fatal: chmod can fail on some filesystems; bash below can still
        // execute a readable wrapper script.
      }
      gradleCommand = 'bash ./gradlew';
      logs.push('Using the project Gradle Wrapper.');
    } else {
      // Do not generate a wrapper with a hard-coded version. Android projects
      // may require a newer Gradle than the builder template, especially when
      // they use a newer Android Gradle Plugin. The installed Gradle version
      // is the user's explicit build environment and is used as-is.
      logs.push(
        'gradlew not found — using the installed Gradle version without generating a wrapper.',
      );
      try {
        const { stdout } = await execAsync('gradle --version', {
          cwd: androidProjectPath,
          timeout: 30_000,
          maxBuffer: 256 * 1024,
        });
        const versionLine = stdout
          .split(/\r?\n/)
          .find((line) => line.trim().startsWith('Gradle '));
        logs.push(`Installed Gradle detected: ${versionLine?.trim() || 'unknown version'}`);
      } catch (gradleErr: any) {
        const error = `No project Gradle Wrapper and installed Gradle is unavailable: ${gradleErr.message}`;
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }
    }

    const command = `${gradleCommand} assembleDebug --no-daemon --stacktrace`;
    logs.push(`Executing Gradle command: ${command}`);
    const gradleEnvironment =
      strategy.strategyName === 'react-native' || gradleCommand === 'bash ./gradlew'
        ? getGradleEnvironment(androidProjectPath)
        : process.env;
    if (gradleEnvironment.JAVA_HOME !== process.env.JAVA_HOME) {
      logs.push(`Using Gradle Java runtime: ${gradleEnvironment.JAVA_HOME}`);
    }
    try {
      const { stdout, stderr } = await execAsync(command, {
        cwd: androidProjectPath,
        timeout: BUILD_TIMEOUT_MS,
        env: gradleEnvironment,
      });
      if (stdout) logs.push(`[Gradle Output]: ${stdout.slice(-2000)}`);
      if (stderr) logs.push(`[Gradle Stderr]: ${stderr.slice(-1000)}`);
    } catch (cmdErr: any) {
      const stdout = cmdErr.stdout ? String(cmdErr.stdout).slice(-2000) : '';
      const stderr = cmdErr.stderr ? String(cmdErr.stderr).slice(-2000) : '';
      logs.push(`[Gradle Failure]: ${cmdErr.message}`);
      if (stdout) logs.push(`[Gradle Output]: ${stdout}`);
      if (stderr) logs.push(`[Gradle Stderr]: ${stderr}`);

      // A project Gradle wrapper may be present but unusable because its
      // distribution is not cached or cannot be downloaded on Termux.
      // Preserve wrapper-first behavior, but recover with the installed
      // Gradle only for an identifiable wrapper bootstrap/network failure.
      if (
        !isGradleWrapperBootstrapFailure(cmdErr) &&
        !isGradleJavaCompatibilityFailure(cmdErr)
      ) {
        return {
          success: false,
          logs,
          error: `Gradle build failed: ${cmdErr.message}`,
        };
      }

      logs.push(
        'Gradle Wrapper bootstrap failed; checking the installed Gradle fallback.',
      );

      try {
        const { stdout: versionOutput } = await execAsync('gradle --version', {
          cwd: androidProjectPath,
          timeout: 30_000,
          maxBuffer: 256 * 1024,
        });
        const versionLine = versionOutput
          .split(/\r?\n/)
          .find((line) => line.trim().startsWith('Gradle '));
        logs.push(
          `Installed Gradle fallback available: ${versionLine?.trim() || 'unknown version'}`,
        );

        const fallbackCommand = 'gradle assembleDebug --no-daemon --stacktrace';
        logs.push(`Executing fallback Gradle command: ${fallbackCommand}`);
        const fallbackResult = await execAsync(fallbackCommand, {
          cwd: androidProjectPath,
          timeout: BUILD_TIMEOUT_MS,
        });
        if (fallbackResult.stdout) {
          logs.push(`[Fallback Gradle Output]: ${String(fallbackResult.stdout).slice(-2000)}`);
        }
        if (fallbackResult.stderr) {
          logs.push(`[Fallback Gradle Stderr]: ${String(fallbackResult.stderr).slice(-1000)}`);
        }
        logs.push('Installed Gradle fallback completed successfully.');
      } catch (fallbackErr: any) {
        const fallbackStdout = fallbackErr.stdout
          ? String(fallbackErr.stdout).slice(-2000)
          : '';
        const fallbackStderr = fallbackErr.stderr
          ? String(fallbackErr.stderr).slice(-2000)
          : '';
        logs.push(`[Fallback Gradle Failure]: ${fallbackErr.message}`);
        if (fallbackStdout) logs.push(`[Fallback Gradle Output]: ${fallbackStdout}`);
        if (fallbackStderr) logs.push(`[Fallback Gradle Stderr]: ${fallbackStderr}`);
        return {
          success: false,
          logs,
          error: `Gradle wrapper and installed Gradle fallback failed: ${fallbackErr.message}`,
        };
      }
    }

    // Locate the actual APK produced by Gradle. Do not assume a filename —
    // search the real output tree.
    const apks = findApks(path.join(androidProjectPath, 'app/build/outputs/apk'));
    if (!apks.length) {
      const error = 'Gradle finished without errors but no APK was found in app/build/outputs/apk/. The build did not actually produce an artifact.';
      logs.push(`Error: ${error}`);
      return { success: false, logs, error };
    }

    // Prefer a debug APK if multiple were produced (e.g. flavors).
    const apkPath = apks.find(p => p.includes('debug')) ?? apks[0];

    let validated: { size: number; sha256: string };
    try {
      validated = await assertRealApk(apkPath);
    } catch (validationErr: any) {
      logs.push(`Error: ${validationErr.message}`);
      return { success: false, logs, error: validationErr.message };
    }

    if (strategy.strategyName === 'react-native') {
      const propertiesPath = path.join(androidProjectPath, 'gradle.properties');
      const properties = fs.existsSync(propertiesPath)
        ? fs.readFileSync(propertiesPath, 'utf8')
        : '';
      const hermesEnabled = /^hermesEnabled\s*=\s*true\s*$/im.test(properties);

      try {
        const nativeLibraries = await validateReactNativeApkNativeRuntime(
          apkPath,
          hermesEnabled,
        );
        logs.push(
          `React Native native runtime artifact check passed: ${nativeLibraries.join(', ')} (arm64-v8a).`,
        );
      } catch (runtimeArtifactError: any) {
        const error = runtimeArtifactError.message || String(runtimeArtifactError);
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }
    }

    logs.push(
      `Build finished. Verified real APK at ${apkPath} (${validated.size} bytes, SHA-256 ${validated.sha256}).`
    );

    return {
      success: true,
      logs,
      outputPath: apkPath
    };
  } catch (err: any) {
    logs.push(`Fatal build failure: ${err.message}`);
    return {
      success: false,
      logs,
      error: err.message
    };
  }
}
 && content[index + 1] === '
      const tokenStart = index;
      const quote = current;
      const triple = content.slice(index, index + 3) === quote.repeat(3);
      index += triple ? 3 : 1;
      let value = '';
      while (index < content.length) {
        if (triple && content.slice(index, index + 3) === quote.repeat(3)) {
          index += 3;
          break;
        }
        if (!triple && content[index] === quote) {
          index += 1;
          break;
        }
        if (content[index] === '\\' && index + 1 < content.length) {
          value += content[index + 1];
          index += 2;
        } else {
          value += content[index];
          index += 1;
        }
      }
      tokens.push({ kind: 'string', value, start: tokenStart, end: index });
      continue;
    }
    if (/[A-Za-z_$]/.test(current)) {
      const tokenStart = index;
      index += 1;
      while (index < content.length && /[A-Za-z0-9_$]/.test(content[index])) index += 1;
      tokens.push({ kind: 'identifier', value: content.slice(tokenStart, index), start: tokenStart, end: index });
      continue;
    }

    tokens.push({ kind: 'punctuation', value: current, start: index, end: index + 1 });
    index += 1;
  }

  return tokens;
}

function isTrustedGoogleMavenUrl(candidate: string): boolean {
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'https:' &&
      parsed.hostname.toLowerCase() === 'maven-central.storage-download.googleapis.com' &&
      parsed.pathname.replace(/\/+$/, '') === '/maven2' &&
      !parsed.username &&
      !parsed.password &&
      !parsed.port;
  } catch {
    return false;
  }
}

/**
 * A mirror counts only when its URL is a literal value assigned to url
 * inside an executable Maven declaration. Comments, unrelated strings,
 * mavenCentral(), and attacker-controlled hosts do not qualify.
 */
export function hasGoogleMavenCentralMirror(content: string): boolean {
  const tokens = tokenizeGradle(content);

  for (let index = 0; index < tokens.length - 1; index += 1) {
    if (tokens[index].kind !== 'identifier' || tokens[index].value !== 'maven') continue;
    if (tokens[index + 1].value !== '{') continue;

    let depth = 1;
    let end = index + 2;
    for (; end < tokens.length && depth > 0; end += 1) {
      if (tokens[end].value === '{') depth += 1;
      else if (tokens[end].value === '}') depth -= 1;
    }
    if (depth !== 0) continue;

    const block = tokens.slice(index + 2, end - 1);
    for (let cursor = 0; cursor < block.length; cursor += 1) {
      if (block[cursor].kind !== 'identifier' || block[cursor].value !== 'url') continue;
      if (cursor > 0 && block[cursor - 1].value === '.') continue;

      let valueIndex = cursor + 1;
      if (block[valueIndex]?.value === '=') valueIndex += 1;
      if (block[valueIndex]?.kind === 'identifier' && block[valueIndex].value === 'uri') {
        if (block[valueIndex + 1]?.value !== '(') continue;
        valueIndex += 2;
      }

      const value = block[valueIndex];
      if (value?.kind === 'string' && isTrustedGoogleMavenUrl(value.value)) return true;
    }

    index = end - 1;
  }

  return false;
}

/**
 * Find executable repositories { ... } blocks. Token positions come from the
 * comment/string-aware lexer, so commented examples and string contents are
 * never considered insertion targets. Nested project scopes are all retained.
 */
function findGradleRepositoryBlocks(content: string): Array<{
  openingEnd: number;
  bodyStart: number;
  bodyEnd: number;
}> {
  const tokens = tokenizeGradle(content);
  const blocks: Array<{ openingEnd: number; bodyStart: number; bodyEnd: number }> = [];

  for (let index = 0; index < tokens.length - 1; index += 1) {
    const name = tokens[index];
    const opening = tokens[index + 1];
    if (
      name.kind !== 'identifier' ||
      name.value !== 'repositories' ||
      opening.value !== '{'
    ) continue;

    let depth = 1;
    let end = index + 2;
    for (; end < tokens.length && depth > 0; end += 1) {
      if (tokens[end].value === '{') depth += 1;
      else if (tokens[end].value === '}') depth -= 1;
    }
    if (depth !== 0) continue;

    const closing = tokens[end - 1];
    blocks.push({
      openingEnd: opening.end,
      bodyStart: opening.end,
      bodyEnd: closing.start,
    });
    index += 1;
  }

  return blocks;
}

function hasGoogleMavenCentralMirrorInRepositoryScope(
  content: string,
  scope: { bodyStart: number; bodyEnd: number },
  allScopes: Array<{ bodyStart: number; bodyEnd: number }>,
): boolean {
  // Exclude nested repositories blocks: each repository scope must prove its
  // own mirror declaration rather than inheriting one from a child scope.
  const nestedScopes = allScopes
    .filter((candidate) =>
      candidate.bodyStart > scope.bodyStart &&
      candidate.bodyEnd < scope.bodyEnd
    )
    .filter((candidate, _index, candidates) =>
      !candidates.some((other) =>
        other !== candidate &&
        other.bodyStart > scope.bodyStart &&
        other.bodyEnd < candidate.bodyStart &&
        other.bodyEnd > candidate.bodyEnd
      )
    )
    .sort((left, right) => left.bodyStart - right.bodyStart);

  let cursor = scope.bodyStart;
  for (const nested of nestedScopes) {
    if (nested.bodyStart > cursor &&
        hasGoogleMavenCentralMirror(content.slice(cursor, nested.bodyStart))) {
      return true;
    }
    cursor = Math.max(cursor, nested.bodyEnd);
  }

  return cursor < scope.bodyEnd &&
    hasGoogleMavenCentralMirror(content.slice(cursor, scope.bodyEnd));
}

/**
 * Insert a trusted Maven Central mirror before existing repositories in the
 * generated Android Gradle project. Only executable, balanced repository
 * blocks are edited; comments and strings are ignored by the lexer.
 */
export function ensureMavenCentralMirror(androidProjectPath: string): boolean {
  const files = [
    path.join(androidProjectPath, 'settings.gradle'),
    path.join(androidProjectPath, 'settings.gradle.kts'),
    path.join(androidProjectPath, 'build.gradle'),
    path.join(androidProjectPath, 'build.gradle.kts'),
    path.join(androidProjectPath, 'app', 'build.gradle'),
    path.join(androidProjectPath, 'app', 'build.gradle.kts'),
  ];
  let updated = false;
  for (const filePath of files) {
    if (!fs.existsSync(filePath)) continue;
    const content = fs.readFileSync(filePath, 'utf8');
    const kotlinDsl = filePath.endsWith('.kts');
    const repository = kotlinDsl
      ? 'maven { url = uri("https://maven-central.storage-download.googleapis.com/maven2/") }'
      : 'maven { url "https://maven-central.storage-download.googleapis.com/maven2/" }';

    const insertions = findGradleRepositoryBlocks(content)
      .filter((block, _index, allBlocks) =>
        !hasGoogleMavenCentralMirrorInRepositoryScope(content, block, allBlocks)
      )
      .map((block) => block.openingEnd)
      .sort((left, right) => right - left);

    let next = content;
    for (const position of insertions) {
      next = next.slice(0, position) + '\n        ' + repository + next.slice(position);
    }
    if (next !== content) {
      fs.writeFileSync(filePath, next);
      updated = true;
    }
  }
  return updated;
}

function getGradleEnvironment(androidProjectPath: string): NodeJS.ProcessEnv {
  const requiredVersion = detectProjectJavaVersion(androidProjectPath);

  // Use the project's required JDK when it is installed.
  // If Java 21 is required but unavailable, fall back to Java 17 only so
  // the actual Gradle/Javac error is preserved instead of failing silently.
  const selectedHome =
    findJavaHome(requiredVersion) ??
    (requiredVersion === 21 ? findJavaHome(17) : undefined);

  if (!selectedHome) return process.env;

  return {
    ...process.env,
    JAVA_HOME: selectedHome,
    PATH: `${path.join(selectedHome, 'bin')}${path.delimiter}${process.env.PATH || ''}`,
  };
}
export function isGradleJavaCompatibilityFailure(error: unknown): boolean {
  const text = commandErrorText(error);
  return /Unsupported class file major version|requires Java .* to run|Could not determine java version/i.test(text);
}

function shellQuote(value: string): string {
  return "'" + value.replace(/'/g, "'\\''") + "'";
}

export interface FlutterExecutor {
  mode: 'native' | 'ubuntu-proot';
  commandPrefix: string;
  displayCommand: string;
  executable: string;
  prefixArgs: string[];
}

/**
 * Resolve a Flutter executable that can actually run in the current Termux
 * environment. A Flutter checkout can exist on the Termux filesystem while
 * its bundled Dart ELF cannot execute there. In that case use the working
 * Ubuntu PRoot Flutter SDK instead of repeatedly invoking the broken host
 * SDK.
 */
async function resolveFlutterExecutor(projectPath: string): Promise<FlutterExecutor> {
  const prootDistro = process.env.FLUTTER_PROOT_DISTRO || 'ubuntu';
  const prootFlutter = process.env.FLUTTER_PROOT_PATH || '/opt/flutter/bin/flutter';

  try {
    await execAsync('command -v flutter', { cwd: projectPath, timeout: 5_000, maxBuffer: 64 * 1024 });
    const dartPath = path.join(process.env.HOME || '', 'flutter', 'bin', 'cache', 'dart-sdk', 'bin', 'dart');

    // Termux Flutter commonly leaves a script on PATH even when the bundled
    // Dart ELF is not executable. Prefer the known-good Ubuntu PRoot SDK when
    // that broken-Dart signature is present.
    if (dartPath && fs.existsSync(dartPath)) {
      try {
        await execAsync('timeout 12s flutter --version', {
          cwd: projectPath,
          timeout: 15_000,
          maxBuffer: 128 * 1024,
        });
        return { mode: 'native', commandPrefix: 'flutter', displayCommand: 'flutter', executable: 'flutter', prefixArgs: [] };
      } catch {
        // Fall through to the Ubuntu PRoot Flutter SDK.
      }
    } else {
      return { mode: 'native', commandPrefix: 'flutter', displayCommand: 'flutter', executable: 'flutter', prefixArgs: [] };
    }
  } catch {
    // No native Flutter command; try the configured Ubuntu PRoot SDK.
  }

  try {
    await execAsync(
      'proot-distro login ' + shellQuote(prootDistro) + ' -- ' + shellQuote(prootFlutter) + ' --version',
      { cwd: projectPath, timeout: 30_000, maxBuffer: 128 * 1024 },
    );
  } catch (error) {
    throw new Error(
      'No runnable Flutter SDK found. Native Termux Flutter is unavailable/broken and ' +
      prootDistro + ':' + prootFlutter + ' could not be executed: ' + commandErrorText(error),
    );
  }

  const inner = [
    'export ANDROID_HOME=/opt/android-sdk',
    'export ANDROID_SDK_ROOT=/opt/android-sdk',
    'if command -v java >/dev/null 2>&1; then export JAVA_HOME="$(dirname "$(dirname "$(readlink -f "$(command -v java)")")")"; fi',
    'cd ' + shellQuote(projectPath),
    shellQuote(prootFlutter) + ' "$@"',
  ].join('; ');

  return {
    mode: 'ubuntu-proot',
    commandPrefix: 'proot-distro login ' + shellQuote(prootDistro) + ' -- sh -lc ' + shellQuote(inner) + ' --',
    displayCommand: 'proot-distro login ' + prootDistro + ' -- ' + prootFlutter,
    executable: 'proot-distro',
    prefixArgs: ['login', prootDistro, '--', 'sh', '-lc', inner, '--'],
  };
}

export function flutterCommand(executor: FlutterExecutor, command: string | string[]): string {
  if (typeof command === 'string') {
    // These call sites use fixed, application-authored Flutter subcommands.
    if (executor.mode === 'native') return executor.commandPrefix + ' ' + command;
    return executor.commandPrefix + ' ' + command.split(' ').map(shellQuote).join(' ');
  }

  // Keep each argument distinct and quote it for both native-shell and PRoot
  // execution. In particular, generated filesystem paths must never be
  // concatenated into a shell command as raw user-influenced text.
  return executor.commandPrefix + ' ' + command.map(shellQuote).join(' ');
}

export async function executeBuildJob(
  projectPath: string,
  strategy: BuildStrategy,
  appName?: string,
): Promise<BuildJobResult> {
  const logs: string[] = [];
  let syncedAndroidProjectPath: string | undefined;

  if (strategy.strategyName === 'unknown') {
    return {
      success: false,
      logs: ['Error: Unknown build strategy.'],
      error: 'Invalid strategy'
    };
  }

  try {
    if (!fs.existsSync(projectPath)) {
      fs.mkdirSync(projectPath, { recursive: true });
    }

    logs.push(`Starting build execution for strategy: ${strategy.strategyName}`);

    // If Web Wrapper strategy, build web app first then inject Android template
    if (strategy.strategyName === 'web-wrapper') {
      logs.push('Building web application before Android wrapper...');

      const webProjectPath = findWebProjectRoot(projectPath);
      if (webProjectPath !== projectPath) {
        logs.push(`Nested web project detected: ${webProjectPath}`);
      }

      const webBuild = await buildWebProject(webProjectPath);
      logs.push(...webBuild.logs);

      if (!webBuild.success || !webBuild.outputDir) {
        const error = webBuild.error || 'Web build failed';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      logs.push('Injecting Android WebView Wrapper Template...');
      injectAndroidWrapper(
        projectPath,
        webBuild.outputDir,
        appName || 'GeneratedApp',
      );
      logs.push('Android WebView template successfully generated.');
    }

    if (strategy.strategyName === 'capacitor') {
      logs.push('Building Capacitor web assets before Android sync...');

      const webProjectPath = findWebProjectRoot(projectPath);
      if (webProjectPath !== projectPath) {
        logs.push(`Nested Capacitor project detected: ${webProjectPath}`);
      }

      const webBuild = await buildWebProject(webProjectPath);
      logs.push(...webBuild.logs);

      if (!webBuild.success || !webBuild.outputDir) {
        const error = webBuild.error || 'Capacitor web build failed';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      try {
        const syncResult = await syncCapacitorAndroid(webProjectPath);
        logs.push(...syncResult.logs);
        syncedAndroidProjectPath = syncResult.androidProjectPath;
        logs.push(`Capacitor Android project ready at ${syncedAndroidProjectPath}.`);
      } catch (syncError: any) {
        const error = `Capacitor Android sync failed: ${syncError.message}`;
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }
    }

    if (strategy.strategyName === 'react-native') {
      const packageJsonPath = path.join(projectPath, 'package.json');
      let packageJson: Record<string, unknown> = {};
      try {
        packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) as Record<string, unknown>;
      } catch (error: any) {
        const message = `React Native dependency setup failed: ${error.message}`;
        logs.push(`Error: ${message}`);
        return { success: false, logs, error: message };
      }

      const dependencies = {
        ...((packageJson.dependencies as Record<string, unknown> | undefined) ?? {}),
        ...((packageJson.devDependencies as Record<string, unknown> | undefined) ?? {}),
      };
      // app.json is also used by plain React Native projects and is not
      // sufficient evidence that Expo is installed. Only invoke Expo prebuild
      // when the project explicitly declares the Expo runtime dependency.
      const usesExpo = typeof dependencies.expo === 'string';

      const installPlan = nodeInstallCommand(projectPath);
      logs.push(
        `Installing React Native dependencies from ${installPlan.cwd}: ${installPlan.command}`,
      );
      try {
        const installResult = await execAsync(installPlan.command, {
          cwd: installPlan.cwd,
          timeout: BUILD_TIMEOUT_MS,
          env: process.env,
        });
        if (installResult.stdout) logs.push(`[Dependency stdout]: ${installResult.stdout.slice(-4000)}`);
        if (installResult.stderr) logs.push(`[Dependency stderr]: ${installResult.stderr.slice(-2000)}`);
      } catch (installError: any) {
        const message = `React Native dependency installation failed: ${commandErrorText(installError)}`;
        logs.push(`Error: ${message}`);
        return { success: false, logs, error: message };
      }

      if (!findAndroidProjectRoot(projectPath) && usesExpo) {
        logs.push('Expo Android project missing; running local Expo prebuild.');
        try {
          const prebuild = await execAsync('npx expo prebuild --platform android --no-install --non-interactive', {
            cwd: projectPath,
            timeout: BUILD_TIMEOUT_MS,
            env: process.env,
          });
          if (prebuild.stdout) logs.push(`[Expo prebuild stdout]: ${prebuild.stdout.slice(-4000)}`);
          if (prebuild.stderr) logs.push(`[Expo prebuild stderr]: ${prebuild.stderr.slice(-2000)}`);
        } catch (prebuildError: any) {
          const message = `Expo Android prebuild failed: ${commandErrorText(prebuildError)}`;
          logs.push(`Error: ${message}`);
          return { success: false, logs, error: message };
        }
      }

      if (!findAndroidProjectRoot(projectPath) && !usesExpo) {
        logs.push('Bare React Native Android platform missing; generating it with the version-pinned React Native Community CLI.');
        try {
          const generated = await generateReactNativeAndroidScaffold(
            projectPath,
            dependencies['react-native'],
          );
          logs.push(`Generated Android platform with React Native ${generated.reactNativeVersion} / Community CLI ${generated.cliVersion} at ${generated.androidPath}.`);
        } catch (scaffoldError: any) {
          const message = `Bare React Native Android scaffold generation failed: ${commandErrorText(scaffoldError)}`;
          logs.push(`Error: ${message}`);
          return { success: false, logs, error: message };
        }
      }

      if (!findAndroidProjectRoot(projectPath)) {
        const message = usesExpo
          ? 'Expo prebuild completed without producing an Android Gradle project.'
          : 'Bare React Native scaffold generation completed without producing a usable Android Gradle project.';
        logs.push(`Error: ${message}`);
        return { success: false, logs, error: message };
      }

      const reactNativeAndroidProject = findAndroidProjectRoot(projectPath);
      if (reactNativeAndroidProject) {
        ensureReactNativeHermesCommand(projectPath, reactNativeAndroidProject, logs);
        ensureReactNativeTermuxCmakeTooling(projectPath, reactNativeAndroidProject, logs);
        const reactNativeMirrorUpdated = ensureMavenCentralMirror(reactNativeAndroidProject);
        logs.push(`React Native Gradle mirror setup: ${reactNativeMirrorUpdated ? 'inserted trusted mirror' : 'already present or no repository block changed'}.`);
      }
      if (reactNativeAndroidProject && !fs.existsSync(path.join(reactNativeAndroidProject, 'gradlew'))) {
        const reactNativePluginRoot = path.join(projectPath, 'node_modules', '@react-native', 'gradle-plugin');
        const pluginWrapper = path.join(reactNativePluginRoot, 'gradlew');
        const pluginWrapperDir = path.join(reactNativePluginRoot, 'gradle');
        if (fs.existsSync(pluginWrapper) && fs.existsSync(pluginWrapperDir)) {
          fs.copyFileSync(pluginWrapper, path.join(reactNativeAndroidProject, 'gradlew'));
          fs.cpSync(pluginWrapperDir, path.join(reactNativeAndroidProject, 'gradle'), { recursive: true, force: true });
          fs.chmodSync(path.join(reactNativeAndroidProject, 'gradlew'), 0o755);
          logs.push('Using the React Native Gradle plugin wrapper for a compatible Gradle toolchain.');
        }
      }
      logs.push('React Native project dependencies are ready for the Android Gradle build.');
    }

    // Flutter projects must be built through the Flutter CLI so Flutter owns
    // Android project configuration, plugin resolution, and the Gradle invocation.
    // Do not route Flutter through the generic Gradle strategy.
    if (strategy.strategyName === 'flutter') {
      const flutterAndroidPath = path.join(projectPath, 'android');

      let flutterExecutor: FlutterExecutor;
      try {
        flutterExecutor = await resolveFlutterExecutor(projectPath);
      } catch (resolveErr: any) {
        const error = resolveErr.message || 'Flutter SDK could not be resolved.';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      if (flutterExecutor.mode === 'ubuntu-proot') {
        logs.push('Native Termux Flutter is not runnable; using Ubuntu PRoot Flutter SDK.');
        logs.push('Flutter PRoot SDK: /opt/flutter/bin/flutter');
        logs.push('Flutter Android SDK: /opt/android-sdk');
      } else {
        logs.push('Using the native Flutter SDK.');
      }

      try {
        if (!fs.existsSync(flutterAndroidPath)) {
          logs.push(
            'Flutter Android platform missing; generating it with flutter create --platforms=android.',
          );
          await regenerateFlutterAndroidPlatform(projectPath, logs, flutterExecutor);
        } else if (!isFlutterAndroidProjectCompatible(flutterAndroidPath)) {
          logs.push(
            'Existing Flutter Android platform is unsupported by the installed Flutter SDK.',
          );
          await regenerateFlutterAndroidPlatform(projectPath, logs, flutterExecutor);
        } else {
          logs.push('Existing Flutter Android platform is Flutter-compatible.');
        }
      } catch (flutterCreateErr: any) {
        const error = 'Flutter Android platform generation/recovery failed: ' + flutterCreateErr.message;
        logs.push('Error: ' + error);
        return { success: false, logs, error };
      }

      if (!fs.existsSync(path.join(projectPath, 'android', 'app'))) {
        const error = 'Flutter Android platform is not available after compatibility recovery: android/app is missing.';
        logs.push('Error: ' + error);
        return { success: false, logs, error };
      }
      const flutterAndroidProjectPath = path.join(projectPath, 'android');
      const flutterMirrorUpdated = ensureMavenCentralMirror(flutterAndroidProjectPath);
      logs.push(`Flutter Gradle mirror setup: ${flutterMirrorUpdated ? 'inserted trusted mirror' : 'already present or no repository block changed'}.`);
      const sdkPath = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
      const localPropertiesPath = path.join(flutterAndroidProjectPath, 'local.properties');

      if (sdkPath) {
        fs.writeFileSync(localPropertiesPath, `sdk.dir=${sdkPath}\n`);
        logs.push('Generated local.properties from ANDROID_HOME.');
      }

      if (ensureAapt2Override(flutterAndroidProjectPath)) {
        logs.push(
          `Using AAPT2 override: ${process.env.AAPT2_PATH || '/data/data/com.termux/files/usr/bin/aapt2'}`,
        );
      }

      const flutterEnvironment = getGradleEnvironment(flutterAndroidProjectPath);
      logs.push(`Flutter Android build environment: JAVA_HOME=${flutterEnvironment.JAVA_HOME || 'default'}`);

      const flutterPubGetCommand = flutterCommand(flutterExecutor, 'pub get');
      const flutterBuildCommand = flutterCommand(flutterExecutor, 'build apk --debug');
      logs.push(`Executing Flutter command: ${flutterExecutor.displayCommand} pub get && ${flutterExecutor.displayCommand} build apk --debug`);

      try {
        const { stdout, stderr } = await execAsync(flutterPubGetCommand + ' && ' + flutterBuildCommand, {
          cwd: projectPath,
          timeout: BUILD_TIMEOUT_MS,
          env: flutterEnvironment,
        });
        if (stdout) logs.push(`[Flutter Output]: ${stdout.slice(-4000)}`);
        if (stderr) logs.push(`[Flutter Stderr]: ${stderr.slice(-2000)}`);
      } catch (flutterErr: any) {
        const stdout = flutterErr.stdout ? String(flutterErr.stdout).slice(-4000) : '';
        const stderr = flutterErr.stderr ? String(flutterErr.stderr).slice(-4000) : '';
        logs.push(`[Flutter Failure]: ${flutterErr.message}`);
        if (stdout) logs.push(`[Flutter Output]: ${stdout}`);
        if (stderr) logs.push(`[Flutter Stderr]: ${stderr}`);
        return {
          success: false,
          logs,
          error: `Flutter APK build failed: ${flutterErr.message}`,
        };
      }

      const flutterApks = findApks(path.join(projectPath, 'build', 'app', 'outputs', 'flutter-apk'));
      if (!flutterApks.length) {
        const error = 'Flutter completed without errors but no APK was found in build/app/outputs/flutter-apk/.';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      const apkPath = flutterApks.find(p => p.endsWith('app-debug.apk')) ?? flutterApks.find(p => p.includes('debug')) ?? flutterApks[0];

      let validated: { size: number; sha256: string };
      try {
        validated = await assertRealApk(apkPath);
      } catch (validationErr: any) {
        logs.push(`Error: ${validationErr.message}`);
        return { success: false, logs, error: validationErr.message };
      }

      logs.push(
        `Build finished. Verified real Flutter APK at ${apkPath} (${validated.size} bytes, SHA-256 ${validated.sha256}).`,
      );

      return {
        success: true,
        logs,
        outputPath: apkPath,
      };
    }
    const androidProjectPath =
      syncedAndroidProjectPath && fs.existsSync(path.join(syncedAndroidProjectPath, 'app'))
        ? syncedAndroidProjectPath
        : findAndroidProjectRoot(projectPath);
    if (!androidProjectPath) {
      const error =
        'No Android Gradle project with an app/ module was found.';
      logs.push(`Error: ${error}`);
      return { success: false, logs, error };
    }

    // A real native Android build requires an app/ module to exist.
    // If it doesn't, there is nothing to build — fail honestly instead
    // of pretending a build happened.
    const appDir = path.join(androidProjectPath, 'app');
    if (!fs.existsSync(appDir)) {
      const error = 'No Android app module (app/) found — cannot run a Gradle build.';
      logs.push(`Error: ${error}`);
      return { success: false, logs, error };
    }

    const androidMirrorUpdated = ensureMavenCentralMirror(androidProjectPath);
    logs.push(`Android Gradle mirror setup: ${androidMirrorUpdated ? 'inserted trusted mirror' : 'already present or no repository block changed'}.`);

    const sdkPath = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
    const localPropertiesPath = path.join(
      androidProjectPath,
      'local.properties',
    );
    if (sdkPath && !fs.existsSync(localPropertiesPath)) {
      fs.writeFileSync(localPropertiesPath, `sdk.dir=${sdkPath}\n`);
      logs.push('Generated local.properties from ANDROID_HOME.');
    }

    if (ensureAapt2Override(androidProjectPath)) {
      logs.push(
        `Using AAPT2 override: ${process.env.AAPT2_PATH || '/data/data/com.termux/files/usr/bin/aapt2'}`,
      );
    } else {
      logs.push(
        'AAPT2 override not applied because the configured AAPT2 binary was not found.',
      );
    }

    if (ensureReferencedDebugKeystore(androidProjectPath)) {
      logs.push(
        'Referenced debug.keystore was made available at the Gradle project root.',
      );
    }

    const gradlewPath = path.join(androidProjectPath, 'gradlew');
    let gradleCommand = 'gradle';

    if (fs.existsSync(gradlewPath)) {
      try {
        fs.chmodSync(gradlewPath, 0o755);
      } catch {
        // Non-fatal: chmod can fail on some filesystems; bash below can still
        // execute a readable wrapper script.
      }
      gradleCommand = 'bash ./gradlew';
      logs.push('Using the project Gradle Wrapper.');
    } else {
      // Do not generate a wrapper with a hard-coded version. Android projects
      // may require a newer Gradle than the builder template, especially when
      // they use a newer Android Gradle Plugin. The installed Gradle version
      // is the user's explicit build environment and is used as-is.
      logs.push(
        'gradlew not found — using the installed Gradle version without generating a wrapper.',
      );
      try {
        const { stdout } = await execAsync('gradle --version', {
          cwd: androidProjectPath,
          timeout: 30_000,
          maxBuffer: 256 * 1024,
        });
        const versionLine = stdout
          .split(/\r?\n/)
          .find((line) => line.trim().startsWith('Gradle '));
        logs.push(`Installed Gradle detected: ${versionLine?.trim() || 'unknown version'}`);
      } catch (gradleErr: any) {
        const error = `No project Gradle Wrapper and installed Gradle is unavailable: ${gradleErr.message}`;
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }
    }

    const command = `${gradleCommand} assembleDebug --no-daemon --stacktrace`;
    logs.push(`Executing Gradle command: ${command}`);
    const gradleEnvironment =
      strategy.strategyName === 'react-native' || gradleCommand === 'bash ./gradlew'
        ? getGradleEnvironment(androidProjectPath)
        : process.env;
    if (gradleEnvironment.JAVA_HOME !== process.env.JAVA_HOME) {
      logs.push(`Using Gradle Java runtime: ${gradleEnvironment.JAVA_HOME}`);
    }
    try {
      const { stdout, stderr } = await execAsync(command, {
        cwd: androidProjectPath,
        timeout: BUILD_TIMEOUT_MS,
        env: gradleEnvironment,
      });
      if (stdout) logs.push(`[Gradle Output]: ${stdout.slice(-2000)}`);
      if (stderr) logs.push(`[Gradle Stderr]: ${stderr.slice(-1000)}`);
    } catch (cmdErr: any) {
      const stdout = cmdErr.stdout ? String(cmdErr.stdout).slice(-2000) : '';
      const stderr = cmdErr.stderr ? String(cmdErr.stderr).slice(-2000) : '';
      logs.push(`[Gradle Failure]: ${cmdErr.message}`);
      if (stdout) logs.push(`[Gradle Output]: ${stdout}`);
      if (stderr) logs.push(`[Gradle Stderr]: ${stderr}`);

      // A project Gradle wrapper may be present but unusable because its
      // distribution is not cached or cannot be downloaded on Termux.
      // Preserve wrapper-first behavior, but recover with the installed
      // Gradle only for an identifiable wrapper bootstrap/network failure.
      if (
        !isGradleWrapperBootstrapFailure(cmdErr) &&
        !isGradleJavaCompatibilityFailure(cmdErr)
      ) {
        return {
          success: false,
          logs,
          error: `Gradle build failed: ${cmdErr.message}`,
        };
      }

      logs.push(
        'Gradle Wrapper bootstrap failed; checking the installed Gradle fallback.',
      );

      try {
        const { stdout: versionOutput } = await execAsync('gradle --version', {
          cwd: androidProjectPath,
          timeout: 30_000,
          maxBuffer: 256 * 1024,
        });
        const versionLine = versionOutput
          .split(/\r?\n/)
          .find((line) => line.trim().startsWith('Gradle '));
        logs.push(
          `Installed Gradle fallback available: ${versionLine?.trim() || 'unknown version'}`,
        );

        const fallbackCommand = 'gradle assembleDebug --no-daemon --stacktrace';
        logs.push(`Executing fallback Gradle command: ${fallbackCommand}`);
        const fallbackResult = await execAsync(fallbackCommand, {
          cwd: androidProjectPath,
          timeout: BUILD_TIMEOUT_MS,
        });
        if (fallbackResult.stdout) {
          logs.push(`[Fallback Gradle Output]: ${String(fallbackResult.stdout).slice(-2000)}`);
        }
        if (fallbackResult.stderr) {
          logs.push(`[Fallback Gradle Stderr]: ${String(fallbackResult.stderr).slice(-1000)}`);
        }
        logs.push('Installed Gradle fallback completed successfully.');
      } catch (fallbackErr: any) {
        const fallbackStdout = fallbackErr.stdout
          ? String(fallbackErr.stdout).slice(-2000)
          : '';
        const fallbackStderr = fallbackErr.stderr
          ? String(fallbackErr.stderr).slice(-2000)
          : '';
        logs.push(`[Fallback Gradle Failure]: ${fallbackErr.message}`);
        if (fallbackStdout) logs.push(`[Fallback Gradle Output]: ${fallbackStdout}`);
        if (fallbackStderr) logs.push(`[Fallback Gradle Stderr]: ${fallbackStderr}`);
        return {
          success: false,
          logs,
          error: `Gradle wrapper and installed Gradle fallback failed: ${fallbackErr.message}`,
        };
      }
    }

    // Locate the actual APK produced by Gradle. Do not assume a filename —
    // search the real output tree.
    const apks = findApks(path.join(androidProjectPath, 'app/build/outputs/apk'));
    if (!apks.length) {
      const error = 'Gradle finished without errors but no APK was found in app/build/outputs/apk/. The build did not actually produce an artifact.';
      logs.push(`Error: ${error}`);
      return { success: false, logs, error };
    }

    // Prefer a debug APK if multiple were produced (e.g. flavors).
    const apkPath = apks.find(p => p.includes('debug')) ?? apks[0];

    let validated: { size: number; sha256: string };
    try {
      validated = await assertRealApk(apkPath);
    } catch (validationErr: any) {
      logs.push(`Error: ${validationErr.message}`);
      return { success: false, logs, error: validationErr.message };
    }

    if (strategy.strategyName === 'react-native') {
      const propertiesPath = path.join(androidProjectPath, 'gradle.properties');
      const properties = fs.existsSync(propertiesPath)
        ? fs.readFileSync(propertiesPath, 'utf8')
        : '';
      const hermesEnabled = /^hermesEnabled\s*=\s*true\s*$/im.test(properties);

      try {
        const nativeLibraries = await validateReactNativeApkNativeRuntime(
          apkPath,
          hermesEnabled,
        );
        logs.push(
          `React Native native runtime artifact check passed: ${nativeLibraries.join(', ')} (arm64-v8a).`,
        );
      } catch (runtimeArtifactError: any) {
        const error = runtimeArtifactError.message || String(runtimeArtifactError);
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }
    }

    logs.push(
      `Build finished. Verified real APK at ${apkPath} (${validated.size} bytes, SHA-256 ${validated.sha256}).`
    );

    return {
      success: true,
      logs,
      outputPath: apkPath
    };
  } catch (err: any) {
    logs.push(`Fatal build failure: ${err.message}`);
    return {
      success: false,
      logs,
      error: err.message
    };
  }
}
) {
          value += '
      const tokenStart = index;
      const quote = current;
      const triple = content.slice(index, index + 3) === quote.repeat(3);
      index += triple ? 3 : 1;
      let value = '';
      while (index < content.length) {
        if (triple && content.slice(index, index + 3) === quote.repeat(3)) {
          index += 3;
          break;
        }
        if (!triple && content[index] === quote) {
          index += 1;
          break;
        }
        if (content[index] === '\\' && index + 1 < content.length) {
          value += content[index + 1];
          index += 2;
        } else {
          value += content[index];
          index += 1;
        }
      }
      tokens.push({ kind: 'string', value, start: tokenStart, end: index });
      continue;
    }
    if (/[A-Za-z_$]/.test(current)) {
      const tokenStart = index;
      index += 1;
      while (index < content.length && /[A-Za-z0-9_$]/.test(content[index])) index += 1;
      tokens.push({ kind: 'identifier', value: content.slice(tokenStart, index), start: tokenStart, end: index });
      continue;
    }

    tokens.push({ kind: 'punctuation', value: current, start: index, end: index + 1 });
    index += 1;
  }

  return tokens;
}

function isTrustedGoogleMavenUrl(candidate: string): boolean {
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'https:' &&
      parsed.hostname.toLowerCase() === 'maven-central.storage-download.googleapis.com' &&
      parsed.pathname.replace(/\/+$/, '') === '/maven2' &&
      !parsed.username &&
      !parsed.password &&
      !parsed.port;
  } catch {
    return false;
  }
}

/**
 * A mirror counts only when its URL is a literal value assigned to url
 * inside an executable Maven declaration. Comments, unrelated strings,
 * mavenCentral(), and attacker-controlled hosts do not qualify.
 */
export function hasGoogleMavenCentralMirror(content: string): boolean {
  const tokens = tokenizeGradle(content);

  for (let index = 0; index < tokens.length - 1; index += 1) {
    if (tokens[index].kind !== 'identifier' || tokens[index].value !== 'maven') continue;
    if (tokens[index + 1].value !== '{') continue;

    let depth = 1;
    let end = index + 2;
    for (; end < tokens.length && depth > 0; end += 1) {
      if (tokens[end].value === '{') depth += 1;
      else if (tokens[end].value === '}') depth -= 1;
    }
    if (depth !== 0) continue;

    const block = tokens.slice(index + 2, end - 1);
    for (let cursor = 0; cursor < block.length; cursor += 1) {
      if (block[cursor].kind !== 'identifier' || block[cursor].value !== 'url') continue;
      if (cursor > 0 && block[cursor - 1].value === '.') continue;

      let valueIndex = cursor + 1;
      if (block[valueIndex]?.value === '=') valueIndex += 1;
      if (block[valueIndex]?.kind === 'identifier' && block[valueIndex].value === 'uri') {
        if (block[valueIndex + 1]?.value !== '(') continue;
        valueIndex += 2;
      }

      const value = block[valueIndex];
      if (value?.kind === 'string' && isTrustedGoogleMavenUrl(value.value)) return true;
    }

    index = end - 1;
  }

  return false;
}

/**
 * Find executable repositories { ... } blocks. Token positions come from the
 * comment/string-aware lexer, so commented examples and string contents are
 * never considered insertion targets. Nested project scopes are all retained.
 */
function findGradleRepositoryBlocks(content: string): Array<{
  openingEnd: number;
  bodyStart: number;
  bodyEnd: number;
}> {
  const tokens = tokenizeGradle(content);
  const blocks: Array<{ openingEnd: number; bodyStart: number; bodyEnd: number }> = [];

  for (let index = 0; index < tokens.length - 1; index += 1) {
    const name = tokens[index];
    const opening = tokens[index + 1];
    if (
      name.kind !== 'identifier' ||
      name.value !== 'repositories' ||
      opening.value !== '{'
    ) continue;

    let depth = 1;
    let end = index + 2;
    for (; end < tokens.length && depth > 0; end += 1) {
      if (tokens[end].value === '{') depth += 1;
      else if (tokens[end].value === '}') depth -= 1;
    }
    if (depth !== 0) continue;

    const closing = tokens[end - 1];
    blocks.push({
      openingEnd: opening.end,
      bodyStart: opening.end,
      bodyEnd: closing.start,
    });
    index += 1;
  }

  return blocks;
}

function hasGoogleMavenCentralMirrorInRepositoryScope(
  content: string,
  scope: { bodyStart: number; bodyEnd: number },
  allScopes: Array<{ bodyStart: number; bodyEnd: number }>,
): boolean {
  // Exclude nested repositories blocks: each repository scope must prove its
  // own mirror declaration rather than inheriting one from a child scope.
  const nestedScopes = allScopes
    .filter((candidate) =>
      candidate.bodyStart > scope.bodyStart &&
      candidate.bodyEnd < scope.bodyEnd
    )
    .filter((candidate, _index, candidates) =>
      !candidates.some((other) =>
        other !== candidate &&
        other.bodyStart > scope.bodyStart &&
        other.bodyEnd < candidate.bodyStart &&
        other.bodyEnd > candidate.bodyEnd
      )
    )
    .sort((left, right) => left.bodyStart - right.bodyStart);

  let cursor = scope.bodyStart;
  for (const nested of nestedScopes) {
    if (nested.bodyStart > cursor &&
        hasGoogleMavenCentralMirror(content.slice(cursor, nested.bodyStart))) {
      return true;
    }
    cursor = Math.max(cursor, nested.bodyEnd);
  }

  return cursor < scope.bodyEnd &&
    hasGoogleMavenCentralMirror(content.slice(cursor, scope.bodyEnd));
}

/**
 * Insert a trusted Maven Central mirror before existing repositories in the
 * generated Android Gradle project. Only executable, balanced repository
 * blocks are edited; comments and strings are ignored by the lexer.
 */
export function ensureMavenCentralMirror(androidProjectPath: string): boolean {
  const files = [
    path.join(androidProjectPath, 'settings.gradle'),
    path.join(androidProjectPath, 'settings.gradle.kts'),
    path.join(androidProjectPath, 'build.gradle'),
    path.join(androidProjectPath, 'build.gradle.kts'),
    path.join(androidProjectPath, 'app', 'build.gradle'),
    path.join(androidProjectPath, 'app', 'build.gradle.kts'),
  ];
  let updated = false;
  for (const filePath of files) {
    if (!fs.existsSync(filePath)) continue;
    const content = fs.readFileSync(filePath, 'utf8');
    const kotlinDsl = filePath.endsWith('.kts');
    const repository = kotlinDsl
      ? 'maven { url = uri("https://maven-central.storage-download.googleapis.com/maven2/") }'
      : 'maven { url "https://maven-central.storage-download.googleapis.com/maven2/" }';

    const insertions = findGradleRepositoryBlocks(content)
      .filter((block, _index, allBlocks) =>
        !hasGoogleMavenCentralMirrorInRepositoryScope(content, block, allBlocks)
      )
      .map((block) => block.openingEnd)
      .sort((left, right) => right - left);

    let next = content;
    for (const position of insertions) {
      next = next.slice(0, position) + '\n        ' + repository + next.slice(position);
    }
    if (next !== content) {
      fs.writeFileSync(filePath, next);
      updated = true;
    }
  }
  return updated;
}

function getGradleEnvironment(androidProjectPath: string): NodeJS.ProcessEnv {
  const requiredVersion = detectProjectJavaVersion(androidProjectPath);

  // Use the project's required JDK when it is installed.
  // If Java 21 is required but unavailable, fall back to Java 17 only so
  // the actual Gradle/Javac error is preserved instead of failing silently.
  const selectedHome =
    findJavaHome(requiredVersion) ??
    (requiredVersion === 21 ? findJavaHome(17) : undefined);

  if (!selectedHome) return process.env;

  return {
    ...process.env,
    JAVA_HOME: selectedHome,
    PATH: `${path.join(selectedHome, 'bin')}${path.delimiter}${process.env.PATH || ''}`,
  };
}
export function isGradleJavaCompatibilityFailure(error: unknown): boolean {
  const text = commandErrorText(error);
  return /Unsupported class file major version|requires Java .* to run|Could not determine java version/i.test(text);
}

function shellQuote(value: string): string {
  return "'" + value.replace(/'/g, "'\\''") + "'";
}

export interface FlutterExecutor {
  mode: 'native' | 'ubuntu-proot';
  commandPrefix: string;
  displayCommand: string;
  executable: string;
  prefixArgs: string[];
}

/**
 * Resolve a Flutter executable that can actually run in the current Termux
 * environment. A Flutter checkout can exist on the Termux filesystem while
 * its bundled Dart ELF cannot execute there. In that case use the working
 * Ubuntu PRoot Flutter SDK instead of repeatedly invoking the broken host
 * SDK.
 */
async function resolveFlutterExecutor(projectPath: string): Promise<FlutterExecutor> {
  const prootDistro = process.env.FLUTTER_PROOT_DISTRO || 'ubuntu';
  const prootFlutter = process.env.FLUTTER_PROOT_PATH || '/opt/flutter/bin/flutter';

  try {
    await execAsync('command -v flutter', { cwd: projectPath, timeout: 5_000, maxBuffer: 64 * 1024 });
    const dartPath = path.join(process.env.HOME || '', 'flutter', 'bin', 'cache', 'dart-sdk', 'bin', 'dart');

    // Termux Flutter commonly leaves a script on PATH even when the bundled
    // Dart ELF is not executable. Prefer the known-good Ubuntu PRoot SDK when
    // that broken-Dart signature is present.
    if (dartPath && fs.existsSync(dartPath)) {
      try {
        await execAsync('timeout 12s flutter --version', {
          cwd: projectPath,
          timeout: 15_000,
          maxBuffer: 128 * 1024,
        });
        return { mode: 'native', commandPrefix: 'flutter', displayCommand: 'flutter', executable: 'flutter', prefixArgs: [] };
      } catch {
        // Fall through to the Ubuntu PRoot Flutter SDK.
      }
    } else {
      return { mode: 'native', commandPrefix: 'flutter', displayCommand: 'flutter', executable: 'flutter', prefixArgs: [] };
    }
  } catch {
    // No native Flutter command; try the configured Ubuntu PRoot SDK.
  }

  try {
    await execAsync(
      'proot-distro login ' + shellQuote(prootDistro) + ' -- ' + shellQuote(prootFlutter) + ' --version',
      { cwd: projectPath, timeout: 30_000, maxBuffer: 128 * 1024 },
    );
  } catch (error) {
    throw new Error(
      'No runnable Flutter SDK found. Native Termux Flutter is unavailable/broken and ' +
      prootDistro + ':' + prootFlutter + ' could not be executed: ' + commandErrorText(error),
    );
  }

  const inner = [
    'export ANDROID_HOME=/opt/android-sdk',
    'export ANDROID_SDK_ROOT=/opt/android-sdk',
    'if command -v java >/dev/null 2>&1; then export JAVA_HOME="$(dirname "$(dirname "$(readlink -f "$(command -v java)")")")"; fi',
    'cd ' + shellQuote(projectPath),
    shellQuote(prootFlutter) + ' "$@"',
  ].join('; ');

  return {
    mode: 'ubuntu-proot',
    commandPrefix: 'proot-distro login ' + shellQuote(prootDistro) + ' -- sh -lc ' + shellQuote(inner) + ' --',
    displayCommand: 'proot-distro login ' + prootDistro + ' -- ' + prootFlutter,
    executable: 'proot-distro',
    prefixArgs: ['login', prootDistro, '--', 'sh', '-lc', inner, '--'],
  };
}

export function flutterCommand(executor: FlutterExecutor, command: string | string[]): string {
  if (typeof command === 'string') {
    // These call sites use fixed, application-authored Flutter subcommands.
    if (executor.mode === 'native') return executor.commandPrefix + ' ' + command;
    return executor.commandPrefix + ' ' + command.split(' ').map(shellQuote).join(' ');
  }

  // Keep each argument distinct and quote it for both native-shell and PRoot
  // execution. In particular, generated filesystem paths must never be
  // concatenated into a shell command as raw user-influenced text.
  return executor.commandPrefix + ' ' + command.map(shellQuote).join(' ');
}

export async function executeBuildJob(
  projectPath: string,
  strategy: BuildStrategy,
  appName?: string,
): Promise<BuildJobResult> {
  const logs: string[] = [];
  let syncedAndroidProjectPath: string | undefined;

  if (strategy.strategyName === 'unknown') {
    return {
      success: false,
      logs: ['Error: Unknown build strategy.'],
      error: 'Invalid strategy'
    };
  }

  try {
    if (!fs.existsSync(projectPath)) {
      fs.mkdirSync(projectPath, { recursive: true });
    }

    logs.push(`Starting build execution for strategy: ${strategy.strategyName}`);

    // If Web Wrapper strategy, build web app first then inject Android template
    if (strategy.strategyName === 'web-wrapper') {
      logs.push('Building web application before Android wrapper...');

      const webProjectPath = findWebProjectRoot(projectPath);
      if (webProjectPath !== projectPath) {
        logs.push(`Nested web project detected: ${webProjectPath}`);
      }

      const webBuild = await buildWebProject(webProjectPath);
      logs.push(...webBuild.logs);

      if (!webBuild.success || !webBuild.outputDir) {
        const error = webBuild.error || 'Web build failed';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      logs.push('Injecting Android WebView Wrapper Template...');
      injectAndroidWrapper(
        projectPath,
        webBuild.outputDir,
        appName || 'GeneratedApp',
      );
      logs.push('Android WebView template successfully generated.');
    }

    if (strategy.strategyName === 'capacitor') {
      logs.push('Building Capacitor web assets before Android sync...');

      const webProjectPath = findWebProjectRoot(projectPath);
      if (webProjectPath !== projectPath) {
        logs.push(`Nested Capacitor project detected: ${webProjectPath}`);
      }

      const webBuild = await buildWebProject(webProjectPath);
      logs.push(...webBuild.logs);

      if (!webBuild.success || !webBuild.outputDir) {
        const error = webBuild.error || 'Capacitor web build failed';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      try {
        const syncResult = await syncCapacitorAndroid(webProjectPath);
        logs.push(...syncResult.logs);
        syncedAndroidProjectPath = syncResult.androidProjectPath;
        logs.push(`Capacitor Android project ready at ${syncedAndroidProjectPath}.`);
      } catch (syncError: any) {
        const error = `Capacitor Android sync failed: ${syncError.message}`;
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }
    }

    if (strategy.strategyName === 'react-native') {
      const packageJsonPath = path.join(projectPath, 'package.json');
      let packageJson: Record<string, unknown> = {};
      try {
        packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) as Record<string, unknown>;
      } catch (error: any) {
        const message = `React Native dependency setup failed: ${error.message}`;
        logs.push(`Error: ${message}`);
        return { success: false, logs, error: message };
      }

      const dependencies = {
        ...((packageJson.dependencies as Record<string, unknown> | undefined) ?? {}),
        ...((packageJson.devDependencies as Record<string, unknown> | undefined) ?? {}),
      };
      // app.json is also used by plain React Native projects and is not
      // sufficient evidence that Expo is installed. Only invoke Expo prebuild
      // when the project explicitly declares the Expo runtime dependency.
      const usesExpo = typeof dependencies.expo === 'string';

      const installPlan = nodeInstallCommand(projectPath);
      logs.push(
        `Installing React Native dependencies from ${installPlan.cwd}: ${installPlan.command}`,
      );
      try {
        const installResult = await execAsync(installPlan.command, {
          cwd: installPlan.cwd,
          timeout: BUILD_TIMEOUT_MS,
          env: process.env,
        });
        if (installResult.stdout) logs.push(`[Dependency stdout]: ${installResult.stdout.slice(-4000)}`);
        if (installResult.stderr) logs.push(`[Dependency stderr]: ${installResult.stderr.slice(-2000)}`);
      } catch (installError: any) {
        const message = `React Native dependency installation failed: ${commandErrorText(installError)}`;
        logs.push(`Error: ${message}`);
        return { success: false, logs, error: message };
      }

      if (!findAndroidProjectRoot(projectPath) && usesExpo) {
        logs.push('Expo Android project missing; running local Expo prebuild.');
        try {
          const prebuild = await execAsync('npx expo prebuild --platform android --no-install --non-interactive', {
            cwd: projectPath,
            timeout: BUILD_TIMEOUT_MS,
            env: process.env,
          });
          if (prebuild.stdout) logs.push(`[Expo prebuild stdout]: ${prebuild.stdout.slice(-4000)}`);
          if (prebuild.stderr) logs.push(`[Expo prebuild stderr]: ${prebuild.stderr.slice(-2000)}`);
        } catch (prebuildError: any) {
          const message = `Expo Android prebuild failed: ${commandErrorText(prebuildError)}`;
          logs.push(`Error: ${message}`);
          return { success: false, logs, error: message };
        }
      }

      if (!findAndroidProjectRoot(projectPath) && !usesExpo) {
        logs.push('Bare React Native Android platform missing; generating it with the version-pinned React Native Community CLI.');
        try {
          const generated = await generateReactNativeAndroidScaffold(
            projectPath,
            dependencies['react-native'],
          );
          logs.push(`Generated Android platform with React Native ${generated.reactNativeVersion} / Community CLI ${generated.cliVersion} at ${generated.androidPath}.`);
        } catch (scaffoldError: any) {
          const message = `Bare React Native Android scaffold generation failed: ${commandErrorText(scaffoldError)}`;
          logs.push(`Error: ${message}`);
          return { success: false, logs, error: message };
        }
      }

      if (!findAndroidProjectRoot(projectPath)) {
        const message = usesExpo
          ? 'Expo prebuild completed without producing an Android Gradle project.'
          : 'Bare React Native scaffold generation completed without producing a usable Android Gradle project.';
        logs.push(`Error: ${message}`);
        return { success: false, logs, error: message };
      }

      const reactNativeAndroidProject = findAndroidProjectRoot(projectPath);
      if (reactNativeAndroidProject) {
        ensureReactNativeHermesCommand(projectPath, reactNativeAndroidProject, logs);
        ensureReactNativeTermuxCmakeTooling(projectPath, reactNativeAndroidProject, logs);
        const reactNativeMirrorUpdated = ensureMavenCentralMirror(reactNativeAndroidProject);
        logs.push(`React Native Gradle mirror setup: ${reactNativeMirrorUpdated ? 'inserted trusted mirror' : 'already present or no repository block changed'}.`);
      }
      if (reactNativeAndroidProject && !fs.existsSync(path.join(reactNativeAndroidProject, 'gradlew'))) {
        const reactNativePluginRoot = path.join(projectPath, 'node_modules', '@react-native', 'gradle-plugin');
        const pluginWrapper = path.join(reactNativePluginRoot, 'gradlew');
        const pluginWrapperDir = path.join(reactNativePluginRoot, 'gradle');
        if (fs.existsSync(pluginWrapper) && fs.existsSync(pluginWrapperDir)) {
          fs.copyFileSync(pluginWrapper, path.join(reactNativeAndroidProject, 'gradlew'));
          fs.cpSync(pluginWrapperDir, path.join(reactNativeAndroidProject, 'gradle'), { recursive: true, force: true });
          fs.chmodSync(path.join(reactNativeAndroidProject, 'gradlew'), 0o755);
          logs.push('Using the React Native Gradle plugin wrapper for a compatible Gradle toolchain.');
        }
      }
      logs.push('React Native project dependencies are ready for the Android Gradle build.');
    }

    // Flutter projects must be built through the Flutter CLI so Flutter owns
    // Android project configuration, plugin resolution, and the Gradle invocation.
    // Do not route Flutter through the generic Gradle strategy.
    if (strategy.strategyName === 'flutter') {
      const flutterAndroidPath = path.join(projectPath, 'android');

      let flutterExecutor: FlutterExecutor;
      try {
        flutterExecutor = await resolveFlutterExecutor(projectPath);
      } catch (resolveErr: any) {
        const error = resolveErr.message || 'Flutter SDK could not be resolved.';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      if (flutterExecutor.mode === 'ubuntu-proot') {
        logs.push('Native Termux Flutter is not runnable; using Ubuntu PRoot Flutter SDK.');
        logs.push('Flutter PRoot SDK: /opt/flutter/bin/flutter');
        logs.push('Flutter Android SDK: /opt/android-sdk');
      } else {
        logs.push('Using the native Flutter SDK.');
      }

      try {
        if (!fs.existsSync(flutterAndroidPath)) {
          logs.push(
            'Flutter Android platform missing; generating it with flutter create --platforms=android.',
          );
          await regenerateFlutterAndroidPlatform(projectPath, logs, flutterExecutor);
        } else if (!isFlutterAndroidProjectCompatible(flutterAndroidPath)) {
          logs.push(
            'Existing Flutter Android platform is unsupported by the installed Flutter SDK.',
          );
          await regenerateFlutterAndroidPlatform(projectPath, logs, flutterExecutor);
        } else {
          logs.push('Existing Flutter Android platform is Flutter-compatible.');
        }
      } catch (flutterCreateErr: any) {
        const error = 'Flutter Android platform generation/recovery failed: ' + flutterCreateErr.message;
        logs.push('Error: ' + error);
        return { success: false, logs, error };
      }

      if (!fs.existsSync(path.join(projectPath, 'android', 'app'))) {
        const error = 'Flutter Android platform is not available after compatibility recovery: android/app is missing.';
        logs.push('Error: ' + error);
        return { success: false, logs, error };
      }
      const flutterAndroidProjectPath = path.join(projectPath, 'android');
      const flutterMirrorUpdated = ensureMavenCentralMirror(flutterAndroidProjectPath);
      logs.push(`Flutter Gradle mirror setup: ${flutterMirrorUpdated ? 'inserted trusted mirror' : 'already present or no repository block changed'}.`);
      const sdkPath = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
      const localPropertiesPath = path.join(flutterAndroidProjectPath, 'local.properties');

      if (sdkPath) {
        fs.writeFileSync(localPropertiesPath, `sdk.dir=${sdkPath}\n`);
        logs.push('Generated local.properties from ANDROID_HOME.');
      }

      if (ensureAapt2Override(flutterAndroidProjectPath)) {
        logs.push(
          `Using AAPT2 override: ${process.env.AAPT2_PATH || '/data/data/com.termux/files/usr/bin/aapt2'}`,
        );
      }

      const flutterEnvironment = getGradleEnvironment(flutterAndroidProjectPath);
      logs.push(`Flutter Android build environment: JAVA_HOME=${flutterEnvironment.JAVA_HOME || 'default'}`);

      const flutterPubGetCommand = flutterCommand(flutterExecutor, 'pub get');
      const flutterBuildCommand = flutterCommand(flutterExecutor, 'build apk --debug');
      logs.push(`Executing Flutter command: ${flutterExecutor.displayCommand} pub get && ${flutterExecutor.displayCommand} build apk --debug`);

      try {
        const { stdout, stderr } = await execAsync(flutterPubGetCommand + ' && ' + flutterBuildCommand, {
          cwd: projectPath,
          timeout: BUILD_TIMEOUT_MS,
          env: flutterEnvironment,
        });
        if (stdout) logs.push(`[Flutter Output]: ${stdout.slice(-4000)}`);
        if (stderr) logs.push(`[Flutter Stderr]: ${stderr.slice(-2000)}`);
      } catch (flutterErr: any) {
        const stdout = flutterErr.stdout ? String(flutterErr.stdout).slice(-4000) : '';
        const stderr = flutterErr.stderr ? String(flutterErr.stderr).slice(-4000) : '';
        logs.push(`[Flutter Failure]: ${flutterErr.message}`);
        if (stdout) logs.push(`[Flutter Output]: ${stdout}`);
        if (stderr) logs.push(`[Flutter Stderr]: ${stderr}`);
        return {
          success: false,
          logs,
          error: `Flutter APK build failed: ${flutterErr.message}`,
        };
      }

      const flutterApks = findApks(path.join(projectPath, 'build', 'app', 'outputs', 'flutter-apk'));
      if (!flutterApks.length) {
        const error = 'Flutter completed without errors but no APK was found in build/app/outputs/flutter-apk/.';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      const apkPath = flutterApks.find(p => p.endsWith('app-debug.apk')) ?? flutterApks.find(p => p.includes('debug')) ?? flutterApks[0];

      let validated: { size: number; sha256: string };
      try {
        validated = await assertRealApk(apkPath);
      } catch (validationErr: any) {
        logs.push(`Error: ${validationErr.message}`);
        return { success: false, logs, error: validationErr.message };
      }

      logs.push(
        `Build finished. Verified real Flutter APK at ${apkPath} (${validated.size} bytes, SHA-256 ${validated.sha256}).`,
      );

      return {
        success: true,
        logs,
        outputPath: apkPath,
      };
    }
    const androidProjectPath =
      syncedAndroidProjectPath && fs.existsSync(path.join(syncedAndroidProjectPath, 'app'))
        ? syncedAndroidProjectPath
        : findAndroidProjectRoot(projectPath);
    if (!androidProjectPath) {
      const error =
        'No Android Gradle project with an app/ module was found.';
      logs.push(`Error: ${error}`);
      return { success: false, logs, error };
    }

    // A real native Android build requires an app/ module to exist.
    // If it doesn't, there is nothing to build — fail honestly instead
    // of pretending a build happened.
    const appDir = path.join(androidProjectPath, 'app');
    if (!fs.existsSync(appDir)) {
      const error = 'No Android app module (app/) found — cannot run a Gradle build.';
      logs.push(`Error: ${error}`);
      return { success: false, logs, error };
    }

    const androidMirrorUpdated = ensureMavenCentralMirror(androidProjectPath);
    logs.push(`Android Gradle mirror setup: ${androidMirrorUpdated ? 'inserted trusted mirror' : 'already present or no repository block changed'}.`);

    const sdkPath = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
    const localPropertiesPath = path.join(
      androidProjectPath,
      'local.properties',
    );
    if (sdkPath && !fs.existsSync(localPropertiesPath)) {
      fs.writeFileSync(localPropertiesPath, `sdk.dir=${sdkPath}\n`);
      logs.push('Generated local.properties from ANDROID_HOME.');
    }

    if (ensureAapt2Override(androidProjectPath)) {
      logs.push(
        `Using AAPT2 override: ${process.env.AAPT2_PATH || '/data/data/com.termux/files/usr/bin/aapt2'}`,
      );
    } else {
      logs.push(
        'AAPT2 override not applied because the configured AAPT2 binary was not found.',
      );
    }

    if (ensureReferencedDebugKeystore(androidProjectPath)) {
      logs.push(
        'Referenced debug.keystore was made available at the Gradle project root.',
      );
    }

    const gradlewPath = path.join(androidProjectPath, 'gradlew');
    let gradleCommand = 'gradle';

    if (fs.existsSync(gradlewPath)) {
      try {
        fs.chmodSync(gradlewPath, 0o755);
      } catch {
        // Non-fatal: chmod can fail on some filesystems; bash below can still
        // execute a readable wrapper script.
      }
      gradleCommand = 'bash ./gradlew';
      logs.push('Using the project Gradle Wrapper.');
    } else {
      // Do not generate a wrapper with a hard-coded version. Android projects
      // may require a newer Gradle than the builder template, especially when
      // they use a newer Android Gradle Plugin. The installed Gradle version
      // is the user's explicit build environment and is used as-is.
      logs.push(
        'gradlew not found — using the installed Gradle version without generating a wrapper.',
      );
      try {
        const { stdout } = await execAsync('gradle --version', {
          cwd: androidProjectPath,
          timeout: 30_000,
          maxBuffer: 256 * 1024,
        });
        const versionLine = stdout
          .split(/\r?\n/)
          .find((line) => line.trim().startsWith('Gradle '));
        logs.push(`Installed Gradle detected: ${versionLine?.trim() || 'unknown version'}`);
      } catch (gradleErr: any) {
        const error = `No project Gradle Wrapper and installed Gradle is unavailable: ${gradleErr.message}`;
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }
    }

    const command = `${gradleCommand} assembleDebug --no-daemon --stacktrace`;
    logs.push(`Executing Gradle command: ${command}`);
    const gradleEnvironment =
      strategy.strategyName === 'react-native' || gradleCommand === 'bash ./gradlew'
        ? getGradleEnvironment(androidProjectPath)
        : process.env;
    if (gradleEnvironment.JAVA_HOME !== process.env.JAVA_HOME) {
      logs.push(`Using Gradle Java runtime: ${gradleEnvironment.JAVA_HOME}`);
    }
    try {
      const { stdout, stderr } = await execAsync(command, {
        cwd: androidProjectPath,
        timeout: BUILD_TIMEOUT_MS,
        env: gradleEnvironment,
      });
      if (stdout) logs.push(`[Gradle Output]: ${stdout.slice(-2000)}`);
      if (stderr) logs.push(`[Gradle Stderr]: ${stderr.slice(-1000)}`);
    } catch (cmdErr: any) {
      const stdout = cmdErr.stdout ? String(cmdErr.stdout).slice(-2000) : '';
      const stderr = cmdErr.stderr ? String(cmdErr.stderr).slice(-2000) : '';
      logs.push(`[Gradle Failure]: ${cmdErr.message}`);
      if (stdout) logs.push(`[Gradle Output]: ${stdout}`);
      if (stderr) logs.push(`[Gradle Stderr]: ${stderr}`);

      // A project Gradle wrapper may be present but unusable because its
      // distribution is not cached or cannot be downloaded on Termux.
      // Preserve wrapper-first behavior, but recover with the installed
      // Gradle only for an identifiable wrapper bootstrap/network failure.
      if (
        !isGradleWrapperBootstrapFailure(cmdErr) &&
        !isGradleJavaCompatibilityFailure(cmdErr)
      ) {
        return {
          success: false,
          logs,
          error: `Gradle build failed: ${cmdErr.message}`,
        };
      }

      logs.push(
        'Gradle Wrapper bootstrap failed; checking the installed Gradle fallback.',
      );

      try {
        const { stdout: versionOutput } = await execAsync('gradle --version', {
          cwd: androidProjectPath,
          timeout: 30_000,
          maxBuffer: 256 * 1024,
        });
        const versionLine = versionOutput
          .split(/\r?\n/)
          .find((line) => line.trim().startsWith('Gradle '));
        logs.push(
          `Installed Gradle fallback available: ${versionLine?.trim() || 'unknown version'}`,
        );

        const fallbackCommand = 'gradle assembleDebug --no-daemon --stacktrace';
        logs.push(`Executing fallback Gradle command: ${fallbackCommand}`);
        const fallbackResult = await execAsync(fallbackCommand, {
          cwd: androidProjectPath,
          timeout: BUILD_TIMEOUT_MS,
        });
        if (fallbackResult.stdout) {
          logs.push(`[Fallback Gradle Output]: ${String(fallbackResult.stdout).slice(-2000)}`);
        }
        if (fallbackResult.stderr) {
          logs.push(`[Fallback Gradle Stderr]: ${String(fallbackResult.stderr).slice(-1000)}`);
        }
        logs.push('Installed Gradle fallback completed successfully.');
      } catch (fallbackErr: any) {
        const fallbackStdout = fallbackErr.stdout
          ? String(fallbackErr.stdout).slice(-2000)
          : '';
        const fallbackStderr = fallbackErr.stderr
          ? String(fallbackErr.stderr).slice(-2000)
          : '';
        logs.push(`[Fallback Gradle Failure]: ${fallbackErr.message}`);
        if (fallbackStdout) logs.push(`[Fallback Gradle Output]: ${fallbackStdout}`);
        if (fallbackStderr) logs.push(`[Fallback Gradle Stderr]: ${fallbackStderr}`);
        return {
          success: false,
          logs,
          error: `Gradle wrapper and installed Gradle fallback failed: ${fallbackErr.message}`,
        };
      }
    }

    // Locate the actual APK produced by Gradle. Do not assume a filename —
    // search the real output tree.
    const apks = findApks(path.join(androidProjectPath, 'app/build/outputs/apk'));
    if (!apks.length) {
      const error = 'Gradle finished without errors but no APK was found in app/build/outputs/apk/. The build did not actually produce an artifact.';
      logs.push(`Error: ${error}`);
      return { success: false, logs, error };
    }

    // Prefer a debug APK if multiple were produced (e.g. flavors).
    const apkPath = apks.find(p => p.includes('debug')) ?? apks[0];

    let validated: { size: number; sha256: string };
    try {
      validated = await assertRealApk(apkPath);
    } catch (validationErr: any) {
      logs.push(`Error: ${validationErr.message}`);
      return { success: false, logs, error: validationErr.message };
    }

    if (strategy.strategyName === 'react-native') {
      const propertiesPath = path.join(androidProjectPath, 'gradle.properties');
      const properties = fs.existsSync(propertiesPath)
        ? fs.readFileSync(propertiesPath, 'utf8')
        : '';
      const hermesEnabled = /^hermesEnabled\s*=\s*true\s*$/im.test(properties);

      try {
        const nativeLibraries = await validateReactNativeApkNativeRuntime(
          apkPath,
          hermesEnabled,
        );
        logs.push(
          `React Native native runtime artifact check passed: ${nativeLibraries.join(', ')} (arm64-v8a).`,
        );
      } catch (runtimeArtifactError: any) {
        const error = runtimeArtifactError.message || String(runtimeArtifactError);
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }
    }

    logs.push(
      `Build finished. Verified real APK at ${apkPath} (${validated.size} bytes, SHA-256 ${validated.sha256}).`
    );

    return {
      success: true,
      logs,
      outputPath: apkPath
    };
  } catch (err: any) {
    logs.push(`Fatal build failure: ${err.message}`);
    return {
      success: false,
      logs,
      error: err.message
    };
  }
}
;
          index += 2;
        } else {
          value += content[index];
          index += 1;
        }
      }
      tokens.push({ kind: 'string', value, start: tokenStart, end: index });
      continue;
    }

    // A slashy string is valid where Groovy expects an expression. Do not
    // mistake division after a value/closing delimiter for a string opener.
    if (current === '/') {
      const previous = tokens[tokens.length - 1];
      const expressionPrefix = !previous ||
        (previous.kind === 'punctuation' && '=([{,:;!&|?~'.includes(previous.value)) ||
        (previous.kind === 'identifier' && ['return', 'case', 'throw', 'in', 'instanceof', 'assert', 'yield'].includes(previous.value));
      if (expressionPrefix) {
        const tokenStart = index;
        index += 1;
        let value = '';
        while (index < content.length) {
          if (content[index] === '\\\\' && index + 1 < content.length) {
            value += content[index + 1];
            index += 2;
          } else if (content[index] === '/') {
            index += 1;
            break;
          } else {
            value += content[index];
            index += 1;
          }
        }
        tokens.push({ kind: 'string', value, start: tokenStart, end: index });
        continue;
      }
    }

    if (current === "'" || current === '"') {
      const tokenStart = index;
      const quote = current;
      const triple = content.slice(index, index + 3) === quote.repeat(3);
      index += triple ? 3 : 1;
      let value = '';
      while (index < content.length) {
        if (triple && content.slice(index, index + 3) === quote.repeat(3)) {
          index += 3;
          break;
        }
        if (!triple && content[index] === quote) {
          index += 1;
          break;
        }
        if (content[index] === '\\' && index + 1 < content.length) {
          value += content[index + 1];
          index += 2;
        } else {
          value += content[index];
          index += 1;
        }
      }
      tokens.push({ kind: 'string', value, start: tokenStart, end: index });
      continue;
    }
    if (/[A-Za-z_$]/.test(current)) {
      const tokenStart = index;
      index += 1;
      while (index < content.length && /[A-Za-z0-9_$]/.test(content[index])) index += 1;
      tokens.push({ kind: 'identifier', value: content.slice(tokenStart, index), start: tokenStart, end: index });
      continue;
    }

    tokens.push({ kind: 'punctuation', value: current, start: index, end: index + 1 });
    index += 1;
  }

  return tokens;
}

function isTrustedGoogleMavenUrl(candidate: string): boolean {
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'https:' &&
      parsed.hostname.toLowerCase() === 'maven-central.storage-download.googleapis.com' &&
      parsed.pathname.replace(/\/+$/, '') === '/maven2' &&
      !parsed.username &&
      !parsed.password &&
      !parsed.port;
  } catch {
    return false;
  }
}

/**
 * A mirror counts only when its URL is a literal value assigned to url
 * inside an executable Maven declaration. Comments, unrelated strings,
 * mavenCentral(), and attacker-controlled hosts do not qualify.
 */
export function hasGoogleMavenCentralMirror(content: string): boolean {
  const tokens = tokenizeGradle(content);

  for (let index = 0; index < tokens.length - 1; index += 1) {
    if (tokens[index].kind !== 'identifier' || tokens[index].value !== 'maven') continue;
    if (tokens[index + 1].value !== '{') continue;

    let depth = 1;
    let end = index + 2;
    for (; end < tokens.length && depth > 0; end += 1) {
      if (tokens[end].value === '{') depth += 1;
      else if (tokens[end].value === '}') depth -= 1;
    }
    if (depth !== 0) continue;

    const block = tokens.slice(index + 2, end - 1);
    for (let cursor = 0; cursor < block.length; cursor += 1) {
      if (block[cursor].kind !== 'identifier' || block[cursor].value !== 'url') continue;
      if (cursor > 0 && block[cursor - 1].value === '.') continue;

      let valueIndex = cursor + 1;
      if (block[valueIndex]?.value === '=') valueIndex += 1;
      if (block[valueIndex]?.kind === 'identifier' && block[valueIndex].value === 'uri') {
        if (block[valueIndex + 1]?.value !== '(') continue;
        valueIndex += 2;
      }

      const value = block[valueIndex];
      if (value?.kind === 'string' && isTrustedGoogleMavenUrl(value.value)) return true;
    }

    index = end - 1;
  }

  return false;
}

/**
 * Find executable repositories { ... } blocks. Token positions come from the
 * comment/string-aware lexer, so commented examples and string contents are
 * never considered insertion targets. Nested project scopes are all retained.
 */
function findGradleRepositoryBlocks(content: string): Array<{
  openingEnd: number;
  bodyStart: number;
  bodyEnd: number;
}> {
  const tokens = tokenizeGradle(content);
  const blocks: Array<{ openingEnd: number; bodyStart: number; bodyEnd: number }> = [];

  for (let index = 0; index < tokens.length - 1; index += 1) {
    const name = tokens[index];
    const opening = tokens[index + 1];
    if (
      name.kind !== 'identifier' ||
      name.value !== 'repositories' ||
      opening.value !== '{'
    ) continue;

    let depth = 1;
    let end = index + 2;
    for (; end < tokens.length && depth > 0; end += 1) {
      if (tokens[end].value === '{') depth += 1;
      else if (tokens[end].value === '}') depth -= 1;
    }
    if (depth !== 0) continue;

    const closing = tokens[end - 1];
    blocks.push({
      openingEnd: opening.end,
      bodyStart: opening.end,
      bodyEnd: closing.start,
    });
    index += 1;
  }

  return blocks;
}

function hasGoogleMavenCentralMirrorInRepositoryScope(
  content: string,
  scope: { bodyStart: number; bodyEnd: number },
  allScopes: Array<{ bodyStart: number; bodyEnd: number }>,
): boolean {
  // Exclude nested repositories blocks: each repository scope must prove its
  // own mirror declaration rather than inheriting one from a child scope.
  const nestedScopes = allScopes
    .filter((candidate) =>
      candidate.bodyStart > scope.bodyStart &&
      candidate.bodyEnd < scope.bodyEnd
    )
    .filter((candidate, _index, candidates) =>
      !candidates.some((other) =>
        other !== candidate &&
        other.bodyStart > scope.bodyStart &&
        other.bodyEnd < candidate.bodyStart &&
        other.bodyEnd > candidate.bodyEnd
      )
    )
    .sort((left, right) => left.bodyStart - right.bodyStart);

  let cursor = scope.bodyStart;
  for (const nested of nestedScopes) {
    if (nested.bodyStart > cursor &&
        hasGoogleMavenCentralMirror(content.slice(cursor, nested.bodyStart))) {
      return true;
    }
    cursor = Math.max(cursor, nested.bodyEnd);
  }

  return cursor < scope.bodyEnd &&
    hasGoogleMavenCentralMirror(content.slice(cursor, scope.bodyEnd));
}

/**
 * Insert a trusted Maven Central mirror before existing repositories in the
 * generated Android Gradle project. Only executable, balanced repository
 * blocks are edited; comments and strings are ignored by the lexer.
 */
export function ensureMavenCentralMirror(androidProjectPath: string): boolean {
  const files = [
    path.join(androidProjectPath, 'settings.gradle'),
    path.join(androidProjectPath, 'settings.gradle.kts'),
    path.join(androidProjectPath, 'build.gradle'),
    path.join(androidProjectPath, 'build.gradle.kts'),
    path.join(androidProjectPath, 'app', 'build.gradle'),
    path.join(androidProjectPath, 'app', 'build.gradle.kts'),
  ];
  let updated = false;
  for (const filePath of files) {
    if (!fs.existsSync(filePath)) continue;
    const content = fs.readFileSync(filePath, 'utf8');
    const kotlinDsl = filePath.endsWith('.kts');
    const repository = kotlinDsl
      ? 'maven { url = uri("https://maven-central.storage-download.googleapis.com/maven2/") }'
      : 'maven { url "https://maven-central.storage-download.googleapis.com/maven2/" }';

    const insertions = findGradleRepositoryBlocks(content)
      .filter((block, _index, allBlocks) =>
        !hasGoogleMavenCentralMirrorInRepositoryScope(content, block, allBlocks)
      )
      .map((block) => block.openingEnd)
      .sort((left, right) => right - left);

    let next = content;
    for (const position of insertions) {
      next = next.slice(0, position) + '\n        ' + repository + next.slice(position);
    }
    if (next !== content) {
      fs.writeFileSync(filePath, next);
      updated = true;
    }
  }
  return updated;
}

function getGradleEnvironment(androidProjectPath: string): NodeJS.ProcessEnv {
  const requiredVersion = detectProjectJavaVersion(androidProjectPath);

  // Use the project's required JDK when it is installed.
  // If Java 21 is required but unavailable, fall back to Java 17 only so
  // the actual Gradle/Javac error is preserved instead of failing silently.
  const selectedHome =
    findJavaHome(requiredVersion) ??
    (requiredVersion === 21 ? findJavaHome(17) : undefined);

  if (!selectedHome) return process.env;

  return {
    ...process.env,
    JAVA_HOME: selectedHome,
    PATH: `${path.join(selectedHome, 'bin')}${path.delimiter}${process.env.PATH || ''}`,
  };
}
export function isGradleJavaCompatibilityFailure(error: unknown): boolean {
  const text = commandErrorText(error);
  return /Unsupported class file major version|requires Java .* to run|Could not determine java version/i.test(text);
}

function shellQuote(value: string): string {
  return "'" + value.replace(/'/g, "'\\''") + "'";
}

export interface FlutterExecutor {
  mode: 'native' | 'ubuntu-proot';
  commandPrefix: string;
  displayCommand: string;
  executable: string;
  prefixArgs: string[];
}

/**
 * Resolve a Flutter executable that can actually run in the current Termux
 * environment. A Flutter checkout can exist on the Termux filesystem while
 * its bundled Dart ELF cannot execute there. In that case use the working
 * Ubuntu PRoot Flutter SDK instead of repeatedly invoking the broken host
 * SDK.
 */
async function resolveFlutterExecutor(projectPath: string): Promise<FlutterExecutor> {
  const prootDistro = process.env.FLUTTER_PROOT_DISTRO || 'ubuntu';
  const prootFlutter = process.env.FLUTTER_PROOT_PATH || '/opt/flutter/bin/flutter';

  try {
    await execAsync('command -v flutter', { cwd: projectPath, timeout: 5_000, maxBuffer: 64 * 1024 });
    const dartPath = path.join(process.env.HOME || '', 'flutter', 'bin', 'cache', 'dart-sdk', 'bin', 'dart');

    // Termux Flutter commonly leaves a script on PATH even when the bundled
    // Dart ELF is not executable. Prefer the known-good Ubuntu PRoot SDK when
    // that broken-Dart signature is present.
    if (dartPath && fs.existsSync(dartPath)) {
      try {
        await execAsync('timeout 12s flutter --version', {
          cwd: projectPath,
          timeout: 15_000,
          maxBuffer: 128 * 1024,
        });
        return { mode: 'native', commandPrefix: 'flutter', displayCommand: 'flutter', executable: 'flutter', prefixArgs: [] };
      } catch {
        // Fall through to the Ubuntu PRoot Flutter SDK.
      }
    } else {
      return { mode: 'native', commandPrefix: 'flutter', displayCommand: 'flutter', executable: 'flutter', prefixArgs: [] };
    }
  } catch {
    // No native Flutter command; try the configured Ubuntu PRoot SDK.
  }

  try {
    await execAsync(
      'proot-distro login ' + shellQuote(prootDistro) + ' -- ' + shellQuote(prootFlutter) + ' --version',
      { cwd: projectPath, timeout: 30_000, maxBuffer: 128 * 1024 },
    );
  } catch (error) {
    throw new Error(
      'No runnable Flutter SDK found. Native Termux Flutter is unavailable/broken and ' +
      prootDistro + ':' + prootFlutter + ' could not be executed: ' + commandErrorText(error),
    );
  }

  const inner = [
    'export ANDROID_HOME=/opt/android-sdk',
    'export ANDROID_SDK_ROOT=/opt/android-sdk',
    'if command -v java >/dev/null 2>&1; then export JAVA_HOME="$(dirname "$(dirname "$(readlink -f "$(command -v java)")")")"; fi',
    'cd ' + shellQuote(projectPath),
    shellQuote(prootFlutter) + ' "$@"',
  ].join('; ');

  return {
    mode: 'ubuntu-proot',
    commandPrefix: 'proot-distro login ' + shellQuote(prootDistro) + ' -- sh -lc ' + shellQuote(inner) + ' --',
    displayCommand: 'proot-distro login ' + prootDistro + ' -- ' + prootFlutter,
    executable: 'proot-distro',
    prefixArgs: ['login', prootDistro, '--', 'sh', '-lc', inner, '--'],
  };
}

export function flutterCommand(executor: FlutterExecutor, command: string | string[]): string {
  if (typeof command === 'string') {
    // These call sites use fixed, application-authored Flutter subcommands.
    if (executor.mode === 'native') return executor.commandPrefix + ' ' + command;
    return executor.commandPrefix + ' ' + command.split(' ').map(shellQuote).join(' ');
  }

  // Keep each argument distinct and quote it for both native-shell and PRoot
  // execution. In particular, generated filesystem paths must never be
  // concatenated into a shell command as raw user-influenced text.
  return executor.commandPrefix + ' ' + command.map(shellQuote).join(' ');
}

export async function executeBuildJob(
  projectPath: string,
  strategy: BuildStrategy,
  appName?: string,
): Promise<BuildJobResult> {
  const logs: string[] = [];
  let syncedAndroidProjectPath: string | undefined;

  if (strategy.strategyName === 'unknown') {
    return {
      success: false,
      logs: ['Error: Unknown build strategy.'],
      error: 'Invalid strategy'
    };
  }

  try {
    if (!fs.existsSync(projectPath)) {
      fs.mkdirSync(projectPath, { recursive: true });
    }

    logs.push(`Starting build execution for strategy: ${strategy.strategyName}`);

    // If Web Wrapper strategy, build web app first then inject Android template
    if (strategy.strategyName === 'web-wrapper') {
      logs.push('Building web application before Android wrapper...');

      const webProjectPath = findWebProjectRoot(projectPath);
      if (webProjectPath !== projectPath) {
        logs.push(`Nested web project detected: ${webProjectPath}`);
      }

      const webBuild = await buildWebProject(webProjectPath);
      logs.push(...webBuild.logs);

      if (!webBuild.success || !webBuild.outputDir) {
        const error = webBuild.error || 'Web build failed';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      logs.push('Injecting Android WebView Wrapper Template...');
      injectAndroidWrapper(
        projectPath,
        webBuild.outputDir,
        appName || 'GeneratedApp',
      );
      logs.push('Android WebView template successfully generated.');
    }

    if (strategy.strategyName === 'capacitor') {
      logs.push('Building Capacitor web assets before Android sync...');

      const webProjectPath = findWebProjectRoot(projectPath);
      if (webProjectPath !== projectPath) {
        logs.push(`Nested Capacitor project detected: ${webProjectPath}`);
      }

      const webBuild = await buildWebProject(webProjectPath);
      logs.push(...webBuild.logs);

      if (!webBuild.success || !webBuild.outputDir) {
        const error = webBuild.error || 'Capacitor web build failed';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      try {
        const syncResult = await syncCapacitorAndroid(webProjectPath);
        logs.push(...syncResult.logs);
        syncedAndroidProjectPath = syncResult.androidProjectPath;
        logs.push(`Capacitor Android project ready at ${syncedAndroidProjectPath}.`);
      } catch (syncError: any) {
        const error = `Capacitor Android sync failed: ${syncError.message}`;
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }
    }

    if (strategy.strategyName === 'react-native') {
      const packageJsonPath = path.join(projectPath, 'package.json');
      let packageJson: Record<string, unknown> = {};
      try {
        packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) as Record<string, unknown>;
      } catch (error: any) {
        const message = `React Native dependency setup failed: ${error.message}`;
        logs.push(`Error: ${message}`);
        return { success: false, logs, error: message };
      }

      const dependencies = {
        ...((packageJson.dependencies as Record<string, unknown> | undefined) ?? {}),
        ...((packageJson.devDependencies as Record<string, unknown> | undefined) ?? {}),
      };
      // app.json is also used by plain React Native projects and is not
      // sufficient evidence that Expo is installed. Only invoke Expo prebuild
      // when the project explicitly declares the Expo runtime dependency.
      const usesExpo = typeof dependencies.expo === 'string';

      const installPlan = nodeInstallCommand(projectPath);
      logs.push(
        `Installing React Native dependencies from ${installPlan.cwd}: ${installPlan.command}`,
      );
      try {
        const installResult = await execAsync(installPlan.command, {
          cwd: installPlan.cwd,
          timeout: BUILD_TIMEOUT_MS,
          env: process.env,
        });
        if (installResult.stdout) logs.push(`[Dependency stdout]: ${installResult.stdout.slice(-4000)}`);
        if (installResult.stderr) logs.push(`[Dependency stderr]: ${installResult.stderr.slice(-2000)}`);
      } catch (installError: any) {
        const message = `React Native dependency installation failed: ${commandErrorText(installError)}`;
        logs.push(`Error: ${message}`);
        return { success: false, logs, error: message };
      }

      if (!findAndroidProjectRoot(projectPath) && usesExpo) {
        logs.push('Expo Android project missing; running local Expo prebuild.');
        try {
          const prebuild = await execAsync('npx expo prebuild --platform android --no-install --non-interactive', {
            cwd: projectPath,
            timeout: BUILD_TIMEOUT_MS,
            env: process.env,
          });
          if (prebuild.stdout) logs.push(`[Expo prebuild stdout]: ${prebuild.stdout.slice(-4000)}`);
          if (prebuild.stderr) logs.push(`[Expo prebuild stderr]: ${prebuild.stderr.slice(-2000)}`);
        } catch (prebuildError: any) {
          const message = `Expo Android prebuild failed: ${commandErrorText(prebuildError)}`;
          logs.push(`Error: ${message}`);
          return { success: false, logs, error: message };
        }
      }

      if (!findAndroidProjectRoot(projectPath) && !usesExpo) {
        logs.push('Bare React Native Android platform missing; generating it with the version-pinned React Native Community CLI.');
        try {
          const generated = await generateReactNativeAndroidScaffold(
            projectPath,
            dependencies['react-native'],
          );
          logs.push(`Generated Android platform with React Native ${generated.reactNativeVersion} / Community CLI ${generated.cliVersion} at ${generated.androidPath}.`);
        } catch (scaffoldError: any) {
          const message = `Bare React Native Android scaffold generation failed: ${commandErrorText(scaffoldError)}`;
          logs.push(`Error: ${message}`);
          return { success: false, logs, error: message };
        }
      }

      if (!findAndroidProjectRoot(projectPath)) {
        const message = usesExpo
          ? 'Expo prebuild completed without producing an Android Gradle project.'
          : 'Bare React Native scaffold generation completed without producing a usable Android Gradle project.';
        logs.push(`Error: ${message}`);
        return { success: false, logs, error: message };
      }

      const reactNativeAndroidProject = findAndroidProjectRoot(projectPath);
      if (reactNativeAndroidProject) {
        ensureReactNativeHermesCommand(projectPath, reactNativeAndroidProject, logs);
        ensureReactNativeTermuxCmakeTooling(projectPath, reactNativeAndroidProject, logs);
        const reactNativeMirrorUpdated = ensureMavenCentralMirror(reactNativeAndroidProject);
        logs.push(`React Native Gradle mirror setup: ${reactNativeMirrorUpdated ? 'inserted trusted mirror' : 'already present or no repository block changed'}.`);
      }
      if (reactNativeAndroidProject && !fs.existsSync(path.join(reactNativeAndroidProject, 'gradlew'))) {
        const reactNativePluginRoot = path.join(projectPath, 'node_modules', '@react-native', 'gradle-plugin');
        const pluginWrapper = path.join(reactNativePluginRoot, 'gradlew');
        const pluginWrapperDir = path.join(reactNativePluginRoot, 'gradle');
        if (fs.existsSync(pluginWrapper) && fs.existsSync(pluginWrapperDir)) {
          fs.copyFileSync(pluginWrapper, path.join(reactNativeAndroidProject, 'gradlew'));
          fs.cpSync(pluginWrapperDir, path.join(reactNativeAndroidProject, 'gradle'), { recursive: true, force: true });
          fs.chmodSync(path.join(reactNativeAndroidProject, 'gradlew'), 0o755);
          logs.push('Using the React Native Gradle plugin wrapper for a compatible Gradle toolchain.');
        }
      }
      logs.push('React Native project dependencies are ready for the Android Gradle build.');
    }

    // Flutter projects must be built through the Flutter CLI so Flutter owns
    // Android project configuration, plugin resolution, and the Gradle invocation.
    // Do not route Flutter through the generic Gradle strategy.
    if (strategy.strategyName === 'flutter') {
      const flutterAndroidPath = path.join(projectPath, 'android');

      let flutterExecutor: FlutterExecutor;
      try {
        flutterExecutor = await resolveFlutterExecutor(projectPath);
      } catch (resolveErr: any) {
        const error = resolveErr.message || 'Flutter SDK could not be resolved.';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      if (flutterExecutor.mode === 'ubuntu-proot') {
        logs.push('Native Termux Flutter is not runnable; using Ubuntu PRoot Flutter SDK.');
        logs.push('Flutter PRoot SDK: /opt/flutter/bin/flutter');
        logs.push('Flutter Android SDK: /opt/android-sdk');
      } else {
        logs.push('Using the native Flutter SDK.');
      }

      try {
        if (!fs.existsSync(flutterAndroidPath)) {
          logs.push(
            'Flutter Android platform missing; generating it with flutter create --platforms=android.',
          );
          await regenerateFlutterAndroidPlatform(projectPath, logs, flutterExecutor);
        } else if (!isFlutterAndroidProjectCompatible(flutterAndroidPath)) {
          logs.push(
            'Existing Flutter Android platform is unsupported by the installed Flutter SDK.',
          );
          await regenerateFlutterAndroidPlatform(projectPath, logs, flutterExecutor);
        } else {
          logs.push('Existing Flutter Android platform is Flutter-compatible.');
        }
      } catch (flutterCreateErr: any) {
        const error = 'Flutter Android platform generation/recovery failed: ' + flutterCreateErr.message;
        logs.push('Error: ' + error);
        return { success: false, logs, error };
      }

      if (!fs.existsSync(path.join(projectPath, 'android', 'app'))) {
        const error = 'Flutter Android platform is not available after compatibility recovery: android/app is missing.';
        logs.push('Error: ' + error);
        return { success: false, logs, error };
      }
      const flutterAndroidProjectPath = path.join(projectPath, 'android');
      const flutterMirrorUpdated = ensureMavenCentralMirror(flutterAndroidProjectPath);
      logs.push(`Flutter Gradle mirror setup: ${flutterMirrorUpdated ? 'inserted trusted mirror' : 'already present or no repository block changed'}.`);
      const sdkPath = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
      const localPropertiesPath = path.join(flutterAndroidProjectPath, 'local.properties');

      if (sdkPath) {
        fs.writeFileSync(localPropertiesPath, `sdk.dir=${sdkPath}\n`);
        logs.push('Generated local.properties from ANDROID_HOME.');
      }

      if (ensureAapt2Override(flutterAndroidProjectPath)) {
        logs.push(
          `Using AAPT2 override: ${process.env.AAPT2_PATH || '/data/data/com.termux/files/usr/bin/aapt2'}`,
        );
      }

      const flutterEnvironment = getGradleEnvironment(flutterAndroidProjectPath);
      logs.push(`Flutter Android build environment: JAVA_HOME=${flutterEnvironment.JAVA_HOME || 'default'}`);

      const flutterPubGetCommand = flutterCommand(flutterExecutor, 'pub get');
      const flutterBuildCommand = flutterCommand(flutterExecutor, 'build apk --debug');
      logs.push(`Executing Flutter command: ${flutterExecutor.displayCommand} pub get && ${flutterExecutor.displayCommand} build apk --debug`);

      try {
        const { stdout, stderr } = await execAsync(flutterPubGetCommand + ' && ' + flutterBuildCommand, {
          cwd: projectPath,
          timeout: BUILD_TIMEOUT_MS,
          env: flutterEnvironment,
        });
        if (stdout) logs.push(`[Flutter Output]: ${stdout.slice(-4000)}`);
        if (stderr) logs.push(`[Flutter Stderr]: ${stderr.slice(-2000)}`);
      } catch (flutterErr: any) {
        const stdout = flutterErr.stdout ? String(flutterErr.stdout).slice(-4000) : '';
        const stderr = flutterErr.stderr ? String(flutterErr.stderr).slice(-4000) : '';
        logs.push(`[Flutter Failure]: ${flutterErr.message}`);
        if (stdout) logs.push(`[Flutter Output]: ${stdout}`);
        if (stderr) logs.push(`[Flutter Stderr]: ${stderr}`);
        return {
          success: false,
          logs,
          error: `Flutter APK build failed: ${flutterErr.message}`,
        };
      }

      const flutterApks = findApks(path.join(projectPath, 'build', 'app', 'outputs', 'flutter-apk'));
      if (!flutterApks.length) {
        const error = 'Flutter completed without errors but no APK was found in build/app/outputs/flutter-apk/.';
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }

      const apkPath = flutterApks.find(p => p.endsWith('app-debug.apk')) ?? flutterApks.find(p => p.includes('debug')) ?? flutterApks[0];

      let validated: { size: number; sha256: string };
      try {
        validated = await assertRealApk(apkPath);
      } catch (validationErr: any) {
        logs.push(`Error: ${validationErr.message}`);
        return { success: false, logs, error: validationErr.message };
      }

      logs.push(
        `Build finished. Verified real Flutter APK at ${apkPath} (${validated.size} bytes, SHA-256 ${validated.sha256}).`,
      );

      return {
        success: true,
        logs,
        outputPath: apkPath,
      };
    }
    const androidProjectPath =
      syncedAndroidProjectPath && fs.existsSync(path.join(syncedAndroidProjectPath, 'app'))
        ? syncedAndroidProjectPath
        : findAndroidProjectRoot(projectPath);
    if (!androidProjectPath) {
      const error =
        'No Android Gradle project with an app/ module was found.';
      logs.push(`Error: ${error}`);
      return { success: false, logs, error };
    }

    // A real native Android build requires an app/ module to exist.
    // If it doesn't, there is nothing to build — fail honestly instead
    // of pretending a build happened.
    const appDir = path.join(androidProjectPath, 'app');
    if (!fs.existsSync(appDir)) {
      const error = 'No Android app module (app/) found — cannot run a Gradle build.';
      logs.push(`Error: ${error}`);
      return { success: false, logs, error };
    }

    const androidMirrorUpdated = ensureMavenCentralMirror(androidProjectPath);
    logs.push(`Android Gradle mirror setup: ${androidMirrorUpdated ? 'inserted trusted mirror' : 'already present or no repository block changed'}.`);

    const sdkPath = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
    const localPropertiesPath = path.join(
      androidProjectPath,
      'local.properties',
    );
    if (sdkPath && !fs.existsSync(localPropertiesPath)) {
      fs.writeFileSync(localPropertiesPath, `sdk.dir=${sdkPath}\n`);
      logs.push('Generated local.properties from ANDROID_HOME.');
    }

    if (ensureAapt2Override(androidProjectPath)) {
      logs.push(
        `Using AAPT2 override: ${process.env.AAPT2_PATH || '/data/data/com.termux/files/usr/bin/aapt2'}`,
      );
    } else {
      logs.push(
        'AAPT2 override not applied because the configured AAPT2 binary was not found.',
      );
    }

    if (ensureReferencedDebugKeystore(androidProjectPath)) {
      logs.push(
        'Referenced debug.keystore was made available at the Gradle project root.',
      );
    }

    const gradlewPath = path.join(androidProjectPath, 'gradlew');
    let gradleCommand = 'gradle';

    if (fs.existsSync(gradlewPath)) {
      try {
        fs.chmodSync(gradlewPath, 0o755);
      } catch {
        // Non-fatal: chmod can fail on some filesystems; bash below can still
        // execute a readable wrapper script.
      }
      gradleCommand = 'bash ./gradlew';
      logs.push('Using the project Gradle Wrapper.');
    } else {
      // Do not generate a wrapper with a hard-coded version. Android projects
      // may require a newer Gradle than the builder template, especially when
      // they use a newer Android Gradle Plugin. The installed Gradle version
      // is the user's explicit build environment and is used as-is.
      logs.push(
        'gradlew not found — using the installed Gradle version without generating a wrapper.',
      );
      try {
        const { stdout } = await execAsync('gradle --version', {
          cwd: androidProjectPath,
          timeout: 30_000,
          maxBuffer: 256 * 1024,
        });
        const versionLine = stdout
          .split(/\r?\n/)
          .find((line) => line.trim().startsWith('Gradle '));
        logs.push(`Installed Gradle detected: ${versionLine?.trim() || 'unknown version'}`);
      } catch (gradleErr: any) {
        const error = `No project Gradle Wrapper and installed Gradle is unavailable: ${gradleErr.message}`;
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }
    }

    const command = `${gradleCommand} assembleDebug --no-daemon --stacktrace`;
    logs.push(`Executing Gradle command: ${command}`);
    const gradleEnvironment =
      strategy.strategyName === 'react-native' || gradleCommand === 'bash ./gradlew'
        ? getGradleEnvironment(androidProjectPath)
        : process.env;
    if (gradleEnvironment.JAVA_HOME !== process.env.JAVA_HOME) {
      logs.push(`Using Gradle Java runtime: ${gradleEnvironment.JAVA_HOME}`);
    }
    try {
      const { stdout, stderr } = await execAsync(command, {
        cwd: androidProjectPath,
        timeout: BUILD_TIMEOUT_MS,
        env: gradleEnvironment,
      });
      if (stdout) logs.push(`[Gradle Output]: ${stdout.slice(-2000)}`);
      if (stderr) logs.push(`[Gradle Stderr]: ${stderr.slice(-1000)}`);
    } catch (cmdErr: any) {
      const stdout = cmdErr.stdout ? String(cmdErr.stdout).slice(-2000) : '';
      const stderr = cmdErr.stderr ? String(cmdErr.stderr).slice(-2000) : '';
      logs.push(`[Gradle Failure]: ${cmdErr.message}`);
      if (stdout) logs.push(`[Gradle Output]: ${stdout}`);
      if (stderr) logs.push(`[Gradle Stderr]: ${stderr}`);

      // A project Gradle wrapper may be present but unusable because its
      // distribution is not cached or cannot be downloaded on Termux.
      // Preserve wrapper-first behavior, but recover with the installed
      // Gradle only for an identifiable wrapper bootstrap/network failure.
      if (
        !isGradleWrapperBootstrapFailure(cmdErr) &&
        !isGradleJavaCompatibilityFailure(cmdErr)
      ) {
        return {
          success: false,
          logs,
          error: `Gradle build failed: ${cmdErr.message}`,
        };
      }

      logs.push(
        'Gradle Wrapper bootstrap failed; checking the installed Gradle fallback.',
      );

      try {
        const { stdout: versionOutput } = await execAsync('gradle --version', {
          cwd: androidProjectPath,
          timeout: 30_000,
          maxBuffer: 256 * 1024,
        });
        const versionLine = versionOutput
          .split(/\r?\n/)
          .find((line) => line.trim().startsWith('Gradle '));
        logs.push(
          `Installed Gradle fallback available: ${versionLine?.trim() || 'unknown version'}`,
        );

        const fallbackCommand = 'gradle assembleDebug --no-daemon --stacktrace';
        logs.push(`Executing fallback Gradle command: ${fallbackCommand}`);
        const fallbackResult = await execAsync(fallbackCommand, {
          cwd: androidProjectPath,
          timeout: BUILD_TIMEOUT_MS,
        });
        if (fallbackResult.stdout) {
          logs.push(`[Fallback Gradle Output]: ${String(fallbackResult.stdout).slice(-2000)}`);
        }
        if (fallbackResult.stderr) {
          logs.push(`[Fallback Gradle Stderr]: ${String(fallbackResult.stderr).slice(-1000)}`);
        }
        logs.push('Installed Gradle fallback completed successfully.');
      } catch (fallbackErr: any) {
        const fallbackStdout = fallbackErr.stdout
          ? String(fallbackErr.stdout).slice(-2000)
          : '';
        const fallbackStderr = fallbackErr.stderr
          ? String(fallbackErr.stderr).slice(-2000)
          : '';
        logs.push(`[Fallback Gradle Failure]: ${fallbackErr.message}`);
        if (fallbackStdout) logs.push(`[Fallback Gradle Output]: ${fallbackStdout}`);
        if (fallbackStderr) logs.push(`[Fallback Gradle Stderr]: ${fallbackStderr}`);
        return {
          success: false,
          logs,
          error: `Gradle wrapper and installed Gradle fallback failed: ${fallbackErr.message}`,
        };
      }
    }

    // Locate the actual APK produced by Gradle. Do not assume a filename —
    // search the real output tree.
    const apks = findApks(path.join(androidProjectPath, 'app/build/outputs/apk'));
    if (!apks.length) {
      const error = 'Gradle finished without errors but no APK was found in app/build/outputs/apk/. The build did not actually produce an artifact.';
      logs.push(`Error: ${error}`);
      return { success: false, logs, error };
    }

    // Prefer a debug APK if multiple were produced (e.g. flavors).
    const apkPath = apks.find(p => p.includes('debug')) ?? apks[0];

    let validated: { size: number; sha256: string };
    try {
      validated = await assertRealApk(apkPath);
    } catch (validationErr: any) {
      logs.push(`Error: ${validationErr.message}`);
      return { success: false, logs, error: validationErr.message };
    }

    if (strategy.strategyName === 'react-native') {
      const propertiesPath = path.join(androidProjectPath, 'gradle.properties');
      const properties = fs.existsSync(propertiesPath)
        ? fs.readFileSync(propertiesPath, 'utf8')
        : '';
      const hermesEnabled = /^hermesEnabled\s*=\s*true\s*$/im.test(properties);

      try {
        const nativeLibraries = await validateReactNativeApkNativeRuntime(
          apkPath,
          hermesEnabled,
        );
        logs.push(
          `React Native native runtime artifact check passed: ${nativeLibraries.join(', ')} (arm64-v8a).`,
        );
      } catch (runtimeArtifactError: any) {
        const error = runtimeArtifactError.message || String(runtimeArtifactError);
        logs.push(`Error: ${error}`);
        return { success: false, logs, error };
      }
    }

    logs.push(
      `Build finished. Verified real APK at ${apkPath} (${validated.size} bytes, SHA-256 ${validated.sha256}).`
    );

    return {
      success: true,
      logs,
      outputPath: apkPath
    };
  } catch (err: any) {
    logs.push(`Fatal build failure: ${err.message}`);
    return {
      success: false,
      logs,
      error: err.message
    };
  }
}
