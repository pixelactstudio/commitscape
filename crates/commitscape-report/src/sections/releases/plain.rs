#![allow(clippy::indexing_slicing)]

use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap, HashSet};

use commitscape_core::{
    AuthorId, CommitKind, CommitMeta, FileId, Index, LineDelta, Oid, ParentTable, NO_PARENT,
};
use commitscape_index::source::RawChangeKind::{Added, Modified};
use commitscape_index::{index_from_scratch, mainline, parent_table, ScriptedRepo};
use commitscape_metrics::{Analysis, Coupling, Options};

use super::super::{answer_in, Fresh, ToValue};
use super::*;
use crate::api::{kinds_read, Shared};
use crate::lists::{self, Ask};

const DAY0: i64 = 1_704_067_200;

struct Keeping<'s>(&'s Store);

impl Held for Keeping<'_> {
    fn shared(&self, a: &Analysis<'_>) -> Arc<Shared> {
        Fresh.shared(a)
    }

    fn coupling(&self, a: &Analysis<'_>) -> Arc<Coupling> {
        Fresh.coupling(a)
    }

    fn store(&self) -> Option<&Store> {
        Some(self.0)
    }
}

struct Dice(u64);

impl Dice {
    fn roll(&mut self, sides: usize) -> usize {
        self.0 = self
            .0
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        (self.0 >> 33) as usize % sides.max(1)
    }

    fn one<'s, T: ?Sized>(&mut self, of: &[&'s T]) -> &'s T {
        of[self.roll(of.len())]
    }
}

struct Made {
    index: Index,
    bits: Vec<u8>,
    arrival: Vec<Option<i64>>,
    parents: ParentTable,
    tags: Vec<(String, String)>,
    times: Vec<(String, i64)>,
    lines: bool,
}

const PEOPLE: [(&str, &str); 6] = [
    ("Ann", "ann@example.com"),
    ("Bob", "bob@example.com"),
    ("Cat", "cat@example.com"),
    ("Dan", "dan@example.com"),
    ("Eve", "eve@example.com"),
    ("dependabot[bot]", "bot@example.com"),
];

const PATHS: [&[u8]; 9] = [
    b"README.md",
    b"Cargo.lock",
    b"src/a.rs",
    b"src/core/a.rs",
    b"src/core/deep/b.rs",
    b"src/parser/p.rs",
    b"docs/guide/a.md",
    b"docs/b.md",
    b"lib/x/y/z.rs",
];

const SUBJECTS: [&str; 16] = [
    "feat(Parser)!: a parser (#12)",
    "fix(core): a bug (#7)",
    "docs: a guide",
    "perf: faster",
    "[DevTools] Fix the tree",
    "[devtools] Tweak the panel",
    "mm/slab: Add a cache",
    "Tweak the build",
    "BREAKING: drop the old API",
    "Revert \"docs: a guide\"",
    "Revert \"mm/slab: Add a cache\" (#13)",
    "Revert \"never written\"",
    "chore(deps): bump things to 1.2",
    "note: kept",
    "",
    "Update things",
];

const FAMILIES: [&str; 4] = ["v", "tools-", "@scope/pkg@", "cli-v"];

