use std::cmp::{Ordering, Reverse};
use std::ops::Range;

use commitscape_metrics::facts::{Met, Postings, NONE};
use rayon::prelude::*;

use super::GIT_FORMAT;
use crate::json::{number, write, Object};
use crate::loaded::LoadedPack;

const COUPLED_KEPT: usize = 6;
const COUPLED_MIN: u32 = 3;
const COUPLED_FILES: usize = 30;
const PAIRS_MAX: usize = 1_500_000;

const COMMITS: usize = 3_000;
const FILES: usize = 256;

fn js_round(x: f64) -> f64 {
    let floor = x.floor();
    if x - floor >= 0.5 {
        floor + 1.0
    } else {
        floor
    }
}

#[derive(Clone, Copy)]
struct Pair {
    file: u32,
    other: u32,
    times: u32,
    first: u32,
}

#[derive(Default)]
struct Counted {
    often: Vec<Pair>,
    new: Vec<(u32, u32)>,
}

struct Cut {
    commit: u32,
    kept: Vec<(u32, u32)>,
}

impl Cut {
    fn keeps(&self, pair: &Pair) -> bool {
        match pair.first.cmp(&self.commit) {
            Ordering::Less => true,
            Ordering::Equal => self.kept.contains(&(pair.file, pair.other)),
            Ordering::Greater => false,
        }
    }
}

struct Lists {
    files: usize,
    commits: usize,
    churn: Vec<u32>,
    by_commit: Postings,
    by_file: Postings,
}

struct Reading {
    here: Vec<u32>,
    churn: Vec<u32>,
}

impl Lists {
    fn of(held: &LoadedPack) -> Lists {
        let index = &held.pack.index;
        let track = held.facts().track(index);
        let rows = held.facts().listing(index).rows.iter();
        let mut places = vec![NONE; index.paths.len()];
        for (place, &row) in (0u32..).zip(rows) {
            let file = index.head.get(row as usize).map(|h| h.file.idx());
            if let Some(slot) = file.and_then(|file| places.get_mut(file)) {
                *slot = place;
            }
        }
        let files = index.head.len();
        let place = |file: usize| places.get(file).copied().filter(|&p| p != NONE);
        let reading = || Reading {
            here: Vec::new(),
            churn: vec![0; files],
        };
        let pieces = track.pieces(COMMITS);
        let (by_commit, readings) = Postings::listed(
            pieces.clone(),
            reading,
            |Reading { here, churn }, at, out| {
                if !track.is_counted(at) {
                    return;
                }
                here.clear();
                let changes = track.changes(index, at).iter();
                here.extend(changes.filter_map(|c| place(c.file.idx())));
                here.sort_unstable();
                here.dedup();
                for &file in here.iter() {
                    if let Some(own) = churn.get_mut(file as usize) {
                        *own += 1;
                    }
                }
                if (2..=COUPLED_FILES).contains(&here.len()) {
                    out.extend_from_slice(here);
                }
            },
        );
        let mut churn = vec![0; files];
        for reading in &readings {
            for (all, own) in churn.iter_mut().zip(&reading.churn) {
                *all += own;
            }
        }
        let listed = |(): &mut (), at: usize, out: &mut Vec<u32>| {
            out.extend_from_slice(by_commit.of(at));
        };
        Lists {
            files,
            commits: track.len(),
            churn,
            by_file: Postings::gather(files, pieces, || (), listed),
            by_commit,
        }
    }

    fn listed(&self, commit: u32) -> &[u32] {
        self.by_commit.of(commit as usize)
    }

    fn listed_after(&self, commit: u32, file: u32) -> &[u32] {
        let listed = self.listed(commit);
        let after = listed.iter().filter(|&&other| other <= file).count();
        listed.get(after..).unwrap_or_default()
    }

    fn churn(&self, file: u32) -> u32 {
        self.churn.get(file as usize).copied().unwrap_or(0)
    }

    fn count(&self, met: &mut Met, files: Range<usize>) -> Counted {
        let mut out = Counted::default();
        for file in files {
            let own = file as u32;
            let from = out.new.len();
            for &commit in self.by_file.of(file) {
                let before = met.len();
                met.meet(self.listed_after(commit, own));
                if met.len() > before {
                    out.new.push((commit, (met.len() - before) as u32));
                }
            }
            let mut steps = out.new.get(from..).unwrap_or_default().iter();
            let (mut left, mut first) = (0, NONE);
            met.drain(|other, times| {
                if left == 0 {
                    (first, left) = steps.next().copied().unwrap_or((NONE, u32::MAX));
                }
                left -= 1;
                if times >= COUPLED_MIN {
                    out.often.push(Pair {
                        file: own,
                        other,
                        times,
                        first,
                    });
                }
            });
        }
        out
    }

