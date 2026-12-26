use std::collections::{BTreeMap, HashSet};
use std::convert::Infallible;

use commitscape_core::{Oid, RepoIdentity};

use crate::differ::Differ;
use crate::hunks::{Compared, How, Pair, Tag, Text};
use crate::mailmap::Mailmap;
use crate::source::{
    Between, BlameCommit, BlameSource, BlameThreads, BlobSink, CommitSink, Comparing, Files,
    HeadChange, HeadEntry, HeldAt, InParent, Indexed, Moves, Opener, Parents, RawChange,
    RawChangeKind, RawCommit, RepoSource, TextSink, Versions, WalkStats,
};

#[derive(Debug, Clone)]
struct ScriptedChange {
    path: Vec<u8>,
    kind: RawChangeKind,
    blob: Oid,
}

#[derive(Debug, Clone)]
struct ScriptedCommit {
    id: Oid,
    time: i64,
    name: Vec<u8>,
    email: Vec<u8>,
    parents: Vec<Oid>,
    changes: Vec<ScriptedChange>,
    message: Vec<u8>,
    written: Option<i64>,
    offset_minutes: i16,
}

#[derive(Debug, Clone, Default)]
pub struct ScriptedRepo {
    commits: Vec<ScriptedCommit>,
    cursor: Option<Oid>,
    tips: Option<Vec<Oid>>,
    head_blobs: Vec<(Vec<u8>, Vec<u8>)>,
    blobs: Vec<(Oid, Vec<u8>)>,
    lacks: HashSet<Oid>,
    mailmap: Mailmap,
    reads: std::sync::Arc<std::sync::atomic::AtomicUsize>,
}

pub type ScriptedChangeSpec<'a> = (&'a [u8], RawChangeKind, Oid);

impl ScriptedRepo {
    fn blob_before(&self, from: Option<&Oid>, path: &[u8]) -> Option<Oid> {
        let mut at = from.copied();
        while let Some(id) = at {
            let c = self.commits.iter().find(|c| c.id == id)?;
            if let Some(ch) = c.changes.iter().find(|ch| ch.path == path) {
                return (ch.kind != RawChangeKind::Deleted).then_some(ch.blob);
            }
            at = c.parents.first().copied();
        }
        None
    }

    pub fn new() -> Self {
        Self::default()
    }

    pub fn with_mailmap(mut self, mailmap: Mailmap) -> Self {
        self.mailmap = mailmap;
        self
    }

    pub fn blob(mut self, id: Oid, contents: &str) -> Self {
        self.blobs.push((id, contents.as_bytes().to_vec()));
        self
    }

