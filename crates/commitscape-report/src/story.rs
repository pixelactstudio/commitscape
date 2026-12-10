use std::collections::{HashMap, HashSet};

use commitscape_core::{AuthorId, CommitMeta, Index, Month};
use commitscape_metrics::{role_of, Analysis, Role, Work};
use serde::Serialize;

use crate::api::{KindCount, PersonRef};
use crate::over_time::{rank, CommitSizes, LineRule, SizeRange};

const DAY: i64 = 86_400;

const MONTHS_ALL_TIME: usize = 24;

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

fn landed_day(c: &CommitMeta) -> i64 {
    c.landed_clock().div_euclid(DAY)
}

fn author_day(c: &CommitMeta) -> i64 {
    c.author_clock().div_euclid(DAY)
}

fn monday(day: i64) -> i64 {
    day - (day + 3).rem_euclid(7)
}

fn non_merge<'i>(a: &Analysis<'i>) -> impl Iterator<Item = &'i CommitMeta> + 'i {
    a.window_commits().filter(|c| !c.is_merge())
}

/// Every calendar month from the first counted commit to the Window's end, whatever the Window: its non-Merge commits (Bots counted, as the Overview's days count them), the people who made them (Bots left out) and the lines there were at its end (None when lines are not counted).
pub fn months(a: &Analysis<'_>, counted: bool) -> Vec<MonthPoint> {
    let index = a.index();
    let rule = LineRule::of(a);
    let to = a.window().to;
    let mut commits = a.history_commits().filter(|c| !c.is_merge()).peekable();
    let Some(first) = commits.peek() else {
        return Vec::new();
    };
    let (from, last) = (Month::of(first.time).0, Month::of(to.max(first.time)).0);
    let mut out = Vec::new();
    let mut lines = 0i64;
    for m in from..=last {
        let end = Month(m + 1).start();
        let mut point = MonthPoint {
            start: Month(m).start(),
            commits: 0,
            people: 0,
            lines: None,
        };
        let mut people: HashSet<AuthorId> = HashSet::new();
        while let Some(c) = commits.next_if(|c| c.time < end) {
            point.commits += 1;
            people.extend(a.person_of(c));
            if counted {
                if let Some((added, removed)) = rule.lines(index, c) {
                    lines += added as i64 - removed as i64;
                }
            }
        }
        point.people = people.len() as u32;
        point.lines = counted.then_some(lines.max(0) as u64);
        out.push(point);
    }
    out
}

/// Each listed person's non-Merge commits in each calendar month of the Window (the last 24 for all time), aligned with `people`, and the start of each month.
pub fn person_months(a: &Analysis<'_>, people: &[AuthorId]) -> (Vec<i64>, Vec<Vec<u32>>) {
    let window = a.window();
    let index = a.index();
    let to = Month::of(window.to).0;
    let from = match window.from {
        Some(f) => Month::of(f).0,
        None => {
            let first = a
                .window_commits()
                .next()
                .map_or(to, |c| Month::of(c.time).0);
            first.max(to + 1 - MONTHS_ALL_TIME as i64)
        }
    }
    .min(to);
    let starts: Vec<i64> = (from..=to).map(|m| Month(m).start()).collect();
    let at: HashMap<AuthorId, usize> = people.iter().enumerate().map(|(i, &p)| (p, i)).collect();
    let mut out = vec![vec![0u32; starts.len()]; people.len()];
    for c in non_merge(a) {
        let m = Month::of(c.time).0;
        if m < from || m > to {
            continue;
        }
        let Some(&row) = index.author_of(c).and_then(|p| at.get(&p)) else {
            continue;
        };
        if let Some(n) = out
            .get_mut(row)
            .and_then(|r| r.get_mut((m - from) as usize))
        {
            *n += 1;
        }
    }
    (starts, out)
}

