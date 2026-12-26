use std::borrow::Cow;
use std::cmp::Reverse;
use std::collections::HashSet;
use std::sync::Arc;
use std::time::{Duration, Instant};

use commitscape_core::{
    ChangeKind, CommitMeta, FileChange, FileId, Index, LineDelta, LinePass, Oid,
};
use foldhash::HashMap;
use imara_diff::{Algorithm, Diff, InternedInput};
use tracing::field::Empty;

use crate::build::pair_exact;
use crate::cache::{pack_lines, Counted, HunkBlock, HunkStore, LineStore};
use crate::hunks::{Answer, Compared, Hunks, Pair, Tag};
use crate::mainline::{mainline, REACHABLE};
use crate::source::{RawChangeKind, RepoSource};
use crate::threads::{of_each, sort_on_threads, threads};
use crate::trail::{Step, Steps, Trail};

pub const MAX_BYTES: usize = 1 << 20;

const SHARE: usize = 4_096;
const FIRST_PART: usize = 4_096;
const RUN: usize = if cfg!(test) { 8 } else { 1_024 };
const LONGEST_RUN: usize = 8 * RUN;

pub(crate) fn is_binary(bytes: &[u8]) -> bool {
    bytes.iter().take(8_000).any(|&b| b == 0)
}

/// Where two versions of a file differ, each place as the lines it replaces in `before` and the lines it puts in `after`, counted from 0; None for a binary or too large file.
pub fn hunks(
    before: &[u8],
    after: &[u8],
) -> Option<Vec<(std::ops::Range<u32>, std::ops::Range<u32>)>> {
    if before.len() > MAX_BYTES || after.len() > MAX_BYTES || is_binary(before) || is_binary(after)
    {
        return None;
    }
    let input = InternedInput::new(before, after);
    let diff = Diff::compute(Algorithm::Myers, &input);
    Some(diff.hunks().map(|h| (h.before, h.after)).collect())
}

#[derive(Debug, Clone, Default)]
pub struct LinePlan {
    pub skip_commits: Vec<bool>,
    pub skip_files: Vec<bool>,
    pub mainline: Option<Vec<u8>>,
    pub budget: Option<Duration>,
    pub trail: Option<Arc<Trail>>,
}

impl LinePlan {
    fn skips_commit(&self, at: usize, c: &CommitMeta) -> bool {
        c.is_merge() || self.skip_commits.get(at).copied().unwrap_or(false)
    }

    fn skips_file(&self, file: FileId) -> bool {
        self.skip_files.get(file.idx()).copied().unwrap_or(false)
    }
}

