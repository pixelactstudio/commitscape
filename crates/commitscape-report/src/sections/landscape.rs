use std::cmp::Reverse;
use std::collections::HashMap;

use commitscape_core::AuthorId;
use commitscape_metrics::facts::{Seen, Track, NONE};
use commitscape_metrics::{Analysis, Owner};
use rayon::prelude::*;
use serde::Serialize;

use super::dirs::Dirs;
use super::ground::{add, ratio, Axis, TopFolders};
use super::places::Places;
use super::releases::{by_day_and_version, rhythm_tags, RowArea};
use super::risk::Periods;
use super::Input;
use crate::api::{before_of, Context, PersonRef, Release};
use crate::over_time::{first_of, BUS_FACTOR_LINE};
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

/// When the people whose first commit on the Mainline, as its author or a Co-author, falls up to a Window's end made it, Bots left out.
pub fn firsts(a: &Analysis<'_>) -> Vec<i64> {
    let authors = &a.index().authors;
    (0u32..)
        .zip(&a.made_until().by)
        .filter(|&(id, m)| m.authored + m.helped > 0 && !authors.is_bot(AuthorId(id)))
        .map(|(_, m)| m.first)
        .collect()
}

impl Numbers {
    /// A Window's commits (Merge Commits aside, Bots counted, as the Overview counts them), the people who made them, those whose first commit falls in it (none for the whole history), and its Lines Changed once they are counted with how many Bulk Commits they leave out.
    pub fn of(a: &Analysis<'_>, firsts: &[i64], lines: bool) -> Numbers {
        let window = a.window();
        let changed = lines.then(|| a.shape().lines_in(a.span()));
        Numbers {
            commits: a.commit_count(),
            people: a.activity().1,
            first_time: if window.from.is_none() {
                0
            } else {
                firsts.iter().filter(|&&t| window.contains(t)).count() as u32
            },
            lines_added: changed.map(|l| l.0),
            lines_removed: changed.map(|l| l.1),
            uncounted_commits: a.commits().bulk as u32,
        }
    }
}

struct Climbed {
    counts: Vec<u32>,
    commits: u32,
}

fn leaders(places: &[Climbed]) -> Vec<Option<usize>> {
    let months = places.first().map_or(0, |p| p.counts.len());
    (0..months)
        .map(|m| {
            places
                .iter()
                .enumerate()
                .map(|(g, t)| (t.counts.get(m).copied().unwrap_or(0), t.commits, g))
                .filter(|&(n, _, _)| n >= LED_COMMITS)
                .max_by(|x, y| x.0.cmp(&y.0).then(x.1.cmp(&y.1)).then(y.2.cmp(&x.2)))
                .map(|(_, _, g)| g)
        })
        .collect()
}

