import argparse
import hashlib
import http.client
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.parse

from asks import every, folders, ranges
from measure import Rows

p = argparse.ArgumentParser()
for name in ("name", "old", "new", "work"):
    p.add_argument(f"--{name}", required=True)
p.add_argument("--rows", required=True)
p.add_argument("--lines-budget", default="600")
p.add_argument("--surviving", action="store_true")
a = p.parse_args()

work = os.path.join(a.work, a.name)
repo = os.path.join(work, "full")
asks = json.load(open(os.path.join(work, "questions.json")))
anchor = str(int(time.time()))
KEY = "packs/repo.pack"
LOOSE = {"seconds", "ms", "took"}
COUNTED_AT = {"surviving .ages.at"}
os.environ["COMMITSCAPE_TELEMETRY"] = "0"
wrong, loose = [], []


def differs(x, y, at=""):
    if type(x) is not type(y):
        return f"{at}: {json.dumps(x)[:120]} was, {json.dumps(y)[:120]} is"
    if isinstance(x, dict):
        for k in sorted(set(x) | set(y)):
            if k in LOOSE or f"{at}.{k}" in COUNTED_AT:
                continue
            if k not in x or k not in y:
                return f"{at}.{k}: only {'old' if k in x else 'new'} has it"
            found = differs(x[k], y[k], f"{at}.{k}")
            if found:
                return found
        return None
    if isinstance(x, list):
        if len(x) != len(y):
            return f"{at}: {len(x)} rows were, {len(y)} are"
        return next((d for i, (u, v) in enumerate(zip(x, y)) if (d := differs(u, v, f"{at}[{i}]"))), None)
    return None if x == y else f"{at}: {json.dumps(x)[:120]} was, {json.dumps(y)[:120]} is"


def same(what, old, new):
    try:
        found = differs(json.loads(old), json.loads(new), f"{what} ")
    except ValueError:
        found = None if old == new else f"{what}: text differs"
    if found:
        wrong.append(found)
        print(f"DIFFERS {found}", flush=True)


def run(binary, *args):
    done = subprocess.run([binary, *args], capture_output=True)
    if done.returncode == 0:
        return done.stdout
    print(f"exit {done.returncode}: {os.path.basename(os.path.dirname(binary))} {args[:2]} {done.stderr[-200:]!r}", flush=True)
    return done.stdout + f"exit {done.returncode}".encode()


def files(base):
    return {os.path.relpath(os.path.join(d, n), base): os.path.join(d, n) for d, _, names in os.walk(base) for n in names}


made = {}
for side, at in (("old", a.old), ("new", a.new)):
    cache, out = os.path.join(work, f"{side}-cache"), os.path.join(work, f"{side}-out")
    shutil.rmtree(cache, ignore_errors=True)
    shutil.rmtree(out, ignore_errors=True)
    cli = os.path.join(at, "commitscape")
    kept = ["--cache-dir", cache, "--cache-key", a.name, "--anchor", anchor, "--offline"]
    left = 1
    while left:
        subprocess.run([cli, "build", *kept, "--max-changeset-size", "50", "--lines-budget", a.lines_budget, "--out", out, "--", repo], check=True, capture_output=True)
        left = json.load(open(os.path.join(out, "manifest.json"))).get("lines_left", 0)
    made[side] = (cli, os.path.join(at, "commitscape-engine"), kept, out)

(cli_old, engine_old, kept_old, out_old), (cli_new, engine_new, kept_new, out_new) = made["old"], made["new"]
for name in ("meta.json", "sections.json"):
    same(name, open(os.path.join(out_old, name), "rb").read(), open(os.path.join(out_new, name), "rb").read())
was, now = files(out_old), files(out_new)
for name in sorted(set(was) | set(now)):
    if name in ("meta.json", "sections.json", "pack.bin", "manifest.json"):
        continue
    digest = lambda found: hashlib.sha256(open(found[name], "rb").read()).hexdigest() if name in found else None
    if digest(was) != digest(now):
        loose.append(name)
print("export files that are not byte for byte the same:", loose or "none", flush=True)

common = [repo, "--max-changeset-size", "50"]
for q in asks["questions"]:
    if q["kind"] == "gathered":
        continue
    query = urllib.parse.urlencode(q["params"])
    ask = q["path"] + (f"?{query}" if query else "")
    same(f"get {ask}", run(cli_old, "get", ask, *common, *kept_old), run(cli_new, "get", ask, *common, *kept_new))
for command in (["health", "--json"], ["risk", "--json"], ["codeowners"], ["releases", "--json"], ["release-notes", "--json"], ["review", "--format", "json", "--base", "HEAD~20"]):
    same(" ".join(command), run(cli_old, *command, repo, *kept_old), run(cli_new, *command, repo, *kept_new))
if a.surviving:
    more = ["--everyone", "--max-changeset-size", "50", "--", repo]
    same("surviving", run(cli_old, "surviving", *kept_old, *more), run(cli_new, "surviving", *kept_new, *more))


times = sorted(int(t) for t in subprocess.run(["git", "-C", repo, "log", "--format=%ct", "HEAD"], check=True, capture_output=True, text=True).stdout.split())
asked = [*every(asks, KEY), *folders(asks, KEY), *ranges(asks, KEY, times)]


def answers(engine, out, port):
    source, disk = os.path.join(work, "parity-source"), os.path.join(work, "parity-packs")
    for d in (source, disk):
        shutil.rmtree(d, ignore_errors=True)
    os.makedirs(os.path.join(source, "packs"))
    shutil.copy(os.path.join(out, "pack.bin"), os.path.join(source, KEY))
    child = subprocess.Popen([engine], env={"PATH": os.environ["PATH"], "PORT": str(port), "ENGINE_TOKEN": "perf", "PACK_SOURCE": f"dir:{source}", "PACK_DIR": disk, "RUST_LOG": "warn"})
    for _ in range(500):
        line = http.client.HTTPConnection("127.0.0.1", port, timeout=900)
        try:
            line.request("GET", "/healthz")
            line.getresponse().read()
            break
        except ConnectionRefusedError:
            time.sleep(0.01)
    got = {}
    for op, path, body in asked:
        started = time.perf_counter()
        line.request("POST", path, json.dumps(body), {"content-type": "application/json", "authorization": "Bearer perf"})
        r = line.getresponse()
        got[op] = (r.status, r.read(), round((time.perf_counter() - started) * 1000, 2))
    line.close()
    child.terminate()
    child.wait()
    return got


before, after = answers(engine_old, out_old, 4201), answers(engine_new, out_new, 4202)
rows = Rows(a.rows, repo=a.name)
for op, (status, body, ms) in before.items():
    rows.add("both", op, wall_ms=[after[op][2]], old_ms=ms, code=status, bytes=len(body))
    if after[op][0] != status:
        wrong.append(op)
        print(f"DIFFERS engine {op}: status {status} was, {after[op][0]} is: {after[op][1][:200]!r}", flush=True)
    else:
        same(f"engine {op}", body, after[op][1])
local = sum(q["kind"] != "gathered" for q in asks["questions"])
print(f"{len(before)} engine answers and {local} CLI answers compared, {len(wrong)} differ")
sys.exit(1 if wrong else 0)
