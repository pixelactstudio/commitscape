use commitscape_core::ParentTable;
use rayon::prelude::*;

const WORD: usize = u64::BITS as usize;

/// A history's parents with an order that has every commit after its parents, so what reaches what is read in one pass for 64 commits at a time.
pub(super) struct History<'i> {
    parents: &'i ParentTable,
    order: Vec<u32>,
    rank: Vec<u32>,
}

/// Which of some commits reach which of some others.
pub(super) struct Reaches {
    words: Vec<u64>,
    width: usize,
    down: bool,
}

impl Reaches {
    /// Whether the `from`th commit asked from reaches the `to`th asked about.
    pub(super) fn holds(&self, from: usize, to: usize) -> bool {
        let (many, few) = if self.down { (from, to) } else { (to, from) };
        few < self.width
            && self
                .words
                .get(many / WORD * self.width + few)
                .is_some_and(|w| (w >> (many % WORD)) & 1 == 1)
    }
}

impl<'i> History<'i> {
    pub(super) fn of(parents: &'i ParentTable) -> History<'i> {
        let order = parents.parents_first();
        let mut rank = vec![0; order.len()];
        for (k, &at) in order.iter().enumerate() {
            if let Some(r) = rank.get_mut(at as usize) {
                *r = k as u32;
            }
        }
        History {
            parents,
            order,
            rank,
        }
    }

    fn between(&self, low: &[Option<usize>], high: &[Option<usize>]) -> &[u32] {
        let ranks = |of: &[Option<usize>]| -> Vec<usize> {
            of.iter()
                .flatten()
                .filter_map(|&at| self.rank.get(at).map(|&r| r as usize))
                .collect()
        };
        match (ranks(low).into_iter().min(), ranks(high).into_iter().max()) {
            (Some(low), Some(high)) => self.order.get(low..high + 1).unwrap_or(&[]),
            _ => &[],
        }
    }

    /// Which of the commits at `from` reach which of those at `to`, themselves included; a commit whose place is not known neither reaches nor is reached.
    pub(super) fn reaches(&self, from: &[Option<usize>], to: &[Option<usize>]) -> Reaches {
        let down = from.len() <= to.len();
        let (many, few) = if down { (from, to) } else { (to, from) };
        let words = many
            .par_chunks(WORD)
            .flat_map_iter(|chunk| {
                let mut marks = vec![0u64; self.order.len()];
                for (bit, at) in chunk.iter().enumerate() {
                    if let Some(m) = at.and_then(|at| marks.get_mut(at)) {
                        *m |= 1 << bit;
                    }
                }
                if down {
                    self.parents
                        .carry_down(self.between(few, chunk), &mut marks);
                } else {
                    self.parents.carry_up(self.between(chunk, few), &mut marks);
                }
                few.iter()
                    .map(|at| at.and_then(|at| marks.get(at)).copied().unwrap_or(0))
                    .collect::<Vec<u64>>()
            })
            .collect();
        Reaches {
            words,
            width: few.len(),
            down,
        }
    }

    /// Each commit's marks after those `given` are carried from the commits they are given to down to everything these reach.
    pub(super) fn carried<M>(&self, given: &[(Option<usize>, M)]) -> Vec<M>
    where
        M: Copy + Default + PartialEq + std::ops::BitOrAssign,
    {
        let mut marks = vec![M::default(); self.order.len()];
        for &(at, mark) in given {
            if let Some(m) = at.and_then(|at| marks.get_mut(at)) {
                *m |= mark;
            }
        }
        let high = given
            .iter()
            .filter_map(|&(at, _)| self.rank.get(at?))
            .max()
            .map_or(0, |&r| r as usize + 1);
        self.parents
            .carry_down(self.order.get(..high).unwrap_or(&[]), &mut marks);
        marks
    }
}