fn made(dice: &mut Dice, commits: usize, tags: usize) -> Made {
    let mut repo = ScriptedRepo::new();
    let mut time = DAY0;
    for n in 1..=commits as u32 {
        if n > 1 && dice.roll(4) == 0 {
            repo = repo.at(dice.roll(n as usize - 1) as u32 + 1);
        }
        time += dice.roll(3) as i64 * 40_000 - if dice.roll(6) == 0 { 90_000 } else { 0 };
        let who = PEOPLE[dice.roll(PEOPLE.len())];
        let mut paths: Vec<&[u8]> = (0..dice.roll(4)).map(|_| dice.one(&PATHS)).collect();
        paths.sort_unstable();
        paths.dedup();
        let changes: Vec<(&[u8], _, Oid)> = paths
            .into_iter()
            .map(|p| {
                let kind = if dice.roll(2) == 0 { Added } else { Modified };
                (p, kind, Oid([n as u8; 20]))
            })
            .collect();
        repo = if n > 2 && dice.roll(3) == 0 {
            let other = dice.roll(n as usize - 1) as u32 + 1;
            repo.merge(time, who, other, &changes)
                .said("Merge branch 'x'")
        } else {
            let subject = dice.one(&SUBJECTS);
            repo.commit(time, who, &changes).said(subject)
        };
    }
    let mut index = match index_from_scratch(&repo) {
        Ok(i) => i,
        Err(never) => match never {},
    };
    let line = match mainline(&repo, &index) {
        Ok(m) => m,
        Err(never) => match never {},
    };
    let mut parents = match parent_table(&repo, &index) {
        Ok(p) => p,
        Err(never) => match never {},
    };
    if dice.roll(5) == 0 {
        for p in parents.parents.iter_mut() {
            if dice.roll(8) == 0 {
                *p = NO_PARENT;
            }
        }
    }
    if dice.roll(6) == 0 {
        parents = ParentTable::default();
    }
    let lines = dice.roll(3) > 0;
    for ch in index.changes.vec_mut() {
        if lines && dice.roll(3) > 0 {
            ch.set_lines(Some(LineDelta {
                added: dice.roll(50) as u32,
                removed: dice.roll(9) as u32,
            }));
        }
    }
    let (mut bits, mut arrival) = (line.bits, line.arrival);
    if dice.roll(12) == 0 {
        bits.fill(0);
        arrival.fill(None);
        index.head_commit = None;
    }
    let mut named: Vec<(String, String)> = Vec::new();
    let mut times = Vec::new();
    for _ in 0..tags {
        let name = match dice.roll(12) {
            0 => format!("nightly{}", dice.roll(9)),
            1 => format!("v0.0.0-experimental-{}", dice.roll(9)),
            2 => format!("v{}.{}", dice.roll(3), dice.roll(9)),
            3 => format!("v{}.{}.0.{}", dice.roll(3), dice.roll(3), dice.roll(9)),
            _ => format!(
                "{}{}.{}.{}{}",
                dice.one(&FAMILIES),
                dice.roll(3),
                dice.roll(4),
                dice.roll(4),
                dice.one(&["", "", "", "-rc.1", "-rc.10", "-rc.2", "-beta"])
            ),
        };
        if named.iter().any(|(n, _)| *n == name) {
            continue;
        }
        let at = &index.commits[dice.roll(index.commits.len())];
        let commit = match dice.roll(15) {
            0 => "ff".repeat(20),
            1 => "zz".to_string(),
            _ => at.id.to_hex(),
        };
        if commitscape_core::is_release(&name) && dice.roll(9) > 0 {
            times.push((name.clone(), at.time));
        }
        named.push((name, commit));
    }
    Made {
        index,
        bits,
        arrival,
        parents,
        tags: named,
        times,
        lines,
    }
}

fn input(m: &Made) -> Input<'_> {
    Input {
        index: &m.index,
        anchor: m.index.commits.last().map_or(0, |c| c.time) + 3 * DAY,
        options: Options::default(),
        releases: &m.times,
        release_commits: &m.tags,
        mainline: &m.bits,
        arrival: (&m.arrival).into(),
        parents: &m.parents,
        lines_counted: m.lines,
        commit_link: Some("https://github.com/acme/rocket/commit/"),
        colours: Cow::Owned(HashMap::new()),
        login_of: Cow::Owned(HashMap::new()),
    }
}

fn quantile(sorted: &[i64], q: f64) -> Option<i64> {
    sorted.get(rank_of(sorted.len(), q)? - 1).copied()
}

struct Plain<'t, 'i, 'a> {
    r: &'t Releasing<'i, 'a>,
    parents: Option<&'i ParentTable>,
    order: Vec<(i64, usize)>,
    first: HashMap<AuthorId, i64>,
}

struct Walked<'t> {
    base: Option<&'t Tag>,
    commits: Vec<usize>,
    by: RangeBy,
    seen: Option<HashSet<AuthorId>>,
}

type Written = (Vec<u64>, bool, Vec<(u64, String)>);

type Area = (HashSet<usize>, HashSet<FileId>, u64);

