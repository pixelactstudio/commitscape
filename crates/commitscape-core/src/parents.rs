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

    /// Which commits the commits at `from` reach, themselves included, never stepping onto one `stop` marks.
    pub fn reached(&self, from: &[usize], stop: Option<&[bool]>) -> Vec<bool> {
        let n = self.ends.len();
        let mut reached = vec![false; n];
        let stopped = |i: usize| stop.is_some_and(|s| s.get(i).copied().unwrap_or(false));
        let mut stack: Vec<usize> = from.iter().copied().filter(|&i| !stopped(i)).collect();
        while let Some(i) = stack.pop() {
            match reached.get_mut(i) {
                Some(r) if !*r => *r = true,
                _ => continue,
            }
            for &p in self.of(i) {
                let p = p as usize;
                if p as u32 != NO_PARENT && !reached.get(p).copied().unwrap_or(true) && !stopped(p)
                {
                    stack.push(p);
                }
            }
        }
        reached
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_walk_reaches_the_ancestors_and_stops_where_asked() {
        let table = ParentTable {
            ends: vec![0, 1, 2, 3, 5].into(),
            parents: vec![0, 1, 0, 2, 3].into(),
        };
        assert!(table.known(5));
        assert!(!ParentTable::default().known(5));
        assert_eq!(table.of(4), &[2, 3]);
        assert_eq!(table.reached(&[4], None), vec![true; 5]);
        let base = table.reached(&[2], None);
        assert_eq!(base, vec![true, true, true, false, false]);
        assert_eq!(
            table.reached(&[4], Some(&base)),
            vec![false, false, false, true, true]
        );
    }
}
