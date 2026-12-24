import argparse
import gzip
import http.client
import json
import os
import re
import shutil
import subprocess
import time

from measure import Rows, gz, mid, quantile, size_mb

p = argparse.ArgumentParser()
for name in ("name", "binary", "cli", "work", "rows"):
    p.add_argument(f"--{name}", required=True)
p.add_argument("--port", type=int, default=4100)
a = p.parse_args()

rows = Rows(a.rows, repo=a.name)
work = os.path.join(a.work, a.name)
source, kept = os.path.join(work, "source"), os.path.join(work, "packs")
asks = json.load(open(os.path.join(work, "questions.json")))
KEY, TICK = "packs/repo.pack", os.sysconf("SC_CLK_TCK")
HEADERS = {"content-type": "application/json", "authorization": "Bearer perf"}
os.makedirs(os.path.join(source, "packs"), exist_ok=True)
shutil.copy(os.path.join(work, "warm-out", "pack.bin"), os.path.join(source, KEY))
subprocess.run([a.cli, "screens", os.path.join(source, KEY), "--out", os.path.join(work, "screens.json")], check=True)
stored = json.load(open(os.path.join(work, "screens.json")))
stored.update(json.load(open(os.path.join(work, "warm-out", "sections.json"))))
with open(os.path.join(work, "screens.gz"), "wb") as f:
    f.write(gzip.compress(json.dumps(stored).encode()))


class Engine:
    def __init__(self, threads=None, fresh=True, screens=False, memory_mb=None):
        if fresh:
            shutil.rmtree(kept, ignore_errors=True)
        beside = os.path.join(source, f"{KEY}.screens")
        if screens:
            shutil.copy(os.path.join(work, "screens.gz"), beside)
        elif os.path.exists(beside):
            os.remove(beside)
        env = {"PATH": os.environ["PATH"], "PORT": str(a.port), "ENGINE_TOKEN": "perf", "PACK_SOURCE": f"dir:{source}", "PACK_DIR": kept, "RUST_LOG": "warn"}
        if threads:
            env["COMMITSCAPE_THREADS"] = str(threads)
        if memory_mb is not None:
            env["PACK_MEMORY_MB"] = str(memory_mb)
        started = time.perf_counter()
        self.child = subprocess.Popen([a.binary], env=env)
        while True:
            try:
                self.line = http.client.HTTPConnection("127.0.0.1", a.port, timeout=900)
                self.line.request("GET", "/healthz")
                self.line.getresponse().read()
                break
            except ConnectionRefusedError:
                time.sleep(0.002)
        self.boot_ms = (time.perf_counter() - started) * 1000

    def ask(self, path, body):
        data = json.dumps(body).encode()
        t = time.perf_counter()
        self.line.request("POST", path, data, HEADERS)
        r = self.line.getresponse()
        text = r.read()
        return (time.perf_counter() - t) * 1000, r.status, text

    def answer(self, path, params):
        return self.ask("/v1/answer", {"pack": KEY, "path": path, "params": params})

    def health(self):
        self.line.request("GET", "/healthz")
        return json.loads(self.line.getresponse().read())

    def memory(self):
        said = open(f"/proc/{self.child.pid}/status").read()
        return {k: round(int(re.search(rf"{f}:\s+(\d+)", said)[1]) / 1024, 1) for k, f in (("rss_mb", "VmRSS"), ("peak_mb", "VmHWM"), ("private_mb", "RssAnon"), ("mapped_mb", "RssFile"))}

    def cpu_s(self):
        parts = open(f"/proc/{self.child.pid}/stat").read().rsplit(")", 1)[1].split()
        return (int(parts[11]) + int(parts[12])) / TICK

    def stop(self):
        self.line.close()
        self.child.terminate()
        self.child.wait()


boots = []
for _ in range(5):
    e = Engine()
    boots.append(e.boot_ms)
    idle = e.memory()
    e.stop()
rows.add("engine", "start to first healthy answer", wall_ms=[round(b, 2) for b in boots], **idle)

for op, options in (("pack: fetched, unpacked and opened, first answer", {"fresh": True}), ("pack: kept on disk, opened, first answer", {"fresh": False}), ("pack: kept, with stored screens, first answer", {"fresh": False, "screens": True})):
    took, got = [], {}
    if options.get("screens"):
        Engine(fresh=True, screens=True).stop()
    for _ in range(5):
        e = Engine(**options)
        ms, status, text = e.answer("/api/overview", {"window": "all"})
        took.append(round(ms, 2))
        got = {"code": status, **e.memory(), "cpu_s": round(e.cpu_s(), 2)}
        e.stop()
    rows.add("engine", op, wall_ms=took, pack_mb=size_mb(os.path.join(source, KEY)), disk_mb=size_mb(kept), **got)

