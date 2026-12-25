use std::ops::BitOrAssign;
use std::sync::OnceLock;

use crate::column::Column;

pub const NO_PARENT: u32 = u32::MAX;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ParentTable {
    pub ends: Column<u32>,
    pub parents: Column<u32>,
}

static UNKNOWN: OnceLock<ParentTable> = OnceLock::new();

impl ParentTable {
    /// A table that knows no commit's parents, for readings made without them.
    pub fn unknown() -> &'static ParentTable {
        UNKNOWN.get_or_init(ParentTable::default)
    }

    /// Whether the table holds the parents of every one of `commits` commits.
    pub fn known(&self, commits: usize) -> bool {
        commits > 0 && self.ends.len() == commits
    }

    /// The places of a commit's parents in the Index, `NO_PARENT` for a parent the Index does not hold.
    pub fn of(&self, at: usize) -> &[u32] {
        let start = at
            .checked_sub(1)
            .and_then(|i| self.ends.get(i))
            .copied()
            .unwrap_or(0) as usize;
        let end = self.ends.get(at).copied().unwrap_or(0) as usize;
        self.parents.get(start..end.max(start)).unwrap_or(&[])
    }

    /// Every commit after all of its parents, in the Index's own order wherever that already is one.
    pub fn parents_first(&self) -> Vec<u32> {
        let n = self.ends.len();
        let mut order = Vec::with_capacity(n);
        let mut entered = vec![false; n];
        let mut stack: Vec<(u32, usize)> = Vec::new();
        for start in 0..n as u32 {
            match entered.get_mut(start as usize) {
                Some(e) if !*e => *e = true,
                _ => continue,
            }
            stack.push((start, 0));
            while let Some((at, next)) = stack.last_mut() {
                let at = *at;
                let parent = self.of(at as usize).get(*next).copied();
                *next += 1;
                match parent {
                    Some(p) => {
                        if let Some(e) = entered.get_mut(p as usize).filter(|e| !**e) {
                            *e = true;
                            stack.push((p, 0));
                        }
                    }
                    None => {
                        order.push(at);
                        stack.pop();
                    }
                }
            }
        }
        order
    }

    /// Gives the parents of the commit at `at` its marks. Taken for each commit from the newest marked one back to the oldest, it leaves every commit with the marks of all that reach it: a parent that stands after its child in the Index gives on what it gets at once.
    pub fn pass_down<M>(&self, at: usize, marks: &mut [M])
    where
        M: Copy + Default + PartialEq + BitOrAssign,
    {
        let mut later: Vec<usize> = Vec::new();
        let mut next = Some(at);
        while let Some(child) = next {
            let mark = marks.get(child).copied().unwrap_or_default();
            if mark != M::default() {
                for &p in self.of(child) {
                    let p = p as usize;
                    if let Some(m) = marks.get_mut(p) {
                        let was = *m;
                        *m |= mark;
                        if p >= at && *m != was {
                            later.push(p);
                        }
                    }
                }
            }
            next = later.pop();
        }
    }

    /// Gives every commit of `order` (parents first) the marks of its parents too: afterwards a commit has the marks of every commit it reaches.
    pub fn carry_up<M>(&self, order: &[u32], marks: &mut [M])
    where
        M: Copy + Default + PartialEq + BitOrAssign,
    {
        for &at in order {
            let at = at as usize;
            let mut mark = M::default();
            for &p in self.of(at) {
                if let Some(&m) = marks.get(p as usize) {
                    mark |= m;
                }
            }
            if mark != M::default() {
                if let Some(m) = marks.get_mut(at) {
                    *m |= mark;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use super::*;

    struct Dice(u64);

    impl Dice {
        fn roll(&mut self, sides: usize) -> usize {
            self.0 = self
                .0
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
            (self.0 >> 33) as usize % sides.max(1)
        }
    }

    fn made(dice: &mut Dice, n: usize) -> ParentTable {
        let mut places: Vec<u32> = (0..n as u32).collect();
        for i in (1..n).rev() {
            if dice.roll(3) == 0 {
                places.swap(i, dice.roll(i + 1));
            }
        }
        let mut of: Vec<Vec<u32>> = vec![Vec::new(); n];
        for i in 1..n {
            for _ in 0..[1, 1, 1, 0, 2, 2, 3, 5][dice.roll(8)] {
                let near = dice.roll(i.min(6)) + 1;
                let parent = if dice.roll(12) == 0 {
                    NO_PARENT
                } else {
                    places[i - near]
                };
                of[places[i] as usize].push(parent);
            }
        }
        let (mut ends, mut parents) = (Vec::new(), Vec::new());
        for some in of {
            parents.extend(some);
            ends.push(parents.len() as u32);
        }
        table(ends, parents)
    }

    fn table(ends: Vec<u32>, parents: Vec<u32>) -> ParentTable {
        ParentTable {
            ends: ends.into(),
            parents: parents.into(),
        }
    }

    fn walked(table: &ParentTable, from: usize) -> Vec<bool> {
        let mut reached = vec![false; table.ends.len()];
        let mut stack = vec![from as u32];
        while let Some(i) = stack.pop() {
            if i == NO_PARENT || reached[i as usize] {
                continue;
            }
            reached[i as usize] = true;
            stack.extend(table.of(i as usize));
        }
        reached
    }

    #[test]
    fn marks_carried_through_the_history_are_what_a_walk_reaches() {
        let mut dice = Dice(7);
        for round in 0..120 {
            let n = [1, 2, 5, 30, 90][round % 5];
            let table = made(&mut dice, n);
            assert!(table.known(n));
            let order = table.parents_first();
            let mut rank = vec![usize::MAX; n];
            for (k, &at) in order.iter().enumerate() {
                assert_eq!(rank[at as usize], usize::MAX);
                rank[at as usize] = k;
            }
            for at in 0..n {
                for &p in table.of(at).iter().filter(|&&p| p != NO_PARENT) {
                    assert!(rank[p as usize] < rank[at]);
                }
            }
            let reached: Vec<Vec<bool>> = (0..n).map(|from| walked(&table, from)).collect();
            let picked: Vec<usize> = (0..8).map(|_| dice.roll(n)).collect();
            let mut down = vec![0u8; n];
            for (bit, &at) in picked.iter().enumerate() {
                down[at] |= 1 << bit;
            }
            let mut up = down.clone();
            for at in (0..n).rev() {
                table.pass_down(at, &mut down);
            }
            table.carry_up(&order, &mut up);
            for (bit, &at) in picked.iter().enumerate() {
                for other in 0..n {
                    assert_eq!((down[other] >> bit) & 1 == 1, reached[at][other]);
                    assert_eq!((up[other] >> bit) & 1 == 1, reached[other][at]);
                }
            }
        }
    }

    #[test]
    fn a_history_already_in_order_keeps_it_and_an_empty_one_has_none() {
        let table = table(vec![0, 1, 2, 3, 5], vec![0, 1, 0, 2, 3]);
        assert!(table.known(5));
        assert!(!ParentTable::default().known(5));
        assert_eq!(table.of(4), &[2, 3]);
        assert_eq!(table.parents_first(), vec![0, 1, 2, 3, 4]);
        assert!(ParentTable::unknown().parents_first().is_empty());
    }

    #[test]
    fn parents_that_go_round_in_a_circle_still_end() {
        let table = table(vec![1, 2, 3], vec![2, 0, 1]);
        assert_eq!(table.parents_first().len(), 3);
        let mut marks = [false, true, false];
        for at in [1, 0] {
            table.pass_down(at, &mut marks);
        }
        assert_eq!(marks, [true; 3]);
    }
}