/// Counts the lines each change added and removed, the Mainline first and newest first, leaving out what the plan skips, keeping what it counted in the line store as it goes, and stopping when the plan's budget runs out.
pub fn line_pass<S: RepoSource>(
    source: &S,
    index: &Index,
    plan: &LinePlan,
    store: Option<&LineStore>,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<LinePass, S::Error> {
    let span = tracing::info_span!(
        "line_pass",
        commits = Empty,
        mainline = Empty,
        counted = Empty,
        left = Empty
    );
    let _entered = span.enter();
    let until = plan.budget.and_then(|b| Instant::now().checked_add(b));
    let mut counted = store.map(LineStore::read).unwrap_or_default();
    if let Some(store) = store {
        forget_uncounted(index, plan, store, &HashSet::new(), &mut counted);
    }
    let mut known = Known::of(index, 0..index.commits.len(), counted);
    let todo: Vec<usize> = index
        .commits
        .iter()
        .enumerate()
        .filter(|(i, c)| !plan.skips_commit(*i, c) && known.get(*i).is_none())
        .map(|(i, _)| i)
        .collect();
    span.record("commits", todo.len());
    let mainline_count = count_into(
        source, index, plan, store, &mut known, todo, until, progress,
    )?;
    span.record("mainline", mainline_count);

    let mut lines = vec![None; index.changes.len()];
    let mut settled = vec![true; index.commits.len()];
    let (mut counted, mut left) = (0u64, 0u64);
    for (i, c) in index.commits.iter().enumerate() {
        if plan.skips_commit(i, c) {
            continue;
        }
        let Some(deltas) = known.get(i) else {
            left += 1;
            if let Some(s) = settled.get_mut(i) {
                *s = false;
            }
            continue;
        };
        counted += 1;
        if let Some(slots) = lines.get_mut(c.changes()) {
            if slots.len() == deltas.len() {
                for ((slot, delta), change) in slots.iter_mut().zip(deltas).zip(index.changes_of(c))
                {
                    *slot = if plan.skips_file(change.file) {
                        None
                    } else {
                        *delta
                    };
                }
            }
        }
    }
    span.record("counted", counted);
    span.record("left", left);
    if let Some(store) = store {
        keep_left_out(index, plan, store);
    }
    Ok(LinePass {
        lines,
        ignored: source.blame_ignore_revs()?,
        counted,
        left,
        settled,
    })
}

/// Takes out of `known`, and out of the store, what it holds for the commits in `recount` and for those with a change it holds as uncounted of a file that was left out then and is kept now. Such a change was never read, so it is no answer, now or to a later run.
fn forget_uncounted(
    index: &Index,
    plan: &LinePlan,
    store: &LineStore,
    recount: &HashSet<Oid>,
    known: &mut Counted,
) {
    let was = store.left_out().unwrap_or_default();
    let mut was_out: Vec<bool> = (0..index.paths.len())
        .map(|i| {
            index
                .paths
                .path(FileId(i as u32))
                .is_some_and(|p| was.contains(p))
        })
        .collect();
    for (file, path) in index.paths.departures() {
        if was.contains(path) {
            if let Some(slot) = was_out.get_mut(file.idx()) {
                *slot = true;
            }
        }
    }
    let kept_now: Vec<bool> = was_out
        .iter()
        .enumerate()
        .map(|(i, &out)| out && !plan.skips_file(FileId(i as u32)))
        .collect();
    if recount.is_empty() && !kept_now.contains(&true) {
        return;
    }
    let mut gone = HashSet::new();
    for c in index.commits.iter() {
        let stale = known.get(&c.id).is_some_and(|deltas| {
            recount.contains(&c.id)
                || index
                    .changes_of(c)
                    .iter()
                    .zip(deltas)
                    .any(|(change, delta)| {
                        delta.is_none() && kept_now.get(change.file.idx()).copied().unwrap_or(false)
                    })
        });
        if stale {
            known.remove(&c.id);
            gone.insert(c.id);
        }
    }
    if let Err(e) = store.forget(&gone) {
        tracing::warn!("the line store could not be rewritten, so it was removed: {e}");
    }
}

fn keep_left_out(index: &Index, plan: &LinePlan, store: &LineStore) {
    let current = (0..index.paths.len()).filter_map(|i| {
        let file = FileId(i as u32);
        plan.skips_file(file)
            .then(|| index.paths.path(file))
            .flatten()
    });
    let departed = index
        .paths
        .departures()
        .filter(|(file, _)| plan.skips_file(*file))
        .map(|(_, path)| path);
    if let Err(e) = store.keep_left_out(current.chain(departed)) {
        tracing::warn!("the files left out of the line store were not recorded: {e}");
    }
}

#[allow(clippy::too_many_arguments)]
fn count_into<S: RepoSource>(
    source: &S,
    index: &Index,
    plan: &LinePlan,
    store: Option<&LineStore>,
    known: &mut Known,
    mut todo: Vec<usize>,
    until: Option<Instant>,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<usize, S::Error> {
    let bits = match (&plan.mainline, todo.is_empty()) {
        (Some(bits), _) => Cow::Borrowed(bits.as_slice()),
        (None, false) => Cow::Owned(mainline(source, index)?.bits),
        (None, true) => Cow::Borrowed(&[][..]),
    };
    order(&mut todo, &bits);
    let on_line = todo
        .iter()
        .filter(|&&i| bits.get(i).is_some_and(|b| b & REACHABLE != 0))
        .count();
    let mut kept = Kept {
        store,
        known,
        done: 0,
        total: todo.len() as u64,
        progress,
    };
    (kept.progress)(0, kept.total);
    let mut work: Vec<u32> = Vec::with_capacity(todo.len());
    let mut without = Settled::default();
    for &i in &todo {
        let Some(c) = index.commits.get(i) else {
            continue;
        };
        let changes = index.changes_of(c);
        if !changes.is_empty() && changes.iter().all(|ch| plan.skips_file(ch.file)) {
            without
                .deltas
                .resize(without.deltas.len() + changes.len(), None);
            without.commit(i as u32, &c.id, changes.len());
        } else {
            work.push(i as u32);
        }
    }
    kept.add(&without);
    drop(without);
    if !work.is_empty() && !past(until) {
        count_work(source, index, plan, &work, until, &mut kept)?;
    }
    Ok(on_line)
}

fn past(until: Option<Instant>) -> bool {
    until.is_some_and(|t| Instant::now() >= t)
}

fn count_work<S: RepoSource>(
    source: &S,
    index: &Index,
    plan: &LinePlan,
    work: &[u32],
    until: Option<Instant>,
    kept: &mut Kept<'_>,
) -> Result<(), S::Error> {
    let dir = kept.store.map(LineStore::dir);
    let trail = match &plan.trail {
        Some(trail) => Arc::clone(trail),
        None => Arc::new(Trail::of(source, dir, index)?),
    };
    let mut counting = Counting {
        source,
        index,
        plan,
        trail,
        hunks: dir.map(HunkStore::in_dir),
    };
    let begun = Instant::now();
    let mut start = 0;
    let mut size = until.map_or(work.len(), |_| FIRST_PART);
    while start < work.len() && !past(until) {
        let end = (start + size).min(work.len());
        if !counting.count(work.get(start..end).unwrap_or_default(), until, kept)? {
            break;
        }
        start = end;
        size = next_size(start, work.len() - start, begun.elapsed(), until);
    }
    Ok(())
}

fn next_size(done: usize, left: usize, spent: Duration, until: Option<Instant>) -> usize {
    let Some(until) = until else {
        return left;
    };
    let time = until.saturating_duration_since(Instant::now());
    let fits = done as f64 * time.as_secs_f64() / spent.as_secs_f64().max(1e-6);
    if fits * 0.8 >= left as f64 {
        left
    } else {
        ((fits / 4.0) as usize).max(FIRST_PART)
    }
}

/// A number that is near for paths that end alike: how git orders files to store versions of them as deltas of one another.
pub(crate) fn ends_like(path: &[u8]) -> u32 {
    path.iter()
        .filter(|b| !b.is_ascii_whitespace())
        .fold(0u32, |hash, &b| {
            (hash >> 2).wrapping_add(u32::from(b) << 24)
        })
}

fn near(index: &Index, steps: &Steps) -> Vec<u32> {
    let mut changed = vec![false; index.paths.path_names().count()];
    for step in steps.parts().flatten() {
        if let Some(slot) = changed.get_mut(step.path.0 as usize) {
            *slot = true;
        }
    }
    let mut order: Vec<(u32, &[u8], u32)> = index
        .paths
        .path_names()
        .zip(&changed)
        .filter(|(_, &changed)| changed)
        .map(|((id, path), _)| (ends_like(path), path, id.0))
        .collect();
    sort_on_threads(&mut order);
    let mut near = vec![0; changed.len()];
    for (place, (_, _, id)) in (0u32..).zip(order) {
        if let Some(slot) = near.get_mut(id as usize) {
            *slot = place;
        }
    }
    near
}

struct Counting<'a, S: RepoSource> {
    source: &'a S,
    index: &'a Index,
    plan: &'a LinePlan,
    trail: Arc<Trail>,
    hunks: Option<HunkStore>,
}

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
struct Ask {
    near: u32,
    change: u32,
    pair: Pair,
}

const NOTHING: Ask = Ask {
    near: u32::MAX,
    change: u32::MAX,
    pair: Pair {
        before: Tag::NONE,
        after: Tag::NONE,
    },
};

struct Wanted {
    pair_of: Vec<u32>,
    odd: Odd,
}

#[derive(Default)]
struct Odd {
    moved: Vec<(u32, Vec<u32>)>,
    unlike: Vec<u32>,
}

impl Odd {
    fn paths(&self, place: u32, changes: &[FileChange]) -> &[u32] {
        let renamed = changes.first().filter(|c| c.kind == ChangeKind::Renamed);
        let at = renamed.and_then(|_| self.moved.binary_search_by_key(&place, |m| m.0).ok());
        let moved = at.and_then(|at| self.moved.get(at));
        moved.map(|m| m.1.as_slice()).unwrap_or_default()
    }
}

fn path_of(paths: &[u32], change: usize) -> usize {
    paths.get(change).map_or(change, |&path| path as usize)
}

#[derive(Default)]
struct Pairs {
    all: Vec<Pair>,
    ends: Vec<usize>,
}

impl Pairs {
    fn last_end(&self) -> usize {
        self.ends.last().copied().unwrap_or(0)
    }

    fn add_path(&mut self, from: usize) {
        if from > self.last_end() && self.all.len() - self.last_end() > RUN {
            self.ends.push(from);
        }
        while self.all.len() - self.last_end() > LONGEST_RUN {
            self.ends.push(self.last_end() + LONGEST_RUN);
        }
    }

    fn end(&mut self) {
        if self.all.len() > self.last_end() {
            self.ends.push(self.all.len());
        }
    }

    fn runs(&self) -> Vec<&[Pair]> {
        let starts = std::iter::once(0).chain(self.ends.iter().copied());
        let runs = starts.zip(&self.ends);
        runs.filter_map(|(from, &to)| self.all.get(from..to))
            .collect()
    }
}

struct Answers {
    runs: Vec<Option<Compared>>,
    ends: Vec<usize>,
}

impl Answers {
    fn of(&self, pair: usize) -> Option<Answer<'_>> {
        let run = self.ends.partition_point(|&end| end <= pair);
        let from = run.checked_sub(1).and_then(|before| self.ends.get(before));
        let place = pair - from.copied().unwrap_or(0);
        Some(self.runs.get(run)?.as_ref()?.get(place))
    }
}

