use std::ops::Range;

use commitscape_core::{AuthorId, FileId};
use commitscape_metrics::facts::{Tally, Track};
use commitscape_metrics::{release_events, typical_gap_days, Analysis, Owner, Window};
use rayon::prelude::*;
use serde::Serialize;

use super::ground::{ratio, DAY};
use super::landscape::bus_factor;
use super::releases::rhythm_tags;
use super::risk::Code;
use super::Input;
use crate::presence::ACTIVE_DAYS;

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

struct Leading {
    made: Tally,
    leader: Option<Owner>,
}

impl Leading {
    fn new(people: usize) -> Leading {
        Leading {
            made: Tally::new(people),
            leader: None,
        }
    }

    fn add(&mut self, author: AuthorId) {
        self.made.add(author);
        let commits = self.made.of(author);
        let leads = self
            .leader
            .is_none_or(|l| commits > l.commits || commits == l.commits && author < l.author);
        if leads {
            self.leader = Some(Owner { author, commits });
        }
    }

    fn clear(&mut self) {
        self.made.clear();
        self.leader = None;
    }
}

struct Moment {
    at: i64,
    end: usize,
    year: usize,
    active: usize,
}

fn active_at(a: &Analysis<'_>, moments: &[Moment]) -> Vec<u64> {
    let mut out = vec![0u64; a.index().authors.len()];
    for (n, m) in moments.iter().enumerate() {
        for &who in a.track().who.get(m.active..m.end).unwrap_or_default() {
            if let Some(bits) = Track::person(who).and_then(|p| out.get_mut(p.idx())) {
                *bits |= 1 << n;
            }
        }
    }
    out
}

#[derive(Clone, Copy, Default)]
struct Kept {
    new: u64,
    active: u64,
}

fn keep(all: &mut [Kept], loc: u32, moments: Range<usize>, active: u64) {
    let mut left = (active >> moments.start) & !(u64::MAX << moments.len());
    while left != 0 {
        let at = moments.start + left.trailing_zeros() as usize;
        if let Some(kept) = all.get_mut(at) {
            kept.active += u64::from(loc);
        }
        left &= left - 1;
    }
}

struct Reader<'r> {
    a: &'r Analysis<'r>,
    moments: &'r [Moment],
    active: &'r [u64],
}

impl Reader<'_> {
    fn read(&self, files: &[(FileId, u32)]) -> Vec<Kept> {
        let (track, people) = (self.a.track(), self.a.index().authors.len());
        let mut out = vec![Kept::default(); self.moments.len()];
        let (mut counted, mut bulk) = (Leading::new(people), Leading::new(people));
        for &(file, loc) in files {
            counted.clear();
            bulk.clear();
            let mut touched = self
                .a
                .by_file()
                .within(file.idx(), self.a.span())
                .iter()
                .map(|&p| p as usize)
                .peekable();
            let mut since: Option<(usize, u64)> = None;
            for (n, m) in self.moments.iter().enumerate() {
                if touched.peek().is_none_or(|&p| p >= m.end) {
                    continue;
                }
                match since {
                    Some((from, active)) => keep(&mut out, loc, from..n, active),
                    None => {
                        if let Some(kept) = out.get_mut(n) {
                            kept.new += u64::from(loc);
                        }
                    }
                }
                while let Some(p) = touched.next_if(|&p| p < m.end) {
                    if let Some(person) = track.maker_of(p) {
                        counted.add(person);
                    } else if let Some(person) = track.who.get(p).and_then(|&w| Track::person(w)) {
                        bulk.add(person);
                    }
                }
                let main = counted.leader.or(bulk.leader);
                let active = main.and_then(|o| self.active.get(o.author.idx()));
                since = Some((n, active.copied().unwrap_or(0)));
            }
            if let Some((from, active)) = since {
                keep(&mut out, loc, from..self.moments.len(), active);
            }
        }
        out
    }
}

