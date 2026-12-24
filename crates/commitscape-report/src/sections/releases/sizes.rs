use std::borrow::Cow;
use std::collections::HashMap;
use std::ops::Range;
use std::sync::Arc;

use commitscape_core::{FileId, Index};
use rayon::prelude::*;

use super::{
    area_in, arrival_of, in_days, kind_counts, lines_note, listed_row, lowered, rank_of, why_empty,
    Kinds, Lines, Plan, RangeBy, ReleaseRow, Releasing, RowArea, Tag, DAY, NOBODY, ROW_AREAS,
    ROW_SCOPES,
};
use crate::api::ScopeCount;

const ROWS: usize = if cfg!(test) { 70 } else { 256 };

const PIECE: usize = if cfg!(test) { 7 } else { 4096 };

const MARKED: usize = 64;

const SPLIT: usize = 1 << 14;

const NONE: u32 = u32::MAX;

/// The areas files count under, each worked out the first time a file of it is met.
pub(super) struct Areas<'i> {
    of: Vec<u32>,
    names: Vec<Cow<'i, str>>,
    ids: HashMap<Cow<'i, str>, u32>,
    last: Option<(&'i [u8], u32)>,
}

impl<'i> Areas<'i> {
    pub(super) fn new(files: usize) -> Areas<'i> {
        Areas {
            of: vec![NONE; files],
            names: Vec::new(),
            ids: HashMap::new(),
            last: None,
        }
    }

    pub(super) fn of(&mut self, index: &'i Index, file: FileId) -> u32 {
        if let Some(&id) = self.of.get(file.idx()).filter(|&&id| id != NONE) {
            return id;
        }
        let folder = area_in(index.paths.path(file).unwrap_or_default());
        let id = match self.last {
            Some((last, id)) if last == folder => id,
            _ => {
                let name = String::from_utf8_lossy(folder);
                let next = self.names.len() as u32;
                let id = *self.ids.entry(name.clone()).or_insert(next);
                if id == next {
                    self.names.push(name);
                }
                id
            }
        };
        self.last = Some((folder, id));
        if let Some(slot) = self.of.get_mut(file.idx()) {
            *slot = id;
        }
        id
    }

    pub(super) fn names(&self) -> &[Cow<'i, str>] {
        &self.names
    }
}

struct Tally {
    of: Vec<u32>,
    met: Vec<u32>,
}

impl Tally {
    fn new(ids: usize) -> Tally {
        Tally {
            of: vec![0; ids],
            met: Vec::new(),
        }
    }

    fn add(&mut self, id: u32, by: u32) {
        if let Some(n) = self.of.get_mut(id as usize) {
            if *n == 0 {
                self.met.push(id);
            }
            *n += by;
        }
    }

    fn taken(&mut self) -> Vec<(u32, u32)> {
        let of = &mut self.of;
        self.met
            .drain(..)
            .map(|id| (id, of.get_mut(id as usize).map(std::mem::take).unwrap_or(0)))
            .collect()
    }

    fn ids(&mut self) -> Vec<u32> {
        self.taken().into_iter().map(|(id, _)| id).collect()
    }
}

struct Scratch {
    files: Tally,
    people: Tally,
    areas: Tally,
    scopes: Tally,
    touched: Vec<u32>,
}

#[derive(Default, Clone, Copy)]
struct Counts {
    commits: u32,
    merges: u32,
    breaking: u32,
    off: u32,
    uncounted: u32,
    lines: Lines,
    kinds: Kinds,
    oldest: Option<i64>,
}

impl Counts {
    fn add(&mut self, other: &Counts) {
        self.commits += other.commits;
        self.merges += other.merges;
        self.breaking += other.breaking;
        self.off += other.off;
        self.uncounted += other.uncounted;
        self.lines.add(other.lines);
        for (n, more) in self.kinds.iter_mut().zip(other.kinds) {
            *n += more;
        }
        self.arrived(other.oldest);
    }

    fn arrived(&mut self, at: Option<i64>) {
        self.oldest = match (self.oldest, at) {
            (Some(x), Some(y)) => Some(x.min(y)),
            (x, y) => x.or(y),
        };
    }
}

struct Piece<'i> {
    counts: Counts,
    times: Arc<Vec<i64>>,
    files: Vec<u32>,
    people: Vec<u32>,
    areas: Vec<(u32, u32)>,
    scopes: Vec<(Cow<'i, str>, u32)>,
}

