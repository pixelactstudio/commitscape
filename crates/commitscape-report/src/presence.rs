use std::collections::HashSet;
use std::sync::Arc;

use commitscape_core::{AuthorId, Index};
use commitscape_metrics::facts::{Facts, Made};
use commitscape_metrics::{Analysis, Mainline};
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
    made: Arc<Made>,
    co_authors: bool,
}

impl Lasts {
    /// Each person's last non-Merge Commit up to the anchor, on the Mainline when `mainline` knows one.
    pub fn of(index: &Index, mainline: &[u8], anchor: i64) -> Lasts {
        let facts = Facts::of(index, Mainline::of(mainline), None);
        let until = facts.track(index).span(None, anchor);
        Lasts {
            anchor,
            made: facts.made(index, &until),
            co_authors: false,
        }
    }

    /// Each person's last non-Merge Commit up to the end of a Window, as `of` finds it.
    pub fn at_end(a: &Analysis<'_>) -> Lasts {
        Lasts {
            anchor: a.window().to,
            made: a.made_until(),
            co_authors: false,
        }
    }

    /// As `at_end`, with the commits each person co-authored counted as theirs too: what the People answers say of a person.
    pub fn with_co_authors(a: &Analysis<'_>) -> Lasts {
        Lasts {
            co_authors: true,
            ..Lasts::at_end(a)
        }
    }

    pub fn last(&self, id: AuthorId) -> Option<i64> {
        let m = self.made.get(id);
        if self.co_authors {
            (m.authored + m.helped > 0).then_some(m.last)
        } else {
            (m.authored > 0).then_some(m.last_authored)
        }
    }

    pub fn presence(&self, id: AuthorId) -> Presence {
        Presence::at(self.last(id), self.anchor)
    }

    pub fn is_active(&self, id: AuthorId) -> bool {
        self.presence(id) == Presence::Active
    }

    /// The people who are Active at the anchor, Bots left out.
    pub fn active(&self, index: &Index) -> HashSet<AuthorId> {
        self.actives(index).collect()
    }

    /// The people who are Active at the anchor by their numbers, Bots left out.
    pub fn actives<'l>(&'l self, index: &'l Index) -> impl Iterator<Item = AuthorId> + 'l {
        (0..index.authors.len() as u32)
            .map(AuthorId)
            .filter(move |&id| self.is_active(id) && !index.authors.is_bot(id))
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
