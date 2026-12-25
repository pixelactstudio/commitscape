use std::ops::BitOrAssign;

use super::{arrival_of, earlier, Releasing, Tag};

const NONE: u32 = u32::MAX;

#[derive(Clone, Copy, PartialEq, Eq)]
struct Least {
    off: u32,
    any: u32,
}

impl Default for Least {
    fn default() -> Least {
        Least {
            off: NONE,
            any: NONE,
        }
    }
}

impl BitOrAssign for Least {
    fn bitor_assign(&mut self, other: Least) {
        self.off = self.off.min(other.off);
        self.any = self.any.min(other.any);
    }
}

/// What finds the release a commit first shipped in: the tags by rank, those the list shows by default before all others and each earlier one first; by when they landed, those on the Mainline with the first rank from there on; and for each commit the first rank of those that only its descent tells of.
pub(super) struct Shipped {
    ranked: Vec<usize>,
    landed: Vec<(i64, u32)>,
    reached: Vec<u32>,
}

impl Shipped {
    pub(super) fn of(r: &Releasing<'_, '_>) -> Shipped {
        let placed = r.tags.list.iter().filter(|t| t.at.is_some());
        let mut tags: Vec<&Tag> = placed.collect();
        tags.sort_by(|x, y| r.listed(y).cmp(&r.listed(x)).then_with(|| earlier(x, y)));
        let ranked = || (0u32..).zip(&tags);
        let landed = ranked().filter_map(|(rank, t)| Some((t.arrival?, rank)));
        let mut landed: Vec<(i64, u32)> = landed.collect();
        landed.sort_unstable();
        let mut least = NONE;
        for (_, rank) in landed.iter_mut().rev() {
            least = least.min(*rank);
            *rank = least;
        }
        let marks = ranked().map(|(any, t)| {
            let off = if t.arrival.is_none() { any } else { NONE };
            (t.at, Least { off, any })
        });
        let reached = r.history.as_ref().map(|h| h.carried(marks));
        let reached = reached.unwrap_or_default().into_iter().enumerate();
        let known = |(at, least): (usize, Least)| match arrival_of(r.input, at) {
            Some(_) => least.off,
            None => least.any,
        };
        Shipped {
            reached: reached.map(known).collect(),
            ranked: tags.iter().map(|t| t.n).collect(),
            landed,
        }
    }

    /// The place among the tags of the first stable release of the main family that holds a commit, else of the first tag of any that does.
    pub(super) fn first(&self, at: usize, arrival: Option<i64>) -> Option<usize> {
        let landed = arrival.and_then(|by| {
            let from = self.landed.partition_point(|&(landed, _)| landed < by);
            self.landed.get(from).map(|&(_, rank)| rank)
        });
        let reached = self.reached.get(at).copied().unwrap_or(NONE);
        let rank = landed.unwrap_or(NONE).min(reached);
        self.ranked.get(rank as usize).copied()
    }
}
