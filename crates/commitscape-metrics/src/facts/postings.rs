use std::cmp::Ordering;
use std::ops::Range;
use std::sync::atomic::{AtomicU32, Ordering::Relaxed};

use crate::spread::{joined, spans, spread};

/// Numbers kept by key, each key's in the order they were given: for a file, a folder or a person, the commits that touched it.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Postings {
    starts: Vec<u32>,
    items: Vec<u32>,
}

impl Postings {
    /// What a key holds.
    pub fn of(&self, key: usize) -> &[u32] {
        self.of_all(key..key + 1)
    }

    /// What the keys of a range hold, one key after another.
    pub fn of_all(&self, keys: Range<usize>) -> &[u32] {
        match (self.starts.get(keys.start), self.starts.get(keys.end)) {
            (Some(&from), Some(&to)) => self
                .items
                .get(from as usize..to as usize)
                .unwrap_or_default(),
            _ => &[],
        }
    }

    /// What a key holds between two positions, when its numbers are positions.
    pub fn within(&self, key: usize, span: &Range<usize>) -> &[u32] {
        clipped(self.of(key), span)
    }

    /// The same numbers with those of each key in another order: by what `by` says of each, then by `order` for two of which it says the same.
    pub fn ordered<B: Ord>(
        mut self,
        by: impl Fn(u32) -> B + Sync,
        order: impl Fn(u32, u32) -> Ordering + Sync,
    ) -> Postings {
        let starts = &self.starts;
        let held = |key: usize| starts.get(key).copied().unwrap_or(0) as usize;
        let mut pieces: Vec<(Range<usize>, &mut [u32])> = Vec::new();
        let mut rest = self.items.as_mut_slice();
        let mut from = 0;
        for span in spans(rest.len(), 4_000) {
            let to = starts.partition_point(|&start| (start as usize) < span.end);
            let (own, other) = rest.split_at_mut(held(to) - held(from));
            pieces.push((from..to, own));
            (from, rest) = (to, other);
        }
        spread(pieces, |(keys, mut own)| {
            let mut said: Vec<(B, u32)> = Vec::new();
            for key in keys {
                let (here, after) = own.split_at_mut(held(key + 1) - held(key));
                own = after;
                if here.len() < 2 {
                    continue;
                }
                said.clear();
                said.extend(here.iter().map(|&n| (by(n), n)));
                said.sort_unstable_by(|a, b| a.0.cmp(&b.0).then_with(|| order(a.1, b.1)));
                for (slot, (_, n)) in here.iter_mut().zip(&said) {
                    *slot = *n;
                }
            }
        });
        self
    }

    /// The same numbers with each key turned into the one `keys` has for it, which ascend, among `many`.
    pub fn keyed(self, keys: &[u32], many: usize) -> Postings {
        let mut starts = Vec::with_capacity(many + 1);
        for (&key, &start) in keys.iter().zip(&self.starts) {
            starts.resize(key as usize + 1, start);
        }
        starts.resize(many + 1, self.items.len() as u32);
        Postings {
            starts,
            items: self.items,
        }
    }

    pub fn heap_bytes(&self) -> usize {
        (self.starts.capacity() + self.items.capacity()) * size_of::<u32>()
    }

    /// For each key, the positions it is given at, in order, when a position gives one key at most.
    pub fn by_key(keys: usize, given: impl Iterator<Item = Option<u32>> + Clone) -> Postings {
        let mut starts = vec![0u32; keys + 2];
        for key in given.clone().flatten() {
            if let Some(many) = starts.get_mut(key as usize + 2) {
                *many += 1;
            }
        }
        let mut sum = 0;
        for start in &mut starts {
            sum += *start;
            *start = sum;
        }
        let mut items = vec![0u32; sum as usize];
        for (at, key) in (0u32..).zip(given) {
            let Some(next) = key.and_then(|k| starts.get_mut(k as usize + 1)) else {
                continue;
            };
            if let Some(item) = items.get_mut(*next as usize) {
                *item = at;
                *next += 1;
            }
        }
        starts.truncate(keys + 1);
        Postings { starts, items }
    }

