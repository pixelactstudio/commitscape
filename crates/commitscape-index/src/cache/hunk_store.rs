use std::io;
use std::path::Path;

use commitscape_core::{Index, Oid};

use super::line_store::{leb128, read_leb128};
use super::log::{Blocks, Log};
use crate::commit_at::places;
use crate::hunks::Hunks;

const FILE: &str = "hunks";
const MAGIC: &[u8; 8] = b"CSHUNKS\x01";
const ID: usize = 8;

/// Keeps the hunks the line pass found, so who owns a line is worked out from them and not from the files: for each commit counted, one place for each path it changed, in the order git lists them.
pub(crate) struct HunkStore {
    log: Log,
    end: u64,
}

impl HunkStore {
    pub fn in_dir(dir: &Path) -> HunkStore {
        let log = Log::at(dir.join(FILE), MAGIC);
        HunkStore {
            end: log.read().end(),
            log,
        }
    }

    /// Writes a block after those there are.
    pub fn append(&mut self, block: &HunkBlock) -> io::Result<()> {
        if !block.records.is_empty() {
            self.end = self.log.append(self.end, [block.records.as_slice()])?;
        }
        Ok(())
    }
}

/// The hunks of some commits, packed to be written at once.
#[derive(Default)]
pub(crate) struct HunkBlock {
    records: Vec<u8>,
    body: Vec<u8>,
}

impl HunkBlock {
    /// Adds the hunks of one commit: for each path it changed, those found there, or none when they were not looked for.
    pub fn add<'h>(&mut self, commit: &Oid, changes: impl Iterator<Item = Option<Hunks<'h>>>) {
        self.body.clear();
        let mut whole = 0;
        for hunks in changes {
            match hunks {
                Some(Hunks(bytes)) => {
                    leb128(&mut self.body, bytes.len() as u64 + 1);
                    self.body.extend_from_slice(bytes);
                    whole = self.body.len();
                }
                None => leb128(&mut self.body, 0),
            }
        }
        if whole == 0 {
            return;
        }
        let id = commit.0.get(..ID).unwrap_or_default();
        self.records.extend_from_slice(id);
        leb128(&mut self.records, whole as u64);
        let body = self.body.get(..whole).unwrap_or_default();
        self.records.extend_from_slice(body);
    }
}

fn record(bytes: &[u8]) -> Option<(u64, &[u8], &[u8])> {
    let (id, rest) = bytes.split_first_chunk::<ID>()?;
    let (len, rest) = read_leb128(rest)?;
    let (body, rest) = rest.split_at_checked(usize::try_from(len).ok()?)?;
    Some((u64::from_le_bytes(*id), body, rest))
}

/// The hunks kept for the commits of an Index: for each, by its place there, which block they are in, counted from 1, and where their record begins in it.
#[derive(Default)]
pub(crate) struct KeptHunks {
    blocks: Blocks,
    at: Vec<[u32; 2]>,
}

impl KeptHunks {
    pub fn in_dir(dir: &Path, index: &Index) -> KeptHunks {
        let blocks = Log::at(dir.join(FILE), MAGIC).read();
        let (mut ids, mut records) = (Vec::new(), Vec::new());
        for (n, block) in (1u32..).zip(blocks.iter()) {
            let mut rest = block;
            while let Some((id, _, after)) = record(rest) {
                ids.push(id);
                records.push([n, (block.len() - rest.len()) as u32]);
                rest = after;
            }
        }
        let mut at = vec![[0; 2]; index.commits.len()];
        for (place, record) in places(index, ids.into_iter()).into_iter().zip(records) {
            if let Some(slot) = at.get_mut(place as usize) {
                *slot = record;
            }
        }
        KeptHunks { blocks, at }
    }

    /// The hunks of each path a commit changed, in the order git lists them. None where they were not kept.
    pub fn of(&self, commit: u32) -> impl Iterator<Item = Option<Hunks<'_>>> {
        let kept = self.at.get(commit as usize).and_then(|&[block, from]| {
            let block = self.blocks.get(block.checked_sub(1)? as usize);
            Some(record(block.get(from as usize..)?)?.1)
        });
        let mut rest = kept.unwrap_or_default();
        std::iter::from_fn(move || {
            let Some((len, after)) = read_leb128(rest) else {
                return Some(None);
            };
            rest = after;
            let len = usize::try_from(len).ok()?.checked_sub(1);
            Some(len.and_then(|len| {
                let (bytes, after) = rest.split_at_checked(len)?;
                rest = after;
                Some(Hunks(bytes))
            }))
        })
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use super::*;
    use crate::source::RawChangeKind::Modified;
    use crate::{index_from_scratch, ScriptedRepo};

    #[test]
    fn hunks_come_back_for_each_change_of_the_commit_they_were_kept_for() {
        let dir = tempfile::tempdir().unwrap();
        let who = ("Alice Example", "alice@example.com");
        let repo = (0..4u8).fold(ScriptedRepo::new(), |repo, n| {
            repo.commit(i64::from(n), who, &[(b"a.rs", Modified, Oid([n + 1; 20]))])
        });
        let index = index_from_scratch(&repo).unwrap();
        let id = |n: usize| index.commits[n].id;
        let (a, b) = ([1u8, 2, 3], [9u8; 300]);
        let block = |n: usize, hunks: &[Option<Hunks<'_>>]| {
            let mut block = HunkBlock::default();
            block.add(&id(n), hunks.iter().copied());
            block
        };
        let mut store = HunkStore::in_dir(dir.path());
        let first = [None, Some(Hunks(&a)), Some(Hunks(&[])), None];
        store.append(&block(0, &first)).unwrap();
        let mut more = block(1, &[None, None]);
        more.add(&Oid([7; 20]), [Some(Hunks(&a))].into_iter());
        more.add(&id(2), [Some(Hunks(&b))].into_iter());
        store.append(&more).unwrap();
        store.append(&block(3, &[None])).unwrap();
        let of = |n: u32| {
            let kept = KeptHunks::in_dir(dir.path(), &index);
            let found = kept.of(n).take(4);
            found
                .map(|h| h.map(|h| h.0.to_vec()))
                .collect::<Vec<Option<Vec<u8>>>>()
        };
        assert_eq!(of(0), [None, Some(a.to_vec()), Some(Vec::new()), None]);
        assert_eq!(of(1), [None, None, None, None]);
        assert_eq!(of(2), [Some(b.to_vec()), None, None, None]);
        assert_eq!(of(3), [None, None, None, None]);
        assert_eq!(of(4), [None, None, None, None]);

        let mut store = HunkStore::in_dir(dir.path());
        store.append(&block(0, &[Some(Hunks(&b))])).unwrap();
        assert_eq!(of(0), [Some(b.to_vec()), None, None, None]);
        assert_eq!(of(2), [Some(b.to_vec()), None, None, None]);
    }
}
