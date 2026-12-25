use std::collections::HashSet;
use std::ops::ControlFlow;

use commitscape_core::{CommitKind, Oid};

use crate::differ::Hunk;
use crate::hunks::{Compared, How, Pair, Tag, Text};
use crate::mailmap::Mailmap;

pub type Frontier = HashSet<Oid>;

pub type Parents = Vec<(Oid, i64)>;

pub trait Indexed: Sync {
    fn contains(&self, id: &Oid) -> bool;

    fn is_empty(&self) -> bool;
}

impl Indexed for HashSet<Oid> {
    fn contains(&self, id: &Oid) -> bool {
        HashSet::contains(self, id)
    }

    fn is_empty(&self) -> bool {
        HashSet::is_empty(self)
    }
}

#[derive(Debug, Clone, Copy)]
pub struct RawCommit<'a> {
    pub id: Oid,
    pub time: i64,
    pub author_name: &'a [u8],
    pub author_email: &'a [u8],
    pub author_time: i64,
    pub author_offset: i32,
    pub kind: CommitKind,
    pub subject: &'a str,
    pub parent_count: usize,
    pub co_authors: &'a [(&'a [u8], &'a [u8])],
    pub taken: &'a [Taken<'a>],
    pub numbers: Option<Numbers<'a>>,
}

/// A file, or everything in a folder, that a commit holds differently from its first parent without having changed it: a merge holds it as another parent does, or, from none of them, a submodule came there or went and left nothing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Taken<'a> {
    pub path: &'a [u8],
    pub folder: bool,
    pub from: Option<usize>,
}

/// What a walk on several threads worked out about a commit already: the numbers the thread `read_by` gave its author and co-authors, and `told_by` the path of each of its changes and of what it took, so a sink looks each of them up once; the Commit Kind it has with its files read; where in the walk each parent comes, `NO_PARENT` for one it does not hand over; and the id of each of those, with its time when it was read.
#[derive(Debug, Clone, Copy)]
pub struct Numbers<'a> {
    pub read_by: u32,
    pub author: u32,
    pub co_authors: &'a [u32],
    pub told_by: u32,
    pub paths: &'a [u32],
    pub taken: &'a [u32],
    pub kind: CommitKind,
    pub parents: &'a [u32],
    pub outside: &'a [(Oid, Option<i64>)],
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RawChangeKind {
    Added,
    Modified,
    Deleted,
}

#[derive(Debug, Clone, Copy)]
pub struct RawChange<'a> {
    pub path: &'a [u8],
    pub kind: RawChangeKind,
    pub blob: Oid,
    /// The version of the file there was before, when a commit with one parent changed it.
    pub before: Option<Tag>,
    pub symlink: bool,
}

pub trait CommitSink {
    /// So many commits and changes are about to come, and maybe more after them.
    fn on_start(&mut self, _commits: usize, _changes: usize) {}

