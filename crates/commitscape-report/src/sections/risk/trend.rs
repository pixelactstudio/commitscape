use std::collections::{HashMap, HashSet};

use commitscape_core::{AuthorId, FileId, Month};
use commitscape_metrics::{Analysis, Mainline, Window};
use serde::Serialize;

use super::{rounded, COUPLED_MODERATE, ISLAND_COMMITS};
use crate::presence::{Presence, ACTIVE_DAYS};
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

/// How the most coupled pairs of files of the last year coupled over time: each pair's degree at every quarter over the four quarters up to it (the commits that changed both over those that changed either, from the commits people made, Merge and Bulk Commits aside), None while either file had fewer than `coupling_support` of those commits, as file coupling asks; and whether it grew, shrank or held against the year before.
fn pair_trends(input: &Input<'_>, from: i64, to: i64) -> Vec<PairTrend> {
    let index = input.index;
    let year = Analysis::on(
        index,
        input.mainline,
        Window::last(YEAR_DAYS as u32, input.anchor),
        input.options,
    );
    let coupling = year.coupling_by_people();
    let tracked: Vec<(FileId, FileId)> = coupling
        .pairs
        .iter()
        .filter(|p| p.jaccard >= COUPLED_MODERATE)
        .take(PAIRS_TRACKED)
        .map(|p| (p.first, p.second))
        .collect();
    if tracked.is_empty() || to < from {
        return Vec::new();
    }
    let mut files: Vec<FileId> = tracked.iter().flat_map(|&(x, y)| [x, y]).collect();
    files.sort_unstable();
    files.dedup();
    let slot = |f: FileId| files.binary_search(&f).ok();
    let quarters = (to - from + 1) as usize;
    let mut churn = vec![vec![0u32; files.len()]; quarters];
    let mut both = vec![vec![0u32; tracked.len()]; quarters];
    let whole = Analysis::on(
        index,
        input.mainline,
        Window::all(input.anchor),
        input.options,
    );
    let options = input.options;
    let mut hit = vec![false; files.len()];
    for c in whole.history_commits() {
        if c.is_merge() || options.is_bulk(c) || whole.person_of(c).is_none() {
            continue;
        }
        let Some(q) = usize::try_from(quarter_of(c.time) - from)
            .ok()
            .filter(|&q| q < quarters)
        else {
            continue;
        };
        hit.iter_mut().for_each(|h| *h = false);
        for ch in index.changes_of(c) {
            if let Some(h) = slot(ch.file).and_then(|i| hit.get_mut(i)) {
                *h = true;
            }
        }
        for (i, &h) in hit.iter().enumerate() {
            if let (true, Some(n)) = (h, churn.get_mut(q).and_then(|r| r.get_mut(i))) {
                *n += 1;
            }
        }
        for (i, &(x, y)) in tracked.iter().enumerate() {
            let on = |f: FileId| slot(f).and_then(|s| hit.get(s)).copied().unwrap_or(false);
            if let (true, Some(n)) = (on(x) && on(y), both.get_mut(q).and_then(|r| r.get_mut(i))) {
                *n += 1;
            }
        }
    }
    let support = options.coupling_support.max(1);
    let path =
        |f: FileId| String::from_utf8_lossy(index.paths.path(f).unwrap_or_default()).into_owned();
    tracked
        .iter()
        .enumerate()
        .map(|(i, &(x, y))| {
            let (sx, sy) = (slot(x).unwrap_or(0), slot(y).unwrap_or(0));
            let degrees: Vec<Option<f64>> = (0..quarters)
                .map(|q| {
                    let span = q.saturating_sub(3)..=q;
                    let sum = |f: &dyn Fn(usize) -> u32| span.clone().map(f).sum::<u32>();
                    let cx = sum(&|j| churn.get(j).and_then(|r| r.get(sx)).copied().unwrap_or(0));
                    let cy = sum(&|j| churn.get(j).and_then(|r| r.get(sy)).copied().unwrap_or(0));
                    let b = sum(&|j| both.get(j).and_then(|r| r.get(i)).copied().unwrap_or(0));
                    (cx >= support && cy >= support)
                        .then(|| rounded(f64::from(b) / f64::from((cx + cy - b).max(1))))
                })
                .collect();
            let now = degrees.last().copied().flatten();
            let year_before = quarters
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

fn islands_at(a: &Analysis<'_>, last: &HashMap<AuthorId, i64>, end: i64) -> u32 {
    a.ownership()
        .held_alone()
        .iter()
        .filter(|d| d.commits >= ISLAND_COMMITS)
        .filter(|d| {
            d.owners.first().is_some_and(|h| {
                Presence::at(last.get(&h.author).copied(), end) == Presence::Active
            })
        })
        .count() as u32
}

impl RiskTrend {
    /// The Risk map over time, one point per calendar quarter from the Mainline's first commit to the anchor: its commits (Merge Commits aside) and the people who made them, the Bus Factor of the year up to the quarter's end, the people Active at its end, those whose first commit fell in it, those who stopped being Active in it, and the Knowledge Islands of the year up to its end.
    pub fn of(input: &Input<'_>) -> RiskTrend {
        let index = input.index;
        let on = Mainline::of(input.mainline);
        let end_at = index.commits.partition_point(|c| c.time <= input.anchor);
        let counted: Vec<usize> = (0..end_at)
            .filter(|&n| on.holds(n))
            .filter(|&n| index.commits.get(n).is_some_and(|c| !c.is_merge()))
            .collect();
        let basis = TrendBasis {
            step: "quarter".to_string(),
            year_days: YEAR_DAYS as u32,
            active_days: ACTIVE_DAYS as u32,
            island_commits: ISLAND_COMMITS,
            mainline: on.known(),
        };
        let Some(first) = counted.first().and_then(|&n| index.commits.get(n)) else {
            return RiskTrend {
                points: Vec::new(),
                basis,
                pairs: Vec::new(),
            };
        };
        let (from, to) = (
            quarter_of(first.time),
            quarter_of(input.anchor.max(first.time)),
        );
        let person = |n: usize| {
            let c = index.commits.get(n)?;
            index.author_of(c).filter(|&p| !index.authors.is_bot(p))
        };
        let mut last: HashMap<AuthorId, i64> = HashMap::new();
        let mut next = counted.iter().peekable();
        let mut points = Vec::new();
        for q in from..=to {
            let start = quarter_start(q);
            let end = (quarter_start(q + 1) - 1).min(input.anchor);
            let mut commits = 0u32;
            let mut people: HashSet<AuthorId> = HashSet::new();
            let mut joined = 0u32;
            while let Some(&&n) = next.peek() {
                let Some(c) = index.commits.get(n) else {
                    next.next();
                    continue;
                };
                if c.time > end {
                    break;
                }
                next.next();
                commits += 1;
                if let Some(p) = person(n) {
                    people.insert(p);
                    if last.insert(p, c.time).is_none() {
                        joined += 1;
                    }
                }
            }
            let before = start - 1;
            let went_quiet = last
                .values()
                .filter(|&&t| {
                    Presence::at(Some(t), before) == Presence::Active
                        && Presence::at(Some(t), end) != Presence::Active
                })
                .count() as u32;
            let active = last
                .values()
                .filter(|&&t| Presence::at(Some(t), end) == Presence::Active)
                .count() as u32;
            let year = Analysis::on(
                index,
                input.mainline,
                Window::last(YEAR_DAYS as u32, end),
                input.options,
            );
            points.push(TrendPoint {
                quarter: format!("{} Q{}", q.div_euclid(4), q.rem_euclid(4) + 1),
                start,
                end,
                commits,
                people: people.len() as u32,
                bus_factor: year.health(&[], None).bus_factor,
                active,
                joined,
                went_quiet,
                islands: islands_at(&year, &last, end),
            });
        }
        RiskTrend {
            points,
            basis,
            pairs: pair_trends(input, from, to),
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
