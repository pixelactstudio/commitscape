# Fixture repositories and their worked values

Built by `cargo xtask fixtures --force` into `fixtures/` (gitignored — they are
regenerated, not committed). Every repository is deterministic: fixed authors,
fixed commit timestamps, fixed branch names. Rebuilding produces identical
object ids.

**These values are worked out by hand from the shape of each history.** Tests
assert these literals. A test that derives its expected value the way the
implementation does would pass forever regardless of correctness, so it must not
be written that way.

Commit *n* of a fixture is stamped at `2024-01-01T00:00:00Z + n days`. Day 0 is
the first commit.

---

## `linear` — 5 commits, no branches

| File | Churn | Last touched |
|---|---|---|
| `a.txt` | 5 | day 4 |
| `b.txt` | 2 | day 4 |
| `c.txt` | 1 | day 2 |

## `coupling` — exact Jaccard fractions

12 commits. Per-file commit counts (verified against `git rev-list --count`):

| File | Commits it appears in | Count |
|---|---|---|
| `src/a.txt` | 1,2,3,4,5 | 5 |
| `src/b.txt` | 1,2,3,6 | 4 |
| `pkg/c.txt` | 7,8,9,10,11 | 5 |
| `other/d.txt` | 7,8,9,10,12 | 5 |

| Pair | both | either | Jaccard | P(first\|second) | P(second\|first) | Cross-dir |
|---|---|---|---|---|---|---|
| (`src/a.txt`, `src/b.txt`) | 3 | 5+4−3 = 6 | **3/6 = 1/2** | 3/4 = 0.75 | 3/5 = 0.6 | no |
| (`pkg/c.txt`, `other/d.txt`) | 4 | 5+5−4 = 6 | **4/6 = 2/3** | 4/5 = 0.8 | 4/5 = 0.8 | **yes** |
| (`src/a.txt`, `pkg/c.txt`) | 0 | 10 | 0 | 0 | 0 | yes |

With a support threshold of 5, `src/b.txt` (count 4) is pruned, so the `(a,b)`
pair disappears entirely and `(c,d)` is the only surviving pair. This fixture
therefore tests the prune as well as the arithmetic.

## `ownership` — every identity form ADR-0006 must resolve

21 commits: one adds `.mailmap`, ten touch `alpha/`, ten touch `beta/`.
`.mailmap` contains:

```
Alice Example <alice@example.com> <alice@work.example.org>
```

| Directory | Author | Commits | Identity form |
|---|---|---|---|
| `alpha/` | Alice | 3 | `alice@example.com` — canonical |
| `alpha/` | Alice | 3 | `Alice@Example.COM` — rule 2, case-insensitive email |
| `alpha/` | Alice | 3 | `alice@work.example.org` — **mailmap only** |
| `alpha/` | Bob | 1 | — |
| `beta/` | Carol | 3 | `90210+carol@users.noreply.github.com` — rule 3 |
| `beta/` | Carol | 2 | `carol@users.noreply.github.com` — canonical |
| `beta/` | Bob | 5 | — |

Expected after full resolution:

- `alpha/`: Alice 9/10 = **90%**, Bob 1/10. Over the 80% line, so **bus factor 1**.
- `beta/`: Carol 5/10 = 50%, Bob 5/10 = 50%. **Bus factor 2**.

With the mailmap ignored, `alpha/` becomes Alice 6/10 = 60%, which is under the
line and yields bus factor 2. The mailmap is what moves the number, which is why
ADR-0006 puts it first.

Bus Factor is the fewest people who together hold more than 80%: 90% alone is
1; 50 + 50, and 60 + 30 (+ 10), are 2. The root holds all 21 commits: Alice 10
(counting the `.mailmap` commit), Bob 6, Carol 5. Alice and Bob together hold
16/21 = 76%, under the line, so the root's bus factor is 3.

## `renames` — exact rename mid-history

`old/path.txt` created (day 0), edited (days 1, 2), moved to `new/path.txt` with
byte-identical content (day 3), edited again (days 4, 5).

Verified: the move commit's raw diff is `R100` with blob `4cb29ea` on both sides.

- **With rename following:** one file identity, churn **6**, current path `new/path.txt`.
- **Without:** two files of churn 3 each, and `new/path.txt` looks newly created.

## `bulk` — one oversized commit

