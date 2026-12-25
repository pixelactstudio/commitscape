use std::borrow::Cow;
use std::cmp::Ordering;
use std::collections::HashSet;
use std::ops::Range;
use std::sync::Arc;

use commitscape_core::{AuthorId, CommitKind, FileId, Index};
use commitscape_metrics::facts::{self, Seen, Track, NONE};
use commitscape_metrics::quick::QuickMap;
use commitscape_metrics::{Analysis, Owner};
use rayon::prelude::*;
use serde::Serialize;

use super::dirs::{Dirs, Holds, Touch};
use super::risk;
use crate::api::{Context, PersonRef};
use crate::over_time::{first_of, Periods, Step};
use crate::presence::{Lasts, Presence};

pub const DAY: i64 = 86_400;

pub const STEP_INTO: f64 = 0.8;

const STEPS_MAX: usize = 4;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Counted {
    pub commits: u32,
    pub counts: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Knower {
    pub person: PersonRef,
    pub commits: u32,
    pub share: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RowMain {
    pub person: PersonRef,
    pub commits: u32,
    pub share: f64,
    pub state: Presence,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LandFile {
    pub path: String,
    pub lines: u32,
    pub commits: u32,
    pub person: Option<u32>,
    pub state: Option<Presence>,
}

/// A part of a whole from 0 to 1, rounded to three places; 0 of nothing.
pub fn ratio(part: u64, whole: u64) -> f64 {
    if whole == 0 {
        0.0
    } else {
        (part as f64 / whole as f64 * 1000.0).round() / 1000.0
    }
}

/// The periods and days of a Window that commits are laid on by their Landing Day, on the Report clock.
pub struct Axis {
    pub periods: Periods,
    pub first_day: i64,
    pub days: usize,
    spans: Vec<Range<usize>>,
    clock: i64,
}

impl Axis {
    /// The Window's weeks, or its months when it is longer than 400 days.
    pub fn of(a: &Analysis<'_>) -> Axis {
        Axis::with(a, Periods::of(a))
    }

    /// The Window's calendar months.
    pub fn months(a: &Analysis<'_>) -> Axis {
        Axis::with(a, Periods::on_clock(a, Step::Month))
    }

    fn with(a: &Analysis<'_>, periods: Periods) -> Axis {
        let first_day = a.day(first_of(a));
        let last_day = a.day(a.window().to);
        Axis {
            spans: periods.spans(a),
            periods,
            first_day,
            days: (last_day - first_day).max(0) as usize + 1,
            clock: a.clock(0),
        }
    }

    pub fn len(&self) -> usize {
        self.periods.starts.len()
    }

    pub fn is_empty(&self) -> bool {
        self.periods.starts.is_empty()
    }

    /// Where the Window's commits of each period are in the Track.
    pub fn spans(&self) -> &[Range<usize>] {
        &self.spans
    }

    /// The day of the Window a moment falls on.
    pub fn day(&self, time: i64) -> usize {
        let n = (time + self.clock).div_euclid(DAY) - self.first_day;
        usize::try_from(n).unwrap_or(0).min(self.days - 1)
    }

    /// How many of some commits, given by their positions in order, fall in each period.
    pub fn count(&self, positions: &[u32]) -> Vec<u32> {
        let mut rest = positions;
        self.spans
            .iter()
            .map(|span| {
                let here = rest.partition_point(|&p| (p as usize) < span.end);
                rest = rest.get(here..).unwrap_or_default();
                here as u32
            })
            .collect()
    }

    pub fn by_week(&self) -> bool {
        self.periods.step == Step::Week
    }

    pub fn told(&self) -> risk::Periods {
        risk::Periods {
            step: self.periods.step.word().to_string(),
            starts: self.periods.starts.clone(),
        }
    }
}

pub fn add(counts: &mut [u32], at: usize) {
    if let Some(n) = counts.get_mut(at) {
        *n += 1;
    }
}

/// Cuts some things down to the first few in an order, and puts those in it.
pub fn first_few<T>(all: &mut Vec<T>, few: usize, mut order: impl FnMut(&T, &T) -> Ordering) {
    if all.len() > few {
        all.select_nth_unstable_by(few, &mut order);
        all.truncate(few);
    }
    all.sort_unstable_by(order);
}

/// A folder or a file commits are counted for, with what HEAD says of it.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Group {
    pub path: Vec<u8>,
    pub lines: u64,
    pub files: u32,
    pub last: Option<i64>,
    pub hotspots: u32,
}

impl Group {
    pub fn name(&self) -> String {
        String::from_utf8_lossy(&self.path).into_owned()
    }
}

/// What a group is made of: folders that are not in one another, with everything in them, or one file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Part {
    Folders(Vec<u32>),
    File(FileId),
}

/// Some folders and files whose commits are counted.
pub struct Groups {
    pub list: Vec<Group>,
    parts: Vec<Part>,
    dirs: Arc<Dirs>,
}

/// The counted commits of a group in a Window, each once however many of its files it changed: by period, by day when periods are weeks, and by the person who made them, with who made its Bulk Commits beside.
#[derive(Debug, Clone, Default)]
pub struct Tally {
    pub commits: u32,
    pub fixes: u32,
    pub counts: Vec<u32>,
    pub days: Vec<u32>,
    pub people: Vec<Owner>,
    pub bulk: Vec<Owner>,
    pub last: Option<i64>,
}

/// Some of the positions of a span, each once however often it is marked.
struct Marks {
    from: usize,
    words: Vec<u64>,
}

impl Marks {
    fn in_span(span: &Range<usize>) -> Marks {
        Marks {
            from: span.start,
            words: vec![0; span.len().div_ceil(64)],
        }
    }

    fn mark(&mut self, positions: &[u32]) {
        for &p in positions {
            let n = p as usize - self.from;
            if let Some(word) = self.words.get_mut(n / 64) {
                *word |= 1 << (n % 64);
            }
        }
    }

    fn many(&self) -> usize {
        self.words.iter().map(|w| w.count_ones() as usize).sum()
    }

    /// The positions marked, in order.
    fn list(&self) -> Vec<u32> {
        let mut out = Vec::with_capacity(self.many());
        for (n, &word) in self.words.iter().enumerate() {
            let mut left = word;
            while left != 0 {
                out.push((self.from + n * 64) as u32 + left.trailing_zeros());
                left &= left - 1;
            }
        }
        out
    }
}

/// The Window's Hotspots in each folder, at any depth.
pub fn hot_in(dirs: &Dirs, hot: &HashSet<FileId>) -> QuickMap<u32, u32> {
    let mut out: QuickMap<u32, u32> = QuickMap::default();
    for own in hot.iter().filter_map(|&f| dirs.of_file(f)) {
        for d in dirs.up(own) {
            *out.entry(d).or_default() += 1;
        }
    }
    out
}

impl Groups {
    pub fn new(dirs: Arc<Dirs>) -> Groups {
        Groups {
            list: Vec::new(),
            parts: Vec::new(),
            dirs,
        }
    }

    /// Adds some folders as one group under a path, with what the files people wrote at HEAD in them come to and how many of them are Hotspots.
    pub fn push_folders(&mut self, path: &[u8], folders: Vec<u32>, hot: &QuickMap<u32, u32>) {
        let mut group = Group {
            path: path.to_vec(),
            ..Group::default()
        };
        for &d in &folders {
            let Holds { lines, files, last } = self.dirs.held(d);
            group.lines += lines;
            group.files += files;
            group.last = group.last.max(last);
            group.hotspots += hot.get(&d).copied().unwrap_or(0);
        }
        self.list.push(group);
        self.parts.push(Part::Folders(folders));
    }

    /// Adds one file as a group.
    pub fn push_file(&mut self, group: Group, file: FileId) {
        self.list.push(group);
        self.parts.push(Part::File(file));
    }

    /// For each folder of `Dirs`, the group of folders it is in, when none of them is in another's; `NONE` for one in none.
    pub fn numbers(&self) -> Vec<u32> {
        let own = (0u32..).zip(&self.parts).flat_map(|(n, part)| {
            let folders: &[u32] = match part {
                Part::Folders(folders) => folders,
                Part::File(_) => &[],
            };
            folders.iter().map(move |&d| (d, n))
        });
        self.dirs.spread_down(own)
    }

    fn positions<'p>(&'p self, a: &'p Analysis<'_>, group: usize, bulk: bool) -> Cow<'p, [u32]> {
        let span = a.span();
        let touch = if bulk { Touch::Bulk } else { Touch::Counted };
        match self.parts.get(group) {
            Some(Part::Folders(folders)) => match folders.as_slice() {
                [one] => Cow::Borrowed(self.dirs.touched(touch, *one, span)),
                many => {
                    let mut all = Marks::in_span(span);
                    for &d in many {
                        all.mark(self.dirs.touched(touch, d, span));
                    }
                    Cow::Owned(all.list())
                }
            },
            Some(Part::File(file)) => {
                let touched = a.by_file().within(file.idx(), span).iter().copied();
                let mut own: Vec<u32> = touched
                    .filter(|&p| a.track().is_counted(p as usize) != bulk)
                    .collect();
                own.dedup();
                Cow::Owned(own)
            }
            None => Cow::Borrowed(&[]),
        }
    }

    /// The Window's counted commits of a group, by their positions in the Track.
    pub fn counted<'p>(&'p self, a: &'p Analysis<'_>, group: usize) -> Cow<'p, [u32]> {
        self.positions(a, group, false)
    }

    /// What the Window did in each of some groups.
    pub fn tallies(&self, a: &Analysis<'_>, axis: &Axis, groups: &[usize]) -> Vec<Tally> {
        let people = a.index().authors.len();
        groups
            .par_iter()
            .with_min_len(8)
            .map_init(
                || facts::Tally::new(people),
                |makers, &group| {
                    let (counted, bulk) = (
                        self.positions(a, group, false),
                        self.positions(a, group, true),
                    );
                    Tally::of(a, axis, &counted, &bulk, makers)
                },
            )
            .collect()
    }

    /// What one person's commits in the Window did in every group.
    pub fn tallies_of(&self, a: &Analysis<'_>, axis: &Axis, person: AuthorId) -> Vec<Tally> {
        let (index, track) = (a.index(), a.track());
        let theirs = if index.authors.is_bot(person) {
            &[]
        } else {
            a.by_author().within(person.idx(), a.span())
        };
        let mut folder = vec![NONE; self.dirs.len()];
        let mut file: QuickMap<u32, u32> = QuickMap::default();
        for (n, part) in (0u32..).zip(&self.parts) {
            match part {
                Part::Folders(folders) => {
                    for &d in folders {
                        if let Some(slot) = folder.get_mut(d as usize) {
                            *slot = n;
                        }
                    }
                }
                Part::File(f) => {
                    file.insert(f.0, n);
                }
            }
        }
        let mut touched: Vec<(Vec<u32>, Vec<u32>)> = vec![Default::default(); self.list.len()];
        let mut here = Seen::new(self.list.len());
        for &p in theirs {
            here.clear();
            let counted = track.is_counted(p as usize);
            let mut mark = |group: u32| {
                if !here.add(group) {
                    return;
                }
                if let Some((made, bulk)) = touched.get_mut(group as usize) {
                    if counted {
                        made.push(p);
                    } else {
                        bulk.push(p);
                    }
                }
            };
            for change in track.changes(index, p as usize) {
                if let Some(&group) = file.get(&change.file.0) {
                    mark(group);
                }
                let Some(own) = self.dirs.of_file(change.file) else {
                    continue;
                };
                for d in self.dirs.up(own) {
                    if let Some(&group) = folder.get(d as usize).filter(|&&g| g != NONE) {
                        mark(group);
                    }
                }
            }
        }
        let mut makers = facts::Tally::new(index.authors.len());
        touched
            .iter()
            .map(|(made, bulk)| Tally::of(a, axis, made, bulk, &mut makers))
            .collect()
    }

    /// How many of the Window's counted commits changed no file of any group.
    pub fn elsewhere(&self, a: &Analysis<'_>) -> u32 {
        let mut all = Marks::in_span(a.span());
        for group in 0..self.list.len() {
            all.mark(&self.counted(a, group));
        }
        a.commits().counted as u32 - all.many() as u32
    }
}