struct Cut {
    commits: Vec<u32>,
    pieces: Vec<Range<usize>>,
    of: Vec<Vec<u32>>,
    off: Vec<usize>,
    seen: Vec<Vec<u64>>,
}

struct Shared<'i> {
    cut: Cut,
    pieces: Vec<Piece<'i>>,
    scopes: Vec<Vec<(u32, u32)>>,
    names: Vec<Cow<'i, str>>,
}

/// One row of the Releases list with what the summary reads of its Release range.
pub(super) struct Size<'t, 'i> {
    pub(super) tag: &'t Tag<'i>,
    pub(super) base: Option<&'t Tag<'i>>,
    pub(super) ranged: bool,
    pub(super) row: ReleaseRow,
    pub(super) oldest: Option<i64>,
    pub(super) times: Vec<Arc<Vec<i64>>>,
}

struct Reader<'t, 'i, 'a> {
    r: &'t Releasing<'i, 'a>,
    who: Vec<u32>,
    first: Vec<i64>,
    areas: Areas<'i>,
}

type Planned<'t, 'i> = Result<Plan<'t, 'i>, String>;

type Off<'t, 'i> = (usize, &'t Tag<'i>, Option<&'t Tag<'i>>);

impl<'i, 'a> Releasing<'i, 'a> {
    /// The rows of some tags, each with its default base. The commits the Release ranges share are read once: they are cut into pieces of commits that the same ranges hold, and each row adds up its pieces.
    pub(super) fn sizes<'t>(&'t self, tags: &[&'t Tag<'i>]) -> Vec<Size<'t, 'i>> {
        let asked: Vec<(&Tag<'i>, Option<&Tag<'i>>)> = tags.iter().map(|&t| (t, None)).collect();
        let plans = self.plans(&asked);
        let index = self.input.index;
        let who = self.who();
        let mut first = vec![i64::MAX; index.authors.len()];
        for (i, &p) in who.iter().enumerate() {
            if let (Some(f), Some(a)) = (first.get_mut(p as usize), arrival_of(self.input, i)) {
                *f = a.min(*f);
            }
        }
        let files = index.paths.len();
        let mut areas = Areas::new(files);
        for f in 0..files {
            areas.of(index, FileId(f as u32));
        }
        let reader = Reader {
            r: self,
            who,
            first,
            areas,
        };
        tags.chunks(ROWS)
            .zip(plans.chunks(ROWS))
            .flat_map(|(tags, plans)| reader.sized(tags, plans))
            .collect()
    }
}

fn shares(jobs: usize) -> usize {
    (jobs / (rayon::current_num_threads() * 4)).max(1)
}