    /// For each key, the positions that give it, in order: `each` pushes the keys a position gives, with a state of its own on every thread.
    pub fn gather<S>(
        keys: usize,
        pieces: Vec<Range<usize>>,
        state: impl Fn() -> S + Sync,
        each: impl Fn(&mut S, usize, &mut Vec<u32>) + Sync,
    ) -> Postings {
        let mut parts = spread(pieces, |span| {
            let mut state = state();
            Given::read(keys, span, |at, given| each(&mut state, at, given))
        });
        let mut starts = vec![0u32; keys + 1];
        for part in &parts {
            for (many, own) in starts.iter_mut().zip(&part.places) {
                *many += own;
            }
        }
        let mut sum = 0;
        for start in &mut starts {
            sum += std::mem::replace(start, sum);
        }
        let mut next = starts.clone();
        for part in &mut parts {
            for (place, next) in part.places.iter_mut().zip(&mut next) {
                *next += std::mem::replace(place, *next);
            }
        }
        let items: Vec<u32> = vec![0; sum as usize];
        let items: Vec<AtomicU32> = items.into_iter().map(AtomicU32::new).collect();
        spread(parts, |part| part.put(&items));
        Postings {
            starts,
            items: items.into_iter().map(AtomicU32::into_inner).collect(),
        }
    }

    /// What each position gives, in order: `each` pushes what a position holds, with a state of its own for every piece, told after.
    pub fn listed<S: Send>(
        pieces: Vec<Range<usize>>,
        state: impl Fn() -> S + Sync,
        each: impl Fn(&mut S, usize, &mut Vec<u32>) + Sync,
    ) -> (Postings, Vec<S>) {
        let (mut parts, states): (Vec<_>, Vec<S>) = spread(pieces, |span| {
            let mut state = state();
            let mut items: Vec<u32> = Vec::new();
            let mut starts: Vec<u32> = Vec::with_capacity(span.len() + 1);
            for at in span {
                starts.push(items.len() as u32);
                each(&mut state, at, &mut items);
            }
            ((starts, items), state)
        })
        .into_iter()
        .unzip();
        if let Some((starts, items)) = parts.last_mut() {
            starts.push(items.len() as u32);
        }
        let mut before = 0;
        let pieces = parts.iter().map(|(starts, items)| {
            let from = before;
            before += items.len() as u32;
            (starts.as_slice(), from)
        });
        let starts = joined(pieces, |start, from| start + from);
        let items = parts.iter().map(|(_, items)| (items.as_slice(), ()));
        let out = Postings {
            starts,
            items: joined(items, |&item, ()| item),
        };
        (out, states)
    }
}

struct Given {
    from: u32,
    keys: Vec<u32>,
    ends: Vec<u32>,
    places: Vec<u32>,
}

impl Given {
    fn read(keys: usize, span: Range<usize>, mut each: impl FnMut(usize, &mut Vec<u32>)) -> Given {
        let mut out = Given {
            from: span.start as u32,
            keys: Vec::new(),
            ends: Vec::with_capacity(span.len()),
            places: vec![0; keys],
        };
        for at in span {
            each(at, &mut out.keys);
            out.ends.push(out.keys.len() as u32);
        }
        for &key in &out.keys {
            if let Some(many) = out.places.get_mut(key as usize) {
                *many += 1;
            }
        }
        out
    }

    fn put(mut self, items: &[AtomicU32]) {
        let mut from = 0;
        for (at, &end) in (self.from..).zip(&self.ends) {
            for &key in self.keys.get(from..end as usize).unwrap_or_default() {
                let Some(place) = self.places.get_mut(key as usize) else {
                    continue;
                };
                if let Some(item) = items.get(*place as usize) {
                    item.store(at, Relaxed);
                }
                *place += 1;
            }
            from = end as usize;
        }
    }
}

/// The part of ordered positions that lies in a span.
pub fn clipped<'p>(all: &'p [u32], span: &Range<usize>) -> &'p [u32] {
    let from = if span.start == 0 {
        0
    } else {
        all.partition_point(|&p| (p as usize) < span.start)
    };
    let rest = all.get(from..).unwrap_or_default();
    let inside = match rest.last() {
        Some(&last) if (last as usize) < span.end => rest.len(),
        _ => rest.partition_point(|&p| (p as usize) < span.end),
    };
    rest.get(..inside).unwrap_or_default()
}

/// Ordered positions, one given twice once.
pub fn each_once(positions: &[u32]) -> impl Iterator<Item = u32> + '_ {
    let mut last = None;
    positions
        .iter()
        .copied()
        .filter(move |&p| last.replace(p) != Some(p))
}

pub(super) const PIECE: usize = 6_000;

