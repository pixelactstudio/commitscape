use std::fs::File;
use std::io::{BufWriter, Write};
use std::mem::{offset_of, size_of};
use std::ops::ControlFlow;
use std::path::{Path, PathBuf};

use commitscape_core::{
    ChangeKind, CoAuthor, Column, CommitFlags, CommitKind, CommitMeta, FileChange, FileHistory,
    HistorySpan, Index, Oid, PathEvent, PathId, PathTable, Record, RepoIdentity, Signature,
    SignatureId,
};
use commitscape_map::Records;

use crate::hash_index::HashIndex;
use crate::identity::resolve_authors;
use crate::identity::IdentityRules;
use crate::source::{CommitSink, Numbers, RawChange, RawChangeKind, RawCommit};

#[derive(Debug, Clone, Copy)]
#[repr(C)]
struct PendingChange {
    path: PathId,
    from: PathId,
    kind: ChangeKind,
}

impl Record for PendingChange {
    const SIZE: usize = size_of::<PendingChange>();

    fn write_to(&self, out: &mut [u8]) {
        out.fill(0);
        for (at, bytes) in [
            (offset_of!(PendingChange, path), self.path.0.to_ne_bytes()),
            (offset_of!(PendingChange, from), self.from.0.to_ne_bytes()),
        ] {
            if let Some(slot) = out.get_mut(at..at + 4) {
                slot.copy_from_slice(&bytes);
            }
        }
        if let Some(slot) = out.get_mut(offset_of!(PendingChange, kind)) {
            *slot = self.kind as u8;
        }
    }

    fn valid(bytes: &[u8]) -> bool {
        bytes
            .get(offset_of!(PendingChange, kind))
            .is_some_and(|&k| k < 4)
    }
}

/// Records kept in memory, or appended to a file and mapped once all are written, so a long history does not sit on the heap.
enum Spill<T: Record> {
    Memory(Vec<T>),
    File {
        out: BufWriter<File>,
        path: PathBuf,
        len: usize,
        buf: Vec<u8>,
        failed: Option<std::io::Error>,
    },
}

impl<T: Record> Spill<T> {
    fn at(dir: Option<&Path>, name: &str) -> std::io::Result<Spill<T>> {
        let Some(dir) = dir else {
            return Ok(Spill::Memory(Vec::new()));
        };
        let path = dir.join(format!("building.{name}"));
        Ok(Spill::File {
            out: BufWriter::with_capacity(1 << 20, File::create(&path)?),
            path,
            len: 0,
            buf: vec![0; T::SIZE],
            failed: None,
        })
    }

    fn len(&self) -> usize {
        match self {
            Spill::Memory(v) => v.len(),
            Spill::File { len, .. } => *len,
        }
    }

    fn extend(&mut self, items: &[T]) {
        match self {
            Spill::Memory(v) => v.extend_from_slice(items),
            Spill::File {
                out,
                len,
                buf,
                failed,
                ..
            } => {
                for item in items {
                    item.write_to(buf);
                    if let Err(e) = out.write_all(buf) {
                        failed.get_or_insert(e);
                    }
                }
                *len += items.len();
            }
        }
    }

    fn push(&mut self, item: T) {
        self.extend(&[item]);
    }

    fn done(self) -> std::io::Result<Column<T>> {
        match self {
            Spill::Memory(v) => Ok(v.into()),
            Spill::File {
                out,
                path,
                len,
                failed,
                ..
            } => {
                if let Some(e) = failed {
                    return Err(e);
                }
                let file = out
                    .into_inner()
                    .map_err(std::io::IntoInnerError::into_error)?;
                drop(file);
                let file = File::open(&path)?;
                let records = Records::<T>::open(&file, 0, len)?;
                let _ = std::fs::remove_file(&path);
                Ok(Column::mapped(Box::new(records)))
            }
        }
    }
}

#[derive(Debug, Clone, Copy)]
struct PendingCommit {
    id: Oid,
    time: i64,
    signature: SignatureId,
    flags: CommitFlags,
    changes_start: u32,
    changes_len: u32,
    offset_minutes: i16,
    author_delta: i32,
    kind: CommitKind,
    subject_start: u32,
    subject_len: u8,
}

/// The ids of what the threads of a walk numbered, by thread and number.
#[derive(Default)]
struct Ids(Vec<Vec<Option<u32>>>);

impl Ids {
    fn get(&self, (thread, number): (u32, u32)) -> Option<u32> {
        *self.0.get(thread as usize)?.get(number as usize)?
    }