fn versions_of(step: &Step) -> Option<Pair> {
    if step.symlink() {
        return None;
    }
    let (before, after) = (step.before(), step.after());
    match step.kind() {
        RawChangeKind::Deleted => Some(Pair {
            before: Tag::NONE,
            after: before,
        }),
        RawChangeKind::Modified if before.is_none() => None,
        _ => Some(Pair { before, after }),
    }
}

impl<S: RepoSource> Counting<'_, S> {
    fn count(
        &mut self,
        places: &[u32],
        until: Option<Instant>,
        kept: &mut Kept<'_>,
    ) -> Result<bool, S::Error> {
        let gathering = tracing::info_span!("pairs", commits = places.len()).entered();
        let steps = self.trail.steps(self.index, places);
        let (pairs, wanted) = gather(self.index, self.plan, places, steps);
        drop(gathering);
        let comparing = tracing::info_span!("compare", pairs = pairs.all.len()).entered();
        let runs = self.source.compare_versions(&pairs.runs(), until)?;
        drop(comparing);
        let Pairs { all, ends } = pairs;
        drop(all);
        let answers = Answers { runs, ends };

        let _settling = tracing::info_span!("settle").entered();
        let settling = Settling {
            index: self.index,
            wanted: &wanted,
            answers: &answers,
        };
        let mut finished = true;
        let mut unclear = Vec::new();
        let shares: Vec<&[u32]> = places.chunks(SHARE).collect();
        for shares in shares.chunks(2 * threads(usize::MAX)) {
            for settled in of_each(shares.to_vec(), |places| settling.settle(places, &[])) {
                finished &= !settled.cut_short;
                self.keep(&settled, kept);
                unclear.extend(settled.unclear);
            }
        }
        let steps = self.trail.steps(self.index, &unclear);
        let mut by_hand = Vec::new();
        for (n, &place) in unclear.iter().enumerate() {
            let steps = steps.of(n).unwrap_or_default();
            by_hand.extend(self.by_hand(place, steps, &settling)?);
        }
        self.keep(&settling.settle(&unclear, &by_hand), kept);
        Ok(finished)
    }

    fn keep(&mut self, settled: &Settled, kept: &mut Kept<'_>) {
        kept.add(settled);
        let hunks = self.hunks.as_mut();
        if let Some(Err(e)) = hunks.map(|hunks| hunks.append(&settled.hunks)) {
            tracing::warn!("the hunks were not kept: {e}");
            self.hunks = None;
        }
    }

    fn by_hand(
        &self,
        place: u32,
        steps: &[Step],
        settling: &Settling<'_>,
    ) -> Result<Vec<(u32, Compared)>, S::Error> {
        let mut out = Vec::new();
        let Some(commit) = self.index.commits.get(place as usize) else {
            return Ok(out);
        };
        let changes = self.index.changes_of(commit);
        let paths = settling.wanted.odd.paths(place, changes);
        for (n, at) in (commit.changes_start..).take(changes.len()).enumerate() {
            let step = steps.get(path_of(paths, n));
            let (Some(Answer::Unclear), Some(step)) = (settling.answer(at), step) else {
                continue;
            };
            let path = self.index.paths.path_name(step.path).unwrap_or_default();
            let parents = self.source.parents_of(&[commit.id])?.pop().flatten();
            let parent = parents.and_then(|p| p.first().map(|p| p.0));
            let (then, now) = (parent.map(|p| (p, path)), Some((commit.id, path)));
            let (before, after) = match step.kind() {
                RawChangeKind::Added => (None, now),
                RawChangeKind::Modified => (then, now),
                RawChangeKind::Deleted => (None, then),
            };
            out.push((at, self.source.compare_at(before, after)?));
        }
        Ok(out)
    }
}

