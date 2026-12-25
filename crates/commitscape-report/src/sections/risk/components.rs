use std::ops::Range;
use std::sync::Arc;

use commitscape_core::FileId;
use commitscape_metrics::facts::Track;
use commitscape_metrics::quick::QuickMap;
use commitscape_metrics::spread::spans_of;
use commitscape_metrics::Analysis;
use rayon::prelude::*;
use serde::Serialize;

use super::{rounded, Strength, COUPLED_LIMIT, COUPLED_WEAK};
use crate::sections::ground::add;
use crate::sections::releases::{area_of, AREA_DEPTH};

const PIECE: usize = 10_000;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FolderCoupledRow {
    pub first: String,
    pub second: String,
    pub together: u32,
    pub first_commits: u32,
    pub second_commits: u32,
    pub degree: f64,
    pub strength: Strength,
}

/// The folder two levels deep each file of the history counts under, as a place in `names`, which are in order.
struct Components {
    names: Vec<String>,
    of: Vec<u32>,
}

impl Components {
    fn of(a: &Analysis<'_>) -> Arc<Components> {
        a.facts().keep(|| {
            let (index, folders) = (a.index(), a.folders());
            let depth = folders.handed_down(index, 0usize, |depth, _| depth + 1);
            let mut names: Vec<(String, u32)> = (0u32..)
                .zip(&depth)
                .filter(|(_, &depth)| depth <= AREA_DEPTH)
                .map(|(d, _)| (area_of(folders.path(index, d)), d))
                .collect();
            names.sort_unstable();
            let mut place = vec![0u32; folders.len()];
            let mut sorted: Vec<String> = Vec::new();
            for (name, d) in names {
                if sorted.last() != Some(&name) {
                    sorted.push(name);
                }
                if let Some(slot) = place.get_mut(d as usize) {
                    *slot = sorted.len() as u32 - 1;
                }
            }
            for (d, _) in (0u32..).zip(&depth).filter(|(_, &n)| n > AREA_DEPTH) {
                let around = folders.around(d).and_then(|p| place.get(p as usize));
                let around = around.copied().unwrap_or(0);
                if let Some(slot) = place.get_mut(d as usize) {
                    *slot = around;
                }
            }
            let place_of = |f| place.get(folders.of(FileId(f)) as usize).copied();
            let of = (0..index.paths.len() as u32)
                .map(|f| place_of(f).unwrap_or(0))
                .collect();
            Components { names: sorted, of }
        })
    }

    fn name(&self, n: u32) -> String {
        self.names.get(n as usize).cloned().unwrap_or_default()
    }
}

/// The components each commit of a span changed when they are more than one, the count of each one's commits, and that of each pair's.
#[derive(Default)]
struct Together {
    churn: Vec<u32>,
    many: Vec<u32>,
    ends: Vec<u32>,
}

impl Together {
    fn of(a: &Analysis<'_>, components: &Components, span: Range<usize>) -> Together {
        let (index, track) = (a.index(), a.track());
        let mut out = Together {
            churn: vec![0; components.names.len()],
            ..Together::default()
        };
        let mut here: Vec<u32> = Vec::new();
        for p in span {
            let who = track.who.get(p).copied();
            if !track.is_counted(p) || who.and_then(Track::person).is_none() {
                continue;
            }
            here.clear();
            here.extend(
                track
                    .changes(index, p)
                    .iter()
                    .filter_map(|c| components.of.get(c.file.idx()).copied()),
            );
            here.sort_unstable();
            here.dedup();
            for &n in &here {
                add(&mut out.churn, n as usize);
            }
            if here.len() > 1 {
                out.many.extend_from_slice(&here);
                out.ends.push(out.many.len() as u32);
            }
        }
        out
    }