3 small commits touching `a.txt`, then 1 commit touching **60** files (`a.txt`
plus `gen/f000.txt`…`gen/f058.txt`).

At a bulk threshold of 50:

- Churn of `a.txt` = **3** (the bulk commit is excluded).
- Commits excluded as bulk = **1**, and this count must be visible in the UI.
- Staleness of `a.txt` = **day 3**, the bulk commit's day. Staleness counts bulk
  commits: a file that was touched was touched.

## `merges` — the frontier case from ADR-0002

```
day 0  main 0
day 1  main 1        <- side branches from here
day 2  side 2  (on side)
day 3  side 3  (on side)
day 4  main 4
day 5  main 5
day 6  merge side into main   (a merge commit)
```

Verified by `git log --all --date=short`: `side 2` and `side 3` are dated day 2
and day 3, while `main 5` is day 5.

**This is the fixture that proves the bug.** Index `main` when its tip is
`main 5`, then merge. The two `side` commits are now reachable but are *older*
than the recorded tip. A resume keyed on a single sha, or on a timestamp, misses
them and reports success. A frontier-set resume finds them.

Resuming from a frontier of `{main 5}` must yield exactly three commits, dated
day 2, day 3 and day 6.

Expected after indexing the full history: 7 commits, of which **1 is a merge**.

A merge records only what it introduced itself: the paths whose content differs
from every parent, which is what `git diff-tree -c` reports. This merge is
clean, so its changeset is empty.

| File | Commits touching it, merge included | Excluding merges, what churn reports | Last touched |
|---|---|---|---|
| `main.txt` | 4 | **4** | day 5 |
| `side.txt` | **2** | **2** | day 3 |

An earlier version of the walk diffed a merge against its first parent only.
That re-reports everything the merged branch changed, so `side.txt` showed 3.
On `rust-lang/rust` it made merge commits 71% of all stored changes while adding
nothing the branch commits did not already record. Recording only what differs
from every parent keeps the facts that are real (conflict resolutions, see
`conflict` below) and drops the replay.

## `stray`: an unmerged branch and a rebased copy of a commit

```
day 0  main 0   Alice   main.txt
day 1  main 1   Alice   main.txt     <- wip branches from here
day 2  wip 2    Carol   wip.txt      (on wip only)
day 3  notes 3  Bob     notes.txt    (on wip only)
day 4  main 4   Alice   main.txt
day 5  notes 3  Bob     notes.txt    (cherry-picked onto main: written day 3, committed day 5)
```

`main` is HEAD; `wip` is left unmerged. The Index holds all six commits; the
Mainline is the four `git rev-list main` lists. Expected over the Mainline,
anchored at day 5:

- Commits 4, merges 0; people 2 (Alice and Bob); left out: 2 commits and 1
  person (Carol, whose only commit is on `wip`).
- Churn: `main.txt` 3, `notes.txt` 1. `wip.txt` has none and no first or last
  change; `notes.txt` was first and last changed on day 5, when its copy
  reached `main`, not on day 3.
- Without the Mainline (every ref counted) `notes.txt` would show 2 commits
  and Carol would be one of 3 people.

## `conflict`: a merge that resolves a conflict and adds a file

```
day 0  main: add shared.txt ("base") and other.txt   <- topic branches from here
day 1  topic: shared.txt = "topic"
day 2  main:  shared.txt = "main"
day 3  merge topic into main: shared.txt = "resolved", and evil.txt added
```

The merge commit is built with `git commit-tree` so its tree is exactly the
resolution written above, with no conflict markers and no dependence on the
host's merge configuration.

Expected: 4 commits, 1 merge. The merge's changeset is exactly two entries:

| Path | Kind | Why |
|---|---|---|
| `shared.txt` | Modified | "resolved" matches neither parent ("main", "topic") |
| `evil.txt` | Added | present in neither parent |

`other.txt` is absent because it matches both parents.

| File | Commits touching it, merge included | Excluding merges |
|---|---|---|
| `shared.txt` | 4 | **3** |
| `other.txt` | 1 | 1 |
| `evil.txt` | 1 | 0 |

## `rhythm`: time zones, a rebase, and what messages say

Six commits, each dated in git's raw form so it carries its own time zone.
The fourth was written on 3 January and committed on 7 January, as a rebase
would leave it.