    fn set(&mut self, (thread, number): (u32, u32), id: u32) {
        let (thread, number) = (thread as usize, number as usize);
        if self.0.len() <= thread {
            self.0.resize_with(thread + 1, Vec::new);
        }
        if let Some(ids) = self.0.get_mut(thread) {
            if ids.len() <= number {
                ids.resize(number + 1, None);
            }
            if let Some(slot) = ids.get_mut(number) {
                *slot = Some(id);
            }
        }
    }
}

fn signature_hash(name: &[u8], email: &[u8]) -> u64 {
    let mut h = xxhash_rust::xxh3::Xxh3::new();
    h.update(&(name.len() as u64).to_le_bytes());
    h.update(name);
    h.update(email);
    h.digest()
}

pub type Merge<'a> = dyn FnMut(
        &Index,
        &[CommitMeta],
        &[FileChange],
        &[u8],
    ) -> Option<(Column<CommitMeta>, Column<FileChange>, Column<u8>)>
    + 'a;

pub struct IndexBuilder {
    rules: IdentityRules,
    paths: PathTable,
    path_ids: HashIndex,
    signatures: Vec<Signature>,
    used: Vec<u32>,
    signature_ids: HashIndex,
    commits: Vec<PendingCommit>,
    pending: Spill<PendingChange>,
    subjects: Spill<u8>,
    spill: Option<PathBuf>,
    base: Option<Index>,
    co_authors: Vec<CoAuthor>,
    numbered_paths: Ids,
    numbered_signatures: Ids,
}

impl IndexBuilder {
    pub fn new(rules: IdentityRules) -> Self {
        IndexBuilder {
            rules,
            paths: PathTable::default(),
            path_ids: HashIndex::default(),
            signatures: Vec::new(),
            used: Vec::new(),
            signature_ids: HashIndex::default(),
            commits: Vec::new(),
            pending: Spill::Memory(Vec::new()),
            subjects: Spill::Memory(Vec::new()),
            spill: None,
            base: None,
            co_authors: Vec::new(),
            numbered_paths: Ids::default(),
            numbered_signatures: Ids::default(),
        }
    }

    /// A builder that keeps the changes and subjects it gathers, and the columns it lays out, in files in `dir` rather than on the heap; `finish_spilled` finishes it.
    pub fn spilling(rules: IdentityRules, dir: &Path) -> std::io::Result<Self> {
        Ok(IndexBuilder {
            pending: Spill::at(Some(dir), "pending")?,
            subjects: Spill::at(Some(dir), "text")?,
            spill: Some(dir.to_path_buf()),
            ..IndexBuilder::new(rules)
        })
    }

    pub fn resume(mut index: Index, rules: IdentityRules) -> Self {
        let paths = std::mem::take(&mut index.paths);
        let mut path_ids = HashIndex::default();
        for (id, name) in paths.path_names() {
            path_ids.insert(xxhash_rust::xxh3::xxh3_64(name), id.0);
        }
        let (signatures, used) = std::mem::take(&mut index.authors).into_signatures();
        let mut signature_ids = HashIndex::default();
        for (i, s) in signatures.iter().enumerate() {
            signature_ids.insert(
                signature_hash(s.name.as_bytes(), s.email.as_bytes()),
                i as u32,
            );
        }
        IndexBuilder {
            rules,
            paths,
            path_ids,
            signatures,
            used,
            signature_ids,
            commits: Vec::new(),
            pending: Spill::Memory(Vec::new()),
            subjects: Spill::Memory(Vec::new()),
            spill: None,
            base: Some(index),
            co_authors: Vec::new(),
            numbered_paths: Ids::default(),
            numbered_signatures: Ids::default(),
        }
    }

    pub fn commit_count(&self) -> usize {
        self.commits.len()
    }

    pub fn added_ids(&self) -> Vec<Oid> {
        self.commits.iter().map(|c| c.id).collect()
    }

    pub fn oldest_pending_time(&self) -> Option<i64> {
        self.commits.iter().map(|c| c.time).min()
    }

    fn path_id(&mut self, path: &[u8]) -> PathId {
        let hash = xxhash_rust::xxh3::xxh3_64(path);
        let paths = &self.paths;
        if let Some(id) = self
            .path_ids
            .get(hash, |id| paths.path_name(PathId(id)) == Some(path))
        {
            return PathId(id);
        }
        let id = self.paths.push_path(path);
        self.path_ids.insert(hash, id.0);
        id
    }

