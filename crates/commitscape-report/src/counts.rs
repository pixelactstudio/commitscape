use std::collections::BTreeMap;

const SMALL: usize = 4096;

/// How many times each of many numbers was given, most of them small: what a sorted list of them would say, without the list.
#[derive(Debug, Clone, Default)]
pub(crate) struct Counts {
    small: Vec<u32>,
    large: BTreeMap<u32, u32>,
    given: u32,
}

impl Counts {
    pub(crate) fn of(numbers: impl Iterator<Item = u32>) -> Counts {
        let mut out = Counts::default();
        numbers.for_each(|n| out.add(n));
        out
    }

    pub(crate) fn add(&mut self, n: u32) {
        self.given += 1;
        let at = n as usize;
        if at >= SMALL {
            *self.large.entry(n).or_default() += 1;
            return;
        }
        if at >= self.small.len() {
            self.small.resize(at + 1, 0);
        }
        if let Some(times) = self.small.get_mut(at) {
            *times += 1;
        }
    }

    pub(crate) fn clear(&mut self) {
        self.small.clear();
        self.large.clear();
        self.given = 0;
    }

    /// How many numbers were given.
    pub(crate) fn len(&self) -> u32 {
        self.given
    }

    fn each(&self) -> impl Iterator<Item = (u32, u32)> + '_ {
        (0u32..)
            .zip(self.small.iter().copied())
            .chain(self.large.iter().map(|(&n, &times)| (n, times)))
    }

    /// The number a part `p` of them, from 0 to 1, does not pass; 0 of none.
    pub(crate) fn rank(&self, p: f64) -> u32 {
        let at = ((p * f64::from(self.given)).ceil() as u64).saturating_sub(1);
        let mut before = 0u64;
        self.each()
            .find(|&(_, times)| {
                before += u64::from(times);
                at < before
            })
            .map_or(0, |(n, _)| n)
    }

    /// How many are no larger than `n`.
    pub(crate) fn up_to(&self, n: u32) -> u32 {
        self.each()
            .take_while(|&(given, _)| given <= n)
            .map(|(_, times)| times)
            .sum()
    }

    /// The largest; 0 of none.
    pub(crate) fn max(&self) -> u32 {
        match self.large.last_key_value() {
            Some((&n, _)) => n,
            None => (self.small.len() as u32).saturating_sub(1),
        }
    }
}

impl<'n> Extend<&'n u32> for Counts {
    fn extend<I: IntoIterator<Item = &'n u32>>(&mut self, numbers: I) {
        numbers.into_iter().for_each(|&n| self.add(n));
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use super::*;

    fn rank(sorted: &[u32], p: f64) -> u32 {
        let at = (p * sorted.len() as f64).ceil() as usize;
        sorted.get(at.saturating_sub(1)).copied().unwrap_or(0)
    }

    #[test]
    fn counts_say_what_the_sorted_list_says() {
        let mut counts = Counts::default();
        let mut state = 7u64;
        for len in [0usize, 1, 2, 3, 10, 999] {
            let mut list: Vec<u32> = (0..len)
                .map(|_| {
                    state = state
                        .wrapping_mul(6_364_136_223_846_793_005)
                        .wrapping_add(1);
                    let n = (state >> 33) as u32;
                    match n % 7 {
                        0 => n,
                        1 => 4_090 + n % 12,
                        _ => n % 40,
                    }
                })
                .collect();
            counts.clear();
            counts.extend(&list);
            list.sort_unstable();
            assert_eq!(counts.len() as usize, list.len());
            assert_eq!(counts.max(), list.last().copied().unwrap_or(0));
            for p in [0.0, 0.01, 0.5, 0.9, 0.99, 1.0] {
                assert_eq!(counts.rank(p), rank(&list, p), "{len} {p}");
            }
            for n in [0, 1, 39, 4_095, 4_096, 5_000, u32::MAX] {
                let expected = list.iter().filter(|&&x| x <= n).count() as u32;
                assert_eq!(counts.up_to(n), expected, "{len} {n}");
            }
        }
    }
}
