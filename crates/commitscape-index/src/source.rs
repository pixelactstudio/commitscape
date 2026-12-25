use std::collections::HashSet;
use std::ops::ControlFlow;

use commitscape_core::{CommitKind, LineDelta, Oid};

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
    pub numbers: Option<Numbers<'a>>,
}

/// What a walk on several threads worked out about a commit already: the numbers the thread `read_by` gave its author and co-authors, and `told_by` the path of each of its changes, so a sink looks each of them up once; the Commit Kind it has with its files read; where in the walk each parent comes, `NO_PARENT` for one it does not hand over; and the id of each of those, with its time when it was read.
#[derive(Debug, Clone, Copy)]
pub struct Numbers<'a> {
    pub read_by: u32,
    pub author: u32,
    pub co_authors: &'a [u32],
    pub told_by: u32,
    pub paths: &'a [u32],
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

pub type LineSink<'a> = &'a mut dyn FnMut(Oid, &[RawChange<'_>], &[Option<LineDelta>]);

#[derive(Debug, Clone, Copy)]
pub struct LineWork<'a> {
    pub id: Oid,
    pub time: i64,
    pub mainline: bool,
    pub skip: &'a [bool],
}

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

    fn count_lines(
        &self,
        work: &[LineWork<'_>],
        until: Option<std::time::Instant>,
        sink: LineSink<'_>,
    ) -> Result<(), Self::Error>;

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

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Moves {
    pub deleted: Vec<(Vec<u8>, Oid)>,
    pub added: Vec<(Vec<u8>, Oid)>,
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
