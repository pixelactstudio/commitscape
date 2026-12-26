use std::cmp::Reverse;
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

impl Pair {
    fn met(&self) -> (u32, u32, u32) {
        (self.first, self.file, self.other)
    }
}

struct Changed {
    churn: Vec<u32>,
    after: Vec<Vec<u32>>,
}

impl Changed {
    fn of(held: &LoadedPack, places: &[u32], span: Range<usize>) -> Changed {
        let index = &held.pack.index;
        let track = held.facts().track(index);
        let files = index.head.len();
        let mut out = Changed {
            churn: vec![0; files],
            after: vec![Vec::new(); files.div_ceil(FILES)],
        };
        let mut here: Vec<u32> = Vec::new();
        for at in span.filter(|&at| track.is_counted(at)) {
            here.clear();
            let changes = track.changes(index, at).iter();
            let changed = changes.filter_map(|c| places.get(c.file.idx()).copied());
            here.extend(changed.filter(|&place| place != NONE));
            here.sort_unstable();
            here.dedup();
            for &file in &here {
                if let Some(own) = out.churn.get_mut(file as usize) {
                    *own += 1;
                }
            }
            if here.len() > COUPLED_FILES {
                continue;
            }
            let mut rest = here.as_slice();
            while let Some((&file, others @ [_, ..])) = rest.split_first() {
                if let Some(after) = out.after.get_mut(file as usize / FILES) {
                    after.extend_from_slice(&[file, at as u32, others.len() as u32]);
                    after.extend_from_slice(others);
                }
                rest = others;
            }
        }
        out
    }
}

struct After<'a> {
    file: u32,
    commit: u32,
    others: &'a [u32],
}

fn pairs_of(changed: &[Changed], met: &mut Met, part: usize, mut each: impl FnMut(Pair)) {
    let mut lists: Vec<After<'_>> = Vec::new();
    for changed in changed {
        let mut rest = changed
            .after
            .get(part)
            .map(Vec::as_slice)
            .unwrap_or_default();
        while let Some((&[file, commit, many], after)) = rest.split_first_chunk() {
            let (others, next) = after.split_at_checked(many as usize).unwrap_or_default();
            lists.push(After {
                file,
                commit,
                others,
            });
            rest = next;
        }
    }
    let by_file = lists.iter().map(|after| Some(after.file % FILES as u32));
    let by_file = Postings::by_key(FILES, by_file);
    let mut firsts: Vec<(u32, usize)> = Vec::new();
    for own in 0..FILES {
        firsts.clear();
        let after = by_file.of(own).iter();
        for after in after.filter_map(|&at| lists.get(at as usize)) {
            let before = met.len();
            met.meet(after.others);
            if met.len() > before {
                firsts.push((after.commit, met.len() - before));
            }
        }
        let file = (part * FILES + own) as u32;
        let mut firsts = firsts.iter();
        let (mut first, mut left) = (NONE, 0);
        met.drain(|other, times| {
            if left == 0 {
                (first, left) = firsts.next().copied().unwrap_or((NONE, usize::MAX));
            }
            left -= 1;
            each(Pair {
                file,
                other,
                times,
                first,
            });
        });
    }
}

/// The files each file at HEAD changes with, as `gitCoupling` found them: its tree position, how often together and a Jaccard degree in thousandths, from commits of a few files that count.
pub fn coupling(held: &LoadedPack) -> serde_json::Result<Vec<u8>> {
    coupling_within(held, PAIRS_MAX)
}

/// The same from the first `room` pairs only, pairs being met commit by commit and in the order of their files in each.
pub fn coupling_within(held: &LoadedPack, room: usize) -> serde_json::Result<Vec<u8>> {
    let index = &held.pack.index;
    let files = index.head.len();
    let mut places = vec![NONE; index.paths.len()];
    let rows = held.facts().listing(index).rows.iter();
    for (place, &row) in (0u32..).zip(rows) {
        let file = index.head.get(row as usize).map(|h| h.file.idx());
        if let Some(slot) = file.and_then(|file| places.get_mut(file)) {
            *slot = place;
        }
    }
    let pieces = held.facts().track(index).pieces(COMMITS).into_par_iter();
    let changed: Vec<Changed> = pieces
        .map(|span| Changed::of(held, &places, span))
        .collect();
    let mut churn = vec![0; files];
    for changed in &changed {
        for (all, own) in churn.iter_mut().zip(&changed.churn) {
            *all += own;
        }
    }
    let churn = |file: u32| churn.get(file as usize).copied().unwrap_or(0);
    let parts = || (0..files.div_ceil(FILES)).into_par_iter();
    let counted = parts().map_init(
        || Met::new(files),
        |met, part| {
            let (mut many, mut often) = (0, Vec::new());
            pairs_of(&changed, met, part, |pair| {
                many += 1;
                if pair.times >= COUPLED_MIN {
                    often.push(pair);
                }
            });
            (many, often)
        },
    );
    let (many, often): (Vec<usize>, Vec<Vec<Pair>>) = counted.unzip();
    let mut pairs = often.concat();
    if many.iter().sum::<usize>() > room {
        let met = parts().map_init(
            || Met::new(files),
            |met, part| {
                let mut all = Vec::new();
                pairs_of(&changed, met, part, |pair| all.push(pair.met()));
                all
            },
        );
        let mut met: Vec<(u32, u32, u32)> = met.flatten_iter().collect();
        let (_, &mut cut, _) = met.select_nth_unstable(room);
        pairs.retain(|pair| pair.met() < cut);
    }
    let (by_file, by_other) = rayon::join(
        || Postings::by_key(files, pairs.iter().map(|pair| Some(pair.file))),
        || Postings::by_key(files, pairs.iter().map(|pair| Some(pair.other))),
    );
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
                let either = churn(pair.file) + churn(pair.other) - pair.times;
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
