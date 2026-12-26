import glob
import hashlib
import json
import os
import shutil
import statistics
import subprocess
import sys
import time

repo, work = sys.argv[1], sys.argv[2]
url = f"https://github.com/{repo}.git"
base = {**os.environ, "LC_ALL": "C", "GIT_TERMINAL_PROMPT": "0", "GIT_CONFIG_COUNT": "2", "GIT_CONFIG_KEY_0": "gc.auto", "GIT_CONFIG_VALUE_0": "0", "GIT_CONFIG_KEY_1": "maintenance.auto", "GIT_CONFIG_VALUE_1": "false"}


def git(dir, *args, input=None, lazy=True):
    env = base if lazy else {**base, "GIT_NO_LAZY_FETCH": "1"}
    return subprocess.run(["git", "-C", dir, *args], env=env, input=input, capture_output=True, check=False).stdout


def read(dir, lazy):
    took, seen = {}, hashlib.sha256()

    def timed(name, *args, input=None):
        started = time.time()
        out = git(dir, *args, input=input, lazy=lazy)
        took[name] = took.get(name, 0) + time.time() - started
        seen.update(out)
        return out

    refs = git(dir, "for-each-ref", "--sort=-committerdate", "--format=%(refname)", "refs/remotes/origin").decode().split()
    refs = [r for r in refs if not r.endswith("/HEAD")][:120]
    head = "refs/remotes/origin/HEAD"
    timed("ahead-behind", "for-each-ref", "--stdin", f"--format=%(objectname) %(ahead-behind:{head})", input="".join(f"{r}\n" for r in refs).encode())
    for ref in refs:
        bases = timed("merge-base", "merge-base", "--all", head, ref).decode().split()
        timed("log", "log", "-n", "100", "--format=%H %at %an %s", f"{head}..{ref}")
        if bases:
            timed("diff", "diff", "--numstat", "-M", "-z", f"{head}...{ref}")
    timed("ls-tree", "ls-tree", "-r", "-l", "-z", head)
    return took, seen.hexdigest(), len(refs)


shutil.rmtree(work, ignore_errors=True)
os.makedirs(work)
with_rev, without = f"{work}/with", f"{work}/without"
subprocess.run(["git", "clone", "--quiet", "--no-checkout", "--", url, with_rev], env=base, check=True)
git(with_rev, "commit-graph", "write", "--reachable", "--no-progress")
print("cloned", flush=True)
shutil.copytree(with_rev, without, symlinks=True)
removed = glob.glob(f"{without}/.git/objects/pack/*.rev")
for path in removed:
    os.remove(path)
runs = {"with": [], "without": []}
hashes = {"with": set(), "without": set()}
for rep in range(3):
    for name in ("with", "without") if rep % 2 == 0 else ("without", "with"):
        took, seen, branches = read(with_rev if name == "with" else without, False)
        runs[name].append(took)
        hashes[name].add(seen)
        print(json.dumps({"rep": rep, "rev": name, "took": {k: round(v, 2) for k, v in took.items()}}), flush=True)
packs = len(glob.glob(f"{without}/.git/objects/pack/*.pack"))
version = subprocess.run(["git", "--version"], capture_output=True, text=True).stdout.strip()
for name, all in runs.items():
    median = {k: round(statistics.median(r[k] for r in all), 2) for k in all[0]}
    total = [round(sum(r.values()), 2) for r in all]
    print(json.dumps({"repo": repo, "git": version, "rev": name, "branches": branches, "packs": packs, "rev_files_removed": len(removed), "median_total": statistics.median(total), "totals": total, "median": median}), flush=True)
print(json.dumps({"repo": repo, "git": version, "same_output": hashes["with"] == hashes["without"] and len(hashes["with"]) == 1}), flush=True)
