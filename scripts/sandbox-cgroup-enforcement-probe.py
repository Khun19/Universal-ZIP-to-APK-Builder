#!/usr/bin/env python3
"""Behavioral cgroup v2 enforcement probe. Requires root; diagnostic only."""
import json
import os
import pathlib
import subprocess
import sys
import tempfile
import time

ROOT = pathlib.Path("/sys/fs/cgroup")
if os.geteuid() != 0:
    print(json.dumps({"error": "root privileges required"}))
    raise SystemExit(2)

required = {"cpu", "memory", "pids"}
controllers = set((ROOT / "cgroup.controllers").read_text().split())
if not required.issubset(controllers):
    print(json.dumps({"error": "required cgroup controllers unavailable", "controllers": sorted(controllers)}))
    raise SystemExit(2)

cg = ROOT / f"rz-enforcement-probe-{os.getpid()}-{time.time_ns()}"
cg.mkdir()
report = {"cpuThrottling": False, "memoryOomEnforcement": False, "pidLimitEnforcement": False, "processTreeKill": False}

def write(name, value):
    (cg / name).write_text(str(value))

def read_kv(name):
    result = {}
    for line in (cg / name).read_text().splitlines():
        key, value = line.split()
        result[key] = int(value)
    return result

def launch(code, timeout=10):
    ready_dir = pathlib.Path(tempfile.mkdtemp(prefix="rz-cgroup-ready-"))
    ready = ready_dir / "go"
    proc = subprocess.Popen([sys.executable, "-c", code, str(ready)], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    try:
        write("cgroup.procs", proc.pid)
        ready.touch()
        return proc, ready
    except Exception:
        proc.kill()
        proc.wait()
        ready.unlink(missing_ok=True)
        ready_dir.rmdir()
        raise

try:
    write("cpu.max", "10000 100000")
    write("memory.max", 134217728)
    write("pids.max", 16)
    before = read_kv("cpu.stat").get("nr_throttled", 0)
    cpu_code = """
import pathlib,sys,time
ready=pathlib.Path(sys.argv[1])
while not ready.exists(): time.sleep(.005)
end=time.monotonic()+1.25
n=0
while time.monotonic()<end: n+=1
"""
    p, ready = launch(cpu_code)
    try:
        p.wait(timeout=8)
    finally:
        ready.unlink(missing_ok=True)
        ready.parent.rmdir()
    after = read_kv("cpu.stat").get("nr_throttled", 0)
    report["cpuThrottling"] = after > before

    write("memory.max", 33554432)
    if (cg / "memory.swap.max").exists():
        write("memory.swap.max", 0)
    before_oom = read_kv("memory.events").get("oom_kill", 0)
    memory_code = """
import pathlib,sys,time
ready=pathlib.Path(sys.argv[1])
while not ready.exists(): time.sleep(.005)
blob=bytearray(256*1024*1024)
time.sleep(.2)
"""
    p, ready = launch(memory_code)
    try:
        p.wait(timeout=8)
    except subprocess.TimeoutExpired:
        write("cgroup.kill", 1)
        p.wait(timeout=3)
    finally:
        ready.unlink(missing_ok=True)
        ready.parent.rmdir()
    after_oom = read_kv("memory.events").get("oom_kill", 0)
    report["memoryOomEnforcement"] = after_oom > before_oom

    write("memory.max", 134217728)
    write("pids.max", 1)
    pid_code = """
import errno,os,pathlib,sys,time
ready=pathlib.Path(sys.argv[1])
while not ready.exists(): time.sleep(.005)
try:
    os.fork()
except OSError as e:
    raise SystemExit(0 if e.errno == errno.EAGAIN else 3)
else:
    os.wait()
    raise SystemExit(4)
"""
    p, ready = launch(pid_code)
    try:
        report["pidLimitEnforcement"] = p.wait(timeout=5) == 0
    finally:
        ready.unlink(missing_ok=True)
        ready.parent.rmdir()

    write("pids.max", 16)
    tree_code = """
import os,pathlib,sys,time
ready=pathlib.Path(sys.argv[1])
while not ready.exists(): time.sleep(.005)
pid=os.fork()
if pid == 0:
    time.sleep(30)
else:
    time.sleep(30)
"""
    p, ready = launch(tree_code)
    try:
        time.sleep(.15)
        write("cgroup.kill", 1)
        try:
            p.wait(timeout=3)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()
        deadline = time.monotonic() + 2
        while time.monotonic() < deadline:
            if read_kv("cgroup.events").get("populated", 1) == 0:
                break
            time.sleep(.02)
        events = read_kv("cgroup.events")
        report["processTreeKill"] = events.get("populated", 1) == 0
    finally:
        ready.unlink(missing_ok=True)
        ready.parent.rmdir()

    print(json.dumps(report, sort_keys=True))
    if not all(report.values()):
        raise SystemExit(1)
finally:
    try:
        if (cg / "cgroup.kill").exists():
            write("cgroup.kill", 1)
        deadline = time.monotonic() + 2
        while time.monotonic() < deadline:
            try:
                if read_kv("cgroup.events").get("populated", 0) == 0:
                    break
            except Exception:
                break
            time.sleep(.02)
        cg.rmdir()
    except Exception as exc:
        print(json.dumps({"cleanupError": str(exc)}), file=sys.stderr)
        raise
