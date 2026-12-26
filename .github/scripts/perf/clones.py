import glob
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time

repo, work = sys.argv[1], sys.argv[2]
tags2, tags3 = sys.argv[3].split(","), sys.argv[4].split(",")
url = f"https://github.com/{repo}.git"
base = {**os.environ, "LC_ALL": "C", "GIT_TERMINAL_PROMPT": "0"}
marks = {
    "counting": "remote: Counting",
    "compressing": "remote: Compressing",
    "receiving": "Receiving objects:",
    "received": "Receiving objects: 100%",
    "resolved": "Resolving deltas: 100%",
}


def git(*args, cwd=None):
    started = time.time()
    seen, said = {}, ""
    child = subprocess.Popen(["git", *args], cwd=cwd, env=base, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    while chunk := os.read(child.stderr.fileno(), 1 << 16):
        said += chunk.decode("utf8", "replace")
        for name, mark in marks.items():
            if name not in seen and mark in said:
                seen[name] = round(time.time() - started, 2)
    code = child.wait()
    got = re.findall(r"Receiving objects: 100% \((\d+)/\d+\), ([\d.]+ \w+)", said)
    return {
        "s": round(time.time() - started, 2),
        "code": code,
        "at": seen,
        "objects": sum(int(n) for n, _ in got),
        "bytes": [b for _, b in got],
        **({"error": said[-600:]} if code else {}),
    }


def out(*args, cwd):
    return subprocess.run(["git", *args], cwd=cwd, env={**base, "GIT_NO_LAZY_FETCH": "1"}, capture_output=True, text=True)


def whole(dir):
    count = out("rev-list", "--count", "--all", cwd=dir).stdout.strip()
    missing = out("rev-list", "--objects", "--all", "--filter=blob:none", "--missing=print", cwd=dir)
    lacking = sum(1 for line in missing.stdout.splitlines() if line.startswith("?"))
    return {"commits": count, "lacking": lacking, "checked": missing.returncode == 0}


def fresh(name):
    path = f"{work}/{name}"
    shutil.rmtree(path, ignore_errors=True)
    return path


def clone(dir, *args):
    return git("clone", "--progress", "--no-checkout", *args, "--", url, dir)


def shallow(dir):
    first = clone(dir, "--filter=blob:none", "--depth=1", "--single-branch", "--no-tags")
    deeper = git("fetch", "--progress", "--unshallow", "--no-tags", "origin", cwd=dir)
    rest = git("fetch", "--progress", "--tags", "origin", "+refs/heads/*:refs/remotes/origin/*", cwd=dir)
    return {
        "s": round(first["s"] + deeper["s"] + rest["s"], 2),
        "code": first["code"] or deeper["code"] or rest["code"],
        "steps": [first, deeper, rest],
    }


def split(dir, tags):
    started = time.time()
    parts = [f"{dir}-{i}" for i in range(len(tags) + 1)]
    wants = [[f"+refs/tags/{t}:refs/tags/{t}"] for t in tags] + [["+refs/heads/*:refs/remotes/origin/*", "+refs/tags/*:refs/tags/*"]]
    results = [None] * len(parts)
    for part in parts:
        shutil.rmtree(part, ignore_errors=True)
        subprocess.run(["git", "init", "--quiet", "--bare", part], env=base, check=True)
        subprocess.run(["git", "-C", part, "remote", "add", "origin", url], env=base, check=True)

    def fetch(i):
        cut = [f"--shallow-exclude={tags[i - 1]}"] if i else []
        results[i] = git("fetch", "--progress", "--filter=blob:none", "--no-tags", *cut, "origin", *wants[i], cwd=parts[i])

    threads = [threading.Thread(target=fetch, args=(i,)) for i in range(len(parts))]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    first = parts[0]
    for part in parts[1:]:
        for path in glob.glob(f"{part}/objects/pack/pack-*"):
            os.link(path, f"{first}/objects/pack/{os.path.basename(path)}")
    refs = out("for-each-ref", "--format=create %(refname) %(objectname)", cwd=parts[-1]).stdout
    have = set(out("for-each-ref", "--format=%(refname)", cwd=first).stdout.split())
    subprocess.run(["git", "-C", first, "update-ref", "--stdin"], env=base, text=True, input="".join(f"{l}\n" for l in refs.splitlines() if l.split()[1] not in have))
    s = round(time.time() - started, 2)
    return {"s": s, "code": next((r["code"] for r in results if r["code"]), 0), "steps": results, "whole": whole(first)}


def indexing(dir):
    pack = max(glob.glob(f"{dir}/.git/objects/pack/*.pack"), key=os.path.getsize)
    variants = {
        "default": [],
        "again": [],
        "threads=1": ["--threads=1"],
        "threads=4": ["--threads=4"],
        "threads=8": ["--threads=8"],
        "threads=4 cache=1g": ["--threads=4"],
        "threads=4 no-rev": ["--threads=4", "--no-rev-index"],
    }
    for name, args in variants.items():
        config = ["-c", "core.deltaBaseCacheLimit=1g"] if "cache" in name else []
        target = fresh("indexed")
        os.makedirs(target)
        started = time.time()
        ran = subprocess.run(["git", *config, "index-pack", *args, "-o", f"{target}/x.idx", pack], cwd=target, env=base, capture_output=True, text=True)
        row(f"index-pack {name}", 0, {"s": round(time.time() - started, 2), "code": ran.returncode, "mb": os.path.getsize(pack) >> 20})


def row(option, rep, result):
    line = json.dumps({"repo": repo, "option": option, "rep": rep, **result})
    print(line, flush=True)
    with open(f"{work}/rows.jsonl", "a") as rows:
        rows.write(line + "\n")


options = {
    "blobless": lambda d: clone(d, "--filter=blob:none"),
    "single-branch no-tags": lambda d: clone(d, "--filter=blob:none", "--single-branch", "--no-tags"),
    "tree:0": lambda d: clone(d, "--filter=tree:0"),
    "full": lambda d: clone(d),
    "depth=1": lambda d: clone(d, "--depth=1", "--no-tags"),
    "shallow then deepen": shallow,
    "split 2": lambda d: split(d, tags2),
    "split 3": lambda d: split(d, tags3),
    "blobless cache=1g": lambda d: git("-c", "core.deltaBaseCacheLimit=1g", "clone", "--progress", "--no-checkout", "--filter=blob:none", "--", url, d),
}
os.makedirs(work, exist_ok=True)
print(subprocess.run("git --version; nproc; free -m", shell=True, capture_output=True, text=True).stdout, flush=True)
for rep in (1, 2):
    for name, make in options.items():
        dir = fresh("clone")
        result = make(dir)
        if name in ("blobless", "single-branch no-tags", "full", "shallow then deepen") and not result["code"]:
            result["whole"] = whole(dir)
        row(name, rep, result)
        if name == "blobless" and rep == 1:
            indexing(dir)
        for leftover in glob.glob(f"{work}/clone*"):
            shutil.rmtree(leftover, ignore_errors=True)
