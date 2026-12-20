#!/usr/bin/env node
/**
 * Read-only Linux sandbox capability audit.
 *
 * This is diagnostic evidence only. It never authorizes production builds.
 * A successful namespace probe does not prove filesystem, cgroup, network,
 * disk quota, or process-lifecycle enforcement.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function hasDefaultRoute(routeTableText) {
  return routeTableText.split('\n').slice(1).some((line) => {
    const columns = line.trim().split(/\s+/);
    return columns.length > 1 && columns[1] === '00000000';
  });
}

export function commandProbe(command, args, timeout = 5000) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    timeout,
    env: { PATH: process.env.PATH || '/usr/bin:/bin' },
  });
  return {
    available: result.status === 0,
    status: result.status,
    error: result.error?.code || result.error?.message || null,
    stdout: (result.stdout || '').trim().slice(0, 1000),
    stderr: (result.stderr || '').trim().slice(0, 1000),
  };
}

function readText(file) {
  try { return fs.readFileSync(file, 'utf8').trim(); } catch { return ''; }
}

function rootMount() {
  const lines = readText('/proc/self/mountinfo').split('\n');
  let selected = null;
  for (const line of lines) {
    const split = line.indexOf(' - ');
    if (split < 0) continue;
    const left = line.slice(0, split).split(' ');
    const right = line.slice(split + 3).split(' ');
    const mountPoint = left[4]?.replace(/\\040/g, ' ');
    if (!mountPoint || !('/'.startsWith(mountPoint) || mountPoint === '/')) continue;
    if (!selected || mountPoint.length > selected.mountPoint.length) {
      selected = { mountPoint, fsType: right[0] || 'unknown', superOptions: right.slice(2).join(',') };
    }
  }
  return selected || { mountPoint: '/', fsType: 'unknown', superOptions: '' };
}

export function collectSandboxCapabilityReport() {
  const linux = process.platform === 'linux';
  const cgroupRoot = '/sys/fs/cgroup';
  const controllers = readText(path.join(cgroupRoot, 'cgroup.controllers')).split(/\s+/).filter(Boolean);
  const subtreeControl = readText(path.join(cgroupRoot, 'cgroup.subtree_control')).split(/\s+/).filter(Boolean);
  let cgroupWritable = false;
  try { fs.accessSync(cgroupRoot, fs.constants.W_OK); cgroupWritable = true; } catch {}
  const requiredControllers = ['cpu', 'memory', 'pids'];
  const cgroupDelegationCandidate = linux &&
    fs.existsSync(path.join(cgroupRoot, 'cgroup.controllers')) &&
    cgroupWritable &&
    requiredControllers.every((item) => controllers.includes(item)) &&
    requiredControllers.every((item) => subtreeControl.includes(item) || subtreeControl.includes('+' + item));
  let cgroupDelegated = false;
  let cgroupLimitWriteReadback = false;
  let cgroupKillInProbe = false;
  if (cgroupDelegationCandidate) {
    let probeDir = null;
    try {
      probeDir = fs.mkdtempSync(path.join(cgroupRoot, 'rz-sandbox-probe-'));
      const limits = [
        ['cpu.max', '10000 100000'],
        ['memory.max', '16777216'],
        ['pids.max', '16'],
      ];
      for (const [file, value] of limits) {
        fs.writeFileSync(path.join(probeDir, file), value);
        const actual = readText(path.join(probeDir, file));
        if (actual !== value) throw new Error(file + ' readback mismatch: ' + actual);
      }
      cgroupLimitWriteReadback = true;
      cgroupKillInProbe = fs.existsSync(path.join(probeDir, 'cgroup.kill'));
      cgroupDelegated = cgroupKillInProbe;
    } catch {
      cgroupDelegated = false;
    } finally {
      if (probeDir) {
        try { fs.rmdirSync(probeDir); } catch {}
      }
    }
  }
  const mount = rootMount();
  const quotaMountOption = /(^|,)(prjquota|pquota)(,|$)/.test(mount.superOptions);
  const hardDiskQuotaCandidate = linux &&
    ['ext4', 'xfs'].includes(mount.fsType) &&
    quotaMountOption;
  const namespace = linux
    ? commandProbe('unshare', ['--user', '--map-root-user', '--mount', '--pid', '--fork', '--net', 'true'])
    : { available: false, status: null, error: 'non-linux', stdout: '', stderr: '' };
  const netnsDefaultDeny = linux
    ? commandProbe('unshare', ['--net', '--', 'sh', '-c', '! awk \'NR > 1 && $2 == "00000000" { found=1 } END { exit found ? 0 : 1 }\' /proc/net/route'])
    : { available: false, status: null, error: 'non-linux', stdout: '', stderr: '' };
  // GitHub-hosted runners commonly expose passwordless sudo. Probe that
  // boundary separately: an unprivileged namespace failure must not be
  // mistaken for proof that the runner's privileged helper path is unusable.
  const privilegedNamespaces = linux
    ? commandProbe('sudo', ['-n', 'unshare', '--user', '--map-root-user', '--mount', '--pid', '--fork', '--net', 'true'])
    : { available: false, status: null, error: 'non-linux', stdout: '', stderr: '' };
  const privilegedNetnsDefaultDeny = linux
    ? commandProbe('sudo', ['-n', 'unshare', '--user', '--map-root-user', '--net', '--', 'sh', '-c', '! awk \'NR > 1 && $2 == "00000000" { found=1 } END { exit found ? 0 : 1 }\' /proc/net/route'])
    : { available: false, status: null, error: 'non-linux', stdout: '', stderr: '' };
  const privilegedCgroupWrite = linux
    ? commandProbe('sudo', ['-n', 'sh', '-c', 'test -w /sys/fs/cgroup'])
    : { available: false, status: null, error: 'non-linux', stdout: '', stderr: '' };
  // A permission check is insufficient: create a real child cgroup, write/read
  // all three controller limits, and verify cgroup.kill before cleanup.
  const privilegedCgroupLimitEnforcement = linux
    ? commandProbe('sudo', ['-n', 'sh', '-c', 'set -eu; d=/sys/fs/cgroup/rz-sandbox-probe-$(date +%s%N); mkdir "$d"; trap \'rmdir "$d" 2>/dev/null || true\' EXIT; printf "10000 100000" > "$d/cpu.max"; printf "16777216" > "$d/memory.max"; printf "16" > "$d/pids.max"; test "$(cat "$d/cpu.max")" = "10000 100000"; test "$(cat "$d/memory.max")" = "16777216"; test "$(cat "$d/pids.max")" = "16"; test -e "$d/cgroup.kill"'])
    : { available: false, status: null, error: 'non-linux', stdout: '', stderr: '' };
  // Test a real bounded filesystem in a private mount namespace. This is
  // diagnostic only; tmpfs is RAM-backed and is acceptable as a build quota
  // only when paired with a hard cgroup memory limit.
  const boundedTmpfsQuota = linux
    ? commandProbe('sudo', ['-n', 'unshare', '--mount', '--fork', 'sh', '-c', "set -eu; d=$(mktemp -d); mount -t tmpfs -o size=1m,nr_inodes=16 tmpfs \"$d\"; trap 'umount \"$d\"; rmdir \"$d\"' EXIT; if dd if=/dev/zero of=\"$d/bytes\" bs=1M count=2 status=none 2>/dev/null; then exit 21; fi; i=0; while [ \"$i\" -lt 40 ]; do touch \"$d/i$i\" 2>/dev/null || break; i=$((i+1)); done; [ \"$i\" -lt 40 ]"])
    : { available: false, status: null, error: 'non-linux', stdout: '', stderr: '' };
  // A bounded loopback ext4 image is a persistent-storage quota candidate:
  // the backing image caps bytes and mkfs -N caps inode capacity. This is a
  // real mount/write exhaustion probe, unlike directory-size polling.
  const boundedLoopbackFilesystemQuota = linux
    ? commandProbe('sudo', ['-n', 'unshare', '--mount', '--fork', 'sh', '-c', 'set -eu; mount --make-rprivate /; d=$(mktemp -d); img="$d/build-quota.img"; m="$d/mnt"; mkdir "$m"; trap \'umount "$m" 2>/dev/null || true; rm -rf "$d"\' EXIT; truncate -s 64M "$img"; mkfs.ext4 -F -q -N 128 "$img"; mount -o loop "$img" "$m"; i=0; while [ "$i" -lt 512 ]; do if ! touch "$m/inode-$i" 2>/dev/null; then break; fi; i=$((i+1)); done; test "$i" -lt 512; rm -f "$m"/inode-*; if dd if=/dev/zero of="$m/bytes" bs=1M count=96 status=none 2>/dev/null; then exit 32; fi'])
    : { available: false, status: null, error: 'non-linux', stdout: '', stderr: '' };
  const supervisorPath = '/usr/local/libexec/rz-sandbox-supervisor';
  const supervisorInstalled = fs.existsSync(supervisorPath) && (() => {
    try { fs.accessSync(supervisorPath, fs.constants.X_OK); return true; } catch { return false; }
  })();
  const cgroupKill = privilegedCgroupLimitEnforcement.available;
  const controls = {
    linuxKernel: linux,
    userMountPidNetworkNamespaces: namespace.available,
    networkNamespaceHasNoDefaultRoute: netnsDefaultDeny.available,
    cgroupV2ControllersPresent: requiredControllers.every((item) => controllers.includes(item)),
    delegatedWritableCgroupV2: cgroupDelegated,
    cgroupLimitWriteReadback,
    privilegedNamespaceCreation: privilegedNamespaces.available,
    privilegedNetworkNamespaceHasNoDefaultRoute: privilegedNetnsDefaultDeny.available,
    privilegedCgroupRootWritable: privilegedCgroupWrite.available,
    privilegedCgroupCpuMemoryPidLimitsEnforced: privilegedCgroupLimitEnforcement.available,
    boundedTmpfsByteAndInodeQuota: boundedTmpfsQuota.available,
    boundedLoopbackFilesystemByteAndInodeQuota: boundedLoopbackFilesystemQuota.available,
    cgroupKillAvailable: cgroupKill,
    hardDiskQuotaMountCandidate: hardDiskQuotaCandidate,
    trustedSupervisorInstalled: supervisorInstalled,
  };
  return {
    generatedAt: new Date().toISOString(),
    host: { platform: process.platform, release: os.release(), architecture: os.arch() },
    cgroup: { root: cgroupRoot, controllers, subtreeControl, writable: cgroupWritable, delegationCandidate: cgroupDelegationCandidate },
    rootFilesystem: mount,
    probes: { namespaces: namespace, networkNamespace: netnsDefaultDeny, privilegedNamespaces, privilegedNetworkNamespace: privilegedNetnsDefaultDeny, privilegedCgroupWrite, privilegedCgroupLimitEnforcement, boundedTmpfsQuota, boundedLoopbackFilesystemQuota },
    controls,
    productionReady: false,
    productionReadyReason: 'Diagnostic probes are not a supervisor. Production admission remains fail-closed until a trusted executor enforces every required control and adversarial tests pass.',
  };
}

function main() {
  const report = collectSandboxCapabilityReport();
  const outputArg = process.argv.indexOf('--output');
  if (outputArg >= 0 && process.argv[outputArg + 1]) {
    fs.writeFileSync(path.resolve(process.argv[outputArg + 1]), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
  }
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
