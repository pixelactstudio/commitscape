import argparse
import json
import os
import re
import shutil
import subprocess
import urllib.parse

from measure import Rows, once, repeat, size_mb, spans

p = argparse.ArgumentParser()
for name in ("name", "url", "binary", "work", "rows"):
    p.add_argument(f"--{name}", required=True)
p.add_argument("--scale", choices=["small", "large", "huge"], default="small")
a = p.parse_args()

rows = Rows(a.rows, repo=a.name)
work = os.path.join(a.work, a.name)
shutil.rmtree(work, ignore_errors=True)
os.makedirs(work)
full, lean = os.path.join(work, "full"), os.path.join(work, "lean")
MANY = {"small": 7, "large": 3, "huge": 1}[a.scale]
os.environ.update({"COMMITSCAPE_TELEMETRY": "0", "GIT_TERMINAL_PROMPT": "0"})
at = lambda *parts: os.path.join(work, *parts)
git = lambda *args, d=full: subprocess.run(["git", "-C", d, *args], check=True, capture_output=True, text=True, errors="replace").stdout.strip()


def fresh(*names):
    for n in names:
        shutil.rmtree(at(n), ignore_errors=True)


def build(op, repo, cache, out, *more, env=None, cold=False, runs=1, before=None):
    def ready():
        fresh(out)
        if cold:
            fresh(cache)
        if before:
            before()

    events = at(f"{out}.events")
    command = [a.binary, "build", "--offline", "--max-changeset-size", "50", "--cache-dir", at(cache), "--cache-key", a.name, "--events", events, "--out", at(out), *more, "--", repo]
    row = repeat(rows, "build", op, command, runs, ready, env, spans=lambda: spans(events), export_mb=lambda: size_mb(at(out)), cache_mb=lambda: size_mb(at(cache)), pack_mb=lambda: size_mb(at(out, "pack.bin")) if os.path.exists(at(out, "pack.bin")) else None)
    try:
        m = json.load(open(at(out, "manifest.json")))
    except FileNotFoundError:
        return row, {}
    print("   manifest", {k: m[k] for k in ("commits", "total", "full", "lines_left", "lines_counted")}, flush=True)
    return row, m


repeat(rows, "start", "commitscape --version", [a.binary, "--version"], 20)
repeat(rows, "git", "ls-remote (the head check)", ["git", "ls-remote", "--", a.url, "HEAD", "refs/heads/*", "refs/tags/*"], 3)
repeat(rows, "git", "clone blobless", ["git", "clone", "--quiet", "--filter=blob:none", "--", a.url, lean], disk_mb=lambda: size_mb(at("lean", ".git")))
repeat(rows, "git", "clone full", ["git", "clone", "--quiet", "--", a.url, full], disk_mb=lambda: size_mb(at("full", ".git")))
repeat(rows, "git", "commit-graph write", ["git", "-C", full, "commit-graph", "write", "--reachable", "--no-progress"])
repeat(rows, "git", "fetch with nothing new", ["git", "-C", full, "fetch", "--quiet", "--prune", "--tags", "origin"], 3)
rows.add("facts", "repository", commits=int(git("rev-list", "--count", "HEAD")), files=len(git("ls-files").split("\n")), tags=len(git("tag").split("\n")), branches=len(git("branch", "-r").split("\n")))

build("quick: cold, no lines, blobless clone", lean, "quick-cache", "quick", "--no-lines", cold=True, runs=min(MANY, 3))
_, m = build("full: cold, lines, 120 s budget", full, "cache", "full-out", "--lines-budget", "120", cold=True)
tries = 0
while m.get("lines_left") and tries < 3:
    tries += 1
    _, m = build(f"full: more lines {tries}, 600 s budget", full, "cache", "full-out", "--lines-budget", "600")
