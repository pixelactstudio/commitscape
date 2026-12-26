use commitscape_core::Month;
use commitscape_metrics::facts::{Tally, Track};
use commitscape_metrics::spread::beside;
use commitscape_metrics::{Analysis, Window};
use serde::Serialize;

use super::risk::{summary, Code, MainOwners};
use super::Input;
use crate::api;
use crate::presence::Lasts;

pub const PATH: &str = "/api/vitals";

pub const QUIET_DAYS: i64 = 365;

pub const OLD_DAYS: i64 = 365;

pub const MONTHS: i64 = 24;

pub const CONCENTRATION_BUSIEST: u32 = 20;

const DAY: i64 = 86_400;

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum VitalsStatus {
    Active,
    Quiet,
    Abandoned,
    Archived,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Vitals {
    pub anchor: i64,
    pub status: VitalsStatus,
    pub last_commit: Option<i64>,
    pub maintainers: Vec<api::PersonCommits>,
    pub bus_factor: Option<u32>,
    pub releases: ReleaseRhythm,
    pub trend: ActivityTrend,
    pub months: Vec<MonthCount>,
    pub code_lines: u64,
    pub older_than_year: Option<f64>,
    pub concentration: Option<super::risk::Concentration>,
    pub knowledge: super::risk::Knowledge,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ReleaseRhythm {
    pub in_year: u32,
    pub typical_gap_days: Option<i64>,
    pub since_last_days: Option<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ActivityTrend {
    pub commits: u32,
    pub commits_before: u32,
    pub people: u32,
    pub people_before: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct MonthCount {
    pub start: i64,
    pub commits: u32,
    pub people: u32,
}

/// A repository's Status: Archived when GitHub says so, else Active with a Maintainer, Quiet with a commit in the last 365 days, and Abandoned without one. `archived` is None while GitHub was not asked.
pub fn status_of(
    anchor: i64,
    last_commit: Option<i64>,
    maintainers: usize,
    archived: Option<bool>,
) -> VitalsStatus {
    if archived == Some(true) {
        VitalsStatus::Archived
    } else if maintainers > 0 {
        VitalsStatus::Active
    } else if last_commit.is_some_and(|t| anchor - t <= QUIET_DAYS * DAY) {
        VitalsStatus::Quiet
    } else {
        VitalsStatus::Abandoned
    }
}

fn share(part: u64, whole: u64) -> Option<f64> {
    (whole > 0).then(|| (part as f64 / whole as f64 * 1000.0).round() / 1000.0)
}

impl Vitals {
    /// A repository's Vitals at the anchor, over its whole history: Status, Maintainers, Bus Factor, release rhythm, the 90-day trend, 24 calendar months of commits and people, the share of code older than a year, the share of the last year's changes to code files that the busiest 20% of them took, and the code lines by whether their main owner is Active, Quiet or Gone.
    pub fn of(input: &Input<'_>) -> Vitals {
        let anchor = input.anchor;
        let a = Analysis::on(
            input.index,
            input.mainline,
            Window::all(anchor),
            input.options,
        );
        let health = a.health(&[], None);
        let rhythm = super::releases::rhythm_of(input.releases, anchor);
        let cx = input.context("all");
        let last = Month::of(a.clock(anchor)).0;
        let first = last - (MONTHS - 1);
        let (track, span) = (a.track(), a.span());
        let before = |month: i64| {
            let start = Month(month).start() - a.clock(0);
            let at = track.time.partition_point(|&t| t < start);
            at.min(span.end)
        };
        let mut people = Tally::new(input.index.authors.len());
        let months = (first..=last)
            .map(|m| {
                let here = before(m)..before(m + 1);
                let commits = here.len() as u32;
                people.clear();
                for &who in track.who.get(here).unwrap_or_default() {
                    if let Some(person) = Track::person(who) {
                        people.add(person);
                    }
                }
                MonthCount {
                    start: Month(m).start(),
                    commits,
                    people: people.people() as u32,
                }
            })
            .collect();
        let makers = track.who.get(span.clone()).unwrap_or_default();
        let last_commit = makers
            .iter()
            .rposition(|&who| Track::person(who).is_some())
            .and_then(|p| track.time.get(p).copied());
        let code_lines = a.totals().code_lines;
        let old = anchor - OLD_DAYS * DAY;
        let older: u64 = a
            .code_age()
            .iter()
            .filter(|q| Month(q.year * 12 + i64::from(q.quarter - 1) * 3).start() < old)
            .map(|q| q.lines)
            .sum();
        let (code, owners) = beside(
            input.index.commits.len(),
            || Code::of(&a),
            || MainOwners::of(&a),
        );
        let year = a.over(Window::last(365, anchor));
        let churned = year.churned();
        let churns: Vec<u32> = code
            .files
            .iter()
            .map(|&(f, _)| churned.get(f.idx()).copied().unwrap_or(0))
            .collect();
        let concentration = summary::concentration(&churns)
            .into_iter()
            .find(|c| c.busiest == CONCENTRATION_BUSIEST)
            .filter(|c| c.files > 0);
        let knowledge = summary::knowledge(&code.files, &owners, &Lasts::at_end(&a));
        Vitals {
            anchor,
            status: status_of(anchor, last_commit, health.maintainers.len(), None),
            last_commit,
            maintainers: health
                .maintainers
                .iter()
                .map(|m| api::PersonCommits {
                    person: cx.person(input.index, m.author),
                    commits: m.commits,
                })
                .collect(),
            bus_factor: health.bus_factor,
            releases: ReleaseRhythm {
                in_year: rhythm.in_year,
                typical_gap_days: rhythm.typical_gap_days,
                since_last_days: rhythm.since_last_days,
            },
            trend: ActivityTrend {
                commits: health.trend.commits,
                commits_before: health.trend.commits_before,
                people: health.trend.people,
                people_before: health.trend.people_before,
            },
            months,
            code_lines,
            older_than_year: share(older.min(code_lines), code_lines),
            concentration,
            knowledge,
        }
    }

    /// The same Vitals with GitHub's word on whether the repository is archived, which overrides the Status; None leaves it as the history says.
    pub fn archived(mut self, archived: Option<bool>) -> Vitals {
        self.status = status_of(
            self.anchor,
            self.last_commit,
            self.maintainers.len(),
            archived,
        );
        self
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use std::borrow::Cow;
    use std::collections::HashMap;

    use commitscape_core::{Index, Oid};
    use commitscape_index::source::RawChangeKind::{Added, Modified};
    use commitscape_index::{index_from_scratch, ScriptedRepo};
    use commitscape_metrics::Options;

    use super::*;

    const ANCHOR: i64 = 1_751_328_000;
    const ADA: (&str, &str) = ("Ada", "ada@example.com");
    const BOB: (&str, &str) = ("Bob", "bob@example.com");
    const BOT: (&str, &str) = ("dependabot[bot]", "bot@example.com");

    fn blob(n: u8) -> Oid {
        Oid([n; 20])
    }

    fn index_of(commits: &[(i64, (&str, &str))]) -> Index {
        let mut repo = ScriptedRepo::new();
        for (n, &(days_ago, who)) in commits.iter().enumerate() {
            let kind = if n == 0 { Added } else { Modified };
            repo = repo.commit(
                ANCHOR - days_ago * DAY,
                who,
                &[(b"src/a.rs", kind, blob(n as u8 + 1))],
            );
        }
        if !commits.is_empty() {
            repo = repo.head_file(b"src/a.rs", "fn a() {}\n");
        }
        match index_from_scratch(&repo) {
            Ok(i) => i,
            Err(never) => match never {},
        }
    }

    fn vitals_of(index: &Index, releases: &[(String, i64)]) -> Vitals {
        Vitals::of(&Input {
            index,
            anchor: ANCHOR,
            options: Options::default(),
            releases,
            release_commits: &[],
            mainline: &[],
            arrival: Default::default(),
            parents: commitscape_core::ParentTable::unknown(),
            lines_counted: false,
            commit_link: None,
            colours: Cow::Owned(HashMap::new()),
            login_of: Cow::Owned(HashMap::new()),
        })
    }

    #[test]
    fn the_status_turns_quiet_then_abandoned_at_365_days() {
        let s =
            |days: i64, extra: i64| status_of(ANCHOR, Some(ANCHOR - days * DAY - extra), 0, None);
        assert_eq!(s(0, 0), VitalsStatus::Quiet);
        assert_eq!(s(364, 0), VitalsStatus::Quiet);
        assert_eq!(s(365, 0), VitalsStatus::Quiet);
        assert_eq!(s(365, 1), VitalsStatus::Abandoned);
        assert_eq!(status_of(ANCHOR, None, 0, None), VitalsStatus::Abandoned);
    }

    #[test]
    fn a_maintainer_makes_it_active_and_archived_overrides_everything() {
        let recent = Some(ANCHOR - DAY);
        assert_eq!(status_of(ANCHOR, recent, 1, None), VitalsStatus::Active);
        assert_eq!(
            status_of(ANCHOR, recent, 1, Some(false)),
            VitalsStatus::Active
        );
        assert_eq!(
            status_of(ANCHOR, recent, 1, Some(true)),
            VitalsStatus::Archived
        );
        assert_eq!(
            status_of(ANCHOR, None, 0, Some(true)),
            VitalsStatus::Archived
        );
        assert_eq!(status_of(ANCHOR, None, 0, None), VitalsStatus::Abandoned);
        assert_eq!(
            status_of(ANCHOR, Some(ANCHOR - 400 * DAY), 0, Some(false)),
            VitalsStatus::Abandoned
        );
    }

    #[test]
    fn three_commits_in_ninety_days_make_a_maintainer() {
        let index = index_of(&[(30, ADA), (20, ADA), (10, ADA), (5, BOB)]);
        let v = vitals_of(&index, &[]);
        assert_eq!(v.status, VitalsStatus::Active);
        assert_eq!(v.maintainers.len(), 1);
        assert_eq!(v.maintainers[0].person.name, "Ada");
        assert_eq!(v.maintainers[0].commits, 3);
        assert_eq!(v.last_commit, Some(ANCHOR - 5 * DAY));
        assert_eq!(v.trend.commits, 4);
        assert_eq!(v.trend.people, 2);
        assert_eq!(v.archived(Some(true)).status, VitalsStatus::Archived);
    }

    #[test]
    fn with_no_maintainer_it_is_quiet_or_abandoned() {
        let quiet = vitals_of(&index_of(&[(200, ADA), (100, BOB)]), &[]);
        assert!(quiet.maintainers.is_empty());
        assert_eq!(quiet.status, VitalsStatus::Quiet);
        assert_eq!(quiet.archived(None).status, VitalsStatus::Quiet);
        let edge = vitals_of(&index_of(&[(500, ADA), (365, BOB)]), &[]);
        assert_eq!(edge.status, VitalsStatus::Quiet);
        let gone = vitals_of(&index_of(&[(500, ADA), (366, BOB)]), &[]);
        assert_eq!(gone.status, VitalsStatus::Abandoned);
        assert_eq!(gone.bus_factor, None);
    }

    #[test]
    fn bots_keep_no_repository_alive() {
        let v = vitals_of(&index_of(&[(800, ADA), (10, BOT), (5, BOT), (1, BOT)]), &[]);
        assert_eq!(v.status, VitalsStatus::Abandoned);
        assert_eq!(v.last_commit, Some(ANCHOR - 800 * DAY));
        assert!(v.maintainers.is_empty());
        assert_eq!(v.months.iter().map(|m| m.commits).sum::<u32>(), 3);
        assert_eq!(v.trend.commits, 3);
        assert!(v.months.iter().all(|m| m.people == 0));
        assert_eq!(v.trend.people, 0);
    }

    #[test]
    fn months_are_the_24_calendar_months_ending_at_the_anchor() {
        let v = vitals_of(
            &index_of(&[(800, ADA), (40, ADA), (35, BOB), (0, ADA)]),
            &[],
        );
        assert_eq!(v.months.len(), 24);
        let last = v.months.last().map(|m| m.start);
        assert_eq!(last, Some(Month::of(ANCHOR).start()));
        assert!(v.months.windows(2).all(|w| w[0].start < w[1].start));
        assert_eq!(v.months.iter().map(|m| m.commits).sum::<u32>(), 3);
        assert_eq!(v.months[23].commits, 1);
        assert_eq!(v.months.iter().map(|m| m.people).max(), Some(2));
    }

    #[test]
    fn code_older_than_a_year_is_by_the_quarter_its_file_was_made() {
        let old = vitals_of(&index_of(&[(800, ADA), (10, ADA)]), &[]);
        assert_eq!(old.code_lines, 1);
        assert_eq!(old.older_than_year, Some(1.0));
        let young = vitals_of(&index_of(&[(30, ADA)]), &[]);
        assert_eq!(young.older_than_year, Some(0.0));
        let empty = vitals_of(&index_of(&[]), &[]);
        assert_eq!(empty.code_lines, 0);
        assert_eq!(empty.older_than_year, None);
        assert_eq!(empty.status, VitalsStatus::Abandoned);
        assert_eq!(empty.last_commit, None);
    }

    #[test]
    fn the_release_rhythm_counts_release_events_of_stable_main_family_tags() {
        let releases = vec![
            ("v1.0.0".to_string(), ANCHOR - 100 * DAY),
            ("v2.0.0-rc.1".to_string(), ANCHOR - 50 * DAY),
            ("v2.0.0".to_string(), ANCHOR - 40 * DAY),
            ("v1.0.1".to_string(), ANCHOR - 40 * DAY + 60),
            ("v0.9.9".to_string(), ANCHOR - 40 * DAY + 120),
            ("0.0.0-experimental-abc".to_string(), ANCHOR - 20 * DAY),
            ("v3.0.0".to_string(), ANCHOR - 10 * DAY),
        ];
        let v = vitals_of(&index_of(&[(100, ADA)]), &releases);
        assert_eq!(
            v.releases,
            ReleaseRhythm {
                in_year: 3,
                typical_gap_days: Some(45),
                since_last_days: Some(10),
            }
        );
    }
}
