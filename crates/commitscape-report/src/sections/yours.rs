use std::collections::HashSet;

use commitscape_core::AuthorId;
use commitscape_metrics::Analysis;
use serde::Serialize;

use super::ground::{add, ratio, Axis, Nested, TopFolders};
use super::places::Places;
use super::risk::Periods;
use super::waiting::Shipping;
use super::Input;
use crate::api::PersonRef;
use crate::presence::{Lasts, Presence};

pub const PATH: &str = "/api/yours";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Yours {
    pub window: String,
    pub person: PersonRef,
    pub state: Presence,
    pub first_day: i64,
    pub periods: Periods,
    pub commits: u32,
    pub share: f64,
    pub counts: Vec<u32>,
    pub folders: Vec<YoursFolder>,
    pub more: Option<YoursMore>,
    pub releases: Vec<YoursRelease>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct YoursFolder {
    pub path: String,
    pub commits: u32,
    pub counts: Vec<u32>,
    pub days: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct YoursMore {
    pub commits: u32,
    pub counts: Vec<u32>,
    pub days: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct YoursRelease {
    pub tag: String,
    pub commits: u32,
}

impl Yours {
    /// One person's part of what a Window's stored answers draw, along the same periods and under the same folder paths: their commits, those in each place the hills draw, in each Top folder and in the folders right inside it, those in the folders drawn together, and those each release brought. None for an id that is no person or a Bot.
    pub fn of(input: &Input<'_>, a: &Analysis<'_>, label: &str, id: AuthorId) -> Option<Yours> {
        let index = a.index();
        if index.authors.get(id)?.traits.is_bot() {
            return None;
        }
        let cx = input.context(label);
        let axis = Axis::of(a);
        let tops = TopFolders::of(a, &HashSet::new());
        let places = Places::of(a, &HashSet::new());
        let nested = Nested::of(a, &HashSet::new(), &tops, usize::MAX);
        let theirs = nested.groups.tally(a, &axis, Some(id));
        let mut folders: Vec<YoursFolder> = nested
            .groups
            .list
            .iter()
            .zip(theirs.groups)
            .filter(|(_, t)| t.commits > 0)
            .map(|(g, t)| YoursFolder {
                path: g.name(),
                commits: t.commits,
                counts: t.counts,
                days: if tops.groups.list.iter().any(|top| top.path == g.path) {
                    t.days
                } else {
                    Vec::new()
                },
            })
            .collect();
        let mut drawn = places.groups.tally(a, &axis, Some(id)).groups;
        let last = (places.rest > 0).then(|| drawn.pop()).flatten();
        for (place, t) in drawn.into_iter().enumerate() {
            let Some(path) = places.name(place).filter(|_| t.commits > 0) else {
                continue;
            };
            let part = YoursFolder {
                path: path.clone(),
                commits: t.commits,
                counts: t.counts,
                days: t.days,
            };
            match folders.iter_mut().find(|f| f.path == path) {
                Some(known) => *known = part,
                None => folders.push(part),
            }
        }
        let more = last.map(|t| YoursMore {
            commits: t.commits,
            counts: t.counts,
            days: t.days,
        });
        let mut counts = vec![0; axis.len()];
        let (mut made, mut whole) = (0u32, 0u32);
        for c in a.window_commits().filter(|c| !c.is_merge()) {
            let person = a.person_of(c);
            whole += u32::from(person.is_some());
            if person == Some(id) {
                made += 1;
                add(&mut counts, axis.period(c));
            }
        }
        let lasts = Lasts::of(index, a.mainline().bits(), a.window().to);
        Some(Yours {
            window: label.to_string(),
            person: cx.person(index, id),
            state: lasts.presence(id),
            first_day: axis.first_day,
            periods: axis.told(),
            commits: made,
            share: ratio(u64::from(made), u64::from(whole)),
            counts,
            folders,
            more,
            releases: Shipping::of(input)
                .map(|s| s.releases(a, Some(id)))
                .unwrap_or_default()
                .into_iter()
                .map(|r| YoursRelease {
                    tag: r.tag,
                    commits: r.commits,
                })
                .collect(),
        })
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use commitscape_metrics::{Options, Window};

    use super::*;
    use crate::sections::landscape::Landscape;
    use crate::sections::scripted::{self, Script, ANCHOR, ANN, BOB};

    #[test]
    fn a_persons_part_lies_along_the_same_periods_and_paths() {
        let index = Script::new()
            .commits(4, 40, ANN, &["src/a/x.rs", "docs/x.md"])
            .commits(3, 12, BOB, &["src/b/y.rs"])
            .commit(5, ANN, &["src/b/y.rs"])
            .commit(8, BOB, &["tools/z.rs"])
            .lines("tools/z.rs", 5)
            .index();
        let a = Analysis::new(&index, Window::last(60, ANCHOR), Options::default());
        let input = scripted::input(&index, &[]);
        let id = scripted::id_of(&index, ANN);
        let y = Yours::of(&input, &a, "range", id).unwrap();
        let l = Landscape::of(&input, &a, "range");
        assert_eq!(y.periods, l.periods);
        assert_eq!((y.commits, y.share), (5, 0.556));
        assert_eq!(y.counts, l.river.rows[0].counts);
        let part = |path: &str| y.folders.iter().find(|f| f.path == path).map(|f| f.commits);
        assert_eq!(l.hills.place, "");
        assert_eq!(part("src/"), Some(5));
        assert_eq!(part("src/a/"), Some(4));
        assert_eq!(part("src/b/"), Some(1));
        assert_eq!(part("docs/"), Some(4));
        let days = |path: &str| {
            let of = y.folders.iter().find(|f| f.path == path).unwrap();
            of.days.iter().sum::<u32>()
        };
        assert_eq!((days("src/"), days("docs/"), days("src/a/")), (5, 4, 4));
        assert_eq!(y.more, None);
        assert_eq!(Yours::of(&input, &a, "range", AuthorId(99)), None);
    }

    #[test]
    fn the_folders_drawn_together_hold_a_persons_part_of_them_together() {
        let names: Vec<String> = (0..12).map(|n| format!("f{n:02}/a.rs")).collect();
        let mut script = Script::new();
        for (n, name) in names.iter().enumerate() {
            script = script.commits(12 - n as i64, 20, BOB, &[name.as_str()]);
        }
        let index = script.commit(3, ANN, &["f10/a.rs", "f11/a.rs"]).index();
        let a = Analysis::new(&index, Window::last(30, ANCHOR), Options::default());
        let input = scripted::input(&index, &[]);
        let y = Yours::of(&input, &a, "range", scripted::id_of(&index, ANN)).unwrap();
        assert_eq!(y.more.map(|m| m.commits), Some(1));
    }
}