build("warm: nothing new", full, "cache", "warm-out", "--lines-budget", "120", runs=MANY)
if a.scale != "huge":
    for n in (1, 2, 4):
        build(f"cold index, no lines, {n} threads", full, "threads-cache", "threads-out", "--no-lines", cold=True, env={"COMMITSCAPE_THREADS": str(n)})
        build(f"cold with lines, {n} threads", full, "threads-cache", "threads-out", "--lines-budget", "900", cold=True, env={"COMMITSCAPE_THREADS": str(n)}) if a.scale == "small" else None
fresh("threads-cache", "threads-out")

behind = {"small": 100, "large": 200, "huge": 500}[a.scale]
branch = git("rev-parse", "--abbrev-ref", "HEAD")
moving = at("moving")
subprocess.run(["git", "clone", "--quiet", "--shared", "--no-checkout", full, moving], check=True)
tip = git("rev-parse", "HEAD", d=moving)
try:
    old = git("rev-parse", f"HEAD~{behind}", d=moving)
except subprocess.CalledProcessError:
    old = git("rev-parse", "HEAD~10", d=moving)
for ref in git("for-each-ref", "--format=%(refname)", d=moving).split("\n"):
    if ref != f"refs/heads/{branch}":
        git("update-ref", "-d", ref, d=moving)
git("update-ref", f"refs/heads/{branch}", old, d=moving)
_, before = build("(preparing) at the older commit", moving, "moving-cache", "moving-out", "--no-lines", cold=True)
git("update-ref", f"refs/heads/{branch}", tip, d=moving)
if before:
    shutil.copytree(at("moving-cache"), at("moving-kept"))
    with open(at("frontier"), "w") as f:
        f.write("\n".join(before["frontier"]))

    def rewound():
        fresh("moving-cache")
        shutil.copytree(at("moving-kept"), at("moving-cache"))

    after = ["--after", at("frontier"), "--lineage", before["lineage"], "--since", before["mark"]]
    build(f"incremental: {git('rev-list', '--count', f'{old}..{tip}')} new commits, no lines", moving, "moving-cache", "step-out", "--no-lines", *after, runs=min(MANY, 5), before=rewound)
fresh("moving-kept", "moving-cache", "moving-out", "step-out")

pack = at("warm-out", "pack.bin")
kept = ["--cache-dir", at("cache"), "--cache-key", a.name]
repeat(rows, "builder", "signatures", [a.binary, "signatures", full, *kept, "--out", at("signatures.json")], MANY)
counted = repeat(rows, "builder", "surviving --everyone, 300 s budget", [a.binary, "surviving", "--everyone", "--partial", "--budget-seconds", "300", *kept, "--offline", "--max-changeset-size", "50", "--", full], out=at("surviving.json"), out_mb=lambda: size_mb(at("surviving.json")))
repeat(rows, "builder", "screens", [a.binary, "screens", pack, "--out", at("screens.json")], MANY, out_mb=lambda: size_mb(at("screens.json")))
for quality in (5, 11):
    if quality == 5 or a.scale != "huge":
        repeat(rows, "builder", f"atlas, quality {quality}", [a.binary, "atlas", pack, "--out", at("atlas"), "--quality", str(quality)], MANY if quality == 5 else 1, before=lambda: os.makedirs(at("atlas"), exist_ok=True), out_mb=lambda: size_mb(at("atlas")))
if os.environ.get("GITHUB_TOKEN"):
    repeat(rows, "builder", "gather (GitHub and registries)", [a.binary, "gather", full, "--out", at("gather.json")])

local = [full, *kept, "--offline"]
CLI = {
    "health": ["health", *local],
    "risk": ["risk", *local],
    "codeowners": ["codeowners", *local],
    "releases": ["releases", *local],
    "release-notes": ["release-notes", *local],
    "review, 20 commits": ["review", *local, "--base", "HEAD~20"],
    "deps, offline": ["deps", full, *kept, "--offline"],
    "compare, two repositories": ["compare", full, moving, "--cache-dir", at("cache"), "--offline"],
}
for name, command in CLI.items():
    repeat(rows, "command", name, [a.binary, *command], min(MANY, 3), out=at("said"), out_mb=lambda: size_mb(at("said")))