impl<'t, 'i> Reader<'t, 'i, '_> {
    fn scratch(&self, scopes: usize) -> Scratch {
        let index = self.r.input.index;
        Scratch {
            files: Tally::new(index.paths.len()),
            people: Tally::new(index.authors.len()),
            areas: Tally::new(self.areas.names.len()),
            scopes: Tally::new(scopes),
            touched: vec![NONE; self.areas.names.len()],
        }
    }

    fn sized(&self, tags: &[&'t Tag<'i>], plans: &[Planned<'t, 'i>]) -> Vec<Size<'t, 'i>> {
        let cut = self.cut(tags, plans);
        let mut pieces: Vec<Piece<'i>> = cut
            .pieces
            .par_iter()
            .with_min_len(shares(cut.pieces.len()))
            .map_init(
                || self.scratch(0),
                |s, piece| self.read(cut.commits.get(piece.clone()).unwrap_or(&[]), s),
            )
            .collect();
        let mut ids: HashMap<Cow<'i, str>, u32> = HashMap::new();
        let mut names: Vec<Cow<'i, str>> = Vec::new();
        let scopes: Vec<Vec<(u32, u32)>> = pieces
            .iter_mut()
            .map(|p| {
                std::mem::take(&mut p.scopes)
                    .into_iter()
                    .map(|(scope, n)| {
                        let next = names.len() as u32;
                        let id = *ids.entry(scope.clone()).or_insert(next);
                        if id == next {
                            names.push(scope);
                        }
                        (id, n)
                    })
                    .collect()
            })
            .collect();
        drop(ids);
        let shared = Shared {
            cut,
            pieces,
            scopes,
            names,
        };
        (0..tags.len())
            .into_par_iter()
            .with_min_len(shares(tags.len()))
            .map_init(
                || self.scratch(shared.names.len()),
                |s, k| {
                    let &tag = tags.get(k)?;
                    Some(match plans.get(k)? {
                        Ok(plan) => self.row(tag, plan, k, &shared, s),
                        Err(why) => Size {
                            tag,
                            base: None,
                            ranged: false,
                            row: ReleaseRow {
                                why_empty: Some(why.clone()),
                                ..listed_row(tag)
                            },
                            oldest: None,
                            times: Vec::new(),
                        },
                    })
                },
            )
            .flatten_iter()
            .collect()
    }

    fn cut(&self, tags: &[&'t Tag<'i>], plans: &[Planned<'t, 'i>]) -> Cut {
        let input = self.r.input;
        let ranged = |by: RangeBy| {
            tags.iter()
                .zip(plans)
                .enumerate()
                .filter_map(move |(k, (&tag, plan))| {
                    let plan = plan.as_ref().ok().filter(|p| p.by == by)?;
                    Some((k, tag, plan.base))
                })
        };
        let mut bounds: Vec<i64> = ranged(RangeBy::Mainline)
            .flat_map(|(_, tag, base)| [tag.arrival, base.and_then(|b| b.arrival)])
            .flatten()
            .collect();
        bounds.sort_unstable();
        bounds.dedup();
        let mut held: Vec<Vec<u32>> = vec![Vec::new(); bounds.len() + 2];
        for (k, tag, base) in ranged(RangeBy::Mainline) {
            let after = |t: i64| bounds.partition_point(|b| *b <= t);
            let start = base.and_then(|b| b.arrival).map_or(0, after);
            let end = tag.arrival.map_or(0, after);
            for rows in held.iter_mut().take(end + 1).skip(start + 1) {
                rows.push(k as u32);
            }
        }
        let mut place: Vec<u32> = (0..self.who.len())
            .into_par_iter()
            .with_min_len(SPLIT)
            .map_init(
                || 0usize,
                |near, i| {
                    let Some(a) = arrival_of(input, i) else {
                        return 0;
                    };
                    let fits = near
                        .checked_sub(1)
                        .and_then(|k| bounds.get(k))
                        .is_none_or(|b| *b < a)
                        && bounds.get(*near).is_none_or(|b| a <= *b);
                    if !fits {
                        *near = bounds.partition_point(|b| *b < a);
                    }
                    *near as u32 + 1
                },
            )
            .collect();

        let mut off = vec![usize::MAX; tags.len()];
        let mut seen: Vec<Vec<u64>> = Vec::new();
        let ancestry: Vec<Off<'_, 'i>> = ranged(RangeBy::Ancestry).collect();
        for (n, &(k, _, _)) in ancestry.iter().enumerate() {
            if let Some(slot) = off.get_mut(k) {
                *slot = n;
            }
        }
        let sweeps: Vec<&[Off<'_, 'i>]> = ancestry.chunks(MARKED).collect();
        for some in sweeps.chunks(rayon::current_num_threads()) {
            let marked: Vec<(Vec<u64>, Vec<u64>)> =
                some.par_iter().map(|rows| self.marked(rows)).collect();
            for (rows, (words, people)) in some.iter().zip(marked) {
                seen.push(people);
                let mut made: HashMap<(u32, u64), u32> = HashMap::new();
                let mut last = ((NONE, 0), 0);
                for (p, &word) in place.iter_mut().zip(&words).filter(|(_, w)| **w != 0) {
                    let key = (*p, word);
                    if last.0 != key {
                        let next = held.len() as u32;
                        let id = *made.entry(key).or_insert(next);
                        if id == next {
                            let mut of = held.get(*p as usize).cloned().unwrap_or_default();
                            of.extend(
                                rows.iter()
                                    .enumerate()
                                    .filter(|(bit, _)| (word >> bit) & 1 == 1)
                                    .map(|(_, (k, _, _))| *k as u32),
                            );
                            held.push(of);
                        }
                        last = (key, id);
                    }
                    *p = last.1;
                }
            }
        }

        let mut sizes = vec![0usize; held.len()];
        for &p in &place {
            if let Some(n) = sizes.get_mut(p as usize) {
                *n += 1;
            }
        }
        let mut pieces: Vec<Range<usize>> = Vec::new();
        let mut of: Vec<Vec<u32>> = vec![Vec::new(); tags.len()];
        let mut next: Vec<Option<usize>> = Vec::with_capacity(held.len());
        let mut total = 0;
        for (rows, &size) in held.iter().zip(&sizes) {
            if rows.is_empty() || size == 0 {
                next.push(None);
                continue;
            }
            next.push(Some(total));
            for from in (0..size).step_by(PIECE) {
                let id = pieces.len() as u32;
                pieces.push(total + from..total + size.min(from + PIECE));
                for &k in rows {
                    if let Some(of) = of.get_mut(k as usize) {
                        of.push(id);
                    }
                }
            }
            total += size;
        }
        let mut commits = vec![0u32; total];
        for (i, &p) in place.iter().enumerate() {
            if let Some(Some(at)) = next.get_mut(p as usize) {
                if let Some(slot) = commits.get_mut(*at) {
                    *slot = i as u32;
                }
                *at += 1;
            }
        }
        Cut {
            commits,
            pieces,
            of,
            off,
            seen,
        }
    }

    fn marked(&self, rows: &[Off<'_, 'i>]) -> (Vec<u64>, Vec<u64>) {
        let Some(history) = self.r.history() else {
            return (Vec::new(), Vec::new());
        };
        let given: Vec<(Option<usize>, u128)> = rows
            .iter()
            .enumerate()
            .flat_map(|(bit, (_, tag, base))| {
                [
                    (tag.at, 1u128 << bit),
                    (base.and_then(|b| b.at), 1u128 << (MARKED + bit)),
                ]
            })
            .collect();
        let mut people = vec![0u64; self.first.len()];
        let words = history
            .carried(&given)
            .into_iter()
            .zip(&self.who)
            .map(|(marks, &who)| {
                let base = (marks >> MARKED) as u64;
                if base != 0 {
                    if let Some(p) = people.get_mut(who as usize) {
                        *p |= base;
                    }
                }
                marks as u64 & !base
            })
            .collect();
        (words, people)
    }

    fn read(&self, commits: &[u32], s: &mut Scratch) -> Piece<'i> {
        let input = self.r.input;
        let index = input.index;
        let mut counts = Counts::default();
        let mut times: Vec<i64> = Vec::with_capacity(commits.len());
        let mut scopes: HashMap<Cow<'i, str>, u32> = HashMap::new();
        for &at in commits {
            let Some(c) = index.commits.get(at as usize) else {
                continue;
            };
            if c.is_merge() {
                counts.merges += 1;
                continue;
            }
            counts.commits += 1;
            times.push(c.time);
            if let Some(n) = counts.kinds.get_mut(c.kind as usize) {
                *n += 1;
            }
            if let Some(&who) = self.who.get(at as usize) {
                if who != NOBODY {
                    s.people.add(who, 1);
                }
            }
            let mut lines = Lines::default();
            for ch in index.changes_of(c) {
                s.files.add(ch.file.0, 1);
                if let Some(d) = ch.lines() {
                    lines.add(Lines::of(d));
                }
                let area = self.areas.of.get(ch.file.idx()).copied().unwrap_or(NONE);
                if let Some(t) = s.touched.get_mut(area as usize).filter(|t| **t != at) {
                    *t = at;
                    s.areas.add(area, 1);
                }
            }
            counts.lines.add(lines);
            match arrival_of(input, at as usize) {
                Some(a) => counts.arrived(Some(a)),
                None => {
                    counts.off += 1;
                    if !lines.seen && c.changes_len > 0 && !input.options.is_bulk(c) {
                        counts.uncounted += 1;
                    }
                }
            }
            let subject = index.subject_of(c);
            counts.breaking += u32::from(commitscape_core::is_breaking(subject));
            if let Some(scope) = commitscape_core::scope_in(subject) {
                *scopes.entry(lowered(scope)).or_default() += 1;
            }
        }
        if !times.is_sorted() {
            times.sort_unstable();
        }
        Piece {
            counts,
            times: Arc::new(times),
            files: s.files.ids(),
            people: s.people.ids(),
            areas: s.areas.taken(),
            scopes: scopes.into_iter().collect(),
        }
    }

    fn row(
        &self,
        tag: &'t Tag<'i>,
        plan: &Plan<'t, 'i>,
        k: usize,
        shared: &Shared<'i>,
        s: &mut Scratch,
    ) -> Size<'t, 'i> {
        let input = self.r.input;
        let cut = &shared.cut;
        let mine = || {
            cut.of.get(k).into_iter().flatten().filter_map(|&p| {
                let at = p as usize;
                shared.pieces.get(at).zip(shared.scopes.get(at))
            })
        };
        let mut n = Counts::default();
        for (p, scopes) in mine() {
            n.add(&p.counts);
            p.files.iter().for_each(|&f| s.files.add(f, 1));
            p.people.iter().for_each(|&who| s.people.add(who, 1));
            p.areas.iter().for_each(|&(a, by)| s.areas.add(a, by));
            scopes.iter().for_each(|&(id, by)| s.scopes.add(id, by));
        }
        let files = s.files.ids().len() as u32;
        let people = s.people.ids();
        let from = plan.base.and_then(|b| b.arrival);
        let off = cut.off.get(k).copied().unwrap_or(usize::MAX);
        let seen = cut.seen.get(off / MARKED);
        let new = |who: u32| match plan.by {
            RangeBy::Mainline => from.is_none_or(|from| {
                self.first
                    .get(who as usize)
                    .is_some_and(|&first| first > from)
            }),
            RangeBy::Ancestry => seen
                .and_then(|s| s.get(who as usize))
                .is_none_or(|word| (word >> (off % MARKED)) & 1 == 0),
        };
        let first_time = people.iter().filter(|&&who| new(who)).count() as u32;
        let areas = most(s.areas.taken(), self.areas.names(), ROW_AREAS)
            .into_iter()
            .map(|(folder, commits)| RowArea { folder, commits })
            .collect();
        let scopes = most(s.scopes.taken(), &shared.names, ROW_SCOPES)
            .into_iter()
            .map(|(scope, commits)| ScopeCount { scope, commits })
            .collect();
        let waits: Vec<(i64, &[i64])> = mine()
            .map(|(p, _)| (tag.time, p.times.as_slice()))
            .collect();
        let note = input
            .lines_counted
            .then(|| lines_note(n.uncounted, n.off))
            .flatten();
        let (lines_added, lines_removed) = n.lines.known(input.lines_counted && note.is_none());
        let row = ReleaseRow {
            base: plan.base.map(|b| b.name.to_string()),
            commits: n.commits,
            people: people.len() as u32,
            first_time,
            why_empty: why_empty(tag, plan.base, plan.by, n.commits),
            step: tag
                .ver
                .as_ref()
                .zip(plan.base.and_then(|b| b.ver.as_ref()))
                .and_then(|(v, b)| v.step_from(b)),
            range: Some(plan.by),
            merges: n.merges,
            files,
            lines_added,
            lines_removed,
            lines_note: note,
            kinds: kind_counts(&n.kinds),
            scopes,
            days_since_base: plan
                .base
                .and_then(|b| u32::try_from((tag.time - b.time) / DAY).ok()),
            wait_median_days: wait_at(&waits, 0.5).map(in_days),
            wait_p90_days: wait_at(&waits, 0.9).map(in_days),
            breaking: n.breaking,
            reverts: n
                .kinds
                .get(commitscape_core::CommitKind::Revert as usize)
                .copied()
                .unwrap_or(0),
            areas,
            ..listed_row(tag)
        };
        Size {
            tag,
            base: plan.base,
            ranged: true,
            row,
            oldest: n.oldest,
            times: if self.r.in_year(tag) {
                mine().map(|(p, _)| p.times.clone()).collect()
            } else {
                Vec::new()
            },
        }
    }
}

