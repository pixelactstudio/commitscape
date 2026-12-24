use commitscape_core::AuthorId;
use serde::Serialize;

use crate::analysis::Analysis;
use crate::facts::Track;
use crate::people::{Contributor, Ownership};
use crate::quick::QuickMap;
use crate::spread::{spans_of, spread};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct LinesChanged {
    pub added: u64,
    pub removed: u64,
    pub counted: u32,
    pub uncounted: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Contribution {
    pub author: AuthorId,
    pub commits: u32,
    pub lines: LinesChanged,
    pub areas: u32,
}

impl LinesChanged {
    fn join(&mut self, other: LinesChanged) {
        self.added += other.added;
        self.removed += other.removed;
        self.counted += other.counted;
        self.uncounted += other.uncounted;
    }
}

impl Analysis<'_> {
    /// The Window's Lines Changed of each person with a commit they are counted from (not a Merge or Bulk Commit, not blame-ignored), and how many of its files had them counted.
    pub fn lines_by_person(&self) -> Vec<(AuthorId, LinesChanged)> {
        let index = self.index();
        let (track, files) = (self.track(), self.files());
        let parts = spread(spans_of(self.span(), 40_000), |here| {
            let mut lines: Vec<Option<LinesChanged>> = vec![None; index.authors.len()];
            for p in here {
                let who = track.who.get(p).and_then(|&w| Track::person(w));
                let Some(l) = who
                    .filter(|_| track.flags.get(p) == Some(&0))
                    .and_then(|p| lines.get_mut(p.idx()))
                else {
                    continue;
                };
                let l = l.get_or_insert_default();
                for change in track.changes(index, p) {
                    if files.is_skipped(change.file) {
                        continue;
                    }
                    match change.lines() {
                        Some(d) => {
                            l.added += u64::from(d.added);
                            l.removed += u64::from(d.removed);
                            l.counted += 1;
                        }
                        None => l.uncounted += 1,
                    }
                }
            }
            lines
        });
        let mut parts = parts.into_iter();
        let mut all = parts.next().unwrap_or_default();
        for part in parts {
            for (slot, own) in all.iter_mut().zip(part) {
                if let Some(own) = own {
                    slot.get_or_insert_default().join(own);
                }
            }
        }
        (0u32..)
            .zip(all)
            .filter_map(|(id, l)| Some((AuthorId(id), l?)))
            .collect()
    }

    /// The Window's lines added and removed by each author, by AuthorId, counted as `lines_by_person` counts them; Bots have none.
    pub fn lines_made(&self) -> Vec<(u64, u64)> {
        let (track, shape) = (self.track(), self.shape());
        let mut out = vec![(0u64, 0u64); self.index().authors.len()];
        for p in self.span().clone() {
            let who = track.who.get(p).and_then(|&w| Track::person(w));
            let Some(own) = who.and_then(|w| out.get_mut(w.idx())) else {
                continue;
            };
            if let Some((added, removed)) = shape.lines_at(p) {
                own.0 += added;
                own.1 += removed;
            }
        }
        out
    }
}

impl Ownership {
    /// How many folders each person holds alone, leaving out those inside another they hold.
    pub fn areas(&self) -> QuickMap<AuthorId, u32> {
        let mut out: QuickMap<AuthorId, u32> = QuickMap::default();
        for d in self.held_alone() {
            if let Some(o) = d.owners.first() {
                *out.entry(o.author).or_default() += 1;
            }
        }
        out
    }
}

pub fn combine(
    contributors: &[Contributor],
    ownership: &Ownership,
    lines: &[(AuthorId, LinesChanged)],
) -> Vec<Contribution> {
    let areas = ownership.areas();
    contributors
        .iter()
        .map(|c| Contribution {
            author: c.author,
            commits: c.commits,
            lines: lines
                .binary_search_by_key(&c.author, |(a, _)| *a)
                .ok()
                .and_then(|i| lines.get(i))
                .map(|(_, l)| *l)
                .unwrap_or_default(),
            areas: areas.get(&c.author).copied().unwrap_or(0),
        })
        .collect()
}
