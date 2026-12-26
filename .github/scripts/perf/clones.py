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

variants = {
    "as cloned": ([], {}),
    "no reverse index": (["-c", "pack.writeReverseIndex=false"], {}),
    "no fsync": (["-c", "core.fsync=none"], {}),
    "huge pages": ([], {"GLIBC_TUNABLES": "glibc.malloc.hugetlb=1"}),
    "no reverse index, huge pages": (["-c", "pack.writeReverseIndex=false"], {"GLIBC_TUNABLES": "glibc.malloc.hugetlb=1"}),
}
took = {name: [] for name in variants}
for rep in range(5):
    order = list(variants) if rep % 2 == 0 else list(reversed(list(variants)))
    for name in order:
        config, extra = variants[name]
        target = fresh("target")
        subprocess.run(["git", "init", "--quiet", "--bare", target], env=base, check=True)
        os.sync()
        with open(pack, "rb") as data:
            started = time.time()
            subprocess.run(
                ["git", *config, "-c", "pack.threads=4", f"--git-dir={target}", "index-pack", "--stdin", "--fix-thin", "--promisor"],
                env={**base, **extra},
                stdin=data,
                stdout=subprocess.DEVNULL,
                check=True,
            )
            took[name].append(round(time.time() - started, 2))
for name, all in took.items():
    print(json.dumps({"repo": repo, "option": name, "median": statistics.median(all), "all": all}), flush=True)
