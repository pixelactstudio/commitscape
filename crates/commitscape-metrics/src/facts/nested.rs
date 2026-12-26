use std::ops::Range;

use super::{Seen, NONE};

/// Folders inside one another, by number, each after the one around it: every folder with those around it.
#[derive(Debug, Default)]
pub struct Nested {
    starts: Vec<u32>,
    up: Vec<u32>,
}

impl Nested {
    /// Folders by the one around each, `NONE` for the root.
    pub fn of(around: &[u32]) -> Nested {
        let mut out = Nested {
            starts: Vec::with_capacity(around.len() + 1),
            up: Vec::with_capacity(around.len() * 6),
        };
        out.starts.push(0);
        for (folder, &outer) in (0u32..).zip(around) {
            out.up.push(folder);
            let outer = out.place(outer);
            out.up.extend_from_within(outer);
            out.starts.push(out.up.len() as u32);
        }
        out
    }

    fn place(&self, folder: u32) -> Range<usize> {
        let at = folder as usize;
        match (self.starts.get(at), self.starts.get(at + 1)) {
            (Some(&from), Some(&to)) => from as usize..to as usize,
            _ => 0..0,
        }
    }

    /// A folder and those around it, the root last.
    pub fn up(&self, folder: u32) -> &[u32] {
        self.up.get(self.place(folder)).unwrap_or_default()
    }

    pub fn len(&self) -> usize {
        self.starts.len().saturating_sub(1)
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

/// The folders that the files of one commit after another are in.
pub struct Reach<'n> {
    nested: &'n Nested,
    own: Vec<u32>,
    seen: Seen,
}

impl<'n> Reach<'n> {
    pub fn new(nested: &'n Nested) -> Reach<'n> {
        Reach {
            nested,
            own: Vec::new(),
            seen: Seen::new(nested.len()),
        }
    }

    /// Takes the folder each file of the next commit is right in, `NONE` for one that is in none.
    pub fn take(&mut self, folders: impl Iterator<Item = u32>) {
        self.own.clear();
        for folder in folders {
            if folder != NONE && self.own.last() != Some(&folder) {
                self.own.push(folder);
            }
        }
    }

    /// Pushes every folder those files are in, at any depth, each once.
    pub fn every(&mut self, out: &mut Vec<u32>) {
        match self.own.as_slice() {
            [] => {}
            [own] => out.extend_from_slice(self.nested.up(*own)),
            several => {
                self.seen.clear();
                for &own in several {
                    let up = self.nested.up(own).iter().copied();
                    out.extend(up.take_while(|&folder| self.seen.add(folder)));
                }
            }
        }
    }

    /// Pushes every folder those files are right in and that has none of them further inside, each once.
    pub fn innermost(&mut self, out: &mut Vec<u32>) {
        match self.own.as_slice() {
            [] => {}
            [own] => out.push(*own),
            several => {
                self.seen.clear();
                for &own in several {
                    let around = self.nested.up(own).iter().skip(1);
                    let new = around.take_while(|&&folder| self.seen.add(folder));
                    new.for_each(|_| ());
                }
                out.extend(several.iter().filter(|&&own| self.seen.add(own)));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use std::collections::BTreeSet;

    use super::*;

    #[test]
    fn a_commit_reaches_the_folders_a_plain_walk_finds() {
        let around: Vec<u32> = (0..60u32)
            .map(|n| n.checked_sub(1).map_or(NONE, |last| n * n * 7 % (last + 1)))
            .collect();
        let nested = Nested::of(&around);
        assert_eq!(nested.len(), 60);
        let up = |folder: u32| -> Vec<u32> {
            let outer = |&f: &u32| Some(around[f as usize]).filter(|&f| f != NONE);
            std::iter::successors(Some(folder), outer).collect()
        };
        for folder in 0..60 {
            assert_eq!(nested.up(folder), up(folder));
        }
        assert_eq!(nested.up(60), &[] as &[u32]);
        assert_eq!(nested.up(NONE), &[] as &[u32]);
        let mut reach = Reach::new(&nested);
        for n in 0..400u32 {
            let files: Vec<u32> = (0..n % 6)
                .map(|k| match (n + k) % 7 {
                    0 => NONE,
                    _ => (n * 31 + k * k * 17) % 60,
                })
                .collect();
            let own: BTreeSet<u32> = files.iter().copied().filter(|&f| f != NONE).collect();
            let every: BTreeSet<u32> = own.iter().flat_map(|&f| up(f)).collect();
            let around: BTreeSet<u32> = own.iter().flat_map(|&f| up(f)[1..].to_vec()).collect();
            let inner: Vec<u32> = own.difference(&around).copied().collect();
            reach.take(files.into_iter());
            let (mut found, mut alone) = (Vec::new(), Vec::new());
            reach.every(&mut found);
            reach.innermost(&mut alone);
            found.sort_unstable();
            alone.sort_unstable();
            assert_eq!(found, every.into_iter().collect::<Vec<_>>(), "{n}");
            assert_eq!(alone, inner, "{n}");
        }
        assert!(Nested::of(&[]).is_empty());
    }
}
