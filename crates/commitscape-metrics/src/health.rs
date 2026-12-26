use std::ops::Range;

use commitscape_core::AuthorId;
use serde::Serialize;

use crate::analysis::Analysis;
use crate::facts::{Tally, Track};

const DAY: i64 = 86_400;
const RECENT_DAYS: i64 = 90;
const YEAR_DAYS: i64 = 365;
const MAINTAINER_COMMITS: u32 = 3;
const BUS_SHARE: f64 = 0.8;
pub const EVENT_SECONDS: i64 = 24 * 3600;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Health {
    pub maintainers: Vec<Maintainer>,
    pub bus_factor: Option<u32>,
    pub releases: Releases,
    pub answers: Option<Answers>,
    pub trend: Trend,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Maintainer {
    pub author: AuthorId,
    pub commits: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Releases {
    pub in_year: u32,
    pub typical_gap_days: Option<i64>,
    pub since_last_days: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Answers {
    pub asked: u32,
    pub answered: u32,
    pub typical_hours: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Trend {
    pub commits: u32,
    pub commits_before: u32,
    pub people: u32,
    pub people_before: u32,
}

/// Release times as release events, oldest first: a tag less than 24 hours after the one before it joins that tag's event, so patch tags pushed together count once. Each event is the time of its first tag.
pub fn release_events(times: &[i64]) -> Vec<i64> {
    let mut sorted = times.to_vec();
    sorted.sort_unstable();
    let mut events = Vec::new();
    let mut last: Option<i64> = None;
    for t in sorted {
        if last.is_none_or(|l| t - l >= EVENT_SECONDS) {
            events.push(t);
        }
        last = Some(t);
    }
    events
}

/// The median gap between release events in whole days; None with fewer than two events.
pub fn typical_gap_days(events: &[i64]) -> Option<i64> {
    let mut gaps: Vec<f64> = events
        .windows(2)
        .map(|w| match w {
            [a, b] => (b - a) as f64 / DAY as f64,
            _ => 0.0,
        })
        .collect();
    gaps.sort_by(f64::total_cmp);
    middle(&gaps).map(|g| g.round() as i64)
}

fn middle(sorted: &[f64]) -> Option<f64> {
    let n = sorted.len();
    match (sorted.get(n / 2), n % 2) {
        (Some(&m), 1) => Some(m),
        (Some(&m), _) => sorted.get(n / 2 - 1).map(|&l| (l + m) / 2.0),
        (None, _) => None,
    }
}

impl Analysis<'_> {
    pub fn health(
        &self,
        releases: &[(String, i64)],
        issues: Option<&[(i64, Option<i64>)]>,
    ) -> Health {
        let end = self.window().to;
        let recent = end - RECENT_DAYS * DAY;
        let before = end - 2 * RECENT_DAYS * DAY;
        let year = end - YEAR_DAYS * DAY;

        let until = self.until().end;
        let after = |time: i64| {
            let times = &self.track().time;
            times.partition_point(|&t| t <= time).min(until)
        };
        let lately = self.people_in(after(recent)..until);
        let earlier = self.people_in(after(before)..after(recent));
        let bus_factor = self.bus_factor_in(after(year)..until);

        let mut maintainers: Vec<Maintainer> = lately
            .iter()
            .filter(|o| o.commits >= MAINTAINER_COMMITS)
            .map(|o| Maintainer {
                author: o.author,
                commits: o.commits,
            })
            .collect();
        maintainers.sort_by(|a, b| b.commits.cmp(&a.commits).then(a.author.cmp(&b.author)));

        let mut times: Vec<i64> = releases
            .iter()
            .map(|(_, t)| *t)
            .filter(|&t| t <= end)
            .collect();
        times.sort_unstable();
        let last_year: Vec<i64> = release_events(&times)
            .into_iter()
            .filter(|&t| t > year)
            .collect();
        let releases = Releases {
            in_year: last_year.len() as u32,
            typical_gap_days: typical_gap_days(&last_year),
            since_last_days: times.last().map(|t| (end - t) / DAY),
        };

        let answers = issues.map(|issues| {
            let mut hours: Vec<f64> = issues
                .iter()
                .filter_map(|&(opened, answered)| answered.map(|a| (a - opened) as f64 / 3600.0))
                .collect();
            hours.sort_by(f64::total_cmp);
            Answers {
                asked: issues.len() as u32,
                answered: hours.len() as u32,
                typical_hours: middle(&hours).map(|h| (h * 10.0).round() / 10.0),
            }
        });

        Health {
            maintainers,
            bus_factor,
            releases,
            answers,
            trend: Trend {
                commits: (until - after(recent)) as u32,
                commits_before: (after(recent) - after(before)) as u32,
                people: lately.people() as u32,
                people_before: earlier.people() as u32,
            },
        }
    }

    /// The Bus Factor of a span of commits: how few people made more than 80% of those people made; None when they made none.
    pub fn bus_factor_in(&self, span: Range<usize>) -> Option<u32> {
        let made = self.people_in(span);
        let mut shares: Vec<u32> = made.iter().map(|o| o.commits).collect();
        shares.sort_unstable_by(|a, b| b.cmp(a));
        let total = f64::from(made.total());
        let mut held = 0u32;
        shares
            .iter()
            .position(|n| {
                held += n;
                f64::from(held) > BUS_SHARE * total
            })
            .map(|n| n as u32 + 1)
    }

    fn people_in(&self, span: Range<usize>) -> Tally {
        let mut out = Tally::new(self.index().authors.len());
        for &who in self.track().who.get(span).unwrap_or_default() {
            if let Some(person) = Track::person(who) {
                out.add(person);
            }
        }
        out
    }
}
