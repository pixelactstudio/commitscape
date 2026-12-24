use std::ops::Range;

use commitscape_core::{FileId, Month};
use commitscape_metrics::facts::{each_once, Track, NONE};
use commitscape_metrics::{Analysis, Mainline, Window};
use rayon::prelude::*;
use serde::Serialize;

use super::{rounded, COUPLED_MODERATE, ISLAND_COMMITS};
use crate::presence::{ACTIVE_DAYS, DAY};
use crate::sections::Input;

pub const TREND_PATH: &str = "/api/risk/trend";

pub const YEAR_DAYS: i64 = 365;

pub const PAIRS_TRACKED: usize = 10;

pub const PAIR_CHANGE: f64 = 0.1;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RiskTrend {
    pub points: Vec<TrendPoint>,
    pub basis: TrendBasis,
    pub pairs: Vec<PairTrend>,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum PairDirection {
    Growing,
    Shrinking,
    Steady,
    New,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PairTrend {
    pub first: String,
    pub second: String,
    pub degrees: Vec<Option<f64>>,
    pub now: Option<f64>,
    pub year_before: Option<f64>,
    pub direction: PairDirection,
}

fn quarter_of(t: i64) -> i64 {
    Month::of(t).0.div_euclid(3)
}

/// How many of some positions, given in order, fall in each of some spans that follow one another.
fn in_each(positions: &[u32], spans: &[Range<usize>]) -> Vec<u32> {
    let before = |end: usize| positions.partition_point(|&p| (p as usize) < end);
    spans
        .iter()
        .map(|s| (before(s.end) - before(s.start)) as u32)
        .collect()
}

/// The numbers two ordered lists share, in order.
fn shared(x: &[u32], y: &[u32]) -> Vec<u32> {
    let (few, many) = if x.len() < y.len() { (x, y) } else { (y, x) };
    few.iter()
        .copied()
        .filter(|n| many.binary_search(n).is_ok())
        .collect()
}

/// How the most coupled pairs of files of the last year coupled over time: each pair's degree at every quarter over the four quarters up to it (the commits that changed both over those that changed either, from the commits people made, Merge and Bulk Commits aside), None while either file had fewer than `coupling_support` of those commits, as file coupling asks; and whether it grew, shrank or held against the year before.
fn pair_trends(whole: &Analysis<'_>, quarters: &[Range<usize>]) -> Vec<PairTrend> {
    let (index, track) = (whole.index(), whole.track());
    let year = whole.over(Window::last(YEAR_DAYS as u32, whole.window().to));
    let tracked: Vec<(FileId, FileId)> = year
        .coupling_by_people()
        .pairs
        .iter()
        .filter(|p| p.jaccard >= COUPLED_MODERATE)
        .take(PAIRS_TRACKED)
        .map(|p| (p.first, p.second))
        .collect();
    let touched = |f: FileId| -> Vec<u32> {
        let theirs = |&p: &u32| {
            let who = track.who.get(p as usize).copied();
            track.is_counted(p as usize) && who.and_then(Track::person).is_some()
        };
        each_once(whole.by_file().within(f.idx(), whole.span()))
            .filter(theirs)
            .collect()
    };
    let support = whole.options().coupling_support.max(1);
    let path =
        |f: FileId| String::from_utf8_lossy(index.paths.path(f).unwrap_or_default()).into_owned();
    tracked
        .iter()
        .map(|&(x, y)| {
            let (of_x, of_y) = (touched(x), touched(y));
            let both = in_each(&shared(&of_x, &of_y), quarters);
            let (of_x, of_y) = (in_each(&of_x, quarters), in_each(&of_y, quarters));
            let degrees: Vec<Option<f64>> = (0..quarters.len())
                .map(|q| {
                    let sum = |of: &[u32]| -> u32 {
                        let year = of.get(q.saturating_sub(3)..=q);
                        year.unwrap_or_default().iter().sum()
                    };
                    let (cx, cy, b) = (sum(&of_x), sum(&of_y), sum(&both));
                    (cx >= support && cy >= support)
                        .then(|| rounded(f64::from(b) / f64::from((cx + cy - b).max(1))))
                })
                .collect();
            let now = degrees.last().copied().flatten();
            let year_before = quarters
                .len()
                .checked_sub(5)
                .and_then(|at| degrees.get(at))
                .copied()
                .flatten();
            let direction = match (now, year_before) {
                (Some(n), Some(b)) if n - b >= PAIR_CHANGE => PairDirection::Growing,
                (Some(n), Some(b)) if b - n >= PAIR_CHANGE => PairDirection::Shrinking,
                (Some(_), None) => PairDirection::New,
                _ => PairDirection::Steady,
            };
            PairTrend {
                first: path(x),
                second: path(y),
                degrees,
                now,
                year_before,
                direction,
            }
        })
        .collect()
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct TrendBasis {
    pub step: String,
    pub year_days: u32,
    pub active_days: u32,
    pub island_commits: u32,
    pub mainline: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct TrendPoint {
    pub quarter: String,
    pub start: i64,
    pub end: i64,
    pub commits: u32,
    pub people: u32,
    pub bus_factor: Option<u32>,
    pub active: u32,
    pub joined: u32,
    pub went_quiet: u32,
    pub islands: u32,
}

fn quarter_start(q: i64) -> i64 {
    Month(q * 3).start()
}

/// Each commit by a person as where it is in their own: the position of their next one (`NONE` for their last), and whether it is their first.
struct Chain {
    next: Vec<u32>,
    first: Vec<bool>,
}

impl Chain {
    fn of(a: &Analysis<'_>, until: usize) -> Chain {
        let makers = a.track().who.get(..until).unwrap_or_default();
        let mut next = vec![NONE; until];
        let mut first = vec![false; until];
        let mut last = vec![NONE; a.index().authors.len()];
        for (p, &who) in (0u32..).zip(makers) {
            let Some(slot) = Track::person(who).and_then(|id| last.get_mut(id.idx())) else {
                continue;
            };
            let before = std::mem::replace(slot, p);
            if let Some(n) = next.get_mut(before as usize) {
                *n = p;
            } else if let Some(f) = first.get_mut(p as usize) {
                *f = true;
            }
        }
        Chain { next, first }
    }

    /// The people whose last commit before `end` is in a span.
    fn last_in(&self, makers: &[u32], span: Range<usize>, end: usize) -> u32 {
        let next = self.next.get(span.clone()).unwrap_or_default();
        let makers = makers.get(span).unwrap_or_default();
        let theirs = next.iter().zip(makers);
        theirs
            .filter(|&(&n, &who)| n as usize >= end && Track::person(who).is_some())
            .count() as u32
    }

    fn first_in(&self, span: Range<usize>) -> u32 {
        let first = self.first.get(span).unwrap_or_default();
        first.iter().filter(|&&f| f).count() as u32
    }
}

/// One quarter as it is told, and where its commits are.
struct Quarter {
    n: i64,
    start: i64,
    end: i64,
    span: Range<usize>,
}

impl Quarter {
    fn point(&self, a: &Analysis<'_>, chain: &Chain) -> TrendPoint {
        let track = a.track();
        let from = |t: i64| track.time.partition_point(|&x| x < t);
        let makers = &track.who;
        let until = self.span.end;
        let active = from(self.end - ACTIVE_DAYS * DAY).min(until);
        let was_active = from(self.start - 1 - ACTIVE_DAYS * DAY).min(active);
        let year_ago = self.end - YEAR_DAYS * DAY;
        let islands = a
            .held_alone_in(&(from(year_ago).min(until)..until))
            .iter()
            .filter(|h| h.commits >= ISLAND_COMMITS)
            .filter(|h| {
                let theirs = a.by_author().within(h.person.idx(), &(active..until));
                !theirs.is_empty()
            })
            .count() as u32;
        TrendPoint {
            quarter: format!("{} Q{}", self.n.div_euclid(4), self.n.rem_euclid(4) + 1),
            start: self.start,
            end: self.end,
            commits: self.span.len() as u32,
            people: chain.last_in(makers, self.span.clone(), until),
            bus_factor: a.bus_factor_in(from(year_ago + 1).min(until)..until),
            active: chain.last_in(makers, active..until, until),
            joined: chain.first_in(self.span.clone()),
            went_quiet: chain.last_in(makers, was_active..active, until),
            islands,
        }
    }
}

impl RiskTrend {
    /// The Risk map over time, one point per calendar quarter from the Mainline's first commit to the anchor: its commits (Merge Commits aside) and the people who made them, the Bus Factor of the year up to the quarter's end, the people Active at its end, those whose first commit fell in it, those who stopped being Active in it, and the Knowledge Islands of the year up to its end.
    pub fn of(input: &Input<'_>) -> RiskTrend {
        let basis = TrendBasis {
            step: "quarter".to_string(),
            year_days: YEAR_DAYS as u32,
            active_days: ACTIVE_DAYS as u32,
            island_commits: ISLAND_COMMITS,
            mainline: Mainline::of(input.mainline).known(),
        };
        let whole = Analysis::on(
            input.index,
            input.mainline,
            Window::all(input.anchor),
            input.options,
        );
        let track = whole.track();
        let until = whole.span().end;
        let Some(&first) = track.time.first().filter(|_| until > 0) else {
            return RiskTrend {
                points: Vec::new(),
                basis,
                pairs: Vec::new(),
            };
        };
        let mut from = 0;
        let quarters: Vec<Quarter> = (quarter_of(first)..=quarter_of(input.anchor.max(first)))
            .map(|n| {
                let start = quarter_start(n);
                let end = (quarter_start(n + 1) - 1).min(input.anchor);
                let to = track.time.partition_point(|&t| t <= end).min(until);
                let span = from..to;
                from = to;
                Quarter {
                    n,
                    start,
                    end,
                    span,
                }
            })
            .collect();
        let chain = Chain::of(&whole, until);
        whole.by_node();
        let points = quarters
            .par_iter()
            .map(|q| q.point(&whole, &chain))
            .collect();
        let spans: Vec<Range<usize>> = quarters.into_iter().map(|q| q.span).collect();
        RiskTrend {
            points,
            basis,
            pairs: pair_trends(&whole, &spans),
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use super::*;
    use crate::sections::scripted::{self, Script, ANCHOR, ANN, BOB, CAT, DAY};

    #[test]
    fn each_quarter_says_its_commits_who_joined_who_went_quiet_and_its_bus_factor() {
        let index = Script::new()
            .commits(12, 700, ANN, &["src/a.rs"])
            .commits(3, 400, BOB, &["src/b.rs"])
            .commits(2, 10, CAT, &["src/c.rs"])
            .index();
        let input = scripted::input(&index, &[]);
        let trend = RiskTrend::of(&input);
        let points = &trend.points;
        assert_eq!(trend.basis.step, "quarter");
        let commits: u32 = points.iter().map(|p| p.commits).sum();
        assert_eq!(commits, 17);
        let joined: u32 = points.iter().map(|p| p.joined).sum();
        assert_eq!(joined, 3);
        assert_eq!(points[0].commits, 12);
        assert_eq!(points[0].joined, 1);
        assert_eq!(points[0].active, 1);
        assert_eq!(points[0].bus_factor, Some(1));
        assert_eq!(points[0].islands, 1);
        assert_eq!(points.last().map(|p| p.end), Some(ANCHOR));
        let cat = points
            .iter()
            .find(|p| p.start <= ANCHOR - 10 * DAY && ANCHOR - 10 * DAY <= p.end)
            .unwrap();
        assert_eq!((cat.commits, cat.joined, cat.active), (2, 1, 1));
        assert_eq!(cat.bus_factor, Some(1));
        let quiet: u32 = points.iter().map(|p| p.went_quiet).sum();
        assert_eq!(quiet, 2);
        for w in points.windows(2) {
            assert_eq!(w[1].start, w[0].end + 1);
        }
    }

    #[test]
    fn a_coupled_pair_says_how_its_degree_moved_quarter_by_quarter() {
        let index = Script::new()
            .commits(6, 500, ANN, &["src/a.rs", "src/b.rs"])
            .commits(6, 480, ANN, &["src/a.rs"])
            .commits(6, 470, BOB, &["src/b.rs"])
            .commits(8, 60, ANN, &["src/a.rs", "src/b.rs"])
            .index();
        let trend = RiskTrend::of(&scripted::input(&index, &[]));
        assert_eq!(trend.pairs.len(), 1);
        let p = &trend.pairs[0];
        assert_eq!(
            (p.first.as_str(), p.second.as_str()),
            ("src/a.rs", "src/b.rs")
        );
        assert_eq!(p.degrees.len(), trend.points.len());
        assert_eq!(p.now, Some(1.0));
        assert_eq!(p.year_before, Some(0.333));
        assert_eq!(p.direction, PairDirection::Growing);
        assert!(p.degrees.iter().any(Option::is_none));
    }

    #[test]
    fn no_commit_is_no_point() {
        let index = Script::new().index();
        let trend = RiskTrend::of(&scripted::input(&index, &[]));
        assert!(trend.points.is_empty());
    }
}
