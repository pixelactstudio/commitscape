#!/usr/bin/env python3
import argparse
import json
import os
import re
import subprocess
import sys

STABLE = re.compile(r"^v(\d+)\.(\d+)\.(\d+)$")
DAY = 86_400


def git(repo, *args):
    return subprocess.run(["git", "-C", repo, *args], check=True, capture_output=True, text=True).stdout.strip()


def count(repo, *revs):
    return int(git(repo, "rev-list", "--count", "--no-merges", *revs))


class Run:
    def __init__(self, args):
        self.args = args
        self.rows = []
        os.makedirs(args.out, exist_ok=True)

    def get(self, name, answer):
        a = self.args
        command = [a.binary, "get", answer, a.repo, "--offline", "--no-lines", "--anchor", str(a.anchor), "--cache-dir", a.cache]
        done = subprocess.run(command, capture_output=True, text=True)
        if done.returncode != 0:
            self.check(f"get {answer}", "an answer", f"exit {done.returncode}: {done.stderr.strip()[:200]}", False)
            return None
        with open(os.path.join(a.out, f"{a.name}-{name}.json"), "w", encoding="utf-8") as f:
            f.write(done.stdout)
        return json.loads(done.stdout)

    def check(self, what, expected, got, ok=None):
        if ok is None:
            ok = expected == got
        self.rows.append((self.args.name, what, str(expected), str(got), "pass" if ok else "FAIL"))

    def note(self, what, expected, got):
        self.rows.append((self.args.name, what, str(expected), str(got), "info"))


def stable_on_head(repo):
    tags = [t for t in git(repo, "tag", "--merged", "HEAD").splitlines() if STABLE.match(t)]
    return sorted(tags, key=lambda t: tuple(int(n) for n in STABLE.match(t).groups()), reverse=True)


def newest_stable(repo):
    tags = stable_on_head(repo)
    return tags[0] if tags else None


