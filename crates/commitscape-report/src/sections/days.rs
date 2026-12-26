use std::collections::{HashMap, HashSet};

use commitscape_core::{AuthorId, CommitMeta};
use commitscape_metrics::Analysis;
use serde::Serialize;

use super::ground::{add, Axis};
use super::landscape::releases_in;
use super::Input;
use crate::api::{PersonRef, Release};
use crate::over_time::{activity_over_time, LineRule};
use crate::presence::{Lasts, Presence};

pub const PATH: &str = "/api/days";

pub const MARKS: usize = 200;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Days {
    pub window: String,
    pub first_day: i64,
    pub commits: Vec<u32>,
    pub people: Vec<u32>,
    pub added: Option<Vec<u64>>,
    pub removed: Option<Vec<u64>>,
    pub uncounted_commits: u32,
    pub largest: Option<LargestDay>,
    pub marks: Vec<PersonMark>,
    pub marks_total: u32,
    pub kinds: Vec<String>,
    pub months: Vec<KindMonth>,
    pub releases: Vec<Release>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LargestDay {
    pub day: i64,
    pub commits: u32,
    pub added: Option<u64>,
    pub removed: Option<u64>,
    pub main: Option<MainCommit>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct MainCommit {
    pub sha: String,
    pub subject: String,
    pub person: Option<PersonRef>,
    pub added: Option<u64>,
    pub removed: Option<u64>,
    pub files: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PersonMark {
    pub day: i64,
    pub person: PersonRef,
    pub first: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct KindMonth {
    pub start: i64,
    pub commits: u32,
    pub kinds: Vec<u32>,
}

struct Marked {
    day: i64,
    person: AuthorId,
    first: bool,
    commits: u32,
}

/// The first commits that fall in the Window, and the last ones of people no longer Active at its end: all of them, those of the people with the most commits first.
fn marks(a: &Analysis<'_>, axis: &Axis) -> Vec<Marked> {
    let window = a.window();
    let mut people: HashMap<AuthorId, (&CommitMeta, &CommitMeta, u32)> = HashMap::new();
    for c in a.history_commits().filter(|c| !c.is_merge()) {
        if let Some(p) = a.person_of(c) {
            let e = people.entry(p).or_insert((c, c, 0));
            e.1 = c;
            e.2 += 1;
        }
    }
    let lasts = Lasts::of(a.index(), a.mainline().bits(), window.to);
    let mut out = Vec::new();
    for (person, (first, last, commits)) in people {
        let gone = lasts.presence(person) != Presence::Active;
        let mut mark = |c: &CommitMeta, first: bool| {
            if window.contains(c.time) {
                out.push(Marked {
                    day: axis.first_day + axis.day(c) as i64,
                    person,
                    first,
                    commits,
                });
            }
        };
        mark(first, true);
        if gone {
            mark(last, false);
        }
    }
    out.sort_by(|x, y| {
        y.commits
            .cmp(&x.commits)
            .then(x.person.cmp(&y.person))
            .then(y.first.cmp(&x.first))
    });
    out
}

impl Days {
    /// A Window day by day, on Landing Days: its commits (Merge Commits aside, Bots counted), the people who made them, its Lines Changed once they are counted with how many Bulk Commits they leave out, its largest day with the largest commit of it, who made their first commit in it and who their last, its Commit Kinds a month, and its releases.
    pub fn of(input: &Input<'_>, a: &Analysis<'_>, label: &str) -> Days {
        let index = a.index();
        let cx = input.context(label);
        let axis = Axis::months(a);
        let counted = input.lines_counted;
        let rule = LineRule::of(a);
        let mut commits = vec![0u32; axis.days];
        let mut people = vec![0u32; axis.days];
        let mut added = vec![0u64; axis.days];
        let mut removed = vec![0u64; axis.days];
        let mut seen: HashSet<(usize, AuthorId)> = HashSet::new();
        let options = a.options();
        let mut uncounted_commits = 0u32;
        for c in a.window_commits().filter(|c| !c.is_merge()) {
            let day = axis.day(c);
            add(&mut commits, day);
            uncounted_commits += u32::from(options.is_bulk(c));
            if a.person_of(c).is_some_and(|p| seen.insert((day, p))) {
                add(&mut people, day);
            }
            if let Some((x, y)) = counted.then(|| rule.lines(index, c)).flatten() {
                if let (Some(a), Some(r)) = (added.get_mut(day), removed.get_mut(day)) {
                    *a += x;
                    *r += y;
                }
            }
        }
        let weight = |day: usize| {
            let lines = added
                .get(day)
                .zip(removed.get(day))
                .map_or(0, |(a, r)| a + r);
            (lines, commits.get(day).copied().unwrap_or(0))
        };
        let largest = (0..axis.days)
            .filter(|&d| weight(d).1 > 0)
            .max_by(|&x, &y| weight(x).cmp(&weight(y)).then(y.cmp(&x)))
            .map(|day| {
                let main = a
                    .window_commits()
                    .filter(|c| !c.is_merge() && axis.day(c) == day)
                    .map(|c| (counted.then(|| rule.lines(index, c)).flatten(), c))
                    .max_by(|(x, c), (y, d)| {
                        let lines = |l: &Option<(u64, u64)>| l.map_or(0, |(a, r)| a + r);
                        lines(x)
                            .cmp(&lines(y))
                            .then(c.changes_len.cmp(&d.changes_len))
                            .then(d.time.cmp(&c.time))
                            .then(d.id.cmp(&c.id))
                    });
                LargestDay {
                    day: axis.first_day + day as i64,
                    commits: commits.get(day).copied().unwrap_or(0),
                    added: added.get(day).copied().filter(|_| counted),
                    removed: removed.get(day).copied().filter(|_| counted),
                    main: main.map(|(lines, c)| MainCommit {
                        sha: c.id.to_hex(),
                        subject: index.subject_of(c).to_string(),
                        person: a.person_of(c).map(|p| cx.person(index, p)),
                        added: lines.map(|l| l.0),
                        removed: lines.map(|l| l.1),
                        files: c.changes_len,
                    }),
                }
            });
        let marks = marks(a, &axis);
        let marks_total = marks.len() as u32;
        let mut marks: Vec<PersonMark> = marks
            .into_iter()
            .take(MARKS)
            .map(|m| PersonMark {
                day: m.day,
                person: cx.person(index, m.person),
                first: m.first,
            })
            .collect();
        marks.sort_by_key(|m| (m.day, m.person.id, !m.first));
        let months = activity_over_time(a, &axis.periods, &[]);
        Days {
            window: label.to_string(),
            first_day: axis.first_day,
            commits,
            people,
            added: counted.then_some(added),
            removed: counted.then_some(removed),
            uncounted_commits,
            largest,
            marks,
            marks_total,
            kinds: months.kinds,
            months: months
                .periods
                .into_iter()
                .map(|p| KindMonth {
                    start: p.start,
                    commits: p.commits,
                    kinds: p.kinds,
                })
                .collect(),
            releases: releases_in(input, a),
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use commitscape_metrics::{Options, Window};

    use super::*;
    use crate::sections::ground::DAY;
    use crate::sections::scripted::{self, Script, ANCHOR, ANN, BOB};

    #[test]
    fn a_window_day_by_day() {
        let index = Script::new()
            .commit(300, ANN, &["a.rs"])
            .commit(290, ANN, &["a.rs"])
            .commit(8, BOB, &["a.rs"])
            .commit(8, BOB, &["b.rs", "c.rs"])
            .commit(8, ("Cat", "cat@example.com"), &["a.rs"])
            .commits_saying(1, 3, BOB, &["a.rs"], "fix: b")
            .index();
        let input = scripted::input(&index, &[]);
        let a = Analysis::new(&index, Window::last(10, ANCHOR), Options::default());
        let d = Days::of(&input, &a, "range");
        assert_eq!(d.first_day, (ANCHOR - 10 * DAY) / DAY);
        assert_eq!(d.commits, [0, 0, 3, 0, 0, 0, 0, 1, 0, 0, 0]);
        assert_eq!(d.people, [0, 0, 2, 0, 0, 0, 0, 1, 0, 0, 0]);
        assert_eq!(d.added, None);
        let largest = d.largest.unwrap();
        assert_eq!((largest.day, largest.commits), (d.first_day + 2, 3));
        assert_eq!(largest.main.unwrap().files, 2);
        assert_eq!((d.marks.len(), d.marks_total), (2, 2));
        assert!(d.marks.iter().all(|m| m.first));
        let fixes = d.kinds.iter().position(|k| k == "fixes" || k == "fix");
        let fixed: u32 = d.months.iter().filter_map(|m| m.kinds.get(fixes?)).sum();
        assert_eq!(fixed, 1);
        let a = Analysis::new(&index, Window::all(ANCHOR), Options::default());
        let all = Days::of(&input, &a, "all");
        let ann: Vec<(i64, bool)> = all
            .marks
            .iter()
            .filter(|m| m.person.name == "Ann")
            .map(|m| (m.day - all.first_day, m.first))
            .collect();
        assert_eq!(ann, [(0, true), (10, false)]);
    }
}
