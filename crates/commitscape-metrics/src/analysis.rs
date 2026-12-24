use std::cmp::Ordering;
use std::ops::Range;

use std::collections::HashSet;
use std::sync::OnceLock;

use commitscape_core::{AuthorId, CommitFlags, CommitMeta, FileHistory, FileId, HeadFile, Index};
use serde::{Deserialize, Serialize};

use crate::mainline::Mainline;
use crate::window::Window;

pub const DEFAULT_MAX_CHANGESET_SIZE: u32 = 50;

pub const DEFAULT_COUPLING_SUPPORT: u32 = 5;

pub const DEFAULT_OWNERSHIP_MIN_COMMITS: u32 = 10;

pub const RANKING_LIMIT: usize = 1000;

const DAY: i64 = 86_400;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Options {
    pub max_changeset_size: u32,
    pub coupling_support: u32,
    pub ownership_min_commits: u32,
}

impl Options {
    /// Whether a commit is a Bulk Commit: it touched more files than `max_changeset_size`, or was flagged as one.
    pub fn is_bulk(&self, commit: &CommitMeta) -> bool {
        commit.changes_len > self.max_changeset_size || commit.flags.contains(CommitFlags::BULK)
    }
}

impl Default for Options {
    fn default() -> Self {
        Options {
            max_changeset_size: DEFAULT_MAX_CHANGESET_SIZE,
            coupling_support: DEFAULT_COUPLING_SUPPORT,
            ownership_min_commits: DEFAULT_OWNERSHIP_MIN_COMMITS,
        }
    }
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct CommitCounts {
    pub in_window: u64,
    pub merges: u64,
    pub bulk: u64,
    pub counted: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Churn {
    pub file: FileId,
    pub commits: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct LargeFile {
    pub file: FileId,
    pub loc: u32,
    pub bytes: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Totals {
    pub commits: u64,
    pub merges: u64,
    pub first_commit: Option<i64>,
    pub last_commit: Option<i64>,
    pub people: usize,
    pub files: u32,
    pub code_files: u32,
    pub code_lines: u64,
    pub prose_lines: u64,
    pub generated_files: u32,
    pub off_mainline_commits: u64,
    pub off_mainline_people: usize,
}

pub struct Analysis<'i> {
    index: &'i Index,
    mainline: Mainline<'i>,
    history: OnceLock<Option<Vec<Option<FileHistory>>>>,
    offset: OnceLock<Option<i32>>,
    window: Window,
    options: Options,
    range: Range<usize>,
    churn: Vec<u32>,
    counts: CommitCounts,
}

/// The Report clock's offset from UTC, in minutes: the one most non-Merge commits by people on the Mainline carry, the newest commit's among those as common; None with no such commit.
pub fn report_offset(index: &Index, mainline: Mainline<'_>) -> Option<i32> {
    let mut by = vec![(0u32, 0usize); 1 << 16];
    for (at, c) in index.commits.iter().enumerate() {
        let person = || index.author_of(c).is_some_and(|p| !index.authors.is_bot(p));
        if mainline.holds(at) && !c.is_merge() && person() {
            if let Some(e) = by.get_mut(usize::from(c.offset_minutes as u16)) {
                *e = (e.0 + 1, at);
            }
        }
    }
    by.into_iter()
        .enumerate()
        .filter(|(_, (commits, _))| *commits > 0)
        .max_by_key(|&(_, newest)| newest)
        .map(|(offset, _)| i32::from(offset as u16 as i16))
}

impl<'i> Analysis<'i> {
    /// Every metric over one Window of an Index, counting every commit it holds.
    pub fn new(index: &'i Index, window: Window, options: Options) -> Self {
        Self::on(index, &[], window, options)
    }

    /// Every metric over one Window of an Index, counting only the commits of its Mainline: `mainline` holds each commit's Mainline bits, aligned with `index.commits`. With no commit on it known (an empty `mainline`), every commit counts.
    pub fn on(index: &'i Index, mainline: &'i [u8], window: Window, options: Options) -> Self {
        let mainline = Mainline::of(mainline);
        let start = window
            .from
            .map_or(0, |from| index.commits.partition_point(|c| c.time < from));
        let end = index.commits.partition_point(|c| c.time <= window.to);
        let range = start..end.max(start);

        let mut churn = vec![0u32; index.paths.len()];
        let mut counts = CommitCounts::default();
        for (n, commit) in index
            .commits
            .get(range.clone())
            .unwrap_or(&[])
            .iter()
            .enumerate()
        {
            if !mainline.holds(range.start + n) {
                continue;
            }
            counts.in_window += 1;
            match exclusion(commit, &options) {
                Some(Excluded::Merge) => counts.merges += 1,
                Some(Excluded::Bulk) => counts.bulk += 1,
                None => {
                    counts.counted += 1;
                    for change in index.changes_of(commit) {
                        if let Some(n) = churn.get_mut(change.file.idx()) {
                            *n += 1;
                        }
                    }
                }
            }
        }
        Analysis {
            index,
            mainline,
            history: OnceLock::new(),
            offset: OnceLock::new(),
            window,
            options,
            range,
            churn,
            counts,
        }
    }

    pub fn index(&self) -> &'i Index {
        self.index
    }

    pub fn window(&self) -> Window {
        self.window
    }

    pub fn options(&self) -> Options {
        self.options
    }

    /// The Report clock's offset from UTC in minutes, as `report_offset` finds it over the whole Mainline.
    pub fn offset(&self) -> Option<i32> {
        *self
            .offset
            .get_or_init(|| report_offset(self.index, self.mainline))
    }

    /// The same metrics on another Report clock: that of the whole Mainline, when this one is narrowed to a person's commits.
    pub fn on_offset(self, offset: Option<i32>) -> Self {
        Analysis {
            offset: OnceLock::from(offset),
            ..self
        }
    }

    /// A moment as the Report clock reads it: the seconds since 1970-01-01 00:00 on that clock.
    pub fn clock(&self, time: i64) -> i64 {
        time + i64::from(self.offset().unwrap_or(0)) * 60
    }

    /// The day a moment falls on by the Report clock, in days since 1970-01-01: a commit's Landing Day.
    pub fn day(&self, time: i64) -> i64 {
        self.clock(time).div_euclid(DAY)
    }

    /// The moment a day of the Report clock starts.
    pub fn day_start(&self, day: i64) -> i64 {
        day * DAY - self.clock(0)
    }

    pub fn person_of(&self, commit: &CommitMeta) -> Option<AuthorId> {
        let author = self.index.author_of(commit)?;
        (!self.index.authors.is_bot(author)).then_some(author)
    }

    pub fn mainline(&self) -> Mainline<'i> {
        self.mainline
    }

    /// Whether the commit at `at` in `index.commits` is counted: it is on the Mainline, or no Mainline is known.
    pub fn counts_at(&self, at: usize) -> bool {
        self.mainline.holds(at)
    }

    /// The counted commits of the Window, oldest first: only the Mainline's when it is known.
    pub fn window_commits(&self) -> impl DoubleEndedIterator<Item = &'i CommitMeta> + Clone + 'i {
        let start = self.range.start;
        let mainline = self.mainline;
        self.index
            .commits
            .get(self.range.clone())
            .unwrap_or(&[])
            .iter()
            .enumerate()
            .filter(move |(n, _)| mainline.holds(start + n))
            .map(|(_, c)| c)
    }

    /// Every counted commit of the Index up to the Window's end, oldest first, whatever the Window's start: only the Mainline's when it is known.
    pub fn history_commits(&self) -> impl DoubleEndedIterator<Item = &'i CommitMeta> + Clone + 'i {
        let mainline = self.mainline;
        self.index
            .commits
            .get(..self.range.end)
            .unwrap_or(&[])
            .iter()
            .enumerate()
            .filter(move |(n, _)| mainline.holds(*n))
            .map(|(_, c)| c)
    }

    /// When a file was first and last changed by a counted commit: the Index's own file history when every commit counts.
    pub fn history_of(&self, file: FileId) -> Option<FileHistory> {
        match self
            .history
            .get_or_init(|| self.mainline.file_history(self.index))
        {
            Some(history) => history.get(file.idx()).copied().flatten(),
            None => self.index.history_of(file),
        }
    }

    pub fn commits(&self) -> CommitCounts {
        self.counts
    }

    /// The Commit count: the Window's non-Merge commits on the Mainline, Bulk Commits and Bots' included.
    pub fn commit_count(&self) -> u32 {
        (self.counts.in_window - self.counts.merges) as u32
    }

    pub fn churn(&self) -> Vec<Churn> {
        let mut out: Vec<Churn> = self
            .ranked()
            .filter_map(|h| {
                let commits = self.churn_of(h.file);
                (commits > 0).then_some(Churn {
                    file: h.file,
                    commits,
                })
            })
            .collect();
        top(&mut out, |a, b| {
            b.commits
                .cmp(&a.commits)
                .then_with(|| self.by_path(a.file, b.file))
        });
        out
    }

    pub fn largest(&self) -> Vec<LargeFile> {
        let mut out: Vec<LargeFile> = self
            .code()
            .map(|h| LargeFile {
                file: h.file,
                loc: h.loc,
                bytes: h.bytes,
            })
            .collect();
        top(&mut out, |a, b| {
            b.loc.cmp(&a.loc).then_with(|| self.by_path(a.file, b.file))
        });
        out
    }

    pub fn commits_touching(&self, files: &[FileId]) -> Vec<&'i CommitMeta> {
        let index = self.index;
        self.window_commits()
            .rev()
            .filter(|c| counts(c, &self.options))
            .filter(|c| {
                let changes = index.changes_of(c);
                files.iter().all(|f| changes.iter().any(|ch| ch.file == *f))
            })
            .collect()
    }