    fn cut(&self, counted: &[Counted], room: usize) -> Cut {
        let new = || counted.iter().flat_map(|c| &c.new);
        let mut left = room;
        if new().map(|&(_, new)| new as usize).sum::<usize>() > room {
            let mut pairs = vec![0usize; self.commits];
            for &(commit, new) in new() {
                if let Some(all) = pairs.get_mut(commit as usize) {
                    *all += new as usize;
                }
            }
            for (commit, new) in (0u32..).zip(pairs) {
                if new > left {
                    let mut kept = self.first_met(commit);
                    kept.truncate(left);
                    return Cut { commit, kept };
                }
                left -= new;
            }
        }
        Cut {
            commit: NONE,
            kept: Vec::new(),
        }
    }

    fn first_met(&self, commit: u32) -> Vec<(u32, u32)> {
        let mut met = Met::new(self.files);
        let mut out = Vec::new();
        for &file in self.listed(commit) {
            let earlier = self.by_file.of(file as usize).iter();
            for &before in earlier.take_while(|&&c| c < commit) {
                met.meet(self.listed_after(before, file));
            }
            let after = self.listed_after(commit, file).iter();
            let new = after.filter(|&&other| !met.has(other));
            out.extend(new.map(|&other| (file, other)));
            met.drain(|_, _| ());
        }
        out
    }
}

/// The files each file at HEAD changes with, as `gitCoupling` found them: its tree position, how often together and a Jaccard degree in thousandths, from commits of a few files that count.
pub fn coupling(held: &LoadedPack) -> serde_json::Result<Vec<u8>> {
    coupling_within(held, PAIRS_MAX)
}

/// The same from the first `room` pairs only, pairs being met commit by commit and in the order of their files in each.
pub fn coupling_within(held: &LoadedPack, room: usize) -> serde_json::Result<Vec<u8>> {
    let lists = Lists::of(held);
    let files = lists.files;
    let counted: Vec<Counted> = (0..files.div_ceil(FILES))
        .into_par_iter()
        .map_init(
            || Met::new(files),
            |met, n| lists.count(met, n * FILES..((n + 1) * FILES).min(files)),
        )
        .collect();
    let cut = lists.cut(&counted, room);
    let often = counted.iter().flat_map(|c| &c.often);
    let pairs: Vec<Pair> = often.filter(|pair| cut.keeps(pair)).copied().collect();
    let by_file = Postings::by_key(files, pairs.iter().map(|pair| Some(pair.file)));
    let by_other = Postings::by_key(files, pairs.iter().map(|pair| Some(pair.other)));
    let pair = |&n: &u32| pairs.get(n as usize);
    let told = |files: Range<usize>| -> serde_json::Result<Vec<u8>> {
        let mut out: Vec<u8> = Vec::new();
        let mut rows: Vec<(Reverse<(u32, u32)>, u32)> = Vec::new();
        for file in files {
            let after = by_file.of(file).iter().filter_map(pair);
            let before = by_other.of(file).iter().filter_map(pair);
            let near = after.map(|pair| (pair.other, pair));
            let near = near.chain(before.map(|pair| (pair.file, pair)));
            rows.clear();
            rows.extend(near.map(|(other, pair)| {
                let either = lists.churn(pair.file) + lists.churn(pair.other) - pair.times;
                let degree = js_round(f64::from(pair.times) * 1000.0 / f64::from(either));
                (Reverse((degree as u32, pair.times)), other)
            }));
            if rows.is_empty() {
                continue;
            }
            if rows.len() > COUPLED_KEPT {
                rows.select_nth_unstable(COUPLED_KEPT);
                rows.truncate(COUPLED_KEPT);
            }
            rows.sort_unstable();
            out.extend_from_slice(b",\"");
            write(&mut out, &file)?;
            out.extend_from_slice(b"\":");
            let from = out.len();
            for &(Reverse((degree, times)), other) in &rows {
                number(&mut out, other)?;
                number(&mut out, times)?;
                number(&mut out, degree)?;
            }
            if let Some(comma) = out.get_mut(from) {
                *comma = b'[';
            }
            out.push(b']');
        }
        Ok(out)
    };
    let near = (0..files.div_ceil(FILES))
        .into_par_iter()
        .map(|n| told(n * FILES..((n + 1) * FILES).min(files)))
        .collect::<serde_json::Result<Vec<Vec<u8>>>>()?;
    let mut out = Object::default();
    out.put("v", &GIT_FORMAT)?;
    out.fields("of", near)?;
    Ok(out.done())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounding_is_javascripts() {
        assert_eq!(js_round(2.5), 3.0);
        assert_eq!(js_round(2.4999), 2.0);
        assert_eq!(js_round(0.5), 1.0);
        assert_eq!(js_round(333.3333), 333.0);
    }
}
