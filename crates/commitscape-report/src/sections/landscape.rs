use std::collections::{HashMap, HashSet};

use commitscape_core::AuthorId;
use commitscape_metrics::Analysis;
use serde::Serialize;

use super::ground::{add, counted, ratio, Axis, Groups, Tallied, TopFolders};
use super::places::Places;
use super::releases::{by_day_and_version, rhythm_tags, RowArea};
use super::risk::Periods;
use super::Input;
use crate::api::{before_of, Context, PersonRef, Release};
use crate::over_time::{first_of, LineRule, BUS_FACTOR_LINE};
use crate::presence::{Lasts, Presence};

pub const PATH: &str = "/api/landscape";

pub const STREAMS: usize = 6;

pub const STREAMS_MAX: usize = 12;

pub const FOLDERS_OF_PERSON: usize = 2;

pub const LED_COMMITS: u32 = 5;

pub const LED_MONTHS: usize = 2;

pub const BANDS: [(u32, Option<u32>); 4] =
    [(101, None), (11, Some(100)), (2, Some(10)), (1, Some(1))];

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Landscape {
    pub window: String,
    pub from: i64,
    pub to: i64,
    pub first_day: i64,
    pub periods: Periods,
    pub now: Numbers,
    pub before: Option<Numbers>,
    pub hills: Hills,
    pub river: River,
    pub releases: Vec<Release>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Numbers {
    pub commits: u32,
    pub people: u32,
    pub first_time: u32,
    pub lines_added: Option<u64>,
    pub lines_removed: Option<u64>,
    pub uncounted_commits: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Hills {
    pub place: String,
    pub folders: u32,
    pub commits: u32,
    pub most: u32,
    pub rows: Vec<Hill>,
    pub more: Option<MoreHills>,
    pub elsewhere: u32,
    pub passed: Option<Passed>,
    pub busiest: Option<Busiest>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Hill {
    pub path: String,
    pub files: u32,
    pub lines: u64,
    pub commits: u32,
    pub counts: Vec<u32>,
    pub days: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct MoreHills {
    pub folders: u32,
    pub commits: u32,
    pub counts: Vec<u32>,
    pub days: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Passed {
    pub folder: String,
    pub other: String,
    pub month: i64,
    pub months: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Busiest {
    pub folders: Vec<String>,
    pub commits: u32,
    pub share: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct River {
    pub commits: u32,
    pub people: u32,
    pub most: u32,
    pub bus_factor: u32,
    pub held: u32,
    pub rows: Vec<Stream>,
    pub others: Option<OtherStreams>,
    pub bands: Vec<CommitBand>,
    pub led: Vec<LedMonth>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Stream {
    pub person: PersonRef,
    pub state: Presence,
    pub commits: u32,
    pub share: f64,
    pub counts: Vec<u32>,
    pub folders: Vec<RowArea>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct OtherStreams {
    pub people: u32,
    pub commits: u32,
    pub counts: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CommitBand {
    pub from: u32,
    pub to: Option<u32>,
    pub people: u32,
    pub commits: u32,
    pub counts: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LedMonth {
    pub start: i64,
    pub person: Option<PersonRef>,
    pub commits: u32,
    pub of: u32,
}

/// When each person made their first commit on the Mainline, as its author or a Co-author, Bots left out.
pub fn firsts(a: &Analysis<'_>) -> HashMap<AuthorId, i64> {
    let mut out: HashMap<AuthorId, i64> = HashMap::new();
    for c in a.history_commits().filter(|c| !c.is_merge()) {
        for p in a.person_of(c).into_iter().chain(a.index().co_authors_of(c)) {
            let e = out.entry(p).or_insert(c.time);
            *e = (*e).min(c.time);
        }
    }
    out
}

impl Numbers {
    /// A Window's commits (Merge Commits aside, Bots counted, as the Overview counts them), the people who made them, those whose first commit falls in it (none for the whole history), and its Lines Changed once they are counted with how many Bulk Commits they leave out.
    pub fn of(a: &Analysis<'_>, firsts: &HashMap<AuthorId, i64>, lines: bool) -> Numbers {
        let window = a.window();
        let rule = LineRule::of(a);
        let options = a.options();
        let (mut added, mut removed, mut uncounted) = (0u64, 0u64, 0u32);
        for c in a.window_commits().filter(|c| !c.is_merge()) {
            uncounted += u32::from(options.is_bulk(c));
            if let Some((x, y)) = lines.then(|| rule.lines(a.index(), c)).flatten() {
                added += x;
                removed += y;
            }
        }
        Numbers {
            commits: a.commit_count(),
            people: a.activity().1,
            first_time: if window.from.is_none() {
                0
            } else {
                firsts.values().filter(|&&t| window.contains(t)).count() as u32
            },
            lines_added: lines.then_some(added),
            lines_removed: lines.then_some(removed),
            uncounted_commits: uncounted,
        }
    }
}

fn leaders(months: &Tallied, places: usize) -> Vec<Option<usize>> {
    let count = months.groups.first().map_or(0, |g| g.counts.len());
    (0..count)
        .map(|m| {
            months
                .groups
                .iter()
                .take(places)
                .enumerate()
                .map(|(g, t)| (t.counts.get(m).copied().unwrap_or(0), t.commits, g))
                .filter(|&(n, _, _)| n >= LED_COMMITS)
                .max_by(|x, y| x.0.cmp(&y.0).then(x.1.cmp(&y.1)).then(y.2.cmp(&x.2)))
                .map(|(_, _, g)| g)
        })
        .collect()
}

/// When the folder that leads now passed another: the folder with the most counted commits in the last whole month of the Window, when it also led every month back to one another folder led, for two months or more, each with at least five commits. None when it led from the start, when a month in between had no leader, or when the lead changed only last month.
fn passed(places: &Places, axis: &Axis, months: &Tallied) -> Option<Passed> {
    let all = leaders(months, places.count);
    let whole = all.get(1..all.len().checked_sub(1)?)?;
    let now = (*whole.last()?)?;
    let run = whole.iter().rev().take_while(|&&l| l == Some(now)).count();
    let before = (*whole.get(whole.len().checked_sub(run + 1)?)?)?;
    if run < LED_MONTHS {
        return None;
    }
    let name = |g: usize| places.name(g);
    Some(Passed {
        folder: name(now)?,
        other: name(before)?,
        month: axis.periods.starts.get(1 + whole.len() - run).copied()?,
        months: run as u32,
    })
}

fn busiest(a: &Analysis<'_>, places: &Places, months: &Tallied) -> Option<Busiest> {
    let mut order: Vec<(u32, usize)> = months
        .groups
        .iter()
        .take(places.count)
        .enumerate()
        .map(|(g, t)| (t.commits, g))
        .filter(|&(n, _)| n > 0)
        .collect();
    order.sort_by(|x, y| y.0.cmp(&x.0).then(x.1.cmp(&y.1)));
    order.truncate(2);
    let two: Vec<usize> = order.iter().map(|&(_, g)| g).collect();
    if two.is_empty() {
        return None;
    }
    let commits = a
        .window_commits()
        .filter(|c| counted(a, c))
        .filter(|c| {
            a.index()
                .changes_of(c)
                .iter()
                .any(|ch| places.groups.of(ch.file).any(|g| two.contains(&g)))
        })
        .count() as u32;
    Some(Busiest {
        folders: two.iter().filter_map(|&g| places.name(g)).collect(),
        commits,
        share: ratio(u64::from(commits), u64::from(months.commits)),
    })
}

impl Hills {
    /// The Window's counted commits over time for each place the work is told in (the ten that carry it, see `Places`), the folders left over together, and what can be said of them. A commit that changed two places counts in both.
    pub fn of(a: &Analysis<'_>, axis: &Axis, places: &Places) -> Hills {
        let by_month = Axis::months(a);
        let months = places.groups.tally(a, &by_month, None);
        let found = places.groups.tally(a, axis, None);
        let most = found
            .groups
            .iter()
            .flat_map(|t| &t.counts)
            .copied()
            .max()
            .unwrap_or(0);
        let mut tallies = found.groups.into_iter();
        let shown = tallies
            .by_ref()
            .take(places.count)
            .enumerate()
            .filter_map(|(row, t)| {
                let g = places.groups.list.get(row)?;
                Some(Hill {
                    path: g.name(),
                    files: g.files,
                    lines: g.lines,
                    commits: t.commits,
                    counts: t.counts,
                    days: t.days,
                })
            })
            .collect();
        Hills {
            place: String::new(),
            folders: places.folders(),
            commits: found.commits,
            most,
            rows: shown,
            more: tallies
                .next()
                .filter(|_| places.rest > 0)
                .map(|t| MoreHills {
                    folders: places.rest,
                    commits: t.commits,
                    counts: t.counts,
                    days: t.days,
                }),
            elsewhere: found.elsewhere,
            passed: passed(places, &by_month, &months),
            busiest: busiest(a, places, &months),
        }
    }
}

/// How many of some people, most commits first, together made more than 80% of the commits, and how many they made.
pub fn bus_factor(commits: &[u32]) -> (u32, u32) {
    let whole: u32 = commits.iter().sum();
    let mut held = 0;
    for (n, c) in commits.iter().enumerate() {
        held += c;
        if f64::from(held) > BUS_FACTOR_LINE * f64::from(whole) {
            return (n as u32 + 1, held);
        }
    }
    (0, 0)
}

/// Each listed person's folders in the Window: the Top folders they made the most counted commits in, at most `keep`.
pub fn folders_of(
    a: &Analysis<'_>,
    tops: &TopFolders,
    people: &HashSet<AuthorId>,
    keep: usize,
) -> HashMap<AuthorId, Vec<RowArea>> {
    folders_in(
        a,
        &tops.groups,
        |g| tops.groups.list.get(g).map(|g| g.name()),
        people,
        keep,
    )
}

/// Each listed person's places in the Window: the places they made the most counted commits in, at most `keep`.
pub fn places_of(
    a: &Analysis<'_>,
    places: &Places,
    people: &HashSet<AuthorId>,
    keep: usize,
) -> HashMap<AuthorId, Vec<RowArea>> {
    folders_in(a, &places.groups, |g| places.name(g), people, keep)
}

fn folders_in(
    a: &Analysis<'_>,
    groups: &Groups,
    name: impl Fn(usize) -> Option<String>,
    people: &HashSet<AuthorId>,
    keep: usize,
) -> HashMap<AuthorId, Vec<RowArea>> {
    let mut by: HashMap<(AuthorId, usize), u32> = HashMap::new();
    let mut touched: Vec<usize> = Vec::new();
    for c in a.window_commits().filter(|c| counted(a, c)) {
        let Some(p) = a.person_of(c).filter(|p| people.contains(p)) else {
            continue;
        };
        touched.clear();
        for ch in a.index().changes_of(c) {
            touched.extend(groups.of(ch.file).filter(|&g| name(g).is_some()));
        }
        touched.sort_unstable();
        touched.dedup();
        for &g in &touched {
            *by.entry((p, g)).or_default() += 1;
        }
    }
    let mut out: HashMap<AuthorId, Vec<(u32, usize)>> = HashMap::new();
    for ((p, g), n) in by {
        out.entry(p).or_default().push((n, g));
    }
    out.into_iter()
        .map(|(p, mut rows)| {
            rows.sort_by(|x, y| y.0.cmp(&x.0).then(x.1.cmp(&y.1)));
            rows.truncate(keep);
            let named = rows
                .into_iter()
                .filter_map(|(commits, g)| {
                    Some(RowArea {
                        folder: name(g)?,
                        commits,
                    })
                })
                .collect();
            (p, named)
        })
        .collect()
}

impl River {
    /// Who made the Window's commits over time (Merge Commits and Bots aside, each to its author): the people with the most, everyone else together, everyone by how many they made, and who made the most in each calendar month (a tie goes to who made more in the Window).
    pub fn of(a: &Analysis<'_>, cx: &Context<'_>, axis: &Axis, places: &Places) -> River {
        let index = a.index();
        let months = Axis::months(a);
        let mut made: HashMap<AuthorId, u32> = HashMap::new();
        let mut by_month: HashMap<(usize, AuthorId), u32> = HashMap::new();
        let mut of_month = vec![0u32; months.len()];
        let mut periods = vec![0u32; axis.len()];
        let commits = || {
            a.window_commits()
                .filter(|c| !c.is_merge())
                .filter_map(|c| Some((c, a.person_of(c)?)))
        };
        for (c, p) in commits() {
            *made.entry(p).or_default() += 1;
            let m = months.period(c);
            *by_month.entry((m, p)).or_default() += 1;
            add(&mut of_month, m);
            add(&mut periods, axis.period(c));
        }
        let mut ranked: Vec<(AuthorId, u32)> = made.iter().map(|(&p, &n)| (p, n)).collect();
        ranked.sort_by(|x, y| y.1.cmp(&x.1).then(x.0.cmp(&y.0)));
        let counts: Vec<u32> = ranked.iter().map(|r| r.1).collect();
        let whole: u32 = counts.iter().sum();
        let (set, held) = bus_factor(&counts);
        let shown = STREAMS.max((set as usize).min(STREAMS_MAX));
        let top: HashMap<AuthorId, usize> = ranked
            .iter()
            .take(shown)
            .enumerate()
            .map(|(i, r)| (r.0, i))
            .collect();
        let band_of = |n: u32| BANDS.iter().position(|&(from, _)| n >= from);
        let mut streams = vec![vec![0u32; axis.len()]; top.len()];
        let mut others = vec![0u32; axis.len()];
        let mut bands: Vec<CommitBand> = BANDS
            .iter()
            .map(|&(from, to)| CommitBand {
                from,
                to,
                people: 0,
                commits: 0,
                counts: vec![0; axis.len()],
            })
            .collect();
        for &(_, n) in &ranked {
            if let Some(b) = band_of(n).and_then(|b| bands.get_mut(b)) {
                b.people += 1;
                b.commits += n;
            }
        }
        for (c, p) in commits() {
            let at = axis.period(c);
            match top.get(&p).and_then(|&i| streams.get_mut(i)) {
                Some(s) => add(s, at),
                None => add(&mut others, at),
            }
            let band = made.get(&p).and_then(|&n| band_of(n));
            if let Some(b) = band.and_then(|b| bands.get_mut(b)) {
                add(&mut b.counts, at);
            }
        }
        let mut led: Vec<Option<(u32, u32, AuthorId)>> = vec![None; months.len()];
        for (&(m, p), &n) in &by_month {
            let whole = made.get(&p).copied().unwrap_or(0);
            if let Some(slot) = led.get_mut(m) {
                let better = slot.is_none_or(|(bn, bw, b)| {
                    n.cmp(&bn).then(whole.cmp(&bw)).then(b.cmp(&p)).is_gt()
                });
                if better {
                    *slot = Some((n, whole, p));
                }
            }
        }
        let lasts = Lasts::of(index, a.mainline().bits(), a.window().to);
        let mut folders = places_of(a, places, &top.keys().copied().collect(), FOLDERS_OF_PERSON);
        let rest = ranked.get(shown..).unwrap_or(&[]);
        River {
            commits: whole,
            people: ranked.len() as u32,
            most: periods.iter().copied().max().unwrap_or(0),
            bus_factor: set,
            held,
            rows: ranked
                .iter()
                .zip(streams)
                .map(|(&(p, n), counts)| Stream {
                    person: cx.person(index, p),
                    state: lasts.presence(p),
                    commits: n,
                    share: ratio(u64::from(n), u64::from(whole)),
                    counts,
                    folders: folders.remove(&p).unwrap_or_default(),
                })
                .collect(),
            others: (!rest.is_empty()).then(|| OtherStreams {
                people: rest.len() as u32,
                commits: rest.iter().map(|r| r.1).sum(),
                counts: others,
            }),
            bands,
            led: led
                .into_iter()
                .zip(&months.periods.starts)
                .zip(of_month)
                .map(|((l, &start), of)| LedMonth {
                    start,
                    person: l.map(|(_, _, p)| cx.person(index, p)),
                    commits: l.map_or(0, |(n, _, _)| n),
                    of,
                })
                .collect(),
        }
    }
}

/// The releases a Window's drawings mark: the stable tags of the main family in it, oldest first.
pub fn releases_in(input: &Input<'_>, a: &Analysis<'_>) -> Vec<Release> {
    let mut out: Vec<Release> = rhythm_tags(input.releases)
        .into_iter()
        .filter(|(_, t)| a.window().contains(*t))
        .map(|(name, time)| Release { name, time })
        .collect();
    out.sort_by(|x, y| by_day_and_version((&x.name, x.time), (&y.name, y.time)));
    out
}

impl Landscape {
    /// What a repository's first page draws at once for a Window: its numbers beside those of the Window before, the hills of its places, the river of its people, and its releases.
    pub fn of(input: &Input<'_>, a: &Analysis<'_>, label: &str) -> Landscape {
        let cx = input.context(label);
        let axis = Axis::of(a);
        let places = Places::of(a, &HashSet::new());
        let firsts = firsts(a);
        let numbers = |a: &Analysis<'_>| Numbers::of(a, &firsts, input.lines_counted);
        Landscape {
            window: label.to_string(),
            from: first_of(a),
            to: a.window().to,
            first_day: axis.first_day,
            periods: axis.told(),
            now: numbers(a),
            before: before_of(a).as_ref().map(numbers),
            hills: Hills::of(a, &axis, &places),
            river: River::of(a, &cx, &axis, &places),
            releases: releases_in(input, a),
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use commitscape_core::Index;
    use commitscape_metrics::{Options, Window};

    use super::*;
    use crate::sections::scripted::{self, Script, ANCHOR, ANN, BOB, CAT, DAN, DAY};

    fn landscape(index: &Index, days: u32) -> Landscape {
        let a = Analysis::new(index, Window::last(days, ANCHOR), Options::default());
        Landscape::of(&scripted::input(index, &[]), &a, "range")
    }

    #[test]
    fn the_window_stands_beside_the_window_before_it() {
        let index = Script::new()
            .commits(3, 50, ANN, &["src/a.rs"])
            .commits(4, 20, ANN, &["src/a.rs"])
            .commits(2, 10, BOB, &["src/b.rs"])
            .index();
        let l = landscape(&index, 30);
        assert_eq!((l.now.commits, l.now.people, l.now.first_time), (6, 2, 1));
        let before = l.before.unwrap();
        assert_eq!(
            (before.commits, before.people, before.first_time),
            (3, 1, 1)
        );
        assert_eq!(before.lines_added, None);
        let a = Analysis::new(&index, Window::all(ANCHOR), Options::default());
        let all = Landscape::of(&scripted::input(&index, &[]), &a, "all");
        assert_eq!(all.before, None);
        assert_eq!(all.now.first_time, 0);
    }

    #[test]
    fn bulk_commits_and_bots_count_as_commits_and_what_lines_leave_out_is_said() {
        let names: Vec<String> = (0..60).map(|n| format!("src/f{n}.rs")).collect();
        let many: Vec<&str> = names.iter().map(String::as_str).collect();
        let index = Script::new()
            .commit(9, ANN, &many)
            .commit(6, ("renovate[bot]", "bot@example.com"), &["src/f1.rs"])
            .commits(2, 4, ANN, &["src/f1.rs"])
            .index();
        let now = landscape(&index, 30).now;
        assert_eq!((now.commits, now.people), (4, 1));
        assert_eq!(now.uncounted_commits, 1);
    }

    #[test]
    fn a_commit_in_two_folders_is_on_both_hills_and_once_in_the_total() {
        let index = Script::new()
            .commits(2, 20, ANN, &["src/a.rs", "tests/a.rs"])
            .commits(3, 9, ANN, &["src/a.rs"])
            .commit(3, ANN, &["README.md"])
            .index();
        let h = landscape(&index, 30).hills;
        assert_eq!((h.commits, h.elsewhere, h.folders), (6, 1, 2));
        assert_eq!(h.rows[0].path, "src/");
        assert_eq!((h.rows[0].commits, h.rows[1].commits), (5, 2));
        assert_eq!((h.rows[1].days[10], h.rows[1].days[11]), (1, 1));
        for row in &h.rows {
            assert_eq!(row.days.iter().sum::<u32>(), row.commits);
        }
        assert_eq!(h.more, None);
        assert_eq!(h.passed, None);
        let busiest = h.busiest.unwrap();
        assert_eq!(busiest.folders, ["src/", "tests/"]);
        assert_eq!((busiest.commits, busiest.share), (5, 0.833));
    }

    #[test]
    fn past_ten_places_the_ten_busiest_are_drawn_and_the_rest_share_a_row() {
        let names: Vec<String> = (0..12).map(|n| format!("f{n:02}/a.rs")).collect();
        let mut script = Script::new();
        for (n, name) in names.iter().enumerate() {
            script = script.commits(12 - n as i64, 20, ANN, &[name.as_str()]);
        }
        let last: Vec<&str> = names.iter().skip(9).map(String::as_str).collect();
        let index = script.commit(3, ANN, &last).index();
        let h = landscape(&index, 30).hills;
        assert_eq!((h.folders, h.rows.len()), (12, 10));
        assert_eq!(h.rows[0].path, "f00/");
        let more = h.more.unwrap();
        assert_eq!((more.folders, more.commits), (2, 4));
        assert_eq!(more.counts.iter().sum::<u32>(), 4);
    }

    #[test]
    fn a_folder_that_led_two_whole_months_after_another_passed_it() {
        let index = Script::new()
            .commits(10, 200, ANN, &["router/a.rs"])
            .commits(10, 170, ANN, &["router/a.rs"])
            .commits(8, 110, ANN, &["router/a.rs"])
            .commits(9, 80, ANN, &["render/a.rs"])
            .commits(9, 50, ANN, &["render/a.rs"])
            .commits(9, 20, ANN, &["render/a.rs"])
            .commits(1, 5, ANN, &["render/a.rs"])
            .index();
        let day = |ago: i64| ANCHOR - ago * DAY;
        let window = Window {
            from: Some(day(200)),
            to: ANCHOR,
        };
        let a = Analysis::new(&index, window, Options::default());
        let l = Landscape::of(&scripted::input(&index, &[]), &a, "range");
        let april = commitscape_core::Month::of(day(80)).start();
        assert_eq!(
            l.hills.passed,
            Some(Passed {
                folder: "render/".into(),
                other: "router/".into(),
                month: april,
                months: 3,
            })
        );
    }

    #[test]
    fn the_river_says_who_made_the_commits_who_led_each_month_and_the_bands() {
        let index = Script::new()
            .commits(12, 28, ANN, &["src/a.rs"])
            .commits(3, 12, BOB, &["docs/a.md"])
            .commit(9, CAT, &["src/b.rs", "docs/a.md"])
            .index();
        let r = landscape(&index, 30).river;
        assert_eq!((r.commits, r.people), (16, 3));
        assert_eq!((r.bus_factor, r.held), (2, 15));
        assert_eq!(r.rows.len(), 3);
        assert_eq!(r.rows[0].person.name, "Ann");
        assert_eq!((r.rows[0].commits, r.rows[0].share), (12, 0.75));
        assert_eq!(r.rows[2].folders.len(), 2);
        assert_eq!(r.others, None);
        let bands: Vec<(u32, u32)> = r.bands.iter().map(|b| (b.people, b.commits)).collect();
        assert_eq!(bands, [(0, 0), (1, 12), (1, 3), (1, 1)]);
        let june = r.led.iter().find(|m| m.of > 0).unwrap();
        assert_eq!(june.person.as_ref().unwrap().name, "Ann");
        assert_eq!((june.commits, june.of), (12, 16));
        assert_eq!(r.led.last().unwrap().person, None);
    }

    #[test]
    fn six_people_stand_beside_the_river_and_the_rest_are_the_others() {
        let index = Script::new()
            .commits(20, 28, ANN, &["src/a.rs"])
            .commits(10, 28, BOB, &["src/a.rs"])
            .commits(8, 28, CAT, &["src/a.rs"])
            .commits(6, 28, DAN, &["src/a.rs"])
            .commits(5, 28, ("Eve", "eve@example.com"), &["src/a.rs"])
            .commits(4, 28, ("Fay", "fay@example.com"), &["src/a.rs"])
            .commits(3, 28, ("Gus", "gus@example.com"), &["src/a.rs"])
            .commits(2, 28, ("Hal", "hal@example.com"), &["src/a.rs"])
            .index();
        let r = landscape(&index, 30).river;
        assert_eq!((r.people, r.rows.len(), r.bus_factor), (8, 6, 5));
        assert_eq!(
            (r.rows[5].person.name.as_str(), r.rows[5].commits),
            ("Fay", 4)
        );
        let others = r.others.unwrap();
        assert_eq!((others.people, others.commits), (2, 5));
    }
}