fn written_as(v: &Version, other: &[u64]) -> Written {
    let numbers = (0..v.numbers.len().max(other.len()).max(3))
        .map(|i| v.numbers.get(i).copied().unwrap_or(0))
        .collect();
    let pre = v
        .pre
        .iter()
        .flat_map(|p| p.split(['.', '-']))
        .map(|part| match part.parse::<u64>() {
            Ok(n) => (n, String::new()),
            Err(_) => (u64::MAX, part.to_ascii_lowercase()),
        })
        .collect();
    (numbers, v.pre.is_none(), pre)
}

impl<'t, 'i, 'a> Plain<'t, 'i, 'a> {
    fn of(r: &'t Releasing<'i, 'a>) -> Plain<'t, 'i, 'a> {
        let commits = &r.input.index.commits;
        let mut order: Vec<(i64, usize)> = (0..commits.len())
            .filter_map(|i| Some((arrival_of(r.input, i)?, i)))
            .collect();
        order.sort_unstable();
        let mut first = HashMap::new();
        for &(arrival, i) in &order {
            if commits[i].is_merge() {
                continue;
            }
            if let Some(id) = person_of(r.input, &commits[i]) {
                first.entry(id).or_insert(arrival);
            }
        }
        Plain {
            r,
            parents: Some(r.input.parents).filter(|p| p.known(commits.len())),
            order,
            first,
        }
    }

    fn walked(&self, from: usize) -> Option<Vec<bool>> {
        let parents = self.parents?;
        let mut reached = vec![false; self.r.input.index.commits.len()];
        let mut stack = vec![from as u32];
        while let Some(i) = stack.pop() {
            if i == NO_PARENT || reached[i as usize] {
                continue;
            }
            reached[i as usize] = true;
            stack.extend(parents.of(i as usize));
        }
        Some(reached)
    }

    fn default_base(&self, tag: &Tag, reach: Option<&[bool]>) -> Option<&'t Tag> {
        let family = self.r.family_of(tag)?;
        let head = tag.name == HEAD;
        let channel = self.r.channel;
        let held = |t: &Tag| match (reach, tag.at) {
            (Some(reach), Some(at)) => t.at.is_some_and(|a| (a != at || head) && reach[a]),
            _ => t
                .arrival
                .zip(tag.arrival)
                .is_some_and(|(a, to)| a < to || head && a == to),
        };
        let candidates: Vec<&'t Tag> = self
            .r
            .tags
            .list
            .iter()
            .filter(|t| channel.takes(t.ver.as_ref()) && t.family.as_deref() == Some(family))
            .filter(|&t| held(t))
            .collect();
        let below = |t: &&&'t Tag| match (&t.ver, &tag.ver) {
            (Some(b), Some(v)) => {
                let (x, y) = (written_as(b, &v.numbers), written_as(v, &b.numbers));
                if channel == BaseChannel::Stable {
                    x.0 < y.0
                } else {
                    x < y
                }
            }
            _ => true,
        };
        let lower: Vec<&'t Tag> = candidates.iter().filter(below).copied().collect();
        let pool = if lower.is_empty() { candidates } else { lower };
        pool.into_iter().max_by(|x, y| {
            let numbers = |t: &Tag| t.ver.as_ref().map(|v| written_as(v, &[]));
            numbers(x)
                .cmp(&numbers(y))
                .then(x.arrival.cmp(&y.arrival))
                .then(x.time.cmp(&y.time))
                .then_with(|| x.name.cmp(&y.name))
        })
    }

    fn ranged(&self, tag: &'t Tag, asked: Option<&'t Tag>) -> Result<Walked<'t>, String> {
        let missing = |t: &Tag| format!("{} points at a commit the history does not hold", t.name);
        let reach = tag.at.and_then(|at| self.walked(at));
        let base = asked.or_else(|| self.default_base(tag, reach.as_deref()));
        let in_order = base.map_or(reach.is_none(), |b| {
            b.on_mainline()
                && b.arrival
                    .zip(tag.arrival)
                    .is_some_and(|(from, to)| from <= to)
                && match (&reach, b.at) {
                    (Some(reach), Some(a)) => reach[a],
                    _ => true,
                }
        });
        if tag.on_mainline() && (in_order || self.parents.is_none()) {
            let from = base.and_then(|b| b.arrival);
            let commits = self
                .order
                .iter()
                .filter(|(a, _)| Some(*a) <= tag.arrival && from.is_none_or(|f| *a > f))
                .map(|&(_, i)| i)
                .collect();
            return Ok(Walked {
                base,
                commits,
                by: RangeBy::Mainline,
                seen: None,
            });
        }
        if self.parents.is_none() {
            return Err(format!("{} is not on the default branch, and this Report was made without the commit parents a Release range off it is followed by", tag.name));
        }
        let reach = reach.ok_or_else(|| missing(tag))?;
        let held = match base {
            Some(b) => {
                b.at.and_then(|at| self.walked(at))
                    .ok_or_else(|| missing(b))?
            }
            None => vec![false; reach.len()],
        };
        let commits = &self.r.input.index.commits;
        Ok(Walked {
            base,
            commits: (0..reach.len()).filter(|&i| reach[i] && !held[i]).collect(),
            by: RangeBy::Ancestry,
            seen: Some(
                (0..held.len())
                    .filter(|&i| held[i] && !commits[i].is_merge())
                    .filter_map(|i| person_of(self.r.input, &commits[i]))
                    .collect(),
            ),
        })
    }

    fn is_new(&self, w: &Walked<'_>, id: AuthorId, tag: &Tag) -> bool {
        if let Some(seen) = &w.seen {
            return !seen.contains(&id);
        }
        let Some(&first) = self.first.get(&id) else {
            return false;
        };
        let after = w
            .base
            .and_then(|b| b.arrival)
            .is_none_or(|from| first > from);
        after && tag.arrival.is_some_and(|to| first <= to)
    }

    fn kept(&self, w: &Walked<'_>) -> Vec<(usize, &'i CommitMeta)> {
        let commits = &self.r.input.index.commits;
        w.commits
            .iter()
            .map(|&i| (i, &commits[i]))
            .filter(|(_, c)| !c.is_merge())
            .collect()
    }

    fn people(&self, w: &Walked<'_>) -> HashSet<AuthorId> {
        self.kept(w)
            .into_iter()
            .filter_map(|(_, c)| person_of(self.r.input, c))
            .collect()
    }

    fn row(&self, tag: &'t Tag) -> ReleaseRow {
        let input = self.r.input;
        let index = input.index;
        let mut row = listed_row(tag);
        let w = match self.ranged(tag, None) {
            Ok(w) => w,
            Err(why) => {
                row.why_empty = Some(why);
                return row;
            }
        };
        let kept = self.kept(&w);
        let people = self.people(&w);
        let off: Vec<&CommitMeta> = kept
            .iter()
            .filter(|(i, _)| arrival_of(input, *i).is_none())
            .map(|(_, c)| *c)
            .collect();
        let uncounted = off
            .iter()
            .filter(|c| !input.options.is_bulk(c) && c.changes_len > 0)
            .filter(|c| index.changes_of(c).iter().all(|ch| ch.lines().is_none()))
            .count();
        let mut files: HashSet<FileId> = HashSet::new();
        let mut kinds: BTreeMap<CommitKind, u32> = BTreeMap::new();
        let mut areas: BTreeMap<String, u32> = BTreeMap::new();
        let mut waits: Vec<i64> = Vec::new();
        let mut lines: Option<(u64, u64)> = None;
        for (_, c) in &kept {
            *kinds.entry(c.kind).or_default() += 1;
            let mut touched: HashSet<String> = HashSet::new();
            for ch in index.changes_of(c) {
                files.insert(ch.file);
                touched.insert(area_of(index.paths.path(ch.file).unwrap_or_default()));
                if let Some(d) = ch.lines() {
                    let (added, removed) = lines.unwrap_or_default();
                    lines = Some((added + u64::from(d.added), removed + u64::from(d.removed)));
                }
            }
            for folder in touched {
                *areas.entry(folder).or_default() += 1;
            }
            waits.push((tag.time - c.time).max(0));
            let subject = index.subject_of(c);
            row.breaking += u32::from(commitscape_core::is_breaking(subject));
            row.reverts += u32::from(c.kind == CommitKind::Revert);
        }
        waits.sort_unstable();
        let mut areas: Vec<RowArea> = areas
            .into_iter()
            .map(|(folder, commits)| RowArea { folder, commits })
            .collect();
        areas.sort_by_key(|a| std::cmp::Reverse(a.commits));
        areas.truncate(ROW_AREAS);
        let mut scopes = kinds_read(index, kept.iter().map(|(_, c)| *c)).scopes;
        scopes.truncate(ROW_SCOPES);
        let note = lines_note(uncounted as u32, off.len() as u32).filter(|_| input.lines_counted);
        let lines = lines.filter(|_| input.lines_counted && note.is_none());
        row.base = w.base.map(|b| b.name.to_string());
        row.step = tag
            .ver
            .as_ref()
            .zip(w.base.and_then(|b| b.ver.as_ref()))
            .and_then(|(v, b)| v.step_from(b));
        row.commits = kept.len() as u32;
        row.merges = (w.commits.len() - kept.len()) as u32;
        row.people = people.len() as u32;
        row.first_time = people
            .iter()
            .filter(|&&id| self.is_new(&w, id, tag))
            .count() as u32;
        row.why_empty = why_empty(tag, w.base, w.by, row.commits);
        row.range = Some(w.by);
        row.files = files.len() as u32;
        row.lines_added = lines.map(|l| l.0);
        row.lines_removed = lines.map(|l| l.1);
        row.lines_note = note;
        row.kinds = CommitKind::EVERY
            .iter()
            .filter_map(|k| {
                kinds.get(k).map(|&commits| KindCount {
                    kind: k.label().to_string(),
                    commits,
                })
            })
            .collect();
        row.scopes = scopes;
        row.areas = areas;
        row.days_since_base = w
            .base
            .and_then(|b| u32::try_from((tag.time - b.time) / DAY).ok());
        row.wait_median_days = quantile(&waits, 0.5).map(in_days);
        row.wait_p90_days = quantile(&waits, 0.9).map(in_days);
        row
    }

    fn unreleased(&self) -> Option<Unreleased> {
        if !self.r.tags.list.iter().any(|t| t.version) {
            return None;
        }
        let head = self.r.tags.head.as_ref()?;
        let w = self.ranged(head, None).ok()?;
        let people = self.people(&w);
        let oldest = self
            .kept(&w)
            .iter()
            .filter_map(|&(i, _)| arrival_of(self.r.input, i))
            .min();
        let anchor = self.r.input.anchor;
        let days = |from: i64| u32::try_from((anchor - from).max(0) / DAY).ok();
        Some(Unreleased {
            base: w.base.map(|b| b.name.to_string()),
            base_time: w.base.map(|b| b.time),
            commits: self.kept(&w).len() as u32,
            people: people.len() as u32,
            first_time: people
                .iter()
                .filter(|&&id| self.is_new(&w, id, head))
                .count() as u32,
            oldest,
            days_waiting: oldest.and_then(days),
            days_since_base: w.base.and_then(|b| days(b.time)),
        })
    }

    fn wait(&self) -> Option<WaitSpread> {
        let anchor = self.r.input.anchor;
        let mut waits: Vec<i64> = Vec::new();
        let mut releases = 0;
        let mut longest: Option<(i64, &str)> = None;
        for tag in &self.r.tags.list {
            let in_year = tag.time <= anchor && tag.time >= anchor - 365 * DAY;
            if !self.r.listed(tag) || tag.at.is_none() || !in_year {
                continue;
            }
            let Ok(w) = self.ranged(tag, None) else {
                continue;
            };
            releases += 1;
            for (_, c) in self.kept(&w) {
                let wait = (tag.time - c.time).max(0);
                waits.push(wait);
                if longest.is_none_or(|(w, _)| wait > w) {
                    longest = Some((wait, &tag.name));
                }
            }
        }
        waits.sort_unstable();
        let (most, tag) = longest?;
        Some(WaitSpread {
            releases,
            commits: waits.len() as u32,
            median: quantile(&waits, 0.5)?,
            p90: quantile(&waits, 0.9)?,
            longest: most,
            longest_tag: tag.to_string(),
        })
    }

    fn released(&self, at: usize) -> (Option<String>, Option<String>, u32, bool) {
        let tags = self.r.tags.list.iter();
        let mut order: Vec<&Tag> = tags.filter(|t| t.at.is_some()).collect();
        order.sort_by(|x, y| (x.time, x.arrival, &x.name).cmp(&(y.time, y.arrival, &y.name)));
        let (mut stable, mut any, mut tags, mut unknown) = (None, None, 0, false);
        for tag in order {
            let holds = arrival_of(self.r.input, at)
                .zip(tag.arrival)
                .map(|(c, t)| c <= t)
                .or_else(|| Some(self.walked(tag.at?)?[at]));
            unknown |= holds.is_none();
            if holds == Some(true) {
                tags += 1;
                any = any.or(Some(tag.name.to_string()));
                stable = stable.or(self.r.listed(tag).then(|| tag.name.to_string()));
            }
        }
        (stable, any, tags, unknown)
    }
}

