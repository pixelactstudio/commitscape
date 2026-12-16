use std::collections::{HashMap, HashSet};

use commitscape_core::{AuthorId, Index};
use commitscape_metrics::Mainline;
use serde::Serialize;

pub const DAY: i64 = 86_400;

pub const ACTIVE_DAYS: i64 = 180;

pub const QUIET_DAYS: i64 = 365;

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq, Hash)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum Presence {
    Active,
    Quiet,
    Gone,
}

impl Presence {
    /// Where a person stands at `anchor` from their last default-branch commit: Active within 180 days up to it, Quiet within 365, else Gone (and Gone with no commit at all).
    pub fn at(last: Option<i64>, anchor: i64) -> Presence {
        match last {
            Some(t) if t >= anchor - ACTIVE_DAYS * DAY => Presence::Active,
            Some(t) if t >= anchor - QUIET_DAYS * DAY => Presence::Quiet,
            _ => Presence::Gone,
        }
    }

    pub fn word(self) -> &'static str {
        match self {
            Presence::Active => "active",
            Presence::Quiet => "quiet",
            Presence::Gone => "gone",
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct Lasts {
    pub anchor: i64,
    last: HashMap<AuthorId, i64>,
}

impl Lasts {
    /// Each person's last non-Merge Commit up to the anchor, on the Mainline when `mainline` knows one.
    pub fn of(index: &Index, mainline: &[u8], anchor: i64) -> Lasts {
        Lasts::read(index, mainline, anchor, false)
    }

    /// As `of`, with the commits each person co-authored counted as theirs too: what the People answers say of a person.
    pub fn with_co_authors(index: &Index, mainline: &[u8], anchor: i64) -> Lasts {
        Lasts::read(index, mainline, anchor, true)
    }

    fn read(index: &Index, mainline: &[u8], anchor: i64, co: bool) -> Lasts {
        let on = Mainline::of(mainline);
        let end = index.commits.partition_point(|c| c.time <= anchor);
        let mut last: HashMap<AuthorId, i64> = HashMap::new();
        for (n, c) in index.commits.get(..end).unwrap_or(&[]).iter().enumerate() {
            if c.is_merge() || !on.holds(n) {
                continue;
            }
            let co_authors = if co {
                index.co_authors_of(c)
            } else {
                Vec::new()
            };
            for id in index.author_of(c).into_iter().chain(co_authors) {
                let e = last.entry(id).or_insert(c.time);
                if c.time > *e {
                    *e = c.time;
                }
            }
        }
        Lasts { anchor, last }
    }

    pub fn last(&self, id: AuthorId) -> Option<i64> {
        self.last.get(&id).copied()
    }

    pub fn presence(&self, id: AuthorId) -> Presence {
        Presence::at(self.last(id), self.anchor)
    }

    /// The people who are Active at the anchor, Bots left out.
    pub fn active(&self, index: &Index) -> HashSet<AuthorId> {
        self.last
            .keys()
            .copied()
            .filter(|&id| !index.authors.is_bot(id))
            .filter(|&id| self.presence(id) == Presence::Active)
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_person_is_active_to_180_days_quiet_to_365_and_gone_after() {
        let anchor = 1_000_000_000;
        let at = |days: i64| Presence::at(Some(anchor - days * DAY), anchor);
        assert_eq!(at(0), Presence::Active);
        assert_eq!(at(180), Presence::Active);
        assert_eq!(
            Presence::at(Some(anchor - 180 * DAY - 1), anchor),
            Presence::Quiet
        );
        assert_eq!(at(181), Presence::Quiet);
        assert_eq!(at(365), Presence::Quiet);
        assert_eq!(
            Presence::at(Some(anchor - 365 * DAY - 1), anchor),
            Presence::Gone
        );
        assert_eq!(at(2000), Presence::Gone);
        assert_eq!(Presence::at(None, anchor), Presence::Gone);
    }
}