pub(super) fn pieces(commits: usize) -> Vec<Range<usize>> {
    spans(commits, PIECE)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use super::*;

    fn plain(keys: usize, given: &[Vec<u32>]) -> Vec<Vec<u32>> {
        let mut out = vec![Vec::new(); keys];
        for (at, ks) in given.iter().enumerate() {
            for &k in ks {
                out[k as usize].push(at as u32);
            }
        }
        out
    }

    #[test]
    fn postings_hold_what_a_plain_pass_gives_however_the_work_is_split() {
        let keys = 13usize;
        let given: Vec<Vec<u32>> = (0..500u32)
            .map(|n| (0..n % 5).map(|k| (n * 7 + k * 3) % keys as u32).collect())
            .collect();
        let expected = plain(keys, &given);
        for split in [
            spans(500, 500),
            vec![0..100, 100..100, 100..499, 499..500],
            vec![0..1, 1..250, 250..500],
        ] {
            let found = Postings::gather(keys, split, || (), |(), at, out| out.extend(&given[at]));
            for (k, own) in expected.iter().enumerate() {
                assert_eq!(found.of(k), own.as_slice());
                for span in [0..0, 0..500, 3..77, 499..500, 200..200] {
                    let inside: Vec<u32> = own
                        .iter()
                        .copied()
                        .filter(|&p| span.contains(&(p as usize)))
                        .collect();
                    assert_eq!(found.within(k, &span), inside.as_slice());
                }
            }
            assert_eq!(found.of(keys), &[] as &[u32]);
            assert_eq!(found.of_all(0..keys), expected.concat());
            assert_eq!(found.of_all(3..7), expected[3..7].concat());
            assert_eq!(found.of_all(7..7), &[] as &[u32]);
            assert_eq!(found.of_all(7..keys + 1), &[] as &[u32]);
        }
        let none = Postings::gather(3, spans(0, 1), || (), |(), _, _| {});
        assert_eq!(none.of(0), &[] as &[u32]);
        assert_eq!(Postings::by_key(3, std::iter::empty()), none);
        let firsts: Vec<Option<u32>> = given.iter().map(|ks| ks.first().copied()).collect();
        for few in [keys, keys - 4] {
            let found = Postings::by_key(few, firsts.iter().copied());
            let split = spans(500, 100);
            let several = Postings::gather(few, split, || (), |(), at, out| out.extend(firsts[at]));
            for k in 0..=keys {
                assert_eq!(found.of(k), several.of(k));
            }
        }
        let sparse = Postings::gather(
            keys,
            spans(500, 100),
            || (),
            |(), at, out| out.extend(&given[at]),
        );
        let theirs: Vec<u32> = (0..keys as u32).map(|k| k * k / 2 + k).collect();
        let sparse = sparse.keyed(&theirs, 100);
        for n in 0..101u32 {
            let own = theirs.iter().position(|&k| k == n);
            let own = own.map_or(&[][..], |k| expected[k].as_slice());
            assert_eq!(sparse.of(n as usize), own);
        }
        let turned = Postings::gather(
            keys,
            spans(500, 500),
            || (),
            |(), at, out| {
                out.extend(&given[at]);
            },
        )
        .ordered(|n| n % 3, |a, b| b.cmp(&a));
        for (k, own) in expected.iter().enumerate() {
            let mut own = own.clone();
            own.sort_by_key(|&n| (n % 3, std::cmp::Reverse(n)));
            assert_eq!(turned.of(k), own.as_slice());
        }
    }

    #[test]
    fn a_keys_numbers_are_put_in_order_however_uneven_the_keys_are() {
        let key = |n: u32| Some(if n % 3 == 0 { 40 } else { n % 37 });
        let by = |n: u32| n.wrapping_mul(2_654_435_761) >> 28;
        for many in [0, 3, 30_000] {
            let given = Postings::by_key(50, (0..many).map(key));
            let found = Postings::by_key(50, (0..many).map(key)).ordered(by, |a, b| b.cmp(&a));
            for k in 0..50 {
                let mut own = given.of(k).to_vec();
                own.sort_by_key(|&n| (by(n), std::cmp::Reverse(n)));
                assert_eq!(found.of(k), own.as_slice());
            }
        }
    }

    #[test]
    fn lists_keep_each_positions_own_items() {
        let given: Vec<Vec<u32>> = (0..50u32).map(|n| (0..n % 4).collect()).collect();
        for split in [spans(50, 50), vec![0..7, 7..7, 7..50]] {
            let count = |many: &mut usize, at: usize, out: &mut Vec<u32>| {
                out.extend(&given[at]);
                *many += given[at].len();
            };
            let (found, counts) = Postings::listed(split, || 0, count);
            assert_eq!(counts.iter().sum::<usize>(), given.concat().len());
            for (at, own) in given.iter().enumerate() {
                assert_eq!(found.of(at), own.as_slice());
            }
            assert_eq!(found.of(given.len()), &[] as &[u32]);
        }
    }
}
