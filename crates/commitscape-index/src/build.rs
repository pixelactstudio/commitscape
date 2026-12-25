use std::collections::BTreeSet;
use std::ops::ControlFlow;

use commitscape_core::{
    ChangeKind, CoAuthor, Column, CommitFlags, CommitKind, CommitMeta, FileChange, FileHistory,
    HistorySpan, Index, Month, Oid, ParentTable, PathEvent, PathId, PathTable, RepoIdentity,
    Signature, SignatureId, NO_PARENT,
};
use commitscape_map::in_large_pages;

use crate::graph::ids_hash;
use crate::hash_index::HashIndex;
use crate::identity::resolve_authors;
use crate::identity::IdentityRules;
use crate::source::{CommitSink, Numbers, RawChange, RawChangeKind, RawCommit};
use crate::threads::{both, sort_on_threads};
use crate::trail::Names;

#[derive(Debug, Clone, Copy)]
struct PendingChange {
    path: PathId,
    from: PathId,
    kind: ChangeKind,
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

/// The parents of the commits a walk handed over, both by place among them in the order an Index holds them. A parent the walk did not hand over is `OUTSIDE` and its number in `outside`: the id, and the time when it was read.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct WalkedParents {
    pub table: ParentTable,
    pub outside: Vec<(Oid, Option<i64>)>,
    /// What `ids_hash` makes of the commits, when the Index held others before.
    pub ids: u64,
}

pub const OUTSIDE: u32 = 1 << 31;

#[derive(Default)]
pub(crate) struct Ids(Vec<Vec<Option<u32>>>);

impl Ids {
    pub fn get(&self, (thread, number): (u32, u32)) -> Option<u32> {
        *self.0.get(thread as usize)?.get(number as usize)?
    }

