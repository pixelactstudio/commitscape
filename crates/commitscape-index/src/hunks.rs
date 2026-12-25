use commitscape_core::{LineDelta, Oid};

use crate::cache::{leb128, read_leb128};
use crate::differ::Hunk;

const TAG_BYTES: usize = 5;

/// A version of a file by the first bytes of its blob's id, or no version.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Tag(u64);

impl Tag {
    pub const NONE: Tag = Tag(0);

    pub fn of(id: &Oid) -> Tag {
        let [a, b, c, d, e, ..] = id.0;
        Tag::starting([a, b, c, d, e])
    }

    pub fn is_none(self) -> bool {
        self.0 == 0
    }

    /// The tag of the ids that begin with these bytes.
    pub fn starting(bytes: [u8; TAG_BYTES]) -> Tag {
        Tag(bytes.iter().fold(1, |n, &b| (n << 8) | u64::from(b)))
    }

    /// The bytes the ids it stands for begin with.
    pub fn start(self) -> [u8; TAG_BYTES] {
        let [_, _, _, start @ ..] = self.0.to_be_bytes();
        start
    }

    pub fn write(self, out: &mut Vec<u8>) {
        out.extend_from_slice(&self.start());
    }

    pub fn read(bytes: &[u8]) -> Option<(Tag, &[u8])> {
        let (held, rest) = bytes.split_first_chunk::<TAG_BYTES>()?;
        Some((Tag::starting(*held), rest))
    }
}

/// Two versions of a file to compare. A side with no version is an empty file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Pair {
    pub before: Tag,
    pub after: Tag,
}

/// How versions are compared.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum How {
    Whole,
    /// A line of a hunk that differs from one it replaces in whitespace alone is the same.
    Squeezed,
}

/// The text of a version, or why there is none.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Text<'a> {
    Missing,
    Unclear,
    Held(&'a [u8]),
}

/// What comparing one pair found.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Answer<'a> {
    /// The repository does not hold one of the versions.
    Missing,
    /// More than one blob begins with a version's tag.
    Unclear,
    /// One of the versions is binary or too large to count.
    Uncounted,
    Hunks(Hunks<'a>),
}

/// Hunks packed one after another.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Hunks<'a>(pub &'a [u8]);

impl Hunks<'_> {
    /// How many lines the hunks add and remove.
    pub fn delta(self) -> LineDelta {
        let none = LineDelta {
            added: 0,
            removed: 0,
        };
        self.fold(none, |d, h| LineDelta {
            added: d.added + h.added,
            removed: d.removed + h.removed,
        })
    }
}

impl Iterator for Hunks<'_> {
    type Item = Hunk;

    fn next(&mut self) -> Option<Hunk> {
        let (same, rest) = read_leb128(self.0)?;
        let (&both, mut rest) = rest.split_first()?;
        let mut size = |n: u8| -> Option<u32> {
            if n < 15 {
                return Some(u32::from(n));
            }
            let (more, after) = read_leb128(rest)?;
            rest = after;
            u32::try_from(more + 15).ok()
        };
        let (removed, added) = (size(both >> 4)?, size(both & 15)?);
        self.0 = rest;
        Some(Hunk {
            same: u32::try_from(same).ok()?,
            removed,
            added,
        })
    }
}

/// Packs hunks at the end of `out`: the lines the same before each as a varint, then a byte with the lines gone and new in four bits each, and what does not fit in them as varints.
pub fn pack(hunks: &[Hunk], out: &mut Vec<u8>) {
    for h in hunks {
        leb128(out, u64::from(h.same));
        out.push(((h.removed.min(15) as u8) << 4) | h.added.min(15) as u8);
        for n in [h.removed, h.added] {
            if let Some(more) = n.checked_sub(15) {
                leb128(out, u64::from(more));
            }
        }
    }
}

const MISSING: u32 = 0;
const UNCLEAR: u32 = 1;
const UNCOUNTED: u32 = 2;
const HUNKS: u32 = 3;

/// What comparing a run of pairs found: for each pair why there are no hunks, or `HUNKS` more than where they are, behind how many bytes they take.
#[derive(Debug, Default)]
pub struct Compared {
    answers: Vec<u32>,
    bytes: Vec<u8>,
    packed: Vec<u8>,
}

impl Compared {
    pub(crate) fn of(pairs: usize) -> Compared {
        Compared {
            answers: vec![MISSING; pairs],
            ..Compared::default()
        }
    }

    pub(crate) fn unclear(&mut self, pair: usize) {
        self.set(pair, UNCLEAR);
    }

    pub(crate) fn uncounted(&mut self, pair: usize) {
        self.set(pair, UNCOUNTED);
    }

    pub(crate) fn hunks(&mut self, pair: usize, hunks: &[Hunk]) {
        self.set(pair, HUNKS + self.bytes.len() as u32);
        self.packed.clear();
        pack(hunks, &mut self.packed);
        leb128(&mut self.bytes, self.packed.len() as u64);
        self.bytes.extend_from_slice(&self.packed);
    }

    fn set(&mut self, pair: usize, answer: u32) {
        if let Some(held) = self.answers.get_mut(pair) {
            *held = answer;
        }
    }

    /// Lets go of the room kept for more.
    pub(crate) fn done(mut self) -> Compared {
        self.bytes.shrink_to_fit();
        self.packed = Vec::new();
        self
    }

    pub fn get(&self, pair: usize) -> Answer<'_> {
        let answer = self.answers.get(pair).copied().unwrap_or(MISSING);
        match answer.checked_sub(HUNKS) {
            Some(from) => Answer::Hunks(self.packed_at(from as usize).unwrap_or_default()),
            None if answer == UNCLEAR => Answer::Unclear,
            None if answer == UNCOUNTED => Answer::Uncounted,
            None => Answer::Missing,
        }
    }

    fn packed_at(&self, from: usize) -> Option<Hunks<'_>> {
        let (len, rest) = read_leb128(self.bytes.get(from..)?)?;
        rest.get(..len as usize).map(Hunks)
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::panic, clippy::indexing_slicing)]

    use super::*;

    #[test]
    fn hunks_come_back_as_they_were_packed() {
        let sizes = [0, 1, 14, 15, 16, 127, 128, 142, 143, 70_000, u32::MAX];
        let mut hunks = Vec::new();
        for same in sizes {
            for removed in sizes {
                for added in sizes {
                    hunks.push(Hunk {
                        same,
                        removed,
                        added,
                    });
                }
            }
        }
        let mut bytes = Vec::new();
        pack(&hunks, &mut bytes);
        assert_eq!(Hunks(&bytes).collect::<Vec<_>>(), hunks);
        let mut one = Vec::new();
        pack(&hunks[..1], &mut one);
        assert_eq!(one.len(), 2);
    }

    #[test]
    fn a_tag_keeps_the_order_of_ids_and_comes_back_as_it_was_written() {
        let id = |first: [u8; 5]| {
            let mut id = [7; 20];
            id[..5].copy_from_slice(&first);
            Tag::of(&Oid(id))
        };
        let (a, b) = (id([0, 0, 0, 0, 1]), id([0xff, 0, 0, 0, 0]));
        assert!(a < b && a.start() < b.start() && !a.is_none());
        assert_ne!(id([0; 5]), Tag::NONE);
        let mut out = Vec::new();
        a.write(&mut out);
        b.write(&mut out);
        let (first, rest) = Tag::read(&out).unwrap();
        assert_eq!((first, Tag::read(rest)), (a, Some((b, &[][..]))));
        assert_eq!(Tag::read(&out[..4]), None);
    }
}
