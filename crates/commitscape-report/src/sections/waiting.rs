use std::collections::HashMap;
use std::sync::Arc;

use commitscape_core::{AuthorId, CommitMeta, Oid};
use commitscape_metrics::facts::NONE;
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

type Arrival = (i64, u32);

/// The commits of some that reached the default branch, and the tagged ones among them.
type Reached = (Vec<Arrival>, Vec<(Oid, i64)>);

struct Shipment {
    tag: String,
    time: i64,
    arrival: i64,
    taken: usize,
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

/// The commits of the Mainline in the order they reached the default branch, by when they did and the person who made each (`NONE` for a Bot), and the stable releases of the main family on it, each where its commit did.
pub struct Shipping {
    arrived: Vec<i64>,
    makers: Vec<u32>,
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
                        let who = index.author_of(c).filter(|&p| !index.authors.is_bot(p));
                        arrived.push((arrival, who.map_or(NONE, |p| p.0)));
                    }
                    if tags.contains_key(&c.id) {
                        shipped.push((c.id, arrival));
                    }
                }
                (arrived, shipped)
            })
            .collect();
        let mut arrived = Vec::with_capacity(parts.iter().map(|p| p.0.len()).sum());
        let mut on_mainline = Vec::new();
        for (here, tagged) in parts {
            arrived.extend_from_slice(&here);
            on_mainline.extend(tagged);
        }
        if on_mainline.is_empty() {
            return None;
        }
        arrived.par_sort_by_key(|&(time, _)| time);
        let (arrived, makers): (Vec<i64>, Vec<u32>) = arrived.into_iter().unzip();
        let mut shipped: Vec<Shipment> = on_mainline
            .into_iter()
            .filter_map(|(id, arrival)| {
                let (tag, time) = tags.remove(&id)?;
                Some(Shipment {
                    tag,
                    time,
                    arrival,
                    taken: arrived.partition_point(|&t| t <= arrival),
                })
            })
            .collect();
        shipped.sort_by(|x, y| x.arrival.cmp(&y.arrival).then(x.time.cmp(&y.time)));
        Some(Shipping {
            arrived,
            makers,
            shipped,
        })
    }

    fn before(&self, t: i64) -> usize {
        self.arrived.partition_point(|&a| a <= t)
    }

    fn base(&self, t: i64) -> usize {
        let n = self.shipped.partition_point(|s| s.arrival <= t);
        n.checked_sub(1)
            .and_then(|n| self.shipped.get(n))
            .map_or(0, |s| s.taken)
    }

    /// As `waiting`, at each of some moments given in order.
    fn waiting_at(&self, moments: impl Iterator<Item = i64>) -> Vec<u32> {
        let mut moments = moments.peekable();
        let mut before = moments.peek().map_or(0, |&t| self.before(t));
        moments
            .map(|t| {
                let later = self.arrived.get(before..).unwrap_or_default();
                before += later.iter().take_while(|&&a| a <= t).count();
                (before - self.base(t)) as u32
            })
            .collect()
    }

    /// How many commits waited for a release at `t`: those that had reached the default branch after the newest stable release then on it; all of them before the first.
    pub fn waiting(&self, t: i64) -> u32 {
        (self.before(t) - self.base(t)) as u32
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

    /// Each release whose tag falls in the Window of `a`, oldest first, with the commits it brought: `who` counts one person's only.
    pub fn releases(&self, a: &Analysis<'_>, who: Option<AuthorId>) -> Vec<Shipped> {
        let mut from = 0;
        let mut previous: Option<i64> = None;
        let mut out = Vec::new();
        for s in &self.shipped {
            let to = s.taken;
            if a.window().contains(s.time) {
                let brought = self.makers.get(from..to).unwrap_or_default();
                out.push(Shipped {
                    tag: s.tag.clone(),
                    time: s.time,
                    day: a.day(s.arrival),
                    commits: match who {
                        Some(who) => brought.iter().filter(|&&p| p == who.0).count(),
                        None => brought.len(),
                    } as u32,
                    days_since: previous.and_then(|p| u32::try_from((s.time - p) / DAY).ok()),
                });
            }
            from = to;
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
            oldest: (now > 0)
                .then(|| shipping.arrived.get(shipping.base(to)).copied())
                .flatten(),
            releases: shipping.releases(a, None),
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
        let hers = Shipping::of(&input).unwrap().releases(&a, Some(ann));
        assert_eq!((hers[0].commits, hers[1].commits), (3, 0));
        let none = WaitingDays::of(&scripted::input(&index, &[]), &Fresh, &a, "range");
        assert_eq!((none.released, none.counts.len()), (false, 0));
    }
}