fn makers_of(a: &Analysis<'_>, positions: &[u32], makers: &mut facts::Tally) -> Vec<Owner> {
    makers.clear();
    for &p in positions {
        let who = a.track().who.get(p as usize);
        if let Some(person) = who.and_then(|&w| Track::person(w)) {
            makers.add(person);
        }
    }
    makers.owners()
}

impl Tally {
    fn of(
        a: &Analysis<'_>,
        axis: &Axis,
        counted: &[u32],
        bulk: &[u32],
        makers: &mut facts::Tally,
    ) -> Tally {
        let track = a.track();
        let time = |p: &u32| track.time.get(*p as usize).copied();
        let mut days = vec![0; if axis.by_week() { axis.days } else { 0 }];
        if axis.by_week() {
            for time in counted.iter().filter_map(time) {
                add(&mut days, axis.day(time));
            }
        }
        Tally {
            commits: counted.len() as u32,
            fixes: fixes_in(a, counted.iter().map(|&p| p as usize)),
            counts: axis.count(counted),
            days,
            people: makers_of(a, counted, makers),
            bulk: makers_of(a, bulk, makers),
            last: counted
                .last()
                .and_then(time)
                .max(bulk.last().and_then(time)),
        }
    }

    pub fn counted(&self) -> Counted {
        Counted {
            commits: self.commits,
            counts: self.counts.clone(),
        }
    }