    pub fn commit(
        self,
        time: i64,
        author: (&str, &str),
        changes: &[ScriptedChangeSpec<'_>],
    ) -> Self {
        let parents = self.cursor.into_iter().collect();
        self.push(time, author, parents, changes)
    }

    pub fn said(mut self, message: &str) -> Self {
        if let Some(c) = self.commits.last_mut() {
            c.message = message.as_bytes().to_vec();
        }
        self
    }

    pub fn authored(mut self, time: i64, offset_minutes: i16) -> Self {
        if let Some(c) = self.commits.last_mut() {
            c.written = Some(time);
            c.offset_minutes = offset_minutes;
        }
        self
    }

    pub fn at(mut self, n: u32) -> Self {
        self.cursor = Some(synthetic_oid(n));
        self
    }

    pub fn merge(
        self,
        time: i64,
        author: (&str, &str),
        other: u32,
        changes: &[ScriptedChangeSpec<'_>],
    ) -> Self {
        let parents = self
            .cursor
            .into_iter()
            .chain([synthetic_oid(other)])
            .collect();
        self.push(time, author, parents, changes)
    }

    fn push(
        mut self,
        time: i64,
        author: (&str, &str),
        parents: Vec<Oid>,
        changes: &[ScriptedChangeSpec<'_>],
    ) -> Self {
        let id = synthetic_oid(self.commits.len() as u32 + 1);
        self.commits.push(ScriptedCommit {
            id,
            time,
            name: author.0.as_bytes().to_vec(),
            email: author.1.as_bytes().to_vec(),
            parents,
            changes: changes
                .iter()
                .map(|(p, k, b)| ScriptedChange {
                    path: p.to_vec(),
                    kind: *k,
                    blob: *b,
                })
                .collect(),
            message: Vec::new(),
            written: None,
            offset_minutes: 0,
        });
        self.cursor = Some(id);
        self
    }

    pub fn only_tips(mut self, ns: &[u32]) -> Self {
        self.tips = Some(ns.iter().map(|&n| synthetic_oid(n)).collect());
        self
    }

    pub fn head_file(mut self, path: &[u8], contents: &str) -> Self {
        self.head_blobs.retain(|(p, _)| p.as_slice() != path);
        self.head_blobs
            .push((path.to_vec(), contents.as_bytes().to_vec()));
        self
    }

    pub fn without_head_file(mut self, path: &[u8]) -> Self {
        self.head_blobs.retain(|(p, _)| p.as_slice() != path);
        self
    }

    /// The same repository as a clone without the text of any version.
    pub fn lean(mut self) -> Self {
        self.lacks = self.blobs.iter().map(|(id, _)| *id).collect();
        self
    }

    /// Brings the text of a version to a clone without it, and says whether it lacked it.
    pub fn fetch(&mut self, blob: Oid) -> bool {
        self.lacks.remove(&blob)
    }

    pub fn blobs_read(&self) -> usize {
        self.reads.load(std::sync::atomic::Ordering::Relaxed)
    }

    pub fn commit_id(&self, n: u32) -> Oid {
        synthetic_oid(n)
    }

    fn snapshot(&self, id: Oid) -> Option<BTreeMap<Vec<u8>, Oid>> {
        let mut chain = Vec::new();
        let mut at = Some(id);
        while let Some(x) = at {
            let c = self.find(x)?;
            chain.push(c);
            at = c.parents.first().copied();
        }
        let mut state = BTreeMap::new();
        for c in chain.iter().rev() {
            for ch in &c.changes {
                if ch.kind == RawChangeKind::Deleted {
                    state.remove(&ch.path);
                } else {
                    state.insert(ch.path.clone(), ch.blob);
                }
            }
        }
        Some(state)
    }

    fn find(&self, id: Oid) -> Option<&ScriptedCommit> {
        self.commits.iter().find(|c| c.id == id)
    }

    fn lacks(&self, tag: Tag) -> bool {
        self.lacks.iter().any(|id| Tag::of(id) == tag)
    }

    fn text_like(&self, tag: Tag) -> Option<&[u8]> {
        let held = self.blobs.iter().find(|(id, _)| Tag::of(id) == tag);
        held.map(|(_, text)| text.as_slice())
    }

    fn reachable(&self, from: impl IntoIterator<Item = Oid>) -> HashSet<Oid> {
        let mut seen = HashSet::new();
        let mut stack: Vec<Oid> = from.into_iter().collect();
        while let Some(id) = stack.pop() {
            let Some(commit) = self.find(id) else {
                continue;
            };
            if seen.insert(id) {
                stack.extend(commit.parents.iter().copied());
            }
        }
        seen
    }
}

fn compare_into(sides: [Option<&[u8]>; 2], n: usize, out: &mut Compared) {
    let counted =
        |text: &&[u8]| text.len() <= crate::lines::MAX_BYTES && !crate::lines::is_binary(text);
    let mut differ = Differ::default();
    match sides.map(|text| text.filter(counted).map(|text| differ.take(text))) {
        [Some(before), Some(after)] => {
            out.hunks(n, differ.compare(before, after, How::Whole));
        }
        _ => out.uncounted(n),
    }
}

struct Scripted<'r> {
    repo: &'r ScriptedRepo,
    differ: Differ,
}

impl Versions<Infallible> for Scripted<'_> {
    fn compare(
        &mut self,
        before: HeldAt<'_>,
        after: HeldAt<'_>,
        how: How,
    ) -> Result<Between<'_>, Infallible> {
        if self.repo.lacks(before.tag) || self.repo.lacks(after.tag) {
            return Ok(Between::Missing);
        }
        self.differ.clear();
        let [before, after] = [before, after].map(|at| {
            let text = self.repo.text_like(at.tag);
            self.differ.take(text.unwrap_or_default())
        });
        Ok(Between::Hunks(self.differ.compare(before, after, how)))
    }
}