    fn on_commit(&mut self, commit: &RawCommit<'_>, changes: &[RawChange<'_>]) -> ControlFlow<()>;

    fn on_progress(&mut self, _done: u64, _total: u64) {}
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HeadEntry {
    pub path: Vec<u8>,
    pub blob: Oid,
    pub symlink: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HeadChange {
    pub entry: HeadEntry,
    pub kind: RawChangeKind,
}

pub type BlobSink<'a> = &'a (dyn Fn(usize, &[u8]) + Sync);

pub type TextSink<'a> = &'a (dyn Fn(usize, Text<'_>) + Sync);

/// A version of a file: how its blob's id begins, and a commit that holds it and its path there, which tell it from another whose id begins so.
#[derive(Debug, Clone, Copy)]
pub struct HeldAt<'a> {
    pub tag: Tag,
    pub commit: Oid,
    pub path: &'a [u8],
}

/// What there is between two versions of a file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Between<'a> {
    /// The repository does not hold one of them.
    Missing,
    /// One of them is too large to be compared.
    TooLarge,
    Hunks(&'a [Hunk]),
}

/// Compares versions as they are asked for, whatever they hold, keeping those it read for a while.
pub trait Versions<E> {
    fn compare(
        &mut self,
        before: HeldAt<'_>,
        after: HeldAt<'_>,
        how: How,
    ) -> Result<Between<'_>, E>;
}

pub type Comparing<'a, E> = &'a (dyn Fn(usize, &mut dyn Versions<E>) -> Result<(), E> + Sync);

/// Opens a repository once more, on whichever thread asks.
pub type Opener<S> = Box<dyn Fn() -> S + Send + Sync>;

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct WalkStats {
    pub commits_visited: u64,
    pub history_truncated: bool,
}

pub trait RepoSource {
    type Error: std::error::Error + Send + Sync + 'static;

    fn identity(&self) -> Result<commitscape_core::RepoIdentity, Self::Error>;

    fn tips(&self) -> Result<Vec<Oid>, Self::Error>;

    fn refs_fingerprint(&self) -> Result<u64, Self::Error>;

    fn all_reachable(&self, commits: &[Oid], from: &[Oid]) -> Result<bool, Self::Error>;

    fn mailmap(&self) -> Result<Mailmap, Self::Error>;

    fn mailmap_fingerprint(&self) -> Result<u64, Self::Error>;

    fn remote_url(&self) -> Option<String> {
        None
    }

    fn walk_history(
        &self,
        indexed: &dyn Indexed,
        sink: &mut dyn CommitSink,
    ) -> Result<WalkStats, Self::Error>;

    fn head_commit(&self) -> Result<Option<Oid>, Self::Error>;

    fn head_files(&self) -> Result<Vec<HeadEntry>, Self::Error>;

    fn head_changes(&self, since: Oid) -> Result<Option<Vec<HeadChange>>, Self::Error>;

    fn read_blobs(&self, blobs: &[Oid], sink: BlobSink<'_>) -> Result<(), Self::Error>;

    /// Which of the blobs to read first, second and so on for the least work.
    fn reading_order(&self, blobs: &[Oid]) -> Vec<usize> {
        (0..blobs.len()).collect()
    }

    /// What opens this repository on other threads beside this one, None for a source that is read on one only.
    fn opener(&self) -> Option<Opener<Self>>
    where
        Self: Sized,
    {
        None
    }

    /// Compares the two versions of each pair to count lines, with one answer for each run of pairs, None for those no time was left for. What the pairs of a run have in common is read once.
    fn compare_versions(
        &self,
        runs: &[&[Pair]],
        until: Option<std::time::Instant>,
    ) -> Result<Vec<Option<Compared>>, Self::Error>;

    /// Compares two versions of a file, each given by a commit that holds it and its path there, as `compare_versions` does a pair whose tags are not clear.
    fn compare_at(
        &self,
        before: Option<(Oid, &[u8])>,
        after: Option<(Oid, &[u8])>,
    ) -> Result<Compared, Self::Error>;

    /// Runs `work` for each number below `parts`, several at once, each with something that compares the versions it asks for.
    fn with_versions(
        &self,
        parts: usize,
        work: Comparing<'_, Self::Error>,
    ) -> Result<(), Self::Error>;

    /// Reads versions, in any order and on several threads at once, handing each to `sink` with its place.
    fn read_versions(&self, versions: &[Tag], sink: TextSink<'_>) -> Result<(), Self::Error>;

    /// How many bytes each version has, None where the repository does not hold it or its tag is not clear.
    fn sizes_of(&self, versions: &[Tag]) -> Result<Vec<Option<u64>>, Self::Error>;

    /// The blob a commit holds at a path.
    fn blob_at(&self, commit: Oid, path: &[u8]) -> Result<Option<Oid>, Self::Error>;

    /// The files a parent of a commit holds and the commit does not, each with its blob.
    fn files_lost(&self, commit: Oid, parent: Oid) -> Result<Files, Self::Error>;

    /// The text of a blob, None when the repository does not hold it.
    fn text_of(&self, blob: Oid) -> Result<Option<Vec<u8>>, Self::Error>;

    /// The blob each commit holds at its path, in the order asked.
    fn blobs_at(&self, wanted: &[(Oid, &[u8])]) -> Result<Vec<Option<Oid>>, Self::Error> {
        let found = wanted
            .iter()
            .map(|&(commit, path)| self.blob_at(commit, path));
        found.collect()
    }

    /// Reads blobs that may not be held, in any order and on several threads at once, handing each to `sink` with its place.
    fn read_texts(&self, blobs: &[Oid], sink: TextSink<'_>) -> Result<(), Self::Error> {
        for (n, &blob) in blobs.iter().enumerate() {
            match self.text_of(blob)? {
                Some(text) => sink(n, Text::Held(&text)),
                None => sink(n, Text::Missing),
            }
        }
        Ok(())
    }

    /// How many bytes each blob has, None where the repository does not hold it.
    fn blob_sizes(&self, blobs: &[Oid]) -> Result<Vec<Option<u64>>, Self::Error> {
        let sizes = blobs.iter().map(|&blob| {
            let text = self.text_of(blob)?;
            Ok(text.map(|text| text.len() as u64))
        });
        sizes.collect()
    }

    fn head_history(
        &self,
        visit: &mut dyn FnMut(Oid, i64, &[Oid]),
    ) -> Result<Option<Oid>, Self::Error>;

    fn history_parents(&self, visit: &mut dyn FnMut(Oid, &[Oid])) -> Result<(), Self::Error>;

    fn parents_of(&self, ids: &[Oid]) -> Result<Vec<Option<Parents>>, Self::Error>;

    fn blame_ignore_revs(&self) -> Result<Vec<Oid>, Self::Error>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BlameCommit {
    pub time: i64,
    pub parents: Vec<Oid>,
}

/// Files by their paths, each with its blob.
pub type Files = Vec<(Vec<u8>, Oid)>;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Moves {
    pub deleted: Files,
    pub added: Files,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InParent {
    Same,
    Changed(Oid),
    Absent,
}

pub trait BlameThreads: Sync {
    type Local: BlameSource;

    fn local(&self) -> Self::Local;
}

pub trait BlameSource {
    type Error: std::error::Error + Send + Sync + 'static;

    fn blame_commit(&self, id: Oid) -> Result<Option<BlameCommit>, Self::Error>;

    fn blame_compare(
        &self,
        commit: Oid,
        parent: Oid,
        paths: &[&[u8]],
    ) -> Result<Vec<InParent>, Self::Error>;

    fn blame_moves(&self, commit: Oid, parent: Oid) -> Result<Moves, Self::Error>;

    fn blame_blob(&self, blob: Oid) -> Result<Vec<u8>, Self::Error>;

    fn blame_size(&self, blob: Oid) -> Result<Option<u64>, Self::Error> {
        let _ = blob;
        Ok(None)
    }
}