    fn path_numbered(&mut self, number: Option<(u32, u32)>, path: &[u8]) -> PathId {
        let Some(number) = number else {
            return self.path_id(path);
        };
        if let Some(id) = self.numbered_paths.get(number) {
            return PathId(id);
        }
        let id = self.path_id(path);
        self.numbered_paths.set(number, id.0);
        id
    }

    fn signature_numbered(
        &mut self,
        number: Option<(u32, u32)>,
        name: &[u8],
        email: &[u8],
    ) -> SignatureId {
        let Some(number) = number else {
            return self.signature_id(name, email);
        };
        if let Some(id) = self.numbered_signatures.get(number) {
            return SignatureId(id);
        }
        let id = self.signature_id(name, email);
        self.numbered_signatures.set(number, id.0);
        id
    }

    fn signature_id(&mut self, name: &[u8], email: &[u8]) -> SignatureId {
        let name = String::from_utf8_lossy(name);
        let email = String::from_utf8_lossy(email);
        let hash = signature_hash(name.as_bytes(), email.as_bytes());
        let signatures = &self.signatures;
        if let Some(id) = self.signature_ids.get(hash, |id| {
            signatures
                .get(id as usize)
                .is_some_and(|s| s.name == name && s.email == email)
        }) {
            return SignatureId(id);
        }
        let id = SignatureId(self.signatures.len() as u32);
        self.signatures.push(Signature {
            name: name.into_owned(),
            email: email.into_owned(),
        });
        self.used.push(0);
        self.signature_ids.insert(hash, id.0);
        id
    }

    pub fn finish(self, repo: RepoIdentity, frontier: Vec<Oid>, history_truncated: bool) -> Index {
        self.finish_merging(repo, frontier, history_truncated, &mut |_, _, _, _| None)
    }

    /// Finishes as `finish` does, handing the earlier Index and the new commits, changes and subjects to `merge` first: what it returns become the Index's columns, and when it returns none they are merged in memory.
    pub fn finish_merging(
        self,
        repo: RepoIdentity,
        frontier: Vec<Oid>,
        history_truncated: bool,
        merge: &mut Merge<'_>,
    ) -> Index {
        let empty = Index::empty(repo.clone());
        self.finished(repo, frontier, history_truncated, merge)
            .unwrap_or(empty)
    }

    /// Finishes a builder made by `spilling`, its columns read in place from the files it laid them out in.
    pub fn finish_spilled(
        self,
        repo: RepoIdentity,
        frontier: Vec<Oid>,
        history_truncated: bool,
    ) -> std::io::Result<Index> {
        self.finished(repo, frontier, history_truncated, &mut |_, _, _, _| None)
    }

