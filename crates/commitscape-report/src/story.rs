use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use commitscape_core::{AuthorId, Index, Month};
use commitscape_metrics::facts::{Seen, Shape, Track};
use commitscape_metrics::{Analysis, Role, Work};
use serde::Serialize;

use crate::api::KindCount;
use crate::counts::Counts;
use crate::over_time::{sizes_of, CommitSizes, Steps};

const DAY: i64 = 86_400;

const MONTHS_ALL_TIME: usize = 24;

const YEAR_OF_WEEKS: usize = 52;

const LINE_BOUNDS: [u32; 5] = [10, 50, 200, 1000, u32::MAX];

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct MonthPoint {
    pub start: i64,
    pub commits: u32,
    pub people: u32,
    pub lines: Option<u64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct WeekPoint {
    pub start: i64,
    pub commits: u32,
    pub people: u32,
    pub added: Option<u64>,
    pub removed: Option<u64>,
    pub year_before: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct OffsetCount {
    pub minutes: i32,
    pub commits: u32,
    pub people: u32,
}

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Apart {
    pub bots: u32,
    pub merges: u32,
    pub bulk: u32,
    pub off_mainline: u32,
    pub off_mainline_people: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RoleCount {
    pub role: String,
    pub files: u32,
    pub commits: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Habit {
    pub id: String,
    pub count: u32,
    pub of: u32,
    pub value: f64,
    pub everyone: f64,
}

fn monday(day: i64) -> i64 {
    day - (day + 3).rem_euclid(7)
}

struct Months(Steps);

/// Every calendar month from the first counted commit to the Window's end, whatever the Window: its non-Merge commits (Bots counted, as the Overview's days count them), the people who made them (Bots left out) and the lines there were at its end (None when lines are not counted).
pub fn months(a: &Analysis<'_>, counted: bool) -> Vec<MonthPoint> {
    let to = a.window().to;
    let Some(&first) = a.track().time.first().filter(|&&t| t <= to) else {
        return Vec::new();
    };
    let kept = a.facts().keep(|| {
        Months(Steps::of(
            a,
            a.clock(0),
            |t| Month::of(t).0,
            |m| Month(m).start(),
        ))
    });
    let mut lines = 0i64;
    (Month::of(a.clock(first)).0..=Month::of(a.clock(to.max(first))).0)
        .map(|m| {
            let step = kept.0.at(a, m);
            if counted {
                let (added, removed) = a.shape().lines_in(&step.span);
                lines += added as i64 - removed as i64;
            }
            MonthPoint {
                start: Month(m).start(),
                commits: step.span.len() as u32,
                people: step.people,
                lines: counted.then_some(lines.max(0) as u64),
            }
        })
        .collect()
}

/// Each listed person's non-Merge commits in each calendar month of the Window (the last 24 for all time), aligned with `people`, and the start of each month.
pub fn person_months(a: &Analysis<'_>, people: &[AuthorId]) -> (Vec<i64>, Vec<Vec<u32>>) {
    let window = a.window();
    let (track, span) = (a.track(), a.span());
    let month_of = |t: i64| Month::of(a.clock(t)).0;
    let to = month_of(window.to);
    let from = match window.from {
        Some(f) => month_of(f),
        None => {
            let first = first_time(a).map_or(to, month_of);
            first.max(to + 1 - MONTHS_ALL_TIME as i64)
        }
    }
    .min(to);
    let starts: Vec<i64> = (from..=to).map(|m| Month(m).start()).collect();
    let mut row = vec![usize::MAX; a.index().authors.len()];
    for (n, p) in people.iter().enumerate() {
        if let Some(slot) = row.get_mut(p.idx()) {
            *slot = n;
        }
    }
    let mut out = vec![vec![0u32; starts.len()]; people.len()];
    let shift = a.clock(0);
    let after = |start: i64| {
        let at = track.time.partition_point(|&t| t + shift < start);
        at.clamp(span.start, span.end)
    };
    for (m, &start) in starts.iter().enumerate() {
        let until = starts.get(m + 1).map_or(span.end, |&next| after(next));
        for &who in track.who.get(after(start)..until).unwrap_or_default() {
            let theirs = Track::author(who)
                .and_then(|p| row.get(p.idx()))
                .and_then(|&n| out.get_mut(n));
            if let Some(n) = theirs.and_then(|r| r.get_mut(m)) {
                *n += 1;
            }
        }
    }
    (starts, out)
}

fn first_time(a: &Analysis<'_>) -> Option<i64> {
    a.window_commits().next().map(|c| c.time)
}

/// Each Monday-start week from the one holding `first_day` for `days` days: its non-Merge commits (Bots counted, as the Activity's days count them), the people who made them (Bots left out), their lines added and removed (None when not counted), and the commits of the week 52 weeks before.
pub fn weeks(a: &Analysis<'_>, first_day: i64, days: usize, counted: bool) -> Vec<WeekPoint> {
    let (track, span) = (a.track(), a.span());
    let first = monday(first_day);
    let last = monday(first_day + days.max(1) as i64 - 1);
    let n = usize::try_from((last - first) / 7 + 1).unwrap_or(0);
    let year_ago = first - 364;
    let mut from = 0;
    let starts: Vec<usize> = (0..n + YEAR_OF_WEEKS + 1)
        .map(|w| {
            let start = a.day_start(year_ago + w as i64 * 7);
            let rest = track.time.get(from..).unwrap_or_default();
            from += rest.partition_point(|&t| t < start);
            from
        })
        .collect();
    let week = |w: usize| match (starts.get(w), starts.get(w + 1)) {
        (Some(&from), Some(&to)) => from..to,
        _ => 0..0,
    };
    let mut people = Seen::new(a.index().authors.len());
    (0..n)
        .map(|w| {
            let all = week(w + YEAR_OF_WEEKS);
            let here = all.start.clamp(span.start, span.end)..all.end.clamp(span.start, span.end);
            people.clear();
            let who = track.who.get(here.clone()).unwrap_or_default();
            let made = who
                .iter()
                .filter(|&&w| Track::person(w).is_some_and(|p| people.add(p.0)))
                .count();
            let lines = counted.then(|| a.shape().lines_in(&here));
            let before = week(w);
            WeekPoint {
                start: (first + w as i64 * 7) * DAY,
                commits: here.len() as u32,
                people: made as u32,
                added: lines.map(|l| l.0),
                removed: lines.map(|l| l.1),
                year_before: (before.end.min(span.end) - before.start.min(span.end)) as u32,
            }
        })
        .collect()
}

/// The Window's non-Merge commits by people (Bots left out) grouped by their author time's offset from UTC, with the people at each, most commits first.
pub fn offsets(a: &Analysis<'_>) -> Vec<OffsetCount> {
    let (track, span) = (a.track(), a.span());
    let words = track.zones.len().div_ceil(64);
    let mut seen = vec![0u64; words * a.index().authors.len()];
    let mut by: Vec<(u32, u32)> = vec![(0, 0); track.zones.len()];
    let who = track.who.get(span.clone()).unwrap_or_default();
    let zone = track.zone.get(span.clone()).unwrap_or_default();
    for (&who, &zone) in who.iter().zip(zone) {
        let zone = usize::from(zone);
        let (Some(p), Some(here)) = (Track::person(who), by.get_mut(zone)) else {
            continue;
        };
        here.0 += 1;
        if let Some(word) = seen.get_mut(p.idx() * words + zone / 64) {
            let bit = 1u64 << (zone % 64);
            here.1 += u32::from(*word & bit == 0);
            *word |= bit;
        }
    }
    let mut out: Vec<OffsetCount> = track
        .zones
        .iter()
        .zip(by)
        .filter(|(_, (commits, _))| *commits > 0)
        .map(|(&minutes, (commits, people))| OffsetCount {
            minutes: i32::from(minutes),
            commits,
            people,
        })
        .collect();
    out.sort_by(|x, y| y.commits.cmp(&x.commits).then(x.minutes.cmp(&y.minutes)));
    out
}

/// The Window's non-Merge commits by people (Bots left out) by how long they waited from being written to landing: the same day, the next, 2 to 3 days, 4 to 7, later.
pub fn landed(a: &Analysis<'_>) -> Vec<u32> {
    let (track, span) = (a.track(), a.span());
    let mut out = vec![0u32; 5];
    let who = track.who.get(span.clone()).unwrap_or_default();
    let landed = track.landed.get(span.clone()).unwrap_or_default();
    for (_, &after) in who
        .iter()
        .zip(landed)
        .filter(|(&w, _)| Track::person(w).is_some())
    {
        if let Some(n) = out.get_mut(usize::from(after)) {
            *n += 1;
        }
    }
    out
}

/// What the Window's numbers leave out: commits by Bots, Merge Commits, Bulk Commits, and the non-Merge commits (and their people) that only branches other than the Mainline reach.
pub fn apart(a: &Analysis<'_>) -> Apart {
    let (index, track) = (a.index(), a.track());
    let window = a.window();
    let who = track.who.get(a.span().clone()).unwrap_or_default();
    let commits = a.commits();
    let start = window
        .from
        .map_or(0, |f| index.commits.partition_point(|c| c.time < f));
    let end = index.commits.partition_point(|c| c.time <= window.to);
    let off = track.off.iter().filter(|(at, _)| {
        let at = *at as usize;
        start <= at && at < end
    });
    let mut out = Apart {
        bots: who.iter().filter(|&&w| Track::is_bot(w)).count() as u32,
        merges: commits.merges as u32,
        bulk: commits.bulk as u32,
        ..Apart::default()
    };
    let mut people = Seen::new(index.authors.len());
    for &(_, who) in off {
        out.off_mainline += 1;
        let only_off =
            Track::person(who).is_some_and(|p| people.add(p.0) && a.made().get(p).authored == 0);
        out.off_mainline_people += u32::from(only_off);
    }
    out
}

/// The lines each non-Merge commit of the Window changed (added and removed, as counted for each person: Bulk and blame-ignored commits, generated and vendored files and lockfiles left out; Bots counted), in ranges up to 10, 50, 200, 1,000 and more; None when lines are not counted.
pub fn line_sizes(a: &Analysis<'_>, counted: bool) -> Option<CommitSizes> {
    counted.then(|| {
        let lines = a.shape().lined(a.span());
        let counts = Counts::of(lines.map(|(_, x, y)| u32::try_from(x + y).unwrap_or(u32::MAX)));
        sizes_of(a, &counts, &LINE_BOUNDS)
    })
}

/// Commit Kinds as the Activity names them: each kind of work with commits, most first; the unclassified ones as "other" when `other` holds, else left out.
pub fn kinds_of(work: &[commitscape_metrics::WorkCount], other: bool) -> Vec<KindCount> {
    let mut k: Vec<KindCount> = work
        .iter()
        .filter(|w| w.commits > 0 && (other || w.work != Work::Unclassified))
        .map(|w| KindCount {
            kind: if w.work == Work::Unclassified {
                "other".to_string()
            } else {
                w.work.label().to_string()
            },
            commits: w.commits,
        })
        .collect();
    k.sort_by_key(|k| std::cmp::Reverse(k.commits));
    k
}

/// The distinct files a person changed in the Window by Role, with their commits touching each Role, largest first.
pub fn roles_of(a: &Analysis<'_>, id: AuthorId) -> Vec<RoleCount> {
    let index = a.index();
    let (track, shape, roles) = (a.track(), a.shape(), a.files());
    let mut seen = Seen::new(index.paths.len());
    let mut by = Role::EVERY.map(|r| (r, 0u32, 0u32));
    for &p in a.by_author().within(id.idx(), a.span()) {
        let marks = shape.marks.get(p as usize).copied().unwrap_or(0);
        for (role, _, commits) in &mut by {
            *commits += u32::from(marks & Shape::mark(*role) != 0);
        }
        for change in track.changes(index, p as usize) {
            if !seen.add(change.file.0) {
                continue;
            }
            let role = roles.role_of(change.file);
            if let Some((_, files, _)) = by.iter_mut().find(|b| b.0 == role) {
                *files += 1;
            }
        }
    }
    let mut out: Vec<RoleCount> = by
        .into_iter()
        .filter(|b| b.2 > 0)
        .map(|(r, files, commits)| RoleCount {
            role: r.word().to_string(),
            files,
            commits,
        })
        .collect();
    out.sort_by(|x, y| {
        y.files
            .cmp(&x.files)
            .then(y.commits.cmp(&x.commits))
            .then(x.role.cmp(&y.role))
    });
    out
}

#[derive(Default, Clone, Copy)]
struct Tally {
    count: u32,
    of: u32,
}

impl Tally {
    fn share(self) -> f64 {
        if self.of == 0 {
            0.0
        } else {
            f64::from(self.count) / f64::from(self.of)
        }
    }
}

const HABITS: [&str; 3] = ["tests", "fixes", "docs"];

fn habits_in(a: &Analysis<'_>, positions: impl Iterator<Item = usize>) -> [Tally; 3] {
    let shape = a.shape();
    let mut code = Tally::default();
    let mut fixes = Tally::default();
    let mut docs = Tally::default();
    for p in positions {
        let (Some(&marks), Some(&work)) = (shape.marks.get(p), shape.work.get(p)) else {
            continue;
        };
        let has = |role: Role| u32::from(marks & Shape::mark(role) != 0);
        code.of += has(Role::Code);
        code.count += has(Role::Code) & has(Role::Test);
        fixes.of += 1;
        fixes.count += u32::from(work == Work::Fix as u8);
        docs.of += 1;
        docs.count += has(Role::Docs);
    }
    [code, fixes, docs]
}

/// What sets a person's work in the Window apart, each with its rule's count and the same share over everyone's commits (Bots left out): code commits that also change a test, fixes, and commits that change docs.
pub fn habits(a: &Analysis<'_>, id: AuthorId) -> Vec<Habit> {
    if a.index().authors.is_bot(id) {
        return Vec::new();
    }
    let (track, span) = (a.track(), a.span());
    let by_people = |p: &usize| {
        track
            .who
            .get(*p)
            .is_some_and(|&w| Track::person(w).is_some())
    };
    let own = a.by_author().within(id.idx(), span);
    let theirs = habits_in(a, own.iter().map(|&p| p as usize));
    let all = habits_in(a, span.clone().filter(by_people));
    HABITS
        .iter()
        .zip(theirs.iter().zip(all.iter()))
        .filter(|(_, (t, _))| t.of > 0)
        .map(|(name, (t, e))| Habit {
            id: (*name).to_string(),
            count: t.count,
            of: t.of,
            value: t.share(),
            everyone: e.share(),
        })
        .collect()
}

/// People suspected to be one person: who they are and their commits, the one with the most first, the GitHub accounts each one's emails name, and whether they share a name.
pub struct Suspected {
    pub people: Vec<AuthorId>,
    pub commits: Vec<u32>,
    accounts: Vec<HashSet<String>>,
    same_name: bool,
}

/// Every group of an Index's people suspected to be one person.
pub struct SuspectedPeople(pub Vec<Suspected>);

fn shared(sets: &[HashSet<String>]) -> bool {
    sets.split_first()
        .is_some_and(|(first, rest)| first.iter().any(|x| rest.iter().all(|s| s.contains(x))))
}

impl Suspected {
    pub(crate) fn of(index: &Index, people: Vec<AuthorId>, commits: Vec<u32>) -> Suspected {
        let sets = |f: fn(&str, &str) -> Option<String>| -> Vec<HashSet<String>> {
            people
                .iter()
                .map(|&id| {
                    let signatures = index.authors.get(id).map(|a| a.signatures);
                    signatures
                        .unwrap_or_default()
                        .iter()
                        .filter_map(|s| index.authors.signature(*s))
                        .filter_map(|s| f(s.name, s.email))
                        .collect()
                })
                .collect()
        };
        let accounts = sets(|_, email| {
            let lower = email.to_ascii_lowercase();
            let local = lower.strip_suffix("@users.noreply.github.com")?;
            Some(local.rsplit('+').next().unwrap_or(local).to_string())
        });
        let names = sets(|name, _| {
            let n = name
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
                .to_lowercase();
            (!n.is_empty()).then_some(n)
        });
        Suspected {
            accounts,
            same_name: shared(&names),
            people,
            commits,
        }
    }

    /// Why they are suspected to be one person: the same GitHub account, the same name, or the same name before the @ of their emails.
    pub fn reason(&self, logins: &HashMap<AuthorId, String>) -> &'static str {
        let named: Vec<Option<String>> = self
            .people
            .iter()
            .map(|p| logins.get(p).map(|l| l.to_ascii_lowercase()))
            .collect();
        let has = |n: usize, account: &str| {
            self.accounts
                .get(n)
                .is_some_and(|set| set.contains(account))
                || named.get(n).is_some_and(|l| l.as_deref() == Some(account))
        };
        let first = self.accounts.first().into_iter().flatten();
        let same_account = first
            .map(String::as_str)
            .chain(named.first().and_then(|l| l.as_deref()))
            .any(|account| (1..self.people.len()).all(|n| has(n, account)));
        if same_account {
            "same_account"
        } else if self.same_name {
            "same_name"
        } else {
            "same_email_name"
        }
    }
}

impl SuspectedPeople {
    /// Those of an Analysis's Index, worked out once.
    pub fn of(a: &Analysis<'_>) -> Arc<SuspectedPeople> {
        a.facts().keep(|| {
            let groups = a.suspected_duplicates().into_iter();
            SuspectedPeople(
                groups
                    .map(|g| Suspected::of(a.index(), g.people, g.commits))
                    .collect(),
            )
        })
    }
}
