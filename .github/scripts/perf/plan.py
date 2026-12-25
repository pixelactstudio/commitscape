import json
import subprocess

REPOS = {
    "hexyl": ("sharkdp/hexyl", "small"),
    "react": ("facebook/react", "small"),
    "rust": ("rust-lang/rust", "large"),
    "linux": ("torvalds/linux", "huge"),
}
said = subprocess.run(["git", "log", "-1", "--format=%B"], check=True, capture_output=True, text=True).stdout
asked = next((line[6:].split() for line in said.splitlines() if line.startswith("Bench:")), [])
given = dict(word.split("=", 1) if "=" in word else (word, "") for word in asked)
names = lambda key: [n for n in given.get(key, "").split(",") if n]
engine = [{"name": n, "url": f"https://github.com/{REPOS[n][0]}", "scale": REPOS[n][1]} for n in names("engine")]
stack = [{"name": n, "clone": "sharkdp/hexyl" if n == "github" else REPOS[n][0]} for n in names("stack")]
for key, value in {
    "rust": json.dumps("rust" in given),
    "web": json.dumps("web" in given),
    "binaries": json.dumps(bool(engine or stack)),
    "engine": json.dumps(engine),
    "stack": json.dumps(stack),
    "skip": given.get("skip", ""),
    "only": given.get("only", ""),
    "filter": json.dumps("filter" in given),
    "old": json.dumps("old" in given),
}.items():
    print(f"{key}={value}")