fn checked(m: &Made, dice: &mut Dice, round: usize) {
    let input = input(m);
    let store = Store::default();
    let held = Keeping(&store);
    let mut r = Releasing::of(&input, held.store());
    let all = r.tags.clone();
    let tags = &all.list;
    for t in tags {
        let at = m
            .index
            .commits
            .iter()
            .position(|c| Some(c.id) == t.id && t.id.is_some());
        assert_eq!(t.at, at, "round {round}: {} is at", t.name);
    }
    let plain = Plain::of(&r);
    let found = Releases::of(&input, &held);
    assert_eq!(found.tags.len(), tags.len());
    for (row, tag) in found.tags.iter().zip(r.newest()) {
        assert_eq!(*row, plain.row(tag), "round {round}: {}", tag.name);
    }
    for tag in r.newest().into_iter().take(8) {
        reported(&plain, tag, round);
    }
    assert_eq!(found.unreleased, plain.unreleased(), "round {round}");
    assert_eq!(found.summary.wait, plain.wait(), "round {round}");
    for (at, got) in r
        .released(&(0..m.index.commits.len()).collect::<Vec<_>>())
        .into_iter()
        .enumerate()
    {
        let (stable, any, tags, unknown) = plain.released(at);
        assert_eq!(got.stable.map(|h| h.name), stable, "round {round}: {at}");
        assert_eq!(got.any.map(|h| h.name), any, "round {round}: {at}");
        assert_eq!(got.tags, tags);
        let parents = got.why.as_deref().is_some_and(|w| w.contains("parents"));
        assert_eq!(parents, unknown && any.is_none());
    }
    let shipped = r.shipped();
    for at in 0..m.index.commits.len() {
        let (stable, any, ..) = plain.released(at);
        let first = shipped.first(at, arrival_of(&input, at));
        let first = first.map(|n| tags[n].name.clone());
        assert_eq!(first, stable.or(any), "round {round}: {at}");
    }
    for _ in 0..6 {
        let some: Vec<usize> = (0..=dice.roll(2))
            .map(|_| dice.roll(m.index.commits.len()))
            .collect();
        for (at, got) in some.iter().zip(r.released(&some)) {
            let (stable, any, tags, _) = plain.released(*at);
            let got = (
                got.stable.map(|h| h.name),
                got.any.map(|h| h.name),
                got.tags,
            );
            assert_eq!(got, (stable, any, tags), "round {round}: {some:?}");
        }
    }
    let channels = [
        BaseChannel::Stable,
        BaseChannel::PreRelease,
        BaseChannel::Any,
    ];
    let pairs: Vec<(usize, Option<usize>, BaseChannel)> = (0..12)
        .filter(|_| !tags.is_empty())
        .map(|_| {
            (
                dice.roll(tags.len() + 1),
                (dice.roll(2) == 0).then(|| dice.roll(tags.len())),
                channels[dice.roll(3)],
            )
        })
        .collect();
    for (tag, base, channel) in pairs {
        r.channel = channel;
        let plain = Plain::of(&r);
        let Some(tag) = tags.get(tag).or(all.head.as_ref()) else {
            continue;
        };
        let base = base.map(|b| &tags[b]);
        let said = format!(
            "round {round}: {} from {:?}",
            tag.name,
            base.map(|b| &b.name)
        );
        let want = plain.ranged(tag, base).ok();
        let got = r.ranged(tag, base);
        assert_eq!(got.is_some(), want.is_some(), "{said}");
        let (Some(got), Some(want)) = (got, want) else {
            continue;
        };
        assert_eq!(got.commits, want.commits, "{said}");
        assert_eq!(got.plan.by, want.by, "{said}");
        assert_eq!(
            got.plan.base.map(|b| &b.name),
            want.base.map(|b| &b.name),
            "{said}"
        );
        for id in plain.people(&want) {
            assert_eq!(got.is_new(id), plain.is_new(&want, id, tag), "{said}");
        }
        let diverged = tag
            .at
            .and_then(|at| plain.walked(at))
            .zip(want.base.and_then(|b| b.at))
            .is_some_and(|(reach, b)| !reach[b]);
        assert_eq!(got.plan.diverged, diverged, "{said}");
        let base = want.base.map(|b| b.name.as_str());
        paged(&input, &held, (&tag.name, base, channel), dice);
    }
}

