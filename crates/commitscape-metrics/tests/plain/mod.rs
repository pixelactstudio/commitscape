#![allow(dead_code, clippy::expect_used, clippy::indexing_slicing)]

use std::collections::{BTreeMap, BTreeSet, HashMap};

use commitscape_core::{
    AuthorId, CommitFlags, CommitMeta, FileClass, FileHistory, FileId, Index, Month,
};
use commitscape_metrics::{
    compare_text, is_lockfile, language_of, looks_generated, Analysis, Mainline, Moment, Options,
    Owner, Window,
};

use crate::made_up;

pub const DAY: i64 = 86_400;

pub struct Plain<'i> {
    pub index: &'i Index,
    pub mainline: Mainline<'i>,
    pub window: Window,
    pub options: Options,
    pub all: Vec<(usize, &'i CommitMeta)>,
    pub offset: Option<i32>,
}

pub fn ratio(part: u32, whole: u32) -> f64 {
    f64::from(part) / f64::from(whole)
}

impl<'i> Plain<'i> {
    pub fn of(index: &'i Index, bits: &'i [u8], window: Window, options: Options) -> Plain<'i> {
        let mainline = Mainline::of(bits);
        let mut out = Plain {
            index,
            mainline,
            window,
            options,
            all: Vec::new(),
            offset: None,
        };
        out.all = index
            .commits
            .iter()
            .enumerate()
            .filter(|(at, _)| mainline.holds(*at))
            .collect();
        let mut by: HashMap<i16, (u32, usize)> = HashMap::new();
        for (at, c) in &out.all {
            if !c.is_merge() && out.person(c).is_some() {
                let e = by.entry(c.offset_minutes).or_default();
                *e = (e.0 + 1, *at);
            }
        }
        out.offset = by
            .into_iter()
            .max_by_key(|e| e.1)
            .map(|(minutes, _)| i32::from(minutes));
        out
    }

    pub fn person(&self, c: &CommitMeta) -> Option<AuthorId> {
        let author = self.index.author_of(c)?;
        (!self.index.authors.is_bot(author)).then_some(author)
    }

    pub fn day(&self, time: i64) -> i64 {
        (time + i64::from(self.offset.unwrap_or(0)) * 60).div_euclid(DAY)
    }

    pub fn history(&self) -> impl Iterator<Item = &'i CommitMeta> + '_ {
        let to = self.window.to;
        self.all
            .iter()
            .map(|(_, c)| *c)
            .filter(move |c| c.time <= to)
    }

    pub fn window(&self) -> impl Iterator<Item = &'i CommitMeta> + '_ {
        let window = self.window;
        self.history().filter(move |c| window.contains(c.time))
    }

    pub fn made(&self) -> impl Iterator<Item = &'i CommitMeta> + '_ {
        self.window().filter(|c| !c.is_merge())
    }

    pub fn bulk(&self, c: &CommitMeta) -> bool {
        self.options.is_bulk(c)
    }

    pub fn counted(&self) -> impl Iterator<Item = &'i CommitMeta> + '_ {
        self.made().filter(move |c| !self.bulk(c))
    }

    pub fn files(&self, c: &CommitMeta) -> BTreeSet<FileId> {
        self.index.changes_of(c).iter().map(|ch| ch.file).collect()
    }

    pub fn path(&self, f: FileId) -> &'i [u8] {
        self.index.paths.path(f).expect("a path")
    }

    pub fn ranked(&self) -> BTreeSet<FileId> {
        let head = self.index.head.iter();
        head.filter(|h| h.class.is_rankable())
            .map(|h| h.file)
            .collect()
    }

    pub fn most_first(&self, counts: &HashMap<FileId, u32>) -> Vec<(FileId, u32)> {
        let ranked = self.ranked();
        let mut out: Vec<(FileId, u32)> = counts
            .iter()
            .map(|(&f, &n)| (f, n))
            .filter(|(f, _)| ranked.contains(f))
            .collect();
        out.sort_by(|a, b| {
            b.1.cmp(&a.1)
                .then_with(|| compare_text(self.path(a.0), self.path(b.0)))
        });
        out
    }

    pub fn churn(&self, people: bool) -> HashMap<FileId, u32> {
        let mut out: HashMap<FileId, u32> = HashMap::new();
        for c in self
            .counted()
            .filter(|c| !people || self.person(c).is_some())
        {
            for ch in self.index.changes_of(c) {
                *out.entry(ch.file).or_default() += 1;
            }
        }
        out
    }

    pub fn folders(&self) -> BTreeMap<Vec<u8>, BTreeMap<AuthorId, u32>> {
        let ranked = self.ranked();
        let mut out: BTreeMap<Vec<u8>, BTreeMap<AuthorId, u32>> = BTreeMap::new();
        for c in self.counted() {
            let Some(person) = self.person(c) else {
                continue;
            };
            let touched: BTreeSet<Vec<u8>> = self
                .files(c)
                .into_iter()
                .filter(|f| ranked.contains(f))
                .flat_map(|f| around(self.path(f)))
                .collect();
            for folder in touched {
                *out.entry(folder).or_default().entry(person).or_default() += 1;
            }
        }
        out
    }

    pub fn skipped(&self, f: FileId) -> bool {
        let class = self
            .index
            .head
            .iter()
            .find(|h| h.file == f)
            .map(|h| h.class);
        let generated = match class {
            Some(c) => matches!(c, FileClass::Generated | FileClass::Vendored),
            None => looks_generated(self.path(f)),
        };
        generated || is_lockfile(self.path(f))
    }

    pub fn lines(&self, c: &CommitMeta) -> Option<(u64, u64)> {
        if self.bulk(c) || c.flags.contains(CommitFlags::BLAME_IGNORED) {
            return None;
        }
        let changes = self.index.changes_of(c);
        let counted: Vec<_> = changes
            .iter()
            .filter(|ch| !self.skipped(ch.file))
            .filter_map(|ch| ch.lines())
            .collect();
        (changes.is_empty() || !counted.is_empty()).then(|| {
            (
                counted.iter().map(|d| u64::from(d.added)).sum(),
                counted.iter().map(|d| u64::from(d.removed)).sum(),
            )
        })
    }

    pub fn file_history(&self) -> HashMap<FileId, FileHistory> {
        let mut out: HashMap<FileId, FileHistory> = HashMap::new();
        for (_, c) in &self.all {
            for f in self.files(c) {
                let now = FileHistory {
                    first_seen: c.time,
                    last_touched: c.time,
                };
                out.entry(f)
                    .and_modify(|h| *h = h.touched(c.time))
                    .or_insert(now);
            }
        }
        out
    }

    pub fn pairs(&self, people: bool) -> BTreeMap<(FileId, FileId), u32> {
        let ranked = self.ranked();
        let churn = self.churn(people);
        let support = self.options.coupling_support.max(1);
        let mut out: BTreeMap<(FileId, FileId), u32> = BTreeMap::new();
        for c in self
            .counted()
            .filter(|c| !people || self.person(c).is_some())
        {
            let files: Vec<FileId> = self
                .files(c)
                .into_iter()
                .filter(|f| ranked.contains(f))
                .filter(|f| churn.get(f).is_some_and(|&n| n >= support))
                .collect();
            for &a in &files {
                for &b in &files {
                    if compare_text(self.path(a), self.path(b)).is_lt() {
                        *out.entry((a, b)).or_default() += 1;
                    }
                }
            }
        }
        out
    }

    pub fn timeline(&self, releases: &[(String, i64)]) -> BTreeSet<String> {
        let commits: Vec<&CommitMeta> = self.made().collect();
        let mut out = Vec::new();
        if commits.is_empty() {
            return BTreeSet::new();
        }
        let ever: Vec<&CommitMeta> = self
            .index
            .commits
            .iter()
            .filter(|c| !c.is_merge() && c.time <= self.window.to)
            .collect();
        let in_window = |t: i64| self.window.from.is_none_or(|f| t >= f);
        let first = ever[0];
        if in_window(first.time) {
            out.push(Moment::FirstCommit {
                time: first.time,
                author: self.person(first),
            });
        }
        for (name, time) in releases {
            if self.window.contains(*time) {
                out.push(Moment::Release {
                    time: *time,
                    name: name.clone(),
                });
            }
        }
        for (id, _) in self.index.authors.iter() {
            let theirs = |c: &&&CommitMeta| self.person(c) == Some(id);
            let n = commits.iter().filter(theirs).count();
            if n == 0 || (n as f64) < commits.len() as f64 * 0.05 {
                continue;
            }
            let times: Vec<i64> = ever.iter().filter(theirs).map(|c| c.time).collect();
            let (joined, last) = (times[0], times[times.len() - 1]);
            if in_window(joined) && Some(id) != self.person(first) {
                out.push(Moment::Joined {
                    time: joined,
                    author: id,
                });
            }
            if self.window.to - last >= 90 * DAY {
                out.push(Moment::Left {
                    time: last,
                    author: id,
                });
            }
        }
        let mut days: BTreeMap<i64, u32> = BTreeMap::new();
        for c in &commits {
            *days.entry(self.day(c.time)).or_default() += 1;
        }
        let most = days.values().copied().max().unwrap_or(0);
        if most >= 2 {
            let day = days.iter().find(|d| *d.1 == most).expect("a day").0;
            out.push(Moment::BusiestDay {
                time: day * DAY - i64::from(self.offset.unwrap_or(0)) * 60,
                commits: most,
            });
        }
        let mut cleanup: Option<(u64, &CommitMeta)> = None;
        let mut spoken: BTreeMap<i64, BTreeMap<&str, u64>> = BTreeMap::new();
        for c in &commits {
            let (mut plus, mut minus) = (0u64, 0u64);
            for ch in self.index.changes_of(c) {
                let Some(d) = ch.lines().filter(|_| !self.skipped(ch.file)) else {
                    continue;
                };
                plus += u64::from(d.added);
                minus += u64::from(d.removed);
                if let Some(language) = language_of(self.path(ch.file)) {
                    let quarter = Month::of(c.time).0.div_euclid(3);
                    let here = spoken.entry(quarter).or_default();
                    *here.entry(language).or_default() += u64::from(d.added);
                }
            }
            let net = minus.saturating_sub(plus);
            if net >= 500 && cleanup.is_none_or(|(best, _)| net > best) {
                cleanup = Some((net, *c));
            }
        }
        if let Some((removed, c)) = cleanup {
            out.push(Moment::Cleanup {
                time: c.time,
                author: self.person(c),
                removed,
            });
        }
        let mut main: Option<&str> = None;
        for (quarter, languages) in spoken {
            let most = languages.values().copied().max().unwrap_or(0);
            let Some((&top, _)) = languages.iter().find(|l| *l.1 == most && most >= 500) else {
                continue;
            };
            if let Some(from) = main.filter(|&m| m != top) {
                out.push(Moment::LanguageShift {
                    time: Month(quarter * 3).start(),
                    from: named(from),
                    to: named(top),
                });
            }
            main = Some(top);
        }
        let mut gaps: Vec<(i64, i64)> = commits
            .windows(2)
            .map(|w| (w[0].time, w[1].time))
            .filter(|(a, b)| b - a >= 30 * DAY)
            .collect();
        gaps.sort_by_key(|(a, b)| a - b);
        for &(time, until) in gaps.iter().take(3) {
            out.push(Moment::Quiet { time, until });
        }
        out.iter().map(|m| format!("{m:?}")).collect()
    }
}