    fn pairs(&self, supported: impl Fn(u32) -> bool) -> QuickMap<(u32, u32), u32> {
        let mut out: QuickMap<(u32, u32), u32> = QuickMap::default();
        let mut kept: Vec<u32> = Vec::new();
        let mut from = 0usize;
        for &end in &self.ends {
            let here = self.many.get(from..end as usize).unwrap_or_default();
            from = end as usize;
            kept.clear();
            kept.extend(here.iter().copied().filter(|&n| supported(n)));
            for (i, &x) in kept.iter().enumerate() {
                for &y in kept.iter().skip(i + 1) {
                    *out.entry((x, y)).or_default() += 1;
                }
            }
        }
        out
    }
}

/// Change Coupling between components: the folders two levels deep (`src/ui/`; a file higher up counts under its own folder, the top level as ``), from the Window's commits people made (Merge and Bulk Commits aside). A folder counts when at least `coupling_support` of those commits changed it, as a file does for file coupling; a pair is kept from the weak degree up, its degree the commits that changed both over those that changed either.
pub fn folder_coupling(a: &Analysis<'_>) -> Vec<FolderCoupledRow> {
    let support = a.options().coupling_support.max(1);
    let components = Components::of(a);
    let parts: Vec<Together> = spans_of(a.span(), PIECE)
        .into_par_iter()
        .map(|span| Together::of(a, &components, span))
        .collect();
    let mut churn = vec![0u32; components.names.len()];
    for part in &parts {
        for (n, own) in churn.iter_mut().zip(&part.churn) {
            *n += own;
        }
    }
    let commits = |n: u32| churn.get(n as usize).copied().unwrap_or(0);
    let mut counted: Vec<QuickMap<(u32, u32), u32>> = parts
        .par_iter()
        .map(|part| part.pairs(|n| commits(n) >= support))
        .collect();
    let mut together = counted.pop().unwrap_or_default();
    for (pair, n) in counted.into_iter().flatten() {
        *together.entry(pair).or_default() += n;
    }
    let mut found: Vec<(f64, u32, (u32, u32))> = together
        .into_iter()
        .filter_map(|((x, y), both)| {
            let either = commits(x) + commits(y) - both;
            let degree = if either == 0 {
                0.0
            } else {
                f64::from(both) / f64::from(either)
            };
            (degree >= COUPLED_WEAK).then_some((degree, both, (x, y)))
        })
        .collect();
    found.sort_unstable_by(|x, y| {
        rounded(y.0)
            .total_cmp(&rounded(x.0))
            .then(y.1.cmp(&x.1))
            .then(x.2.cmp(&y.2))
    });
    found.truncate(COUPLED_LIMIT);
    found
        .into_iter()
        .map(|(degree, together, (x, y))| FolderCoupledRow {
            first: components.name(x),
            second: components.name(y),
            together,
            first_commits: commits(x),
            second_commits: commits(y),
            degree: rounded(degree),
            strength: Strength::of(degree).unwrap_or(Strength::Weak),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use commitscape_metrics::{Options, Window};

    use super::*;
    use crate::sections::scripted::{Script, ANCHOR, ANN, BOB};

    #[test]
    fn folders_that_change_together_are_coupled_from_the_support_up() {
        let index = Script::new()
            .commits(6, 60, ANN, &["src/ui/a.rs", "src/api/b.rs"])
            .commits(2, 40, BOB, &["src/ui/c.rs"])
            .commits(4, 30, BOB, &["docs/x.md", "src/ui/a.rs"])
            .commits(3, 20, ANN, &["lib/z.rs", "src/api/b.rs"])
            .index();
        let a = Analysis::new(&index, Window::all(ANCHOR), Options::default());
        let rows = folder_coupling(&a);
        let found: Vec<(&str, &str, u32, f64)> = rows
            .iter()
            .map(|r| (r.first.as_str(), r.second.as_str(), r.together, r.degree))
            .collect();
        assert_eq!(found, [("src/api/", "src/ui/", 6, 0.4)]);
        assert_eq!(rows[0].strength, Strength::Moderate);
        assert_eq!((rows[0].first_commits, rows[0].second_commits), (9, 12));
    }
}
