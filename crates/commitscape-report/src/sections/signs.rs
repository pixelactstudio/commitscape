use std::collections::{HashMap, HashSet};

use commitscape_core::{AuthorId, FileId};
use commitscape_metrics::{Analysis, Window};
use serde::Serialize;

use super::ground::{counted, ratio, DAY};
use super::landscape::bus_factor;
use super::releases::rhythm_of;
use super::risk::summary;
use super::Input;
use crate::presence::Presence;

pub const PATH: &str = "/api/signs";

pub const POINTS: i64 = 49;

const YEAR: i64 = 365 * DAY;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Signs {
    pub points: Vec<SignPoint>,
    pub before: Option<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct SignPoint {
    pub at: i64,
    pub commits: u32,
    pub people: u32,
    pub release_gap_days: Option<i64>,
    pub bus_factor: Option<u32>,
    pub without_active: Option<f64>,
}

#[derive(Default)]
struct Leading {
    made: HashMap<(FileId, AuthorId), u32>,
    main: HashMap<FileId, (AuthorId, u32)>,
}

impl Leading {
    fn add(&mut self, file: FileId, p: AuthorId) {
        let n = self.made.entry((file, p)).or_default();
        *n += 1;
        let main = self.main.entry(file).or_insert((p, 0));
        if *n > main.1 || *n == main.1 && p < main.0 {
            *main = (p, *n);
        }
    }
}

#[derive(Default)]
struct Knowing {
    counted: Leading,
    bulk: Leading,
    last: HashMap<AuthorId, i64>,
}

impl Knowing {
    fn main(&self, file: FileId) -> Option<AuthorId> {
        let found = self.counted.main.get(&file);
        found.or_else(|| self.bulk.main.get(&file)).map(|m| m.0)
    }
}

impl Signs {
    /// A repository's signs of life over four years, a twelfth of a year apart and ending at the anchor: for the year up to each point its commits (Merge Commits aside), the people who made them, the median days between release events and the Bus Factor; and, of the code files at HEAD that were there by then, at the lines they have now, the share whose main owner by then was not Active then. Points before the first commit are left out; `before` is the point a year before the last.
    pub fn of(input: &Input<'_>) -> Signs {
        let index = input.index;
        let a = Analysis::on(
            index,
            input.mainline,
            Window::all(input.anchor),
            input.options,
        );
        let commits: Vec<_> = a.window_commits().filter(|c| !c.is_merge()).collect();
        let Some(first) = commits.first().map(|c| c.time) else {
            return Signs {
                points: Vec::new(),
                before: None,
            };
        };
        let code = summary::code_files(index);
        let told: HashSet<FileId> = code.iter().map(|&(file, _)| file).collect();
        let mut known = Knowing::default();
        let mut there: HashSet<FileId> = HashSet::new();
        let mut next = commits.iter().peekable();
        let mut points = Vec::new();
        for k in (0..POINTS).rev() {
            let at = input.anchor - k * YEAR / 12;
            if at < first {
                continue;
            }
            while let Some(c) = next.next_if(|c| c.time <= at) {
                let person = a.person_of(c);
                if let Some(p) = person {
                    known.last.insert(p, c.time);
                }
                let made = if counted(&a, c) {
                    &mut known.counted
                } else {
                    &mut known.bulk
                };
                for ch in index.changes_of(c) {
                    if !told.contains(&ch.file) {
                        continue;
                    }
                    there.insert(ch.file);
                    if let Some(p) = person {
                        made.add(ch.file, p);
                    }
                }
            }
            let year = commits
                .get(
                    commits.partition_point(|c| c.time <= at - YEAR)
                        ..commits.partition_point(|c| c.time <= at),
                )
                .unwrap_or(&[]);
            let mut made: HashMap<AuthorId, u32> = HashMap::new();
            for c in year {
                if let Some(p) = a.person_of(c) {
                    *made.entry(p).or_default() += 1;
                }
            }
            let people = made.len() as u32;
            let mut held: Vec<u32> = made.into_values().collect();
            held.sort_unstable_by(|x, y| y.cmp(x));
            let set = bus_factor(&held).0;
            let (mut lines, mut without) = (0u64, 0u64);
            for &(file, loc) in code.iter().filter(|(f, _)| there.contains(f)) {
                let active = known.main(file).is_some_and(|p| {
                    Presence::at(known.last.get(&p).copied(), at) == Presence::Active
                });
                lines += u64::from(loc);
                if !active {
                    without += u64::from(loc);
                }
            }
            points.push(SignPoint {
                at,
                commits: year.len() as u32,
                people,
                release_gap_days: rhythm_of(input.releases, at).typical_gap_days,
                bus_factor: (set > 0).then_some(set),
                without_active: (lines > 0).then(|| ratio(without, lines)),
            });
        }
        Signs {
            before: points.len().checked_sub(13).map(|n| n as u32),
            points,
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use super::*;
    use crate::sections::scripted::{self, Script, ANCHOR, ANN, BOB};

    #[test]
    fn each_point_tells_the_year_up_to_it() {
        let index = Script::new()
            .commits(5, 700, ANN, &["src/a.rs"])
            .commits(2, 100, BOB, &["src/b.rs"])
            .lines("src/a.rs", 30)
            .lines("src/b.rs", 10)
            .index();
        let releases: Vec<(String, i64)> = [600, 590, 570]
            .iter()
            .enumerate()
            .map(|(n, d)| (format!("v1.{n}.0"), ANCHOR - d * DAY))
            .collect();
        let input = Input {
            releases: &releases,
            ..scripted::input(&index, &[])
        };
        let s = Signs::of(&input);
        let now = s.points.last().unwrap();
        assert_eq!((now.at, now.commits, now.people), (ANCHOR, 2, 1));
        assert_eq!((now.bus_factor, now.release_gap_days), (Some(1), None));
        assert_eq!(now.without_active, Some(0.75));
        let then = &s.points[s.before.unwrap() as usize];
        assert_eq!(then.at, ANCHOR - 365 * DAY);
        assert_eq!((then.commits, then.people), (5, 1));
        assert_eq!(then.release_gap_days, Some(15));
        assert_eq!(then.without_active, Some(1.0));
        assert!(s.points[0].at >= ANCHOR - 700 * DAY);
        assert_eq!(s.points[0].without_active, Some(0.0));
    }

    #[test]
    fn a_file_only_a_bulk_commit_changed_belongs_to_who_made_it() {
        let names: Vec<String> = (0..60).map(|n| format!("src/f{n:02}.rs")).collect();
        let all: Vec<&str> = names.iter().map(String::as_str).collect();
        let index = Script::new().commit(40, ANN, &all).index();
        let s = Signs::of(&scripted::input(&index, &[]));
        assert_eq!(s.points.last().unwrap().without_active, Some(0.0));
    }

    #[test]
    fn a_young_repository_has_no_point_a_year_ago() {
        let index = Script::new().commits(5, 40, ANN, &["src/a.rs"]).index();
        let s = Signs::of(&scripted::input(&index, &[]));
        assert_eq!((s.points.len(), s.before), (2, None));
        let none = Signs::of(&scripted::input(&Script::new().index(), &[]));
        assert!(none.points.is_empty());
    }
}