    pub fn set(&mut self, (thread, number): (u32, u32), id: u32) {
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
    pending: Vec<PendingChange>,
    subjects: Vec<u8>,
    base: Option<Index>,
    co_authors: Vec<CoAuthor>,
    numbered_paths: Ids,
    numbered_signatures: Ids,
    walked: WalkedParents,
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
            pending: Vec::new(),
            subjects: Vec::new(),
            base: None,
            co_authors: Vec::new(),
            numbered_paths: Ids::default(),
            numbered_signatures: Ids::default(),
            walked: WalkedParents::default(),
        }
    }

    pub fn resume(mut index: Index, rules: IdentityRules) -> Self {
        let paths = std::mem::take(&mut index.paths);
        let mut path_ids = HashIndex::with_room(paths.len());
        for (id, name) in paths.path_names() {
            path_ids.insert(xxhash_rust::xxh3::xxh3_64(name), id.0);
        }
        let (signatures, used) = std::mem::take(&mut index.authors).into_signatures();
        let mut signature_ids = HashIndex::with_room(signatures.len());
        for (i, s) in signatures.iter().enumerate() {
            signature_ids.insert(
                signature_hash(s.name.as_bytes(), s.email.as_bytes()),
                i as u32,
            );
        }
        IndexBuilder {
            paths,
            path_ids,
            signatures,
            used,
            signature_ids,
            base: Some(index),
            ..IndexBuilder::new(rules)
        }
    }

    pub(crate) fn names(&self) -> Names<'_> {
        Names {
            table: &self.paths,
            ids: &self.path_ids,
        }
    }

    /// Takes the ids of the paths by the hash of each, to find them by name once the Index is there.
    pub(crate) fn take_path_ids(&mut self) -> HashIndex {
        std::mem::take(&mut self.path_ids)
    }

    pub fn commit_count(&self) -> usize {
        self.commits.len()
    }

    pub fn added_ids(&self) -> Vec<Oid> {
        self.commits.iter().map(|c| c.id).collect()
    }

    /// The months the commits added so far are of.
    pub fn added_months(&self) -> BTreeSet<Month> {
        self.commits.iter().map(|c| Month::of(c.time)).collect()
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

    /// The commits the walk stopped at, as the Index held them before.
    pub fn stopped_at(&self) -> impl Iterator<Item = Oid> + '_ {
        self.walked.outside.iter().map(|(id, _)| *id)
    }

    pub fn finish(self, repo: RepoIdentity, frontier: Vec<Oid>, history_truncated: bool) -> Index {
        self.finish_merging(repo, frontier, history_truncated, &mut |_, _, _, _| None)
            .0
    }

    /// Finishes as `finish` does, handing the earlier Index and the new commits, changes and subjects to `merge` first: what it returns become the Index's columns, and when it returns none they are merged in memory. The parents of the new commits come with it when the walk told them.
    pub fn finish_merging(
        mut self,
        repo: RepoIdentity,
        frontier: Vec<Oid>,
        history_truncated: bool,
        merge: &mut Merge<'_>,
    ) -> (Index, Option<WalkedParents>) {
        let order = self.in_index_order();
        let commits = std::mem::take(&mut self.commits);
        let mut walked = std::mem::take(&mut self.walked);
        let (signatures, mut used) = (
            std::mem::take(&mut self.signatures),
            std::mem::take(&mut self.used),
        );
        let rules = std::mem::take(&mut self.rules);
        let is_added = self.base.is_some();
        let beside = || {
            let _span = tracing::info_span!("resolve_authors").entered();
            for c in &commits {
                if let Some(n) = used.get_mut(c.signature.idx()) {
                    *n += 1;
                }
            }
            let authors = resolve_authors(signatures, used, &rules);
            let parents = walked.table.known(order.len()).then(|| {
                walked.table = placed(&walked.table, &order);
                if is_added {
                    let commits = order.iter().filter_map(|&n| commits.get(n as usize));
                    walked.ids = ids_hash(commits.map(|c| &c.id));
                }
                walked
            });
            (authors, parents)
        };
        let laid_out = || self.finished(&commits, &order, repo, frontier, history_truncated, merge);
        let ((authors, parents), mut index) = both(beside, laid_out);
        index.authors = authors;
        (index, parents)
    }

    fn in_index_order(&self) -> Vec<u32> {
        let mut keys: Vec<(i64, [u8; 20], u32)> = self
            .commits
            .iter()
            .zip(0u32..)
            .map(|(c, n)| (c.time, c.id.0, n))
            .collect();
        sort_on_threads(&mut keys);
        keys.into_iter().map(|(_, _, n)| n).collect()
    }

    fn finished(
        mut self,
        pending: &[PendingCommit],
        order: &[u32],
        repo: RepoIdentity,
        frontier: Vec<Oid>,
        history_truncated: bool,
        merge: &mut Merge<'_>,
    ) -> Index {
        let mut changes: Vec<FileChange> = Vec::with_capacity(self.pending.len());
        let mut commits: Vec<CommitMeta> = Vec::with_capacity(pending.len());
        let mut subjects: Vec<u8> = Vec::with_capacity(self.subjects.len());
        in_large_pages(&mut changes);
        in_large_pages(&mut commits);
        in_large_pages(&mut subjects);
        let mut history: Vec<FileHistory> = self
            .base
            .as_mut()
            .map(|b| std::mem::take(&mut b.file_history).into_vec())
            .unwrap_or_default();
        let mut merges = 0;

        for c in order.iter().filter_map(|&n| pending.get(n as usize)) {
            let start = changes.len() as u32;
            let range = c.changes_start as usize..(c.changes_start + c.changes_len) as usize;
            for p in self.pending.get(range).unwrap_or(&[]) {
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
                        let first = FileHistory {
                            first_seen: c.time,
                            last_touched: c.time,
                        };
                        history.resize(file.idx() + 1, first);
                    }
                }
                changes.push(FileChange::new(file, p.kind, None));
            }
            let subject_start = subjects.len() as u32;
            let from = c.subject_start as usize;
            let text = self.subjects.get(from..from + c.subject_len as usize);
            subjects.extend_from_slice(text.unwrap_or(&[]));
            merges += u64::from(c.flags.contains(CommitFlags::MERGE));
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

        let added = HistorySpan {
            commits: commits.len() as u64,
            merges,
            oldest: commits.first().map(|c| c.time),
            newest: commits.last().map(|c| c.time),
        };
        let mut index = match self.base.take() {
            Some(mut base) => {
                match merge(&base, &commits, &changes, &subjects) {
                    Some((c, ch, s)) => {
                        base.commits = c;
                        base.changes = ch;
                        base.subjects = s;
                    }
                    None => merge_history(&mut base, &commits, &changes, &subjects),
                }
                base.span = base.span.joined(added);
                base
            }
            None => {
                let mut fresh = Index::empty(repo.clone());
                fresh.commits = commits.into();
                fresh.changes = changes.into();
                fresh.subjects = subjects.into();
                fresh.span = added;
                fresh
            }
        };
        index.history_truncated = history_truncated;
        index.file_history = history.into();
        index.repo = repo;
        index.frontier = frontier;
        index.schema_version = commitscape_core::SCHEMA_VERSION;
        index.paths = self.paths;
        let named = index.co_authors.vec_mut();
        named.append(&mut self.co_authors);
        named.sort();
        named.dedup();
        index
    }
}

