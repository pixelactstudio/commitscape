use std::cmp::{Ordering, Reverse};
use std::ops::Range;
use std::sync::atomic::{self, AtomicU32};

use commitscape_metrics::facts::{Postings, NONE};
use commitscape_metrics::spread::spans;
use rayon::prelude::*;

use super::GIT_FORMAT;
use crate::json::{number, write, Object};
use crate::loaded::LoadedPack;

const COUPLED_KEPT: usize = 6;
const COUPLED_MIN: u32 = 3;
const COUPLED_FILES: usize = 30;
const PAIRS_MAX: usize = 1_500_000;

const PIECE: usize = 2_000;
const FILES: usize = 256;

fn js_round(x: f64) -> f64 {
    let floor = x.floor();
    if x - floor >= 0.5 {
        floor + 1.0
    } else {
        floor
    }
}

fn add(counts: &mut [u32], at: u32) {
    if let Some(n) = counts.get_mut(at as usize) {
        *n += 1;
    }
}

struct Read {
    lists: Vec<u32>,
    pairs: usize,
    churn: Vec<u32>,
    listed: Vec<u32>,
}

impl Read {
    fn of(held: &LoadedPack, place: &[u32], seen: &mut [u32], span: Range<usize>) -> Read {
        let index = &held.pack.index;
        let track = held.facts().track(index);
        let mut out = Read {
            lists: Vec::with_capacity(span.len() * 4),
            pairs: 0,
            churn: vec![0; seen.len()],
            listed: vec![0; seen.len()],
        };
        let mut here: Vec<u32> = Vec::new();
        for at in span.filter(|&at| track.is_counted(at)) {
            here.clear();
            for change in track.changes(index, at) {
                let own = place.get(change.file.idx()).copied().unwrap_or(NONE);
                match seen.get_mut(own as usize) {
                    Some(last) if *last != at as u32 => *last = at as u32,
                    _ => continue,
                }
                add(&mut out.churn, own);
                here.push(own);
            }
            if (2..=COUPLED_FILES).contains(&here.len()) {
                here.sort_unstable();
                here.iter().for_each(|&own| add(&mut out.listed, own));
                out.pairs += here.len() * (here.len() - 1) / 2;
                out.lists.extend_from_slice(&here);
                out.lists.push(NONE);
            }
        }
        out
    }

    fn all(held: &LoadedPack) -> Vec<Read> {
        let index = &held.pack.index;
        let mut place = vec![NONE; index.paths.len()];
        for (at, &row) in (0u32..).zip(&held.facts().listing(index).rows) {
            let file = index.head.get(row as usize).map(|h| h.file.idx());
            if let Some(slot) = file.and_then(|f| place.get_mut(f)) {
                *slot = at;
            }
        }
        let commits = held.facts().track(index).len();
        let piece = commits.div_ceil(4 * rayon::current_num_threads());
        let piece = piece.max(PIECE);
        (0..commits.div_ceil(piece))
            .into_par_iter()
            .map_init(
                || vec![NONE; index.head.len()],
                |seen, n| {
                    Read::of(
                        held,
                        &place,
                        seen,
                        n * piece..((n + 1) * piece).min(commits),
                    )
                },
            )
            .collect()
    }
}

fn summed<'r>(files: usize, parts: impl Iterator<Item = &'r Vec<u32>>) -> Vec<u32> {
    let mut out = vec![0; files];
    for part in parts {
        for (n, own) in out.iter_mut().zip(part) {
            *n += own;
        }
    }
    out
}

struct Lists {
    files: Vec<u32>,
    places: Postings,
}

impl Lists {
    fn of(reads: &[Read], files: usize, is_kept: impl Fn(u32) -> bool + Sync) -> Lists {
        let only = |read: &Read| {
            let mut out: Vec<u32> = Vec::with_capacity(read.lists.len());
            let mut start = 0;
            for &file in &read.lists {
                if file != NONE {
                    out.extend(is_kept(file).then_some(file));
                    continue;
                }
                if out.len() < start + 2 {
                    out.truncate(start);
                } else {
                    out.push(NONE);
                }
                start = out.len();
            }
            out
        };
        let kept: Vec<Vec<u32>> = reads.par_iter().map(only).collect();
        let kept = kept.concat();
        let places = Postings::gather(
            files,
            spans(kept.len(), 20_000),
            || (),
            |(), at, out| out.extend(kept.get(at).filter(|&&file| file != NONE)),
        );
        Lists {
            files: kept,
            places,
        }
    }

