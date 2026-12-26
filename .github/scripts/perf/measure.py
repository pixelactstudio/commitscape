import gzip
import hashlib
import json
import os
import re
import subprocess
import tempfile
import threading
import time

FORMAT = "%e %U %S %M %I %O %c %w %F %R"


class Rows:
    def __init__(self, path, **base):
        self.path, self.base = path, base

    def add(self, area, op, **row):
        line = {**self.base, "area": area, "op": op, **row}
        with open(self.path, "a") as f:
            f.write(json.dumps(line) + "\n")
        shown = {k: v for k, v in row.items() if k not in ("wall_ms", "spans")}
        print(f"{area:<10} {op:<44} {mid(row.get('wall_ms') or []):>10.1f} ms  {json.dumps(shown)[:220]}", flush=True)
        return line


def quantile(values, q):
    s = sorted(values)
    if not s:
        return 0.0
    at = (len(s) - 1) * q
    low = int(at)
    high = min(low + 1, len(s) - 1)
    return s[low] + (s[high] - s[low]) * (at - low)


def mid(values):
    return quantile(values, 0.5)


def held(pid):
    try:
        said = open(f"/proc/{pid}/status").read()
        return int(said.split("RssAnon:")[1].split()[0]) / 1024
    except (OSError, IndexError):
        return 0.0


def under(pid):
    try:
        found = [int(c) for c in open(f"/proc/{pid}/task/{pid}/children").read().split()]
    except OSError:
        return []
    return found + [d for c in found for d in under(c)]


def once(command, env=None, out=None):
    with tempfile.NamedTemporaryFile("r", suffix=".time") as spent:
        started = time.perf_counter()
        said = tempfile.TemporaryFile()
        done = subprocess.Popen(
            ["/usr/bin/time", "-q", "-f", FORMAT, "-o", spent.name, *command],
            stdout=open(out, "wb") if out else subprocess.DEVNULL,
            stderr=said,
            env={**os.environ, **(env or {})},
        )
        private, ended = [0.0], threading.Event()

        def watch():
            while not ended.wait(0.01 if private[0] < 1 else 0.05):
                private[0] = max(private[0], sum(held(c) for c in under(done.pid)))

        watching = threading.Thread(target=watch)
        watching.start()
        done.wait()
        wall = (time.perf_counter() - started) * 1000
        ended.set()
        watching.join()
        said.seek(0)
        error = said.read()
        fields = (spent.read().strip().split("\n")[-1].split() + ["0"] * 10)[:10]
    _, user, system, rss, blocks_in, blocks_out, forced, waited, major, minor = fields
    return {
        "code": done.returncode,
        "error": error.decode(errors="replace").strip().split("\n")[-1][:300] if done.returncode else None,
        "wall_ms": wall,
        "user_s": float(user),
        "sys_s": float(system),
        "rss_mb": int(rss) / 1024,
        "private_mb": private[0],
        "read_mb": int(blocks_in) / 2048,
        "written_mb": int(blocks_out) / 2048,
        "forced_switches": int(forced),
        "waits": int(waited),
        "major_faults": int(major),
        "minor_faults": int(minor),
    }


def skipped(op):
    return bool(os.environ.get("PERF_SKIP")) and re.search(os.environ["PERF_SKIP"], op) is not None


def repeat(rows, area, op, command, runs=1, before=None, env=None, out=None, **extra):
    if skipped(op):
        return {"wall_ms": [0], "rss_mb": 0, "private_mb": 0, "user_s": 0, "sys_s": 0, "code": 0}
    got = []
    for _ in range(runs):
        if before:
            before()
        r = once(command, env, out=out)
        got.append(r)
        if r["code"] != 0:
            break
    last = got[-1]
    row = {k: round(mid([g[k] for g in got]), 2) for k in ("user_s", "sys_s", "read_mb", "written_mb", "forced_switches", "waits", "major_faults", "minor_faults")}
    wall = mid([g["wall_ms"] for g in got])
    return rows.add(
        area,
        op,
        wall_ms=[round(g["wall_ms"], 2) for g in got],
        rss_mb=round(max(g["rss_mb"] for g in got), 1),
        private_mb=round(max(g["private_mb"] for g in got), 1),
        cores=round((row["user_s"] + row["sys_s"]) / (wall / 1000), 2) if wall else 0,
        code=last["code"],
        **({"error": last["error"]} if last["error"] else {}),
        **row,
        **{k: (v() if callable(v) else v) for k, v in extra.items()},
    )


def spans(path):
    found = {}
    try:
        for line in open(path):
            e = json.loads(line)
            s = found.setdefault(e["span"], {"ms": 0, "n": 0, "fields": {}})
            s["ms"] += e["end_ms"] - e["start_ms"]
            s["n"] += 1
            s["fields"] = e["fields"]
    except FileNotFoundError:
        pass
    return found


def size_mb(path):
    if os.path.isfile(path):
        return round(os.path.getsize(path) / 1e6, 3)
    total = 0
    for base, _, names in os.walk(path):
        for n in names:
            p = os.path.join(base, n)
            if not os.path.islink(p):
                total += os.path.getsize(p)
    return round(total / 1e6, 3)


def digest(path):
    return hashlib.sha256(open(path, "rb").read()).hexdigest()[:12]


def gz(data):
    return len(gzip.compress(data, 6))