    /// The whole history's totals and HEAD's files. With a Mainline known, the commits, merges, first and last commit and people are the Mainline's, and the commits and people only other branches reach are counted apart.
    pub fn totals(&self) -> Totals {
        let index = self.index;
        let mut t = Totals {
            commits: index.span.commits,
            merges: index.span.merges,
            first_commit: index.span.oldest,
            last_commit: index.span.newest,
            people: index
                .authors
                .iter()
                .filter(|(_, a)| !a.traits.is_bot())
                .count(),
            files: 0,
            code_files: 0,
            code_lines: 0,
            prose_lines: 0,
            generated_files: 0,
            off_mainline_commits: 0,
            off_mainline_people: 0,
        };
        if self.mainline.known() {
            let (mut on, mut off) = (HashSet::new(), HashSet::new());
            t.commits = 0;
            t.merges = 0;
            t.first_commit = None;
            t.last_commit = None;
            for (at, c) in index.commits.iter().enumerate() {
                let person = self.person_of(c);
                if !self.mainline.holds(at) {
                    if !c.is_merge() {
                        t.off_mainline_commits += 1;
                    }
                    off.extend(person);
                    continue;
                }
                t.commits += 1;
                if c.is_merge() {
                    t.merges += 1;
                }
                t.first_commit = Some(t.first_commit.map_or(c.time, |f| f.min(c.time)));
                t.last_commit = Some(t.last_commit.map_or(c.time, |l| l.max(c.time)));
                on.extend(person);
            }
            t.people = on.len();
            t.off_mainline_people = off.difference(&on).count();
        }
        for h in &index.head {
            if !h.class.is_rankable() {
                t.generated_files += 1;
            } else if h.class.is_code() {
                t.files += 1;
                t.code_files += 1;
                t.code_lines += u64::from(h.loc);
            } else {
                t.files += 1;
                t.prose_lines += u64::from(h.loc);
            }
        }
        t
    }

