use std::cmp::Reverse;
use std::collections::{BTreeMap, HashSet};

use commitscape_core::{AuthorId, Month};
use commitscape_metrics::facts::{Seen, Track};
use commitscape_metrics::{Analysis, Window};
use rayon::prelude::*;
use serde::Serialize;

use super::ground::{add, first_few, ratio, TopFolders, DAY};
use super::landscape::{folders_of, BANDS};
use super::releases::RowArea;
use super::Input;
use crate::api::PersonRef;
use crate::over_time::Step;
use crate::presence::{Lasts, Presence};

pub const PATH: &str = "/api/crowd";

pub const LIVES_PATH: &str = "/api/lives";

pub const BUSIEST: usize = 48;

pub const EACH_STATE: usize = 12;

pub const FOLDERS_OF_LIFE: usize = 3;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Crowd {
    pub window: String,
    pub people: u32,
    pub active: u32,
    pub quiet: u32,
    pub gone: u32,
    pub window_people: u32,
    pub window_commits: u32,
    pub weeks_start: i64,
    pub weeks: u32,
    pub lives: Vec<Life>,
    pub busiest: Vec<u32>,
    pub by_state: ByState,
    pub rest: Option<CrowdRest>,
    pub years: Vec<YearOfPeople>,
    pub month_starts: Vec<i64>,
    pub month_people: Vec<u32>,
    pub cohorts: Vec<Cohort>,
    pub bands: Vec<PeopleBand>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Life {
    pub person: PersonRef,
    pub state: Presence,
    pub first: i64,
    pub last: i64,
    pub commits: u32,
    pub in_window: u32,
    pub share: f64,
    pub from: u32,
    pub counts: Vec<u32>,
    pub folders: Vec<RowArea>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ByState {
    pub active: Vec<u32>,
    pub quiet: Vec<u32>,
    pub gone: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CrowdRest {
    pub people: u32,
    pub least: u32,
    pub most: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct YearOfPeople {
    pub year: i32,
    pub joined: u32,
    pub left: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Cohort {
    pub year: i32,
    pub came: u32,
    pub here: u32,
    pub from: u32,
    pub counts: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PeopleBand {
    pub from: u32,
    pub to: Option<u32>,
    pub people: u32,
    pub commits: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Lives {
    pub window: String,
    pub weeks_start: i64,
    pub weeks: u32,
    pub lives: Vec<Life>,
}

#[derive(Debug, Clone, Copy)]
struct Made {
    person: AuthorId,
    first: i64,
    last: i64,
    commits: u32,
    in_window: u32,
}

/// Everyone who made a commit on the Mainline up to the Window's end (Merge Commits and Bots aside, each to its author), most commits first.
struct Everyone<'i> {
    whole: Analysis<'i>,
    window_commits: u32,
    ranked: Vec<Made>,
    first: Option<i64>,
    lasts: Lasts,
    weeks_start: i64,
    weeks: u32,
}

impl<'i> Everyone<'i> {
    fn of(a: &Analysis<'i>) -> Everyone<'i> {
        let to = a.window().to;
        let whole = a.over(Window::all(to));
        let authors = &a.index().authors;
        let (until, here) = (a.until(), a.made());
        let mut ranked: Vec<Made> = (0u32..)
            .zip(&whole.made().by)
            .filter(|&(id, m)| m.authored > 0 && !authors.is_bot(AuthorId(id)))
            .filter_map(|(id, m)| {
                let theirs = a.by_author().within(id as usize, &until);
                let first = *a.track().time.get(*theirs.first()? as usize)?;
                Some(Made {
                    person: AuthorId(id),
                    first,
                    last: m.last_authored,
                    commits: m.authored,
                    in_window: here.get(AuthorId(id)).authored,
                })
            })
            .collect();
        ranked.sort_unstable_by_key(|m| (Reverse(m.commits), m.person));
        let first = ranked.iter().map(|m| m.first).min();
        let weeks_start = Step::Week.start(whole.clock(first.unwrap_or(to)));
        let weeks = (whole.clock(to) - weeks_start).div_euclid(7 * DAY).max(0) as u32 + 1;
        Everyone {
            lasts: Lasts::at_end(a),
            window_commits: a.activity().0,
            whole,
            ranked,
            first,
            weeks_start,
            weeks,
        }
    }

    /// The busiest of each Presence by the Window's commits, those with as many by their commits over all time, as places in `ranked`.
    fn busiest_by_state(&self) -> [Vec<usize>; 3] {
        let mut lately: [Vec<(Reverse<u32>, usize)>; 3] = Default::default();
        for (rank, m) in self.ranked.iter().enumerate() {
            if let Some(ranks) = lately.get_mut(place_of(self.lasts.presence(m.person))) {
                ranks.push((Reverse(m.in_window), rank));
            }
        }
        lately.map(|mut ranks| {
            first_few(&mut ranks, EACH_STATE, Ord::cmp);
            ranks.into_iter().map(|(_, rank)| rank).collect()
        })
    }

    fn week(&self, clock: i64) -> u32 {
        let n = (clock - self.weeks_start).div_euclid(7 * DAY).max(0) as u32;
        n.min(self.weeks - 1)
    }

    fn weekly(&self, person: AuthorId) -> (u32, Vec<u32>) {
        let whole = &self.whole;
        let theirs = whole.by_author().within(person.idx(), whole.span());
        let mut weeks = theirs
            .iter()
            .filter_map(|&p| whole.track().time.get(p as usize))
            .map(|&t| self.week(whole.clock(t)))
            .peekable();
        let from = weeks.peek().copied().unwrap_or(0);
        let mut counts: Vec<u32> = Vec::new();
        for week in weeks {
            let at = (week - from) as usize;
            if at >= counts.len() {
                counts.resize(at + 1, 0);
            }
            add(&mut counts, at);
        }
        (from, counts)
    }

    fn lives(&self, input: &Input<'_>, label: &str, people: &[Made]) -> Vec<Life> {
        let index = input.index;
        let cx = input.context(label);
        let ids: Vec<AuthorId> = people.iter().map(|m| m.person).collect();
        let tops = TopFolders::of(&self.whole, &HashSet::new());
        let mut folders = folders_of(&self.whole, &tops, &ids, FOLDERS_OF_LIFE);
        people
            .iter()
            .map(|m| {
                let (from, counts) = self.weekly(m.person);
                Life {
                    person: cx.person(index, m.person),
                    state: self.lasts.presence(m.person),
                    first: m.first,
                    last: m.last,
                    commits: m.commits,
                    in_window: m.in_window,
                    share: ratio(u64::from(m.in_window), u64::from(self.window_commits)),
                    from,
                    counts,
                    folders: folders.remove(&m.person).unwrap_or_default(),
                }
            })
            .collect()
    }
}

fn place_of(state: Presence) -> usize {
    match state {
        Presence::Active => 0,
        Presence::Quiet => 1,
        Presence::Gone => 2,
    }
}

fn year_of(t: i64) -> i32 {
    Month::of(t).year() as i32
}

struct Layers {
    month_starts: Vec<i64>,
    month_people: Vec<u32>,
    cohorts: Vec<Cohort>,
}

/// The people of each calendar month up to a Window's end, together and by the year each one came in.
struct Present {
    people: Vec<u32>,
    by_year: BTreeMap<i32, Vec<u32>>,
}

fn present(everyone: &Everyone<'_>, from: i64, months: usize) -> Present {
    let whole = &everyone.whole;
    let (track, until) = (whole.track(), whole.span().end);
    let year = |m: &Made| year_of(whole.clock(m.first));
    let first = everyone.ranked.iter().map(year).min().unwrap_or(0);
    let mut came = vec![0usize; whole.index().authors.len()];
    let mut years = 0;
    for m in &everyone.ranked {
        let after = (year(m) - first) as usize;
        years = years.max(after + 1);
        if let Some(slot) = came.get_mut(m.person.idx()) {
            *slot = after;
        }
    }
    let times = track.time.get(..until).unwrap_or_default();
    let start_of = |month: usize| match month {
        0 => 0,
        n if n == months => until,
        n => {
            let start = whole.day_start(Month(from + n as i64).start().div_euclid(DAY));
            times.partition_point(|&t| t < start)
        }
    };
    let rows: Vec<Vec<u32>> = (0..months)
        .into_par_iter()
        .with_min_len(4)
        .map_init(
            || Seen::new(came.len()),
            |seen, month| {
                let mut here = vec![0; years];
                seen.clear();
                let made = track.who.get(start_of(month)..start_of(month + 1));
                for &who in made.unwrap_or_default() {
                    if let Some(p) = Track::person(who).filter(|p| seen.add(p.0)) {
                        add(&mut here, came.get(p.idx()).copied().unwrap_or(0));
                    }
                }
                here
            },
        )
        .collect();
    let by_year = (0..years)
        .map(|n| {
            let counts = rows.iter().map(|row| row.get(n).copied().unwrap_or(0));
            (first + n as i32, counts.collect::<Vec<u32>>())
        })
        .filter(|(_, counts)| counts.iter().any(|&n| n > 0))
        .collect();
    Present {
        people: rows.iter().map(|row| row.iter().sum()).collect(),
        by_year,
    }
}

fn layers(everyone: &Everyone<'_>) -> Layers {
    let clock = |t: i64| everyone.whole.clock(t);
    let to = Month::of(clock(everyone.whole.window().to)).0;
    let Some(first) = everyone.first else {
        return Layers {
            month_starts: Vec::new(),
            month_people: Vec::new(),
            cohorts: Vec::new(),
        };
    };
    let from = Month::of(clock(first)).0;
    let present = present(everyone, from, (to - from).max(0) as usize + 1);
    let mut years: BTreeMap<i32, (u32, u32)> = BTreeMap::new();
    for m in &everyone.ranked {
        let (came, here) = years.entry(year_of(clock(m.first))).or_default();
        *came += 1;
        *here += u32::from(everyone.lasts.is_active(m.person));
    }
    let cohorts = present
        .by_year
        .into_iter()
        .map(|(year, counts)| {
            let (came, here) = years.get(&year).copied().unwrap_or_default();
            let start = counts.iter().position(|&n| n > 0).unwrap_or(0);
            let end = counts.iter().rposition(|&n| n > 0).map_or(0, |n| n + 1);
            Cohort {
                year,
                came,
                here,
                from: start as u32,
                counts: counts.get(start..end).unwrap_or_default().to_vec(),
            }
        })
        .collect();
    Layers {
        month_starts: (from..=to.max(from)).map(|m| Month(m).start()).collect(),
        month_people: present.people,
        cohorts,
    }
}

impl Crowd {
    /// Everyone who made a repository, at the end of a Window: how many are Active, Quiet and Gone, the weekly commits over all the years of the 48 with the most and of the twelve of each Presence who made the most in the Window, who came and left each year, how many of each year's newcomers committed in every month since and are still Active, and the Window's people by how many commits they made.
    pub fn of(input: &Input<'_>, a: &Analysis<'_>, label: &str) -> Crowd {
        let everyone = Everyone::of(a);
        let ranked = &everyone.ranked;
        let mut states = [0u32; 3];
        let named = everyone.busiest_by_state();
        let mut shown: Vec<usize> = (0..BUSIEST)
            .chain(named.iter().flatten().copied())
            .collect();
        shown.sort_unstable();
        shown.dedup();
        let shown: Vec<Made> = shown
            .into_iter()
            .filter_map(|rank| ranked.get(rank).copied())
            .collect();
        let mut years: BTreeMap<i32, (u32, u32)> = BTreeMap::new();
        for m in ranked {
            let state = everyone.lasts.presence(m.person);
            add(&mut states, place_of(state));
            years.entry(year_of(m.first)).or_default().0 += 1;
            if state == Presence::Gone {
                years.entry(year_of(m.last)).or_default().1 += 1;
            }
        }
        let years = match years.keys().next() {
            Some(&first) => (first..=year_of(a.window().to).max(first))
                .map(|year| {
                    let (joined, left) = years.get(&year).copied().unwrap_or_default();
                    YearOfPeople { year, joined, left }
                })
                .collect(),
            None => Vec::new(),
        };
        let mut bands: Vec<PeopleBand> = BANDS
            .iter()
            .map(|&(from, to)| PeopleBand {
                from,
                to,
                people: 0,
                commits: 0,
            })
            .collect();
        for m in ranked.iter().filter(|m| m.in_window > 0) {
            if let Some(b) = bands.iter_mut().find(|b| m.in_window >= b.from) {
                b.people += 1;
                b.commits += m.in_window;
            }
        }
        let layers = layers(&everyone);
        let rest = ranked.get(BUSIEST..).unwrap_or(&[]);
        let [active, quiet, gone] = states;
        let [active_ids, quiet_ids, gone_ids] = named.map(|ranks| {
            ranks
                .into_iter()
                .filter_map(|rank| ranked.get(rank))
                .map(|m| m.person.0)
                .collect()
        });
        Crowd {
            window: label.to_string(),
            people: ranked.len() as u32,
            active,
            quiet,
            gone,
            window_people: ranked.iter().filter(|m| m.in_window > 0).count() as u32,
            window_commits: everyone.window_commits,
            weeks_start: everyone.weeks_start,
            weeks: everyone.weeks,
            lives: everyone.lives(input, label, &shown),
            busiest: ranked.iter().take(BUSIEST).map(|m| m.person.0).collect(),
            by_state: ByState {
                active: active_ids,
                quiet: quiet_ids,
                gone: gone_ids,
            },
            rest: rest
                .first()
                .zip(rest.last())
                .map(|(most, least)| CrowdRest {
                    people: rest.len() as u32,
                    least: least.commits,
                    most: most.commits,
                }),
            years,
            month_starts: layers.month_starts,
            month_people: layers.month_people,
            cohorts: layers.cohorts,
            bands,
        }
    }
}

impl Lives {
    /// The weekly commits over all the years of some people, as `Crowd` gives them for the busiest; ids that made no commit, and Bots, are left out.
    pub fn of(input: &Input<'_>, a: &Analysis<'_>, label: &str, ids: &[AuthorId]) -> Lives {
        let everyone = Everyone::of(a);
        let people: Vec<Made> = ids
            .iter()
            .filter_map(|id| everyone.ranked.iter().find(|m| m.person == *id).copied())
            .collect();
        Lives {
            window: label.to_string(),
            weeks_start: everyone.weeks_start,
            weeks: everyone.weeks,
            lives: everyone.lives(input, label, &people),
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use commitscape_core::Index;
    use commitscape_metrics::Options;

    use super::*;
    use crate::sections::scripted::{self, Script, ANCHOR, ANN, BOB, CAT};

    fn index() -> Index {
        Script::new()
            .commits(12, 800, ANN, &["src/a.rs"])
            .commits(3, 300, BOB, &["src/a.rs", "docs/a.md"])
            .commits(4, 30, CAT, &["src/b.rs"])
            .commit(750, CAT, &["src/b.rs"])
            .index()
    }

    #[test]
    fn everyone_has_a_presence_a_life_and_the_years_they_came_and_left() {
        let index = index();
        let a = Analysis::new(&index, Window::last(365, ANCHOR), Options::default());
        let c = Crowd::of(&scripted::input(&index, &[]), &a, "1y");
        assert_eq!((c.people, c.active, c.quiet, c.gone), (3, 1, 1, 1));
        assert_eq!((c.window_people, c.window_commits), (2, 7));
        let ann = &c.lives[0];
        assert_eq!(ann.person.name, "Ann");
        assert_eq!((ann.commits, ann.in_window, ann.from), (12, 0, 0));
        assert_eq!(ann.counts.iter().sum::<u32>(), 12);
        assert_eq!(ann.counts, [1, 7, 4]);
        let cat = &c.lives[1];
        assert_eq!((cat.commits, cat.in_window, cat.share), (5, 4, 0.571));
        assert_eq!(cat.counts.iter().sum::<u32>(), 5);
        assert_eq!(cat.counts[0], 1);
        assert_eq!(cat.from, 8);
        assert_eq!(c.busiest.len(), 3);
        assert_eq!(c.by_state.active, [cat.person.id]);
        assert_eq!(c.by_state.gone, [ann.person.id]);
        assert_eq!(c.rest, None);
        let years: Vec<(i32, u32, u32)> =
            c.years.iter().map(|y| (y.year, y.joined, y.left)).collect();
        assert_eq!(years, [(2023, 2, 1), (2024, 1, 0), (2025, 0, 0)]);
        let bands: Vec<(u32, u32)> = c.bands.iter().map(|b| (b.people, b.commits)).collect();
        assert_eq!(bands, [(0, 0), (0, 0), (2, 7), (0, 0)]);
    }

    #[test]
    fn each_years_newcomers_are_counted_in_every_month_they_committed() {
        let index = index();
        let a = Analysis::new(&index, Window::all(ANCHOR), Options::default());
        let c = Crowd::of(&scripted::input(&index, &[]), &a, "all");
        let first = &c.cohorts[0];
        assert_eq!(
            (first.year, first.came, first.here, first.from),
            (2023, 2, 1, 0)
        );
        assert_eq!(first.counts.iter().sum::<u32>(), 4);
        assert_eq!(first.counts[0], 1);
        assert_eq!(c.month_people.iter().sum::<u32>(), 5);
        assert_eq!(c.month_starts.len(), c.month_people.len());
        assert_eq!(
            (c.cohorts[1].year, c.cohorts[1].came, c.cohorts[1].here),
            (2024, 1, 0)
        );
    }

    #[test]
    fn each_presence_lists_who_made_the_most_in_the_window_first() {
        let index = Script::new()
            .commits(9, 800, ANN, &["src/a.rs"])
            .commits(2, 40, ANN, &["src/a.rs"])
            .commits(4, 30, BOB, &["src/a.rs"])
            .commits(4, 20, CAT, &["src/b.rs"])
            .commit(700, CAT, &["src/b.rs"])
            .index();
        let names = |days: Option<u32>| {
            let window = days.map_or(Window::all(ANCHOR), |d| Window::last(d, ANCHOR));
            let a = Analysis::new(&index, window, Options::default());
            let c = Crowd::of(&scripted::input(&index, &[]), &a, "range");
            let named: Vec<String> = c
                .by_state
                .active
                .iter()
                .filter_map(|id| c.lives.iter().find(|l| l.person.id == *id))
                .map(|l| l.person.name.clone())
                .collect();
            assert_eq!(c.lives[0].person.name, "Ann");
            named
        };
        assert_eq!(names(None), ["Ann", "Cat", "Bob"]);
        assert_eq!(names(Some(90)), ["Cat", "Bob", "Ann"]);
    }

    #[test]
    fn a_life_can_be_asked_for_by_id() {
        let index = index();
        let a = Analysis::new(&index, Window::last(365, ANCHOR), Options::default());
        let input = scripted::input(&index, &[]);
        let ids = [scripted::id_of(&index, BOB), AuthorId(77)];
        let l = Lives::of(&input, &a, "1y", &ids);
        assert_eq!(l.lives.len(), 1);
        assert_eq!((l.lives[0].commits, l.lives[0].in_window), (3, 3));
        assert_eq!(l.lives[0].folders.len(), 2);
        let none = Script::new().index();
        let a = Analysis::new(&none, Window::all(ANCHOR), Options::default());
        let c = Crowd::of(&scripted::input(&none, &[]), &a, "all");
        assert_eq!((c.people, c.lives.len(), c.years.len()), (0, 0, 0));
    }
}
