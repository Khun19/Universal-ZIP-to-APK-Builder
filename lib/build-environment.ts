import * as fs from 'fs';
import * as path from 'path';

const UNTRUSTED_BUILD_ENV_KEYS = [
  'PATH', 'JAVA_HOME', 'ANDROID_HOME', 'ANDROID_SDK_ROOT',
  'ANDROID_NDK_HOME', 'NDK_HOME', 'CMAKE_HOME', 'FLUTTER_ROOT',
  'AAPT2_PATH', 'LANG', 'LC_ALL', 'TERM', 'BUILD_TIMEOUT_MS',
] as const;

/**
 * Construct a minimal environment for commands that process uploaded source.
 * Credentials, CI/GitHub tokens, cloud credentials, proxy credentials and
 * arbitrary host variables are deliberately not inherited.
 *
 * This is secret minimization only; it is NOT an OS process/container sandbox.
 */
export function createUntrustedBuildEnvironment(
  sourceEnv: NodeJS.ProcessEnv,
  projectPath: string,
  overrides: NodeJS.ProcessEnv = {},
): NodeJS.ProcessEnv {
  const runtimeRoot = path.join(path.resolve(projectPath), '.rz-build-runtime');
  const directories = {
    root: runtimeRoot,
    home: path.join(runtimeRoot, 'home'),
    tmp: path.join(runtimeRoot, 'tmp'),
    gradle: path.join(runtimeRoot, 'gradle'),
    android: path.join(runtimeRoot, 'android'),
    npm: path.join(runtimeRoot, 'npm'),
    pub: path.join(runtimeRoot, 'pub'),
  };

  for (const directory of Object.values(directories)) {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const stat = fs.lstatSync(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      throw new Error(`Unsafe build runtime directory (must be a real directory): ${directory}`);
    }
    try { fs.chmodSync(directory, 0o700); } catch { /* platform may not support chmod */ }
  }

  const environment: NodeJS.ProcessEnv = {};
  for (const key of UNTRUSTED_BUILD_ENV_KEYS) {
    const value = sourceEnv[key];
    if (value !== undefined) environment[key] = value;
  }

  Object.assign(environment, {
    HOME: directories.home,
    USERPROFILE: directories.home,
    TMPDIR: directories.tmp,
    TMP: directories.tmp,
    TEMP: directories.tmp,
    GRADLE_USER_HOME: directories.gradle,
    ANDROID_USER_HOME: directories.android,
    npm_config_cache: directories.npm,
    PUB_CACHE: directories.pub,
    CI: 'true',
  }, overrides);

  // Never permit callers to reintroduce credential-like variables via overrides.
  for (const key of Object.keys(environment)) {
    if (/(TOKEN|SECRET|PASSWORD|CREDENTIAL|PRIVATE_KEY|ACCESS_KEY|AUTH)/i.test(key)) {
      delete environment[key];
    }
  }
  return environment;
}
