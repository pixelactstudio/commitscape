use std::cmp::Ordering;

const GUESSES: usize = 12;

/// The place of an id among sorted ones. Ids are spread evenly, so where one lies is guessed from its value: a few looks find it where halving takes twenty. Those that are not spread evenly are found by halving after some guesses.
pub(crate) fn place_of_id<'i>(
    id: &[u8; 20],
    count: usize,
    id_at: impl Fn(usize) -> Option<&'i [u8]>,
) -> Option<usize> {
    let wanted = start_of(id);
    let (mut low, mut high) = (0, count);
    let (mut least, mut most) = (0, u32::MAX);
    for look in 0.. {
        if low >= high {
            break;
        }
        let left = high - low;
        let at = low
            + match look < GUESSES {
                true => share(left, wanted - least, most - least),
                false => left / 2,
            };
        let there = id_at(at)?;
        match there.cmp(id.as_slice()) {
            Ordering::Equal => return Some(at),
            Ordering::Less => (low, least) = (at + 1, start_of(there)),
            Ordering::Greater => (high, most) = (at, start_of(there)),
        }
    }
    None
}

/// Where the first guess at an id looks.
pub(crate) fn first_guess(id: &[u8; 20], count: usize) -> usize {
    share(count, start_of(id), u32::MAX)
}

fn share(count: usize, part: u32, whole: u32) -> usize {
    (count as u64 * u64::from(part) / (u64::from(whole) + 1)) as usize
}

fn start_of(id: &[u8]) -> u32 {
    id.first_chunk::<4>().map_or(0, |b| u32::from_be_bytes(*b))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_id_is_found_where_halving_finds_it_however_the_ids_lie() {
        let mut roll = 3u64;
        let mut byte = || {
            roll = roll
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
            (roll >> 40) as u8
        };
        for (count, alike) in [(0, 0), (1, 0), (2, 0), (5000, 0), (5000, 3), (300, 19)] {
            let mut ids: Vec<[u8; 20]> = (0..count)
                .map(|_| {
                    let mut id = [0xab; 20];
                    id.iter_mut().skip(alike).for_each(|b| *b = byte());
                    id
                })
                .collect();
            ids.sort_unstable();
            ids.dedup();
            let around = ids.iter().flat_map(|id| {
                [0, 1, 3, 4, 19].map(|at| {
                    let mut other = *id;
                    other
                        .iter_mut()
                        .skip(at)
                        .take(1)
                        .for_each(|b| *b = b.wrapping_add(1));
                    other
                })
            });
            let ends = [[0; 20], [0xff; 20]];
            for id in ids.iter().copied().chain(around).chain(ends) {
                let found = place_of_id(&id, ids.len(), |at| ids.get(at).map(<[u8; 20]>::as_slice));
                assert_eq!(found, ids.binary_search(&id).ok());
                assert!(first_guess(&id, ids.len()) < ids.len().max(1));
            }
        }
    }
}