/// When the folder that leads now passed another: the folder with the most counted commits in the last whole month of the Window, when it also led every month back to one another folder led, for two months or more, each with at least five commits. None when it led from the start, when a month in between had no leader, or when the lead changed only last month.
fn passed(places: &Places, axis: &Axis, months: &[Climbed]) -> Option<Passed> {
    let all = leaders(months);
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

fn together(x: &[u32], y: &[u32]) -> u32 {
    let (few, many) = if x.len() < y.len() { (x, y) } else { (y, x) };
    let mut rest = many;
    let mut both = 0;
    for p in few {
        let next = rest.partition_point(|q| q < p);
        rest = rest.get(next..).unwrap_or_default();
        both += u32::from(rest.first() == Some(p));
    }
    both
}

fn busiest(a: &Analysis<'_>, places: &Places, commits: &[u32]) -> Option<Busiest> {
    let mut order: Vec<(u32, usize)> = commits
        .iter()
        .enumerate()
        .map(|(g, &n)| (n, g))
        .filter(|&(n, _)| n > 0)
        .collect();
    order.sort_by_key(|&(n, g)| (Reverse(n), g));
    order.truncate(2);
    let commits = match order.as_slice() {
        [] => return None,
        [(one, _), others @ ..] => others.iter().fold(*one, |sum, (n, g)| {
            let first = order.first().map_or(0, |o| o.1);
            sum + n
                - together(
                    &places.groups.counted(a, first),
                    &places.groups.counted(a, *g),
                )
        }),
    };
    Some(Busiest {
        folders: order.iter().filter_map(|&(_, g)| places.name(g)).collect(),
        commits,
        share: ratio(u64::from(commits), a.commits().counted),
    })
}

impl Hills {
    /// The Window's counted commits over time for each place the work is told in (the ten that carry it, see `Places`), the folders left over together, and what can be said of them. A commit that changed two places counts in both.
    pub fn of(a: &Analysis<'_>, axis: &Axis, places: &Places) -> Hills {
        let by_month = Axis::months(a);
        let groups = &places.groups;
        let drawn: Vec<(Climbed, Vec<u32>, Vec<u32>)> = (0..groups.list.len())
            .into_par_iter()
            .map(|g| {
                let positions = groups.counted(a, g);
                let months = Climbed {
                    counts: by_month.count(&positions),
                    commits: positions.len() as u32,
                };
                let mut days = vec![0; if axis.by_week() { axis.days } else { 0 }];
                if axis.by_week() {
                    for &p in positions.iter() {
                        if let Some(&time) = a.track().time.get(p as usize) {
                            add(&mut days, axis.day(time));
                        }
                    }
                }
                (months, axis.count(&positions), days)
            })
            .collect();
        let most = drawn
            .iter()
            .flat_map(|(_, counts, _)| counts)
            .copied()
            .max()
            .unwrap_or(0);
        let mut months: Vec<Climbed> = Vec::new();
        let mut rows: Vec<Hill> = Vec::new();
        let mut more = None;
        for ((month, counts, days), g) in drawn.into_iter().zip(&groups.list) {
            if rows.len() < places.count {
                rows.push(Hill {
                    path: g.name(),
                    files: g.files,
                    lines: g.lines,
                    commits: month.commits,
                    counts,
                    days,
                });
                months.push(month);
            } else {
                more = Some(MoreHills {
                    folders: places.rest,
                    commits: month.commits,
                    counts,
                    days,
                });
            }
        }
        let commits: Vec<u32> = months.iter().map(|m| m.commits).collect();
        Hills {
            place: String::new(),
            folders: places.folders(),
            commits: a.commits().counted as u32,
            most,
            rows,
            more,
            elsewhere: groups.elsewhere(a),
            passed: passed(places, &by_month, &months),
            busiest: busiest(a, places, &commits),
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
    people: &[AuthorId],
    keep: usize,
) -> HashMap<AuthorId, Vec<RowArea>> {
    let name = |g: usize| tops.groups.list.get(g).map(|g| g.name());
    folders_in(a, tops.numbers(), name, people, keep)
}

/// Each listed person's places in the Window: the places they made the most counted commits in, at most `keep`.
pub fn places_of(
    a: &Analysis<'_>,
    places: &Places,
    people: &[AuthorId],
    keep: usize,
) -> HashMap<AuthorId, Vec<RowArea>> {
    folders_in(a, &places.numbers, |g| places.name(g), people, keep)
}

fn folders_in(
    a: &Analysis<'_>,
    numbers: &[u32],
    name: impl Fn(usize) -> Option<String> + Sync,
    people: &[AuthorId],
    keep: usize,
) -> HashMap<AuthorId, Vec<RowArea>> {
    let dirs = Dirs::of(a);
    let (index, track) = (a.index(), a.track());
    let groups = numbers
        .iter()
        .filter(|&&n| n != NONE)
        .max()
        .map_or(0, |&n| n as usize + 1);
    people
        .par_iter()
        .filter(|&&p| !index.authors.is_bot(p))
        .map_init(
            || Seen::new(groups),
            |here, &person| {
                let mut made = vec![0u32; groups];
                for &p in a.by_author().within(person.idx(), a.span()) {
                    if !track.is_counted(p as usize) {
                        continue;
                    }
                    here.clear();
                    for change in track.changes(index, p as usize) {
                        let folder = dirs.of_file(change.file);
                        let number = folder.and_then(|d| numbers.get(d as usize).copied());
                        if let Some(g) = number.filter(|&g| here.add(g)) {
                            add(&mut made, g as usize);
                        }
                    }
                }
                let mut rows: Vec<(u32, usize)> =
                    made.into_iter().zip(0..).filter(|&(n, _)| n > 0).collect();
                rows.sort_by_key(|&(n, g)| (Reverse(n), g));
                let named = rows
                    .into_iter()
                    .take(keep)
                    .filter_map(|(commits, g)| {
                        Some(RowArea {
                            folder: name(g)?,
                            commits,
                        })
                    })
                    .collect();
                (person, named)
            },
        )
        .collect()
}

/// The people who made the commits of a Window (Merge Commits and Bots aside, each to its author), most commits first and then by number.
pub fn makers(a: &Analysis<'_>) -> Vec<Owner> {
    let authors = &a.index().authors;
    let mut out: Vec<Owner> = (0u32..)
        .zip(&a.made().by)
        .filter(|&(id, m)| m.authored > 0 && !authors.is_bot(AuthorId(id)))
        .map(|(id, m)| Owner {
            author: AuthorId(id),
            commits: m.authored,
        })
        .collect();
    out.sort_unstable_by_key(|o| (Reverse(o.commits), o.author));
    out
}

const OTHERS: u8 = u8::MAX;

fn led(a: &Analysis<'_>, cx: &Context<'_>, months: &Axis) -> Vec<LedMonth> {
    let index = a.index();
    let made = a.made();
    let mut makers = commitscape_metrics::facts::Tally::new(index.authors.len());
    months
        .spans()
        .iter()
        .zip(&months.periods.starts)
        .map(|(span, &start)| {
            makers.clear();
            for &who in a.track().who.get(span.clone()).unwrap_or_default() {
                if let Some(p) = Track::person(who) {
                    makers.add(p);
                }
            }
            let most = makers
                .iter()
                .max_by_key(|o| (o.commits, made.get(o.author).authored, Reverse(o.author)));
            LedMonth {
                start,
                person: most.map(|o| cx.person(index, o.author)),
                commits: most.map_or(0, |o| o.commits),
                of: makers.total(),
            }
        })
        .collect()
}

impl River {
    /// Who made the Window's commits over time (Merge Commits and Bots aside, each to its author): the people with the most, everyone else together, everyone by how many they made, and who made the most in each calendar month (a tie goes to who made more in the Window).
    pub fn of(a: &Analysis<'_>, cx: &Context<'_>, axis: &Axis, places: &Places) -> River {
        let index = a.index();
        let ranked = makers(a);
        let counts: Vec<u32> = ranked.iter().map(|r| r.commits).collect();
        let whole: u32 = counts.iter().sum();
        let (set, held) = bus_factor(&counts);
        let shown = STREAMS.max((set as usize).min(STREAMS_MAX));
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
        let mut drawn: Vec<(u8, u8)> = vec![(OTHERS, OTHERS); index.authors.len()];
        for (n, r) in ranked.iter().enumerate() {
            let band = BANDS.iter().position(|&(from, _)| r.commits >= from);
            if let Some(b) = band.and_then(|b| bands.get_mut(b)) {
                b.people += 1;
                b.commits += r.commits;
            }
            if let Some(slot) = drawn.get_mut(r.author.idx()) {
                *slot = (
                    if n < shown { n as u8 } else { OTHERS },
                    band.map_or(OTHERS, |b| b as u8),
                );
            }
        }
        let mut streams = vec![vec![0u32; axis.len()]; ranked.len().min(shown)];
        let mut others = vec![0u32; axis.len()];
        let mut most = 0;
        for (at, span) in axis.spans().iter().enumerate() {
            let mut in_stream = [0u32; 256];
            let mut in_band = [0u32; 256];
            let mut all = 0;
            for &who in a.track().who.get(span.clone()).unwrap_or_default() {
                let Some(&(stream, band)) = Track::person(who).and_then(|p| drawn.get(p.idx()))
                else {
                    continue;
                };
                all += 1;
                add(&mut in_stream, usize::from(stream));
                add(&mut in_band, usize::from(band));
            }
            most = most.max(all);
            let [.., rest] = in_stream;
            for (row, n) in streams.iter_mut().chain([&mut others]).zip(
                in_stream
                    .iter()
                    .copied()
                    .take(ranked.len().min(shown))
                    .chain([rest]),
            ) {
                if let Some(slot) = row.get_mut(at) {
                    *slot = n;
                }
            }
            for (band, n) in bands.iter_mut().zip(in_band) {
                if let Some(slot) = band.counts.get_mut(at) {
                    *slot = n;
                }
            }
        }
        let lasts = Lasts::at_end(a);
        let top: Vec<AuthorId> = ranked.iter().take(shown).map(|r| r.author).collect();
        let mut folders = places_of(a, places, &top, FOLDERS_OF_PERSON);
        let rest = ranked.get(shown..).unwrap_or(&[]);
        River {
            commits: whole,
            people: ranked.len() as u32,
            most,
            bus_factor: set,
            held,
            rows: ranked
                .iter()
                .zip(streams)
                .map(|(r, counts)| Stream {
                    person: cx.person(index, r.author),
                    state: lasts.presence(r.author),
                    commits: r.commits,
                    share: ratio(u64::from(r.commits), u64::from(whole)),
                    counts,
                    folders: folders.remove(&r.author).unwrap_or_default(),
                })
                .collect(),
            others: (!rest.is_empty()).then(|| OtherStreams {
                people: rest.len() as u32,
                commits: rest.iter().map(|r| r.commits).sum(),
                counts: others,
            }),
            bands,
            led: led(a, cx, &Axis::months(a)),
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
        let places = Places::of(a);
        let firsts = firsts(a);
        let numbers = |a: &Analysis<'_>| Numbers::of(a, &firsts, input.lines_counted);
        let (hills, river) = rayon::join(
            || Hills::of(a, &axis, &places),
            || River::of(a, &cx, &axis, &places),
        );
        Landscape {
            window: label.to_string(),
            from: first_of(a),
            to: a.window().to,
            first_day: axis.first_day,
            periods: axis.told(),
            now: numbers(a),
            before: before_of(a).as_ref().map(numbers),
            hills,
            river,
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