pub(crate) fn blob_of(contents: &[u8]) -> Oid {
    let mut b = [0u8; 20];
    b[..8].copy_from_slice(&xxhash_rust::xxh3::xxh3_64(contents).to_le_bytes());
    b[8..16].copy_from_slice(&xxhash_rust::xxh3::xxh3_64_with_seed(contents, 1).to_le_bytes());
    Oid(b)
}

pub fn synthetic_oid(n: u32) -> Oid {
    let mut b = [0u8; 20];
    b[..4].copy_from_slice(&n.to_be_bytes());
    b[16..20].copy_from_slice(&n.to_be_bytes());
    Oid(b)
}

impl RepoSource for ScriptedRepo {
    type Error = Infallible;

    fn identity(&self) -> Result<RepoIdentity, Self::Error> {
        Ok(RepoIdentity {
            git_dir: "/scripted/.git".to_string(),
        })
    }

    fn tips(&self) -> Result<Vec<Oid>, Self::Error> {
        if let Some(tips) = &self.tips {
            let mut tips = tips.clone();
            tips.sort_unstable();
            return Ok(tips);
        }
        let parents: HashSet<Oid> = self
            .commits
            .iter()
            .flat_map(|c| c.parents.iter().copied())
            .collect();
        let mut tips: Vec<Oid> = self
            .commits
            .iter()
            .map(|c| c.id)
            .filter(|id| !parents.contains(id))
            .collect();
        tips.sort_unstable();
        Ok(tips)
    }

    fn refs_fingerprint(&self) -> Result<u64, Self::Error> {
        let mut h = xxhash_rust::xxh3::Xxh3::new();
        for tip in self.tips()? {
            h.update(&tip.0);
        }
        if let Some(head) = self.cursor {
            h.update(&head.0);
        }
        Ok(h.digest())
    }

    fn all_reachable(&self, commits: &[Oid], from: &[Oid]) -> Result<bool, Self::Error> {
        let reachable = self.reachable(from.iter().copied());
        Ok(commits.iter().all(|c| reachable.contains(c)))
    }

    fn mailmap(&self) -> Result<Mailmap, Self::Error> {
        Ok(self.mailmap.clone())
    }

    fn mailmap_fingerprint(&self) -> Result<u64, Self::Error> {
        Ok(self.mailmap.fingerprint())
    }

    fn walk_history(
        &self,
        indexed: &dyn Indexed,
        sink: &mut dyn CommitSink,
    ) -> Result<WalkStats, Self::Error> {
        let mut stats = WalkStats::default();
        let mut wanted = HashSet::new();
        let mut stack = self.tips()?;
        while let Some(id) = stack.pop() {
            if indexed.contains(&id) || !wanted.insert(id) {
                continue;
            }
            if let Some(c) = self.find(id) {
                stack.extend(c.parents.iter().copied());
            }
        }

        for c in self.commits.iter().rev() {
            if !wanted.contains(&c.id) {
                continue;
            }
            let changes: Vec<RawChange<'_>> = c
                .changes
                .iter()
                .map(|ch| RawChange {
                    path: &ch.path,
                    kind: ch.kind,
                    blob: ch.blob,
                    before: match (ch.kind, c.parents.as_slice()) {
                        (RawChangeKind::Modified, [parent]) => self
                            .blob_before(Some(parent), &ch.path)
                            .map(|b| Tag::of(&b)),
                        _ => None,
                    },
                    symlink: false,
                })
                .collect();
            let named = crate::message::co_authors_of(&c.message);
            let co_authors: Vec<(&[u8], &[u8])> = named
                .iter()
                .map(|(n, e)| (n.as_slice(), e.as_slice()))
                .collect();
            let raw = RawCommit {
                id: c.id,
                time: c.time,
                author_name: &c.name,
                author_email: &c.email,
                author_time: c.written.unwrap_or(c.time),
                author_offset: i32::from(c.offset_minutes) * 60,
                kind: crate::message::kind_of(&c.message),
                subject: &crate::message::subject_of(&c.message),
                parent_count: c.parents.len(),
                co_authors: &co_authors,
                taken: &[],
                numbers: None,
            };
            stats.commits_visited += 1;
            if sink.on_commit(&raw, &changes).is_break() {
                break;
            }
        }
        Ok(stats)
    }