    fn finished(
        mut self,
        repo: RepoIdentity,
        frontier: Vec<Oid>,
        history_truncated: bool,
        merge: &mut Merge<'_>,
    ) -> std::io::Result<Index> {
        self.commits.sort_by_key(|c| (c.time, c.id.0));
        let mut co_authors = std::mem::take(&mut self.co_authors);
        let dir = self.spill.clone();
        let dir = dir.as_deref();
        let pending = std::mem::replace(&mut self.pending, Spill::Memory(Vec::new())).done()?;
        let text = std::mem::replace(&mut self.subjects, Spill::Memory(Vec::new())).done()?;

        let mut changes: Spill<FileChange> = Spill::at(dir, "changes")?;
        let mut commits: Spill<CommitMeta> = Spill::at(dir, "commits")?;
        let mut subjects: Spill<u8> = Spill::at(dir, "subjects")?;
        let mut history: Vec<FileHistory> = self
            .base
            .as_mut()
            .map(|b| std::mem::take(&mut b.file_history))
            .unwrap_or_default();

        for c in &self.commits {
            let start = changes.len() as u32;
            let range = c.changes_start as usize..(c.changes_start + c.changes_len) as usize;
            for p in pending.get(range).unwrap_or(&[]) {
                let event = match p.kind {
                    ChangeKind::Added => PathEvent::Added(p.path),
                    ChangeKind::Modified => PathEvent::Modified(p.path),
                    ChangeKind::Deleted => PathEvent::Deleted(p.path),
                    ChangeKind::Renamed => PathEvent::Renamed {
                        from: p.from,
                        to: p.path,
                    },
                };
                let file = self.paths.record(event);
                match history.get_mut(file.idx()) {
                    Some(h) => *h = h.touched(c.time),
                    None => {
                        history.resize(
                            file.idx(),
                            FileHistory {
                                first_seen: c.time,
                                last_touched: c.time,
                            },
                        );
                        history.push(FileHistory {
                            first_seen: c.time,
                            last_touched: c.time,
                        });
                    }
                }
                changes.push(FileChange::new(file, p.kind, None));
            }
            if let Some(n) = self.used.get_mut(c.signature.idx()) {
                *n += 1;
            }
            let subject_start = subjects.len() as u32;
            let from = c.subject_start as usize;
            subjects.extend(text.get(from..from + c.subject_len as usize).unwrap_or(&[]));
            commits.push(CommitMeta {
                id: c.id,
                time: c.time,
                signature: c.signature,
                flags: c.flags,
                changes_start: start,
                changes_len: changes.len() as u32 - start,
                offset_minutes: c.offset_minutes,
                author_delta: c.author_delta,
                kind: c.kind,
                subject_start,
                subject_len: c.subject_len,
            });
        }
        drop(pending);
        drop(text);
        let (commits, changes, subjects) = (commits.done()?, changes.done()?, subjects.done()?);

        let added = HistorySpan::of(&commits);
        let mut index = match self.base.take() {
            Some(mut base) => {
                match merge(&base, &commits, &changes, &subjects) {
                    Some((c, ch, s)) => {
                        base.commits = c;
                        base.changes = ch;
                        base.subjects = s;
                    }
                    None => merge_history(
                        &mut base,
                        commits.into_vec(),
                        changes.into_vec(),
                        subjects.into_vec(),
                    ),
                }
                base.span = base.span.joined(added);
                base.history_truncated = history_truncated;
                base
            }
            None => {
                let mut fresh = Index::empty(repo.clone());
                fresh.commits = commits;
                fresh.changes = changes;
                fresh.subjects = subjects;
                fresh.span = added;
                fresh.history_truncated = history_truncated;
                fresh
            }
        };
        index.file_history = history;
        index.repo = repo;
        index.frontier = frontier;
        index.schema_version = commitscape_core::SCHEMA_VERSION;
        index.paths = self.paths;
        index.authors = resolve_authors(self.signatures, self.used, &self.rules);
        index.co_authors.append(&mut co_authors);
        index.co_authors.sort_unstable();
        index.co_authors.dedup();
        Ok(index)
    }
}

fn merge_history(
    index: &mut Index,
    new_commits: Vec<CommitMeta>,
    new_changes: Vec<FileChange>,
    new_subjects: Vec<u8>,
) {
    let Some(first_new) = new_commits.first().copied() else {
        return;
    };
    let key = |c: &CommitMeta| (c.time, c.id.0);
    let split = index.commits.partition_point(|c| key(c) <= key(&first_new));
    let _copied =
        (index.commits.is_mapped() || index.changes.is_mapped() || index.subjects.is_mapped())
            .then(|| {
                tracing::info_span!(
                    "history_copied",
                    commits = index.commits.len(),
                    changes = index.changes.len()
                )
                .entered()
            });

    let commits = index.commits.vec_mut();
    let changes = index.changes.vec_mut();
    let subjects = index.subjects.vec_mut();
    let tail: Vec<CommitMeta> = commits.split_off(split);
    let arena_split = tail
        .first()
        .map(|c| c.changes_start as usize)
        .unwrap_or(changes.len());
    let old_changes = changes.split_off(arena_split);
    let subject_split = tail
        .first()
        .map(|c| c.subject_start as usize)
        .unwrap_or(subjects.len());
    let old_subjects = subjects.split_off(subject_split);

    let mut a = tail.into_iter().peekable();
    let mut b = new_commits.into_iter().peekable();
    loop {
        let from_old = match (a.peek(), b.peek()) {
            (Some(x), Some(y)) => key(x) <= key(y),
            (Some(_), None) => true,
            (None, Some(_)) => false,
            (None, None) => break,
        };
        let (commit, arena, base, texts, text_base) = if from_old {
            (
                a.next(),
                &old_changes,
                arena_split,
                &old_subjects,
                subject_split,
            )
        } else {
            (b.next(), &new_changes, 0, &new_subjects, 0)
        };
        let Some(mut commit) = commit else {
            break;
        };
        let start = commit.changes_start as usize - base;
        let slice = arena
            .get(start..start + commit.changes_len as usize)
            .unwrap_or(&[]);
        commit.changes_start = changes.len() as u32;
        changes.extend_from_slice(slice);
        let from = commit.subject_start as usize - text_base;
        let text = texts
            .get(from..from + commit.subject_len as usize)
            .unwrap_or(&[]);
        commit.subject_start = subjects.len() as u32;
        subjects.extend_from_slice(text);
        commits.push(commit);
    }
}

