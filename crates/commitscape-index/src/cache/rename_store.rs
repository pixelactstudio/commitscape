use std::io;
use std::path::Path;

use commitscape_core::Oid;
use foldhash::HashMap;

use super::line_store::{leb128, read_leb128};
use super::log::Log;

const FILE: &str = "renames";
const MAGIC: &[u8; 8] = b"CSRENAM\x01";
const ID: usize = 8;

/// Which file each file a commit added came from: pairs of the added file's place among the commit's steps and the other's place among the files it deleted, in the order of the first.
pub(crate) type Came = Vec<(u32, u32)>;

fn key(commit: &Oid) -> u64 {
    commit
        .0
        .first_chunk::<ID>()
        .map_or(0, |b| u64::from_le_bytes(*b))
}

/// The renames found in commits with one parent, kept so files are compared for them once.
#[derive(Debug, Default)]
pub(crate) struct RenameStore {
    log: Option<Log>,
    end: u64,
    known: HashMap<u64, Came>,
}

impl RenameStore {
    /// The renames kept in a cache's folder, or none yet where there is no cache.
    pub fn in_dir(dir: Option<&Path>) -> RenameStore {
        let Some(log) = dir.map(|d| Log::at(d.join(FILE), MAGIC)) else {
            return RenameStore::default();
        };
        let blocks = log.read();
        let mut known = HashMap::default();
        for block in blocks.iter() {
            let mut rest = block;
            while let Some((id, came, after)) = record(rest) {
                known.insert(id, came);
                rest = after;
            }
        }
        RenameStore {
            end: blocks.end(),
            log: Some(log),
            known,
        }
    }

    /// The renames found in a commit, None when they were not looked for.
    pub fn of(&self, commit: &Oid) -> Option<&[(u32, u32)]> {
        self.known.get(&key(commit)).map(Vec::as_slice)
    }

    /// Adds the renames found in some commits, and keeps them where there is a cache.
    pub fn add(&mut self, found: Vec<(Oid, Came)>) -> io::Result<()> {
        let mut block = Vec::new();
        for (commit, came) in found {
            block.extend_from_slice(&key(&commit).to_le_bytes());
            leb128(&mut block, came.len() as u64);
            let mut last = 0;
            for &(to, from) in &came {
                leb128(&mut block, u64::from(to - last));
                leb128(&mut block, u64::from(from));
                last = to;
            }
            self.known.insert(key(&commit), came);
        }
        if let (Some(log), false) = (&self.log, block.is_empty()) {
            self.end = log.append(self.end, [block.as_slice()])?;
        }
        Ok(())
    }
}

fn record(bytes: &[u8]) -> Option<(u64, Came, &[u8])> {
    let (id, rest) = bytes.split_first_chunk::<ID>()?;
    let (count, mut rest) = read_leb128(rest)?;
    let mut came = Came::new();
    let mut last = 0u32;
    for _ in 0..count {
        let (to, after) = read_leb128(rest)?;
        let (from, after) = read_leb128(after)?;
        last = last.checked_add(u32::try_from(to).ok()?)?;
        came.push((last, u32::try_from(from).ok()?));
        rest = after;
    }
    Some((u64::from_le_bytes(*id), came, rest))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renames_come_back_for_the_commit_they_were_found_in() {
        let dir = tempfile::tempdir().unwrap();
        let id = |n: u8| Oid([n; 20]);
        let mut store = RenameStore::in_dir(Some(dir.path()));
        let many: Came = (0..300).map(|i| (i * 3, 299 - i)).collect();
        store
            .add(vec![
                (id(1), vec![(2, 0), (5, 0), (700, 9)]),
                (id(2), vec![]),
            ])
            .unwrap();
        store.add(Vec::new()).unwrap();
        store.add(vec![(id(3), many.clone())]).unwrap();
        for store in [store, RenameStore::in_dir(Some(dir.path()))] {
            assert_eq!(store.of(&id(1)), Some(&[(2, 0), (5, 0), (700, 9)][..]));
            assert_eq!(store.of(&id(2)), Some(&[][..]));
            assert_eq!(store.of(&id(3)), Some(many.as_slice()));
            assert_eq!(store.of(&id(4)), None);
        }
        let mut memory = RenameStore::in_dir(None);
        memory.add(vec![(id(1), vec![(1, 1)])]).unwrap();
        assert_eq!(memory.of(&id(1)), Some(&[(1, 1)][..]));
    }
}