pub fn named(language: &str) -> &'static str {
    [
        "Rust",
        "TypeScript",
        "JavaScript",
        "Python",
        "Go",
        "C",
        "MDX",
    ]
    .into_iter()
    .find(|l| *l == language)
    .expect("a language of the made-up files")
}

pub fn around(path: &[u8]) -> Vec<Vec<u8>> {
    (0..path.len())
        .filter(|&i| i == 0 || path[i - 1] == b'/')
        .map(|i| path[..i].to_vec())
        .collect()
}

pub fn owners(by: &BTreeMap<AuthorId, u32>) -> Vec<(AuthorId, u32)> {
    let mut out: Vec<(AuthorId, u32)> = by.iter().map(|(&a, &n)| (a, n)).collect();
    out.sort_by_key(|&(a, n)| (std::cmp::Reverse(n), a));
    out
}

pub fn pairs_of(owners: &[Owner]) -> Vec<(AuthorId, u32)> {
    owners.iter().map(|o| (o.author, o.commits)).collect()
}

pub fn each(many: usize, check: impl Fn(&Analysis<'_>, &Plain<'_>, &str)) {
    for (seed, made) in made_up::every() {
        let many = if made.index.commits.len() > 1_000 {
            1
        } else {
            many
        };
        for window in made_up::windows(seed, &made.index, many) {
            let a = Analysis::on(&made.index, &made.mainline, window, made.options);
            let plain = Plain::of(&made.index, &made.mainline, window, made.options);
            check(&a, &plain, &format!("seed {seed}, {window:?}"));
        }
    }
}
