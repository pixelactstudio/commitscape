use std::ops::Range;
use std::sync::atomic::{AtomicUsize, Ordering};

use commitscape_core::Oid;
use gix::objs::{Find, FindExt};
use gix::ObjectId;

use super::tree_diff::DiffError;
use super::walk::tree_of_commit;
use super::{GixError, GixRepo};
use crate::source::BlobSink;

const LOOKUPS: usize = 32;

const BLOBS: usize = 64;

const THREAD_OBJECT_CACHE_BYTES: usize = 4 * 1024 * 1024;

const THREAD_DELTA_CACHE_BYTES: usize = 8 * 1024 * 1024;

/// What a commit's tree holds at a path: no file, the same entry as the commit it is held against, or a file with its mode and blob.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Held {
    Nothing,
    AsBefore,
    File { mode: u16, id: Oid },
}

/// The paths to look up in a commit's tree, by their places in a sorted list of paths, and the commit whose tree they are held against.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Lookup {
    pub commit: Oid,
    pub against: Option<Oid>,
    pub paths: Vec<u32>,
}

type Entry = Option<(u16, ObjectId)>;

struct Group<'n> {
    name: &'n [u8],
    folder: bool,
    paths: Range<usize>,
}

impl GixRepo {
    /// What each lookup's commit holds at its paths, in the order asked, read on several threads. Folders that are the same in both trees are not opened.
    pub fn held_at(
        &self,
        names: &[Vec<u8>],
        lookups: &[Lookup],
    ) -> Result<Vec<Vec<Held>>, GixError> {
        let sync = &self.sync;
        let next = AtomicUsize::new(0);
        let threads = crate::threads::threads(lookups.len().div_ceil(LOOKUPS));
        let read = || -> Result<Vec<(usize, Vec<Held>)>, GixError> {
            let mut repo = sync.to_thread_local();
            repo.object_cache_size_if_unset(THREAD_OBJECT_CACHE_BYTES);
            repo.objects.set_pack_cache(|| {
                Box::new(gix::odb::pack::cache::lru::MemoryCappedHashmap::new(
                    THREAD_DELTA_CACHE_BYTES,
                ))
            });
            let mut found = Vec::new();
            loop {
                let start = next.fetch_add(LOOKUPS, Ordering::Relaxed);
                let chunk = lookups
                    .get(start..(start + LOOKUPS).min(lookups.len()))
                    .unwrap_or(&[]);
                if chunk.is_empty() {
                    return Ok(found);
                }
                for (i, lookup) in chunk.iter().enumerate() {
                    found.push((start + i, held(&repo, names, lookup)?));
                }
            }
        };
        let mut all = std::thread::scope(|scope| {
            let workers: Vec<_> = (0..threads).map(|_| scope.spawn(read)).collect();
            let mut all = Vec::with_capacity(lookups.len());
            for worker in workers {
                all.extend(worker.join().unwrap_or_else(|_| Err(stopped()))?);
            }
            Ok::<_, GixError>(all)
        })?;
        all.sort_unstable_by_key(|(i, _)| *i);
        Ok(all.into_iter().map(|(_, held)| held).collect())
    }

    /// `held_at` for one lookup, on the calling thread and with its caches.
    pub fn held_here(&self, names: &[Vec<u8>], lookup: &Lookup) -> Result<Vec<Held>, GixError> {
        held(&self.repo, names, lookup)
    }

    /// Hands each blob this clone holds to `sink` with its place in the list, on several threads, and gives the places of those it does not hold.
    pub fn blobs_held(&self, blobs: &[Oid], sink: BlobSink<'_>) -> Vec<usize> {
        let sync = &self.sync;
        let next = AtomicUsize::new(0);
        let threads = crate::threads::threads(blobs.len().div_ceil(BLOBS));
        let read = || {
            let repo = sync.to_thread_local();
            let mut objects = repo.objects.clone();
            objects.set_pack_cache(|| {
                Box::new(gix::odb::pack::cache::lru::MemoryCappedHashmap::new(
                    THREAD_DELTA_CACHE_BYTES,
                ))
            });
            let mut lacking = Vec::new();
            let mut buf = Vec::new();
            loop {
                let start = next.fetch_add(BLOBS, Ordering::Relaxed);
                let chunk = blobs
                    .get(start..(start + BLOBS).min(blobs.len()))
                    .unwrap_or(&[]);
                if chunk.is_empty() {
                    return lacking;
                }
                for (i, id) in chunk.iter().enumerate() {
                    let found = GixRepo::to_gix(*id)
                        .and_then(|id| objects.try_find(&id, &mut buf).ok().flatten())
                        .filter(|found| found.kind.is_blob());
                    match found {
                        Some(blob) => sink(start + i, blob.data),
                        None => lacking.push(start + i),
                    }
                }
            }
        };
        let mut lacking: Vec<usize> = std::thread::scope(|scope| {
            let workers: Vec<_> = (0..threads).map(|_| scope.spawn(read)).collect();
            workers
                .into_iter()
                .flat_map(|w| w.join().unwrap_or_default())
                .collect()
        });
        lacking.sort_unstable();
        lacking
    }
}

