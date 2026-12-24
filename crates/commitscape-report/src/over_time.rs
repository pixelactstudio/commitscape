use std::ops::Range;
use std::sync::Arc;

use commitscape_core::{AuthorId, Month};
use commitscape_metrics::facts::{quarter_of, Made, Seen, Track};
use commitscape_metrics::{Analysis, Contributor, Work};
use serde::Serialize;

use crate::api::{Context, PersonCommits, PersonRef};
use crate::counts::Counts;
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

    /// Where the Window's commits of each period are in the Track, for periods on the Report clock.
    pub(crate) fn spans(&self, a: &Analysis<'_>) -> Vec<Range<usize>> {
        let (times, span) = (&a.track().time, a.span());
        let shift = a.clock(0);
        let mut from = span.start;
        (1..=self.starts.len())
            .map(|next| {
                let rest = times.get(from..span.end).unwrap_or_default();
                let here = match self.starts.get(next) {
                    Some(&start) => rest.partition_point(|&t| t + shift < start),
                    None => rest.len(),
                };
                let out = from..from + here;
                from = out.end;
                out
            })
            .collect()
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

fn net(added: u64, removed: u64) -> i64 {
    added as i64 - removed as i64
}

/// The non-Merge commits of each period of the Window, its lines added and removed, and the lines there were at each period's end, from the Lines Changed counted for each person (Merge, Bulk and blame-ignored commits, generated and vendored files and lockfiles left out; Bots counted); `before` is the lines from the commits before the Window.
pub fn lines_over_time(a: &Analysis<'_>, counted: bool, periods: &Periods) -> LinesOverTime {
    let lines = |span: &Range<usize>| {
        if counted {
            a.shape().lines_in(span)
        } else {
            (0, 0)
        }
    };
    let (added, removed) = lines(&(0..a.span().start));
    let before = net(added, removed);
    let mut running = before;
    let rows = periods
        .starts
        .iter()
        .zip(periods.spans(a))
        .map(|(&start, here)| {
            let (added, removed) = lines(&here);
            running += net(added, removed);
            LinesPeriod {
                start,
                commits: if counted { here.len() as u32 } else { 0 },
                added,
                removed,
                lines: running,
            }
        })
        .collect();
    LinesOverTime {
        step: periods.step.word().to_string(),
        counted,
        before,
        periods: rows,
    }
}

/// The steps of a calendar the whole history has commits in, by number: where their commits are in the Track, how many people made them (Bots left out), and how many of those had made none before.
#[derive(Debug, Default)]
pub(crate) struct Steps {
    held: Vec<StepOf>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct StepOf {
    number: i64,
    pub span: Range<usize>,
    pub people: u32,
    pub joined: u32,
}

impl Steps {
    /// The steps of a calendar whose clock is `shift` seconds off UTC: `number` says which step holds a moment of that clock and `start` when a step starts on it.
    pub(crate) fn of(
        a: &Analysis<'_>,
        shift: i64,
        number: fn(i64) -> i64,
        start: fn(i64) -> i64,
    ) -> Steps {
        let track = a.track();
        let mut known = Seen::new(a.index().authors.len());
        let mut here = known.clone();
        let mut held = Vec::new();
        let mut from = 0;
        while let Some(&time) = track.time.get(from) {
            let number = number(time + shift);
            let end = start(number + 1) - shift;
            let rest = track.time.get(from..).unwrap_or_default();
            let span = from..from + rest.partition_point(|&t| t < end).max(1);
            from = span.end;
            here.clear();
            let (mut people, mut joined) = (0, 0);
            for &who in track.who.get(span.clone()).unwrap_or_default() {
                if let Some(p) = Track::person(who).filter(|p| here.add(p.0)) {
                    people += 1;
                    joined += u32::from(known.add(p.0));
                }
            }
            held.push(StepOf {
                number,
                span,
                people,
                joined,
            });
        }
        Steps { held }
    }

    /// One step as the commits up to the Window's end leave it.
    pub(crate) fn at(&self, a: &Analysis<'_>, number: i64) -> StepOf {
        let until = a.until().end;
        let found = self
            .held
            .binary_search_by_key(&number, |s| s.number)
            .ok()
            .and_then(|at| self.held.get(at))
            .filter(|s| s.span.start < until);
        let Some(step) = found else {
            return StepOf {
                number,
                span: until..until,
                people: 0,
                joined: 0,
            };
        };
        if step.span.end <= until {
            return step.clone();
        }
        let span = step.span.start..until;
        let track = a.track();
        let mut here = Seen::new(a.index().authors.len());
        let (mut people, mut joined) = (0, 0);
        for &who in track.who.get(span.clone()).unwrap_or_default() {
            if let Some(p) = Track::person(who).filter(|p| here.add(p.0)) {
                let first = a.by_author().of(p.idx()).first();
                people += 1;
                joined += u32::from(first.is_some_and(|&f| f as usize >= span.start));
            }
        }
        StepOf {
            number,
            span,
            people,
            joined,
        }
    }
}

struct Quarters(Steps);

/// Each calendar quarter from the first counted commit to the Window's end, whatever the Window's start: its commits (Merge Commits aside, Bots counted), the people who made them and those whose first commit fell in it (Bots left out), and its Lines Changed with the lines there were at its end.
pub fn quarters(a: &Analysis<'_>, counted: bool) -> Vec<QuarterPeople> {
    let to = a.window().to;
    let Some(&first) = a.track().time.first().filter(|&&t| t <= to) else {
        return Vec::new();
    };
    let kept = a
        .facts()
        .keep(|| Quarters(Steps::of(a, 0, quarter_of, |q| Month(q * 3).start())));
    let mut lines = 0i64;
    (quarter_of(first)..=quarter_of(to.max(first)))
        .map(|q| {
            let step = kept.0.at(a, q);
            let (added, removed) = if counted {
                a.shape().lines_in(&step.span)
            } else {
                (0, 0)
            };
            lines += net(added, removed);
            QuarterPeople {
                quarter: format!("{} Q{}", q.div_euclid(4), q.rem_euclid(4) + 1),
                start: Month(q * 3).start(),
                end: (Month((q + 1) * 3).start() - 1).min(to),
                commits: step.span.len() as u32,
                people: step.people,
                joined: step.joined,
                added,
                removed,
                lines,
            }
        })
        .collect()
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
}

struct Stretches {
    starts: Vec<u32>,
    all: Vec<Spell>,
}

impl Stretches {
    fn of(a: &Analysis<'_>) -> Stretches {
        let track = a.track();
        let people = a.index().authors.len();
        let mut open: Vec<Option<Spell>> = vec![None; people];
        let mut found: Vec<(u32, Spell)> = Vec::new();
        let mut made = |p: u32, time: i64| {
            let Some(slot) = open.get_mut(p as usize) else {
                return;
            };
            match slot.as_mut() {
                Some(s) if time < s.quiet_at() => s.last = s.last.max(time),
                _ => {
                    let fresh = Spell {
                        from: time,
                        last: time,
                    };
                    found.extend(slot.replace(fresh).map(|s| (p, s)));
                }
            }
        };
        let mut helped = track.co.iter().peekable();
        for (at, (&who, &time)) in (0u32..).zip(track.who.iter().zip(&track.time)) {
            if let Some(p) = Track::person(who) {
                made(p.0, time);
            }
            while let Some(&(_, p)) = helped.next_if(|c| c.0 == at) {
                made(p, time);
            }
        }
        found.extend((0u32..).zip(open).filter_map(|(p, s)| Some((p, s?))));
        found.sort_by_key(|&(p, _)| p);
        let starts = (0..=people as u32)
            .map(|p| found.partition_point(|&(q, _)| q < p) as u32)
            .collect();
        Stretches {
            starts,
            all: found.into_iter().map(|(_, s)| s).collect(),
        }
    }

    fn of_person(&self, p: AuthorId) -> &[Spell] {
        match (self.starts.get(p.idx()), self.starts.get(p.idx() + 1)) {
            (Some(&from), Some(&to)) => {
                self.all.get(from as usize..to as usize).unwrap_or_default()
            }
            _ => &[],
        }
    }
}

pub struct Spells {
    kept: Arc<Stretches>,
    made: Arc<Made>,
    to: i64,
}

impl Spells {
    /// Each person's stretches of being Active, from the non-Merge commits on the Mainline up to the Window's end that they authored or co-authored, Bots left out: a stretch ends when 180 days pass with no commit.
    pub fn of(a: &Analysis<'_>) -> Spells {
        Spells {
            kept: a.facts().keep(|| Stretches::of(a)),
            made: a.made_until(),
            to: a.window().to,
        }
    }

    fn list(&self, p: AuthorId) -> impl Iterator<Item = Spell> + '_ {
        let last = self.made.get(p).last;
        self.kept
            .of_person(p)
            .iter()
            .take_while(|s| s.from <= self.to)
            .map(move |s| Spell {
                from: s.from,
                last: s.last.min(last),
            })
    }

    pub fn first(&self, p: AuthorId) -> Option<i64> {
        self.list(p).next().map(|s| s.from)
    }

    pub fn last(&self, p: AuthorId) -> Option<i64> {
        self.list(p).last().map(|s| s.last)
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
    let ends: Vec<i64> = months.iter().map(|m| m.end).collect();
    let mut change = vec![0i32; months.len() + 1];
    let mut named: Vec<AuthorId> = Vec::new();
    let slot = |t: i64| window.contains(t).then(|| periods.at(t)).flatten();
    for p in (0..a.index().authors.len() as u32).map(AuthorId) {
        let mut listed = false;
        for (n, s) in spells.list(p).enumerate() {
            if let Some(m) = slot(s.from).and_then(|i| months.get_mut(i)) {
                if n == 0 {
                    m.joined.push(p.0);
                } else {
                    m.returned.push(p.0);
                }
                listed = true;
            }
            if let Some(m) = slot(s.quiet_at()).and_then(|i| months.get_mut(i)) {
                m.went_quiet.push(p.0);
                listed = true;
            }
            let from = ends.partition_point(|&end| end < s.from);
            let to = ends.partition_point(|&end| end < s.quiet_at());
            if from < to {
                for (at, by) in [(from, 1), (to, -1)] {
                    if let Some(n) = change.get_mut(at) {
                        *n += by;
                    }
                }
            }
        }
        if listed {
            named.push(p);
        }
    }
    let mut active = 0i32;
    for (m, by) in months.iter_mut().zip(change) {
        active += by;
        m.active = active.max(0) as u32;
    }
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

/// Each person's Bulk Commits in the Window (non-Merge commits touching more files than the limit) by AuthorId, Bots left out.
pub fn bulk_by_person(a: &Analysis<'_>) -> Vec<u32> {
    let (track, span) = (a.track(), a.span());
    let mut out = vec![0; a.index().authors.len()];
    let flags = track.flags.get(span.clone()).unwrap_or_default();
    let who = track.who.get(span.clone()).unwrap_or_default();
    for (&who, _) in who.iter().zip(flags).filter(|(_, f)| *f & Track::BULK != 0) {
        if let Some(n) = Track::person(who).and_then(|p| out.get_mut(p.idx())) {
            *n += 1;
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

fn ranges(counts: &Counts, bounds: &[u32]) -> Vec<SizeRange> {
    let mut from = 0u32;
    let mut before = 0u32;
    bounds
        .iter()
        .map(|&to| {
            let here = counts.up_to(to);
            let out = SizeRange {
                from,
                to: (to != u32::MAX).then_some(to),
                commits: here - before,
            };
            from = to.saturating_add(1);
            before = here;
            out
        })
        .collect()
}

/// What some commits' sizes say: how many there are, their median, 90th and 99th percentile and largest, and how many are in each range up to the bounds, with how many of the Window's commits are Bulk Commits.
pub(crate) fn sizes_of(a: &Analysis<'_>, counts: &Counts, bounds: &[u32]) -> CommitSizes {
    CommitSizes {
        commits: counts.len(),
        max_changeset_size: a.options().max_changeset_size,
        bulk: a.commits().bulk as u32,
        median: counts.rank(0.5),
        p90: counts.rank(0.9),
        p99: counts.rank(0.99),
        max: counts.max(),
        buckets: ranges(counts, bounds),
    }
}

/// How many files each non-Merge commit of the Window changed, Bots counted: in size ranges, with the median, 90th and 99th percentile and the largest, and how many are Bulk Commits.
pub fn sizes(a: &Analysis<'_>) -> CommitSizes {
    let files = a.track().size.get(a.span().clone()).unwrap_or_default();
    let counts = Counts::of(files.iter().copied());
    sizes_of(a, &counts, &SIZE_BOUNDS)
}

/// The Window's non-Merge commits of each kind of work, as places in `Work::EVERY`, in each of some spans of the Track.
pub(crate) fn work_in(a: &Analysis<'_>, spans: &[Range<usize>]) -> Vec<Vec<u32>> {
    let work = &a.shape().work;
    spans
        .iter()
        .map(|here| {
            let mut out = vec![0; Work::EVERY.len()];
            for &w in work.get(here.clone()).unwrap_or_default() {
                if let Some(n) = out.get_mut(usize::from(w)) {
                    *n += 1;
                }
            }
            out
        })
        .collect()
}

/// The Window's non-Merge commits in each period (weeks up to 400 days, months beyond): how many, how many by Bots, how many of each kind of work and of the eight scopes used most (the rest of the scoped ones together), how many were Bulk Commits, and the median, 90th percentile and largest number of files they changed. `scopes` are the Window's scopes by their numbers, those used most first.
pub fn activity_over_time(
    a: &Analysis<'_>,
    periods: &Periods,
    scopes: &[u32],
) -> ActivityOverTime {
    let (track, subjects) = (a.track(), a.subjects());
    let top: Vec<u32> = scopes.iter().copied().take(SCOPES_OVER_TIME).collect();
    let mut place = vec![top.len() as u8; subjects.scopes.len() + 1];
    for (n, &scope) in (0u8..).zip(&top) {
        if let Some(slot) = place.get_mut(scope as usize) {
            *slot = n;
        }
    }
    let spans = periods.spans(a);
    let kinds = work_in(a, &spans);
    let mut files = Counts::default();
    let rows = periods
        .starts
        .iter()
        .zip(spans.iter().zip(kinds))
        .map(|(&start, (here, kinds))| {
            let who = track.who.get(here.clone()).unwrap_or_default();
            let flags = track.flags.get(here.clone()).unwrap_or_default();
            let mut used = vec![0u32; top.len() + 1];
            for &scope in subjects.scope.get(here.clone()).unwrap_or_default() {
                let at = place.get(scope as usize).filter(|_| scope != 0);
                if let Some(n) = at.and_then(|&at| used.get_mut(usize::from(at))) {
                    *n += 1;
                }
            }
            files.clear();
            files.extend(track.size.get(here.clone()).unwrap_or_default());
            ActivityPeriod {
                start,
                commits: here.len() as u32,
                bots: who.iter().filter(|&&w| Track::is_bot(w)).count() as u32,
                kinds,
                other_scopes: used.pop().unwrap_or(0),
                scopes: used,
                bulk: flags.iter().filter(|&f| f & Track::BULK != 0).count() as u32,
                median_files: files.rank(0.5),
                p90_files: files.rank(0.9),
                max_files: files.max(),
            }
        })
        .collect();
    ActivityOverTime {
        step: periods.step.word().to_string(),
        kinds: Work::EVERY.iter().map(|w| w.label().to_string()).collect(),
        scopes: top
            .iter()
            .filter_map(|&n| subjects.scope_named(n))
            .map(str::to_string)
            .collect(),
        periods: rows,
    }
}