    /// The person with the most of these commits (of the Bulk Commits when people made no other), ties to the lower id, their share of the commits people made here, and their Presence.
    pub fn main(&self, index: &Index, cx: &Context<'_>, lasts: &Lasts) -> Option<RowMain> {
        let made = if self.people.is_empty() {
            &self.bulk
        } else {
            &self.people
        };
        let whole: u32 = made.iter().map(|o| o.commits).sum();
        let most = made.first()?;
        Some(RowMain {
            person: cx.person(index, most.author),
            commits: most.commits,
            share: ratio(u64::from(most.commits), u64::from(whole)),
            state: lasts.presence(most.author),
        })
    }
}

/// How many of some commits, given by their positions in the Track, are fixes.
pub fn fixes_in(a: &Analysis<'_>, positions: impl Iterator<Item = usize>) -> u32 {
    let kinds = &a.track().kind;
    let fix = CommitKind::Fix as u8;
    positions.filter(|&p| kinds.get(p) == Some(&fix)).count() as u32
}

/// How many of the Window's counted commits are fixes.
pub fn all_fixes(a: &Analysis<'_>) -> u32 {
    let counted = a.span().clone().filter(|&p| a.track().is_counted(p));
    fixes_in(a, counted)
}

/// Of some people and their commits, the Active one with the most, `but` left out, ties to the lower id, with their share of all of the commits.
pub fn next_of(
    people: impl Iterator<Item = (AuthorId, u32)>,
    index: &Index,
    cx: &Context<'_>,
    lasts: &Lasts,
    but: AuthorId,
) -> Option<Knower> {
    let mut whole = 0u64;
    let mut best: Option<(AuthorId, u32)> = None;
    for (p, n) in people {
        whole += u64::from(n);
        if p == but || lasts.presence(p) != Presence::Active {
            continue;
        }
        if best.is_none_or(|(b, m)| n > m || n == m && p < b) {
            best = Some((p, n));
        }
    }
    let (who, commits) = best?;
    Some(Knower {
        person: cx.person(index, who),
        commits,
        share: ratio(u64::from(commits), whole),
    })
}

