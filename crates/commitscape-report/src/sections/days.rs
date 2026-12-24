use std::cmp::Reverse;
use std::ops::Range;

use commitscape_core::AuthorId;
use commitscape_metrics::facts::{Seen, Track};
use commitscape_metrics::{Analysis, Work};
use serde::Serialize;

use super::ground::Axis;
use super::landscape::releases_in;
use super::Input;
use crate::api::{Context, PersonRef, Release};
use crate::over_time::work_in;
use crate::presence::Lasts;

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
    let (authors, window) = (&a.index().authors, a.window());
    let lasts = Lasts::at_end(a);
    let until = a.until();
    let mut out = Vec::new();
    for (id, m) in (0u32..).zip(&a.made_until().by) {
        let person = AuthorId(id);
        if m.authored == 0 || authors.is_bot(person) {
            continue;
        }
        let mut mark = |time: i64, first: bool| {
            if window.contains(time) {
                out.push(Marked {
                    day: axis.first_day + axis.day(time) as i64,
                    person,
                    first,
                    commits: m.authored,
                });
            }
        };
        let theirs = a.by_author().within(person.idx(), &until);
        let first = theirs
            .first()
            .and_then(|&p| a.track().time.get(p as usize));
        if let Some(&first) = first {
            mark(first, true);
        }
        if !lasts.is_active(person) {
            mark(m.last_authored, false);
        }
    }
    out.sort_by_key(|x| (Reverse(x.commits), x.person, !x.first));
    out
}

/// The commit of a day with the most Lines Changed, then the most files, then the first made.
fn main_commit(a: &Analysis<'_>, cx: &Context<'_>, day: &Range<usize>) -> Option<MainCommit> {
    let (index, track) = (a.index(), a.track());
    let lines = |p: usize| cx.lines_counted.then(|| a.shape().lines_at(p)).flatten();
    let p = day.clone().max_by_key(|&p| {
        let changed = lines(p).map_or(0, |(added, removed)| added + removed);
        let commit = track.commit(index, p);
        (
            changed,
            track.size.get(p).copied().unwrap_or(0),
            commit.map(|c| (Reverse(c.time), Reverse(c.id))),
        )
    })?;
    let c = track.commit(index, p)?;
    let lines = lines(p);
    Some(MainCommit {
        sha: c.id.to_hex(),
        subject: index.subject_of(c).to_string(),
        person: a.person_of(c).map(|p| cx.person(index, p)),
        added: lines.map(|l| l.0),
        removed: lines.map(|l| l.1),
        files: c.changes_len,
    })
}

impl Days {
    /// A Window day by day, on Landing Days: its commits (Merge Commits aside, Bots counted), the people who made them, its Lines Changed once they are counted with how many Bulk Commits they leave out, its largest day with the largest commit of it, who made their first commit in it and who their last, its Commit Kinds a month, and its releases.
    pub fn of(input: &Input<'_>, a: &Analysis<'_>, label: &str) -> Days {
        let index = a.index();
        let cx = input.context(label);
        let axis = Axis::months(a);
        let counted = input.lines_counted;
        let mut commits = vec![0u32; axis.days];
        let mut people = vec![0u32; axis.days];
        let mut lines = vec![(0u64, 0u64); axis.days];
        let mut seen = Seen::new(index.authors.len());
        let mut largest: Option<((u64, u32), i64, Range<usize>)> = None;
        for (day, here) in a.track().days_in(a.span().clone()) {
            let Ok(n) = usize::try_from(day - axis.first_day) else {
                continue;
            };
            seen.clear();
            let made = a.track().who.get(here.clone()).unwrap_or_default();
            let today = made
                .iter()
                .filter(|&&w| Track::person(w).is_some_and(|p| seen.add(p.0)))
                .count();
            let changed = if counted {
                a.shape().lines_in(&here)
            } else {
                (0, 0)
            };
            if let (Some(c), Some(p), Some(l)) =
                (commits.get_mut(n), people.get_mut(n), lines.get_mut(n))
            {
                *c = here.len() as u32;
                *p = today as u32;
                *l = changed;
            }
            let weight = (changed.0 + changed.1, here.len() as u32);
            if largest.as_ref().is_none_or(|(most, ..)| weight > *most) {
                largest = Some((weight, day, here));
            }
        }
        let largest = largest.map(|((_, commits), day, here)| {
            let changed = counted.then(|| a.shape().lines_in(&here));
            LargestDay {
                day,
                commits,
                added: changed.map(|l| l.0),
                removed: changed.map(|l| l.1),
                main: main_commit(a, &cx, &here),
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
        Days {
            window: label.to_string(),
            first_day: axis.first_day,
            commits,
            people,
            added: counted.then(|| lines.iter().map(|l| l.0).collect()),
            removed: counted.then(|| lines.iter().map(|l| l.1).collect()),
            uncounted_commits: a.commits().bulk as u32,
            largest,
            marks,
            marks_total,
            kinds: Work::EVERY.iter().map(|w| w.label().to_string()).collect(),
            months: axis
                .periods
                .starts
                .iter()
                .zip(axis.spans().iter().zip(work_in(a, axis.spans())))
                .map(|(&start, (here, kinds))| KindMonth {
                    start,
                    commits: here.len() as u32,
                    kinds,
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
