use std::collections::HashMap;

use commitscape_core::FileId;
use serde::Serialize;

use crate::analysis::{counts, top_of, Analysis, RANKING_LIMIT};

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct CoupledPair {
    pub first: FileId,
    pub second: FileId,
    pub both: u32,
    pub first_commits: u32,
    pub second_commits: u32,
    pub jaccard: f64,
    pub first_given_second: f64,
    pub second_given_first: f64,
    pub cross_directory: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Coupling {
    pub support: u32,
    pub files: u32,
    pub pair_count: u64,
    pub kept: u64,
    pub pairs: Vec<CoupledPair>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Partner {
    pub file: FileId,
    pub together: u32,
    pub commits: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Partners {
    pub file: FileId,
    pub commits: u32,
    pub support: u32,
    pub partners: Vec<Partner>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct SizeBucket {
    pub from: u32,
    pub to: u32,
    pub commits: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ChangesetSizes {
    pub commits: u32,
    pub buckets: Vec<SizeBucket>,
    pub median: u32,
    pub p90: u32,
    pub p99: u32,
    pub max: u32,
}

const BOUNDS: [u32; 12] = [0, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, u32::MAX];

impl Analysis<'_> {
    pub fn coupling(&self) -> Coupling {
        self.coupled(None, &|_| true, RANKING_LIMIT)
    }

    /// Change Coupling over the commits people made: as `coupling`, with every Bot's commits left out of each file's commits and of the pairs.
    pub fn coupling_by_people(&self) -> Coupling {
        self.coupling_by_people_where(&|_| true, RANKING_LIMIT)
    }

    /// Change Coupling over the commits people made, keeping only the pairs `keep` keeps, the strongest `limit` of them; `pair_count` still counts every pair and `kept` every pair kept.
    pub fn coupling_by_people_where(
        &self,
        keep: &dyn Fn(&CoupledPair) -> bool,
        limit: usize,
    ) -> Coupling {
        let churn = self.people_churn();
        self.coupled(Some(&churn), keep, limit)
    }

    fn people_churn(&self) -> Vec<u32> {
        let index = self.index();
        let options = self.options();
        let mut churn = vec![0u32; index.paths.len()];
        for commit in self.window_commits() {
            if !counts(commit, &options) || self.person_of(commit).is_none() {
                continue;
            }
            for change in index.changes_of(commit) {
                if let Some(n) = churn.get_mut(change.file.idx()) {
                    *n += 1;
                }
            }
        }
        churn
    }

    /// The files that changed with one file, worked out from that file's own commits people made in the Window (merges and Bulk Commits aside): each file at HEAD that was in at least `coupling_support` of them, with how many it was in and how many commits it had itself, most often first. A busy file gets an answer however many other files it changed with.
    pub fn changes_with(&self, file: FileId) -> Partners {
        let index = self.index();
        let options = self.options();
        let support = options.coupling_support.max(1);
        let churn = self.people_churn();
        let mut at_head = vec![false; index.paths.len()];
        for h in self.ranked() {
            if let Some(s) = at_head.get_mut(h.file.idx()) {
                *s = true;
            }
        }
        let mut together: HashMap<FileId, u32> = HashMap::new();
        let mut touched: Vec<FileId> = Vec::new();
        for commit in self.window_commits() {
            if !counts(commit, &options) || self.person_of(commit).is_none() {
                continue;
            }
            let changes = index.changes_of(commit);
            if !changes.iter().any(|c| c.file == file) {
                continue;
            }
            touched.clear();
            touched.extend(
                changes
                    .iter()
                    .map(|c| c.file)
                    .filter(|&f| f != file && at_head.get(f.idx()).copied().unwrap_or(false)),
            );
            touched.sort_unstable();
            touched.dedup();
            for &f in &touched {
                *together.entry(f).or_default() += 1;
            }
        }
        let mut partners: Vec<Partner> = together
            .into_iter()
            .filter(|&(_, n)| n >= support)
            .map(|(f, n)| Partner {
                file: f,
                together: n,
                commits: churn.get(f.idx()).copied().unwrap_or(0),
            })
            .collect();
        partners.sort_by(|a, b| {
            b.together
                .cmp(&a.together)
                .then(a.commits.cmp(&b.commits))
                .then_with(|| self.by_path(a.file, b.file))
        });
        Partners {
            file,
            commits: churn.get(file.idx()).copied().unwrap_or(0),
            support,
            partners,
        }
    }

    fn coupled(
        &self,
        people: Option<&[u32]>,
        keep: &dyn Fn(&CoupledPair) -> bool,
        limit: usize,
    ) -> Coupling {
        let index = self.index();
        let options = self.options();
        let support = options.coupling_support.max(1);
        let churn_of = |file: FileId| match people {
            Some(churn) => churn.get(file.idx()).copied().unwrap_or(0),
            None => self.churn_of(file),
        };

        let mut supported = vec![false; index.paths.len()];
        let mut files = 0u32;
        for h in self.ranked() {
            if churn_of(h.file) >= support {
                if let Some(s) = supported.get_mut(h.file.idx()) {
                    *s = true;
                    files += 1;
                }
            }
        }

        let mut together: HashMap<(FileId, FileId), u32> = HashMap::new();
        let mut touched: Vec<FileId> = Vec::new();
        for commit in self.window_commits() {
            if !counts(commit, &options) || (people.is_some() && self.person_of(commit).is_none()) {
                continue;
            }
            touched.clear();
            touched.extend(
                index
                    .changes_of(commit)
                    .iter()
                    .map(|c| c.file)
                    .filter(|f| supported.get(f.idx()).copied().unwrap_or(false)),
            );
            touched.sort_unstable();
            touched.dedup();
            for (i, &a) in touched.iter().enumerate() {
                for &b in touched.iter().skip(i + 1) {
                    *together.entry((a, b)).or_default() += 1;
                }
            }
        }

        let pair_count = together.len() as u64;
        let mut pairs: Vec<CoupledPair> = together
            .into_iter()
            .map(|((a, b), both)| {
                let (first, second) = match self.by_path(a, b) {
                    std::cmp::Ordering::Greater => (b, a),
                    _ => (a, b),
                };
                let first_commits = churn_of(first);
                let second_commits = churn_of(second);
                let either = first_commits + second_commits - both;
                CoupledPair {
                    first,
                    second,
                    both,
                    first_commits,
                    second_commits,
                    jaccard: ratio(both, either),
                    first_given_second: ratio(both, second_commits),
                    second_given_first: ratio(both, first_commits),
                    cross_directory: directory(index.paths.path(first))
                        != directory(index.paths.path(second)),
                }
            })
            .filter(|p| keep(p))
            .collect();
        let kept = pairs.len() as u64;
        top_of(&mut pairs, limit, |a, b| {
            b.jaccard
                .partial_cmp(&a.jaccard)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then(b.both.cmp(&a.both))
                .then_with(|| self.by_path(a.first, b.first))
                .then_with(|| self.by_path(a.second, b.second))
        });
        Coupling {
            support,
            files,
            pair_count,
            kept,
            pairs,
        }
    }

    pub fn changeset_sizes(&self) -> ChangesetSizes {
        let mut sizes: Vec<u32> = self
            .window_commits()
            .filter(|c| !c.is_merge())
            .map(|c| c.changes_len)
            .collect();
        sizes.sort_unstable();

        let mut buckets = Vec::with_capacity(BOUNDS.len());
        let mut from = 0u32;
        for &to in &BOUNDS {
            let commits = sizes.iter().filter(|&&s| s >= from && s <= to).count() as u32;
            buckets.push(SizeBucket { from, to, commits });
            from = to.saturating_add(1);
        }
        let at = |p: f64| -> u32 {
            let rank = (p * sizes.len() as f64).ceil() as usize;
            sizes.get(rank.saturating_sub(1)).copied().unwrap_or(0)
        };
        ChangesetSizes {
            commits: sizes.len() as u32,
            buckets,
            median: at(0.5),
            p90: at(0.9),
            p99: at(0.99),
            max: sizes.last().copied().unwrap_or(0),
        }
    }
}

fn ratio(part: u32, whole: u32) -> f64 {
    if whole == 0 {
        0.0
    } else {
        part as f64 / whole as f64
    }
}

fn directory(path: Option<&[u8]>) -> &[u8] {
    let path = path.unwrap_or_default();
    match path.iter().rposition(|&b| b == b'/') {
        Some(i) => path.get(..=i).unwrap_or_default(),
        None => &[],
    }
}