fn gather(index: &Index, plan: &LinePlan, places: &[u32], steps: Steps) -> (Pairs, Wanted) {
    let near = near(index, &steps);
    let changes_in = |places: &[u32]| -> usize {
        let commits = places.iter().map(|&p| index.commits.get(p as usize));
        commits.flatten().map(|c| c.changes_len as usize).sum()
    };
    let mut asks = vec![NOTHING; changes_in(places)];
    let mut shares = Vec::new();
    let mut rest = asks.as_mut_slice();
    for (n, places) in places.chunks(SHARE).enumerate() {
        let (own, more) = std::mem::take(&mut rest).split_at_mut(changes_in(places));
        shares.push((n * SHARE, places, own));
        rest = more;
    }
    let mut odd = Odd::default();
    for share in of_each(shares, |(from, places, asks)| {
        ask(index, plan, &near, places, |n| steps.of(from + n), asks)
    }) {
        odd.moved.extend(share.moved);
        odd.unlike.extend(share.unlike);
    }
    odd.moved.sort_unstable();
    drop((steps, near));

    sort_on_threads(&mut asks);
    asks.truncate(asks.partition_point(|a| a.change != u32::MAX));
    let mut pair_of = vec![0; index.changes.len()];
    let mut pairs = Pairs::default();
    pairs.all.reserve_exact(asks.len());
    for path in asks.chunk_by(|a, b| a.near == b.near) {
        let from = pairs.all.len();
        let mut known: HashMap<Pair, u32> = HashMap::default();
        for ask in path {
            let number = *known.entry(ask.pair).or_insert_with(|| {
                pairs.all.push(ask.pair);
                pairs.all.len() as u32
            });
            if let Some(slot) = pair_of.get_mut(ask.change as usize) {
                *slot = number;
            }
        }
        pairs.add_path(from);
    }
    pairs.end();
    (pairs, Wanted { pair_of, odd })
}