def tag_time(repo, tag):
    return int(git(repo, "log", "-1", "--format=%ct", tag))


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--name", required=True)
    p.add_argument("--repo", required=True)
    p.add_argument("--binary", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--cache", required=True)
    p.add_argument("--anchor", type=int, required=True)
    p.add_argument("--off-branch", default=None)
    p.add_argument("--off-branch-base", default=None)
    p.add_argument("--summary", default=None)
    p.add_argument("--rows", required=True)
    a = p.parse_args()
    r = Run(a)
    repo = a.repo

    times = [int(t) for t in git(repo, "log", "--no-merges", "--format=%ct", "HEAD").splitlines() if t]
    commits = len(times)
    merges = int(git(repo, "rev-list", "--count", "--merges", "HEAD"))

    stats = r.get("stats", "/api/stats")
    if stats:
        r.check("stats: commits on the default branch = rev-list --no-merges HEAD", commits, stats["commits"])
        month = sum(1 for t in times if a.anchor - 30 * DAY <= t <= a.anchor)
        r.check("stats: commits in the last 30 days", month, stats["commits_30d"])

    overview = r.get("overview", "/api/overview?window=all")
    if overview:
        t = overview["totals"]
        r.check("overview: commits without merges", commits, t["commits"] - t["merges"])
        r.check("overview: merge commits = rev-list --merges HEAD", merges, t["merges"])

    risk = r.get("risk-1y", "/api/risk?window=1y")
    if risk:
        year = sum(1 for t in times if a.anchor - 365 * DAY <= t <= a.anchor)
        r.note("risk 1y: summary commits (bulk commits left out) / git non-merge commits", year, risk["summary"]["commits"])
        r.check("risk 1y: lists say their totals", True, all("total" in v for v in risk["lists"].values()))

    trend = r.get("risk-trend", "/api/risk/trend")
    if trend:
        wrong = []
        for point in trend["points"]:
            expected = sum(1 for t in times if point["start"] <= t <= point["end"])
            if expected != point["commits"]:
                wrong.append(f"{point['quarter']} {point['commits']} vs {expected}")
        r.check(f"trend: commits per quarter ({len(trend['points'])} quarters)", "all equal git", "all equal git" if not wrong else "; ".join(wrong[:5]))
        r.check("trend: quarters add up to every commit", commits, sum(p["commits"] for p in trend["points"]))

    files = r.get("files", "/api/files?window=1y")
    if files:
        at_head = len(git(repo, "ls-tree", "-r", "--name-only", "HEAD").splitlines())
        r.note("files: rows in the file table / files in git ls-tree HEAD", at_head, files["lists"]["files"]["total"])

    releases = r.get("releases", "/api/releases?top=1000")
    r.get("releases-every-tag", "/api/releases?top=1000&family=all&channel=all")
    if releases:
        wrong = []
        rows = releases["tags"]
        for row in rows:
            expected = count(repo, f"{row['base']}..{row['name']}") if row["base"] else count(repo, row["name"])
            if expected != row["commits"]:
                wrong.append(f"{row['name']} {row['commits']} vs {expected}")
        r.check(f"releases: each range = rev-list --no-merges base..tag ({len(rows)} stable tags)", "all equal git", "all equal git" if not wrong else "; ".join(wrong[:5]))
        base = newest_stable(repo)
        u = releases.get("unreleased") or {}
        r.check("unreleased: base is the newest stable tag on HEAD", base, u.get("base"))
        if base:
            r.check(f"unreleased: commits since {base}", count(repo, f"{base}..HEAD"), u.get("commits"))

        older = stable_on_head(repo)
        if older:
            pick = older[min(10, len(older) - 1)]
            sha = git(repo, "rev-list", "--no-merges", "--skip=3", "-1", pick)
            held = [t for t in git(repo, "tag", "--contains", sha).splitlines() if STABLE.match(t)]
            first = min((tag_time(repo, t) for t in held), default=None)
            firsts = sorted(t for t in held if tag_time(repo, t) == first)
            released = r.get("released", f"/api/released?sha={sha}")
            if released:
                got = (released.get("stable") or {}).get("name")
                r.check(f"released in: {sha[:10]} first stable tag of git tag --contains", " or ".join(firsts), got, got in firsts)

    if a.off_branch:
        release = r.get("release-off-branch", f"/api/release?tag={a.off_branch}")
        if release:
            r.check(f"release {a.off_branch}: base", a.off_branch_base, release.get("base"))
            r.check(f"release {a.off_branch}: commits = rev-list --no-merges base..tag", count(repo, f"{a.off_branch_base}..{a.off_branch}"), release.get("commits"))

    vitals = r.get("vitals", "/api/vitals")
    if vitals is not None:
        r.check("vitals: answered", True, True)
    people = r.get("people-90d", "/api/people?window=90d")
    if people is not None:
        quarter = sum(1 for t in times if a.anchor - 90 * DAY <= t <= a.anchor)
        r.note("people 90d: people listed / git non-merge commits in 90 days", quarter, people["lists"]["people"]["total"])

    with open(a.rows, "a", encoding="utf-8") as f:
        for row in r.rows:
            f.write(json.dumps(row) + "\n")
    failed = [row for row in r.rows if row[4] == "FAIL"]
    for row in r.rows:
        print(" | ".join(row))
    return 1 if failed else 0


def summary(rows_file, out):
    rows = [json.loads(line) for line in open(rows_file, encoding="utf-8") if line.strip()]
    failed = sum(1 for row in rows if row[4] == "FAIL")
    lines = [f"## Real data: {'pass' if failed == 0 else f'{failed} failed'}", "", "| Repository | Check | git | commitscape | Result |", "|---|---|---|---|---|"]
    for row in rows:
        lines.append("| " + " | ".join(c.replace("|", "\\|") for c in row) + " |")
    with open(out, "a", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    return 1 if failed else 0


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "summary":
        sys.exit(summary(sys.argv[2], sys.argv[3]))
    sys.exit(main())
