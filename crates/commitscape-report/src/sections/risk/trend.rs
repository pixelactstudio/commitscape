use std::collections::{HashMap, HashSet};

use commitscape_core::{AuthorId, Month};
use commitscape_metrics::{Analysis, Mainline, Window};
use serde::Serialize;

use super::ISLAND_COMMITS;
use crate::presence::{Presence, ACTIVE_DAYS};
use crate::sections::Input;

pub const TREND_PATH: &str = "/api/risk/trend";

pub const YEAR_DAYS: i64 = 365;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RiskTrend {
    pub points: Vec<TrendPoint>,
    pub basis: TrendBasis,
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
            };
        };
        let quarter_of = |t: i64| Month::of(t).0.div_euclid(3);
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
        RiskTrend { points, basis }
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
    fn no_commit_is_no_point() {
        let index = Script::new().index();
        let trend = RiskTrend::of(&scripted::input(&index, &[]));
        assert!(trend.points.is_empty());
    }
}