fn ask<'t>(
    index: &Index,
    plan: &LinePlan,
    near: &[u32],
    places: &[u32],
    steps_of: impl Fn(usize) -> Option<&'t [Step]>,
    asks: &mut [Ask],
) -> Odd {
    let mut odd = Odd::default();
    let mut slots = asks.iter_mut();
    for (n, &place) in places.iter().enumerate() {
        let Some(commit) = index.commits.get(place as usize) else {
            continue;
        };
        let steps = steps_of(n).unwrap_or_default();
        let changes = index.changes_of(commit);
        let paired = paired(steps);
        if paired.len() != changes.len() {
            odd.unlike.push(place);
            continue;
        }
        for ((at, change), &(path, from)) in (commit.changes_start..).zip(changes).zip(&paired) {
            let step = steps.get(path);
            let step = step.filter(|_| from.is_none() && !plan.skips_file(change.file));
            let Some((path, pair)) = step.and_then(|s| Some((s.path, versions_of(s)?))) else {
                continue;
            };
            if let Some(slot) = slots.next() {
                *slot = Ask {
                    near: near.get(path.idx()).copied().unwrap_or(0),
                    change: at,
                    pair,
                };
            }
        }
        if paired.first().is_some_and(|p| p.1.is_some()) {
            let paths = paired.iter().map(|p| p.0 as u32);
            odd.moved.push((place, paths.collect()));
        }
    }
    odd
}

enum Stop {
    CutShort,
    Missing,
    Unclear,
}

#[derive(Default)]
struct Settled {
    commits: Vec<(u32, u32)>,
    deltas: Vec<Option<LineDelta>>,
    lines: Vec<u8>,
    hunks: HunkBlock,
    unclear: Vec<u32>,
    cut_short: bool,
}

impl Settled {
    fn commit(&mut self, place: u32, id: &Oid, count: usize) {
        let from = self.deltas.len().saturating_sub(count);
        let deltas = self.deltas.get(from..).unwrap_or_default();
        pack_lines(&mut self.lines, id, deltas);
        self.commits.push((place, deltas.len() as u32));
    }
}

struct Settling<'a> {
    index: &'a Index,
    wanted: &'a Wanted,
    answers: &'a Answers,
}