fn reported(plain: &Plain<'_, '_, '_>, tag: &Tag, round: usize) {
    let input = plain.r.input;
    let index = input.index;
    let said = format!("round {round}: the report of {}", tag.name);
    let Some(tag) = plain.r.named(&tag.name) else {
        panic!("{said}");
    };
    let row = plain.row(tag);
    let Some(report) = ReleaseReport::of(input, None, &tag.name) else {
        assert_eq!(row.range, None, "{said}");
        return;
    };
    assert_eq!(
        (report.commits, report.merges, report.files),
        (row.commits, row.merges, row.files),
        "{said}"
    );
    assert_eq!(
        (report.breaking, report.reverts),
        (row.breaking, row.reverts),
        "{said}"
    );
    let new = report.people.iter().filter(|p| p.first_time).count() as u32;
    assert_eq!(
        (report.people.len() as u32, new),
        (row.people, row.first_time),
        "{said}"
    );
    assert_eq!(
        (&report.kinds, &report.why_empty),
        (&row.kinds, &row.why_empty),
        "{said}"
    );
    assert_eq!(
        (report.lines_added, report.lines_removed, &report.lines_note),
        (row.lines_added, row.lines_removed, &row.lines_note),
        "{said}"
    );
    assert_eq!(
        (report.wait_median_days, report.wait_p90_days),
        (row.wait_median_days, row.wait_p90_days),
        "{said}"
    );
    let Ok(w) = plain.ranged(tag, None) else {
        panic!("{said}");
    };
    let kept = plain.kept(&w);
    let read = kinds_read(index, kept.iter().map(|(_, c)| *c));
    assert_eq!(report.classified, read.classified, "{said}");
    assert_eq!(
        (&report.scopes, report.scopes_total, report.scoped_commits),
        (&read.scopes, read.scopes_total, read.scoped_commits),
        "{said}"
    );
    let mut areas: BTreeMap<String, Area> = BTreeMap::new();
    let mut people: BTreeMap<u32, u32> = BTreeMap::new();
    let mut pulls = Vec::new();
    for (at, c) in &kept {
        for ch in index.changes_of(c) {
            let area = areas
                .entry(area_of(index.paths.path(ch.file).unwrap_or_default()))
                .or_default();
            area.0.insert(*at);
            area.1.insert(ch.file);
            area.2 += ch.lines().map_or(0, |d| u64::from(d.added));
        }
        if let Some(id) = index.author_of(c) {
            *people.entry(id.0).or_default() += 1;
        }
        for number in pulls_of(index.subject_of(c)) {
            pulls.push(NotePull {
                number,
                commit: c.id.to_hex(),
            });
        }
    }
    assert_eq!(report.pulls, pulls, "{said}");
    assert_eq!(report.areas.len(), areas.len(), "{said}");
    for area in &report.areas {
        let (commits, files, added) = &areas[&area.folder];
        assert_eq!(
            (area.commits, area.files),
            (commits.len() as u32, files.len() as u32),
            "{said}"
        );
        assert!(area.lines_added.is_none_or(|n| n == *added), "{said}");
    }
    let made = report.people.iter().map(|p| (p.person.id, p.commits));
    let bots = report.bots.iter().map(|b| (b.person.id, b.commits));
    assert_eq!(
        made.chain(bots).collect::<BTreeMap<_, _>>(),
        people,
        "{said}"
    );
    let built: u32 = report
        .build_up
        .iter()
        .flat_map(|d| d.kinds.iter().map(|k| k.commits))
        .sum();
    assert_eq!(built, report.commits, "{said}");
}

