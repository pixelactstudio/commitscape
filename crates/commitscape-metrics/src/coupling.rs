use std::cmp::Ordering;

use commitscape_core::FileId;
use rayon::prelude::*;
use serde::Serialize;

use crate::analysis::{top_of, Analysis, RANKING_LIMIT};
use crate::facts::{Track, NONE};
use crate::people::each_once;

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

struct Found {
    pair: CoupledPair,
    ranks: (u32, u32),
}

impl Found {
    fn order(&self, other: &Found) -> Ordering {
        other
            .pair
            .jaccard
            .partial_cmp(&self.pair.jaccard)
            .unwrap_or(Ordering::Equal)
            .then(other.pair.both.cmp(&self.pair.both))
            .then(self.ranks.cmp(&other.ranks))
    }
}

struct Best {
    limit: usize,
    found: Vec<Found>,
    full: bool,
}

impl Best {
    fn new(limit: usize) -> Best {
        Best {
            limit,
            found: Vec::new(),
            full: false,
        }
    }

    fn add(&mut self, found: Found) {
        let last = self.limit.checked_sub(1).and_then(|n| self.found.get(n));
        if self.full && last.is_some_and(|l| l.order(&found).is_le()) {
            return;
        }
        self.found.push(found);
        if self.found.len() >= self.limit.saturating_mul(2).max(64) {
            self.cut();
        }
    }

    fn cut(&mut self) {
        top_of(&mut self.found, self.limit, Found::order);
        self.full = self.found.len() >= self.limit;
    }
}

struct Together {
    by: Vec<u32>,
    seen: Vec<u32>,
}

impl Together {
    fn new(files: usize) -> Together {
        Together {
            by: vec![0; files],
            seen: Vec::new(),
        }
    }

    fn add(&mut self, rank: u32) {
        if let Some(n) = self.by.get_mut(rank as usize) {
            if *n == 0 {
                self.seen.push(rank);
            }
            *n += 1;
        }
    }

    fn drain(&mut self) -> impl Iterator<Item = (u32, u32)> + '_ {
        let by = &mut self.by;
        self.seen.drain(..).map(move |rank| {
            let n = by.get_mut(rank as usize).map(std::mem::take);
            (rank, n.unwrap_or(0))
        })
    }
}