    fn head_commit(&self) -> Result<Option<Oid>, Self::Error> {
        Ok(self.cursor)
    }

    fn head_files(&self) -> Result<Vec<HeadEntry>, Self::Error> {
        Ok(self
            .head_blobs
            .iter()
            .map(|(path, contents)| HeadEntry {
                path: path.clone(),
                blob: blob_of(contents),
                symlink: false,
            })
            .collect())
    }

    fn head_changes(&self, _since: Oid) -> Result<Option<Vec<HeadChange>>, Self::Error> {
        Ok(None)
    }

    fn history_parents(&self, visit: &mut dyn FnMut(Oid, &[Oid])) -> Result<(), Self::Error> {
        let reachable = self.reachable(self.tips()?);
        for c in self.commits.iter().rev() {
            if reachable.contains(&c.id) {
                visit(c.id, &c.parents);
            }
        }
        Ok(())
    }

    fn parents_of(&self, ids: &[Oid]) -> Result<Vec<Option<Parents>>, Self::Error> {
        Ok(ids
            .iter()
            .map(|id| {
                self.find(*id).map(|c| {
                    c.parents
                        .iter()
                        .map(|p| (*p, self.find(*p).map_or(0, |q| q.time)))
                        .collect()
                })
            })
            .collect())
    }

    fn head_history(
        &self,
        visit: &mut dyn FnMut(Oid, i64, &[Oid]),
    ) -> Result<Option<Oid>, Self::Error> {
        let Some(head) = self.cursor else {
            return Ok(None);
        };
        let reachable = self.reachable([head]);
        for c in self.commits.iter().rev() {
            if reachable.contains(&c.id) {
                visit(c.id, c.time, &c.parents);
            }
        }
        Ok(Some(head))
    }

    fn compare_versions(
        &self,
        runs: &[&[Pair]],
        until: Option<std::time::Instant>,
    ) -> Result<Vec<Option<Compared>>, Self::Error> {
        let text = |tag: Tag| match tag.is_none() {
            true => Some(&[][..]),
            false => self.text_like(tag),
        };
        Ok(runs
            .iter()
            .map(|run| {
                if until.is_some_and(|t| std::time::Instant::now() >= t) {
                    return None;
                }
                let mut out = Compared::of(run.len());
                for (n, pair) in run.iter().enumerate() {
                    if !self.lacks(pair.before) && !self.lacks(pair.after) {
                        compare_into([pair.before, pair.after].map(text), n, &mut out);
                    }
                }
                Some(out)
            })
            .collect())
    }

    fn compare_at(
        &self,
        before: Option<(Oid, &[u8])>,
        after: Option<(Oid, &[u8])>,
    ) -> Result<Compared, Self::Error> {
        let sides = [before, after].map(|side| match side {
            None => Some(&[][..]),
            Some((commit, path)) => {
                let blob = self.blob_before(Some(&commit), path)?;
                self.blobs
                    .iter()
                    .find(|(id, _)| *id == blob)
                    .map(|(_, text)| text.as_slice())
            }
        });
        let mut out = Compared::of(1);
        compare_into(sides, 0, &mut out);
        Ok(out)
    }

    fn with_versions(
        &self,
        parts: usize,
        work: Comparing<'_, Self::Error>,
    ) -> Result<(), Self::Error> {
        let mut versions = Scripted {
            repo: self,
            differ: Differ::default(),
        };
        (0..parts).try_for_each(|part| work(part, &mut versions))
    }

    fn read_versions(&self, versions: &[Tag], sink: TextSink<'_>) -> Result<(), Self::Error> {
        for (n, &tag) in versions.iter().enumerate() {
            let text = self.text_like(tag).unwrap_or_default();
            sink(
                n,
                match self.lacks(tag) {
                    true => Text::Missing,
                    false => Text::Held(text),
                },
            );
        }
        Ok(())
    }

    fn sizes_of(&self, versions: &[Tag]) -> Result<Vec<Option<u64>>, Self::Error> {
        let size = |&tag: &Tag| {
            let size = self.text_like(tag).map_or(0, |text| text.len() as u64);
            (!self.lacks(tag)).then_some(size)
        };
        Ok(versions.iter().map(size).collect())
    }

