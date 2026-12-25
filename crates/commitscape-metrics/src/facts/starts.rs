use commitscape_core::Index;
use rayon::prelude::*;

use super::track::start_of;

/// The first four bytes of every commit's id, by its place in `index.commits`: enough to find the few commits a shortened sha may name without reading every id.
#[derive(Debug, Default)]
pub struct Starts(Vec<u32>);

const DIGITS: usize = 8;

impl Starts {
    pub(super) fn read(index: &Index) -> Starts {
        let ids = index.commits.par_iter().with_min_len(1 << 14);
        Starts(ids.map(|c| start_of(&c.id)).collect())
    }

    /// The places of the commits whose sha starts with some lower-case hex digits, the oldest first.
    pub fn named<'s>(
        &'s self,
        index: &'s Index,
        digits: &'s str,
    ) -> impl Iterator<Item = usize> + 's {
        let known = digits.len().min(DIGITS);
        let free = 4 * (DIGITS - known) as u32;
        let first = digits
            .get(..known)
            .and_then(|d| u32::from_str_radix(d, 16).ok());
        let mask = u32::MAX.checked_shl(free).unwrap_or(0);
        first
            .and_then(|n| n.checked_shl(free))
            .into_iter()
            .flat_map(move |wanted| {
                let starts = self.0.iter().enumerate();
                starts.filter(move |(_, &s)| s & mask == wanted)
            })
            .map(|(at, _)| at)
            .filter(move |&at| {
                let commit = index.commits.get(at);
                commit.is_some_and(|c| c.id.to_hex().starts_with(digits))
            })
    }

    pub fn heap_bytes(&self) -> usize {
        self.0.capacity() * size_of::<u32>()
    }
}
