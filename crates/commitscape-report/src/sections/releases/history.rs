use std::sync::OnceLock;

use commitscape_core::ParentTable;
use rayon::prelude::*;

const WORD: usize = u64::BITS as usize;

/// A history's parents, by which what reaches what is read in one pass for 64 commits at a time.
pub(super) struct History<'i> {
    parents: &'i ParentTable,
    order: OnceLock<Order>,
}

struct Order {
    places: Vec<u32>,
    rank: Vec<u32>,
}

impl Order {
    fn of(parents: &ParentTable) -> Order {
        let places = parents.parents_first();
        let mut rank = vec![0; places.len()];
        for (k, &at) in places.iter().enumerate() {
            if let Some(r) = rank.get_mut(at as usize) {
                *r = k as u32;
            }
        }
        Order { places, rank }
    }

    fn between(&self, low: &[Option<usize>], high: &[Option<usize>]) -> &[u32] {
        let ranks = |of: &[Option<usize>]| -> Vec<usize> {
            of.iter()
                .flatten()
                .filter_map(|&at| self.rank.get(at).map(|&r| r as usize))
                .collect()
        };
        match (ranks(low).into_iter().min(), ranks(high).into_iter().max()) {
            (Some(low), Some(high)) => self.places.get(low..high + 1).unwrap_or(&[]),
            _ => &[],
        }
    }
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

/// What one commit reaches, followed back only as far as it takes to say.
pub(super) struct Reach<'i> {
    parents: &'i ParentTable,
    marks: Vec<bool>,
    left: usize,
}

impl Reach<'_> {
    /// Whether the commit reaches the one at `at`, itself included.
    pub(super) fn holds(&mut self, at: usize) -> bool {
        while self.marks.get(at) == Some(&false) {
            let Some(next) = self.left.checked_sub(1) else {
                return false;
            };
            self.left = next;
            self.parents.pass_down(next, &mut self.marks);
        }
        at < self.marks.len()
    }

    /// Whether the commit reaches each of the history's.
    pub(super) fn whole(mut self) -> Vec<bool> {
        for at in (0..self.left).rev() {
            self.parents.pass_down(at, &mut self.marks);
        }
        self.marks
    }
}

impl<'i> History<'i> {
    pub(super) fn of(parents: &'i ParentTable) -> History<'i> {
        History {
            parents,
            order: OnceLock::new(),
        }
    }

    /// What the commit at `from` reaches.
    pub(super) fn reach(&self, from: usize) -> Reach<'i> {
        let mut marks = vec![false; self.parents.ends.len()];
        if let Some(m) = marks.get_mut(from) {
            *m = true;
        }
        Reach {
            parents: self.parents,
            left: marks.len().min(from + 1),
            marks,
        }
    }

    /// Which of the commits at `from` reach which of those at `to`, themselves included; a commit whose place is not known neither reaches nor is reached.
    pub(super) fn reaches(&self, from: &[Option<usize>], to: &[Option<usize>]) -> Reaches {
        let down = from.len() <= to.len();
        let (many, few) = if down { (from, to) } else { (to, from) };
        let words = many
            .par_chunks(WORD)
            .flat_map_iter(|chunk| {
                let given = chunk
                    .iter()
                    .enumerate()
                    .map(|(bit, &at)| (at, 1u64 << bit));
                let marks = if down {
                    self.carried(given)
                } else {
                    let order = self.order.get_or_init(|| Order::of(self.parents));
                    let mut marks = self.marked(given);
                    self.parents.carry_up(order.between(chunk, few), &mut marks);
                    marks
                };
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

    fn marked<M>(&self, given: impl Iterator<Item = (Option<usize>, M)>) -> Vec<M>
    where
        M: Copy + Default + std::ops::BitOrAssign,
    {
        let mut marks = vec![M::default(); self.parents.ends.len()];
        for (at, mark) in given {
            if let Some(m) = at.and_then(|at| marks.get_mut(at)) {
                *m |= mark;
            }
        }
        marks
    }

    /// Each commit's marks after those `given` are carried from the commits they are given to down to everything these reach.
    pub(super) fn carried<M>(&self, given: impl Iterator<Item = (Option<usize>, M)>) -> Vec<M>
    where
        M: Copy + Default + PartialEq + std::ops::BitOrAssign,
    {
        let mut marks = self.marked(given);
        for at in (0..marks.len()).rev() {
            self.parents.pass_down(at, &mut marks);
        }
        marks
    }
}
