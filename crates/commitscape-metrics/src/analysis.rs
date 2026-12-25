use std::cmp::Ordering;
use std::ops::Range;
use std::sync::{Arc, OnceLock};

use commitscape_core::{AuthorId, CommitFlags, CommitMeta, FileHistory, FileId, HeadFile, Index};
use serde::{Deserialize, Serialize};

use crate::facts::{
    churn_in, Facts, Files, Folders, Listing, Made, Order, Postings, Shape, Subjects, Track, Tree,
};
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

struct Churned(Vec<u32>);

struct ChurnedByPeople(Vec<u32>);

pub struct Analysis<'i> {
    index: &'i Index,
    mainline: Mainline<'i>,
    facts: Arc<Facts>,
    window: Window,
    options: Options,
    range: Range<usize>,
    span: OnceLock<Range<usize>>,
    counts: OnceLock<CommitCounts>,
    churn: OnceLock<Arc<Churned>>,
    people_churn: OnceLock<Arc<ChurnedByPeople>>,
    made: OnceLock<Arc<Made>>,
}

/// The Report clock's offset from UTC, in minutes: the one most non-Merge commits by people on the Mainline carry, the newest commit's among those as common; None with no such commit.
pub fn report_offset(index: &Index, mainline: Mainline<'_>) -> Option<i32> {
    Facts::of(index, mainline, None).track(index).offset
}

impl<'i> Analysis<'i> {
    /// Every metric over one Window of an Index, counting every commit it holds.
    pub fn new(index: &'i Index, window: Window, options: Options) -> Self {
        Self::on(index, &[], window, options)
    }

    /// Every metric over one Window of an Index, counting only the commits of its Mainline: `mainline` holds each commit's Mainline bits, aligned with `index.commits`. With no commit on it known (an empty `mainline`), every commit counts.
    pub fn on(index: &'i Index, mainline: &'i [u8], window: Window, options: Options) -> Self {
        let mainline = Mainline::of(mainline);
        let facts = Facts::of(index, mainline, Some(options.max_changeset_size));
        Self::with(index, mainline, facts, window, options)
    }

    /// The same as `on`, over a Mainline that is asked for once, such as one narrowed to a person's commits, on a Report clock given.
    pub fn once(
        index: &'i Index,
        mainline: &'i [u8],
        window: Window,
        options: Options,
        offset: Option<i32>,
    ) -> Self {
        let mainline = Mainline::of(mainline);
        let facts = Facts::once(index, mainline, options.max_changeset_size, offset);
        Self::with(index, mainline, facts, window, options)
    }

    fn with(
        index: &'i Index,
        mainline: Mainline<'i>,
        facts: Arc<Facts>,
        window: Window,
        options: Options,
    ) -> Self {
        let start = window
            .from
            .map_or(0, |from| index.commits.partition_point(|c| c.time < from));
        let end = index.commits.partition_point(|c| c.time <= window.to);
        Analysis {
            index,
            mainline,
            facts,
            window,
            options,
            range: start..end.max(start),
            span: OnceLock::new(),
            counts: OnceLock::new(),
            churn: OnceLock::new(),
            people_churn: OnceLock::new(),
            made: OnceLock::new(),
        }
    }

    /// The same history over another Window.
    pub fn over(&self, window: Window) -> Analysis<'i> {
        Self::with(
            self.index,
            self.mainline,
            self.facts.clone(),
            window,
            self.options,
        )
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

    /// What is worked out once from the Index and its Mainline, whatever the Window.
    pub fn facts(&self) -> &Facts {
        &self.facts
    }

    pub fn track(&self) -> &Track {
        self.facts.track(self.index)
    }

    pub fn folders(&self) -> &Folders {
        self.facts.folders(self.index)
    }

    pub fn files(&self) -> &Files {
        self.facts.files(self.index)
    }

    pub fn shape(&self) -> &Shape {
        self.facts.shape(self.index)
    }

    pub fn subjects(&self) -> &Subjects {
        self.facts.subjects(self.index)
    }

    pub fn tree(&self) -> &Tree {
        self.facts.tree(self.index)
    }

    pub fn listing(&self) -> &Listing {
        self.facts.listing(self.index)
    }

    pub fn order(&self) -> &Order {
        self.facts.order(self.index)
    }