impl CommitSink for IndexBuilder {
    fn on_commit(&mut self, commit: &RawCommit<'_>, changes: &[RawChange<'_>]) -> ControlFlow<()> {
        let numbers = commit.numbers;
        let author = numbers.map(|n| (n.read_by, n.author));
        let signature = self.signature_numbered(author, commit.author_name, commit.author_email);
        for (i, &(name, email)) in commit.co_authors.iter().enumerate() {
            let number = numbers.and_then(|n| Some((n.read_by, *n.co_authors.get(i)?)));
            let co = self.signature_numbered(number, name, email);
            if co != signature {
                self.co_authors.push(CoAuthor {
                    commit: commit.id,
                    signature: co,
                });
            }
        }
        let start = self.pending.len() as u32;
        let numbered = |i: usize| numbers.and_then(|n| Some((n.told_by, *n.paths.get(i)?)));
        let plain = |path: PathId, kind: ChangeKind| PendingChange {
            path,
            kind,
            from: path,
        };
        if may_hold_renames(changes) {
            for resolved in pair_exact_renames(changes) {
                let change = match resolved {
                    Resolved::Rename { from, to } => PendingChange {
                        path: self.path_id(to),
                        kind: ChangeKind::Renamed,
                        from: self.path_id(from),
                    },
                    Resolved::Plain { path, kind, raw } => {
                        plain(self.path_numbered(numbered(raw), path), kind)
                    }
                };
                self.pending.push(change);
            }
        } else {
            for (i, c) in changes.iter().enumerate() {
                let path = self.path_numbered(numbered(i), c.path);
                self.pending.push(plain(path, plain_kind(c.kind)));
            }
        }

        let mut flags = CommitFlags::EMPTY;
        if commit.parent_count > 1 {
            flags = flags.with(CommitFlags::MERGE);
        }

        self.commits.push(PendingCommit {
            id: commit.id,
            time: commit.time,
            signature,
            flags,
            changes_start: start,
            changes_len: self.pending.len() as u32 - start,
            offset_minutes: (commit.author_offset / 60)
                .clamp(i32::from(i16::MIN), i32::from(i16::MAX)) as i16,
            author_delta: (commit.author_time - commit.time)
                .clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32,
            kind: match numbers {
                Some(Numbers { kind, .. }) => kind,
                None if commit.kind == CommitKind::Other && commit.parent_count <= 1 => {
                    commitscape_core::kind_of_roles(
                        changes.iter().map(|c| commitscape_core::role_of(c.path)),
                    )
                    .unwrap_or(CommitKind::Other)
                }
                None => commit.kind,
            },
            subject_start: self.subjects.len() as u32,
            subject_len: commit.subject.len().min(commitscape_core::SUBJECT_CAP) as u8,
        });
        self.subjects.extend(
            commit
                .subject
                .as_bytes()
                .get(..commit.subject.len().min(commitscape_core::SUBJECT_CAP))
                .unwrap_or(&[]),
        );
        ControlFlow::Continue(())
    }
}

pub(crate) enum Resolved<'a> {
    Rename {
        from: &'a [u8],
        to: &'a [u8],
    },
    Plain {
        path: &'a [u8],
        kind: ChangeKind,
        raw: usize,
    },
}