/// A repository's Top folders, those with the most code lines first, and the folder they are in.
pub struct TopFolders {
    pub groups: Groups,
    place: Vec<u8>,
    tops: Arc<Tops>,
}

struct Tops {
    place: u32,
    folders: Vec<u32>,
    number: Vec<u32>,
}

/// The folder a repository's Top folders are in: the root, or, while one folder holds at least 80% of the code lines and has two folders or more inside it, that one.
fn place_of(dirs: &Dirs) -> u32 {
    let mut place = 0;
    for _ in 0..STEPS_MAX {
        let lines = |d: u32| dirs.held(d).lines;
        let Some(big) = dirs
            .held_kids(place)
            .min_by_key(|&d| std::cmp::Reverse(lines(d)))
        else {
            break;
        };
        if lines(big) == 0 || (lines(big) as f64) < STEP_INTO * lines(place) as f64 {
            break;
        }
        if dirs.held_kids(big).take(2).count() < 2 {
            break;
        }
        place = big;
    }
    place
}

impl Tops {
    fn of(dirs: &Dirs) -> Tops {
        let place = place_of(dirs);
        let mut folders: Vec<u32> = dirs.held_kids(place).collect();
        folders.sort_by_key(|&d| std::cmp::Reverse(dirs.held(d).lines));
        Tops {
            place,
            number: dirs.spread_down(folders.iter().copied().zip(0..)),
            folders,
        }
    }
}

impl TopFolders {
    pub fn of(a: &Analysis<'_>, hot: &HashSet<FileId>) -> TopFolders {
        let index = a.index();
        let dirs = Dirs::of(a);
        let tops = a.facts().keep(|| Tops::of(&dirs));
        let hot = hot_in(&dirs, hot);
        let mut groups = Groups::new(dirs.clone());
        for &d in &tops.folders {
            groups.push_folders(dirs.path(index, d), vec![d], &hot);
        }
        TopFolders {
            place: dirs.path(index, tops.place).to_vec(),
            groups,
            tops,
        }
    }

    pub fn place(&self) -> String {
        String::from_utf8_lossy(&self.place).into_owned()
    }

    /// The number of the Top folder a file of the history is or was in.
    pub fn top_of(&self, file: FileId) -> Option<usize> {
        let d = self.groups.dirs.of_file(file)?;
        let top = *self.tops.number.get(d as usize)?;
        (top != NONE).then_some(top as usize)
    }

    /// For each folder of `Dirs`, the number of the Top folder it is in; `NONE` for one in none.
    pub fn numbers(&self) -> &[u32] {
        &self.tops.number
    }
}

