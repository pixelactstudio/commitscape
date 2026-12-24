import json, os, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
name, repo, work = sys.argv[1], sys.argv[2], sys.argv[3]
os.environ["COMMITSCAPE_TELEMETRY"] = "0"
at = lambda *p: os.path.join(work, *p)
os.makedirs(work, exist_ok=True)
subprocess.run(["git", "clone", "--quiet", f"https://github.com/{repo}", at("full")], check=True)
wrong = 0

def run(side, *args, **env):
    t = time.time()
    done = subprocess.run(["/usr/bin/time", "-f", "%e s %M KB %P", f"bin/{side}/commitscape", *args], capture_output=True, text=True, env={**os.environ, **env})
    said = done.stderr.strip().split("\n")
    print(f"{side} {args[0]} {time.time() - t:.2f} s, exit {done.returncode}, {said[-40:]}", flush=True)
    return done.stdout

def differs(x, y, p=""):
    if type(x) is not type(y):
        return [(p, x, y)]
    if isinstance(x, dict):
        return [d for k in sorted(set(x) | set(y)) for d in differs(x.get(k), y.get(k), f"{p}.{k}")]
    if isinstance(x, list):
        if len(x) != len(y):
            return [(f"{p}.len", len(x), len(y))]
        return [d for i, (u, v) in enumerate(zip(x, y)) for d in differs(u, v, f"{p}[{i}]")]
    return [] if x == y else [(p, x, y)]

def compare(what, old, new, loose=()):
    global wrong
    found = differs(old, new)
    hard = [d for d in found if not any(w in d[0] for w in loose)]
    print(f"{what}: {len(found)} values differ, {len(hard)} of them should not", flush=True)
    import re
    kinds = {}
    for p, x, y in found:
        kinds.setdefault(re.sub(r"\[\d+\]", "[]", p), []).append((p, x, y))
    for kind, some in kinds.items():
        print("   kind", kind, len(some), "e.g.", json.dumps(some[0])[:200])
    for p, x, y in hard[:40]:
        print("  ", p, json.dumps(x)[:150], "->", json.dumps(y)[:150])
    wrong += bool(hard)

anchor = str(int(time.time()))
if "deps" in sys.argv[4]:
    for side in ("new",):
        run(side, "build", "--offline", "--no-lines", "--cache-dir", at("cache"), "--cache-key", name, "--out", at("out"), "--", at("full"))
    ask = ["deps", at("full"), "--offline", "--json", "--anchor", anchor]
    with ThreadPoolExecutor(1) as pool:
        old = pool.submit(run, "old", *ask).result()
    kept = ["--cache-dir", at("cache"), "--cache-key", name]
    first = run("new", *ask, *kept, COMMITSCAPE_TIMINGS="1")
    again = run("new", *ask, *kept, COMMITSCAPE_TIMINGS="1")
    compare("deps, first", json.loads(old), json.loads(first))
    compare("deps, again", json.loads(old), json.loads(again))
    for f in ("manifests", "graph"):
        for d, _, names in os.walk(at("cache")):
            if f in names:
                print(f, round(os.path.getsize(os.path.join(d, f)) / 1e6, 2), "MB")
if "gather" in sys.argv[4]:
    said = {}
    for side in ("new", "old"):
        run(side, "gather", at("full"), "--out", at(f"{side}.json"), XDG_CACHE_HOME=at("home"), COMMITSCAPE_TIMINGS="1")
        said[side] = json.load(open(at(f"{side}.json")))
    run("new", "gather", at("full"), "--out", at("again.json"), "--before", at("new.json"), XDG_CACHE_HOME=at("home"), COMMITSCAPE_TIMINGS="1")
    moving = ("downloads", "stars", "forks", "total", ".at", "read_at", "points", "indirect", "direct")
    for key in said["old"]:
        compare(f"gather {key}", said["old"][key], said["new"][key], moving)
    for side in ("old", "new"):
        sig = said[side].get("/api/signals?") or {}
        print(side, "stars", len((sig.get("stars") or {}).get("points", [])), "forks", len((sig.get("forks") or {}).get("points", [])), "lacks", json.dumps([v for k, v in sig.items() if "lack" in k.lower() or "miss" in k.lower() or k == "absent"])[:400])
    compare("gather, again", said["new"], json.load(open(at("again.json"))), moving)
sys.exit(1 if wrong else 0)
