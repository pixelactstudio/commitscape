use std::cmp::{Ordering, Reverse};
use std::ops::Range;
use std::sync::atomic::{AtomicU32, Ordering::Relaxed};

use commitscape_metrics::facts::{each_once, Met, Postings, NONE};
use commitscape_metrics::spread::spans;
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

struct Lists<'a> {
    held: &'a LoadedPack,
    files: Vec<u32>,
    by_commit: Postings,
}

impl Lists<'_> {
    fn of(held: &LoadedPack) -> Lists<'_> {
        let index = &held.pack.index;
        let track = held.facts().track(index);
        let rows = held.facts().listing(index).rows.iter();
        let head = rows.filter_map(|&row| index.head.get(row as usize));
        let files: Vec<u32> = head.map(|h| h.file.0).collect();
        let mut places = vec![NONE; index.paths.len()];
        for (place, &file) in (0u32..).zip(&files) {
            if let Some(slot) = places.get_mut(file as usize) {
                *slot = place;
            }
        }
        let place = |file: usize| places.get(file).copied().filter(|&p| p != NONE);
        let by_commit = Postings::listed(
            spans(track.len(), COMMITS),
            Vec::new,
            |here: &mut Vec<u32>, at, out| {
                if !track.is_counted(at) {
                    return;
                }
                here.clear();
                let changes = track.changes(index, at).iter();
                here.extend(changes.filter_map(|c| place(c.file.idx())));
                here.sort_unstable();
                here.dedup();
                if (2..=COUPLED_FILES).contains(&here.len()) {
                    out.extend_from_slice(here);
                }
            },
        );
        Lists {
            held,
            files,
            by_commit,
        }
    }

    fn commits_of(&self, place: u32) -> impl Iterator<Item = u32> + '_ {
        let (index, facts) = (&self.held.pack.index, self.held.facts());
        let (track, by_file) = (facts.track(index), facts.by_file(index));
        let file = self.files.get(place as usize);
        let commits = file.map(|&file| by_file.of(file as usize));
        each_once(commits.unwrap_or_default()).filter(move |&at| track.is_counted(at as usize))
    }

    fn listed(&self, commit: u32) -> &[u32] {
        self.by_commit.of(commit as usize)
    }
}

struct Often {
    other: u32,
    times: u32,
    first: u32,
}

#[derive(Default)]
struct Counted {
    churn: Vec<u32>,
    ends: Vec<usize>,
    often: Vec<Often>,
}

struct Cut {
    commit: u32,
    kept: Vec<(u32, u32)>,
}

impl Cut {
    fn keeps(&self, file: u32, often: &Often) -> bool {
        match often.first.cmp(&self.commit) {
            Ordering::Less => true,
            Ordering::Equal => {
                let pair = (file.min(often.other), file.max(often.other));
                self.kept.contains(&pair)
            }
            Ordering::Greater => false,
        }
    }
}

struct Counting<'a> {
    lists: Lists<'a>,
    new: Vec<AtomicU32>,
}

impl Counting<'_> {
    fn of(held: &LoadedPack, room: usize) -> Counting<'_> {
        let lists = Lists::of(held);
        let commits = held.facts().track(&held.pack.index).len();
        let listed = lists.by_commit.of_all(0..commits).len();
        let may_be_cut = listed * (COUPLED_FILES - 1) / 2 > room;
        let new = vec![0; if may_be_cut { commits } else { 0 }];
        Counting {
            lists,
            new: new.into_iter().map(AtomicU32::new).collect(),
        }
    }

    fn count(&self, met: &mut Met, files: Range<usize>) -> Counted {
        let mut out = Counted::default();
        let mut steps: Vec<(usize, u32)> = Vec::new();
        for file in files.start as u32..files.end as u32 {
            let mut churn = 0;
            for commit in self.lists.commits_of(file) {
                churn += 1;
                let before = met.len();
                met.meet(self.lists.listed(commit));
                let new = met.len() - before;
                if new == 0 {
                    continue;
                }
                steps.push((met.len(), commit));
                if let Some(all) = self.new.get(commit as usize) {
                    let others = new - usize::from(before == 0);
                    all.fetch_add(others as u32, Relaxed);
                }
            }
            let mut steps = steps.drain(..);
            let (mut at, mut until, mut first) = (0, 0, NONE);
            met.drain(|other, times| {
                if at == until {
                    (until, first) = steps.next().unwrap_or((usize::MAX, NONE));
                }
                at += 1;
                if times >= COUPLED_MIN && other != file {
                    out.often.push(Often {
                        other,
                        times,
                        first,
                    });
                }
            });
            out.churn.push(churn);
            out.ends.push(out.often.len());
        }
        out
    }

    fn cut(&self, room: usize) -> Cut {
        let mut left = room;
        for (commit, new) in (0u32..).zip(&self.new) {
            let pairs = new.load(Relaxed) as usize / 2;
            if pairs > left {
                let mut kept = self.first_met(commit);
                kept.truncate(left);
                return Cut { commit, kept };
            }
            left -= pairs;
        }
        Cut {
            commit: NONE,
            kept: Vec::new(),
        }
    }

    fn first_met(&self, commit: u32) -> Vec<(u32, u32)> {
        let files = self.lists.listed(commit);
        let mut met = Met::new(self.lists.files.len());
        let mut out = Vec::new();
        for (n, &file) in files.iter().enumerate() {
            let earlier = self.lists.commits_of(file).take_while(|&c| c < commit);
            for before in earlier {
                met.meet(self.lists.listed(before));
            }
            let after = files.get(n + 1..).unwrap_or_default().iter();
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
    let counting = Counting::of(held, room);
    let files = counting.lists.files.len();
    let counted: Vec<Counted> = (0..files.div_ceil(FILES))
        .into_par_iter()
        .map_init(
            || Met::new(files),
            |met, n| counting.count(met, n * FILES..((n + 1) * FILES).min(files)),
        )
        .collect();
    let cut = counting.cut(room);
    let churn: Vec<&[u32]> = counted.iter().map(|c| c.churn.as_slice()).collect();
    let churn = churn.concat();
    let churn = |file: u32| churn.get(file as usize).copied().unwrap_or(0);
    let told = |(n, counted): (usize, &Counted)| -> serde_json::Result<Vec<u8>> {
        let mut out: Vec<u8> = Vec::new();
        let mut rows: Vec<(Reverse<(u32, u32)>, u32)> = Vec::new();
        let mut from = 0;
        for (file, &end) in (n as u32 * FILES as u32..).zip(&counted.ends) {
            let often = counted.often.get(from..end).unwrap_or_default().iter();
            from = end;
            rows.clear();
            rows.extend(often.filter(|often| cut.keeps(file, often)).map(|often| {
                let either = f64::from(churn(file) + churn(often.other) - often.times);
                let degree = js_round(f64::from(often.times) * 1000.0 / either);
                (Reverse((degree as u32, often.times)), often.other)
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
    let near = counted
        .par_iter()
        .enumerate()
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