fn paged(
    input: &Input<'_>,
    held: &impl Held,
    (tag, base, channel): (&str, Option<&str>, BaseChannel),
    dice: &mut Dice,
) {
    let words = ["stable", "pre-release", "all"];
    let word = words
        .iter()
        .find(|w| BaseChannel::of_word(w) == Some(channel))
        .copied()
        .unwrap_or_default();
    let mut asked = Asked::from([
        ("tag".to_string(), tag.to_string()),
        ("channel".to_string(), word.to_string()),
    ]);
    asked.extend(base.map(|b| ("base".to_string(), b.to_string())));
    let list = dice.one(&["people", "areas", "commits"]);
    let prefix = dice.one(&["", "src/", "docs/"]);
    let sort = dice.one(&["-commits", "folder", "landed", "person.name", "-subject"]);
    let ask = Ask {
        list: (dice.roll(2) == 0).then(|| list.to_string()),
        top: (dice.roll(2) == 0).then(|| dice.roll(6)),
        offset: dice.roll(5),
        prefix: (dice.roll(2) == 0).then(|| prefix.to_string()),
        sort: (dice.roll(3) == 0).then(|| sort.to_string()),
        ..Ask::default()
    };
    for path in [PATH, COMMITS_PATH] {
        let whole = answer_in(&ToValue(None), input, &Fresh, path, &asked);
        let mut whole = whole.unwrap_or_default();
        lists::cut(path, &mut whole, &ask, false);
        let form = ToValue(Some(Cutter::new(path, &ask)));
        let page = answer_in(&form, input, held, path, &asked);
        assert_eq!(page.unwrap_or_default(), whole, "{path} {tag} {ask:?}");
    }
}

