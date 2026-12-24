use std::collections::{BTreeMap, HashMap, HashSet};

use commitscape_core::{AuthorId, CommitKind, CommitMeta, FileId, Index};
use commitscape_metrics::{is_lockfile, skipped_files, Analysis};
use serde::Serialize;

use super::risk;
use crate::api::{Context, PersonRef};
use crate::over_time::{first_of, Periods, Step};
use crate::presence::{Lasts, Presence};

pub const DAY: i64 = 86_400;

pub const STEP_INTO: f64 = 0.8;

const STEPS_MAX: usize = 4;

const NONE: u32 = u32::MAX;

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

/// Whether a commit counts for a folder or a file, as Churn counts: no Merge Commit and no Bulk Commit.
pub fn counted(a: &Analysis<'_>, c: &CommitMeta) -> bool {
    !c.is_merge() && !a.options().is_bulk(c)
}

/// The periods and days of a Window that commits are laid on by their Landing Day, on the Report clock.
pub struct Axis {
    pub periods: Periods,
    pub first_day: i64,
    pub days: usize,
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

    pub fn period(&self, c: &CommitMeta) -> usize {
        self.periods.at(c.time + self.clock).unwrap_or(0)
    }

    pub fn day(&self, c: &CommitMeta) -> usize {
        let n = (c.time + self.clock).div_euclid(DAY) - self.first_day;
        usize::try_from(n).unwrap_or(0).min(self.days - 1)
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

/// Some folders and files, and which of them each file of the history belongs to: at most three each.
pub struct Groups {
    pub list: Vec<Group>,
    of: Vec<[u32; 3]>,
}

#[derive(Debug, Clone, Default)]
pub struct Tally {
    pub commits: u32,
    pub fixes: u32,
    pub counts: Vec<u32>,
    pub days: Vec<u32>,
    pub people: HashMap<AuthorId, u32>,
    pub bulk: HashMap<AuthorId, u32>,
    pub last: Option<i64>,
}

pub struct Tallied {
    pub groups: Vec<Tally>,
    pub commits: u32,
    pub fixes: u32,
    pub elsewhere: u32,
}

impl Groups {
    pub fn new(index: &Index) -> Groups {
        Groups {
            list: Vec::new(),
            of: vec![[NONE; 3]; index.paths.len()],
        }
    }

    pub fn put(&mut self, file: FileId, group: usize) {
        if let Some(slot) = self
            .of
            .get_mut(file.idx())
            .and_then(|s| s.iter_mut().find(|g| **g == NONE))
        {
            *slot = group as u32;
        }
    }

    pub fn of(&self, file: FileId) -> impl Iterator<Item = usize> + '_ {
        self.of
            .get(file.idx())
            .into_iter()
            .flatten()
            .filter(|&&g| g != NONE)
            .map(|&g| g as usize)
    }

    /// The same files with each group renumbered by `to`; groups that share a number become one.
    pub fn renumbered(&self, to: &[usize]) -> Groups {
        let list = vec![Group::default(); to.iter().max().map_or(0, |m| m + 1)];
        let of = self
            .of
            .iter()
            .map(|slots| slots.map(|g| to.get(g as usize).map_or(NONE, |&n| n as u32)))
            .collect();
        Groups { list, of }
    }

    /// Writes the lines, files, last change and Hotspots of every group, from the files people wrote at HEAD.
    pub fn measure(&mut self, a: &Analysis<'_>, hot: &HashSet<FileId>) {
        for h in written(a.index()) {
            let last = a.history_of(h.file).map(|x| x.last_touched);
            let groups: Vec<usize> = self.of(h.file).collect();
            for g in groups {
                let Some(row) = self.list.get_mut(g) else {
                    continue;
                };
                row.files += 1;
                if h.class.is_code() {
                    row.lines += u64::from(h.loc);
                }
                row.last = row.last.max(last);
                row.hotspots += u32::from(hot.contains(&h.file));
            }
        }
    }

    /// The Window's counted commits of each group, each commit once however many of its files it changed: by period, by day when periods are weeks, and by the person who made it (`who` narrows all of it to one person's commits), with who made its Bulk Commits beside. `elsewhere` are the commits that changed no file of any group.
    pub fn tally(&self, a: &Analysis<'_>, axis: &Axis, who: Option<AuthorId>) -> Tallied {
        let index = a.index();
        let days = if axis.by_week() { axis.days } else { 0 };
        let mut out = Tallied {
            groups: vec![
                Tally {
                    counts: vec![0; axis.len()],
                    days: vec![0; days],
                    ..Tally::default()
                };
                self.list.len()
            ],
            commits: 0,
            fixes: 0,
            elsewhere: 0,
        };
        let mut touched: Vec<usize> = Vec::new();
        for c in a.window_commits().filter(|c| !c.is_merge()) {
            let person = a.person_of(c);
            if who.is_some() && person != who {
                continue;
            }
            touched.clear();
            for ch in index.changes_of(c) {
                touched.extend(self.of(ch.file));
            }
            touched.sort_unstable();
            touched.dedup();
            for &g in &touched {
                if let Some(t) = out.groups.get_mut(g) {
                    t.last = t.last.max(Some(c.time));
                }
            }
            if !counted(a, c) {
                for &g in &touched {
                    if let (Some(t), Some(p)) = (out.groups.get_mut(g), person) {
                        *t.bulk.entry(p).or_default() += 1;
                    }
                }
                continue;
            }
            let fix = u32::from(c.kind == CommitKind::Fix);
            out.commits += 1;
            out.fixes += fix;
            if touched.is_empty() {
                out.elsewhere += 1;
                continue;
            }
            let (period, day) = (axis.period(c), axis.day(c));
            for &g in &touched {
                let Some(t) = out.groups.get_mut(g) else {
                    continue;
                };
                t.commits += 1;
                t.fixes += fix;
                add(&mut t.counts, period);
                add(&mut t.days, day);
                if let Some(p) = person {
                    *t.people.entry(p).or_default() += 1;
                }
            }
        }
        out
    }
}

impl Tally {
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
        let whole: u32 = made.values().sum();
        let (&who, &commits) = made.iter().max_by(|x, y| x.1.cmp(y.1).then(y.0.cmp(x.0)))?;
        Some(RowMain {
            person: cx.person(index, who),
            commits,
            share: ratio(u64::from(commits), u64::from(whole)),
            state: lasts.presence(who),
        })
    }