    pub fn by_file(&self) -> &Postings {
        self.facts.by_file(self.index)
    }

    pub fn by_node(&self) -> &Postings {
        self.facts.by_node(self.index)
    }

    pub fn by_author(&self) -> &Postings {
        self.facts.by_author(self.index)
    }

    /// Where the Window's non-Merge commits are in the Track.
    pub fn span(&self) -> &Range<usize> {
        self.span
            .get_or_init(|| self.track().span(self.window.from, self.window.to))
    }

    /// Where the non-Merge commits up to the Window's end are in the Track, whatever the Window's start.
    pub fn until(&self) -> Range<usize> {
        0..self.span().end
    }

    /// What each author did in the Window.
    pub fn made(&self) -> &Made {
        self.made
            .get_or_init(|| self.facts.made(self.index, self.span()))
    }

    /// What each author did up to the Window's end, whatever its start.
    pub fn made_until(&self) -> Arc<Made> {
        self.facts.made(self.index, &self.until())
    }

    /// The Report clock's offset from UTC in minutes, as `report_offset` finds it over the whole Mainline.
    pub fn offset(&self) -> Option<i32> {
        self.track().offset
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
        self.facts.history_of(self.index, file)
    }

    pub fn commits(&self) -> CommitCounts {
        *self.counts.get_or_init(|| {
            let (track, span) = (self.track(), self.span());
            let before = |at: usize| track.merges.partition_point(|&(m, _)| (m as usize) < at);
            let merges = (before(self.range.end) - before(self.range.start)) as u64;
            let flags = track.flags.get(span.clone()).unwrap_or_default();
            let bulk = flags.iter().filter(|&f| f & Track::BULK != 0).count() as u64;
            let commits = span.len() as u64;
            CommitCounts {
                in_window: commits + merges,
                merges,
                bulk,
                counted: commits - bulk,
            }
        })
    }

    /// The Commit count: the Window's non-Merge commits on the Mainline, Bulk Commits and Bots' included.
    pub fn commit_count(&self) -> u32 {
        self.span().len() as u32
    }

    pub fn churn(&self) -> Vec<Churn> {
        let churn = self.churned();
        self.most(|f| churn.get(f as usize).copied().unwrap_or(0))
    }

    /// The ranked file with the most commits in the Window, the first by path among equals; None when no commit changed one.
    pub fn hottest(&self) -> Option<Churn> {
        let churn = self.churned();
        let mut best: Option<Churn> = None;
        for h in self.ranked() {
            let commits = churn.get(h.file.idx()).copied().unwrap_or(0);
            let better = match best {
                _ if commits == 0 => false,
                None => true,
                Some(b) if commits == b.commits => self.by_path(h.file, b.file).is_lt(),
                Some(b) => commits > b.commits,
            };
            if better {
                best = Some(Churn {
                    file: h.file,
                    commits,
                });
            }
        }
        best
    }

    /// The ranked files a count gives any commits, the most first and then by path, as far as a ranking goes.
    pub(crate) fn most(&self, commits: impl Fn(u32) -> u32) -> Vec<Churn> {
        let order = self.order();
        let mut keys: Vec<u64> = (0u32..)
            .zip(&order.files)
            .filter_map(|(rank, &f)| {
                let n = commits(f);
                (n > 0).then_some((u64::from(u32::MAX - n) << 32) | u64::from(rank))
            })
            .collect();
        if keys.len() > RANKING_LIMIT {
            keys.select_nth_unstable(RANKING_LIMIT);
            keys.truncate(RANKING_LIMIT);
        }
        keys.sort_unstable();
        keys.into_iter()
            .filter_map(|key| {
                Some(Churn {
                    file: FileId(order.files.get(key as u32 as usize).copied()?),
                    commits: u32::MAX - (key >> 32) as u32,
                })
            })
            .collect()
    }

    pub fn largest(&self) -> Vec<LargeFile> {
        let mut out: Vec<LargeFile> = self.code().map(LargeFile::of).collect();
        top(&mut out, |a, b| self.larger(a, b));
        out
    }

    /// The code file with the most lines, the first by path among equals.
    pub fn largest_file(&self) -> Option<LargeFile> {
        self.code()
            .map(LargeFile::of)
            .min_by(|a, b| self.larger(a, b))
    }