| # | Author | Written, on the author's clock | Zone | Committed (UTC) | Message |
|---|---|---|---|---|---|
| 1 | Alice | Mon 2024-01-01 09:15 | +05:30 | 01-01 03:45 | `feat: first page` |
| 2 | Alice | Tue 2024-01-02 23:40 | +05:30 | 01-02 18:10 | `fix(page): typo` |
| 3 | Bob | Sat 2024-01-06 02:05 | -07:00 | 01-06 09:05 | `docs: readme` |
| 4 | Alice | Wed 2024-01-03 14:00 | +00:00 | 01-07 10:00 | `refactor!: split page` |
| 5 | Bob | Sun 2024-01-07 12:00 | +00:00 | 01-07 12:00 | `Revert "docs: readme"` |
| 6 | Carol | Mon 2024-01-08 08:00 | +01:00 | 01-08 07:00 | `WIP` |

Expected, in committer-time order:

- Time zones, in minutes east of UTC: 330, 330, -420, 0, 0, 60.
- Commit kinds: Feature, Fix, Docs, Refactor, Revert, Other.
- Commit 4's author time is 3 days 20 hours before its committer time:
  -331,200 seconds.

Its pulse over all of history, anchored at the newest commit (Monday 8
January, 07:00 UTC). A commit counts on the day it landed on the Report
clock, and at the hour it was written. +05:30 and +00:00 carry two commits
each, and the newest of the four is on +00:00, so the Report clock is UTC:

- Commits landed on Monday 1, Tuesday 2, Saturday 6, Sunday 7 (two: commit
  4, rebased that morning, and commit 5) and Monday 8 January: 5 active
  days from 1 to 8 January.
- The longest streak is Saturday 6 to Monday 8: 3 days. The busiest day is
  Sunday 7, with 2 commits.
- Weekend commits: 2 (Saturday 02:05 and Sunday 12:00; commit 4 was written
  on a Wednesday). Night commits, 22:00 to 04:59: 2 (Tuesday 23:40 and
  Saturday 02:05).
- Every hour holds at most one commit, so the busiest hour is the earliest,
  02:00.

## `lines`: lines added and removed, and what is left out of them

Seven commits, days 0 to 6. Every line in `src/app.rs` is different from
every other, so there is one smallest diff and `git diff --numstat` agrees
with it.

| Day | Author | Change | Added | Removed |
|---|---|---|---|---|
| 0 | Alice | adds `src/app.rs`, `line 1` to `line 10` | 10 | 0 |
| 0 | Alice | adds `Cargo.lock`, 100 lines | 100 | 0 |
| 0 | Alice | adds `logo.png`, binary | not counted | not counted |
| 1 | Bob | `src/app.rs`: lines 3 and 4 replaced by two, three appended | 5 | 2 |
| 2 | Alice | `src/app.rs`: `line 9` and `line 10` deleted | 0 | 2 |
| 2 | Alice | `Cargo.lock`: 20 versions bumped | 20 | 20 |
| 3 | Bob | adds `docs/guide.md`, 6 lines | 6 | 0 |
| 3 | Bob | moves `src/app.rs` to `src/main.rs` unchanged | 0 | 0 |
| 4 | Alice | `src/main.rs`: all 11 lines reformatted | 11 | 11 |
| 5 | Bob | adds `.git-blame-ignore-revs`, naming day 4 | 2 | 0 |
| 6 | Alice | adds `gen/f00.txt` to `gen/f59.txt`, one line each | 60 | 0 |

After day 2, `src/app.rs` holds 13 − 2 = 11 lines: 10, then 10 − 2 + 2 + 3
= 13 on day 1, then 11.

What each person's lines count, over all of history, at a bulk threshold of
50 files, leaving out lockfiles, files that were not counted, commits named
in `.git-blame-ignore-revs` and Bulk Commits:

- **Alice: +10 −2.** Day 0's `src/app.rs`, day 2's two deletions. Not her
  `Cargo.lock` (a lockfile), not day 4 (ignored), not day 6 (60 files, a
  Bulk Commit).
- **Bob: +13 −2.** Day 1's +5 −2, day 3's +6 and a move of 0, day 5's +2.

