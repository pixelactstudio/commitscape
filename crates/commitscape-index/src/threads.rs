const MOST: usize = 16;

const VARIABLE: &str = "COMMITSCAPE_THREADS";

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
    let work = &work;
    std::thread::scope(|scope| {
        let others: Vec<_> = (1..threads)
            .map(|n| scope.spawn(move || work(n)))
            .collect();
        let mut made = vec![work(0)];
        for other in others {
            match other.join() {
                Ok(one) => made.push(one),
                Err(panicked) => std::panic::resume_unwind(panicked),
            }
        }
        made
    })
}

/// Runs `work` on each of the parts, as many at once as there are threads, and returns what each made in their order.
pub(crate) fn of_each<P: Send, T: Send>(
    parts: Vec<P>,
    work: impl Fn(P) -> T + Sync,
) -> Vec<T> {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn work_done_on_several_threads_comes_back_in_order() {
        assert_eq!(on_each(5, |n| n * n), vec![0, 1, 4, 9, 16]);
        let parts: Vec<usize> = (0..1000).collect();
        let doubled: Vec<usize> = parts.iter().map(|n| n * 2).collect();
        assert_eq!(of_each(parts, |n| n * 2), doubled);
        assert!(of_each(Vec::<usize>::new(), |n| n).is_empty());
    }
}