impl Analysis<'_> {
    pub fn coupling(&self) -> Coupling {
        self.coupled(false, &|_| true, RANKING_LIMIT)
    }

    /// Change Coupling over the commits people made: as `coupling`, with every Bot's commits left out of each file's commits and of the pairs.
    pub fn coupling_by_people(&self) -> Coupling {
        self.coupling_by_people_where(&|_| true, RANKING_LIMIT)
    }

    /// Change Coupling over the commits people made, keeping only the pairs `keep` keeps, the strongest `limit` of them; `pair_count` still counts every pair and `kept` every pair kept.
    pub fn coupling_by_people_where(
        &self,
        keep: &(dyn Fn(&CoupledPair) -> bool + Sync),
        limit: usize,
    ) -> Coupling {
        self.coupled(true, keep, limit)
    }

    /// The Window's commits by people (Merge and Bulk Commits aside) that changed a file.
    pub fn commits_by_people_on(&self, file: FileId) -> u32 {
        let track = self.track();
        self.by_file()
            .within(file.idx(), self.span())
            .iter()
            .filter(|&&p| self.is_by_people(track, p))
            .count() as u32
    }

    fn is_by_people(&self, track: &Track, position: u32) -> bool {
        let who = track.who.get(position as usize);
        track.is_counted(position as usize) && who.is_some_and(|&w| Track::person(w).is_some())
    }

    /// The files that changed with one file, worked out from that file's own commits people made in the Window (merges and Bulk Commits aside): each file at HEAD that was in at least `coupling_support` of them, with how many it was in and how many commits it had itself, most often first. A busy file gets an answer however many other files it changed with.
    pub fn changes_with(&self, file: FileId) -> Partners {
        let support = self.options().coupling_support.max(1);
        let (track, order, touched) = (
            self.track(),
            self.order(),
            self.facts().touched(self.index()),
        );
        let own = order.rank.get(file.idx()).copied().unwrap_or(NONE);
        let mut together = Together::new(order.files.len());
        for p in each_once(self.by_file().within(file.idx(), self.span())) {
            if self.is_by_people(track, p) {
                for &rank in touched.of(p as usize).iter().filter(|&&r| r != own) {
                    together.add(rank);
                }
            }
        }
        let mut found: Vec<(u32, Partner)> = together
            .drain()
            .filter(|&(_, n)| n >= support)
            .filter_map(|(rank, n)| Some((rank, FileId(*order.files.get(rank as usize)?), n)))
            .map(|(rank, file, together)| {
                let commits = self.commits_by_people_on(file);
                let partner = Partner {
                    file,
                    together,
                    commits,
                };
                (rank, partner)
            })
            .collect();
        found.sort_unstable_by(|(a, x), (b, y)| {
            y.together
                .cmp(&x.together)
                .then(x.commits.cmp(&y.commits))
                .then(a.cmp(b))
        });
        Partners {
            file,
            commits: self.commits_by_people_on(file),
            support,
            partners: found.into_iter().map(|(_, p)| p).collect(),
        }
    }

    fn coupled(
        &self,
        people: bool,
        keep: &(dyn Fn(&CoupledPair) -> bool + Sync),
        limit: usize,
    ) -> Coupling {
        let index = self.index();
        let support = self.options().coupling_support.max(1);
        let (track, tree, order) = (self.track(), self.tree(), self.order());
        let (by_file, touched) = (self.by_file(), self.facts().touched(index));
        let span = self.span();
        let churn = if people {
            self.churned_by_people()
        } else {
            self.churned()
        };
        let commits: Vec<u32> = order
            .files
            .iter()
            .map(|&f| churn.get(f as usize).copied().unwrap_or(0))
            .map(|n| if n >= support { n } else { 0 })
            .collect();
        let commits_of = |rank: u32| commits.get(rank as usize).copied().unwrap_or(0);
        let file_of = |rank: u32| FileId(order.files.get(rank as usize).copied().unwrap_or(NONE));
        let folder: Vec<u32> = order
            .files
            .iter()
            .map(|&f| tree.folder_of(FileId(f)).unwrap_or(NONE))
            .collect();
        let supported: Vec<u32> = (0..commits.len() as u32)
            .filter(|&r| commits_of(r) > 0)
            .collect();

        let parts: Vec<(u64, u64, Best)> = supported
            .par_chunks(128)
            .map_init(
                || Together::new(commits.len()),
                |together, firsts| {
                    let (mut pair_count, mut kept) = (0u64, 0u64);
                    let mut best = Best::new(limit);
                    for &a in firsts {
                        for p in each_once(by_file.within(file_of(a).idx(), span)) {
                            let theirs = !people || self.is_by_people(track, p);
                            if !theirs || !track.is_counted(p as usize) {
                                continue;
                            }
                            let here = touched.of(p as usize);
                            let after = here.partition_point(|&r| r <= a);
                            for &b in here.get(after..).unwrap_or_default() {
                                if commits_of(b) > 0 {
                                    together.add(b);
                                }
                            }
                        }
                        let first_commits = commits_of(a);
                        for (b, both) in together.drain() {
                            pair_count += 1;
                            let second_commits = commits_of(b);
                            let either = first_commits + second_commits - both;
                            let pair = CoupledPair {
                                first: file_of(a),
                                second: file_of(b),
                                both,
                                first_commits,
                                second_commits,
                                jaccard: ratio(both, either),
                                first_given_second: ratio(both, second_commits),
                                second_given_first: ratio(both, first_commits),
                                cross_directory: folder.get(a as usize) != folder.get(b as usize),
                            };
                            if keep(&pair) {
                                kept += 1;
                                best.add(Found {
                                    pair,
                                    ranks: (a, b),
                                });
                            }
                        }
                    }
                    best.cut();
                    (pair_count, kept, best)
                },
            )
            .collect();

        let (mut pair_count, mut kept) = (0, 0);
        let mut found: Vec<Found> = Vec::new();
        for (pairs, keeps, best) in parts {
            pair_count += pairs;
            kept += keeps;
            found.extend(best.found);
        }
        top_of(&mut found, limit, Found::order);
        Coupling {
            support,
            files: supported.len() as u32,
            pair_count,
            kept,
            pairs: found.into_iter().map(|f| f.pair).collect(),
        }
    }

    pub fn changeset_sizes(&self) -> ChangesetSizes {
        let mut sizes: Vec<u32> = self
            .track()
            .size
            .get(self.span().clone())
            .unwrap_or_default()
            .to_vec();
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
