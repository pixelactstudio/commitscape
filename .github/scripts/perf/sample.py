import json
import os
import re
import sys
import time

TICK = os.sysconf("SC_CLK_TCK")
NAMES = [
    ("engine service", re.compile(r"commitscape-engine")),
    ("builder (node)", re.compile(r"builder\.mjs")),
    ("site (node)", re.compile(r"\.output/server/index\.mjs")),
    ("s3 stand-in", re.compile(r"s3mock|adobe|/cnb/|java")),
    ("browser", re.compile(r"chrom|headless_shell")),
]


def group_of(argv):
    text = " ".join(argv)
    if argv[0].startswith("postgres"):
        return "postgres"
    base = os.path.basename(argv[0])
    if base == "commitscape":
        return f"commitscape {argv[1] if len(argv) > 1 else ''}"
    if base == "git" or base.startswith("git-"):
        return f"git {next((x for x in argv[1:] if not x.startswith('-') and '=' not in x), '')}"
    return next((name for name, found in NAMES if found.search(text)), None)


def read(path):
    with open(path) as f:
        return f.read()


known, spent = {}, {}
with open(sys.argv[1], "w", buffering=1) as out:
    while True:
        started = time.time()
        groups = {}
        for pid in filter(str.isdigit, os.listdir("/proc")):
            try:
                stat = read(f"/proc/{pid}/stat").rsplit(")", 1)[1].split()
                key = (pid, stat[19])
                if key not in known or time.time() - known[key][1] < 1:
                    argv = [x for x in read(f"/proc/{pid}/cmdline").split("\0") if x]
                    known[key] = (group_of(argv) if argv else None, known.get(key, (None, time.time()))[1])
                group = known[key][0]
                if not group:
                    continue
                cpu = (int(stat[11]) + int(stat[12])) / TICK
                memory = int(re.search(r"Pss:\s+(\d+)", read(f"/proc/{pid}/smaps_rollup"))[1]) / 1024
            except (FileNotFoundError, ProcessLookupError, TypeError, PermissionError):
                continue
            g = groups.setdefault(group, [0.0, 0.0])
            g[0] += memory
            g[1] += max(0.0, cpu - spent.get(key, 0.0))
            spent[key] = cpu
        load = os.getloadavg()[0]
        free = int(re.search(r"MemAvailable:\s+(\d+)", read("/proc/meminfo"))[1]) / 1024
        out.write(json.dumps({"t": started, "load": load, "free_mb": round(free), "groups": {k: [round(v[0], 1), round(v[1], 3)] for k, v in groups.items()}}) + "\n")
        time.sleep(max(0.05, 0.25 - (time.time() - started)))
