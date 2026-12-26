use std::collections::HashMap;
use std::path::{Path, PathBuf};

use commitscape_core::CommitFlags;
use commitscape_index::cache::cols::Place;
use commitscape_index::cache::LoadLock;
use commitscape_index::{current, reading, repo_dir, CacheOptions, GixRepo, Loaded, RepoSource};
use commitscape_report::pack::{self, Pack};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

const PROGRAM: &str = concat!(env!("CARGO_PKG_VERSION"), " kept 1");

/// The folder of a repository's cache that holds what a later run may read instead of working it out. It never leaves the machine.
pub(crate) const FOLDER: &str = "kept";

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Note {
    columns: Place,
    given: u64,
    lines: Option<u32>,
    ignored: Vec<u32>,
}

/// Everything a Report is made from as an earlier run kept it, with the cache folder it lies in and the number of the state it belongs to. No Build changes that folder while `held` lives. The pack can be read without it: a command takes the pack alone and lets go of the lock.
pub(crate) struct Kept {
    pub(crate) pack: Pack,
    pub(crate) dir: PathBuf,
    pub(crate) id: u64,
    pub(crate) held: LoadLock,
}

/// A number for a list of texts, the same on every run.
pub(crate) fn number_of<T: AsRef<[u8]>>(parts: impl IntoIterator<Item = T>) -> u64 {
    let mut h = Sha256::new();
    for part in parts {
        let part = part.as_ref();
        h.update((part.len() as u64).to_le_bytes());
        h.update(part);
    }
    let mut first = [0u8; 8];
    first.copy_from_slice(h.finalize().get(..8).unwrap_or(&[0; 8]));
    u64::from_le_bytes(first)
}

/// A number for the accounts a run was given, whatever order they came in: 0 when it was given none.
pub(crate) fn given_by(accounts: Option<&HashMap<String, String>>) -> u64 {
    accounts.map_or(0, |accounts| {
        let mut pairs: Vec<_> = accounts.iter().collect();
        pairs.sort_unstable();
        number_of(pairs.into_iter().flat_map(|(email, login)| [email, login]))
    })
}

/// Reads what an earlier run kept of a repository, in place, when nothing it depends on changed since: HEAD, the refs, the mailmap, the commits blame passes through, the cache's generation, its accounts and this program's version. With `lines`, the lines must be all counted with that Bulk Commit size; with `given`, the accounts given must have been those. None without a cache, while a Build is at work on it, or when a file is damaged.
pub(crate) fn read(
    repo: &GixRepo,
    options: &CacheOptions,
    lines: Option<u32>,
    given: Option<u64>,
) -> Option<Kept> {
    let identity = repo.identity().ok()?;
    let dir = repo_dir(options, &identity)?;
    let held = reading(&dir)?;
    let id = current(options, &identity, repo.state()?, PROGRAM)?.fingerprint;
    let (mut pack, note) = pack::kept::<Note>(&dir.join(FOLDER), id)?;
    if given.is_some_and(|g| g != note.given) || lines.is_some_and(|n| note.lines != Some(n)) {
        return None;
    }
    let (commits, changes, subjects) = note.columns.open(&dir)?;
    let index = &mut pack.index;
    index.repo = identity;
    index.commits = commits;
    index.changes = changes;
    index.subjects = subjects;
    if lines.is_some() {
        for &at in &note.ignored {
            if let Some(c) = index.commits.get_mut(at as usize) {
                c.flags = c.flags.with(CommitFlags::BLAME_IGNORED);
            }
        }
    }
    Some(Kept {
        pack,
        dir,
        id,
        held,
    })
}

/// Where a run keeps what it made, once it is sure that nothing changed while it worked.
pub(crate) struct Keeping {
    pub(crate) dir: PathBuf,
    pub(crate) id: u64,
    note: Note,
}

impl Keeping {
    /// Ready to keep what was made from `loaded`, whose lock must still be held. `state` is the repository's from before it was read, `lines` the Bulk Commit size its lines are all counted with. None without a cache, without columns in it, or when the repository moved meanwhile.
    pub(crate) fn of(
        repo: &GixRepo,
        options: &CacheOptions,
        loaded: &Loaded,
        state: Option<u64>,
        lines: Option<u32>,
        given: u64,
    ) -> Option<Keeping> {
        let (dir, generation) = loaded.columns.at.as_ref()?;
        let state = state.filter(|&s| repo.state() == Some(s))?;
        let now = current(options, &loaded.index.repo, state, PROGRAM)?;
        if now.generation != *generation {
            return None;
        }
        let commits = loaded.index.commits.iter().zip(0u32..);
        Some(Keeping {
            dir: dir.clone(),
            id: now.fingerprint,
            note: Note {
                columns: Place::of(dir, *generation)?,
                given,
                lines,
                ignored: commits
                    .filter(|(c, _)| c.flags.contains(CommitFlags::BLAME_IGNORED))
                    .map(|(_, at)| at)
                    .collect(),
            },
        })
    }

    /// Keeps a pack for later runs. False when it could not be written, which costs them their time and nothing else.
    pub(crate) fn keep(&self, pack: &Pack) -> bool {
        let to: &Path = &self.dir.join(FOLDER);
        match pack::keep(pack, &self.note, to, self.id) {
            Ok(()) => true,
            Err(e) => {
                tracing::warn!("what the Report is made from was not kept: {e}");
                false
            }
        }
    }
}