    fn larger(&self, a: &LargeFile, b: &LargeFile) -> Ordering {
        b.loc.cmp(&a.loc).then_with(|| self.by_path(a.file, b.file))
    }

    pub fn commits_touching(&self, files: &[FileId]) -> Vec<&'i CommitMeta> {
        self.positions_touching(files)
            .into_iter()
            .rev()
            .filter_map(|p| self.track().commit(self.index, p))
            .collect()
    }

    /// The positions of the Window's counted commits that changed every one of some files, oldest first.
    pub fn positions_touching(&self, files: &[FileId]) -> Vec<usize> {
        let (track, span) = (self.track(), self.span());
        let Some((first, others)) = files.split_first() else {
            return span.clone().filter(|&p| track.is_counted(p)).collect();
        };
        let by_file = self.by_file();
        let mut out: Vec<usize> = by_file
            .within(first.idx(), span)
            .iter()
            .map(|&p| p as usize)
            .filter(|&p| track.is_counted(p))
            .filter(|&p| {
                others
                    .iter()
                    .all(|f| by_file.of(f.idx()).binary_search(&(p as u32)).is_ok())
            })
            .collect();
        out.dedup();
        out
    }

    /// The whole history's totals and HEAD's files. With a Mainline known, the commits, merges, first and last commit and people are the Mainline's, and the commits and people only other branches reach are counted apart.
    pub fn totals(&self) -> Totals {
        *self.facts.keep(|| self.count_totals())
    }

    fn count_totals(&self) -> Totals {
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
            let track = self.track();
            let mut on = vec![false; index.authors.len()];
            let mut off = on.clone();
            let mark = |here: &mut Vec<bool>, who: u32| {
                if let Some(slot) = Track::person(who).and_then(|p| here.get_mut(p.idx())) {
                    *slot = true;
                }
            };
            for &who in track.who.iter().chain(track.merges.iter().map(|(_, w)| w)) {
                mark(&mut on, who);
            }
            for &who in track
                .off_mergers
                .iter()
                .chain(track.off.iter().map(|(_, w)| w))
            {
                mark(&mut off, who);
            }
            let ends = |a: Option<u32>, b: Option<u32>, pick: fn(u32, u32) -> u32| {
                let at = match (a, b) {
                    (Some(a), Some(b)) => pick(a, b),
                    (a, b) => a.or(b)?,
                };
                index.commits.get(at as usize).map(|c| c.time)
            };
            t.commits = (track.len() + track.merges.len()) as u64;
            t.merges = track.merges.len() as u64;
            t.first_commit = ends(
                track.at.first().copied(),
                track.merges.first().map(|m| m.0),
                u32::min,
            );
            t.last_commit = ends(
                track.at.last().copied(),
                track.merges.last().map(|m| m.0),
                u32::max,
            );
            t.people = on.iter().filter(|&&p| p).count();
            t.off_mainline_commits = track.off.len() as u64;
            t.off_mainline_people = off.iter().zip(&on).filter(|(&off, &on)| off && !on).count();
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

    /// How many of the Window's counted commits changed one file: from its own commits, unless every file's were counted already.
    pub fn churn_of(&self, file: FileId) -> u32 {
        match self.churn.get() {
            Some(all) => all.0.get(file.idx()).copied().unwrap_or(0),
            None => {
                let touched = self.by_file().within(file.idx(), self.span()).iter();
                touched
                    .filter(|&&p| self.track().is_counted(p as usize))
                    .count() as u32
            }
        }
    }

    /// How many of the Window's counted commits changed each file, by FileId.
    pub fn churned(&self) -> &[u32] {
        let kept = self.churn.get_or_init(|| {
            let span = self.span();
            self.facts.for_span(span, || {
                Churned(churn_in(self.index, self.track(), span, false))
            })
        });
        &kept.0
    }

    /// How many of the Window's counted commits by people changed each file, by FileId.
    pub fn churned_by_people(&self) -> &[u32] {
        let kept = self.people_churn.get_or_init(|| {
            let span = self.span();
            self.facts.for_span(span, || {
                ChurnedByPeople(churn_in(self.index, self.track(), span, true))
            })
        });
        &kept.0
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

impl LargeFile {
    fn of(h: &HeadFile) -> LargeFile {
        LargeFile {
            file: h.file,
            loc: h.loc,
            bytes: h.bytes,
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
