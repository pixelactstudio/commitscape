use commitscape_core::{CommitMeta, Index, Oid};

use crate::threads::sort_on_threads;

/// Where each commit of an Index is, by id: the first eight bytes of each id with its place, sorted, so a lookup is a binary search and a check of the whole id, in twelve bytes a commit.
pub(crate) struct CommitAt {
    keys: Vec<(u64, u32)>,
}

impl CommitAt {
    pub(crate) fn of(index: &Index) -> Self {
        let mut keys: Vec<(u64, u32)> = index
            .commits
            .iter()
            .zip(0u32..)
            .map(|(c, i)| (key(&c.id), i))
            .collect();
        sort_on_threads(&mut keys);
        CommitAt { keys }
    }

    /// The place of a commit in the Index.
    pub(crate) fn position(&self, index: &Index, id: &Oid) -> Option<u32> {
        let k = key(id);
        let from = self.keys.partition_point(|&(at, _)| at < k);
        self.keys
            .get(from..)?
            .iter()
            .take_while(|&&(at, _)| at == k)
            .find(|&&(_, i)| index.commits.get(i as usize).is_some_and(|c| c.id == *id))
            .map(|&(_, i)| i)
    }

    pub(crate) fn get<'i>(&self, index: &'i Index, id: &Oid) -> Option<&'i CommitMeta> {
        index.commits.get(self.position(index, id)? as usize)
    }
}

/// Where in the Index each of some commits is, asked for by the first eight bytes of their ids: `u32::MAX` for those it does not hold.
pub(crate) fn places(index: &Index, ids: impl Iterator<Item = u64>) -> Vec<u32> {
    let mut asked: Vec<(u64, u32)> = ids.zip(0u32..).collect();
    sort_on_threads(&mut asked);
    let mut places = vec![u32::MAX; asked.len()];
    let held = CommitAt::of(index).keys;
    let mut held = held.iter().peekable();
    for (id, n) in asked {
        while held.next_if(|h| h.0 < id).is_some() {}
        let found = held.peek().filter(|h| h.0 == id);
        if let (Some(&&(_, place)), Some(slot)) = (found, places.get_mut(n as usize)) {
            *slot = place;
        }
    }
    places
}

fn key(id: &Oid) -> u64 {
    let mut head = [0u8; 8];
    head.copy_from_slice(id.0.get(..8).unwrap_or(&[0; 8]));
    u64::from_le_bytes(head)
}