    fn after(&self, place: u32) -> &[u32] {
        let rest = self.files.get(place as usize + 1..).unwrap_or_default();
        let end = rest.iter().position(|&file| file == NONE);
        rest.get(..end.unwrap_or(rest.len())).unwrap_or_default()
    }
}

struct Beside {
    times: Vec<u32>,
    met: Vec<u32>,
    many: usize,
}

impl Beside {
    fn new(files: usize) -> Beside {
        Beside {
            times: vec![0; files],
            met: vec![0; files + 1],
            many: 0,
        }
    }

    fn meet(&mut self, files: &[u32]) {
        for &file in files {
            let times = self.times.get_mut(file as usize);
            if let (Some(times), Some(next)) = (times, self.met.get_mut(self.many)) {
                *next = file;
                self.many += usize::from(*times == 0);
                *times += 1;
            }
        }
    }

    fn meet_again(&mut self, files: &[u32]) {
        for &file in files {
            if let Some(times) = self.times.get_mut(file as usize) {
                *times += u32::from(*times != 0);
            }
        }
    }

    fn is_met(&self, file: u32) -> bool {
        self.times.get(file as usize).is_some_and(|&n| n != 0)
    }

    fn drain(&mut self) -> impl Iterator<Item = (u32, u32)> + '_ {
        let many = std::mem::take(&mut self.many);
        let times = &mut self.times;
        self.met.iter().take(many).map(move |&file| {
            let own = times.get_mut(file as usize).map(std::mem::take);
            (file, own.unwrap_or(0))
        })
    }
}

#[derive(Clone, Copy)]
struct Cut {
    place: u32,
    kept: usize,
}

impl Cut {
    const NEVER: Cut = Cut {
        place: NONE,
        kept: 0,
    };

    fn of(lists: &Lists, files: usize, room: usize) -> Option<Cut> {
        let new: Vec<AtomicU32> = lists.files.iter().map(|_| AtomicU32::new(0)).collect();
        (0..files)
            .into_par_iter()
            .with_min_len(FILES)
            .for_each_init(
                || Beside::new(files),
                |beside, file| {
                    for &place in lists.places.of(file) {
                        let before = beside.many;
                        beside.meet(lists.after(place));
                        if let Some(new) = new.get(place as usize) {
                            let own = (beside.many - before) as u32;
                            new.store(own, atomic::Ordering::Relaxed);
                        }
                    }
                    beside.drain().for_each(|_| ());
                },
            );
        let mut left = room;
        let place = new.iter().position(|new| {
            let own = new.load(atomic::Ordering::Relaxed) as usize;
            let is_past = own > left;
            left -= if is_past { 0 } else { own };
            is_past
        })? as u32;
        let file = lists.files.get(place as usize).copied().unwrap_or(0);
        let mut beside = Beside::new(files);
        let earlier = lists.places.of(file as usize).iter();
        for &before in earlier.take_while(|&&p| p < place) {
            beside.meet(lists.after(before));
        }
        let own = lists.after(place).iter().enumerate();
        let mut new = own.filter(|&(_, &file)| !beside.is_met(file));
        let last = left.checked_sub(1).and_then(|before| new.nth(before));
        Some(Cut {
            place,
            kept: last.map_or(0, |(at, _)| at + 1),
        })
    }
}

struct Together {
    lists: Lists,
    cut: Cut,
    later: Lists,
}

