use std::ops::Range;

const MOST: usize = 16;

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
        assert_eq!(
            spread(vec![3, 1, 2], |n| n * 10),
            vec![30, 10, 20]
        );
        assert_eq!(spread(Vec::<u32>::new(), |n| n), Vec::<u32>::new());
    }
}
