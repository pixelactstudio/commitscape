use std::collections::{BTreeMap, HashMap, HashSet};

use commitscape_core::{AuthorId, Month};
use commitscape_metrics::{Analysis, Window};
use serde::Serialize;

use super::ground::{add, ratio, TopFolders, DAY};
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
    first: i64,
    last: i64,
    commits: u32,
    in_window: u32,
}

/// Everyone who made a commit on the Mainline up to the Window's end (Merge Commits and Bots aside, each to its author), most commits first.
struct Everyone<'i> {
    whole: Analysis<'i>,
    window_commits: u32,
    made: HashMap<AuthorId, Made>,
    lasts: Lasts,
    weeks_start: i64,
    weeks: u32,
}

impl<'i> Everyone<'i> {
    fn of(input: &Input<'i>, a: &Analysis<'i>) -> Everyone<'i> {
        let window = a.window();
        let whole = Analysis::on(
            input.index,
            input.mainline,
            Window::all(window.to),
            input.options,
        );
        let mut made: HashMap<AuthorId, Made> = HashMap::new();
        let mut window_commits = 0;
        for (c, p) in whole
            .window_commits()
            .filter(|c| !c.is_merge())
            .filter_map(|c| Some((c, whole.person_of(c)?)))
        {
            let inside = u32::from(window.contains(c.time));
            window_commits += inside;
            let e = made.entry(p).or_insert(Made {
                first: c.time,
                last: c.time,
                commits: 0,
                in_window: 0,
            });
            e.first = e.first.min(c.time);
            e.last = e.last.max(c.time);
            e.commits += 1;
            e.in_window += inside;
        }
        let first = made.values().map(|m| m.first).min().unwrap_or(window.to);
        let weeks_start = Step::Week.start(whole.clock(first));
        let weeks = (whole.clock(window.to) - weeks_start)
            .div_euclid(7 * DAY)
            .max(0) as u32
            + 1;
        Everyone {
            lasts: Lasts::of(input.index, input.mainline, window.to),
            whole,
            window_commits,
            made,
            weeks_start,
            weeks,
        }
    }

    fn ranked(&self) -> Vec<(AuthorId, Made)> {
        let mut out: Vec<(AuthorId, Made)> = self.made.iter().map(|(&p, &m)| (p, m)).collect();
        out.sort_by(|x, y| y.1.commits.cmp(&x.1.commits).then(x.0.cmp(&y.0)));
        out
    }

    /// The busiest of each Presence by the Window's commits, those with as many by their commits over all time.
    fn busiest_by_state(&self, ranked: &[(AuthorId, Made)]) -> [Vec<AuthorId>; 3] {
        let mut lately = ranked.to_vec();
        lately.sort_by_key(|x| std::cmp::Reverse(x.1.in_window));
        let mut out: [Vec<AuthorId>; 3] = Default::default();
        for (p, _) in lately {
            if let Some(ids) = out
                .get_mut(place_of(self.lasts.presence(p)))
                .filter(|ids| ids.len() < EACH_STATE)
            {
                ids.push(p);
            }
        }
        out
    }

    fn week(&self, clock: i64) -> u32 {
        let n = (clock - self.weeks_start).div_euclid(7 * DAY).max(0) as u32;
        n.min(self.weeks - 1)
    }

    fn lives(&self, input: &Input<'_>, label: &str, people: &[AuthorId]) -> Vec<Life> {
        let index = input.index;
        let cx = input.context(label);
        let set: HashSet<AuthorId> = people.iter().copied().collect();
        let mut weekly: HashMap<AuthorId, BTreeMap<u32, u32>> = HashMap::new();
        for c in self.whole.window_commits().filter(|c| !c.is_merge()) {
            if let Some(p) = self.whole.person_of(c).filter(|p| set.contains(p)) {
                *weekly
                    .entry(p)
                    .or_default()
                    .entry(self.week(self.whole.clock(c.time)))
                    .or_default() += 1;
            }
        }
        let tops = TopFolders::of(&self.whole, &HashSet::new());
        let mut folders = folders_of(&self.whole, &tops, &set, FOLDERS_OF_LIFE);
        people
            .iter()
            .filter_map(|&p| {
                let m = self.made.get(&p)?;
                let weeks = weekly.get(&p)?;
                let (&from, &to) = (weeks.keys().next()?, weeks.keys().next_back()?);
                Some(Life {
                    person: cx.person(index, p),
                    state: self.lasts.presence(p),
                    first: m.first,
                    last: m.last,
                    commits: m.commits,
                    in_window: m.in_window,
                    share: ratio(u64::from(m.in_window), u64::from(self.window_commits)),
                    from,
                    counts: (from..=to)
                        .map(|w| weeks.get(&w).copied().unwrap_or(0))
                        .collect(),
                    folders: folders.remove(&p).unwrap_or_default(),
                })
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

fn layers(everyone: &Everyone<'_>) -> Layers {
    let clock = |t: i64| everyone.whole.clock(t);
    let to = Month::of(clock(everyone.whole.window().to)).0;
    let Some(first) = everyone.made.values().map(|m| m.first).min() else {
        return Layers {
            month_starts: Vec::new(),
            month_people: Vec::new(),
            cohorts: Vec::new(),
        };
    };
    let from = Month::of(clock(first)).0;
    let months = (to - from).max(0) as usize + 1;
    let mut seen: HashSet<(u32, AuthorId)> = HashSet::new();
    let mut month_people = vec![0u32; months];
    let mut by_year: BTreeMap<i32, Vec<u32>> = BTreeMap::new();
    for c in everyone.whole.window_commits().filter(|c| !c.is_merge()) {
        let Some(p) = everyone.whole.person_of(c) else {
            continue;
        };
        let m = ((Month::of(clock(c.time)).0 - from).max(0) as usize).min(months - 1);
        if !seen.insert((m as u32, p)) {
            continue;
        }
        add(&mut month_people, m);
        let came = everyone.made.get(&p).map_or(c.time, |m| m.first);
        let counts = by_year
            .entry(year_of(clock(came)))
            .or_insert_with(|| vec![0; months]);
        add(counts, m);
    }
    let cohorts = by_year
        .into_iter()
        .map(|(year, counts)| {
            let theirs = everyone
                .made
                .iter()
                .filter(|(_, m)| year_of(clock(m.first)) == year);
            let (mut came, mut here) = (0, 0);
            for (&p, _) in theirs {
                came += 1;
                here += u32::from(everyone.lasts.presence(p) == Presence::Active);
            }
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
        month_people,
        cohorts,
    }
}

impl Crowd {
    /// Everyone who made a repository, at the end of a Window: how many are Active, Quiet and Gone, the weekly commits over all the years of the 48 with the most and of the twelve of each Presence who made the most in the Window, who came and left each year, how many of each year's newcomers committed in every month since and are still Active, and the Window's people by how many commits they made.
    pub fn of(input: &Input<'_>, a: &Analysis<'_>, label: &str) -> Crowd {
        let everyone = Everyone::of(input, a);
        let ranked = everyone.ranked();
        let mut states = [0u32; 3];
        let named = everyone.busiest_by_state(&ranked);
        let listed: HashSet<AuthorId> = named.iter().flatten().copied().collect();
        let mut shown: Vec<AuthorId> = Vec::new();
        for (rank, &(p, _)) in ranked.iter().enumerate() {
            add(&mut states, place_of(everyone.lasts.presence(p)));
            if rank < BUSIEST || listed.contains(&p) {
                shown.push(p);
            }
        }
        let mut years: BTreeMap<i32, (u32, u32)> = BTreeMap::new();
        for (&p, m) in &everyone.made {
            years.entry(year_of(m.first)).or_default().0 += 1;
            if everyone.lasts.presence(p) == Presence::Gone {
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
        for (_, m) in ranked.iter().filter(|(_, m)| m.in_window > 0) {
            if let Some(b) = bands.iter_mut().find(|b| m.in_window >= b.from) {
                b.people += 1;
                b.commits += m.in_window;
            }
        }
        let layers = layers(&everyone);
        let rest = ranked.get(BUSIEST..).unwrap_or(&[]);
        let [active, quiet, gone] = states;
        let [active_ids, quiet_ids, gone_ids] =
            named.map(|ids| ids.into_iter().map(|p| p.0).collect());
        Crowd {
            window: label.to_string(),
            people: ranked.len() as u32,
            active,
            quiet,
            gone,
            window_people: ranked.iter().filter(|(_, m)| m.in_window > 0).count() as u32,
            window_commits: everyone.window_commits,
            weeks_start: everyone.weeks_start,
            weeks: everyone.weeks,
            lives: everyone.lives(input, label, &shown),
            busiest: ranked.iter().take(BUSIEST).map(|(p, _)| p.0).collect(),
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
                    least: least.1.commits,
                    most: most.1.commits,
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
        let everyone = Everyone::of(input, a);
        Lives {
            window: label.to_string(),
            weeks_start: everyone.weeks_start,
            weeks: everyone.weeks,
            lives: everyone.lives(input, label, ids),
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