/// Each Monday-start week from the one holding `first_day` for `days` days: its non-Merge commits (Bots counted, as the Activity's days count them), the people who made them (Bots left out), their lines added and removed (None when not counted), and the commits of the week 52 weeks before.
pub fn weeks(a: &Analysis<'_>, first_day: i64, days: usize, counted: bool) -> Vec<WeekPoint> {
    let index = a.index();
    let rule = LineRule::of(a);
    let first = monday(first_day);
    let last = monday(first_day + days.max(1) as i64 - 1);
    let n = ((last - first) / 7 + 1).max(0) as usize;
    let mut out: Vec<WeekPoint> = (0..n)
        .map(|i| WeekPoint {
            start: (first + i as i64 * 7) * DAY,
            commits: 0,
            people: 0,
            added: counted.then_some(0),
            removed: counted.then_some(0),
            year_before: 0,
        })
        .collect();
    let mut people: Vec<HashSet<AuthorId>> = vec![HashSet::new(); n];
    for c in non_merge(a) {
        let w = (monday(landed_day(c)) - first) / 7;
        let (Some(p), Some(who)) = (
            usize::try_from(w).ok().and_then(|w| out.get_mut(w)),
            usize::try_from(w).ok().and_then(|w| people.get_mut(w)),
        ) else {
            continue;
        };
        p.commits += 1;
        who.extend(a.person_of(c));
        if let Some((added, removed)) = counted.then(|| rule.lines(index, c)).flatten() {
            p.added = p.added.map(|x| x + added);
            p.removed = p.removed.map(|x| x + removed);
        }
    }
    let before = first - 364;
    for c in a.history_commits().filter(|c| !c.is_merge()) {
        let w = (monday(landed_day(c)) - before) / 7;
        if let Some(p) = usize::try_from(w).ok().and_then(|w| out.get_mut(w)) {
            p.year_before += 1;
        }
    }
    for (p, who) in out.iter_mut().zip(people) {
        p.people = who.len() as u32;
    }
    out
}

/// The Window's non-Merge commits by people (Bots left out) grouped by their author time's offset from UTC, with the people at each, most commits first.
pub fn offsets(a: &Analysis<'_>) -> Vec<OffsetCount> {
    let mut by: HashMap<i16, (u32, HashSet<AuthorId>)> = HashMap::new();
    for c in non_merge(a) {
        let Some(p) = a.person_of(c) else {
            continue;
        };
        let e = by.entry(c.offset_minutes).or_default();
        e.0 += 1;
        e.1.insert(p);
    }
    let mut out: Vec<OffsetCount> = by
        .into_iter()
        .map(|(m, (commits, people))| OffsetCount {
            minutes: i32::from(m),
            commits,
            people: people.len() as u32,
        })
        .collect();
    out.sort_by(|x, y| y.commits.cmp(&x.commits).then(x.minutes.cmp(&y.minutes)));
    out
}

/// The Window's non-Merge commits by people (Bots left out) by how long they waited from being written to landing: the same day, the next, 2 to 3 days, 4 to 7, later.
pub fn landed(a: &Analysis<'_>) -> Vec<u32> {
    let mut out = vec![0u32; 5];
    for c in non_merge(a).filter(|c| a.person_of(c).is_some()) {
        let slot = match landed_day(c) - author_day(c) {
            i64::MIN..=0 => 0,
            1 => 1,
            2..=3 => 2,
            4..=7 => 3,
            _ => 4,
        };
        if let Some(n) = out.get_mut(slot) {
            *n += 1;
        }
    }
    out
}

/// What the Window's numbers leave out: commits by Bots, Merge Commits, Bulk Commits, and the non-Merge commits (and their people) that only branches other than the Mainline reach.
pub fn apart(a: &Analysis<'_>) -> Apart {
    let index = a.index();
    let options = a.options();
    let mut out = Apart {
        merges: a.commits().merges as u32,
        ..Apart::default()
    };
    for c in non_merge(a) {
        if index.author_of(c).is_some_and(|p| index.authors.is_bot(p)) {
            out.bots += 1;
        }
        if options.is_bulk(c) {
            out.bulk += 1;
        }
    }
    if a.mainline().known() {
        let window = a.window();
        let start = window
            .from
            .map_or(0, |f| index.commits.partition_point(|c| c.time < f));
        let end = index.commits.partition_point(|c| c.time <= window.to);
        let (mut on, mut off) = (HashSet::new(), HashSet::new());
        for (at, c) in index
            .commits
            .iter()
            .enumerate()
            .take(end)
            .skip(start)
            .filter(|(_, c)| !c.is_merge())
        {
            if a.counts_at(at) {
                on.extend(a.person_of(c));
            } else {
                out.off_mainline += 1;
                off.extend(a.person_of(c));
            }
        }
        out.off_mainline_people = off.difference(&on).count() as u32;
    }
    out
}

