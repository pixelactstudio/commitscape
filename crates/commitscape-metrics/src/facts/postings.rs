use std::cmp::Ordering;
use std::ops::Range;

use crate::spread::{spans, spread};

/// Numbers kept by key, each key's in the order they were given: for a file, a folder or a person, the commits that touched it.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Postings {
    starts: Vec<u32>,
    items: Vec<u32>,
}

impl Postings {
    /// What a key holds.
    pub fn of(&self, key: usize) -> &[u32] {
        match (self.starts.get(key), self.starts.get(key + 1)) {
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

    /// The same numbers with those of each key in another order.
    pub fn ordered(mut self, order: impl Fn(&u32, &u32) -> Ordering + Sync) -> Postings {
        let starts = &self.starts;
        let held = |key: usize| starts.get(key).copied().unwrap_or(0) as usize;
        let mut pieces: Vec<(Range<usize>, &mut [u32])> = Vec::new();
        let mut rest = self.items.as_mut_slice();
        for keys in spans(starts.len().saturating_sub(1), 4_000) {
            let (own, other) = rest.split_at_mut(held(keys.end) - held(keys.start));
            pieces.push((keys, own));
            rest = other;
        }
        spread(pieces, |(keys, mut own)| {
            for key in keys {
                let (here, after) = own.split_at_mut(held(key + 1) - held(key));
                here.sort_unstable_by(&order);
                own = after;
            }
        });
        self
    }

    pub fn heap_bytes(&self) -> usize {
        (self.starts.capacity() + self.items.capacity()) * size_of::<u32>()
    }

    /// For each key, the positions that give it, in order: `each` pushes the keys a position gives, with a state of its own on every thread.
    pub fn gather<S>(
        keys: usize,
        pieces: Vec<Range<usize>>,
        state: impl Fn() -> S + Sync,
        each: impl Fn(&mut S, usize, &mut Vec<u32>) + Sync,
    ) -> Postings {
        let parts = spread(pieces, |span| {
            let mut state = state();
            let mut given: Vec<u32> = Vec::new();
            let mut ends: Vec<u32> = Vec::with_capacity(span.len());
            for at in span.clone() {
                each(&mut state, at, &mut given);
                ends.push(given.len() as u32);
            }
            by_key(keys, span.start as u32, &given, &ends)
        });
        joined(keys, parts)
    }

    /// What each position gives, in order: `each` pushes what a position holds.
    pub fn listed<S>(
        pieces: Vec<Range<usize>>,
        state: impl Fn() -> S + Sync,
        each: impl Fn(&mut S, usize, &mut Vec<u32>) + Sync,
    ) -> Postings {
        let parts = spread(pieces, |span| {
            let mut state = state();
            let mut items: Vec<u32> = Vec::new();
            let mut ends: Vec<u32> = Vec::with_capacity(span.len());
            for at in span {
                each(&mut state, at, &mut items);
                ends.push(items.len() as u32);
            }
            (ends, items)
        });
        let mut starts = Vec::with_capacity(parts.iter().map(|p| p.0.len()).sum::<usize>() + 1);
        let mut items = Vec::with_capacity(parts.iter().map(|p| p.1.len()).sum());
        starts.push(0);
        for (ends, held) in parts {
            let base = items.len() as u32;
            starts.extend(ends.iter().map(|e| e + base));
            items.extend_from_slice(&held);
        }
        Postings { starts, items }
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

fn by_key(keys: usize, base: u32, given: &[u32], ends: &[u32]) -> Postings {
    let mut starts = vec![0u32; keys + 1];
    for &k in given {
        if let Some(n) = starts.get_mut(k as usize + 1) {
            *n += 1;
        }
    }
    let mut sum = 0u32;
    for s in &mut starts {
        sum += *s;
        *s = sum;
    }
    let mut next = starts.clone();
    let mut items = vec![0u32; sum as usize];
    let mut from = 0usize;
    for (at, &end) in (base..).zip(ends) {
        for &k in given.get(from..end as usize).unwrap_or_default() {
            if k as usize >= keys {
                continue;
            }
            if let Some(slot) = next.get_mut(k as usize) {
                if let Some(item) = items.get_mut(*slot as usize) {
                    *item = at;
                }
                *slot += 1;
            }
        }
        from = end as usize;
    }
    Postings { starts, items }
}

fn joined(keys: usize, mut parts: Vec<Postings>) -> Postings {
    if parts.len() < 2 {
        return parts.pop().unwrap_or_else(|| Postings {
            starts: vec![0; keys + 1],
            items: Vec::new(),
        });
    }
    let mut starts = vec![0u32; keys + 1];
    for part in &parts {
        for (all, own) in starts.iter_mut().zip(&part.starts) {
            *all += own;
        }
    }
    let total = starts.last().copied().unwrap_or(0) as usize;
    let mut items = vec![0u32; total];
    let mut pieces: Vec<(Range<usize>, &mut [u32])> = Vec::new();
    let mut rest = items.as_mut_slice();
    let mut key = 0usize;
    let share = total.div_ceil(parts.len()).max(1);
    for n in 1..=parts.len() {
        let until = if n == parts.len() {
            keys
        } else {
            starts
                .partition_point(|&s| (s as usize) < share * n)
                .clamp(key, keys)
        };
        let len = starts.get(until).copied().unwrap_or(0) - starts.get(key).copied().unwrap_or(0);
        let (own, other) = rest.split_at_mut(len as usize);
        pieces.push((key..until, own));
        rest = other;
        key = until;
    }
    spread(pieces, |(range, mut out)| {
        for k in range {
            for part in &parts {
                let own = part.of(k);
                let (here, after) = out.split_at_mut(own.len());
                here.copy_from_slice(own);
                out = after;
            }
        }
    });
    Postings { starts, items }
}

pub(super) fn pieces(commits: usize) -> Vec<Range<usize>> {
    spans(commits, 6_000)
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
        }
        let none = Postings::gather(3, spans(0, 1), || (), |(), _, _| {});
        assert_eq!(none.of(0), &[] as &[u32]);
        let turned = Postings::gather(
            keys,
            spans(500, 500),
            || (),
            |(), at, out| {
                out.extend(&given[at]);
            },
        )
        .ordered(|a, b| b.cmp(a));
        for (k, own) in expected.iter().enumerate() {
            let mut own = own.clone();
            own.reverse();
            assert_eq!(turned.of(k), own.as_slice());
        }
    }

    #[test]
    fn lists_keep_each_positions_own_items() {
        let given: Vec<Vec<u32>> = (0..50u32).map(|n| (0..n % 4).collect()).collect();
        for split in [spans(50, 50), vec![0..7, 7..7, 7..50]] {
            let found = Postings::listed(split, || (), |(), at, out| out.extend(&given[at]));
            for (at, own) in given.iter().enumerate() {
                assert_eq!(found.of(at), own.as_slice());
            }
        }
    }
}