folder = asks["folder"].rstrip("/")
day = 86_400
now = int(time.time()) // day * day
head = {"builtAt": now, "head": asks["sha"], "branch": asks["branch"]}
word = "fix"
DIRECT = {
    "/v1/git/tree": {"blobs": {}, "of": head},
    "/v1/git/log": {},
    "/v1/git/coupling": {},
    "/v1/git/path-history (file)": {"path": asks["file"]},
    "/v1/git/path-history (folder)": {"path": folder},
    "/v1/git/folder-last": {"path": folder},
    "/v1/code/story": {"path": asks["file"]},
    "/v1/code/story (folder)": {"path": folder},
    "/v1/code/log": {"path": asks["file"], "page": 1},
    "/v1/code/log (all)": {"path": "", "page": 1},
    "/v1/commits/under": {"path": folder, "query": {}},
    "/v1/commits/search (words)": {"query": {"q": word}},
    "/v1/commits/search (rare words)": {"query": {"q": "zqxj never written"}},
    "/v1/commits/search (person)": {"query": {"person": int(asks["id"])}},
    "/v1/commits/page": {"query": {}},
    "/v1/commits/page (words)": {"query": {"q": word}},
    "/v1/commits/one": {"sha": asks["sha"]},
    "/v1/pulls/insight": {"number": 1, "paths": [asks["file"]]},
}
work_list = []
for q in asks["questions"]:
    if q["kind"] == "gathered":
        continue
    windows = ["all", "1y", "30d"] if q["window"] else [None]
    for w in windows:
        work_list.append((q["path"] + (f" ({w})" if w else ""), "/v1/answer", {"pack": KEY, "path": q["path"], "params": {**q["params"], **({"window": w} if w else {})}}))
for name, body in DIRECT.items():
    work_list.append((name, name.split(" ")[0], {"pack": KEY, **body}))

made, hit, facts = {}, {}, {}
for turn in range(3):
    e = Engine(fresh=turn == 0)
    e.answer("/api/stats", {})
    order = work_list if turn != 1 else list(reversed(work_list))
    for op, path, body in order:
        c0 = e.cpu_s()
        ms, status, text = e.ask(path, body)
        cpu = e.cpu_s() - c0
        made.setdefault(op, []).append(round(ms, 2))
        cached = [e.ask(path, body)[0] for _ in range(10)]
        hit.setdefault(op, []).extend(cached)
        facts[op] = {"code": status, "bytes": len(text), "gzip_bytes": gz(text), "cpu_ms": round(cpu * 1000)}
        if status != 200:
            facts[op]["error"] = text.decode(errors="replace")[:200]
    last, held = e.memory(), e.health()
    e.stop()
for op, _, _ in work_list:
    rows.add("answer", op, wall_ms=made[op], hit_ms=round(mid(hit[op]), 3), hit_p95_ms=round(quantile(hit[op], 0.95), 3), **facts[op])
rows.add("engine", "memory after every answer once", wall_ms=[], **last, held=held["packs"])

LUA = """
local n = 0
local id = 0
function setup(t) t:set("seed", id); id = id + 1 end
request = function()
  n = n + 1
  local from = %(now)d - (30 + (seed * 971 + n * 7) %% 3000) * 86400
  local body = %(body)s
  return wrk.format("POST", "%(path)s", {["content-type"]="application/json", ["authorization"]="Bearer perf"}, body)
end
done = function(s, l, r)
  io.write(string.format("\\nWRK %%d %%d %%.3f %%.3f %%.3f %%.3f %%d\\n", s.requests, s.duration, l:percentile(50)/1000, l:percentile(95)/1000, l:percentile(99)/1000, l.max/1000, s.errors.status + s.errors.timeout + s.errors.read))
end
"""


def body_of(path, params):
    return "'" + json.dumps({"pack": KEY, "path": path, "params": params}).replace("'", "") + "'"


def ranged(path):
    return f"""'{{"pack":"{KEY}","path":"{path}","params":{{"from":' .. string.format("%d", from) .. ',"to":{now}}}}}'"""


LOADS = {
    "kept answer (overview, 1y)": ("/v1/answer", body_of("/api/overview", {"window": "1y"})),
    "kept list, cut to 10 (people, all)": ("/v1/answer", body_of("/api/people", {"window": "all", "top": 10})),
    "new Window each time (overview)": ("/v1/answer", ranged("/api/overview")),
    "new Window each time (risk)": ("/v1/answer", ranged("/api/risk")),
    "new Window each time (people)": ("/v1/answer", ranged("/api/people")),
}
for op, (path, body) in LOADS.items():
    for clients in (1, 8, 32, 128) if op.startswith("kept answer") else (1, 8, 32):
        e = Engine(fresh=False)
        e.answer("/api/stats", {})
        script = os.path.join(work, "load.lua")
        with open(script, "w") as f:
            f.write(LUA % {"now": now, "body": body, "path": path})
        c0 = e.cpu_s()
        out = subprocess.run(["wrk", f"-t{min(clients, 2)}", f"-c{clients}", "-d8s", "--timeout", "60s", "-s", script, f"http://127.0.0.1:{a.port}"], capture_output=True, text=True).stdout
        spent = e.cpu_s() - c0
        found = re.search(r"WRK (\d+) (\d+) ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) (\d+)", out)
        if not found:
            print(out)
            e.stop()
            continue
        n, us, p50, p95, p99, worst, errors = map(float, found.groups())
        rows.add("load", f"{op}, {clients} at once", wall_ms=[p50], p95_ms=p95, p99_ms=p99, max_ms=worst, per_second=round(n / (us / 1e6), 1), requests=int(n), errors=int(errors), cores=round(spent / (us / 1e6), 2), **e.memory())
        e.stop()
