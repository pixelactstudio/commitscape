use std::collections::{BTreeSet, HashMap};

use commitscape_metrics::Analysis;
use serde::Serialize;

use super::{rounded, Strength, COUPLED_LIMIT, COUPLED_WEAK};
use crate::sections::releases::area_of;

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

/// Change Coupling between components: the folders two levels deep (`src/ui/`; a file higher up counts under its own folder, the top level as ``), from the Window's commits people made (Merge and Bulk Commits aside). A folder counts when at least `coupling_support` of those commits changed it, as a file does for file coupling; a pair is kept from the weak degree up, its degree the commits that changed both over those that changed either.
pub fn folder_coupling(a: &Analysis<'_>) -> Vec<FolderCoupledRow> {
    let index = a.index();
    let options = a.options();
    let support = options.coupling_support.max(1);
    let mut touched: Vec<BTreeSet<String>> = Vec::new();
    let mut churn: HashMap<String, u32> = HashMap::new();
    for c in a.window_commits() {
        if c.is_merge() || options.is_bulk(c) || a.person_of(c).is_none() {
            continue;
        }
        let folders: BTreeSet<String> = index
            .changes_of(c)
            .iter()
            .map(|ch| area_of(index.paths.path(ch.file).unwrap_or_default()))
            .collect();
        for f in &folders {
            *churn.entry(f.clone()).or_default() += 1;
        }
        if folders.len() > 1 {
            touched.push(folders);
        }
    }
    let supported = |f: &String| churn.get(f).copied().unwrap_or(0) >= support;
    let mut together: HashMap<(String, String), u32> = HashMap::new();
    for folders in &touched {
        let kept: Vec<&String> = folders.iter().filter(|f| supported(f)).collect();
        for (i, x) in kept.iter().enumerate() {
            for y in kept.iter().skip(i + 1) {
                *together.entry(((*x).clone(), (*y).clone())).or_default() += 1;
            }
        }
    }
    let mut rows: Vec<FolderCoupledRow> = together
        .into_iter()
        .filter_map(|((first, second), both)| {
            let first_commits = churn.get(&first).copied().unwrap_or(0);
            let second_commits = churn.get(&second).copied().unwrap_or(0);
            let either = first_commits + second_commits - both;
            let degree = if either == 0 {
                0.0
            } else {
                f64::from(both) / f64::from(either)
            };
            (degree >= COUPLED_WEAK).then(|| FolderCoupledRow {
                first,
                second,
                together: both,
                first_commits,
                second_commits,
                degree: rounded(degree),
                strength: Strength::of(degree).unwrap_or(Strength::Weak),
            })
        })
        .collect();
    rows.sort_by(|x, y| {
        y.degree
            .total_cmp(&x.degree)
            .then(y.together.cmp(&x.together))
            .then_with(|| x.first.cmp(&y.first))
            .then_with(|| x.second.cmp(&y.second))
    });
    rows.truncate(COUPLED_LIMIT);
    rows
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