impl Settling<'_> {
    fn answer(&self, change: u32) -> Option<Answer<'_>> {
        let pair = self.wanted.pair_of.get(change as usize)?;
        self.answers.of(pair.checked_sub(1)? as usize)
    }

    fn settle(&self, places: &[u32], by_hand: &[(u32, Compared)]) -> Settled {
        let mut out = Settled::default();
        let mut found: Vec<Option<Hunks<'_>>> = Vec::new();
        for &place in places {
            let commit = self.index.commits.get(place as usize);
            let Some(commit) = commit.filter(|_| !self.wanted.odd.unlike.contains(&place)) else {
                continue;
            };
            let changes = self.index.changes_of(commit);
            let paths = self.wanted.odd.paths(place, changes);
            found.clear();
            let from = out.deltas.len();
            let mut each = (commit.changes_start..).zip(changes).enumerate();
            let told: Result<(), Stop> = each.try_for_each(|(n, (at, change))| {
                let hunks = self.hunks_of(at, change, by_hand)?;
                if change.kind == ChangeKind::Modified {
                    let path = path_of(paths, n);
                    found.resize(found.len().max(path + 1), None);
                    if let Some(slot) = found.get_mut(path) {
                        *slot = hunks;
                    }
                }
                let delta = hunks.map(Hunks::delta);
                out.deltas.push(match change.kind {
                    ChangeKind::Deleted => delta.map(|d| LineDelta {
                        added: d.removed,
                        removed: d.added,
                    }),
                    _ => delta,
                });
                Ok(())
            });
            match told {
                Ok(()) => {
                    out.commit(place, &commit.id, changes.len());
                    out.hunks.add(&commit.id, found.iter().copied());
                    continue;
                }
                Err(Stop::CutShort) => out.cut_short = true,
                Err(Stop::Unclear) => out.unclear.push(place),
                Err(Stop::Missing) => {}
            }
            out.deltas.truncate(from);
        }
        out
    }

    fn hunks_of<'t>(
        &'t self,
        at: u32,
        change: &FileChange,
        by_hand: &'t [(u32, Compared)],
    ) -> Result<Option<Hunks<'t>>, Stop> {
        if change.kind == ChangeKind::Renamed {
            return Ok(Some(Hunks::default()));
        }
        if self.wanted.pair_of.get(at as usize).is_none_or(|&p| p == 0) {
            return Ok(None);
        }
        let answer = match by_hand.iter().find(|h| h.0 == at) {
            Some((_, compared)) => Some(compared.get(0)),
            None => self.answer(at),
        };
        match answer {
            None => Err(Stop::CutShort),
            Some(Answer::Missing) => Err(Stop::Missing),
            Some(Answer::Unclear) => Err(Stop::Unclear),
            Some(Answer::Uncounted) => Ok(None),
            Some(Answer::Hunks(hunks)) => Ok(Some(hunks)),
        }
    }
}

/// The changes of a commit as the Index holds them: each by its place among the steps, with the file it was renamed from.
pub(crate) fn paired(steps: &[Step]) -> Vec<(usize, Option<usize>)> {
    pair_exact(steps.len(), |i| {
        let step = steps.get(i);
        let kind = step.map_or(RawChangeKind::Modified, Step::kind);
        let blob = step.map(|s| match kind {
            RawChangeKind::Deleted => s.before(),
            _ => s.after(),
        });
        (kind, blob.filter(|b| !b.is_none()))
    })
}

fn masked(
    plan: &LinePlan,
    index: &Index,
    c: &CommitMeta,
    deltas: &[Option<LineDelta>],
) -> Option<Vec<Option<LineDelta>>> {
    let changes = index.changes_of(c);
    (changes.len() == deltas.len()).then(|| {
        changes
            .iter()
            .zip(deltas)
            .map(|(change, delta)| {
                if plan.skips_file(change.file) {
                    None
                } else {
                    *delta
                }
            })
            .collect()
    })
}

/// What `remask` did: the commits whose changes or settled mark it rewrote, and among them those it marked not settled because a file now kept was never counted in them, which the line pass counts again without the store.
#[derive(Debug, Default)]
pub struct Remasked {
    pub rewritten: Vec<usize>,
    pub recount: std::collections::HashSet<Oid>,
}

/// Brings the settled lines in the Index's changes, masked when the files in `flipped` were kept or left out the other way, to `plan`'s masking: changes of files now left out lose their lines, and changes of files now kept get theirs from the store, or, when the store has none for them, their commit is marked not settled to be counted again.
pub fn remask(
    index: &mut Index,
    plan: &LinePlan,
    store: Option<&LineStore>,
    flipped: &[usize],
    settled: &mut [u8],
) -> Remasked {
    if flipped.is_empty() {
        return Remasked::default();
    }
    let mut flips = vec![false; index.paths.len()];
    for &f in flipped {
        if let Some(slot) = flips.get_mut(f) {
            *slot = true;
        }
    }
    let flips_file = |file: FileId| flips.get(file.idx()).copied().unwrap_or(false);
    let mut rewritten = Vec::new();
    let mut recount = std::collections::HashSet::new();
    let mut wanted = std::collections::HashSet::new();
    for i in 0..index.commits.len() {
        let Some(c) = index.commits.get(i).copied() else {
            continue;
        };
        if settled.get(i).copied().unwrap_or(0) == 0 || plan.skips_commit(i, &c) {
            continue;
        }
        let Some(slots) = index.changes.get(c.changes()) else {
            continue;
        };
        let mut cleared = false;
        let mut restore = false;
        for change in slots.iter().filter(|ch| flips_file(ch.file)) {
            if plan.skips_file(change.file) {
                cleared |= change.lines().is_some();
            } else {
                restore = true;
            }
        }
        if cleared {
            if let Some(slots) = index.changes.get_mut(c.changes()) {
                for slot in slots.iter_mut().filter(|ch| flips_file(ch.file)) {
                    if plan.skips_file(slot.file) {
                        slot.set_lines(None);
                    }
                }
            }
            rewritten.push(i);
        }
        if restore {
            wanted.insert(c.id);
        }
    }
    let known = match (store, wanted.is_empty()) {
        (Some(store), false) => store.read_some(&wanted),
        _ => Counted::default(),
    };
    for i in 0..index.commits.len() {
        let Some(c) = index.commits.get(i).copied() else {
            continue;
        };
        if !wanted.contains(&c.id) {
            continue;
        }
        let Some(slots) = index.changes.get_mut(c.changes()) else {
            continue;
        };
        rewritten.push(i);
        let restored = |file| flips_file(file) && !plan.skips_file(file);
        let deltas = known.get(&c.id).filter(|d| {
            d.len() == slots.len()
                && !slots
                    .iter()
                    .zip(d.iter())
                    .any(|(slot, delta)| restored(slot.file) && delta.is_none())
        });
        let Some(deltas) = deltas else {
            if let Some(s) = settled.get_mut(i) {
                *s = 0;
            }
            recount.insert(c.id);
            continue;
        };
        for (slot, delta) in slots.iter_mut().zip(deltas) {
            if restored(slot.file) {
                slot.set_lines(*delta);
            }
        }
    }
    rewritten.sort_unstable();
    rewritten.dedup();
    Remasked { rewritten, recount }
}