fn placed(walked: &ParentTable, order: &[u32]) -> ParentTable {
    let mut places = vec![NO_PARENT; order.len()];
    for (place, &n) in (0u32..).zip(order) {
        if let Some(slot) = places.get_mut(n as usize) {
            *slot = place;
        }
    }
    let mut ends = Vec::with_capacity(order.len());
    let mut parents = Vec::with_capacity(walked.parents.len());
    for &n in order {
        let own = walked.of(n as usize).iter();
        parents.extend(own.map(|&p| places.get(p as usize).copied().unwrap_or(p)));
        ends.push(parents.len() as u32);
    }
    ParentTable {
        ends: ends.into(),
        parents: parents.into(),
    }
}

fn merge_history(
    index: &mut Index,
    new_commits: &[CommitMeta],
    new_changes: &[FileChange],
    new_subjects: &[u8],
) {
    if new_commits.is_empty() {
        return;
    }
    let key = |c: &CommitMeta| (c.time, c.id.0);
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
    let mut left = commits.len();
    let mut changes_left = changes.len();
    let mut subjects_left = subjects.len();
    lengthen(commits, new_commits);
    lengthen(changes, new_changes);
    lengthen(subjects, new_subjects);
    for (before, new) in new_commits.iter().enumerate().rev() {
        let old = commits.get(..left).unwrap_or(&[]);
        let from = old.partition_point(|c| key(c) <= key(new));
        let (changes_from, subjects_from) =
            old.get(from).map_or((changes_left, subjects_left), |c| {
                (c.changes().start, c.subject().start)
            });
        let (changes_on, subjects_on) = (new.changes().end, new.subject().end);
        commits.copy_within(from..left, from + before + 1);
        let moved = commits.iter_mut().skip(from + before + 1).take(left - from);
        for commit in moved {
            commit.changes_start += changes_on as u32;
            commit.subject_start += subjects_on as u32;
        }
        changes.copy_within(changes_from..changes_left, changes_from + changes_on);
        subjects.copy_within(subjects_from..subjects_left, subjects_from + subjects_on);
        let placed = CommitMeta {
            changes_start: changes_from as u32 + new.changes_start,
            subject_start: subjects_from as u32 + new.subject_start,
            ..*new
        };
        put(commits, from + before, &[placed]);
        let own = new_changes.get(new.changes()).unwrap_or(&[]);
        put(changes, placed.changes().start, own);
        let own = new_subjects.get(new.subject()).unwrap_or(&[]);
        put(subjects, placed.subject().start, own);
        (left, changes_left, subjects_left) = (from, changes_from, subjects_from);
    }
}

fn lengthen<T: Copy>(column: &mut Vec<T>, by: &[T]) {
    column.reserve_exact(by.len());
    column.extend_from_slice(by);
}

fn put<T: Copy>(column: &mut [T], at: usize, records: &[T]) {
    if let Some(place) = column.get_mut(at..at + records.len()) {
        place.copy_from_slice(records);
    }
}

impl CommitSink for IndexBuilder {
    fn on_start(&mut self, commits: usize, changes: usize) {
        self.commits.reserve_exact(commits);
        self.pending.reserve_exact(changes);
        in_large_pages(&mut self.commits);
        in_large_pages(&mut self.pending);
    }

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
        if let Some(numbers) = numbers {
            let WalkedParents { table, outside, .. } = &mut self.walked;
            let mut next = OUTSIDE | outside.len() as u32;
            table
                .parents
                .vec_mut()
                .extend(numbers.parents.iter().map(|&p| {
                    if p != NO_PARENT {
                        return p;
                    }
                    next += 1;
                    next - 1
                }));
            table.ends.push(table.parents.len() as u32);
            outside.extend_from_slice(numbers.outside);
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
        self.subjects.extend_from_slice(
            commit
                .subject
                .as_bytes()
                .get(..commit.subject.len().min(commitscape_core::SUBJECT_CAP))
                .unwrap_or(&[]),
        );
        ControlFlow::Continue(())
    }
}

enum Resolved<'a> {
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

fn pair_exact_renames<'a>(changes: &[RawChange<'a>]) -> Vec<Resolved<'a>> {
    pair_exact(changes.len(), |i| {
        changes.get(i).map_or((RawChangeKind::Modified, None), |c| {
            (c.kind, Some(c.blob).filter(|&b| b != Oid::ZERO))
        })
    })
    .into_iter()
    .filter_map(|(raw, from)| {
        let c = changes.get(raw)?;
        Some(match from {
            Some(from) => Resolved::Rename {
                from: changes.get(from)?.path,
                to: c.path,
            },
            None => Resolved::Plain {
                path: c.path,
                kind: plain_kind(c.kind),
                raw,
            },
        })
    })
    .collect()
}

