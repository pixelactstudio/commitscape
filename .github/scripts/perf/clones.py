import json
import os
import shutil
import subprocess
import sys
import threading
import time

repo, work = sys.argv[1], sys.argv[2]
url = f"https://github.com/{repo}.git"


def env(*extra, trace=None):
    config = [
        ("fetch.writeCommitGraph", "true"),
        ("core.commitGraph", "true"),
        ("gc.auto", "0"),
        ("maintenance.auto", "false"),
        ("pack.threads", str(os.cpu_count())),
        *extra,
    ]
    found = {**os.environ, "LC_ALL": "C", "GIT_TERMINAL_PROMPT": "0", "GIT_CONFIG_COUNT": str(len(config))}
    for i, (key, value) in enumerate(config):
        found[f"GIT_CONFIG_KEY_{i}"] = key
        found[f"GIT_CONFIG_VALUE_{i}"] = value
    if trace:
        found["GIT_TRACE2_EVENT"] = trace
    return found


def fresh(name):
    path = f"{work}/{name}"
    shutil.rmtree(path, ignore_errors=True)
    return path


def timed(args, cwd=None, extra=(), trace=None):
    started = time.time()
    ran = subprocess.run(["git", *args], cwd=cwd, env=env(*extra, trace=trace), capture_output=True)
    return {"s": round(time.time() - started, 2), "code": ran.returncode}


def clone(dir, filter="blob:none", **how):
    return timed(["clone", "--quiet", "--no-checkout", f"--filter={filter}", "--", url, dir], **how)


def slow(trace):
    names, found = {}, []
    for line in open(trace):
        e = json.loads(line)
        key = (e.get("sid"), e.get("child_id"))
        if e["event"] == "child_start":
            names[key] = " ".join(e["argv"][:4])
        if e["event"] == "child_exit" and e["t_rel"] > 0.2:
            found.append(f"child {names.get(key, '?')}: {e['t_rel']:.2f}")
        if e["event"] == "region_leave" and e["t_rel"] > 0.2:
            found.append(f"{e.get('category')}/{e.get('label')} depth {e['sid'].count('/')}: {e['t_rel']:.2f}")
    return found


def row(option, rep, result):
    print(json.dumps({"repo": repo, "option": option, "rep": rep, **result}), flush=True)


os.makedirs(work, exist_ok=True)
for rep in (1, 2):
    for option, extra in (("builder env", ()), ("no reverse index", (("pack.writeReverseIndex", "false"),))):
        trace = f"{work}/trace-{rep}-{len(extra)}.json"
        result = clone(fresh("one"), extra=extra, trace=trace)
        row(option, rep, {**result, "slow": slow(trace)})
    beside = {}
    thread = threading.Thread(target=lambda: beside.update(commits=clone(fresh("commits"), "tree:0")))
    thread.start()
    blobless = clone(fresh("one"))
    thread.join()
    authors = timed(["log", "--all", "--format=%H%x09%ct%x09%aE"], cwd=f"{work}/commits")
    row("blobless beside commits-only", rep, {"blobless": blobless, "commits": beside["commits"], "authors": authors})
