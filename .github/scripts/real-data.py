#!/usr/bin/env python3
import argparse
import calendar
import datetime
import fnmatch
import json
import os
import re
import shutil
import subprocess
import sys
import tomllib
from types import SimpleNamespace

STABLE = re.compile(r"^v(\d+)\.(\d+)\.(\d+)$")
MAIN_STABLE = re.compile(r"^v?\d+\.\d+\.\d+$")
DAY = 86_400
ACTIVE_DAYS = 180
BULK = 50
AUTOMATION = {
    "action@github.com", "allcontributors", "ansibot", "awstools", "bors", "codecov", "dependabot", "dependabot-preview",
    "elasticsearchmachine", "github-actions", "greenkeeper", "imgbot", "mergify", "pre-commit-ci", "renovate", "snyk-bot",
}
LOCK_NAMES = {"npm-shrinkwrap.json", "go.sum", "go.work.sum", "package.resolved"}
GENERATED_DIRS = {"node_modules", "vendor", "third_party", "dist", ".next", "__snapshots__"}
WINDOWS = {"30d": 30, "90d": 90, "1y": 365, "all": None}


def git(repo, *args):
    return subprocess.run(["git", "-C", repo, *args], check=True, capture_output=True, text=True, errors="replace").stdout.strip()


def git_bytes(repo, *args):
    return subprocess.run(["git", "-C", repo, *args], check=True, capture_output=True).stdout


def count(repo, *revs):
    return int(git(repo, "rev-list", "--count", "--no-merges", *revs))


def month_index(t):
    d = datetime.datetime.fromtimestamp(t, datetime.timezone.utc)
    return d.year * 12 + d.month - 1