/// Pairs each file a commit added with one of the same contents it deleted, given the kind and contents of each change by its place: first the files renamed, each with the place it was deleted at, then every other change.
pub(crate) fn pair_exact<K: Copy + Eq + std::hash::Hash>(
    count: usize,
    of: impl Fn(usize) -> (RawChangeKind, Option<K>),
) -> Vec<(usize, Option<usize>)> {
    let has = |kind| (0..count).any(|i| of(i).0 == kind);
    if !has(RawChangeKind::Added) || !has(RawChangeKind::Deleted) {
        return (0..count).map(|i| (i, None)).collect();
    }
    let mut deleted: foldhash::HashMap<K, Vec<usize>> = Default::default();
    for i in 0..count {
        if let (RawChangeKind::Deleted, Some(blob)) = of(i) {
            deleted.entry(blob).or_default().push(i);
        }
    }

    let mut consumed = vec![false; count];
    let mut out = Vec::with_capacity(count);
    for i in 0..count {
        let (RawChangeKind::Added, Some(blob)) = of(i) else {
            continue;
        };
        let Some(from) = deleted.get_mut(&blob).and_then(Vec::pop) else {
            continue;
        };
        for at in [i, from] {
            if let Some(flag) = consumed.get_mut(at) {
                *flag = true;
            }
        }
        out.push((i, Some(from)));
    }
    out.extend(
        consumed
            .into_iter()
            .enumerate()
            .filter(|(_, consumed)| !consumed)
            .map(|(i, _)| (i, None)),
    );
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
    use commitscape_core::FileId;

    use super::*;

    fn oid(n: u8) -> Oid {
        let mut b = [0u8; 20];
        b[0] = n;
        Oid(b)
    }

    fn raw(path: &[u8], kind: RawChangeKind, blob: Oid) -> RawChange<'_> {
        RawChange {
            path,
            kind,
            blob,
            before: None,
            symlink: false,
        }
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

    fn laid_out(made: &[(CommitMeta, Vec<FileChange>, Vec<u8>)]) -> Index {
        let mut index = Index::empty(RepoIdentity {
            git_dir: String::new(),
        });
        for (commit, changes, subject) in made {
            index.commits.vec_mut().push(CommitMeta {
                changes_start: index.changes.len() as u32,
                changes_len: changes.len() as u32,
                subject_start: index.subjects.len() as u32,
                subject_len: subject.len() as u8,
                ..*commit
            });
            index.changes.vec_mut().extend_from_slice(changes);
            index.subjects.vec_mut().extend_from_slice(subject);
        }
        index
    }

    #[test]
    fn new_commits_land_where_laying_all_out_anew_puts_them() {
        let mut roll = 9u64;
        let mut up_to = |most: u64| {
            roll = roll
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
            (roll >> 33) % most
        };
        for round in 0..300u64 {
            let mut all: Vec<_> = (0..up_to(40) as u8)
                .map(|n| {
                    let commit = CommitMeta {
                        id: oid(n),
                        time: up_to(15) as i64,
                        signature: SignatureId(0),
                        flags: CommitFlags::EMPTY,
                        changes_start: 0,
                        changes_len: 0,
                        offset_minutes: 0,
                        author_delta: 0,
                        kind: CommitKind::Other,
                        subject_start: 0,
                        subject_len: 0,
                    };
                    let file = FileId(u32::from(n));
                    let change = FileChange::new(file, ChangeKind::Modified, None);
                    let changes = vec![change; up_to(4) as usize];
                    (commit, changes, vec![n; up_to(5) as usize])
                })
                .collect();
            all.sort_by_key(|(c, _, _)| (c.time, c.id.0));
            let (old, new): (Vec<_>, Vec<_>) = all.iter().cloned().partition(|_| match round % 4 {
                0 => up_to(2) == 0,
                1 => up_to(12) == 0,
                2 => up_to(12) != 0,
                _ => round % 8 == 3,
            });
            let mut merged = laid_out(&old);
            let new = laid_out(&new);
            merge_history(&mut merged, &new.commits, &new.changes, &new.subjects);
            let anew = laid_out(&all);
            assert_eq!(merged.commits, anew.commits);
            assert_eq!(merged.changes, anew.changes);
            assert_eq!(merged.subjects, anew.subjects);
        }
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
