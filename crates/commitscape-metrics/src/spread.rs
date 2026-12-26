use std::cmp::Ordering;
use std::ops::Range;

const MOST: usize = 16;

const COPIED_ALONE: usize = 256 * 1024;

const COMMITS_ALONE: usize = 10_000;

/// Splits `0..len` into even spans, one per thread of the pool, none shorter than `least`.
pub fn spans(len: usize, least: usize) -> Vec<Range<usize>> {
    let threads = rayon::current_num_threads().clamp(1, MOST);
    let n = (len / least.max(1)).clamp(1, threads);
    let step = len.div_ceil(n).max(1);
    (0..n)
        .map(|i| (i * step).min(len)..((i + 1) * step).min(len))
        .collect()
}

/// The even spans of a range, as `spans` splits a length.
pub fn spans_of(range: &Range<usize>, least: usize) -> Vec<Range<usize>> {
    spans(range.len(), least)
        .into_iter()
        .map(|s| range.start + s.start..range.start + s.end)
        .collect()
}

/// Works each piece out on a thread of its own and gives the results in order. A thread waiting here takes no other work, so it is safe inside a `OnceLock`, where rayon's pool could come back to the same lock and wait for itself.
pub fn spread<P: Send, T: Send>(pieces: Vec<P>, work: impl Fn(P) -> T + Sync) -> Vec<T> {
    if pieces.len() < 2 {
        return pieces.into_iter().map(work).collect();
    }
    std::thread::scope(|scope| {
        let work = &work;
        let mut pieces = pieces.into_iter();
        let first = pieces.next();
        let others: Vec<_> = pieces.map(|p| scope.spawn(move || work(p))).collect();
        let mut out: Vec<T> = Vec::with_capacity(others.len() + 1);
        out.extend(first.map(work));
        for other in others {
            match other.join() {
                Ok(made) => out.push(made),
                Err(panic) => std::panic::resume_unwind(panic),
            }
        }
        out
    })
}

/// Works two things out side by side when they go through enough commits for it. Both may come to run on rayon's pool, so never inside a `OnceLock`.
pub fn beside<A: Send, B: Send>(
    commits: usize,
    one: impl FnOnce() -> A + Send,
    other: impl FnOnce() -> B + Send,
) -> (A, B) {
    if commits < COMMITS_ALONE {
        (one(), other())
    } else {
        rayon::join(one, other)
    }
}

/// Works two things out side by side, the first on a thread of its own: as safe inside a `OnceLock` as `spread` is.
pub fn apart<A: Send, B>(one: impl FnOnce() -> A + Send, other: impl FnOnce() -> B) -> (A, B) {
    std::thread::scope(|scope| {
        let one = scope.spawn(one);
        let other = other();
        match one.join() {
            Ok(one) => (one, other),
            Err(panic) => std::panic::resume_unwind(panic),
        }
    })
}

/// Pieces one after another, each item as `each` makes it from what goes with its piece, on a thread for each when there is much of it.
pub fn joined<'p, T: Sync + 'p, W: Sync + Send, U: Copy + Default + Send>(
    pieces: impl Iterator<Item = (&'p [T], W)>,
    each: impl Fn(&T, &W) -> U + Sync,
) -> Vec<U> {
    let pieces: Vec<(&[T], W)> = pieces.collect();
    let mut out = vec![U::default(); pieces.iter().map(|(piece, _)| piece.len()).sum()];
    let is_little = size_of_val(out.as_slice()) < COPIED_ALONE;
    let mut places = Vec::with_capacity(pieces.len());
    let mut rest = out.as_mut_slice();
    for (piece, with) in pieces {
        let (own, after) = rest.split_at_mut(piece.len());
        places.push((own, piece, with));
        rest = after;
    }
    let copy = |(own, piece, with): (&mut [U], &[T], W)| {
        for (slot, item) in own.iter_mut().zip(piece) {
            *slot = each(item, &with);
        }
    };
    if is_little {
        places.into_iter().for_each(copy);
    } else {
        spread(places, copy);
    }
    out
}

/// Sorts on every thread there is, equal things kept in their order: each piece alone, then all of it, which a stable sort of sorted pieces only has to merge.
pub fn sort_spread<T: Send>(
    all: &mut [T],
    least: usize,
    order: impl Fn(&T, &T) -> Ordering + Sync,
) {
    let mut pieces: Vec<&mut [T]> = Vec::new();
    let mut rest = &mut *all;
    for span in spans(rest.len(), least) {
        let (own, other) = rest.split_at_mut(span.len());
        pieces.push(own);
        rest = other;
    }
    if pieces.len() > 1 {
        spread(pieces, |own| own.sort_by(&order));
    }
    all.sort_by(order);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spans_cover_everything_once_and_in_order() {
        for len in [0, 1, 7, 100, 4097] {
            for least in [0, 1, 10, 5000] {
                let spans = spans(len, least);
                assert!(!spans.is_empty());
                let all: Vec<usize> = spans.into_iter().flatten().collect();
                assert_eq!(all, (0..len).collect::<Vec<_>>());
            }
        }
    }

    #[test]
    fn results_come_back_in_order() {
        assert_eq!(spread(vec![3, 1, 2], |n| n * 10), vec![30, 10, 20]);
        assert_eq!(spread(Vec::<u32>::new(), |n| n), Vec::<u32>::new());
    }

    #[test]
    fn two_things_beside_each_other_are_both_worked_out() {
        for commits in [0, COMMITS_ALONE] {
            assert_eq!(beside(commits, || 1, || "two"), (1, "two"));
        }
        assert_eq!(apart(|| 1, || "two"), (1, "two"));
    }

    #[test]
    fn joined_pieces_keep_their_order_and_what_goes_with_them() {
        for len in [0usize, 1, 40, COPIED_ALONE] {
            let whole: Vec<u64> = (0..len as u64).collect();
            let (some, others) = whole.split_at(len / 3);
            let pieces: [(&[u64], u64); 3] = [(some, 1), (&[], 5), (others, 2)];
            let found = joined(pieces.into_iter(), |n, times| n * times);
            let twice = whole.iter().skip(len / 3).map(|n| n * 2);
            let expected: Vec<u64> = some.iter().copied().chain(twice).collect();
            assert_eq!(found, expected);
        }
    }

    #[test]
    fn a_spread_sort_is_a_stable_sort() {
        for len in [0usize, 1, 2, 99, 1_000] {
            let given: Vec<(usize, usize)> = (0..len).map(|n| (n * 7_919 % 13, n)).collect();
            let mut expected = given.clone();
            expected.sort();
            for least in [1, 10, 5_000] {
                let mut found = given.clone();
                sort_spread(&mut found, least, |a, b| a.0.cmp(&b.0));
                assert_eq!(found, expected);
            }
        }
    }
}