/// Counts the lines of the commits the kept columns do not hold settled, as `line_pass` does, writing them into the Index's changes and marking them settled there; every other commit's lines are already in the Index. The commits in `recount` are counted again whatever the store holds for them. Returns the pass and the commits it settled, for the columns to keep.
pub fn line_pass_kept<S: RepoSource>(
    source: &S,
    index: &mut Index,
    plan: &LinePlan,
    store: Option<&LineStore>,
    settled: &mut [u8],
    recount: &std::collections::HashSet<Oid>,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<(LinePass, Vec<usize>), S::Error> {
    let span = tracing::info_span!(
        "line_pass",
        commits = Empty,
        mainline = Empty,
        counted = Empty,
        left = Empty,
        kept = true
    );
    let _entered = span.enter();
    let until = plan.budget.and_then(|b| Instant::now().checked_add(b));
    let open: Vec<usize> = index
        .commits
        .iter()
        .enumerate()
        .filter(|(i, c)| !plan.skips_commit(*i, c) && settled.get(*i).copied().unwrap_or(0) == 0)
        .map(|(i, _)| i)
        .collect();
    let wanted: std::collections::HashSet<Oid> = open
        .iter()
        .filter_map(|&i| index.commits.get(i).map(|c| c.id))
        .collect();
    let mut counted = store.map(|s| s.read_some(&wanted)).unwrap_or_default();
    if let Some(store) = store {
        forget_uncounted(index, plan, store, recount, &mut counted);
    }
    let mut known = Known::of(index, open.iter().copied(), counted);
    let unknown = open.iter().copied().filter(|&i| known.get(i).is_none());
    let todo: Vec<usize> = unknown.collect();
    span.record("commits", todo.len());
    let mainline_count = count_into(
        source, index, plan, store, &mut known, todo, until, progress,
    )?;
    span.record("mainline", mainline_count);

    let mut newly = Vec::new();
    for &i in &open {
        let Some(c) = index.commits.get(i).copied() else {
            continue;
        };
        let Some(lines) = known.get(i).and_then(|d| masked(plan, index, &c, d)) else {
            continue;
        };
        if let Some(slots) = index.changes.get_mut(c.changes()) {
            for (slot, delta) in slots.iter_mut().zip(lines) {
                slot.set_lines(delta);
            }
        }
        if let Some(s) = settled.get_mut(i) {
            *s = 1;
        }
        newly.push(i);
    }
    let mut marks = vec![true; index.commits.len()];
    let (mut counted, mut left) = (0u64, 0u64);
    for (i, c) in index.commits.iter().enumerate() {
        if plan.skips_commit(i, c) {
            continue;
        }
        if settled.get(i).copied().unwrap_or(0) == 0 {
            left += 1;
            if let Some(m) = marks.get_mut(i) {
                *m = false;
            }
        } else {
            counted += 1;
        }
    }
    span.record("counted", counted);
    span.record("left", left);
    if let Some(store) = store {
        keep_left_out(index, plan, store);
    }
    Ok((
        LinePass {
            lines: Vec::new(),
            ignored: source.blame_ignore_revs()?,
            counted,
            left,
            settled: marks,
        },
        newly,
    ))
}

fn order(todo: &mut [usize], mainline: &[u8]) {
    todo.sort_unstable_by_key(|&i| {
        let on_mainline = mainline.get(i).is_some_and(|b| b & REACHABLE != 0);
        (!on_mainline, Reverse(i))
    });
}

struct Known {
    at: Vec<[u32; 2]>,
    deltas: Vec<Option<LineDelta>>,
}

impl Known {
    fn of(index: &Index, places: impl Iterator<Item = usize>, counted: Counted) -> Known {
        let mut known = Known {
            at: vec![[0; 2]; index.commits.len()],
            deltas: Vec::new(),
        };
        if counted.is_empty() {
            return known;
        }
        for place in places {
            let commit = index.commits.get(place);
            if let Some(deltas) = commit.and_then(|c| counted.get(&c.id)) {
                known.add(place as u32, deltas);
            }
        }
        known
    }

    fn add(&mut self, place: u32, deltas: &[Option<LineDelta>]) {
        self.deltas.extend_from_slice(deltas);
        if let Some(at) = self.at.get_mut(place as usize) {
            *at = [self.deltas.len() as u32 + 1, deltas.len() as u32];
        }
    }

    fn get(&self, place: usize) -> Option<&[Option<LineDelta>]> {
        let [end, count] = self.at.get(place)?.map(|n| n as usize);
        let end = end.checked_sub(1)?;
        self.deltas.get(end - count..end)
    }
}

struct Kept<'a> {
    store: Option<&'a LineStore>,
    known: &'a mut Known,
    done: u64,
    total: u64,
    progress: &'a mut dyn FnMut(u64, u64),
}