fn may_hold_renames(changes: &[RawChange<'_>]) -> bool {
    let has = |kind| changes.iter().any(|c| c.kind == kind);
    has(RawChangeKind::Added) && has(RawChangeKind::Deleted)
}

pub(crate) fn pair_exact_renames<'a>(changes: &[RawChange<'a>]) -> Vec<Resolved<'a>> {
    if !may_hold_renames(changes) {
        return changes
            .iter()
            .enumerate()
            .map(|(raw, c)| Resolved::Plain {
                path: c.path,
                raw,
                kind: plain_kind(c.kind),
            })
            .collect();
    }
    let mut deletions_by_blob: foldhash::HashMap<Oid, Vec<usize>> = Default::default();
    for (i, c) in changes.iter().enumerate() {
        if c.kind == RawChangeKind::Deleted {
            deletions_by_blob.entry(c.blob).or_default().push(i);
        }
    }

    let mut consumed = vec![false; changes.len()];
    let mut out = Vec::with_capacity(changes.len());

    for (i, c) in changes.iter().enumerate() {
        if c.kind != RawChangeKind::Added {
            continue;
        }
        if c.blob == Oid::ZERO {
            continue;
        }
        let Some(candidates) = deletions_by_blob.get_mut(&c.blob) else {
            continue;
        };
        let Some(pos) = candidates.pop() else {
            continue;
        };
        let Some(deleted) = changes.get(pos) else {
            continue;
        };
        if let Some(flag) = consumed.get_mut(i) {
            *flag = true;
        }
        if let Some(flag) = consumed.get_mut(pos) {
            *flag = true;
        }
        out.push(Resolved::Rename {
            from: deleted.path,
            to: c.path,
        });
    }

    for (i, c) in changes.iter().enumerate() {
        if consumed.get(i).copied().unwrap_or(false) {
            continue;
        }
        out.push(Resolved::Plain {
            path: c.path,
            raw: i,
            kind: plain_kind(c.kind),
        });
    }

    out
}

fn plain_kind(kind: RawChangeKind) -> ChangeKind {
    match kind {
        RawChangeKind::Added => ChangeKind::Added,
        RawChangeKind::Modified => ChangeKind::Modified,
        RawChangeKind::Deleted => ChangeKind::Deleted,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn oid(n: u8) -> Oid {
        let mut b = [0u8; 20];
        b[0] = n;
        Oid(b)
    }

    fn raw(path: &[u8], kind: RawChangeKind, blob: Oid) -> RawChange<'_> {
        RawChange { path, kind, blob }
    }

    #[test]
    fn a_deletion_and_addition_sharing_a_blob_is_a_rename() {
        let changes = [
            raw(b"old/path.txt", RawChangeKind::Deleted, oid(7)),
            raw(b"new/path.txt", RawChangeKind::Added, oid(7)),
        ];
        let resolved = pair_exact_renames(&changes);
        match resolved.as_slice() {
            [Resolved::Rename { from, to }] => {
                assert_eq!(*from, b"old/path.txt");
                assert_eq!(*to, b"new/path.txt");
            }
            other => panic!("expected exactly one rename, got {} entries", other.len()),
        }
    }

    #[test]
    fn a_move_with_an_edit_is_not_a_rename() {
        let changes = [
            raw(b"old/path.txt", RawChangeKind::Deleted, oid(7)),
            raw(b"new/path.txt", RawChangeKind::Added, oid(8)),
        ];
        let resolved = pair_exact_renames(&changes);
        assert_eq!(resolved.len(), 2);
        assert!(resolved.iter().all(|r| matches!(r, Resolved::Plain { .. })));
    }

    #[test]
    fn an_unrelated_deletion_and_addition_stay_separate() {
        let changes = [
            raw(b"gone.txt", RawChangeKind::Deleted, oid(1)),
            raw(b"fresh.txt", RawChangeKind::Added, oid(2)),
            raw(b"edited.txt", RawChangeKind::Modified, oid(3)),
        ];
        let resolved = pair_exact_renames(&changes);
        assert_eq!(resolved.len(), 3);
    }

    #[test]
    fn two_simultaneous_renames_pair_independently() {
        let changes = [
            raw(b"a/one.txt", RawChangeKind::Deleted, oid(1)),
            raw(b"a/two.txt", RawChangeKind::Deleted, oid(2)),
            raw(b"b/one.txt", RawChangeKind::Added, oid(1)),
            raw(b"b/two.txt", RawChangeKind::Added, oid(2)),
        ];
        let resolved = pair_exact_renames(&changes);
        assert_eq!(resolved.len(), 2);
        assert!(resolved
            .iter()
            .all(|r| matches!(r, Resolved::Rename { .. })));
    }

    #[test]
    fn a_file_copied_to_two_places_pairs_only_once() {
        let changes = [
            raw(b"src.txt", RawChangeKind::Deleted, oid(5)),
            raw(b"copy-a.txt", RawChangeKind::Added, oid(5)),
            raw(b"copy-b.txt", RawChangeKind::Added, oid(5)),
        ];
        let resolved = pair_exact_renames(&changes);
        let renames = resolved
            .iter()
            .filter(|r| matches!(r, Resolved::Rename { .. }))
            .count();
        let plain = resolved
            .iter()
            .filter(|r| matches!(r, Resolved::Plain { .. }))
            .count();
        assert_eq!(renames, 1);
        assert_eq!(plain, 1);
    }
}