fn year_of(a: &Analysis<'_>, year: Range<usize>, people: &mut Tally) -> (u32, Option<u32>) {
    people.clear();
    for &who in a.track().who.get(year).unwrap_or_default() {
        if let Some(person) = Track::person(who) {
            people.add(person);
        }
    }
    let mut held: Vec<u32> = people.iter().map(|o| o.commits).collect();
    held.sort_unstable_by(|a, b| b.cmp(a));
    let set = bus_factor(&held).0;
    (people.people() as u32, (set > 0).then_some(set))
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
        let times = a.track().time.get(a.span().clone()).unwrap_or_default();
        let Some(&first) = times.first() else {
            return Signs {
                points: Vec::new(),
                before: None,
            };
        };
        let upto = |time: i64| times.partition_point(|&t| t <= time);
        let moments: Vec<Moment> = (0..POINTS)
            .rev()
            .map(|k| input.anchor - k * YEAR / 12)
            .filter(|&at| at >= first)
            .map(|at| Moment {
                at,
                end: upto(at),
                year: upto(at - YEAR),
                active: upto(at - ACTIVE_DAYS * DAY - 1),
            })
            .collect();
        let tags: Vec<i64> = rhythm_tags(input.releases).iter().map(|r| r.1).collect();
        let events = release_events(&tags);
        let code = Code::of(&a);
        let reader = Reader {
            a: &a,
            moments: &moments,
            active: &active_at(&a, &moments),
        };
        a.by_file();
        let parts: Vec<Vec<Kept>> = code
            .files
            .par_chunks(512)
            .map(|files| reader.read(files))
            .collect();
        let mut kept = vec![Kept::default(); moments.len()];
        for part in parts {
            for (all, own) in kept.iter_mut().zip(part) {
                all.new += own.new;
                all.active += own.active;
            }
        }
        let mut lines = 0;
        let without: Vec<Option<f64>> = kept
            .iter()
            .map(|kept| {
                lines += kept.new;
                (lines > 0).then(|| ratio(lines - kept.active, lines))
            })
            .collect();
        let points: Vec<SignPoint> = moments
            .par_iter()
            .zip(without)
            .map_init(
                || Tally::new(index.authors.len()),
                |made, (m, without_active)| {
                    let (people, bus_factor) = year_of(&a, m.year..m.end, made);
                    let in_year = |&t: &i64| t <= m.at && t > m.at - YEAR;
                    let year: Vec<i64> = events.iter().copied().filter(in_year).collect();
                    SignPoint {
                        at: m.at,
                        commits: (m.end - m.year) as u32,
                        people,
                        release_gap_days: typical_gap_days(&year),
                        bus_factor,
                        without_active,
                    }
                },
            )
            .collect();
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
    use crate::sections::risk::MainOwners;
    use crate::sections::scripted::{self, Script, ANCHOR, ANN, BOB, CAT, DAN};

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
    fn the_share_without_someone_active_is_what_the_main_owners_of_each_moment_give() {
        let names: Vec<String> = (0..60).map(|n| format!("src/f{n:02}.rs")).collect();
        let all: Vec<&str> = names.iter().map(String::as_str).collect();
        let who = [ANN, BOB, CAT, DAN];
        let mut script = Script::new();
        for (n, name) in all.iter().enumerate() {
            script = script.lines(name, n % 7 + 1);
        }
        for n in 0..400usize {
            let some = (0..n % 3 + 1).map(|k| all[(n * n * 7 + k * 11) % 40]);
            let files = match n % 40 {
                39 => all.clone(),
                _ => some.collect(),
            };
            let by = who[(n / 70 + n * n % 5 / 4) % 4];
            script = script.commit(1_500 - n as i64 * 15 / 4, by, &files);
        }
        let index = script.index();
        let input = scripted::input(&index, &[]);
        let found = Signs::of(&input).points;
        assert_eq!(found.len(), POINTS as usize);
        let mut shares: Vec<Option<f64>> = Vec::new();
        for point in found {
            let a = Analysis::on(&index, &[], Window::all(point.at), input.options);
            let (track, owners) = (a.track(), MainOwners::of(&a));
            let recent = point.at - ACTIVE_DAYS * DAY..=point.at;
            let now = track.time.iter().zip(&track.who);
            let now = now.filter(|(time, _)| recent.contains(*time));
            let now: Vec<AuthorId> = now.filter_map(|(_, &who)| Track::person(who)).collect();
            let (mut lines, mut without) = (0, 0);
            for &(file, loc) in &Code::of(&a).files {
                if a.by_file().within(file.idx(), a.span()).is_empty() {
                    continue;
                }
                lines += u64::from(loc);
                if owners.who(file).is_none_or(|main| !now.contains(&main)) {
                    without += u64::from(loc);
                }
            }
            let share = (lines > 0).then(|| ratio(without, lines));
            assert_eq!(point.without_active, share, "{}", point.at);
            shares.push(share);
        }
        shares.dedup();
        assert!(shares.len() > 10, "{shares:?}");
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