With nothing left out, the line pass counts every change but merges: 10 +
100 + 5 + 20 + 6 + 11 + 2 + 60 = 214 added and 2 + 2 + 20 + 11 = 35 removed,
with `logo.png` the one change not counted, over 7 commits.

As the CLI runs it, at a bulk threshold of 50 files, it never counts Bulk
Commits, lockfiles or Generated Files: 10 + 5 + 6 + 0 + 11 + 2 = 34 added and
2 + 2 + 11 = 15 removed over 6 commits. Not counted: `logo.png`, both
`Cargo.lock` changes and the sixty files of day 6, 63 changes.

## `survival`: Surviving Lines, and what blame passes through

Thirteen commits, days 0 to 11, with one branch and its merge. Alice commits
once as `Alice@Example.COM`, the same Author Identity (rule 2). Carol is
`carol@users.noreply.github.com`. Every line is different from every
other, so each diff has one smallest answer. The tests use a bulk threshold
of **3 files**, which makes day 5 a Bulk Commit.

| Day | Author | Commit | Files |
|---|---|---|---|
| 0 | Alice | adds `src/core.rs` (`alpha` to `zeta`, 6 lines), `README.md` (4 lines), `Cargo.lock` (5 lines) | 3 |
| 1 | Bob | `src/core.rs`: `gamma`, `delta` become `bob_one`, `bob_two`; appends `bob_three` (+3 −2). Adds `src/util.rs`, `u1` to `u4` (+4) | 2 |
| 2 | Carol | adds `src/extra.rs`, `k1` to `k3` (+3); `README.md` +2; `Cargo.lock` 3 versions bumped | 3 |
| 3 | Alice (`Alice@Example.COM`) | moves `src/util.rs` to `lib/util.rs` unchanged | 1 |
| 4 | Carol | `lib/util.rs`: `u2` becomes `carol_two` (+1 −1) | 1 |
| 5 | Bob | **reformat, a Bulk Commit**: indents every line of `src/core.rs`, `lib/util.rs`, `src/extra.rs` by four spaces, appends `bob_four` to `src/core.rs`, appends a line to `README.md` | 4 |
| 6 | Carol | `src/core.rs`: `alpha`, `beta` indented with a tab instead, and a new line `// tabs from here on` after them (+3 −2) | 1 |
| 7 | Bob | adds `.git-blame-ignore-revs`: a comment and day 6's id, abbreviated to 12 characters (+2) | 1 |
| 8 | Carol, branch `side` from day 7 | `src/extra.rs`: appends `k4` (+1) | 1 |
| 9 | Alice, `main` | `lib/util.rs`: appends `u5` (+1) | 1 |
| 10 | Alice | merges `side`; each file matches one parent, so its Changeset is empty | 0 |
| 11 | Bob | moves `src/extra.rs` to `lib/extra.rs` and turns `k2` into `bob_k2`: a move with an edit, so a new File Identity, and a rename git's blame follows (score 42,187 of 60,000, over the 50% it needs) | 2 |

Blame at the head, with day 5 (Bulk) and day 6 (ignored) passed through. A
line a pass-through commit changed only in whitespace goes to the line it
came from; a line it added goes nowhere else and stays with it, as git's
"unblamable" lines do. Day 11's move is followed the way `git blame`
follows renames, by similarity:

| File at the head | Line | Goes to |
|---|---|---|
| `src/core.rs` | `alpha`, `beta` (tab) | day 6 changed only whitespace → day 5 changed only whitespace → **Alice**, day 0 |
| | `// tabs from here on` | added by day 6, nothing before it → **Carol**, day 6 |
| | `bob_one`, `bob_two`, `bob_three` | through day 5 → **Bob**, day 1 |
| | `epsilon`, `zeta` | through day 5 → **Alice**, day 0 |
| | `bob_four` | added by day 5, nothing before it → **Bob**, day 5 |
| `lib/util.rs` | `u1`, `u3`, `u4` | through day 5 and the move of day 3 → **Bob**, day 1 |
| | `carol_two` | through day 5 → **Carol**, day 4 |
| | `u5` | **Alice**, day 9 (the merge passes the file to `main`) |
| `lib/extra.rs` | `k1`, `k3` | through the move of day 11 and day 5 → **Carol**, day 2 |
| | `bob_k2` | **Bob**, day 11 |
| | `k4` | through the move, then the merge passes the file to `side` → **Carol**, day 8 |
| `.git-blame-ignore-revs` | both lines | **Bob**, day 7 |
| `README.md`, `Cargo.lock` | | not counted: a Prose File and a Generated File |