/// The lines each non-Merge commit of the Window changed (added and removed, as counted for each person: Bulk and blame-ignored commits, generated and vendored files and lockfiles left out; Bots counted), in ranges up to 10, 50, 200, 1,000 and more; None when lines are not counted.
pub fn line_sizes(a: &Analysis<'_>, counted: bool) -> Option<CommitSizes> {
    if !counted {
        return None;
    }
    let index = a.index();
    let options = a.options();
    let rule = LineRule::of(a);
    let mut lines: Vec<u32> = non_merge(a)
        .filter_map(|c| rule.lines(index, c))
        .map(|(x, y)| u32::try_from(x + y).unwrap_or(u32::MAX))
        .collect();
    lines.sort_unstable();
    let mut from = 0u32;
    let buckets = LINE_BOUNDS
        .iter()
        .map(|&to| {
            let lo = lines.partition_point(|&s| s < from);
            let hi = lines.partition_point(|&s| s <= to);
            let out = SizeRange {
                from,
                to: (to != u32::MAX).then_some(to),
                commits: hi.saturating_sub(lo) as u32,
            };
            from = to.saturating_add(1);
            out
        })
        .collect();
    Some(CommitSizes {
        commits: lines.len() as u32,
        max_changeset_size: options.max_changeset_size,
        bulk: non_merge(a).filter(|c| options.is_bulk(c)).count() as u32,
        median: rank(&lines, 0.5),
        p90: rank(&lines, 0.9),
        p99: rank(&lines, 0.99),
        max: lines.last().copied().unwrap_or(0),
        buckets,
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

struct Roles<'i> {
    index: &'i Index,
    of: Vec<Option<Role>>,
}

impl Roles<'_> {
    fn new(index: &Index) -> Roles<'_> {
        Roles {
            index,
            of: vec![None; index.paths.len()],
        }
    }

    fn role(&mut self, file: commitscape_core::FileId) -> Role {
        if let Some(r) = self.of.get(file.idx()).copied().flatten() {
            return r;
        }
        let r = self.index.paths.path(file).map_or(Role::Code, role_of);
        if let Some(slot) = self.of.get_mut(file.idx()) {
            *slot = Some(r);
        }
        r
    }
}