    /// Who knows this next: of the people Active, `but` left out, the one with the most of these commits, ties to the lower id.
    pub fn next(
        &self,
        index: &Index,
        cx: &Context<'_>,
        lasts: &Lasts,
        but: AuthorId,
    ) -> Option<Knower> {
        next_of(
            self.people.iter().map(|(&p, &n)| (p, n)),
            index,
            cx,
            lasts,
            but,
        )
    }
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

/// The files at HEAD people wrote: Source files and Prose Files, lockfiles aside.
pub fn written(index: &Index) -> impl Iterator<Item = &commitscape_core::HeadFile> {
    index
        .head
        .iter()
        .filter(|h| h.class.is_rankable())
        .filter(|h| !index.paths.path(h.file).is_some_and(is_lockfile))
}

fn child_of<'p>(path: &'p [u8], place: &[u8]) -> Option<&'p [u8]> {
    let rest = path.strip_prefix(place)?;
    let cut = rest.iter().position(|&b| b == b'/')?;
    path.get(..place.len() + cut + 1)
}

/// The folder a repository's Top folders are in: the root, or, while one folder holds at least 80% of the code lines and has two folders or more inside it, that one.
fn place_of(index: &Index) -> Vec<u8> {
    let mut place: Vec<u8> = Vec::new();
    for _ in 0..STEPS_MAX {
        let mut whole = 0u64;
        let mut inside: BTreeMap<&[u8], u64> = BTreeMap::new();
        for h in written(index) {
            let Some(path) = index.paths.path(h.file).filter(|p| p.starts_with(&place)) else {
                continue;
            };
            let lines = if h.class.is_code() {
                u64::from(h.loc)
            } else {
                0
            };
            whole += lines;
            if let Some(dir) = child_of(path, &place) {
                *inside.entry(dir).or_default() += lines;
            }
        }
        let Some((&big, &lines)) = inside.iter().max_by(|x, y| x.1.cmp(y.1).then(y.0.cmp(x.0)))
        else {
            break;
        };
        if lines == 0 || (lines as f64) < STEP_INTO * whole as f64 {
            break;
        }
        let within: HashSet<&[u8]> = written(index)
            .filter_map(|h| child_of(index.paths.path(h.file)?, big))
            .collect();
        if within.len() < 2 {
            break;
        }
        place = big.to_vec();
    }
    place
}

/// A repository's Top folders, those with the most code lines first, and the folder they are in.
pub struct TopFolders {
    pub place: Vec<u8>,
    pub groups: Groups,
}

