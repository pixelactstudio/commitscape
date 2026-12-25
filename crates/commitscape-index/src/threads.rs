const MOST: usize = 16;

const VARIABLE: &str = "COMMITSCAPE_THREADS";

const SORTED_ALONE: usize = 1 << 14;

/// How many threads to give `work` independent pieces of work: one per core, at most 16, and never more than `COMMITSCAPE_THREADS` says.
pub fn threads(work: usize) -> usize {
    let cores = std::thread::available_parallelism().map_or(1, std::num::NonZero::get);
    let cap = std::env::var(VARIABLE)
        .ok()
        .and_then(|v| v.trim().parse::<usize>().ok())
        .filter(|&n| n > 0)
        .unwrap_or(usize::MAX);
    cores.min(cap).min(MOST).min(work).max(1)
}

/// Runs `work` once on each of `threads` threads, the calling one among them, giving each its number, and returns what each made in the order of those numbers.
pub(crate) fn on_each<T: Send>(threads: usize, work: impl Fn(usize) -> T + Sync) -> Vec<T> {
    on_each_beside(threads, || work(0), &work)
}

/// Runs `own` on the calling thread, and beside it `work` on the others of `threads` threads, giving each its number from 1 on.
pub(crate) fn on_each_beside<T: Send>(
    threads: usize,
    own: impl FnOnce() -> T,
    work: impl Fn(usize) -> T + Sync,
) -> Vec<T> {
    let work = &work;
    std::thread::scope(|scope| {
        let others: Vec<_> = (1..threads).map(|n| scope.spawn(move || work(n))).collect();
        let mut made = vec![own()];
        for other in others {
            match other.join() {
                Ok(one) => made.push(one),
                Err(panicked) => std::panic::resume_unwind(panicked),
            }
        }
        made
    })
}

/// Runs both, the first beside this thread where more than one may run, and returns what each made.
pub(crate) fn both<A: Send, B>(
    beside: impl FnOnce() -> A + Send,
    own: impl FnOnce() -> B,
) -> (A, B) {
    if threads(2) == 1 {
        return (beside(), own());
    }
    std::thread::scope(|scope| {
        let beside = scope.spawn(beside);
        let own = own();
        match beside.join() {
            Ok(one) => (one, own),
            Err(panicked) => std::panic::resume_unwind(panicked),
        }
    })
}

/// Runs `work` on each of the parts, as many at once as there are threads, and returns what each made in their order.
pub(crate) fn of_each<P: Send, T: Send>(parts: Vec<P>, work: impl Fn(P) -> T + Sync) -> Vec<T> {
    let threads = threads(parts.len());
    if threads == 1 {
        return parts.into_iter().map(work).collect();
    }
    let count = parts.len();
    let waiting = std::sync::Mutex::new(parts.into_iter().enumerate());
    let next = || waiting.lock().ok().and_then(|mut parts| parts.next());
    let made = on_each(threads, |_| {
        let mut made = Vec::new();
        while let Some((n, part)) = next() {
            made.push((n, work(part)));
        }
        made
    });
    let mut slots: Vec<Option<T>> = std::iter::repeat_with(|| None).take(count).collect();
    for (n, one) in made.into_iter().flatten() {
        if let Some(slot) = slots.get_mut(n) {
            *slot = Some(one);
        }
    }
    slots.into_iter().flatten().collect()
}

/// Sorts parts of the items on several threads, and then the sorted parts into one.
pub(crate) fn sort_on_threads<T: Ord + Send>(items: &mut [T]) {
    let part = items.len().div_ceil(threads(items.len() / SORTED_ALONE));
    of_each(
        items.chunks_mut(part.max(1)).collect(),
        |part: &mut [T]| {
            part.sort_unstable();
        },
    );
    items.sort();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn work_done_on_several_threads_comes_back_in_order() {
        assert_eq!(on_each(5, |n| n * n), vec![0, 1, 4, 9, 16]);
        assert_eq!(on_each_beside(3, || 7, |n| n), vec![7, 1, 2]);
        assert_eq!(both(|| 1, || "own"), (1, "own"));
        let parts: Vec<usize> = (0..1000).collect();
        let doubled: Vec<usize> = parts.iter().map(|n| n * 2).collect();
        assert_eq!(of_each(parts, |n| n * 2), doubled);
        assert!(of_each(Vec::<usize>::new(), |n| n).is_empty());
    }

    #[test]
    fn items_sorted_on_several_threads_are_in_order() {
        for count in [0, 1, 1000, 100_000] {
            let mut items: Vec<u64> = (0..count).map(|n| (n * 7919) % 100_003).collect();
            let mut expected = items.clone();
            expected.sort();
            sort_on_threads(&mut items);
            assert_eq!(items, expected);
        }
    }
}
