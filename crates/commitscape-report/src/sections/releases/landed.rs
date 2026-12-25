use commitscape_metrics::spread::spans;
use rayon::prelude::*;

use super::{arrival_of, person_of};
use crate::sections::Input;

const PIECE: usize = if cfg!(test) { 7 } else { 4096 };

/// When each person's first commit landed on the Mainline (`i64::MAX` with none), and the first and last landing in each piece of the history.
pub(super) struct Landed {
    pub(super) first: Vec<i64>,
    pieces: Vec<(i64, i64)>,
}

impl Landed {
    pub(super) fn read(input: &Input<'_>) -> Landed {
        let commits = &input.index.commits;
        let nobody = vec![i64::MAX; input.index.authors.len()];
        let parts: Vec<Landed> = spans(commits.len().div_ceil(PIECE), 4)
            .into_par_iter()
            .map(|pieces| {
                let mut out = Landed {
                    first: nobody.clone(),
                    pieces: Vec::with_capacity(pieces.len()),
                };
                for piece in pieces {
                    let here = commits.iter().enumerate().skip(piece * PIECE).take(PIECE);
                    let (mut first, mut last) = (i64::MAX, i64::MIN);
                    for (at, c) in here {
                        let Some(arrival) = arrival_of(input, at) else {
                            continue;
                        };
                        (first, last) = (first.min(arrival), last.max(arrival));
                        let who = person_of(input, c).filter(|_| !c.is_merge());
                        if let Some(own) = who.and_then(|id| out.first.get_mut(id.idx())) {
                            *own = arrival.min(*own);
                        }
                    }
                    out.pieces.push((first, last));
                }
                out
            })
            .collect();
        let mut out = Landed {
            first: nobody,
            pieces: Vec::with_capacity(commits.len().div_ceil(PIECE)),
        };
        for part in parts {
            for (own, first) in out.first.iter_mut().zip(part.first) {
                *own = first.min(*own);
            }
            out.pieces.extend(part.pieces);
        }
        out
    }

    /// The commits that landed after `from` and up to `to`, by when they did.
    pub(super) fn between(&self, input: &Input<'_>, from: Option<i64>, to: i64) -> Vec<usize> {
        let is_later = |t: i64| from.is_none_or(|from| t > from);
        let commits = input.index.commits.len();
        let mut found: Vec<(i64, usize)> = self
            .pieces
            .par_iter()
            .enumerate()
            .filter(|(_, (first, last))| *first <= to && is_later(*last))
            .flat_map_iter(|(piece, _)| {
                let own = piece * PIECE..((piece + 1) * PIECE).min(commits);
                own.filter_map(|at| Some((arrival_of(input, at)?, at)))
                    .filter(|&(arrival, _)| arrival <= to && is_later(arrival))
            })
            .collect();
        found.sort_unstable();
        found.into_iter().map(|(_, at)| at).collect()
    }

    /// The people with a commit that had landed by `by`.
    pub(super) fn people_by(&self, by: i64) -> Vec<bool> {
        self.first.iter().map(|&first| first <= by).collect()
    }
}