impl TopFolders {
    pub fn of(a: &Analysis<'_>, hot: &HashSet<FileId>) -> TopFolders {
        let index = a.index();
        let place = place_of(index);
        let mut groups = inside_of(index, &place);
        groups.measure(a, hot);
        let mut order: Vec<usize> = (0..groups.list.len()).collect();
        let list = &groups.list;
        order.sort_by(|&x, &y| match (list.get(x), list.get(y)) {
            (Some(x), Some(y)) => y.lines.cmp(&x.lines).then_with(|| x.path.cmp(&y.path)),
            _ => std::cmp::Ordering::Equal,
        });
        let mut to = vec![0; order.len()];
        for (n, &g) in order.iter().enumerate() {
            if let Some(slot) = to.get_mut(g) {
                *slot = n;
            }
        }
        let mut sorted = groups.renumbered(&to);
        sorted.list = order
            .iter()
            .filter_map(|&g| groups.list.get(g).cloned())
            .collect();
        TopFolders {
            place,
            groups: sorted,
        }
    }

    pub fn place(&self) -> String {
        String::from_utf8_lossy(&self.place).into_owned()
    }
}

/// The folders right inside a place that hold a file people wrote at HEAD, and every file of the history under each, generated files and lockfiles aside.
pub fn inside_of(index: &Index, place: &[u8]) -> Groups {
    let mut groups = Groups::new(index);
    let mut at: BTreeMap<&[u8], usize> = BTreeMap::new();
    for h in written(index) {
        if let Some(dir) = index.paths.path(h.file).and_then(|p| child_of(p, place)) {
            at.entry(dir).or_insert(0);
        }
    }
    for (n, (dir, slot)) in at.iter_mut().enumerate() {
        *slot = n;
        groups.list.push(Group {
            path: dir.to_vec(),
            ..Group::default()
        });
    }
    let skipped = skipped_files(index);
    for i in 0..index.paths.len() {
        let file = FileId(i as u32);
        if skipped.get(i).copied().unwrap_or(true) {
            continue;
        }
        if let Some(&g) = index
            .paths
            .path(file)
            .and_then(|p| child_of(p, place))
            .and_then(|dir| at.get(dir))
        {
            groups.put(file, g);
        }
    }
    groups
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
        let kept: Vec<Group> = tops
            .groups
            .list
            .iter()
            .take(keep)
            .map(|g| Group {
                path: g.path.clone(),
                ..Group::default()
            })
            .collect();
        let count = kept.len();
        let inner_of = |file: FileId| -> Option<(usize, &[u8])> {
            let top = tops.groups.of(file).next().filter(|&g| g < count)?;
            let place = &tops.groups.list.get(top)?.path;
            Some((top, child_of(index.paths.path(file)?, place)?))
        };
        let mut inner: BTreeMap<(usize, &[u8]), usize> = written(index)
            .filter_map(|h| inner_of(h.file))
            .map(|k| (k, 0))
            .collect();
        let mut groups = Groups::new(index);
        groups.list = kept;
        let mut parents = Vec::with_capacity(inner.len());
        for (n, (&(top, dir), slot)) in inner.iter_mut().enumerate() {
            *slot = count + n;
            parents.push(top);
            groups.list.push(Group {
                path: dir.to_vec(),
                ..Group::default()
            });
        }
        for i in 0..index.paths.len() {
            let file = FileId(i as u32);
            let Some(top) = tops.groups.of(file).next().filter(|&g| g < count) else {
                continue;
            };
            groups.put(file, top);
            if let Some(&g) = inner_of(file).and_then(|k| inner.get(&k)) {
                groups.put(file, g);
            }
        }
        groups.measure(a, hot);
        Nested {
            groups,
            tops: count,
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
            .index();
        let a = Analysis::new(&index, Window::last(30, ANCHOR), Options::default());
        let groups = inside_of(&index, b"");
        let found = groups.tally(&a, &Axis::of(&a), None);
        assert_eq!(names(&groups), ["docs/", "src/"]);
        assert_eq!((found.commits, found.elsewhere), (3, 1));
        assert_eq!(found.groups[0].commits, 1);
        assert_eq!(found.groups[1].commits, 2);
        assert_eq!(found.groups[1].days.len(), 31);
        assert_eq!((found.groups[1].days[10], found.groups[1].days[24]), (1, 1));
        assert_eq!(found.groups[1].days.iter().sum::<u32>(), 2);
        assert_eq!(found.groups[1].counts.iter().sum::<u32>(), 2);
        let bob = groups.tally(
            &a,
            &Axis::of(&a),
            Some(crate::sections::scripted::id_of(&index, BOB)),
        );
        assert_eq!((bob.commits, bob.groups[1].commits), (2, 1));
    }
}