def got(answer):
    once([a.binary, "get", answer, *local], out=at("got.json"))
    try:
        return json.load(open(at("got.json")))
    except ValueError:
        return {}


def first(value, *names):
    if isinstance(value, dict):
        for n in names:
            if isinstance(value.get(n), (str, int)) and not isinstance(value.get(n), bool):
                return value[n]
        for v in value.values():
            found = first(v, *names)
            if found is not None:
                return found
    if isinstance(value, list):
        for v in value[:3]:
            found = first(v, *names)
            if found is not None:
                return found
    return None


people = got("people").get("people") or [{}]
ids = [str(q["person"]["id"]) for q in people[:2] if "person" in q]
paths = git("ls-files").split("\n")
file = first(got("risk?top=1").get("hotspots"), "path") or next((q for q in paths if "/" in q), paths[0])
tags = [t for t in git("tag", "--sort=-creatordate").split("\n") if t]
given = {"id": ids[0] if ids else "0", "ids": ",".join(ids), "person": ids[0] if ids else "0", "path": file, "sha": tip, "tag": first(got("releases?top=1"), "tag") or (tags[0] if tags else "HEAD")}
told = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../crates/commitscape-report/src/catalog.rs")).read()
told = told[told.index("pub const ANSWERS") :]
questions = []
for block in re.findall(r"\n    Answer \{(.*?)\n    \},", told, re.S):
    path = re.search(r'path: "([^"]+)"', block)[1]
    names = re.findall(r'needed\(\s*"(\w+)"', block) + (["id"] if "PERSON_ID" in block else [])
    needs = {n: given.get(n, "") for n in names}
    if path == "/api/released":
        needs["sha"] = tip
    if path == "/api/folder":
        needs["path"] = os.path.dirname(file) + "/"
    if path == "/api/codeowners/compare":
        needs["owners"] = "* @someone\n"
    questions.append({"path": path, "kind": re.search(r"Kind::(\w+)", block)[1].lower(), "window": "window: true" in block, "params": needs})
json.dump({"questions": questions, **given, "file": file, "folder": os.path.dirname(file) + "/", "sha": tip, "branch": branch}, open(at("questions.json"), "w"))
repeat(rows, "get", "(floor) list, no repository read", [a.binary, "get", "list"], 5)
for q in questions:
    if q["kind"] == "gathered":
        continue
    query = urllib.parse.urlencode(q["params"])
    repeat(rows, "get", q["path"], [a.binary, "get", q["path"] + (f"?{query}" if query else ""), *local], min(MANY, 3), out=at("said"), out_mb=lambda: size_mb(at("said")))


def whole():
    try:
        return bool(json.load(open(at("surviving.json"))).get("complete"))
    except (OSError, ValueError):
        return False


runs, done = [counted], whole()
while not done and len(runs) < 4:
    runs.append(repeat(rows, "builder", f"surviving --everyone, going on {len(runs)}, 1800 s budget", [a.binary, "surviving", "--everyone", "--partial", "--budget-seconds", "1800", *kept, "--offline", "--max-changeset-size", "50", "--", full], out=at("surviving.json")))
    done = whole()
total = sum(r["wall_ms"][0] for r in runs)
if total:
    rows.add("builder", "surviving --everyone, until everybody is counted", wall_ms=[round(total, 2)], rss_mb=max(r["rss_mb"] for r in runs), private_mb=max(r["private_mb"] for r in runs), cores=round(sum(r["user_s"] + r["sys_s"] for r in runs) / (total / 1000), 2), code=0 if done else 1, runs=len(runs), out_mb=size_mb(at("surviving.json")))
fresh("lean", "moving", "quick", "quick-cache", "full-out", *([] if os.environ.get("PERF_KEEP") else ["full"]))