#[test]
fn the_answers_are_those_of_walking_every_range_by_itself() {
    let mut dice = Dice(41);
    for round in 0..90 {
        let commits = [1, 6, 14, 30, 60][round % 5];
        let tags = [0, 2, 9, 25][round % 4];
        let m = made(&mut dice, commits, tags);
        checked(&m, &mut dice, round);
    }
}

#[test]
fn more_tags_than_one_pass_marks_give_the_same_answers() {
    let mut dice = Dice(97);
    for round in 0..4 {
        let m = made(&mut dice, 90, 400);
        assert!(m.tags.len() > 150);
        checked(&m, &mut dice, round);
    }
}

#[test]
fn a_wait_at_a_quantile_is_that_of_every_wait_in_order() {
    let mut dice = Dice(5);
    for _ in 0..200 {
        let lists: Vec<(i64, Vec<i64>)> = (0..dice.roll(6))
            .map(|_| {
                let mut times: Vec<i64> = (0..dice.roll(9)).map(|_| dice.roll(80) as i64).collect();
                times.sort_unstable();
                (dice.roll(90) as i64, times)
            })
            .collect();
        let mut waits: Vec<i64> = lists
            .iter()
            .flat_map(|(release, times)| times.iter().map(move |t| (release - t).max(0)))
            .collect();
        waits.sort_unstable();
        let lists: Vec<(i64, &[i64])> = lists.iter().map(|(r, t)| (*r, t.as_slice())).collect();
        for q in [0.0, 0.5, 0.9, 1.0] {
            assert_eq!(wait_at(&lists, q), quantile(&waits, q));
        }
    }
}
