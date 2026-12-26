import glob
import json
import os
import shutil
import statistics
import subprocess
import sys
import time

repo, work = sys.argv[1], sys.argv[2]
url = f"https://github.com/{repo}.git"
base = {**os.environ, "LC_ALL": "C", "GIT_TERMINAL_PROMPT": "0"}


def fresh(name):
    path = f"{work}/{name}"
    shutil.rmtree(path, ignore_errors=True)
    return path


os.makedirs(work, exist_ok=True)
source = fresh("source")
subprocess.run(["git", "clone", "--quiet", "--bare", "--filter=blob:none", "--", url, source], env=base, check=True)
pack = f"{work}/whole.pack"
shutil.copy(max(glob.glob(f"{source}/objects/pack/*.pack"), key=os.path.getsize), pack)

tuned = (["-c", "pack.writeReverseIndex=false"], {"GLIBC_TUNABLES": "glibc.malloc.hugetlb=1"})
variants = {
    "as cloned": ([], {}, ["--promisor"]),
    "tuned": (*tuned, ["--promisor"]),
    "without --promisor": ([], {}, []),
}
took = {name: [] for name in variants}
for rep in range(3):
    order = list(variants) if rep % 2 == 0 else list(reversed(list(variants)))
    for name in order:
        config, extra, promisor = variants[name]
        target = fresh("target")
        subprocess.run(["git", "init", "--quiet", "--bare", target], env=base, check=True)
        os.sync()
        with open(pack, "rb") as data:
            started = time.time()
            subprocess.run(
                ["git", *config, "-c", "pack.threads=4", f"--git-dir={target}", "index-pack", "--stdin", "--fix-thin", *promisor],
                env={**base, **extra},
                stdin=data,
                stdout=subprocess.DEVNULL,
                check=True,
            )
            took[name].append(round(time.time() - started, 2))
for name, all in took.items():
    print(json.dumps({"repo": repo, "git": subprocess.run(["git", "--version"], capture_output=True, text=True).stdout.strip(), "option": name, "median": statistics.median(all), "all": all}), flush=True)

found = subprocess.run(["git", "--version"], capture_output=True, text=True).stdout.strip()
for rep in range(3):
    for name in ("as cloned", "tuned") if rep % 2 == 0 else ("tuned", "as cloned"):
        config, extra = tuned if name == "tuned" else ([], {})
        target = fresh("target")
        os.sync()
        started = time.time()
        subprocess.run(
            ["git", *config, "-c", "pack.threads=4", "clone", "--quiet", "--no-checkout", "--filter=blob:none", "--", url, target],
            env={**base, **extra},
            check=True,
        )
        print(json.dumps({"repo": repo, "git": found, "option": f"clone {name}", "rep": rep, "s": round(time.time() - started, 2)}), flush=True)
