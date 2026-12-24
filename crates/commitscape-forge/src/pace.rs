use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Condvar, Mutex};
use std::time::{Duration, Instant};

pub const AT_ONCE: usize = 16;
pub const WINDOW: Duration = Duration::from_secs(60);
pub const GRAPHQL_BUSY: Duration = Duration::from_secs(55);
pub const ALL_BUSY: Duration = Duration::from_secs(80);
const EXPECTED: Duration = Duration::from_secs(2);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Api {
    Rest,
    GraphQl,
}

#[derive(Debug, Clone, Copy)]
struct Asked {
    ticket: u64,
    api: Api,
    began: Instant,
    took: Option<Duration>,
}

#[derive(Debug, Default)]
struct Book {
    next: u64,
    asked: Vec<Asked>,
}

impl Book {
    fn wait(&self, now: Instant, api: Api) -> Option<Duration> {
        let running = self.asked.iter().filter(|a| a.took.is_none()).count();
        if running >= AT_ONCE {
            return Some(WINDOW);
        }
        let busy = |of: &dyn Fn(&Asked) -> bool| -> Duration {
            self.asked
                .iter()
                .filter(|a| of(a))
                .map(|a| {
                    a.took
                        .unwrap_or_else(|| EXPECTED.max(now.saturating_duration_since(a.began)))
                })
                .sum()
        };
        let full = busy(&|_| true) >= ALL_BUSY
            || (api == Api::GraphQl && busy(&|a| a.api == Api::GraphQl) >= GRAPHQL_BUSY);
        if !full {
            return None;
        }
        self.asked
            .iter()
            .filter_map(|a| Some(a.began + a.took? + WINDOW))
            .min()
            .map(|free| free.saturating_duration_since(now))
            .or(Some(WINDOW))
    }

    fn forget(&mut self, now: Instant) {
        self.asked.retain(|a| {
            a.took
                .is_none_or(|took| now.saturating_duration_since(a.began + took) < WINDOW)
        });
    }
}

/// Keeps a token's requests under the limits GitHub publishes: at most sixteen run at once, and the time GitHub spent answering them stays under a minute a minute for GraphQL and under eighty seconds a minute in all.
#[derive(Debug, Default)]
pub struct Pace {
    book: Mutex<Book>,
    changed: Condvar,
}

impl Pace {
    /// Runs one request once there is room for it.
    pub fn run<T>(&self, api: Api, request: impl FnOnce() -> T) -> T {
        let ticket = self.enter(api);
        let began = Instant::now();
        let answer = request();
        let mut book = self.book.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(asked) = book.asked.iter_mut().find(|a| a.ticket == ticket) {
            asked.took = Some(began.elapsed());
        }
        drop(book);
        self.changed.notify_all();
        answer
    }

    fn enter(&self, api: Api) -> u64 {
        let mut book = self.book.lock().unwrap_or_else(|e| e.into_inner());
        loop {
            let now = Instant::now();
            book.forget(now);
            let Some(wait) = book.wait(now, api) else {
                let ticket = book.next;
                book.next += 1;
                book.asked.push(Asked {
                    ticket,
                    api,
                    began: now,
                    took: None,
                });
                return ticket;
            };
            let wait = wait.max(Duration::from_millis(5));
            book = match self.changed.wait_timeout(book, wait) {
                Ok((book, _)) => book,
                Err(e) => e.into_inner().0,
            };
        }
    }
}

/// Runs `work` on every item, at most `at_once` at a time, and gives the results in the order of the items.
pub fn each<I: Sync, T: Send>(
    items: &[I],
    at_once: usize,
    work: impl Fn(&I) -> T + Sync,
) -> Vec<T> {
    let next = AtomicUsize::new(0);
    let run = || {
        let mut done = Vec::new();
        loop {
            let at = next.fetch_add(1, Ordering::Relaxed);
            let Some(item) = items.get(at) else {
                return done;
            };
            done.push((at, work(item)));
        }
    };
    let mut done = std::thread::scope(|scope| {
        let others: Vec<_> = (1..at_once.min(items.len()))
            .map(|_| scope.spawn(run))
            .collect();
        let mut done = run();
        for other in others {
            match other.join() {
                Ok(more) => done.extend(more),
                Err(panic) => std::panic::resume_unwind(panic),
            }
        }
        done
    });
    done.sort_unstable_by_key(|(at, _)| *at);
    done.into_iter().map(|(_, result)| result).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn book(asked: &[(Api, u64, Option<u64>)], start: Instant) -> Book {
        Book {
            next: 0,
            asked: asked
                .iter()
                .map(|&(api, began, took)| Asked {
                    ticket: 0,
                    api,
                    began: start + Duration::from_secs(began),
                    took: took.map(Duration::from_secs),
                })
                .collect(),
        }
    }

    #[test]
    fn sixteen_requests_run_at_once_and_the_next_waits_for_one_to_end() {
        let start = Instant::now();
        let mut full = book(&[(Api::Rest, 0, None); AT_ONCE], start);
        assert!(full.wait(start, Api::Rest).is_some());
        full.asked.pop();
        assert_eq!(full.wait(start, Api::Rest), None);
    }

    #[test]
    fn a_minute_of_graphql_makes_the_next_query_wait_until_the_oldest_is_a_minute_old() {
        let start = Instant::now();
        let at = |s: u64| start + Duration::from_secs(s);
        let mut spent = book(
            &[
                (Api::GraphQl, 0, Some(30)),
                (Api::GraphQl, 5, Some(30)),
                (Api::Rest, 0, Some(1)),
            ],
            start,
        );
        assert_eq!(spent.wait(at(35), Api::Rest), None);
        assert_eq!(
            spent.wait(at(35), Api::GraphQl),
            Some(Duration::from_secs(26))
        );
        spent.forget(at(91));
        assert_eq!(spent.wait(at(91), Api::GraphQl), None);
        let slow = book(&[(Api::GraphQl, 0, None)], start);
        assert_eq!(slow.wait(at(54), Api::GraphQl), None);
        assert!(slow.wait(at(55), Api::GraphQl).is_some());
    }

    #[test]
    fn results_come_in_the_order_of_the_items_however_many_run_at_once() {
        let items: Vec<usize> = (0..100).collect();
        let double: Vec<usize> = items.iter().map(|i| i * 2).collect();
        for at_once in [0, 1, 7, 200] {
            assert_eq!(each(&items, at_once, |i| i * 2), double);
        }
        assert!(each(&[] as &[usize], 4, |i| *i).is_empty());
    }

    #[test]
    fn every_request_gets_its_turn() {
        let pace = Pace::default();
        let done = std::sync::atomic::AtomicUsize::new(0);
        std::thread::scope(|scope| {
            for _ in 0..40 {
                scope.spawn(|| {
                    pace.run(Api::Rest, || {
                        done.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
                    })
                });
            }
        });
        assert_eq!(done.into_inner(), 40);
    }
}