/// The distinct files a person changed in the Window by Role, with their commits touching each Role, largest first.
pub fn roles_of(a: &Analysis<'_>, id: AuthorId) -> Vec<RoleCount> {
    let index = a.index();
    let mut roles = Roles::new(index);
    let mut by: HashMap<Role, (HashSet<commitscape_core::FileId>, u32)> = HashMap::new();
    for c in non_merge(a).filter(|c| index.author_of(c) == Some(id)) {
        let mut touched: HashSet<Role> = HashSet::new();
        for ch in index.changes_of(c) {
            let r = roles.role(ch.file);
            by.entry(r).or_default().0.insert(ch.file);
            touched.insert(r);
        }
        for r in touched {
            by.entry(r).or_default().1 += 1;
        }
    }
    let mut out: Vec<RoleCount> = by
        .into_iter()
        .map(|(r, (files, commits))| RoleCount {
            role: r.word().to_string(),
            files: files.len() as u32,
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

/// The offset from UTC a person's commits in the Window used most.
pub fn offset_of(a: &Analysis<'_>, id: AuthorId) -> Option<i32> {
    let index = a.index();
    let mut by: HashMap<i16, u32> = HashMap::new();
    for c in non_merge(a).filter(|c| index.author_of(c) == Some(id)) {
        *by.entry(c.offset_minutes).or_default() += 1;
    }
    by.into_iter()
        .max_by(|x, y| x.1.cmp(&y.1).then(y.0.cmp(&x.0)))
        .map(|(m, _)| i32::from(m))
}

#[derive(Default, Clone, Copy)]
struct Tally {
    count: u32,
    of: u32,
}

impl Tally {
    fn one(yes: bool) -> Tally {
        Tally {
            count: u32::from(yes),
            of: 1,
        }
    }

    fn join(&mut self, other: Tally) {
        self.count += other.count;
        self.of += other.of;
    }

    fn share(self) -> f64 {
        if self.of == 0 {
            0.0
        } else {
            f64::from(self.count) / f64::from(self.of)
        }
    }
}

const HABITS: [&str; 6] = ["early", "late", "weekends", "tests", "fixes", "docs"];

/// What sets a person's work in the Window apart, each with its rule's count and the same share over everyone's commits (Bots left out): days begun before 09:00, commits between 22:00 and 05:00 and on weekends on their own clock, code commits that also change a test, fixes, and commits that change docs.
pub fn habits(a: &Analysis<'_>, id: AuthorId) -> Vec<Habit> {
    let index = a.index();
    let mut roles = Roles::new(index);
    let mut theirs = [Tally::default(); 6];
    let mut all = [Tally::default(); 6];
    let mut first_hour: HashMap<(AuthorId, i64), i64> = HashMap::new();
    for c in non_merge(a) {
        let Some(p) = a.person_of(c) else {
            continue;
        };
        let clock = c.author_clock();
        let seconds = clock.rem_euclid(DAY);
        let hour = seconds / 3600;
        let weekday = (clock.div_euclid(DAY) + 3).rem_euclid(7);
        let e = first_hour
            .entry((p, clock.div_euclid(DAY)))
            .or_insert(seconds);
        *e = (*e).min(seconds);
        let mut code = false;
        let mut test = false;
        let mut docs = false;
        let mut here = Vec::new();
        for ch in index.changes_of(c) {
            let r = roles.role(ch.file);
            here.push(r);
            code |= r == Role::Code;
            test |= r == Role::Test;
            docs |= r == Role::Docs;
        }
        let fix = Work::of(here.into_iter(), c.kind) == Work::Fix;
        let t = [
            Tally::default(),
            Tally::one(!(5..22).contains(&hour)),
            Tally::one(weekday >= 5),
            if code {
                Tally::one(test)
            } else {
                Tally::default()
            },
            Tally::one(fix),
            Tally::one(docs),
        ];
        for ((x, e), mine) in t.into_iter().zip(all.iter_mut()).zip(theirs.iter_mut()) {
            e.join(x);
            if p == id {
                mine.join(x);
            }
        }
    }
    for ((p, _), seconds) in first_hour {
        let early = Tally::one(seconds < 9 * 3600);
        if let Some(e) = all.first_mut() {
            e.join(early);
        }
        if let Some(mine) = theirs.first_mut().filter(|_| p == id) {
            mine.join(early);
        }
    }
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

/// Why a group of identities is suspected to be one person: the same GitHub account, the same name, or the same name before the @ of their emails.
pub fn suspect_reason(
    index: &Index,
    people: &[PersonRef],
    logins: &HashMap<AuthorId, String>,
) -> String {
    let ids: Vec<AuthorId> = people.iter().map(|p| AuthorId(p.id)).collect();
    let sets = |f: &dyn Fn(&str, &str) -> Option<String>| -> Vec<HashSet<String>> {
        ids.iter()
            .map(|&id| {
                index
                    .authors
                    .get(id)
                    .map(|a| {
                        a.signatures
                            .iter()
                            .filter_map(|s| index.authors.signature(*s))
                            .filter_map(|s| f(s.name, s.email))
                            .collect()
                    })
                    .unwrap_or_default()
            })
            .collect()
    };
    let shared = |sets: &[HashSet<String>]| -> bool {
        sets.split_first()
            .is_some_and(|(first, rest)| first.iter().any(|x| rest.iter().all(|s| s.contains(x))))
    };
    let mut accounts = sets(&|_, email| {
        let lower = email.to_ascii_lowercase();
        let local = lower.strip_suffix("@users.noreply.github.com")?;
        Some(local.rsplit('+').next().unwrap_or(local).to_string())
    });
    for (set, id) in accounts.iter_mut().zip(&ids) {
        set.extend(logins.get(id).map(|l| l.to_ascii_lowercase()));
    }
    if shared(&accounts) {
        return "same_account".into();
    }
    let names = sets(&|name, _| {
        let n = name
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .to_lowercase();
        (!n.is_empty()).then_some(n)
    });
    if shared(&names) {
        return "same_name".into();
    }
    "same_email_name".into()
}