/// The Top folders and the folders right inside each, in one set of groups: the Top folders first, then the inner ones, each after its Top folder's number in `parents`.
pub struct Nested {
    pub groups: Groups,
    pub tops: usize,
    pub parents: Vec<usize>,
}

impl Nested {
    pub fn of(a: &Analysis<'_>, hot: &HashSet<FileId>, tops: &TopFolders, keep: usize) -> Nested {
        let index = a.index();
        let dirs = Dirs::of(a);
        let hot = hot_in(&dirs, hot);
        let kept = tops.tops.folders.get(..keep.min(tops.tops.folders.len()));
        let kept = kept.unwrap_or_default();
        let mut groups = Groups::new(dirs.clone());
        for &d in kept {
            groups.push_folders(dirs.path(index, d), vec![d], &hot);
        }
        let mut parents = Vec::new();
        for (top, &d) in kept.iter().enumerate() {
            for inner in dirs.held_kids(d) {
                groups.push_folders(dirs.path(index, inner), vec![inner], &hot);
                parents.push(top);
            }
        }
        Nested {
            groups,
            tops: kept.len(),
            parents,
        }
    }

    /// The numbers of the folders right inside a Top folder.
    pub fn inside(&self, top: usize) -> impl Iterator<Item = usize> + '_ {
        self.parents
            .iter()
            .enumerate()
            .filter(move |(_, &p)| p == top)
            .map(|(n, _)| self.tops + n)
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use commitscape_metrics::{Options, Window};

    use super::*;
    use crate::sections::scripted::{Script, ANCHOR, ANN, BOB};

    fn names(groups: &Groups) -> Vec<String> {
        groups.list.iter().map(Group::name).collect()
    }

    #[test]
    fn top_folders_step_into_the_one_folder_that_holds_most_of_the_code() {
        let index = Script::new()
            .commit(
                9,
                ANN,
                &["src/a/x.rs", "src/b/y.rs", "tests/t.rs", "Cargo.lock"],
            )
            .lines("src/a/x.rs", 10)
            .lines("src/b/y.rs", 80)
            .lines("tests/t.rs", 10)
            .index();
        let a = Analysis::new(&index, Window::all(ANCHOR), Options::default());
        let tops = TopFolders::of(&a, &HashSet::new());
        assert_eq!(tops.place(), "src/");
        assert_eq!(names(&tops.groups), ["src/b/", "src/a/"]);
        assert_eq!(tops.groups.list[0].lines, 80);
    }

    #[test]
    fn top_folders_stay_at_the_root_when_no_folder_holds_eighty_per_cent() {
        let index = Script::new()
            .commit(
                9,
                ANN,
                &["src/a/x.rs", "src/b/y.rs", "tests/t.rs", "main.rs"],
            )
            .lines("src/a/x.rs", 10)
            .lines("src/b/y.rs", 60)
            .lines("tests/t.rs", 30)
            .index();
        let a = Analysis::new(&index, Window::all(ANCHOR), Options::default());
        let tops = TopFolders::of(&a, &HashSet::new());
        assert_eq!(tops.place(), "");
        assert_eq!(names(&tops.groups), ["src/", "tests/"]);
    }

    #[test]
    fn a_commit_counts_once_in_each_folder_it_changed_and_elsewhere_when_in_none() {
        let index = Script::new()
            .commit(20, ANN, &["src/a.rs", "src/b.rs", "docs/a.md"])
            .commit(6, BOB, &["src/a.rs"])
            .commit(5, BOB, &["README.md"])
            .lines("src/a.rs", 9)
            .index();
        let a = Analysis::new(&index, Window::last(30, ANCHOR), Options::default());
        let groups = TopFolders::of(&a, &HashSet::new()).groups;
        let axis = Axis::of(&a);
        let found = groups.tallies(&a, &axis, &[0, 1]);
        assert_eq!(names(&groups), ["src/", "docs/"]);
        assert_eq!((a.commits().counted, groups.elsewhere(&a)), (3, 1));
        assert_eq!((found[1].commits, found[0].commits), (1, 2));
        assert_eq!(found[0].days.len(), 31);
        assert_eq!((found[0].days[10], found[0].days[24]), (1, 1));
        assert_eq!(found[0].days.iter().sum::<u32>(), 2);
        assert_eq!(found[0].counts.iter().sum::<u32>(), 2);
        let bob = crate::sections::scripted::id_of(&index, BOB);
        let theirs = groups.tallies_of(&a, &axis, bob);
        assert_eq!((theirs[0].commits, theirs[1].commits), (1, 0));
    }
}