`git blame --ignore-revs-file` naming days 5 and 6 gives the same owner for
every one of these lines.

| Person | Surviving Lines | Lines added | Files blamed |
|---|---|---|---|
| Alice | 4 + 1 = **5** | 6 + 4 (`README.md`) + 1 = **11** | 2: `src/core.rs`, `lib/util.rs` |
| Bob | 4 + 3 + 1 + 2 = **10** | 3 + 4 + 2 + 4 = **13** | 4: those two, `lib/extra.rs` (day 11), `.git-blame-ignore-revs` |
| Carol | 1 + 1 + 3 = **5** | 3 + 2 (`README.md`) + 1 + 1 = **7** | 3: `src/core.rs`, `lib/util.rs`, and `lib/extra.rs`, which she never changed under that File Identity: it is blamed for her because day 11 moved her `src/extra.rs` into it |

Each person's oldest surviving line, by its commit's author time (day *n*
is 1704067200 + *n* × 86400):

| Person | Oldest | Line |
|---|---|---|
| Alice | day 0, **1704067200** | `alpha`, `beta`, `epsilon`, `zeta` |
| Bob | day 1, **1704153600** | `bob_one`, `bob_two`, `bob_three` |
| Carol | day 2, **1704240000** | `k1`, `k3` |

The 20 countable lines at the head (9 + 5 + 4 + 2) are all accounted for:
5 + 10 + 5. Lines added are Lines Changed: no lockfile, no Bulk Commit (day
5), no ignored commit (day 6), no merge; a Prose File's lines are added
lines, so Alice's and Carol's include `README.md`. Day 3 is a move and adds
nothing; day 11 is a move with an edit, which Lines Changed counts as a new
file of 4 lines and a deleted one.

At the default threshold of 50, day 5 is an ordinary commit and keeps every
line it touched: Bob holds `src/core.rs` but the tab comment (8 of 9),
`u1`, `carol_two`, `u3`, `u4`, `k1`, `bob_k2`, `k3` and
`.git-blame-ignore-revs`, so **Alice 1** (`u5`), **Bob 17**, **Carol 2**
(the comment and `k4`). Bob's lines added grow by day 5's 8 + 4 + 3 + 1 =
16, to **29**. The oldest surviving lines become Alice's `u5`, day 9
(**1704844800**), Bob's day 5 reformat (**1704499200**) and Carol's tab
comment, day 6 (**1704585600**).

## `tags` and `crafted`: what the engine service's goldens are read from

The engine service's golden answers (`apps/engine/tests/golden/`) were
written from the Site's TypeScript before it was deleted, for every fixture
above and these two; the engine's tests build each one's pack and compare
every answer. They are not worked by hand.

- `tags`: a clone of `merges` with its remote removed and three tags:
  `v1.0.0` on `HEAD~2`, `v1.1.0` annotated on `HEAD` (tagged day 30), and
  `tools-0.1.0` on `HEAD~1`, a family of its own.
- `crafted`: 67 commits from 2022-04-15 by five people (Ada under two
  addresses, a noreply login, a Bot, Cara), with pull request numbers in
  every form a subject carries one (`(#n)`, `Merge pull request #n`, seven
  and eight digits, two in one subject), names that sort differently by
  UTF-16 code unit (`é`, `𝒜`, `｡`), a binary, a symlink, a 30,000-line file,
  a lockfile, generated and vendored files, a Bulk Commit of 60 files, a
  merge of a branch, renames, a file moved away with a new one at its old
  path, a file deleted and added again, an empty commit, two commits in one
  second, and time zones from −11:00 to +14:00.

## Edge-case repositories

| Fixture | Shape | Required behaviour |
|---|---|---|
| `empty` | initialised, 0 commits | Clear message, clean exit |
| `detached` | HEAD detached onto the first of 2 commits | Works; indexes from the detached commit |
| `bare.git` | bare clone of `linear` | Works, or says plainly it needs a worktree for the HEAD pass |
| `shallow` | depth-1 clone of `linear` | Must report history as truncated, never present the truncated count as real |

None of these may panic or print a stack trace.