    fn blob_at(&self, commit: Oid, path: &[u8]) -> Result<Option<Oid>, Self::Error> {
        Ok(self.blob_before(Some(&commit), path))
    }

    fn files_lost(&self, commit: Oid, parent: Oid) -> Result<Files, Self::Error> {
        Ok(self.blame_moves(commit, parent)?.deleted)
    }

    fn text_of(&self, blob: Oid) -> Result<Option<Vec<u8>>, Self::Error> {
        let text = self.blame_blob(blob)?;
        Ok((!self.lacks.contains(&blob)).then_some(text))
    }

    fn blame_ignore_revs(&self) -> Result<Vec<Oid>, Self::Error> {
        let Some((_, text)) = self
            .head_blobs
            .iter()
            .find(|(p, _)| p == b".git-blame-ignore-revs")
        else {
            return Ok(Vec::new());
        };
        Ok(crate::lines::ignore_rev_names(text)
            .iter()
            .filter_map(|name| {
                let mut found = self
                    .commits
                    .iter()
                    .filter(|c| c.id.to_hex().starts_with(name.as_str()));
                match (found.next(), found.next()) {
                    (Some(c), None) => Some(c.id),
                    _ => None,
                }
            })
            .collect())
    }

    fn opener(&self) -> Option<Opener<Self>> {
        let repo = self.clone();
        Some(Box::new(move || repo.clone()))
    }

    fn read_blobs(&self, blobs: &[Oid], sink: BlobSink<'_>) -> Result<(), Self::Error> {
        for (i, id) in blobs.iter().enumerate() {
            if let Some((_, contents)) = self.head_blobs.iter().find(|(_, c)| blob_of(c) == *id) {
                self.reads
                    .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                sink(i, contents);
            }
        }
        Ok(())
    }
}

impl BlameThreads for ScriptedRepo {
    type Local = ScriptedRepo;

    fn local(&self) -> ScriptedRepo {
        self.clone()
    }
}

impl BlameSource for ScriptedRepo {
    type Error = Infallible;

    fn blame_commit(&self, id: Oid) -> Result<Option<BlameCommit>, Self::Error> {
        Ok(self.find(id).map(|c| BlameCommit {
            time: c.time,
            parents: c.parents.clone(),
        }))
    }

    fn blame_compare(
        &self,
        commit: Oid,
        parent: Oid,
        paths: &[&[u8]],
    ) -> Result<Vec<InParent>, Self::Error> {
        let ours = self.snapshot(commit).unwrap_or_default();
        let theirs = self.snapshot(parent).unwrap_or_default();
        Ok(paths
            .iter()
            .map(|p| match (ours.get(*p), theirs.get(*p)) {
                (_, None) => InParent::Absent,
                (Some(a), Some(b)) if a == b => InParent::Same,
                (_, Some(b)) => InParent::Changed(*b),
            })
            .collect())
    }

    fn blame_moves(&self, commit: Oid, parent: Oid) -> Result<Moves, Self::Error> {
        let ours = self.snapshot(commit).unwrap_or_default();
        let theirs = self.snapshot(parent).unwrap_or_default();
        Ok(Moves {
            deleted: theirs
                .iter()
                .filter(|(p, _)| !ours.contains_key(*p))
                .map(|(p, b)| (p.clone(), *b))
                .collect(),
            added: ours
                .iter()
                .filter(|(p, _)| !theirs.contains_key(*p))
                .map(|(p, b)| (p.clone(), *b))
                .collect(),
        })
    }

    fn blame_blob(&self, blob: Oid) -> Result<Vec<u8>, Self::Error> {
        Ok(self
            .blobs
            .iter()
            .find(|(b, _)| *b == blob)
            .map(|(_, c)| c.clone())
            .or_else(|| {
                self.head_blobs
                    .iter()
                    .find(|(_, c)| blob_of(c) == blob)
                    .map(|(_, c)| c.clone())
            })
            .unwrap_or_default())
    }

    fn blame_size(&self, blob: Oid) -> Result<Option<u64>, Self::Error> {
        Ok(Some(self.blame_blob(blob)?.len() as u64))
    }
}