def month_start(m):
    return calendar.timegm((m // 12, m % 12 + 1, 1, 0, 0, 0))


def quarter_start(t):
    return month_start(month_index(t) // 3 * 3)


def rounded(x):
    return int(x + 0.5) if x >= 0 else -int(-x + 0.5)


def median(values):
    s = sorted(values)
    n = len(s)
    if n == 0:
        return None
    return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2


def bot_name(name):
    name = name.strip().lower()
    return name.endswith("[bot]") or name.endswith("-bot") or name in AUTOMATION


def is_bot(name, email):
    n, e = name.strip().lower(), email.strip().lower()
    return bot_name(n) or "[bot]@" in e or (" " in n and n.split()[-1] == "bot") or e in AUTOMATION


def deps_bot(who):
    who = who.strip().lower()
    local = who.split("@", 1)[0]
    return bot_name(who) or bot_name(local) or who in AUTOMATION or "[bot]" in local


def skipped_lines(path):
    path = path.lower()
    name = path.rsplit("/", 1)[-1]
    lock = name.endswith((".lock", ".lockb", "-lock.json", "-lock.yaml", ".lockfile")) or name in LOCK_NAMES
    dirs = path.split("/")[:-1]
    generated = (any(d in GENERATED_DIRS for d in dirs) or ".min." in name or name.endswith(".map") or ".generated." in name
                 or ".gen." in name or name.endswith(".snap") or name.endswith(".pb.go"))
    return lock or generated


def renamed_to(path):
    m = re.match(r"^(.*)\{(.*) => (.*)\}(.*)$", path)
    if m:
        return (m.group(1) + m.group(3) + m.group(4)).replace("//", "/")
    if " => " in path:
        return path.split(" => ", 1)[1]
    return path


class Commit:
    def __init__(self, sha, ct, at, name, email):
        self.sha, self.ct, self.at, self.name, self.email = sha, ct, at, name, email
        self.raw = []
        self.numstat = []
        self.renamed = set()
        self.moves = []
        self.changes = 0

    @property
    def bot(self):
        return is_bot(self.name, self.email)

    @property
    def bulk(self):
        return self.changes > BULK

    @property
    def files(self):
        return [path for _, _, _, path in self.raw]

    def settle(self):
        deleted = {}
        for status, old, _, path in self.raw:
            if status == "D":
                deleted.setdefault(old, []).append(path)
        pairs = 0
        for status, _, new, path in self.raw:
            if status == "A" and set(new) != {"0"} and deleted.get(new):
                old_path = deleted[new].pop()
                self.renamed.update([old_path, path])
                self.moves.append((old_path, path))
                pairs += 1
        self.changes = len(self.raw) - pairs


class History:
    """The non-merge commits HEAD reaches, as git tells them: their changes with only exact renames paired (as commitscape pairs them), and, when asked, their numstat."""

    def __init__(self, repo, numstat):
        self.repo = repo
        fmt = "--format=%x01%H%x1f%ct%x1f%at%x1f%aN%x1f%aE"
        self.commits = []
        args = ["log", "--no-merges", "--use-mailmap", "--no-renames", "--raw", "--no-abbrev", fmt, "HEAD"]
        if numstat:
            args.insert(4, "--numstat")
        for line in git(repo, *args).splitlines():
            if line.startswith("\x01"):
                sha, ct, at, name, email = line[1:].split("\x1f")
                self.commits.append(Commit(sha, int(ct), int(at), name, email))
            elif line.startswith(":") and self.commits:
                meta, path = line[1:].split("\t", 1)
                old_mode, new_mode, old, new, status = meta.split()[:5]
                if "160000" not in (old_mode, new_mode):
                    self.commits[-1].raw.append((status[0], old, new, path))
            elif "\t" in line and self.commits:
                a, r, path = line.split("\t", 2)
                self.commits[-1].numstat.append((None if a == "-" else int(a), None if r == "-" else int(r), path))
        for c in self.commits:
            c.settle()
        self.commits.sort(key=lambda c: (c.ct, c.sha))
        self.renamed_numstat = None
        if numstat:
            self.renamed_numstat = {}
            current = None
            for line in git(repo, "log", "--no-merges", "-M", "--numstat", "--format=%x01%H", "HEAD").splitlines():
                if line.startswith("\x01"):
                    current = self.renamed_numstat.setdefault(line[1:], [])
                elif line.strip() and current is not None:
                    a, r, path = line.split("\t", 2)
                    current.append((None if a == "-" else int(a), None if r == "-" else int(r), renamed_to(path)))
        self.ignored = set()
        ignore = os.path.join(repo, ".git-blame-ignore-revs")
        if os.path.exists(ignore):
            for line in open(ignore, encoding="utf-8", errors="replace"):
                line = line.split("#", 1)[0].strip()
                if re.fullmatch(r"[0-9a-f]{40}", line):
                    self.ignored.add(line)

    def within(self, frm, to):
        return [c for c in self.commits if (frm is None or frm <= c.ct) and c.ct <= to]

    def lines_of(self, c, renames=False):
        if c.bulk or c.sha in self.ignored:
            return None
        added = removed = 0
        for a, r, p in self.renamed_numstat.get(c.sha, []) if renames else c.numstat:
            if a is None or skipped_lines(p) or (not renames and p in c.renamed):
                continue
            added += a
            removed += r
        return added, removed


class Run:
    def __init__(self, args):
        self.args = args
        self.rows = []
        os.makedirs(args.out, exist_ok=True)

    def run(self, name, command, json_out=True):
        done = subprocess.run(command, capture_output=True, text=True)
        if done.returncode != 0:
            self.check(f"{name}: ran", "exit 0", f"exit {done.returncode}: {done.stderr.strip()[-300:]}", False)
            return None
        with open(os.path.join(self.args.out, f"{self.args.name}-{name}.json"), "w", encoding="utf-8") as f:
            f.write(done.stdout)
        return json.loads(done.stdout) if json_out else done.stdout

    def get(self, name, answer, lines=False):
        a = self.args
        command = [a.binary, "get", answer, a.repo, "--offline", "--anchor", str(a.anchor), "--cache-dir", a.cache]
        if not lines:
            command.append("--no-lines")
        return self.run(name, command)

    def check(self, what, expected, got, ok=None):
        if ok is None:
            ok = expected == got
        self.rows.append((self.args.name, what, str(expected), str(got), "pass" if ok else "FAIL"))

    def note(self, what, expected, got):
        self.rows.append((self.args.name, what, str(expected), str(got), "info"))

    def equal_lists(self, what, pairs):
        wrong = [f"{k}: {got} vs {want}" for k, want, got in pairs if want != got]
        self.check(f"{what} ({len(pairs)})", "all equal git", "all equal git" if not wrong else "; ".join(wrong[:6]))


def stable_on_head(repo):
    tags = [t for t in git(repo, "tag", "--merged", "HEAD").splitlines() if STABLE.match(t)]
    return sorted(tags, key=lambda t: tuple(int(n) for n in STABLE.match(t).groups()), reverse=True)


def newest_stable(repo):
    tags = stable_on_head(repo)
    return tags[0] if tags else None


def tag_time(repo, tag):
    return int(git(repo, "log", "-1", "--format=%ct", tag))


def window_from(a, label):
    days = WINDOWS[label]
    return None if days is None else a.anchor - days * DAY


def check_overview(r, a, h, lines):
    overview = r.get("overview-lines" if lines else "overview", "/api/overview?window=all", lines=lines)
    if not overview:
        return None
    every = h.within(None, a.anchor)
    if not lines:
        t = overview["totals"]
        r.check("overview: commits without merges", len(h.commits), t["commits"] - t["merges"])
        r.check("overview: merge commits = rev-list --merges HEAD", int(git(a.repo, "rev-list", "--count", "--merges", "HEAD")), t["merges"])
        quarters = overview["quarters"]
        pairs = [(q["quarter"], sum(1 for c in every if q["start"] <= c.ct <= q["end"]), q["commits"]) for q in quarters]
        r.equal_lists("overview quarters: commits per quarter = git log --no-merges in it", pairs)
        r.check("overview quarters: add up to every non-merge commit", len(every), sum(q["commits"] for q in quarters))
        humans = {(c.name.lower(), c.email.lower()) for c in every if not c.bot}
        r.note("overview quarters: people joined in all quarters / mailmapped (name, email) pairs of people in git", len(humans), sum(q["joined"] for q in quarters))
        files = len(git(a.repo, "ls-tree", "-r", "--name-only", "HEAD").splitlines())
        r.note("overview: files + generated/vendored/binary left out / git ls-tree HEAD", files, t["files"] + t.get("generated_files", 0))
        return overview
    lot = overview["lines_over_time"]
    r.check("overview lines: counted", True, lot["counted"])
    periods = lot["periods"]
    starts = [p["start"] for p in periods] + [None]
    counted = [(c, h.lines_of(c)) for c in every]
    counted = [(c, l) for c, l in counted if l is not None]
    commits_pairs, net_pairs, added_git, added_ours = [], [], 0, 0
    for i, p in enumerate(periods):
        end = starts[i + 1]
        inside = [(c, l) for c, l in counted if p["start"] <= c.ct and (end is None or c.ct < end)]
        commits_pairs.append((p["start"], len(inside), p["commits"]))
        net_pairs.append((p["start"], sum(l[0] - l[1] for _, l in inside), p["added"] - p["removed"]))
        added_git += sum(l[0] + l[1] for _, l in inside)
        added_ours += p["added"] + p["removed"]
    r.equal_lists("overview lines: counted commits per month = non-merge, non-Bulk commits in it", commits_pairs)
    r.equal_lists("overview lines: net lines per month = git numstat added - removed (lockfiles, generated left out)", net_pairs)
    off = abs(added_ours - added_git) / max(added_git, 1)
    r.check("overview lines: lines added + removed within 1% of git numstat --no-renames, exact renames paired (diffs may differ)", f"{added_git}", f"{added_ours} ({off:+.2%})", off <= 0.01)
    moved = [h.lines_of(c, renames=True) for c, _ in counted]
    moved = sum(l[0] + l[1] for l in moved if l)
    gap_git, gap_ours = added_git - moved, added_ours - moved
    r.check("overview lines: the gap to git numstat -M = the lines of files renamed with edits, counted as removed and added (exact renames only, ADR-0004), within 1%",
            f"{gap_git}", f"{gap_ours}", abs(gap_ours - gap_git) <= 0.01 * max(added_git, 1))
    last = periods[-1]["lines"] if periods else lot["before"]
    r.check("overview lines: the last running total = before + every net change", lot["before"] + sum(p["added"] - p["removed"] for p in periods), last)
    q = overview["quarters"]
    r.check("overview lines: quarters' net lines = the months' net lines", sum(p["added"] - p["removed"] for p in periods), sum(x["added"] - x["removed"] for x in q))
    return overview


def all_rows(r, name, path):
    rows, offset = [], 0
    while True:
        page = r.get(f"{name}-{offset}", f"{path}&top=1000&offset={offset}")
        if not page:
            return None, None
        rows += page["people"]
        total = page["lists"]["people"]["total"]
        offset += 1000
        if offset >= total or not page["people"]:
            return rows, page


CO_AUTHORED = re.compile(rb"^\s*co-authored-by:(.*)<([^>]*)>\s*$", re.IGNORECASE)


def co_authors_by_commit(repo):
    """Each non-merge commit's Co-authored-by trailer lines as git's raw messages hold them, mapped through the repository's mailmap with git check-mailmap: sha -> [(name, email)]."""
    out, pairs = {}, set()
    for record in git_bytes(repo, "log", "--no-merges", "--format=%x1e%H%x00%B", "HEAD").split(b"\x1e")[1:]:
        sha, _, body = record.partition(b"\x00")
        found = []
        for line in body.split(b"\n"):
            m = CO_AUTHORED.match(line)
            if m and b"@" in m.group(2):
                pair = (m.group(1).strip().decode("utf-8", "replace"), m.group(2).strip().decode("utf-8", "replace"))
                if pair not in found:
                    found.append(pair)
        if found:
            out[sha.decode()] = found
            pairs.update(found)
    pairs = sorted(pairs)
    mapped = {}
    for i in range(0, len(pairs), 100):
        chunk = pairs[i : i + 100]
        lines = git(repo, "check-mailmap", *[f"{n} <{e}>" for n, e in chunk]).splitlines()
        for (n, e), line in zip(chunk, lines):
            m = re.match(r"^(.*?)\s*<([^>]*)>$", line)
            mapped[(n, e)] = (m.group(1), m.group(2)) if m else (n, e)
    return {sha: [mapped[p] for p in found] for sha, found in out.items()}


def check_co_authors(r, a, h, people, humans, year):
    if people["lists"]["people"]["total"] > len(people["people"]):
        r.note("people 1y co-authors: rows the answer holds (the rest are cut, so the co-author checks are skipped)", people["lists"]["people"]["total"], len(people["people"]))
        return
    authored = sum(p["commits"] - p.get("co_authored", 0) for p in people["people"])
    r.check("people 1y: commits each person authored add up to git non-merge commits in the year by people (Bots aside)", len(humans), authored)
    trailers = co_authors_by_commit(a.repo)
    credits = 0
    for c in h.within(year, a.anchor):
        named = {e.lower() for n, e in trailers.get(c.sha, []) if not is_bot(n, e) and e.lower() != c.email.lower()}
        credits += len(named)
    ours = sum(p.get("co_authored", 0) for p in people["people"])
    r.note("people 1y co-authors: Co-authored-by addresses other than the author's (git, mailmapped) / co-authored credits", credits, ours)
    r.check("people 1y co-authors: co-authored credits are at most git's Co-authored-by addresses other than the author's (one person's addresses merge)", f"<= {credits}", ours, ours <= credits)


PERSONAL = {
    "126.com", "163.com", "aol.com", "fastmail.com", "foxmail.com", "gmail.com", "gmx.com", "gmx.de", "gmx.net", "googlemail.com",
    "hey.com", "hotmail.com", "icloud.com", "live.com", "mac.com", "mail.ru", "me.com", "msn.com", "naver.com", "outlook.com", "pm.me",
    "proton.me", "protonmail.com", "qq.com", "tutanota.com", "users.noreply.github.com", "web.de", "yahoo.com", "yandex.com",
    "yandex.ru", "ymail.com", "zoho.com",
}
PERSONAL_PROVIDERS = {"gmail", "googlemail", "hotmail", "live", "outlook", "yahoo", "ymail", "gmx", "yandex"}


def domain_of(email):
    if "@" not in email:
        return None
    d = email.strip().rstrip(">").rsplit("@", 1)[1].strip().rstrip(".").lower()
    return d if "." in d and re.fullmatch(r"[a-z0-9.-]+", d) else None


def personal(domain):
    if domain in PERSONAL:
        return True
    provider, _, country = domain.partition(".")
    parts = country.split(".")
    return provider in PERSONAL_PROVIDERS and len(parts) <= 2 and all(2 <= len(x) <= 3 for x in parts)


def check_affiliation(r, a, h):
    ours = r.get("affiliation", "/api/affiliation")
    if not ours:
        return
    since = a.anchor - 365 * DAY
    inside = [c for c in h.within(None, a.anchor) if c.ct > since and not c.bot]
    by_domain, left_out = {}, 0
    for c in inside:
        d = domain_of(c.email)
        if d is None or personal(d):
            left_out += 1
        else:
            by_domain[d] = by_domain.get(d, 0) + 1
    counted = sum(by_domain.values())
    elephant, held = None, 0
    if counted:
        elephant = 0
        for n in sorted(by_domain.values(), reverse=True):
            if 2 * held >= counted:
                break
            held += n
            elephant += 1
    share = round(left_out / len(inside), 3) if inside else 0.0
    r.check("affiliation: commits = git non-merge commits in the year by people (Bots aside)", len(inside), ours["commits"])
    r.note("affiliation: Elephant Factor, git counting each commit under its mailmapped address's domain / commitscape counting each person under the address they used most", elephant, ours.get("elephant"))
    near = elephant is not None and ours.get("elephant") is not None and abs(elephant - ours["elephant"]) <= 1
    r.check("affiliation: Elephant Factor within 1 of git's per-commit count", elephant, ours.get("elephant"), near or elephant == ours.get("elephant"))
    r.check("affiliation: commits left out (personal or no domain) within 5 points of git's per-commit share", share, ours.get("elephant_left_out"), abs(share - (ours.get("elephant_left_out") or 0)) <= 0.05)


def check_people(r, a, h, vitals):
    year = window_from(a, "1y")
    people = r.get("people-1y", "/api/people?window=1y&top=1000")
    if people:
        bus = people["bus_factor"]
        humans = [c for c in h.within(year, a.anchor) if not c.bot]
        r.check("people 1y bus factor: commits = git non-merge commits in the year by people (Bots aside)", len(humans), bus["commits"])
        held = [p["commits"] for p in bus["people"]]
        r.check("people 1y bus factor: held = the set's commits", sum(held), bus["held"])
        minimal = sum(held) > 0.8 * bus["commits"] and sum(held[:-1]) <= 0.8 * bus["commits"] if held else bus["commits"] == 0
        r.check("people 1y bus factor: the fewest people past 80%", True, minimal)
        top = sorted((p["commits"] - p.get("co_authored", 0) for p in people["people"]), reverse=True)[: len(held)]
        r.check("people 1y bus factor: the set is the people with most commits they authored", top, held)
        check_co_authors(r, a, h, people, humans, year)
        if vitals is not None:
            r.check("people 1y bus factor: its size = Vitals' Bus Factor", vitals.get("bus_factor"), len(bus["people"]))

    rows, page = all_rows(r, "people-all", "/api/people?window=all")
    if rows is None:
        return
    year = window_from(a, "1y")
    flow = page["flow"]
    months = flow["months"]
    total = page["lists"]["people"]["total"]
    r.check("people all: joined over every month = the people listed", total, sum(len(m["joined"]) for m in months))
    running, wrong = 0, []
    for m in months:
        running += len(m["joined"]) + len(m["returned"]) - len(m["went_quiet"])
        if running != m["active"]:
            wrong.append(f"{m['start']}: {m['active']} vs {running}")
    r.check("people all: Active each month = joined + came back - went quiet so far", "all equal", "all equal" if not wrong else "; ".join(wrong[:5]))
    year_people = r.get("people-1y-first", "/api/people?window=1y&top=1000")
    if year_people:
        known = {row["person"]["id"]: row["first"] for row in rows}
        timers = year_people["first_timers"]
        zone = 14 * 3600
        wrong = [t["person"]["id"] for t in timers if t["first"] < year or abs(known.get(t["person"]["id"], t["first"]) - t["first"]) > zone]
        missing = sorted(i for i, first in known.items() if first >= year + zone and i not in {t["person"]["id"] for t in timers})
        r.check(f"people 1y: first-timers = people whose first commit of all is in the year ({len(timers)})", "none wrong or missing", "none wrong or missing" if not wrong and not missing else f"wrong {wrong[:5]}, missing {missing[:5]}")
    if len(rows) < total:
        r.note("people all: rows the answer holds (the rest are cut, so per-month checks are skipped)", total, len(rows))
        return
    starts = [m["start"] for m in months]
    by_month = {}
    for row in rows:
        by_month[month_start(month_index(row["first"]))] = by_month.get(month_start(month_index(row["first"])), 0) + 1
    r.equal_lists("people all: joined per month = people whose first commit is in it", [(s, by_month.get(s, 0), len(m["joined"])) for s, m in zip(starts, months)])
    active = sum(1 for row in rows if row.get("state") == "active")
    r.check("people all: Active at the last month's end = rows Active at the end", active, months[-1]["active"] if months else 0)
    last_by = {}
    for c in h.within(None, a.anchor):
        if not c.bot:
            last_by[c.email.lower()] = c.ct
    r.note("people all: Active at the end / mailmapped emails with a commit in the last 180 days", sum(1 for t in last_by.values() if a.anchor - t <= ACTIVE_DAYS * DAY), active)


def check_activity(r, a, h):
    for label in ["1y", "all"]:
        act = r.get(f"activity-{label}", f"/api/activity?window={label}")
        if not act:
            continue
        inside = h.within(window_from(a, label), a.anchor)
        periods = act["over_time"]["periods"]
        sizes = act["sizes"]
        r.check(f"activity {label}: sizes count every non-merge commit in the Window", len(inside), sizes["commits"])
        r.check(f"activity {label}: the periods add up to it", len(inside), sum(p["commits"] for p in periods))
        r.check(f"activity {label}: Bulk Commits = commits touching more than {BULK} files", sum(1 for c in inside if c.bulk), sizes["bulk"])
        r.check(f"activity {label}: Bot commits = commits by Bots", sum(1 for c in inside if c.bot), sum(p["bots"] for p in periods))
        r.check(f"activity {label}: kinds add up to the commits in each period", True, all(sum(p["kinds"]) == p["commits"] for p in periods))
        r.check(f"activity {label}: the biggest commit = git's most changes in one commit (exact renames paired)", max((c.changes for c in inside), default=0), sizes["max"])


def check_person_activity(r, a, h):
    people = r.get("people-1y-top", "/api/people?window=1y&top=1&sort=-commits")
    if not people or not people["people"]:
        return
    top = people["people"][0]
    pid = top["person"]["id"]
    name = top["person"]["name"]
    act = r.get("activity-1y-person", f"/api/activity?window=1y&person={pid}")
    if not act:
        return
    names, emails, grown = {name.lower()}, set(), True
    noreply = re.compile(r"^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$")
    while grown:
        grown = False
        for c in h.commits:
            login = noreply.match(c.email.lower())
            if not c.bot and (c.name.lower() in names or c.email.lower() in emails or (login and login.group(1) in names)):
                grown |= c.name.lower() not in names or c.email.lower() not in emails
                names.add(c.name.lower())
                emails.add(c.email.lower())
    mine = [c for c in h.within(window_from(a, "1y"), a.anchor) if c.email.lower() in emails]
    total = sum(sum(day) for day in act["days"])
    r.check(f"activity 1y, Focus on {name}: commits = git log --no-merges --use-mailmap --author for every name, email and GitHub noreply login they used ({len(emails)} emails)", len(mine), total)
    r.check("activity 1y, Focus on one person: commits = the commits their People row says they authored", top["commits"] - top.get("co_authored", 0), total)


def check_file(r, a, h, lines):
    files = r.get("files-all", "/api/files?window=all&top=40")
    if not files:
        return
    picked = None
    for row in files["files"]:
        path = row["path"]
        plain = git(a.repo, "log", "--format=%H", "HEAD", "--", path).splitlines()
        followed = git(a.repo, "log", "--follow", "--format=%H", "HEAD", "--", path).splitlines()
        if plain == followed and git(a.repo, "ls-tree", "HEAD", "--", path):
            picked = path
            break
    if not picked:
        r.note("file: a file never renamed among the 40 most changed", "one", "none")
        return
    path = picked
    touching = [c for c in h.within(None, a.anchor) if path in c.files]
    counted = [c for c in touching if not c.bulk]
    answer = r.get("file" + ("-lines" if lines else ""), f"/api/file?path={path}&window=all&top=1000", lines=lines)
    if not answer:
        return
    r.check(f"file {path}: commits = git log --no-merges, Bulk Commits aside", len(counted), answer["lists"]["commits"]["total"])
    shas = [c.sha for c in sorted(counted, key=lambda c: (c.ct, c.sha), reverse=True)]
    r.check(f"file {path}: the listed commits are git's, newest first", shas[:1000], [c["id"] for c in answer["commits"]])
    owners = r.get("file-owners", f"/api/file?path={path}&window=all&list=owners&top=1000")
    if owners:
        r.check(f"file {path}: owners' commits = its commits by people (Bots aside)", sum(1 for c in counted if not c.bot), sum(o["commits"] for o in owners["owners"]))
        by = {}
        for c in counted:
            if not c.bot:
                by[c.email.lower()] = by.get(c.email.lower(), 0) + 1
        r.note(f"file {path}: top owner's commits / git shortlog's top mailmapped email", max(by.values(), default=0), owners["owners"][0]["commits"] if owners["owners"] else 0)
    if lines:
        size = answer["size"]
        text = git_bytes(a.repo, "show", f"HEAD:{path}")
        at_head = text.count(b"\n") + (0 if text.endswith(b"\n") or not text else 1)
        r.check(f"file {path}: size now = its lines at HEAD", at_head, size[-1]["lines"] if size else None)
        r.check(f"file {path}: size counts every non-merge commit touching it", len(touching), sum(p["commits"] for p in size))
        with_tag = [c for c in answer["commits"] if c.get("released")][:8]
        wrong = []
        for c in with_tag:
            held = [t for t in git(a.repo, "tag", "--contains", c["id"]).splitlines() if STABLE.match(t)]
            first = min((tag_time(a.repo, t) for t in held), default=None)
            names = [t for t in held if tag_time(a.repo, t) == first]
            if c["released"] not in names:
                wrong.append(f"{c['id'][:10]} {c['released']} vs {names}")
        r.check(f"file {path}: released in = first stable tag of git tag --contains ({len(with_tag)} commits)", "all equal git", "all equal git" if not wrong else "; ".join(wrong[:4]))


def check_commits(r, a, h):
    out = os.path.join(a.out, f"{a.name}-build")
    command = [a.binary, "build", a.repo, "--offline", "--no-lines", "--anchor", str(a.anchor), "--cache-dir", a.cache, "--out", out]
    done = subprocess.run(command, capture_output=True, text=True)
    if done.returncode != 0:
        r.check("build: written", "exit 0", f"exit {done.returncode}: {done.stderr.strip()[-300:]}", False)
        return
    with open(os.path.join(out, "commits.tsv"), encoding="utf-8", errors="replace") as f:
        rows = [line.split("\t") for line in f.read().splitlines()]
    ids = [row[0].lstrip("\\").lstrip("x") for row in rows]
    flags = [int(row[6]) for row in rows]
    on = {sha for sha, f in zip(ids, flags) if f & 8}
    head = set(git(a.repo, "rev-list", "HEAD").splitlines())
    r.check("commits: the default branch's commits = git rev-list HEAD", len(head), len(on), on == head)
    every = set(git(a.repo, "rev-list", "--all").splitlines())
    r.check("commits: every commit listed is one git holds", True, set(ids) <= every)
    times = {}
    for line in git(a.repo, "log", "--format=%H %ct %at %P", "HEAD").splitlines():
        sha, ct, at, *parents = line.split(" ")
        times[sha] = (int(ct), int(at), len(parents) > 1)
    wrong_landed = wrong_time = wrong_merge = 0
    for sha, row, f in zip(ids, rows, flags):
        if sha not in times:
            continue
        ct, at, merge = times[sha]
        wrong_landed += int(row[1]) != ct
        wrong_time += int(row[1]) + int(row[3]) != at
        wrong_merge += bool(f & 1) != merge
    r.check("commits: landed = committer time (%ct)", 0, wrong_landed)
    r.check("commits: times = author time (%at)", 0, wrong_time)
    r.check("commits: merge = more than one parent", 0, wrong_merge)
    r.note("commits: commits whose landing differs from their author day", "-", sum(1 for row in rows if int(row[1]) // DAY != (int(row[1]) + int(row[3])) // DAY))


GENERIC_NAMES = {"root", "ubuntu", "admin", "builder", "your name", "unknown", "user", "dev", "test", "github", "localhost"}


def folded(name):
    import unicodedata
    plain = "".join(ch for ch in unicodedata.normalize("NFKD", name) if not unicodedata.combining(ch))
    return " ".join(plain.lower().split())


def noreply_login(email):
    if email.endswith("@users.noreply.github.com"):
        return email[: -len("@users.noreply.github.com")].rsplit("+", 1)[-1]
    return None


class People:
    """People as commitscape joins Signatures offline (ADR-0011): one mailmapped email, one noreply login, one full name of two words or more, or a name or address naming exactly one login."""

    def __init__(self, commits):
        self.parent = {}
        sigs = {(c.name, c.email.lower()) for c in commits if not c.bot}
        for name, email in sigs:
            self.join(("e", email), ("e", email))
            login = noreply_login(email)
            if login:
                self.join(("e", email), ("l", login))
            full = folded(name)
            if len(full.split()) >= 2 and full not in GENERIC_NAMES:
                self.join(("e", email), ("n", full))
        logins = {}
        for key in list(self.parent):
            if key[0] == "l":
                logins.setdefault(key[1], set()).add(self.find(key))
        for name, email in sigs:
            if noreply_login(email):
                continue
            for word in {folded(name), email.split("@", 1)[0]}:
                if word in GENERIC_NAMES:
                    continue
                found = logins.get(word)
                if found and len(found) == 1:
                    self.join(("e", email), next(iter(found)))

    def find(self, key):
        self.parent.setdefault(key, key)
        while self.parent[key] != key:
            self.parent[key] = self.parent[self.parent[key]]
            key = self.parent[key]
        return key

    def join(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.parent[rb] = ra

    def of(self, c):
        return self.find(("e", c.email.lower()))

    def emails(self, person):
        return {k[1] for k in self.parent if k[0] == "e" and self.find(k) == person}


def identity(h, path, frm, to):
    """The commits in a range that touch one file, followed back as commitscape follows a file, in its order (commit time, then id): through exact renames; a file deleted and added again at its path stays the same file, while one created at a path another file moved away from is a different file."""
    names, created, out = {path}, set(), []
    for c in reversed(h.within(frm, to)):
        moved_from = {old for old, _ in c.moves}
        moved_to = {new for _, new in c.moves}
        away = moved_from & created & names
        if (set(c.files) & names) - away:
            out.append(c)
        names -= away
        created -= away
        for status, _, _, p in c.raw:
            if status == "A" and p in names and p not in moved_to:
                created.add(p)
            elif status == "D" and p not in moved_from:
                created.discard(p)
        for old, new in c.moves:
            if new in names:
                names.discard(new)
                created.discard(new)
                names.add(old)
    return out


def check_risk(r, a, h, label):
    year = window_from(a, label)
    risk = r.get(f"risk-{label}-top", f"/api/risk?window={label}&top=10")
    if not risk:
        return
    hot = risk["hotspots"]
    churn, lines, wrong = [], [], []
    for i, row in enumerate(hot):
        touching = [c for c in identity(h, row["path"], year, a.anchor) if not c.bulk]
        churn.append((row["path"], len(touching), row["churn"]))
        if len(touching) != row["churn"]:
            listed = r.get(f"risk-{label}-file-{i}", f"/api/file?path={row['path']}&window={label}&top=1000")
            if listed:
                ours, theirs = {c["id"] for c in listed["commits"]}, {c.sha for c in touching}
                r.note(f"risk {label} {row['path']}: commits only git / only commitscape lists", " ".join(sorted(theirs - ours)[:5]), " ".join(sorted(ours - theirs)[:5]))
        text = git_bytes(a.repo, "show", f"HEAD:{row['path']}")
        lines.append((row["path"], text.count(b"\n") + (0 if text.endswith(b"\n") or not text else 1), row["lines"]))
        if row["churn"] < 3:
            wrong.append(row["path"])
    r.equal_lists(f"risk {label} top Hotspots: Churn = git log non-merge, non-Bulk commits in the Window touching the file (exact renames followed)", churn)
    r.equal_lists(f"risk {label} top Hotspots: lines = the file's lines at HEAD", lines)
    scores = [row["churn"] * row["lines"] for row in hot]
    r.check(f"risk {label} top Hotspots: ranked by Churn times lines, each with Churn of 3 or more", True, scores == sorted(scores, reverse=True) and not wrong)
    pair = next((p for p in risk.get("coupling", [])), None)
    if pair is None:
        r.note(f"risk {label} coupling: a coupled pair to check", "one", "none")
        return
    first = {c.sha for c in identity(h, pair["first"], year, a.anchor) if not c.bulk}
    second = {c.sha for c in identity(h, pair["second"], year, a.anchor) if not c.bulk}
    r.check(f"risk {label} coupling {pair['first']} + {pair['second']}: changed together = git log commits touching both", len(first & second), pair["together"])


def check_vitals(r, a, h, vitals, people_all):
    trailers = co_authors_by_commit(a.repo)
    named = [(c, SimpleNamespace(name=n, email=e, bot=False)) for c in h.within(None, a.anchor) for n, e in trailers.get(c.sha, []) if not is_bot(n, e)]
    people = People(h.commits + [co for _, co in named])
    humans = [c for c in h.within(None, a.anchor) if not c.bot]
    last = {}
    for c in humans:
        p = people.of(c)
        last[p] = max(last.get(p, 0), c.ct)
    authored = sum(1 for t in last.values() if a.anchor - t <= ACTIVE_DAYS * DAY)
    for c, co in named:
        p = people.of(co)
        last[p] = max(last.get(p, 0), c.ct)
    active = sum(1 for t in last.values() if a.anchor - t <= ACTIVE_DAYS * DAY)
    if people_all is not None:
        months = people_all["flow"]["months"]
        ours = months[-1]["active"] if months else 0
        r.check("vitals: Active people (joined as commitscape joins them, non-merge commits in the last 180 days) are at least those who authored one and at most those who authored or co-authored one", f"{authored} to {active}", ours, authored <= ours <= active)
    if vitals is None:
        return
    quarter = {}
    for c in h.within(window_from(a, "90d"), a.anchor):
        if not c.bot:
            quarter[people.of(c)] = quarter.get(people.of(c), 0) + 1
    r.check("vitals: Maintainers = people with 3 or more non-merge commits in the last 90 days", sum(1 for n in quarter.values() if n >= 3), len(vitals["maintainers"]))
    year = {}
    for c in h.within(window_from(a, "1y"), a.anchor):
        if not c.bot:
            year[people.of(c)] = year.get(people.of(c), 0) + 1
    counts = sorted(year.values(), reverse=True)
    total, held, size = sum(counts), 0, 0
    for n in counts:
        if held > 0.8 * total:
            break
        held += n
        size += 1
    r.check("vitals: Bus Factor = the fewest people past 80% of the year's non-merge commits, from git shortlog -sne --no-merges --since", size or None, vitals.get("bus_factor"))


def check_pages(r, a, h, vitals):
    every = h.within(None, a.anchor)
    humans = [c for c in every if not c.bot]
    year = window_from(a, "1y")
    inside = h.within(year, a.anchor)
    before = h.within(year - 365 * DAY, year - 1)
    land = r.get("landscape-1y", "/api/landscape?window=1y")
    if land:
        river, hills = land["river"], land["hills"]
        r.check("landscape 1y: commits, and those of the year before = git non-merge commits", (len(inside), len(before)), (land["now"]["commits"], land["before"]["commits"]))
        r.check("landscape 1y: the river's commits = git non-merge commits by people (Bots aside)", sum(1 for c in inside if not c.bot), river["commits"])
        drawn = sum(p["commits"] for p in river["rows"]) + (river["others"] or {"commits": 0})["commits"]
        r.check("landscape 1y: people drawn, the others and the months add up to the river", [river["commits"]] * 3, [drawn, sum(b["commits"] for b in river["bands"]), sum(m["of"] for m in river["led"])])
        r.check("landscape 1y: hills count commits that are no Bulk Commit", sum(1 for c in inside if not c.bulk), hills["commits"])
        r.check("landscape 1y: each hill's periods add up to its commits", True, all(sum(f["counts"]) == f["commits"] for f in hills["rows"]))
        for f in hills["rows"][:3]:
            touching = sum(1 for c in inside if not c.bulk and any(x.startswith(f["path"]) and not skipped_lines(x) for x in c.files))
            r.note(f"landscape 1y: commits touching {f['path']} by the paths of their day (git) / by where the files are now", touching, f["commits"])
        r.note("landscape 1y: place, passed, busiest", "", json.dumps([hills["place"], hills["passed"], hills["busiest"]]))
        if vitals:
            r.check("landscape 1y: Bus Factor = Vitals'", vitals.get("bus_factor"), river["bus_factor"])
    outline = r.get("outline", "/api/outline")
    if outline:
        r.check("outline: commits, last year, year before = git non-merge commits", (len(every), len(inside), len(before)), (outline["commits"], outline["year"]["commits"], outline["year_before"]["commits"]))
        r.check("outline: last commit by a person", max(c.ct for c in humans), outline["last_commit"])
        start = outline["weeks_start"]
        r.note("outline: commits of 156 weeks (git by UTC committer time / by Landing Day)", sum(1 for c in every if c.ct >= start), sum(outline["weeks"]))
        r.note("outline: an area whose owner left", "", json.dumps(outline["left_behind"])[:400])
    signs = r.get("signs", "/api/signs")
    if signs:
        last = signs["points"][-1]
        r.check("signs: commits of the last year", sum(1 for c in every if c.ct > a.anchor - 365 * DAY), last["commits"])
        if vitals:
            r.check("signs: Bus Factor and code without an Active owner = Vitals'", (vitals.get("bus_factor"), round(1 - vitals["knowledge"]["active_share"], 3)), (last["bus_factor"], last["without_active"]))
    crowd = r.get("crowd-all", "/api/crowd?window=all")
    if crowd:
        people = People(h.commits)
        made = {}
        for c in humans:
            made[people.of(c)] = made.get(people.of(c), 0) + 1
        r.check("crowd: people who made a commit, and the most any made", (len(made), max(made.values())), (crowd["people"], crowd["lives"][0]["commits"]))
        r.check("crowd: Active, Quiet and Gone are everyone, and so are those who came each year", [crowd["people"]] * 3, [crowd["active"] + crowd["quiet"] + crowd["gone"], sum(y["joined"] for y in crowd["years"]), sum(y["came"] for y in crowd["cohorts"])])
        r.check("crowd: everyone who is Gone left in some year", crowd["gone"], sum(y["left"] for y in crowd["years"]))
        r.check("crowd: each life's weeks add up to its commits", True, all(sum(p["counts"]) == p["commits"] for p in crowd["lives"]))
    days = r.get("days-1y", "/api/days?window=1y")
    if days:
        r.check("days 1y: the days, and the months, add up to the year's commits", [len(inside)] * 2, [sum(days["commits"]), sum(m["commits"] for m in days["months"])])
    waiting = r.get("waiting-1y", "/api/waiting?window=1y")
    tag = newest_stable(a.repo)
    if waiting and tag:
        r.check("waiting 1y: there is a stable release", True, waiting["released"])
        r.note(f"waiting 1y: commits waiting now / rev-list --no-merges {tag}..HEAD", count(a.repo, f"{tag}..HEAD"), waiting["now"])
        r.check("waiting 1y: the last day ends where it is now", waiting["now"], waiting["counts"][-1])
    falls = r.get("falls", "/api/falls")
    if falls and vitals:
        k = vitals["knowledge"]
        r.check("falls: code lines, and those with no Active main owner = Vitals'", (k["lines"], k["lines"] - k["active"]), (falls["lines"], falls["nobody"]))
    ages = r.get("ages", "/api/ages")
    overview = r.get("overview-ages", "/api/overview?window=1y&top=1")
    if ages and overview:
        whole = overview["totals"]["code_lines"]
        r.check("ages: every code line has a year, but for files only a merge brought (0.1%)", whole, ages["total"], 0 <= whole - ages["total"] <= whole / 1000)
        r.check("ages: the years add up", ages["total"], sum(ages["lines"]))
    folders = r.get("folders-1y", "/api/folders?window=1y")
    if folders:
        top = folders["folders"][0]
        one = r.get("folder-1y", f"/api/folder?window=1y&path={top['path']}")
        if one:
            r.check(f"folder 1y {top['path']}: the same lines, files and commits as its row", (top["lines"], top["files"], top["commits"]), (one["lines"], one["files"], one["commits"]))
    files = r.get("files-busiest", "/api/files?window=1y&top=1&roles=code")
    if files and files["files"]:
        path = files["files"][0]["path"]
        facts = r.get("file-facts-1y", f"/api/file/facts?window=1y&path={path}")
        if facts:
            touching = identity(h, path, None, a.anchor)
            r.check(f"file facts {path}: its counted commits in the year", sum(1 for c in touching if c.ct >= year and not c.bulk), facts["commits"])
            r.check(f"file facts {path}: its last commit", touching[0].sha, facts["last"]["sha"])
            moved = any(path in move for c in h.within(None, a.anchor) for move in c.moves)
            first = (touching[-1].sha, facts["first"]["sha"])
            if moved:
                r.note(f"file facts {path}: its first commit, for a file that moved", *first)
            else:
                r.check(f"file facts {path}: its first commit", *first)


def measured(r, name, command):
    done = subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
    err = done.stderr.read()
    _, status, usage = os.wait4(done.pid, 0)
    if status != 0:
        r.check(f"{name}: ran", "exit 0", f"status {status}: {err.strip()[-300:]}", False)
        return False
    r.note(f"{name}: seconds of CPU, peak MB", "", f"{usage.ru_utime + usage.ru_stime:.1f} s, {usage.ru_maxrss / 1024:.0f} MB")
    return True


def check_stored(r, a):
    """Builds a pack and works out its stored answers as the Builder does, and says what they cost and how large each is."""
    import gzip
    out = os.path.join(a.out, f"{a.name}-build")
    pack, screens = os.path.join(out, "pack.bin"), os.path.join(out, "screens.json")
    if not measured(r, "stored: build", [a.binary, "build", "--offline", "--no-lines", "--cache-dir", a.cache, "--out", out, "--", a.repo]):
        return
    if not measured(r, "stored: screens", [a.binary, "screens", pack, "--out", screens]):
        return
    answers = json.load(open(screens, encoding="utf-8"))
    whole = open(screens, "rb").read()
    r.note("stored: all answers, KB plain and gzipped", "", f"{len(whole) // 1024} KB, {len(gzip.compress(whole, 6)) // 1024} KB")
    for key, value in sorted(answers.items()):
        text = json.dumps(value, separators=(",", ":")).encode()
        r.note(f"stored: {key} KB plain and gzipped", "", f"{len(text) / 1024:.1f} KB, {len(gzip.compress(text, 6)) / 1024:.1f} KB")
    shutil.rmtree(out, ignore_errors=True)


def share_size(binary, repo, cache):
    """Shares a Report with a site of its own that takes nothing, and gives the bytes it was asked to take, or what `share` said."""
    import http.server
    import threading
    asked = []

    class Site(http.server.BaseHTTPRequestHandler):
        def do_POST(self):
            asked.append(json.loads(self.rfile.read(int(self.headers["content-length"])))["bytes"])
            self.send_response(503)
            self.send_header("content-length", "0")
            self.end_headers()

        def log_message(self, *_):
            pass

    site = http.server.HTTPServer(("127.0.0.1", 0), Site)
    threading.Thread(target=site.serve_forever, daemon=True).start()
    env = {**os.environ, "COMMITSCAPE_SITE": f"http://127.0.0.1:{site.server_port}"}
    done = subprocess.run([binary, "share", "--yes", "--no-open", "--offline", "--cache-dir", cache, repo], capture_output=True, text=True, env=env)
    site.shutdown()
    return asked[0] if asked else done.stderr.strip()[-300:]


def check_share(r, a):
    size = share_size(a.binary, a.repo, a.cache)
    r.check("share: a Shared Report fits the Site's 25 MB", "at most 26214400 bytes", size, isinstance(size, int) and size <= 25 << 20)


def check_ages(r, a):
    out = r.run("surviving-everyone", [a.binary, "surviving", "--everyone", "--offline", "--cache-dir", a.cache, "--budget-seconds", "900", "--", a.repo])
    overview = r.get("overview-lines-now", "/api/overview?window=1y&top=1")
    if not out or not overview:
        return
    ages = out["ages"]
    r.check("ages by line: counted for every code line at HEAD", ("lines", overview["totals"]["code_lines"]), (ages["by"], ages["total"]))
    r.note("ages by line: lines by year", "", json.dumps(dict(zip(ages["years"], ages["lines"]))))


def check_surviving(r, a, h, people_all):
    if not people_all:
        return
    top = max(people_all, key=lambda row: row["commits"])
    files = r.get("files-classes", "/api/files?window=all&top=1000&roles=all")
    if not files:
        return
    if files["lists"]["files"]["total"] > len(files["files"]):
        r.note("surviving: files at HEAD to blame", "all listed", "cut")
        return
    out = r.run("surviving", [a.binary, "surviving", a.repo, "--person", str(top["person"]["id"]), "--offline", "--cache-dir", a.cache, "--budget-seconds", "600"])
    if not out:
        return
    got = out["people"][0]
    people = People(h.commits)
    person = next((people.of(c) for c in h.commits if not c.bot and folded(c.name) == folded(top["person"]["name"])), None)
    emails = people.emails(person) if person else set()
    ignore = os.path.join(a.out, f"{a.name}-ignore-revs")
    with open(ignore, "w", encoding="utf-8") as f:
        for c in h.commits:
            if c.bulk or c.sha in h.ignored:
                f.write(c.sha + "\n")
    lines = 0
    for row in files["files"]:
        if row["class"] != "source":
            continue
        blamed = git(a.repo, "blame", "--line-porcelain", "--ignore-revs-file", ignore, "HEAD", "--", row["path"])
        lines += sum(1 for line in blamed.splitlines() if line.startswith("author-mail ") and line[12:].strip("<>").lower() in emails)
    off = abs((got.get("surviving") or 0) - lines) / max(lines, 1)
    r.check(f"surviving {top['person']['name']}: Surviving Lines within 1% of git blame --line-porcelain on the source files at HEAD, Bulk Commits and ignored revisions passed through",
            lines, f"{got.get('surviving')} ({off:+.2%})", got.get("status") == "counted" and off <= 0.01)


def check_releases(r, a):
    releases = r.get("releases", "/api/releases?top=1000")
    r.get("releases-every-tag", "/api/releases?top=1000&family=all&channel=all")
    repo = a.repo
    if not releases:
        return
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

    times = sorted(int(git(repo, "log", "-1", "--format=%ct", t)) for t in git(repo, "tag", "--list").splitlines() if MAIN_STABLE.match(t))
    times = [t for t in times if t <= a.anchor]
    events, last = [], None
    for t in times:
        if last is None or t - last >= DAY:
            events.append(t)
        last = t
    year = [t for t in events if t > a.anchor - 365 * DAY]
    gap = lambda ev: None if len(ev) < 2 else rounded(median([(y - x) / DAY for x, y in zip(ev, ev[1:])]))
    s = releases["summary"]
    r.check("releases summary: release events (stable X.Y.Z tags, v or not, a day apart)", len(events), s["events"])
    r.check("releases summary: events in the last year", len(year), s["in_year"])
    r.check("releases summary: typical gap in the last year", gap(year), s["typical_gap_days"])
    r.check("releases summary: typical gap over the whole history", gap(events), s["typical_gap_days_all"])
    r.check("releases summary: stable events per year add up to the events", s["events"], sum(y["stable"] for y in s["years"]))
    r.check("releases summary: stable tags per year add up to the stable tags", len(times), sum(y["stable_tags"] for y in s["years"]))
    if times:
        r.check("releases summary: days since the last stable tag", (a.anchor - times[-1]) // DAY, s["since_last_days"])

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


def codeowners_match(pattern, path):
    directory = pattern.endswith("/")
    core = pattern.rstrip("/")
    anchored = core.startswith("/") or "/" in core
    core = core.lstrip("/")
    if not core:
        return True
    pat = core.split("/")
    parts = path.split("/")

    def walk(ps, xs):
        if not ps:
            return bool(xs) and pat[-1] != "*"
        if ps[0] == "**":
            return any(walk(ps[1:], xs[i:]) for i in range(len(xs) + 1))
        if not xs or not fnmatch.fnmatchcase(xs[0], ps[0]):
            return False
        if len(ps) == 1 and len(xs) == 1:
            return not directory
        return walk(ps[1:], xs[1:])

    return walk(pat, parts) if anchored else any(walk(pat, parts[i:]) for i in range(len(parts)))


def check_codeowners(r, a, h):
    copy = os.path.join(a.out, f"{a.name}-owners-clone")
    shutil.rmtree(copy, ignore_errors=True)
    subprocess.run(["git", "clone", "--quiet", a.repo, copy], check=True)
    every = h.within(None, a.anchor)
    by = {}
    for c in every:
        if not c.bot:
            by.setdefault(c.email.lower(), []).append(c.ct)
    top = max(by, key=lambda e: len(by[e]))
    quiet = min(by, key=lambda e: (max(by[e]), e))
    rules = [
        ("*", [top]),
        ("*.md", ["nobody@example.invalid"]),
        ("/.github/", ["@example/automation"]),
        ("tests/", [quiet]),
        ("/src/*", [top, quiet]),
        ("docs/*", []),
    ]
    text = "# made by the real-data check\n" + "".join(f"{p} {' '.join(o)}\n".replace(" \n", "\n") for p, o in rules)
    os.makedirs(os.path.join(copy, ".github"), exist_ok=True)
    with open(os.path.join(copy, ".github", "CODEOWNERS"), "w", encoding="utf-8") as f:
        f.write(text)
    subprocess.run(["git", "-C", copy, "add", ".github/CODEOWNERS"], check=True)
    subprocess.run(["git", "-C", copy, "-c", "user.name=check", "-c", "user.email=check@example.invalid", "commit", "--quiet", "-m", "codeowners", "--date", f"@{a.anchor - DAY}"], check=True, env={**os.environ, "GIT_COMMITTER_DATE": f"@{a.anchor - DAY}"})
    command = [a.binary, "codeowners", copy, "--compare", "--format", "json", "--window", "all", "--offline", "--anchor", str(a.anchor), "--no-cache"]
    c = r.run("codeowners-compare", command)
    if not c:
        return
    files = git(copy, "ls-tree", "-r", "--name-only", "HEAD").splitlines()
    covered = 0
    for path in files:
        owner = None
        for pattern, owners in rules:
            if codeowners_match(pattern, path):
                owner = owners
        covered += bool(owner)
    r.check("codeowners compare: the rules read", len(rules), c["rules"])
    r.check("codeowners compare: files at HEAD", len(files), c["files"])
    r.check("codeowners compare: files a rule with owners covers (GitHub's matching)", covered, c["covered"])
    r.check("codeowners compare: owners named nowhere in the history", 1, c["unknown"])
    r.check("codeowners compare: teams", 1, c["teams"])
    last = max(by[quiet])
    expected_not_active = (a.anchor - last > ACTIVE_DAYS * DAY) + (a.anchor - max(by[top]) > ACTIVE_DAYS * DAY)
    r.check("codeowners compare: people named who are not Active (by their last commit)", expected_not_active, c["not_active"])
    shutil.rmtree(copy, ignore_errors=True)


def declared(path, blob):
    if blob is None:
        return {}
    text = blob.decode("utf-8", errors="replace")
    out = {}
    if path.rsplit("/", 1)[-1] == "Cargo.toml":
        try:
            manifest = tomllib.loads(text)
        except tomllib.TOMLDecodeError:
            return {}

        def section(table):
            for key, spec in (table or {}).items():
                if isinstance(spec, str):
                    out.setdefault(("cargo", key), spec)
                elif isinstance(spec, dict):
                    if "path" in spec or "git" in spec:
                        continue
                    out.setdefault(("cargo", spec.get("package", key)), spec.get("version", "") if isinstance(spec.get("version", ""), str) else "")

        def sections(table):
            for name in ["dependencies", "dev-dependencies", "build-dependencies"]:
                if isinstance(table.get(name), dict):
                    section(table[name])

        sections(manifest)
        for target in (manifest.get("target") or {}).values():
            if isinstance(target, dict):
                sections(target)
        shared = (manifest.get("workspace") or {}).get("dependencies")
        if isinstance(shared, dict):
            section(shared)
        return out
    for line in text.splitlines():
        line = line.lstrip()
        while line.startswith("- "):
            line = line[2:].lstrip()
        if not line.startswith("uses:"):
            continue
        value = line[5:].split(" #", 1)[0].strip().strip("\"'")
        if value.startswith("./") or value.startswith("docker://") or "@" not in value:
            continue
        target, reference = value.rsplit("@", 1)
        parts = target.split("/")
        if len(parts) < 2 or not parts[0] or not parts[1] or not reference:
            continue
        out.setdefault(("actions", f"{parts[0]}/{parts[1]}".lower()), reference)
    return out


def manifest_kind(path):
    name = path.rsplit("/", 1)[-1]
    skipped = any(p in {"node_modules", "vendor", "third_party", "fixtures", "testdata", "__fixtures__", "examples", "example"} for p in path.split("/"))
    if skipped:
        return False
    workflow = (name.endswith((".yml", ".yaml")) and path.startswith(".github/workflows/") and path.count("/") == 2) or name in ("action.yml", "action.yaml")
    return name == "Cargo.toml" or workflow


def check_deps(r, a):
    deps = r.run("deps-offline", [a.binary, "deps", a.repo, "--offline", "--format", "json", "--anchor", str(a.anchor), "--cache-dir", a.cache])
    if not deps:
        return
    h = deps["history"]
    r.check("deps history: read", True, h["read"])
    repo = a.repo
    log = git(repo, "log", "--no-merges", "--no-renames", "--raw", "--no-abbrev", "--format=%x01%H%x1f%ct%x1f%an%x1f%ae", "HEAD", "--",
              ":(glob)**/Cargo.toml", ":(glob).github/workflows/*.yml", ":(glob).github/workflows/*.yaml", ":(glob)**/action.yml", ":(glob)**/action.yaml")
    commits = []
    for line in log.splitlines():
        if line.startswith("\x01"):
            sha, at, name, email = line[1:].split("\x1f")
            commits.append({"at": int(at), "name": name, "email": email, "files": []})
        elif line.startswith(":") and commits:
            meta, path = line[1:].split("\t", 1)
            fields = meta.split()
            if manifest_kind(path):
                blob = lambda oid: None if set(oid) == {"0"} else oid
                commits[-1]["files"].append((path, blob(fields[2]), blob(fields[3])))
    own = set()
    for path in git(repo, "ls-tree", "-r", "--name-only", "HEAD").splitlines():
        if path.rsplit("/", 1)[-1] == "Cargo.toml" and manifest_kind(path):
            try:
                name = tomllib.loads(git(repo, "show", f"HEAD:{path}")).get("package", {}).get("name")
            except tomllib.TOMLDecodeError:
                name = None
            if name:
                own.add(("cargo", name))
    cache = {}

    def read(oid):
        if oid is None:
            return None
        if oid not in cache:
            cache[oid] = git_bytes(repo, "cat-file", "blob", oid)
        return cache[oid]

    holders = {}
    totals = {"commits": 0, "added": 0, "removed": 0, "bumps": 0, "bot_bumps": 0}
    for c in reversed([c for c in commits if c["files"]]):
        touched, held_before, bumped = set(), set(), set()
        files = [(path, {k: v for k, v in declared(path, read(before)).items() if k not in own}, {k: v for k, v in declared(path, read(after)).items() if k not in own}) for path, before, after in c["files"]]
        paths = {path for path, _, _ in files}
        for path, was, now in files:
            for name, wanted in now.items():
                old = was.get(name)
                if old and wanted and old != wanted:
                    bumped.add(name)
            for name in list(was) + list(now):
                if name in was or any(p not in paths for p in holders.get(name, ())):
                    held_before.add(name)
                touched.add(name)
        for path, was, now in files:
            for name in list(was) + list(now):
                held = holders.setdefault(name, set())
                if name in now:
                    held.add(path)
                else:
                    held.discard(path)
        holds = lambda n: bool(holders.get(n))
        added = [n for n in touched if n not in held_before and holds(n)]
        removed = [n for n in touched if n in held_before and not holds(n)]
        if not added and not removed and not bumped:
            continue
        totals["commits"] += 1
        totals["added"] += len(added)
        totals["removed"] += len(removed)
        totals["bumps"] += len(bumped)
        if deps_bot(c["email"]) or deps_bot(c["name"]):
            totals["bot_bumps"] += len(bumped)
    for key in ["commits", "added", "removed", "bumps", "bot_bumps"]:
        r.check(f"deps history: {key} = the manifests' git log -p, read again", totals[key], h[key])
    at_head = {}
    for path in git(repo, "ls-tree", "-r", "--name-only", "HEAD").splitlines():
        if manifest_kind(path):
            at_head.update({k: v for k, v in declared(path, git_bytes(repo, "show", f"HEAD:{path}")).items() if k not in own})
    r.check("deps history: added - removed = the dependencies the manifests declare at HEAD", len(at_head), h["added"] - h["removed"])
    r.check("deps: packages listed = the dependencies declared at HEAD", len(at_head), len(deps["packages"]))


def check_deps_network(r, a):
    if not os.environ.get("GITHUB_TOKEN"):
        r.note("deps over the network: asked", "a GITHUB_TOKEN", "none, not asked")
        return
    deps = r.run("deps-network", [a.binary, "deps", a.repo, "--format", "json", "--anchor", str(a.anchor), "--cache-dir", a.cache])
    if not deps:
        return
    packages = deps["packages"]
    s = deps["summary"]
    r.check("deps network: OSV was asked", "read", deps.get("osv"))
    r.check("deps network: the summary counts every package", len(packages), s["total"])
    r.check("deps network: priorities add up to the packages", len(packages), sum(x["count"] for x in s["by_priority"]))
    known = [p for p in packages if p.get("latest")]
    r.check("deps network: most packages have a latest version from their registry", f">= 80% of {len(packages)}", len(known), len(known) >= 0.8 * len(packages))
    acting = [p for p in packages if p.get("priority") == "act"]
    r.check("deps network: every package to act on says why", True, all(p.get("reasons") for p in acting))
    current = [p for p in packages if p.get("resolved") and p.get("latest") and p["resolved"].lstrip("v") == p["latest"].lstrip("v")]
    r.check(f"deps network: a package at its latest version is current ({len(current)})", True, all(p["behind"]["level"] == "current" for p in current))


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
    p.add_argument("--lines", action="store_true")
    p.add_argument("--deps", action="store_true")
    p.add_argument("--surviving", action="store_true")
    p.add_argument("--rows", required=True)
    a = p.parse_args()
    r = Run(a)
    repo = a.repo
    h = History(repo, numstat=a.lines)
    times = [c.ct for c in h.commits]
    commits = len(times)

    stats = r.get("stats", "/api/stats")
    if stats:
        r.check("stats: commits on the default branch = rev-list --no-merges HEAD", commits, stats["commits"])
        month = sum(1 for t in times if a.anchor - 30 * DAY <= t <= a.anchor)
        r.check("stats: commits in the last 30 days", month, stats["commits_30d"])

    check_overview(r, a, h, lines=False)
    if a.lines:
        check_overview(r, a, h, lines=True)

    for label in ["1y", "all"]:
        check_risk(r, a, h, label)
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

    check_releases(r, a)

    if a.off_branch:
        release = r.get("release-off-branch", f"/api/release?tag={a.off_branch}")
        if release:
            r.check(f"release {a.off_branch}: base", a.off_branch_base, release.get("base"))
            r.check(f"release {a.off_branch}: commits = rev-list --no-merges base..tag", count(repo, f"{a.off_branch_base}..{a.off_branch}"), release.get("commits"))

    vitals = r.get("vitals", "/api/vitals")
    if vitals is not None:
        r.check("vitals: answered", True, True)
    check_people(r, a, h, vitals)
    check_affiliation(r, a, h)
    flow = r.get("people-flow", "/api/people?window=all&top=1")
    check_vitals(r, a, h, vitals, flow)
    if a.surviving:
        every, _ = all_rows(r, "people-every", "/api/people?window=all")
        check_surviving(r, a, h, every)
    people = r.get("people-90d", "/api/people?window=90d")
    if people is not None:
        quarter = sum(1 for t in times if a.anchor - 90 * DAY <= t <= a.anchor)
        r.note("people 90d: people listed / git non-merge commits in 90 days", quarter, people["lists"]["people"]["total"])

    check_pages(r, a, h, vitals)
    check_stored(r, a)
    check_share(r, a)
    if a.surviving:
        check_ages(r, a)
    check_activity(r, a, h)
    check_person_activity(r, a, h)
    check_file(r, a, h, lines=a.lines)
    check_commits(r, a, h)
    check_codeowners(r, a, h)
    if a.deps:
        check_deps(r, a)
        check_deps_network(r, a)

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
