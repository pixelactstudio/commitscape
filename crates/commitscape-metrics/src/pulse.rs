use commitscape_core::{AuthorId, CommitKind};
use serde::Serialize;

use crate::analysis::Analysis;
use crate::facts::Track;
use crate::roles::Role;

const DAY: i64 = 86_400;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Streak {
    pub first_day: i64,
    pub days: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct KindCount {
    pub kind: CommitKind,
    pub commits: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Work {
    Feature,
    Fix,
    Refactor,
    Performance,
    Style,
    Tests,
    Docs,
    Dependencies,
    Ci,
    Build,
    Chore,
    Revert,
    Unclassified,
}

impl Work {
    pub const EVERY: [Work; 13] = [
        Work::Feature,
        Work::Fix,
        Work::Refactor,
        Work::Performance,
        Work::Style,
        Work::Tests,
        Work::Docs,
        Work::Dependencies,
        Work::Ci,
        Work::Build,
        Work::Chore,
        Work::Revert,
        Work::Unclassified,
    ];

    pub fn label(self) -> &'static str {
        match self {
            Work::Feature => "features",
            Work::Fix => "fixes",
            Work::Refactor => "refactors",
            Work::Performance => "performance",
            Work::Style => "style",
            Work::Tests => "tests",
            Work::Docs => "docs",
            Work::Dependencies => "dependencies",
            Work::Ci => "CI",
            Work::Build => "build",
            Work::Chore => "chores",
            Work::Revert => "reverts",
            Work::Unclassified => "unclassified",
        }
    }

    /// The kind of work a commit is: its Commit Kind, with build split into dependencies and CI by the Roles of its files, and an unclassified commit given one when its files are all tests, docs, dependencies or CI.
    pub fn of(mut roles: impl Iterator<Item = Role>, kind: CommitKind) -> Work {
        let only = match roles.next() {
            Some(first) if roles.all(|r| r == first) => Some(first),
            _ => None,
        };
        match (kind, only) {
            (CommitKind::Other | CommitKind::Build, Some(Role::Dependencies)) => Work::Dependencies,
            (CommitKind::Other | CommitKind::Build, Some(Role::Ci)) => Work::Ci,
            (CommitKind::Other, Some(Role::Test)) => Work::Tests,
            (CommitKind::Other, Some(Role::Docs)) => Work::Docs,
            (CommitKind::Feature, _) => Work::Feature,
            (CommitKind::Fix, _) => Work::Fix,
            (CommitKind::Docs, _) => Work::Docs,
            (CommitKind::Refactor, _) => Work::Refactor,
            (CommitKind::Test, _) => Work::Tests,
            (CommitKind::Performance, _) => Work::Performance,
            (CommitKind::Style, _) => Work::Style,
            (CommitKind::Build, _) => Work::Build,
            (CommitKind::Chore, _) => Work::Chore,
            (CommitKind::Revert, _) => Work::Revert,
            (CommitKind::Other, _) => Work::Unclassified,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct WorkCount {
    pub work: Work,
    pub commits: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Pulse {
    pub commits: u32,
    pub first_day: i64,
    pub days: Vec<u32>,
    pub week: [[u32; 24]; 7],
    pub kinds: Vec<KindCount>,
    pub work: Vec<WorkCount>,
    pub active_days: u32,
    pub longest_streak: Option<Streak>,
    pub busiest_day: Option<(i64, u32)>,
}

impl Pulse {
    pub fn weekend(&self) -> u32 {
        self.week.iter().skip(5).flatten().sum()
    }

    pub fn night(&self) -> u32 {
        self.week
            .iter()
            .map(|hours| {
                (0..5)
                    .chain(22..24)
                    .map(|hour| at(hours, hour))
                    .sum::<u32>()
            })
            .sum()
    }
}

fn at(hours: &[u32; 24], hour: usize) -> u32 {
    hours.get(hour).copied().unwrap_or(0)
}

fn busiest(counts: impl Iterator<Item = u32>) -> Option<usize> {
    let mut best: Option<(usize, u32)> = None;
    for (i, n) in counts.enumerate() {
        if n > best.map_or(0, |(_, most)| most) {
            best = Some((i, n));
        }
    }
    best.map(|(i, _)| i)
}

impl Analysis<'_> {
    /// When and on what the Window's non-Merge commits were made, by everyone or by one author.
    pub fn pulse(&self, who: Option<AuthorId>) -> Pulse {
        let (track, span) = (self.track(), self.span());
        match who {
            None => {
                let days = track
                    .days_in(span.clone())
                    .map(|(day, here)| (day, here.len() as u32))
                    .collect();
                self.pulse_of(days, span.clone())
            }
            Some(author) => {
                let theirs = self.by_author().within(author.idx(), span);
                let mut days: Vec<(i64, u32)> = Vec::new();
                for &p in theirs {
                    let day = self.day(track.time.get(p as usize).copied().unwrap_or(0));
                    match days.last_mut() {
                        Some((last, n)) if *last == day => *n += 1,
                        _ => days.push((day, 1)),
                    }
                }
                self.pulse_of(days, theirs.iter().map(|&p| p as usize))
            }
        }
    }

    /// How many of the Window's non-Merge commits are of each kind of work.
    pub fn work(&self) -> Vec<WorkCount> {
        let shape = self.shape();
        let mut work = [0u32; Work::EVERY.len()];
        for &w in shape.work.get(self.span().clone()).unwrap_or_default() {
            add(&mut work, w);
        }
        work_counts(&work)
    }

    fn pulse_of(
        &self,
        made: Vec<(i64, u32)>,
        positions: impl Iterator<Item = usize> + Clone,
    ) -> Pulse {
        let (track, shape) = (self.track(), self.shape());
        let window = self.window();
        let last_day = made
            .last()
            .map(|d| d.0)
            .into_iter()
            .chain([self.day(window.to)])
            .max()
            .unwrap_or_default();
        let first_day = made
            .first()
            .map(|d| d.0)
            .into_iter()
            .chain(window.from.map(|f| self.day(f)))
            .min()
            .unwrap_or(last_day);

        let mut days = vec![0u32; (last_day - first_day + 1).max(0) as usize];
        let mut commits = 0;
        for (day, n) in made {
            commits += n;
            if let Some(d) = days.get_mut((day - first_day) as usize) {
                *d = n;
            }
        }
        let mut slots = [0u32; 7 * 24];
        let mut kinds = [0u32; CommitKind::EVERY.len()];
        let mut work = [0u32; Work::EVERY.len()];
        for (counts, column) in [
            (slots.as_mut_slice(), &track.slot),
            (kinds.as_mut_slice(), &track.kind),
            (work.as_mut_slice(), &shape.work),
        ] {
            for p in positions.clone() {
                if let Some(&at) = column.get(p) {
                    add(counts, at);
                }
            }
        }
        let mut week = [[0u32; 24]; 7];
        for (hours, own) in week.iter_mut().zip(slots.chunks_exact(24)) {
            hours.copy_from_slice(own);
        }

        let mut longest_streak: Option<Streak> = None;
        let mut run = 0u32;
        for (i, &n) in days.iter().enumerate() {
            run = if n > 0 { run + 1 } else { 0 };
            if run > longest_streak.map_or(0, |s| s.days) {
                longest_streak = Some(Streak {
                    first_day: first_day + i as i64 + 1 - i64::from(run),
                    days: run,
                });
            }
        }

        Pulse {
            commits,
            first_day,
            active_days: days.iter().filter(|&&n| n > 0).count() as u32,
            busiest_day: busiest(days.iter().copied())
                .and_then(|i| days.get(i).map(|&n| (first_day + i as i64, n))),
            days,
            week,
            kinds: CommitKind::EVERY
                .iter()
                .zip(kinds)
                .map(|(&kind, commits)| KindCount { kind, commits })
                .collect(),
            work: work_counts(&work),
            longest_streak,
        }
    }
}

fn add(counts: &mut [u32], at: u8) {
    if let Some(n) = counts.get_mut(usize::from(at)) {
        *n += 1;
    }
}

fn work_counts(work: &[u32]) -> Vec<WorkCount> {
    Work::EVERY
        .iter()
        .zip(work)
        .map(|(&work, &commits)| WorkCount { work, commits })
        .collect()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CommitsByPerson {
    pub first_day: i64,
    pub people: Vec<AuthorId>,
    pub days: Vec<Vec<u32>>,
}

impl Analysis<'_> {
    pub fn commits_by_person_in(
        &self,
        pulse: &Pulse,
        contributors: &[crate::Contributor],
        top: usize,
    ) -> CommitsByPerson {
        let people: Vec<AuthorId> = contributors.iter().take(top).map(|c| c.author).collect();
        let track = self.track();
        let others = people.len();
        let mut column = vec![others; self.index().authors.len()];
        for (n, p) in people.iter().enumerate().rev() {
            if let Some(slot) = column.get_mut(p.idx()) {
                *slot = n;
            }
        }
        let mut days = vec![vec![0u32; others + 1]; pulse.days.len()];
        for (day, here) in track.days_in(self.span().clone()) {
            let Some(counts) = days.get_mut((day - pulse.first_day) as usize) else {
                continue;
            };
            for &who in track.who.get(here).unwrap_or_default() {
                let at = Track::author(who)
                    .and_then(|a| column.get(a.idx()).copied())
                    .unwrap_or(others);
                if let Some(n) = counts.get_mut(at) {
                    *n += 1;
                }
            }
        }
        CommitsByPerson {
            first_day: pulse.first_day,
            people,
            days,
        }
    }
}