fn stopped() -> GixError {
    GixError::Git {
        context: "looking up files in old commits",
        source: "a thread stopped".into(),
    }
}

fn held(repo: &gix::Repository, names: &[Vec<u8>], lookup: &Lookup) -> Result<Vec<Held>, GixError> {
    let tree_of = |id: Oid| -> Result<ObjectId, GixError> {
        let id = GixRepo::to_gix(id).ok_or(GixError::UnsupportedHash)?;
        tree_of_commit(repo, id)?.ok_or_else(|| GixError::Git {
            context: "looking up files in old commits",
            source: "this clone lacks a commit".into(),
        })
    };
    let tree = tree_of(lookup.commit)?;
    let against = lookup.against.map(tree_of).transpose()?;
    let mut out = vec![Held::Nothing; lookup.paths.len()];
    Finder {
        objects: &repo.objects,
        empty_tree: ObjectId::empty_tree(repo.object_hash()),
        names,
        buf: Vec::new(),
    }
    .level(&lookup.paths, 0, Some(tree), against.map(Some), &mut out)
    .map_err(|source| GixError::Git {
        context: "looking up files in old commits",
        source,
    })?;
    Ok(out)
}

struct Finder<'r, F> {
    objects: &'r F,
    empty_tree: ObjectId,
    names: &'r [Vec<u8>],
    buf: Vec<u8>,
}

impl<'r, F: Find> Finder<'r, F> {
    fn level(
        &mut self,
        paths: &[u32],
        depth: usize,
        tree: Option<ObjectId>,
        against: Option<Option<ObjectId>>,
        out: &mut [Held],
    ) -> Result<(), DiffError> {
        if against == Some(tree) {
            out.fill(Held::AsBefore);
            return Ok(());
        }
        if tree.is_none() {
            out.fill(Held::Nothing);
            return Ok(());
        }
        let groups = self.groups(paths, depth);
        let here = self.entries(tree, &groups)?;
        let there = match against {
            Some(other) => Some(self.entries(other, &groups)?),
            None => None,
        };
        for (i, group) in groups.iter().enumerate() {
            let entry = here.get(i).copied().flatten();
            let other = there
                .as_ref()
                .map(|entries| entries.get(i).copied().flatten());
            let Some(slots) = out.get_mut(group.paths.clone()) else {
                continue;
            };
            if group.folder {
                self.level(
                    paths.get(group.paths.clone()).unwrap_or(&[]),
                    depth + group.name.len() + 1,
                    entry.map(|(_, id)| id),
                    other.map(|o| o.map(|(_, id)| id)),
                    slots,
                )?;
            } else {
                slots.fill(match entry {
                    _ if other == Some(entry) => Held::AsBefore,
                    None => Held::Nothing,
                    Some((mode, id)) => Held::File {
                        mode,
                        id: Oid::from_bytes(id.as_bytes()).ok_or(GixError::UnsupportedHash)?,
                    },
                });
            }
        }
        Ok(())
    }

    fn groups(&self, paths: &[u32], depth: usize) -> Vec<Group<'r>> {
        let names: &'r [Vec<u8>] = self.names;
        let mut groups: Vec<Group<'r>> = Vec::new();
        for (i, &path) in paths.iter().enumerate() {
            let rest = names
                .get(path as usize)
                .and_then(|n| n.get(depth..))
                .unwrap_or(&[]);
            let slash = rest.iter().position(|b| *b == b'/');
            let name = rest.get(..slash.unwrap_or(rest.len())).unwrap_or(rest);
            let folder = slash.is_some();
            match groups.last_mut() {
                Some(g) if g.name == name && g.folder == folder => g.paths.end = i + 1,
                _ => groups.push(Group {
                    name,
                    folder,
                    paths: i..i + 1,
                }),
            }
        }
        groups.sort_by(|a, b| (a.name, a.folder).cmp(&(b.name, b.folder)));
        groups
    }

    fn entries(
        &mut self,
        tree: Option<ObjectId>,
        groups: &[Group<'_>],
    ) -> Result<Vec<Entry>, DiffError> {
        let mut found = vec![None; groups.len()];
        let Some(tree) = tree.filter(|t| *t != self.empty_tree) else {
            return Ok(found);
        };
        let mut left = groups.len();
        for entry in self.objects.find_tree_iter(&tree, &mut self.buf)? {
            let entry = entry?;
            let name: &[u8] = entry.filename;
            let folder = entry.mode.is_tree();
            let Ok(at) = groups.binary_search_by(|g| (g.name, g.folder).cmp(&(name, folder)))
            else {
                continue;
            };
            if let Some(slot) = found.get_mut(at) {
                *slot = Some((entry.mode.kind() as u16, entry.oid.to_owned()));
                left -= 1;
                if left == 0 {
                    break;
                }
            }
        }
        Ok(found)
    }
}
