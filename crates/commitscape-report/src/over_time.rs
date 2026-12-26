use std::collections::{HashMap, HashSet};

use commitscape_core::{AuthorId, CommitFlags, CommitMeta, FileId, Index, Month};
use commitscape_metrics::{role_of, skipped_files, Analysis, Contributor, Role, Work};
use serde::Serialize;

use crate::api::{Context, PersonCommits, PersonRef, ScopeCount};
use crate::presence::{Presence, ACTIVE_DAYS};

const DAY: i64 = 86_400;

pub const WEEKS_UP_TO_DAYS: i64 = 400;

pub const BUS_FACTOR_LINE: f64 = 0.8;

pub const SCOPES_OVER_TIME: usize = 8;

const TENURE_DAYS: [u32; 8] = [0, 1, 30, 90, 180, 365, 730, 1826];

const SIZE_BOUNDS: [u32; 12] = [0, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, u32::MAX];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Step {
    Week,
    Month,
}

impl Step {
    pub fn word(self) -> &'static str {
        match self {
            Step::Week => "week",
            Step::Month => "month",
        }
    }

    /// Weeks for a span of up to 400 days, months for a longer one.
    pub fn of(from: i64, to: i64) -> Step {
        if to - from <= WEEKS_UP_TO_DAYS * DAY {
            Step::Week
        } else {
            Step::Month
        }
    }

    /// The start of the period holding `t`: a Monday at 00:00 UTC, or the first of a month.
    pub fn start(self, t: i64) -> i64 {
        match self {
            Step::Week => {
                let day = t.div_euclid(DAY);
                (day - (day + 3).rem_euclid(7)) * DAY
            }
            Step::Month => Month::of(t).start(),
        }
    }

    fn next(self, start: i64) -> i64 {
        match self {
            Step::Week => start + 7 * DAY,
            Step::Month => Month(Month::of(start).0 + 1).start(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Periods {
    pub step: Step,
    pub starts: Vec<i64>,
}

impl Periods {
    /// The periods a Window falls in, from its start (its first counted commit when it has none) to its end: weeks up to 400 days, months beyond.
    pub fn of(a: &Analysis<'_>) -> Periods {
        let from = first_of(a);
        Periods::on_clock(a, Step::of(from, a.window().to))
    }

    /// The periods of `step` a Window falls in by the Report clock. Each starts at 00:00 UTC of its first day, so ask for a moment as that clock reads it (`Analysis::clock`).
    pub fn on_clock(a: &Analysis<'_>, step: Step) -> Periods {
        Periods::stepped(step, a.clock(first_of(a)), a.clock(a.window().to))
    }

    /// The periods of `step` from `from` to `to`.
    pub fn stepped(step: Step, from: i64, to: i64) -> Periods {
        let mut starts = Vec::new();
        let mut s = step.start(from.min(to));
        while s <= to {
            starts.push(s);
            s = step.next(s);
        }
        Periods { step, starts }
    }

    pub fn at(&self, t: i64) -> Option<usize> {
        self.starts.partition_point(|&s| s <= t).checked_sub(1)
    }

    fn end(&self, i: usize, to: i64) -> i64 {
        self.starts
            .get(i + 1)
            .map_or(to, |&next| (next - 1).min(to))
    }
}

pub(crate) fn first_of(a: &Analysis<'_>) -> i64 {
    let w = a.window();
    w.from
        .or_else(|| a.window_commits().next().map(|c| c.time))
        .unwrap_or(w.to)
        .min(w.to)
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LinesOverTime {
    pub step: String,
    pub counted: bool,
    pub before: i64,
    pub periods: Vec<LinesPeriod>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LinesPeriod {
    pub start: i64,
    pub commits: u32,
    pub added: u64,
    pub removed: u64,
    pub lines: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct QuarterPeople {
    pub quarter: String,
    pub start: i64,
    pub end: i64,
    pub commits: u32,
    pub people: u32,
    pub joined: u32,
    pub added: u64,
    pub removed: u64,
    pub lines: i64,
}

pub(crate) struct LineRule {
    skipped: Vec<bool>,
    options: commitscape_metrics::Options,
}

impl LineRule {
    pub(crate) fn of(a: &Analysis<'_>) -> LineRule {
        LineRule {
            skipped: skipped_files(a.index()),
            options: a.options(),
        }
    }

    pub(crate) fn lines(&self, index: &Index, c: &CommitMeta) -> Option<(u64, u64)> {
        if c.is_merge() || self.options.is_bulk(c) || c.flags.contains(CommitFlags::BLAME_IGNORED) {
            return None;
        }
        let changes = index.changes_of(c);
        let mut out = changes.is_empty().then_some((0u64, 0u64));
        for change in changes {
            if self.skipped.get(change.file.idx()).copied().unwrap_or(true) {
                continue;
            }
            if let Some(d) = change.lines() {
                let sum = out.get_or_insert((0, 0));
                sum.0 += u64::from(d.added);
                sum.1 += u64::from(d.removed);
            }
        }
        out
    }
}

fn net(added: u64, removed: u64) -> i64 {
    added as i64 - removed as i64
}

/// The non-Merge commits of each period of the Window, its lines added and removed, and the lines there were at each period's end, from the Lines Changed counted for each person (Merge, Bulk and blame-ignored commits, generated and vendored files and lockfiles left out; Bots counted); `before` is the lines from the commits before the Window.
pub fn lines_over_time(a: &Analysis<'_>, counted: bool, periods: &Periods) -> LinesOverTime {
    let index = a.index();
    let window = a.window();
    let rule = LineRule::of(a);
    let mut out: Vec<LinesPeriod> = periods
        .starts
        .iter()
        .map(|&start| LinesPeriod {
            start,
            commits: 0,
            added: 0,
            removed: 0,
            lines: 0,
        })
        .collect();
    let mut before = 0i64;
    if counted {
        for c in a.history_commits().filter(|c| !c.is_merge()) {
            let (added, removed) = rule.lines(index, c).unwrap_or_default();
            let at = window
                .contains(c.time)
                .then(|| periods.at(a.clock(c.time)))
                .flatten();
            match at.and_then(|i| out.get_mut(i)) {
                Some(p) => {
                    p.commits += 1;
                    p.added += added;
                    p.removed += removed;
                }
                None => before += net(added, removed),
            }
        }
    }
    let mut running = before;
    for p in &mut out {
        running += net(p.added, p.removed);
        p.lines = running;
    }
    LinesOverTime {
        step: periods.step.word().to_string(),
        counted,
        before,
        periods: out,
    }
}

fn quarter_of(t: i64) -> i64 {
    Month::of(t).0.div_euclid(3)
}

/// Each calendar quarter from the first counted commit to the Window's end, whatever the Window's start: its commits (Merge Commits aside, Bots counted), the people who made them and those whose first commit fell in it (Bots left out), and its Lines Changed with the lines there were at its end.
pub fn quarters(a: &Analysis<'_>, counted: bool) -> Vec<QuarterPeople> {
    let index = a.index();
    let to = a.window().to;
    let rule = LineRule::of(a);
    let commits: Vec<&CommitMeta> = a.history_commits().filter(|c| !c.is_merge()).collect();
    let Some(first) = commits.first() else {
        return Vec::new();
    };
    let (from, last) = (quarter_of(first.time), quarter_of(to.max(first.time)));
    let mut seen: HashSet<AuthorId> = HashSet::new();
    let mut next = commits.iter().peekable();
    let mut lines = 0i64;
    let mut out = Vec::new();
    for q in from..=last {
        let start = Month(q * 3).start();
        let end = (Month((q + 1) * 3).start() - 1).min(to);
        let mut row = QuarterPeople {
            quarter: format!("{} Q{}", q.div_euclid(4), q.rem_euclid(4) + 1),
            start,
            end,
            commits: 0,
            people: 0,
            joined: 0,
            added: 0,
            removed: 0,
            lines: 0,
        };
        let mut people: HashSet<AuthorId> = HashSet::new();
        while let Some(c) = next.next_if(|c| c.time <= end) {
            row.commits += 1;
            if let Some(p) = a.person_of(c) {
                people.insert(p);
                if seen.insert(p) {
                    row.joined += 1;
                }
            }
            if counted {
                if let Some((added, removed)) = rule.lines(index, c) {
                    row.added += added;
                    row.removed += removed;
                }
            }
        }
        lines += net(row.added, row.removed);
        row.people = people.len() as u32;
        row.lines = lines;
        out.push(row);
    }
    out
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Spell {
    from: i64,
    last: i64,
}

impl Spell {
    fn quiet_at(self) -> i64 {
        self.last + ACTIVE_DAYS * DAY + 1
    }

    fn active_at(self, t: i64) -> bool {
        self.from <= t && Presence::at(Some(self.last), t) == Presence::Active
    }
}

pub struct Spells {
    of: HashMap<AuthorId, Vec<Spell>>,
}

impl Spells {
    /// Each person's stretches of being Active, from the non-Merge commits on the Mainline up to the Window's end that they authored or co-authored, Bots left out: a stretch ends when 180 days pass with no commit.
    pub fn of(a: &Analysis<'_>) -> Spells {
        let mut of: HashMap<AuthorId, Vec<Spell>> = HashMap::new();
        for c in a.history_commits().filter(|c| !c.is_merge()) {
            for p in a.person_of(c).into_iter().chain(a.index().co_authors_of(c)) {
                let spells = of.entry(p).or_default();
                match spells.last_mut() {
                    Some(s) if c.time < s.quiet_at() => s.last = s.last.max(c.time),
                    _ => spells.push(Spell {
                        from: c.time,
                        last: c.time,
                    }),
                }
            }
        }
        Spells { of }
    }

    pub fn first(&self, p: AuthorId) -> Option<i64> {
        self.of.get(&p)?.first().map(|s| s.from)
    }

    pub fn last(&self, p: AuthorId) -> Option<i64> {
        self.of.get(&p)?.last().map(|s| s.last)
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PeopleFlow {
    pub step: String,
    pub active_days: u32,
    pub months: Vec<FlowMonth>,
    pub named: Vec<PersonRef>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FlowMonth {
    pub start: i64,
    pub end: i64,
    pub active: u32,
    pub joined: Vec<u32>,
    pub returned: Vec<u32>,
    pub went_quiet: Vec<u32>,
}

/// Each month of the Window: who made their first commit, who came back after 180 days or more without one, who went quiet (180 days passed since their last commit), and how many were Active at its end; Bots left out. `named` holds everyone listed.
pub fn flow(a: &Analysis<'_>, cx: &Context<'_>, spells: &Spells) -> PeopleFlow {
    let window = a.window();
    let periods = Periods::stepped(Step::Month, first_of(a), window.to);
    let mut months: Vec<FlowMonth> = periods
        .starts
        .iter()
        .enumerate()
        .map(|(i, &start)| FlowMonth {
            start,
            end: periods.end(i, window.to),
            active: 0,
            joined: Vec::new(),
            returned: Vec::new(),
            went_quiet: Vec::new(),
        })
        .collect();
    let mut named: HashSet<AuthorId> = HashSet::new();
    let mut people: Vec<(&AuthorId, &Vec<Spell>)> = spells.of.iter().collect();
    people.sort_by_key(|(p, _)| **p);
    let slot = |t: i64| window.contains(t).then(|| periods.at(t)).flatten();
    for (&p, list) in people {
        for (n, s) in list.iter().enumerate() {
            if let Some(m) = slot(s.from).and_then(|i| months.get_mut(i)) {
                if n == 0 {
                    m.joined.push(p.0);
                } else {
                    m.returned.push(p.0);
                }
                named.insert(p);
            }
            if let Some(m) = slot(s.quiet_at()).and_then(|i| months.get_mut(i)) {
                m.went_quiet.push(p.0);
                named.insert(p);
            }
            for m in &mut months {
                if s.active_at(m.end) {
                    m.active += 1;
                }
            }
        }
    }
    let mut named: Vec<AuthorId> = named.into_iter().collect();
    named.sort();
    PeopleFlow {
        step: Step::Month.word().to_string(),
        active_days: ACTIVE_DAYS as u32,
        months,
        named: named.into_iter().map(|p| cx.person(a.index(), p)).collect(),
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Tenure {
    pub people: u32,
    pub median_days: u32,
    pub buckets: Vec<TenureBucket>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct TenureBucket {
    pub from_days: u32,
    pub to_days: Option<u32>,
    pub people: u32,
    pub active: u32,
}

/// How long the people of the Window have stayed: the days from each one's first commit to their last, up to the Window's end, in buckets, with how many of each are still Active.
pub fn tenure(a: &Analysis<'_>, contributors: &[Contributor], spells: &Spells) -> Tenure {
    let to = a.window().to;
    let mut buckets: Vec<TenureBucket> = TENURE_DAYS
        .iter()
        .enumerate()
        .map(|(i, &from_days)| TenureBucket {
            from_days,
            to_days: TENURE_DAYS.get(i + 1).copied(),
            people: 0,
            active: 0,
        })
        .collect();
    let mut days: Vec<u32> = Vec::with_capacity(contributors.len());
    for c in contributors {
        let (Some(first), Some(last)) = (spells.first(c.author), spells.last(c.author)) else {
            continue;
        };
        let d = ((last - first).max(0) / DAY) as u32;
        days.push(d);
        let at = TENURE_DAYS.partition_point(|&b| b <= d).saturating_sub(1);
        if let Some(b) = buckets.get_mut(at) {
            b.people += 1;
            if Presence::at(Some(last), to) == Presence::Active {
                b.active += 1;
            }
        }
    }
    days.sort_unstable();
    Tenure {
        people: days.len() as u32,
        median_days: days.get(days.len() / 2).copied().unwrap_or(0),
        buckets,
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct BusFactorSet {
    pub line: f64,
    pub commits: u32,
    pub held: u32,
    pub people: Vec<PersonCommits>,
}

/// The fewest people who together made more than 80% of the Window's commits (Merge Commits and Bots aside), most commits first, each counting only the commits they authored.
pub fn bus_factor_set(
    a: &Analysis<'_>,
    cx: &Context<'_>,
    contributors: &[Contributor],
) -> BusFactorSet {
    let commits = a.activity().0;
    let mut authored: Vec<(u32, AuthorId)> = contributors
        .iter()
        .map(|c| (c.commits - c.co_authored, c.author))
        .filter(|&(n, _)| n > 0)
        .collect();
    authored.sort_by(|x, y| y.0.cmp(&x.0).then(x.1.cmp(&y.1)));
    let mut held = 0u32;
    let mut people = Vec::new();
    for (n, author) in authored {
        if f64::from(held) > BUS_FACTOR_LINE * f64::from(commits) {
            break;
        }
        held += n;
        people.push(PersonCommits {
            person: cx.person(a.index(), author),
            commits: n,
        });
    }
    BusFactorSet {
        line: BUS_FACTOR_LINE,
        commits,
        held,
        people,
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FirstTimer {
    pub person: PersonRef,
    pub first: i64,
    pub commits: u32,
}

/// The people whose first commit on the Mainline falls in the Window, newest first, with their commits in it; none for a Window over the whole history.
pub fn first_timers(
    a: &Analysis<'_>,
    cx: &Context<'_>,
    contributors: &[Contributor],
    spells: &Spells,
) -> Vec<FirstTimer> {
    let window = a.window();
    if window.from.is_none() {
        return Vec::new();
    }
    let mut out: Vec<FirstTimer> = contributors
        .iter()
        .filter_map(|c| {
            let first = spells.first(c.author)?;
            window.contains(first).then(|| FirstTimer {
                person: cx.person(a.index(), c.author),
                first,
                commits: c.commits,
            })
        })
        .collect();
    out.sort_by(|x, y| y.first.cmp(&x.first).then(x.person.id.cmp(&y.person.id)));
    out
}

/// Each person's Bulk Commits in the Window (non-Merge commits touching more files than the limit), Bots left out.
pub fn bulk_by_person(a: &Analysis<'_>) -> HashMap<AuthorId, u32> {
    let options = a.options();
    let mut out: HashMap<AuthorId, u32> = HashMap::new();
    for c in a
        .window_commits()
        .filter(|c| !c.is_merge() && options.is_bulk(c))
    {
        if let Some(p) = a.person_of(c) {
            *out.entry(p).or_default() += 1;
        }
    }
    out
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ActivityOverTime {
    pub step: String,
    pub kinds: Vec<String>,
    pub scopes: Vec<String>,
    pub periods: Vec<ActivityPeriod>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ActivityPeriod {
    pub start: i64,
    pub commits: u32,
    pub bots: u32,
    pub kinds: Vec<u32>,
    pub scopes: Vec<u32>,
    pub other_scopes: u32,
    pub bulk: u32,
    pub median_files: u32,
    pub p90_files: u32,
    pub max_files: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CommitSizes {
    pub commits: u32,
    pub max_changeset_size: u32,
    pub bulk: u32,
    pub median: u32,
    pub p90: u32,
    pub p99: u32,
    pub max: u32,
    pub buckets: Vec<SizeRange>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct SizeRange {
    pub from: u32,
    pub to: Option<u32>,
    pub commits: u32,
}

pub(crate) fn rank(sorted: &[u32], p: f64) -> u32 {
    let at = (p * sorted.len() as f64).ceil() as usize;
    sorted.get(at.saturating_sub(1)).copied().unwrap_or(0)
}

/// How many files each non-Merge commit of the Window changed, Bots counted: in size ranges, with the median, 90th and 99th percentile and the largest, and how many are Bulk Commits.
pub fn sizes(a: &Analysis<'_>) -> CommitSizes {
    let options = a.options();
    let mut files: Vec<u32> = a
        .window_commits()
        .filter(|c| !c.is_merge())
        .map(|c| c.changes_len)
        .collect();
    files.sort_unstable();
    let bulk = a
        .window_commits()
        .filter(|c| !c.is_merge() && options.is_bulk(c))
        .count() as u32;
    let mut from = 0u32;
    let buckets = SIZE_BOUNDS
        .iter()
        .map(|&to| {
            let lo = files.partition_point(|&s| s < from);
            let hi = files.partition_point(|&s| s <= to);
            let out = SizeRange {
                from,
                to: (to != u32::MAX).then_some(to),
                commits: hi.saturating_sub(lo) as u32,
            };
            from = to.saturating_add(1);
            out
        })
        .collect();
    CommitSizes {
        commits: files.len() as u32,
        max_changeset_size: options.max_changeset_size,
        bulk,
        median: rank(&files, 0.5),
        p90: rank(&files, 0.9),
        p99: rank(&files, 0.99),
        max: files.last().copied().unwrap_or(0),
        buckets,
    }
}

struct Roles<'i> {
    index: &'i Index,
    of: Vec<Option<Role>>,
}

impl Roles<'_> {
    fn role(&mut self, file: FileId) -> Role {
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

/// The Window's non-Merge commits in each period (weeks up to 400 days, months beyond): how many, how many by Bots, how many of each kind of work and of the eight scopes used most (the rest of the scoped ones together), how many were Bulk Commits, and the median, 90th percentile and largest number of files they changed.
pub fn activity_over_time(
    a: &Analysis<'_>,
    periods: &Periods,
    scopes: &[ScopeCount],
) -> ActivityOverTime {
    let index = a.index();
    let options = a.options();
    let top: Vec<String> = scopes
        .iter()
        .take(SCOPES_OVER_TIME)
        .map(|s| s.scope.clone())
        .collect();
    let mut roles = Roles {
        index,
        of: vec![None; index.paths.len()],
    };
    let mut out: Vec<ActivityPeriod> = periods
        .starts
        .iter()
        .map(|&start| ActivityPeriod {
            start,
            commits: 0,
            bots: 0,
            kinds: vec![0; Work::EVERY.len()],
            scopes: vec![0; top.len()],
            other_scopes: 0,
            bulk: 0,
            median_files: 0,
            p90_files: 0,
            max_files: 0,
        })
        .collect();
    let mut files: Vec<Vec<u32>> = vec![Vec::new(); out.len()];
    for c in a.window_commits().filter(|c| !c.is_merge()) {
        let Some(i) = periods.at(a.clock(c.time)) else {
            continue;
        };
        let (Some(p), Some(f)) = (out.get_mut(i), files.get_mut(i)) else {
            continue;
        };
        p.commits += 1;
        if index
            .author_of(c)
            .is_some_and(|who| index.authors.is_bot(who))
        {
            p.bots += 1;
        }
        if options.is_bulk(c) {
            p.bulk += 1;
        }
        f.push(c.changes_len);
        let mut here = index.changes_of(c).iter().map(|ch| roles.role(ch.file));
        let w = Work::of(&mut here, c.kind);
        if let Some(n) = Work::EVERY
            .iter()
            .position(|&x| x == w)
            .and_then(|k| p.kinds.get_mut(k))
        {
            *n += 1;
        }
        if let Some(scope) = commitscape_core::scope_of(index.subject_of(c)) {
            match top
                .iter()
                .position(|s| *s == scope)
                .and_then(|k| p.scopes.get_mut(k))
            {
                Some(n) => *n += 1,
                None => p.other_scopes += 1,
            }
        }
    }
    for (p, f) in out.iter_mut().zip(&mut files) {
        f.sort_unstable();
        p.median_files = rank(f, 0.5);
        p.p90_files = rank(f, 0.9);
        p.max_files = f.last().copied().unwrap_or(0);
    }
    ActivityOverTime {
        step: periods.step.word().to_string(),
        kinds: Work::EVERY.iter().map(|w| w.label().to_string()).collect(),
        scopes: top,
        periods: out,
    }
}