impl Kept<'_> {
    fn add(&mut self, settled: &Settled) {
        if settled.commits.is_empty() {
            return;
        }
        if let Some(store) = self.store {
            let _ = store.append_packed(&settled.lines);
        }
        let mut from = 0;
        for &(place, count) in &settled.commits {
            let deltas = settled.deltas.get(from..from + count as usize);
            self.known.add(place, deltas.unwrap_or_default());
            from += count as usize;
        }
        self.done += settled.commits.len() as u64;
        (self.progress)(self.done, self.total);
    }
}

pub fn ignore_rev_names(text: &[u8]) -> Vec<String> {
    String::from_utf8_lossy(text)
        .lines()
        .filter_map(|l| {
            let l = l.split('#').next().unwrap_or("").trim();
            (l.len() >= 4 && l.len() <= 40 && l.bytes().all(|b| b.is_ascii_hexdigit()))
                .then(|| l.to_ascii_lowercase())
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mainline::FIRST_PARENT;

    #[test]
    fn the_mainline_comes_first_and_each_part_newest_first() {
        let mut todo = vec![0, 1, 2, 3, 4];
        let bits = [REACHABLE | FIRST_PARENT, 0, REACHABLE, 0, REACHABLE];
        order(&mut todo, &bits);
        assert_eq!(todo, vec![4, 2, 0, 3, 1]);
    }

    #[test]
    fn everything_left_is_counted_at_once_when_there_is_time_for_it() {
        let spent = Duration::from_secs(1);
        let in_seconds = |n| Instant::now().checked_add(Duration::from_secs(n));
        assert_eq!(next_size(4_096, 1_000_000, spent, None), 1_000_000);
        assert_eq!(next_size(4_096, 300_000, spent, in_seconds(100)), 300_000);
        let part = next_size(4_096, 1_000_000, spent, in_seconds(100));
        assert!((90_000..110_000).contains(&part), "{part}");
        assert_eq!(next_size(4_096, 1_000_000, spent, in_seconds(0)), 4_096);
    }

    #[test]
    fn the_pairs_of_a_path_are_in_one_run_unless_they_are_very_many() {
        let mut pairs = Pairs::default();
        for count in [3, 5, 1, RUN, 2 * RUN, 1, LONGEST_RUN + 2, 1, 0] {
            let from = pairs.all.len();
            pairs.all.extend((0..count).map(|n| Pair {
                before: Tag::starting([0, 0, 0, 0, from as u8]),
                after: Tag::starting([0, 0, 0, 0, n as u8]),
            }));
            pairs.add_path(from);
        }
        pairs.end();
        let runs = pairs.runs();
        let lens: Vec<usize> = runs.iter().map(|r| r.len()).collect();
        assert_eq!(lens, [8, 1, RUN, 2 * RUN, 1, LONGEST_RUN, 3]);
        assert_eq!(runs.concat(), pairs.all);
    }

    #[test]
    fn without_a_mainline_everything_is_newest_first() {
        let mut todo = vec![0, 2, 1];
        order(&mut todo, &[]);
        assert_eq!(todo, vec![2, 1, 0]);
    }
}