fn most(mut counts: Vec<(u32, u32)>, names: &[Cow<'_, str>], kept: usize) -> Vec<(String, u32)> {
    let name = |id: u32| names.get(id as usize).map_or("", |n| n.as_ref());
    let order =
        |x: &(u32, u32), y: &(u32, u32)| y.1.cmp(&x.1).then_with(|| name(x.0).cmp(name(y.0)));
    if counts.len() > kept {
        counts.select_nth_unstable_by(kept, order);
        counts.truncate(kept);
    }
    counts.sort_unstable_by(order);
    counts
        .into_iter()
        .map(|(id, n)| (name(id).to_string(), n))
        .collect()
}

/// The wait at the quantile `q` of commits that waited for their release: `lists` holds, for each release, when it was made and when its commits were, oldest first. None with no commit.
pub(super) fn wait_at(lists: &[(i64, &[i64])], q: f64) -> Option<i64> {
    let rank = rank_of(lists.iter().map(|(_, times)| times.len()).sum(), q)?;
    let mut low = 0;
    let mut high = lists
        .iter()
        .filter_map(|&(release, times)| Some(release.saturating_sub(*times.first()?)))
        .max()?
        .max(0);
    while low < high {
        let wait = low + (high - low) / 2;
        let within: usize = lists
            .iter()
            .map(|&(release, times)| {
                let since = release.saturating_sub(wait);
                times.len() - times.partition_point(|&t| t < since)
            })
            .sum();
        if within >= rank {
            high = wait;
        } else {
            low = wait + 1;
        }
    }
    Some(low)
}