impl Together {
    fn of(reads: &[Read], files: usize, room: usize) -> Together {
        let listed = summed(files, reads.iter().map(|r| &r.listed));
        let is_enough = |file: u32| {
            let times = listed.get(file as usize);
            times.is_some_and(|&n| n >= COUPLED_MIN)
        };
        let mut many = 0;
        while many < reads.len() {
            let mut pairs = 0;
            let is_little = |read: &&Read| {
                pairs += read.pairs;
                pairs < 2 * room
            };
            let enough = reads.iter().take_while(is_little).count() + 1;
            many = enough.max(many * 2).min(reads.len());
            let (early, later) = reads.split_at(many);
            if early.iter().map(|r| r.pairs).sum::<usize>() <= room {
                continue;
            }
            let lists = Lists::of(early, files, |_| true);
            let Some(cut) = Cut::of(&lists, files, room) else {
                continue;
            };
            let mut is_old = vec![false; files];
            let end = cut.place as usize + 1 + lists.after(cut.place).len();
            for &file in lists.files.iter().take(end) {
                if let Some(is_old) = is_old.get_mut(file as usize) {
                    *is_old = true;
                }
            }
            let later = Lists::of(later, files, |file| {
                is_enough(file) && is_old.get(file as usize) == Some(&true)
            });
            return Together { lists, cut, later };
        }
        Together {
            lists: Lists::of(reads, files, is_enough),
            cut: Cut::NEVER,
            later: Lists::of(&[], files, |_| true),
        }
    }

    fn pairs(&self, files: usize) -> Vec<[u32; 3]> {
        let found: Vec<Vec<[u32; 3]>> = (0..files.div_ceil(FILES))
            .into_par_iter()
            .map_init(
                || Beside::new(files),
                |beside, n| {
                    let mut out = Vec::new();
                    for file in n * FILES..((n + 1) * FILES).min(files) {
                        self.meet(beside, file);
                        let often = beside.drain().filter(|&(_, n)| n >= COUPLED_MIN);
                        out.extend(often.map(|(other, times)| [file as u32, other, times]));
                    }
                    out
                },
            )
            .collect();
        found.concat()
    }

    fn meet(&self, beside: &mut Beside, file: usize) {
        for &place in self.lists.places.of(file) {
            let own = self.lists.after(place);
            let kept = match place.cmp(&self.cut.place) {
                Ordering::Less => own.len(),
                Ordering::Equal => self.cut.kept.min(own.len()),
                Ordering::Greater => 0,
            };
            let (new, again) = own.split_at(kept);
            beside.meet(new);
            beside.meet_again(again);
        }
        if beside.many > 0 {
            for &place in self.later.places.of(file) {
                beside.meet_again(self.later.after(place));
            }
        }
    }
}

/// The files each file at HEAD changes with, as `gitCoupling` found them: its tree position, how often together and a Jaccard degree in thousandths, from commits of a few files that count.
pub fn coupling(held: &LoadedPack) -> serde_json::Result<Vec<u8>> {
    coupling_within(held, PAIRS_MAX)
}

/// The same from the first `room` pairs only, pairs being met commit by commit and in the order of their files in each.
pub fn coupling_within(held: &LoadedPack, room: usize) -> serde_json::Result<Vec<u8>> {
    let files = held.pack.index.head.len();
    let reads = Read::all(held);
    let pairs = Together::of(&reads, files, room).pairs(files);
    let churn = summed(files, reads.iter().map(|r| &r.churn));
    let churn = |file: u32| churn.get(file as usize).copied().unwrap_or(0);
    let near = Postings::gather(
        files,
        spans(pairs.len(), 8_000),
        || (),
        |(), at, out| out.extend(pairs.get(at).iter().flat_map(|&&[a, b, _]| [a, b])),
    );
    let told = |n: usize| -> serde_json::Result<Vec<u8>> {
        let mut out: Vec<u8> = Vec::new();
        let mut rows: Vec<(Reverse<(u32, u32)>, u32)> = Vec::new();
        for file in n * FILES..((n + 1) * FILES).min(files) {
            let own = near.of(file).iter();
            rows.clear();
            rows.extend(
                own.filter_map(|&at| pairs.get(at as usize))
                    .map(|&[a, b, times]| {
                        let either = f64::from(churn(a) + churn(b) - times);
                        let degree = js_round(f64::from(times) * 1000.0 / either);
                        let other = if a as usize == file { b } else { a };
                        (Reverse((degree as u32, times)), other)
                    }),
            );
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
        .map(told)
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