    pub fn churn_of(&self, file: FileId) -> u32 {
        self.churn.get(file.idx()).copied().unwrap_or(0)
    }

    pub(crate) fn ranked(&self) -> impl Iterator<Item = &'i HeadFile> {
        self.index.head.iter().filter(|h| h.class.is_rankable())
    }

    pub(crate) fn code(&self) -> impl Iterator<Item = &'i HeadFile> {
        self.index.head.iter().filter(|h| h.class.is_code())
    }

    pub(crate) fn by_path(&self, a: FileId, b: FileId) -> Ordering {
        match (self.index.paths.path(a), self.index.paths.path(b)) {
            (Some(a), Some(b)) => crate::text::compare_text(a, b),
            (a, b) => a.cmp(&b),
        }
    }
}

pub(crate) fn top<T>(rows: &mut Vec<T>, order: impl FnMut(&T, &T) -> Ordering) {
    top_of(rows, RANKING_LIMIT, order);
}

pub(crate) fn top_of<T>(
    rows: &mut Vec<T>,
    limit: usize,
    mut order: impl FnMut(&T, &T) -> Ordering,
) {
    if rows.len() > limit {
        rows.select_nth_unstable_by(limit, &mut order);
        rows.truncate(limit);
    }
    rows.sort_by(order);
}

enum Excluded {
    Merge,
    Bulk,
}

pub(crate) fn counts(commit: &CommitMeta, options: &Options) -> bool {
    exclusion(commit, options).is_none()
}

fn exclusion(commit: &CommitMeta, options: &Options) -> Option<Excluded> {
    if commit.is_merge() {
        Some(Excluded::Merge)
    } else if options.is_bulk(commit) {
        Some(Excluded::Bulk)
    } else {
        None
    }
}
