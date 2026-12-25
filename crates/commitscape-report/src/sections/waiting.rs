use std::collections::HashMap;
use std::sync::Arc;

use commitscape_core::{AuthorId, CommitMeta, Oid};
use commitscape_metrics::quick::QuickMap;
use commitscape_metrics::spread::spans;
use commitscape_metrics::{Analysis, ON_MAINLINE};
use rayon::prelude::*;
use serde::Serialize;

use super::ground::DAY;
use super::releases::{by_day_and_version, rhythm_tags};
use super::{kept, Held, Input};
use crate::over_time::first_of;

pub const PATH: &str = "/api/waiting";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct WaitingDays {
    pub window: String,
    pub released: bool,
    pub first_day: i64,
    pub counts: Vec<u32>,
    pub most: u32,
    pub now: u32,
    pub oldest: Option<i64>,
    pub releases: Vec<Shipped>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Shipped {
    pub tag: String,
    pub time: i64,
    pub day: i64,
    pub commits: u32,
    pub days_since: Option<u32>,
}

type Reached = (Vec<i64>, Vec<(Oid, i64)>);

struct Shipment {
    tag: String,
    time: i64,
    arrival: i64,
    taken: u32,
}

/// When a commit reached the default branch: its Main Arrival, or its own time when no Mainline is known. None off the Mainline.
fn arrival_at(input: &Input<'_>, at: usize) -> Option<i64> {
    if input.arrival.is_empty() && input.mainline.is_empty() {
        return input.index.commits.get(at).map(|c| c.time);
    }
    if input.mainline.get(at).copied().unwrap_or(0) & ON_MAINLINE == 0 {
        return None;
    }
    input.arrival.get(at).copied().flatten()
}

/// The moments commits of the Mainline reached the default branch and how many had by each, and the stable releases of the main family on it, each where its commit did.
pub struct Shipping {
    moments: Vec<i64>,
    arrived: Vec<u32>,
    shipped: Vec<Shipment>,
}

impl Shipping {
    /// What `of` gives for a pack's Input, worked out once for a pack that is held.
    pub fn held(input: &Input<'_>, held: &impl Held) -> Arc<Option<Shipping>> {
        kept(held, || Shipping::of(input))
    }

    /// None when no stable release is on the Mainline.
    pub fn of(input: &Input<'_>) -> Option<Shipping> {
        let index = input.index;
        let commit_of: HashMap<&str, Oid> = input
            .release_commits
            .iter()
            .filter_map(|(name, hex)| Some((name.as_str(), Oid::from_hex(hex)?)))
            .collect();
        let mut tags: QuickMap<Oid, (String, i64)> = QuickMap::default();
        for (name, time) in rhythm_tags(input.releases) {
            let Some(&id) = commit_of.get(name.as_str()) else {
                continue;
            };
            let e = tags.entry(id).or_insert_with(|| (name.clone(), time));
            if by_day_and_version((&name, time), (&e.0, e.1)).is_gt() {
                *e = (name, time);
            }
        }
        if tags.is_empty() {
            return None;
        }
        let arrives = |at: usize| arrival_at(input, at).filter(|&t| t <= input.anchor);
        let parts: Vec<Reached> = spans(index.commits.len(), 20_000)
            .into_par_iter()
            .map(|span| {
                let mut arrived = Vec::with_capacity(span.len());
                let mut shipped = Vec::new();
                let commits = index.commits.get(span.clone()).unwrap_or_default();
                for (at, c) in span.zip(commits) {
                    let Some(arrival) = arrives(at) else {
                        continue;
                    };
                    if !c.is_merge() {
                        arrived.push(arrival);
                    }
                    if tags.contains_key(&c.id) {
                        shipped.push((c.id, arrival));
                    }
                }
                (arrived, shipped)
            })
            .collect();
        let mut arrivals = Vec::with_capacity(parts.iter().map(|p| p.0.len()).sum());
        let mut on_mainline = Vec::new();
        for (here, tagged) in parts {
            arrivals.extend_from_slice(&here);
            on_mainline.extend(tagged);
        }
        if on_mainline.is_empty() {
            return None;
        }
        arrivals.par_sort_unstable();
        let mut out = Shipping {
            moments: Vec::new(),
            arrived: Vec::new(),
            shipped: Vec::new(),
        };
        let mut arrived = 0;
        for together in arrivals.chunk_by(|x, y| x == y) {
            arrived += together.len() as u32;
            out.moments.extend(together.first());
            out.arrived.push(arrived);
        }
        for (id, arrival) in on_mainline {
            let taken = out.before(arrival);
            out.shipped
                .extend(tags.remove(&id).map(|(tag, time)| Shipment {
                    tag,
                    time,
                    arrival,
                    taken,
                }));
        }
        let shipped = &mut out.shipped;
        shipped.sort_by(|x, y| x.arrival.cmp(&y.arrival).then(x.time.cmp(&y.time)));
        Some(out)
    }

    fn arrived_by(&self, moments: usize) -> u32 {
        let last = moments.checked_sub(1);
        last.and_then(|n| self.arrived.get(n)).copied().unwrap_or(0)
    }

    fn before(&self, t: i64) -> u32 {
        self.arrived_by(self.moments.partition_point(|&m| m <= t))
    }

    fn newest(&self, t: i64) -> Option<&Shipment> {
        let shipped = self.shipped.partition_point(|s| s.arrival <= t);
        self.shipped.get(shipped.checked_sub(1)?)
    }

    fn base(&self, t: i64) -> u32 {
        self.newest(t).map_or(0, |s| s.taken)
    }

    fn waiting_at(&self, times: impl Iterator<Item = i64>) -> Vec<u32> {
        let mut times = times.peekable();
        let first = times.peek().copied().unwrap_or(i64::MIN);
        let mut passed = self.moments.partition_point(|&m| m <= first);
        times
            .map(|t| {
                let later = self.moments.get(passed..).unwrap_or_default();
                passed += later.iter().take_while(|&&m| m <= t).count();
                self.arrived_by(passed) - self.base(t)
            })
            .collect()
    }

    fn oldest_waiting(&self, t: i64) -> Option<i64> {
        let taken = self
            .newest(t)
            .map_or(0, |s| self.moments.partition_point(|&m| m <= s.arrival));
        self.moments.get(taken).copied().filter(|&m| m <= t)
    }

    /// How many commits waited for a release at `t`: those that had reached the default branch after the newest stable release then on it; all of them before the first.
    pub fn waiting(&self, t: i64) -> u32 {
        self.before(t) - self.base(t)
    }

    /// Of all the stable releases, the first that held a commit, how many have held it since, and how many there are; None while none holds it.
    pub fn holding(&self, input: &Input<'_>, c: &CommitMeta) -> Option<(String, u32, u32)> {
        let at = input.index.commits.partition_point(|d| d.time < c.time);
        let at = at
            + input
                .index
                .commits
                .get(at..)?
                .iter()
                .position(|d| d.id == c.id)?;
        let arrival = arrival_at(input, at)?;
        let before = self.shipped.partition_point(|s| s.arrival < arrival);
        let first = self.shipped.get(before)?;
        let of = self.shipped.len();
        Some((first.tag.clone(), (of - before) as u32, of as u32))
    }

    fn brought_by(&self, input: &Input<'_>, a: &Analysis<'_>, who: AuthorId) -> Vec<u32> {
        let mut out = vec![0; self.shipped.len()];
        if input.index.authors.is_bot(who) {
            return out;
        }
        for &p in a.by_author().of(who.idx()) {
            let at = a.track().at.get(p as usize).map(|&at| at as usize);
            let Some(arrival) = at.and_then(|at| arrival_at(input, at)) else {
                continue;
            };
            let first = self.shipped.partition_point(|s| s.arrival < arrival);
            if let Some(commits) = out.get_mut(first) {
                *commits += 1;
            }
        }
        out
    }

    /// Each release whose tag falls in the Window of `a`, oldest first, with the commits it brought: `who` counts one person's only.
    pub fn releases(
        &self,
        input: &Input<'_>,
        a: &Analysis<'_>,
        who: Option<AuthorId>,
    ) -> Vec<Shipped> {
        let theirs = who.map(|who| self.brought_by(input, a, who));
        let mut taken = 0;
        let mut previous: Option<i64> = None;
        let mut out = Vec::new();
        for (n, s) in self.shipped.iter().enumerate() {
            if a.window().contains(s.time) {
                out.push(Shipped {
                    tag: s.tag.clone(),
                    time: s.time,
                    day: a.day(s.arrival),
                    commits: match &theirs {
                        Some(theirs) => theirs.get(n).copied().unwrap_or(0),
                        None => s.taken - taken,
                    },
                    days_since: previous.and_then(|p| u32::try_from((s.time - p) / DAY).ok()),
                });
            }
            taken = s.taken;
            previous = Some(s.time);
        }
        out
    }
}

impl WaitingDays {
    /// How many commits waited for a stable release at the end of each day of a Window by the Report clock, and the releases that took them. `released` is false, and the rest empty, when no stable release is on the default branch.
    pub fn of(input: &Input<'_>, held: &impl Held, a: &Analysis<'_>, label: &str) -> WaitingDays {
        let to = a.window().to;
        let first_day = a.day(first_of(a));
        let shipping = Shipping::held(input, held);
        let Some(shipping) = &*shipping else {
            return WaitingDays {
                window: label.to_string(),
                released: false,
                first_day,
                counts: Vec::new(),
                most: 0,
                now: 0,
                oldest: None,
                releases: Vec::new(),
            };
        };
        let ends = (first_day..=a.day(to)).map(|d| (a.day_start(d + 1) - 1).min(to));
        let counts = shipping.waiting_at(ends);
        let now = shipping.waiting(to);
        WaitingDays {
            window: label.to_string(),
            released: true,
            first_day,
            most: counts.iter().copied().max().unwrap_or(0),
            counts,
            now,
            oldest: shipping.oldest_waiting(to),
            releases: shipping.releases(input, a, None),
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use commitscape_metrics::{Options, Window};

    use super::*;
    use crate::sections::scripted::{self, Script, ANCHOR, ANN, BOB};
    use crate::sections::Fresh;

    #[test]
    fn commits_pile_up_until_a_stable_release_takes_them() {
        let index = Script::new()
            .commits(3, 9, ANN, &["a.rs"])
            .commit(5, BOB, &["b.rs"])
            .commit(2, BOB, &["b.rs"])
            .index();
        let at = |ago: i64| ANCHOR - ago * DAY;
        let sha = |ago: i64| {
            let c = index.commits.iter().find(|c| c.time == at(ago)).unwrap();
            c.id.to_hex()
        };
        let releases = [
            ("v1.0.0".to_string(), at(7)),
            ("v1.1.0-rc.1".to_string(), at(5)),
            ("v1.1.0".to_string(), at(5)),
        ];
        let commits = [
            ("v1.0.0".to_string(), sha(7)),
            ("v1.1.0-rc.1".to_string(), sha(5)),
            ("v1.1.0".to_string(), sha(5)),
        ];
        let input = Input {
            releases: &releases,
            release_commits: &commits,
            ..scripted::input(&index, &[])
        };
        let a = Analysis::new(&index, Window::last(10, ANCHOR), Options::default());
        let w = WaitingDays::of(&input, &Fresh, &a, "range");
        assert_eq!(w.counts, [0, 1, 2, 0, 0, 0, 0, 0, 1, 1, 1]);
        assert_eq!((w.most, w.now, w.oldest), (2, 1, Some(at(2))));
        let shipped: Vec<(&str, u32, Option<u32>)> = w
            .releases
            .iter()
            .map(|r| (r.tag.as_str(), r.commits, r.days_since))
            .collect();
        assert_eq!(shipped, [("v1.0.0", 3, None), ("v1.1.0", 1, Some(2))]);
        let ann = scripted::id_of(&index, ANN);
        let shipping = Shipping::of(&input).unwrap();
        let hers = shipping.releases(&input, &a, Some(ann));
        assert_eq!((hers[0].commits, hers[1].commits), (3, 0));
        let none = WaitingDays::of(&scripted::input(&index, &[]), &Fresh, &a, "range");
        assert_eq!((none.released, none.counts.len()), (false, 0));
    }

    #[test]
    fn what_waits_and_what_a_release_brought_is_what_a_plain_count_finds() {
        let mut script = Script::new();
        for n in 0..90 {
            let who = if n % 3 == 0 { ANN } else { BOB };
            script = script.commit(100 - n, who, &["a.rs"]);
        }
        let index = script.index();
        for seed in 1..60i64 {
            let mut state = seed;
            let mut roll = |below: i64| {
                state = state
                    .wrapping_mul(6_364_136_223_846_793_005)
                    .wrapping_add(1_442_695_040_888_963_407);
                (state >> 33).rem_euclid(below)
            };
            let mut mainline = Vec::new();
            let mut arrival = Vec::new();
            for c in index.commits.iter() {
                let on = roll(8) > 0;
                mainline.push(if on { ON_MAINLINE } else { 0 });
                arrival.push((on && roll(20) > 0).then(|| c.time + roll(15) * DAY));
            }
            let (mut tagged, mut releases, mut commits) = (Vec::new(), Vec::new(), Vec::new());
            for n in 0..roll(8) {
                let (at, name) = ((n * 12 + roll(6)) as usize, format!("v1.{n}.0"));
                releases.push((name.clone(), index.commits[at].time + roll(3) * DAY));
                commits.push((name, index.commits[at].id.to_hex()));
                tagged.push(at);
            }
            let input = Input {
                releases: &releases,
                release_commits: &commits,
                mainline: &mainline,
                arrival: &arrival,
                ..scripted::input(&index, &[])
            };
            let reached = |at: usize| arrival[at].filter(|&t| t <= ANCHOR);
            let brought: Vec<(i64, AuthorId)> = (0..index.commits.len())
                .filter_map(|at| Some((reached(at)?, index.author_of(&index.commits[at])?)))
                .collect();
            let mut shipped: Vec<(i64, i64, &str)> = tagged
                .iter()
                .zip(&releases)
                .filter_map(|(&at, (name, time))| Some((reached(at)?, *time, name.as_str())))
                .collect();
            shipped.sort_unstable();
            let Some(found) = Shipping::of(&input) else {
                assert!(shipped.is_empty(), "seed {seed}");
                continue;
            };
            for _ in 0..40 {
                let t = ANCHOR - roll(110 * DAY);
                let last = shipped.iter().rev().find(|s| s.0 <= t).map(|s| s.0);
                let waiting = || {
                    let times = brought.iter().map(|b| b.0);
                    times.filter(|&b| b <= t && last.is_none_or(|last| b > last))
                };
                assert_eq!(found.waiting(t), waiting().count() as u32);
                assert_eq!(found.waiting_at([t].into_iter()), [found.waiting(t)]);
                assert_eq!(found.oldest_waiting(t), waiting().min());
            }
            let days: Vec<i64> = (0..110).map(|n| ANCHOR - (110 - n) * DAY).collect();
            let each: Vec<u32> = days.iter().map(|&t| found.waiting(t)).collect();
            assert_eq!(found.waiting_at(days.into_iter()), each);
            let whole = Window {
                from: None,
                to: ANCHOR,
            };
            let a = Analysis::on(&index, &mainline, whole, Options::default());
            let ids = [ANN, BOB].map(|who| Some(scripted::id_of(&index, who)));
            for who in [None].into_iter().chain(ids) {
                let mut from = i64::MIN;
                let mut expected = Vec::new();
                for &(arrival, _, name) in &shipped {
                    let own = brought.iter().filter(|b| b.0 > from && b.0 <= arrival);
                    let own = own.filter(|b| who.is_none_or(|who| who == b.1));
                    expected.push((name.to_string(), own.count() as u32));
                    from = arrival;
                }
                let rows = found.releases(&input, &a, who).into_iter();
                let rows: Vec<(String, u32)> = rows.map(|r| (r.tag, r.commits)).collect();
                assert_eq!(rows, expected, "seed {seed}");
            }
        }
    }
}
