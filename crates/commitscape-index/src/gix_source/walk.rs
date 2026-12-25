use std::ops::Range;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, MutexGuard};

use commitscape_core::{kind_of_roles, role_of, CommitKind, Oid, Role, NO_PARENT};
use gix::ObjectId;
use xxhash_rust::xxh3::xxh3_64;

use super::commits::History;
use super::folders::Folders;
use super::objects::Packs;
use super::tree_diff::{Changed, TreeDiffer};
use super::{with_delta_cache, GixError, GixRepo, OBJECT_CACHE_BYTES};
use crate::hash_index::HashIndex;
use crate::source::{
    CommitSink, Indexed, Numbers, RawChange, RawChangeKind, RawCommit, WalkStats,
};
use crate::threads::{on_each_beside, threads};

const WINDOW: usize = 1 << 22;

const BATCH: usize = 32;

const FOLDER_BYTES: usize = 32 * 1024 * 1024;

const MANY: usize = 64;

const PROGRESS_EVERY: usize = 4096;

pub(super) fn walk(
    source: &GixRepo,
    indexed: &dyn Indexed,
    sink: &mut dyn CommitSink,
) -> Result<WalkStats, GixError> {
    walk_in(source, indexed, sink, WINDOW)
}

/// Hands every commit the refs reach that is not indexed to the sink, in the order gix walks them. The commits are read first. What so many of them changed is then told on several threads at once, each going along lines of history, and handed over in the walk's order before the next so many.
fn walk_in(
    source: &GixRepo,
    indexed: &dyn Indexed,
    sink: &mut dyn CommitSink,
    window: usize,
) -> Result<WalkStats, GixError> {
    let mut stats = WalkStats {
        history_truncated: git_ctx!(source.repo.is_shallow(), "reading the shallow file")?,
        ..WalkStats::default()
    };
    let tips = source
        .tips_gix()?
        .into_iter()
        .map(|(_, id)| GixRepo::to_oid(id.as_ref()))
        .collect::<Result<Vec<Oid>, _>>()?;
    let history = {
        let _span = tracing::info_span!("walk_commits").entered();
        History::read(source, &tips, indexed)?
    };
    let packs = source.packs();
    if history.len() * MANY > packs.objects() {
        packs.ready_for_many();
    }
    let tellers: Vec<Mutex<Teller<'_>>> = (0..threads(history.len().div_ceil(BATCH)))
        .map(|_| Mutex::new(Teller::new(packs)))
        .collect();
    let mut from = 0;
    while from < history.len() {
        let upto = (from + window).min(history.len());
        {
            let span = tracing::info_span!("walk_trees", apart = tracing::field::Empty);
            let _entered = span.enter();
            tell(source, &history, &tellers, from..upto, sink)?;
            let apart = tellers.iter().filter_map(|t| t.lock().ok()).map(|t| t.apart);
            span.record("apart", apart.sum::<u64>());
        }
        if !hand_over(&history, &tellers, from..upto, sink, &mut stats) {
            break;
        }
        from = upto;
    }
    Ok(stats)
}

/// Tells what each commit of a window changed, and the sink how far that is.
fn tell(
    source: &GixRepo,
    history: &History,
    tellers: &[Mutex<Teller<'_>>],
    window: Range<usize>,
    sink: &mut dyn CommitSink,
) -> Result<(), GixError> {
    let done = AtomicUsize::new(window.start);
    let order = history.line_by_line(window);
    let shares = Shares::of(order.len(), tellers.len());
    let failed: Mutex<Option<GixError>> = Mutex::new(None);
    let sync = &source.sync;
    let take_part = |number: usize, so_far: &mut dyn FnMut(usize)| {
        let Some(Ok(mut teller)) = tellers.get(number).map(|t| t.lock()) else {
            return;
        };
        teller.changes.clear();
        teller.told.clear();
        let mut gix = ThroughGix { sync, open: None };
        while let Some(batch) = shares.next(number) {
            let count = batch.len();
            for &walked in order.get(batch).unwrap_or_default() {
                if let Err(e) = teller.tell(history, walked, &mut gix) {
                    shares.end();
                    if let Ok(mut failed) = failed.lock() {
                        failed.get_or_insert(e);
                    }
                    return;
                }
            }
            so_far(done.fetch_add(count, Ordering::Relaxed) + count);
        }
    };
    let mut shown = 0;
    let mut show = |done: usize| {
        if done >= shown + PROGRESS_EVERY {
            shown = done;
            sink.on_progress(done as u64, history.len() as u64);
        }
    };
    on_each_beside(
        tellers.len(),
        || take_part(0, &mut show),
        |number| take_part(number, &mut |_| {}),
    );
    match failed.into_inner().ok().flatten() {
        Some(e) => Err(e),
        None => Ok(()),
    }
}

/// What is left to do for each thread: one run of the work, a few from its front at a time, and half of the longest run left once its own is done.
struct Shares {
    left: Mutex<Vec<Range<usize>>>,
}

impl Shares {
    fn of(work: usize, threads: usize) -> Shares {
        let from = |n: usize| work * n / threads.max(1);
        Shares {
            left: Mutex::new((0..threads).map(|n| from(n)..from(n + 1)).collect()),
        }
    }

    fn next(&self, thread: usize) -> Option<Range<usize>> {
        let mut left = self.left.lock().ok()?;
        if left.get(thread)?.is_empty() {
            let longest = left.iter_mut().max_by_key(|run| run.len())?;
            let middle = longest.start + longest.len() / 2;
            let taken = middle..std::mem::replace(&mut longest.end, middle);
            *left.get_mut(thread)? = taken;
        }
        let own = left.get_mut(thread)?;
        let batch = own.start..(own.start + BATCH).min(own.end);
        own.start = batch.end;
        (!batch.is_empty()).then_some(batch)
    }

    fn end(&self) {
        if let Ok(mut left) = self.left.lock() {
            left.fill(0..0);
        }
    }
}

struct Change {
    path: u32,
    kind: RawChangeKind,
    blob: Oid,
}

/// A commit whose changes were told: its place in the walk, where its changes end, and its Commit Kind with its files read.
struct Told {
    walked: u32,
    upto: u32,
    kind: CommitKind,
}

struct Teller<'p> {
    folders: Folders<'p>,
    paths: Paths,
    trees: Vec<Option<Oid>>,
    changes: Vec<Change>,
    told: Vec<Told>,
    apart: u64,
}

impl<'p> Teller<'p> {
    fn new(packs: &'p Packs) -> Teller<'p> {
        Teller {
            folders: Folders::new(packs, FOLDER_BYTES),
            paths: Paths::default(),
            trees: Vec::new(),
            changes: Vec::new(),
            told: Vec::new(),
            apart: 0,
        }
    }

    fn tell(
        &mut self,
        history: &History,
        walked: u32,
        gix: &mut ThroughGix<'_>,
    ) -> Result<(), GixError> {
        let Some(commit) = history.commit(walked as usize) else {
            return Ok(());
        };
        let Teller {
            folders,
            paths,
            trees,
            changes,
            told,
            apart,
        } = self;
        trees.clear();
        for parent in commit.parents() {
            trees.push(match history.parent(parent) {
                Some(commit) => Some(commit.tree),
                None => gix.tree_of(parent.id)?,
            });
        }
        let from = changes.len();
        let mut found = |path: &[u8], kind: RawChangeKind, blob: Oid| {
            changes.push(Change {
                path: paths.number(path),
                kind,
                blob,
            });
        };
        let tree = commit.commit.tree;
        if folders.changed(tree, trees, &mut found).is_none() {
            changes.truncate(from);
            *apart += 1;
            for change in gix.changed(tree, trees)? {
                changes.push(Change {
                    path: paths.number(&change.path),
                    kind: change.kind,
                    blob: GixRepo::to_oid(change.blob.as_ref())?,
                });
            }
        }
        let mut kind = commit.commit.kind;
        if kind == CommitKind::Other && trees.len() <= 1 {
            let own = changes.get(from..).unwrap_or_default();
            kind = kind_of_roles(own.iter().map(|c| paths.role(c.path))).unwrap_or(kind);
        }
        told.push(Told {
            walked,
            upto: changes.len() as u32,
            kind,
        });
        Ok(())
    }
}

/// The paths one thread met, each numbered when it was met first.
#[derive(Default)]
struct Paths {
    bytes: Vec<u8>,
    ends: Vec<u32>,
    roles: Vec<Option<Role>>,
    numbers: HashIndex,
}

impl Paths {
    fn number(&mut self, path: &[u8]) -> u32 {
        let hash = xxh3_64(path);
        if let Some(n) = self.numbers.get(hash, |n| self.get(n) == path) {
            return n;
        }
        let n = self.ends.len() as u32;
        self.bytes.extend_from_slice(path);
        self.ends.push(self.bytes.len() as u32);
        self.roles.push(None);
        self.numbers.insert(hash, n);
        n
    }

    fn get(&self, n: u32) -> &[u8] {
        let from = match n.checked_sub(1) {
            Some(before) => self.ends.get(before as usize).copied().unwrap_or(0),
            None => 0,
        };
        let upto = self.ends.get(n as usize).copied().unwrap_or(from);
        self.bytes
            .get(from as usize..upto as usize)
            .unwrap_or_default()
    }

    fn role(&mut self, n: u32) -> Role {
        if let Some(Some(role)) = self.roles.get(n as usize) {
            return *role;
        }
        let role = role_of(self.get(n));
        if let Some(slot) = self.roles.get_mut(n as usize) {
            *slot = Some(role);
        }
        role
    }
}

/// What the packs do not answer, asked of gix: objects that are loose or replaced, and trees that are not as git writes them.
struct ThroughGix<'s> {
    sync: &'s gix::ThreadSafeRepository,
    open: Option<(gix::Repository, TreeDiffer)>,
}

impl ThroughGix<'_> {
    fn open(&mut self) -> &mut (gix::Repository, TreeDiffer) {
        self.open.get_or_insert_with(|| {
            let mut repo = self.sync.to_thread_local();
            repo.object_cache_size_if_unset(OBJECT_CACHE_BYTES);
            with_delta_cache(&mut repo);
            let differ = TreeDiffer::new(repo.object_hash());
            (repo, differ)
        })
    }

    fn tree_of(&mut self, commit: Oid) -> Result<Option<Oid>, GixError> {
        let Some(id) = GixRepo::to_gix(commit) else {
            return Ok(None);
        };
        let (repo, _) = self.open();
        tree_of_commit(repo, id)?
            .map(|tree| GixRepo::to_oid(tree.as_ref()))
            .transpose()
    }

    fn changed(&mut self, tree: Oid, parents: &[Option<Oid>]) -> Result<Vec<Changed>, GixError> {
        let tree = GixRepo::to_gix(tree).ok_or(GixError::UnsupportedHash)?;
        let parents: Vec<Option<ObjectId>> = parents
            .iter()
            .map(|p| p.and_then(GixRepo::to_gix))
            .collect();
        let (repo, differ) = self.open();
        let mut changed = Vec::new();
        differ
            .diff(&repo.objects, tree, &parents, &mut changed)
            .map_err(|source| GixError::Git {
                context: "diffing a commit against its parents",
                source,
            })?;
        Ok(changed)
    }
}

/// Hands the commits of a window to the sink in the walk's order; false when the sink asked to stop.
fn hand_over(
    history: &History,
    tellers: &[Mutex<Teller<'_>>],
    window: Range<usize>,
    sink: &mut dyn CommitSink,
    stats: &mut WalkStats,
) -> bool {
    let tellers: Vec<MutexGuard<'_, Teller<'_>>> =
        tellers.iter().filter_map(|t| t.lock().ok()).collect();
    let mut told_by = vec![(u32::MAX, 0); window.len()];
    for (number, teller) in (0u32..).zip(&tellers) {
        for (n, told) in teller.told.iter().enumerate() {
            if let Some(by) = told_by.get_mut(told.walked as usize - window.start) {
                *by = (number, n);
            }
        }
    }
    let total = history.len();
    let mut changes: Vec<RawChange<'_>> = Vec::new();
    let mut paths: Vec<u32> = Vec::new();
    let mut co_authors: Vec<(&[u8], &[u8])> = Vec::new();
    let mut outside: Vec<(Oid, Option<i64>)> = Vec::new();
    for (walked, (by, n)) in window.zip(told_by) {
        let (Some(commit), Some(teller)) = (history.commit(walked), tellers.get(by as usize))
        else {
            continue;
        };
        let Some(told) = teller.told.get(n) else {
            continue;
        };
        let from = match n.checked_sub(1) {
            Some(before) => teller.told.get(before).map_or(0, |t| t.upto),
            None => 0,
        };
        let own = teller
            .changes
            .get(from as usize..told.upto as usize)
            .unwrap_or_default();
        changes.clear();
        changes.extend(own.iter().map(|c| RawChange {
            path: teller.paths.get(c.path),
            kind: c.kind,
            blob: c.blob,
        }));
        paths.clear();
        paths.extend(own.iter().map(|c| c.path));
        co_authors.clear();
        co_authors.extend(commit.co_authors().iter().map(|&n| commit.person(n)));
        let parents = history.parents(walked);
        outside.clear();
        for (parent, &place) in commit.parents().iter().zip(parents) {
            if place == NO_PARENT {
                outside.push((parent.id, history.parent(parent).map(|c| c.time)));
            }
        }
        let (author_name, author_email) = commit.author();
        let raw = RawCommit {
            id: commit.commit.id,
            time: commit.commit.time,
            author_name,
            author_email,
            author_time: commit.commit.author_time,
            author_offset: commit.commit.author_offset,
            kind: commit.commit.kind,
            subject: commit.subject(),
            parent_count: commit.parents().len(),
            co_authors: &co_authors,
            numbers: Some(Numbers {
                read_by: commit.reader(),
                author: commit.commit.author,
                co_authors: commit.co_authors(),
                told_by: by,
                paths: &paths,
                kind: told.kind,
                parents,
                outside: &outside,
            }),
        };
        stats.commits_visited += 1;
        if walked + 1 == total {
            sink.on_progress(total as u64, total as u64);
        }
        if sink.on_commit(&raw, &changes).is_break() {
            return false;
        }
    }
    true
}

pub(super) fn tree_of_commit(
    repo: &gix::Repository,
    id: ObjectId,
) -> Result<Option<ObjectId>, GixError> {
    let mut buf = Vec::new();
    let found = gix::objs::Find::try_find(&repo.objects, &id, &mut buf).map_err(|source| {
        GixError::Git {
            context: "reading a parent commit",
            source: Box::new(source),
        }
    })?;
    let Some(data) = found else {
        return Ok(None);
    };
    let commit = git_ctx!(data.decode(), "decoding a parent commit")?;
    Ok(commit.as_commit().map(|c| c.tree()))
}

#[cfg(test)]
mod tests {
    #![allow(clippy::expect_used, clippy::panic, clippy::indexing_slicing)]

    use std::collections::HashSet;
    use std::ops::ControlFlow;
    use std::path::Path;

    use gix::objs::FindExt;

    use super::super::made::{git, history, Random};
    use super::*;
    use crate::graph::{CommitGraph, Kept as KeptGraph};
    use crate::message;
    use crate::source::RepoSource;
    use crate::{load, parent_table, CacheOptions, IdentityRules, IndexBuilder};

    #[derive(Debug, Clone, PartialEq, Eq)]
    struct Seen {
        id: Oid,
        time: i64,
        author: (Vec<u8>, Vec<u8>, i64, i32),
        kind: CommitKind,
        subject: String,
        parents: usize,
        co_authors: Vec<(Vec<u8>, Vec<u8>)>,
        changes: Vec<(Vec<u8>, RawChangeKind, Oid)>,
    }

    #[derive(Default)]
    struct Kept {
        seen: Vec<Seen>,
        most: Option<usize>,
        parents: Vec<Vec<u32>>,
        outside: Vec<Vec<(Oid, Option<i64>)>>,
    }

    impl CommitSink for Kept {
        fn on_commit(
            &mut self,
            commit: &RawCommit<'_>,
            changes: &[RawChange<'_>],
        ) -> ControlFlow<()> {
            self.seen.push(Seen {
                id: commit.id,
                time: commit.time,
                author: (
                    commit.author_name.to_vec(),
                    commit.author_email.to_vec(),
                    commit.author_time,
                    commit.author_offset,
                ),
                kind: commit.kind,
                subject: commit.subject.to_string(),
                parents: commit.parent_count,
                co_authors: commit
                    .co_authors
                    .iter()
                    .map(|(n, e)| (n.to_vec(), e.to_vec()))
                    .collect(),
                changes: changes
                    .iter()
                    .map(|c| (c.path.to_vec(), c.kind, c.blob))
                    .collect(),
            });
            let numbers = commit.numbers.expect("numbers");
            self.parents.push(numbers.parents.to_vec());
            self.outside.push(numbers.outside.to_vec());
            match self.most {
                Some(most) if self.seen.len() >= most => ControlFlow::Break(()),
                _ => ControlFlow::Continue(()),
            }
        }
    }

    fn as_gix_walks_it(source: &GixRepo, indexed: &HashSet<Oid>) -> Vec<Seen> {
        let repo = &source.repo;
        let oid = |id: ObjectId| Oid::from_bytes(id.as_bytes()).expect("an id");
        let tips: Vec<ObjectId> = source
            .tips_gix()
            .expect("tips")
            .into_iter()
            .map(|(_, id)| id)
            .collect();
        let walk = repo
            .rev_walk(tips)
            .selected(|id| !indexed.contains(&oid(id.to_owned())))
            .expect("a walk");
        let mut differ = TreeDiffer::new(repo.object_hash());
        let mut buf = Vec::new();
        walk.map(|info| {
            let id = info.expect("a commit").id;
            let commit = repo
                .objects
                .find_commit(&id, &mut buf)
                .expect("a commit it holds");
            let author = commit.author().expect("an author");
            let time = commit.time().expect("a time").seconds;
            let written = author.time().unwrap_or(gix::date::Time {
                seconds: time,
                offset: 0,
            });
            let parents: Vec<Option<ObjectId>> = commit
                .parents()
                .map(|p| tree_of_commit(repo, p).expect("a parent's tree"))
                .collect();
            let mut changed = Vec::new();
            differ
                .diff(&repo.objects, commit.tree(), &parents, &mut changed)
                .expect("what it changed");
            Seen {
                id: oid(id),
                time,
                author: (
                    author.name.to_vec(),
                    author.email.to_vec(),
                    written.seconds,
                    written.offset,
                ),
                kind: message::kind_of(commit.message),
                subject: message::subject_of(commit.message),
                parents: parents.len(),
                co_authors: message::co_authors_of(commit.message),
                changes: changed
                    .into_iter()
                    .map(|c| (c.path, c.kind, oid(c.blob)))
                    .collect(),
            }
        })
        .collect()
    }

    fn walked_the_same(dir: &Path) -> usize {
        let source = GixRepo::open(dir).expect("a repository");
        let nothing = HashSet::new();
        let expected = as_gix_walks_it(&source, &nothing);
        for window in [WINDOW, 40, 1] {
            let mut kept = Kept::default();
            let stats = walk_in(&source, &nothing, &mut kept, window).expect("walked");
            assert_eq!(stats.commits_visited as usize, expected.len());
            assert_same(&kept.seen, &expected);
            assert_parents_placed(&source, &kept);
        }
        let mut random = Random::new(31);
        for share in [2, 5, 50] {
            let indexed: HashSet<Oid> = expected
                .iter()
                .filter(|_| random.below(share) == 0)
                .map(|c| c.id)
                .collect();
            let mut kept = Kept::default();
            walk_in(&source, &indexed, &mut kept, 30).expect("walked");
            assert_same(&kept.seen, &as_gix_walks_it(&source, &indexed));
            assert_parents_placed(&source, &kept);
        }
        let half = expected.len().div_ceil(2);
        let mut some = Kept {
            most: Some(half),
            ..Kept::default()
        };
        walk_in(&source, &nothing, &mut some, 7).expect("walked");
        assert_same(&some.seen, &expected[..half]);
        expected.len()
    }

    fn assert_parents_placed(source: &GixRepo, kept: &Kept) {
        if source.repo.is_shallow().expect("the shallow file") {
            return;
        }
        let of = |id: Oid| {
            let id = GixRepo::to_gix(id).expect("an id");
            source.repo.find_commit(id).expect("a commit")
        };
        for (n, seen) in kept.seen.iter().enumerate() {
            let named: Vec<Oid> = of(seen.id)
                .parent_ids()
                .map(|id| Oid::from_bytes(id.as_bytes()).expect("an id"))
                .collect();
            let place = |id: &Oid| kept.seen.iter().position(|c| c.id == *id);
            let places: Vec<u32> = named
                .iter()
                .map(|id| place(id).map_or(NO_PARENT, |n| n as u32))
                .collect();
            let outside: Vec<(Oid, Option<i64>)> = named
                .iter()
                .filter(|id| place(id).is_none())
                .map(|id| (*id, Some(of(*id).time().expect("a time").seconds)))
                .collect();
            assert_eq!(kept.parents[n], places);
            assert_eq!(kept.outside[n], outside);
        }
    }

    fn assert_same(found: &[Seen], expected: &[Seen]) {
        for (n, (a, b)) in found.iter().zip(expected).enumerate() {
            assert_eq!(a, b, "commit {n}");
        }
        assert_eq!(found.len(), expected.len());
    }

    fn repacked(dir: &Path, more: &[&str]) {
        let mut args = vec!["repack", "-q", "-a", "-d", "-f"];
        args.extend(more);
        git(dir, &args);
    }

    #[test]
    fn a_history_is_walked_as_gix_walks_it() {
        for seed in 100..106 {
            let made = history(seed, 170);
            let dir = made.path();
            assert!(walked_the_same(dir) > 60);
            repacked(dir, &["--window=30", "--depth=100"]);
            walked_the_same(dir);
            git(dir, &["commit-graph", "write", "--reachable"]);
            walked_the_same(dir);
        }
    }

    #[test]
    fn a_history_in_several_packs_and_loose_objects_is_walked_the_same() {
        let made = history(200, 150);
        let dir = made.path();
        let whole = tempfile::tempdir().expect("a folder");
        let clone = whole.path().join("clone");
        let at = clone.to_str().expect("a path");
        git(dir, &["init", "-q", "--bare", at]);
        for n in [30, 60, 90, 120, 149] {
            let from = format!("refs/made/{n}:refs/heads/b{n}");
            let url = format!("file://{}", dir.display());
            git(
                &clone,
                &["-c", "fetch.unpackLimit=1", "fetch", "-q", &url, &from],
            );
        }
        git(&clone, &["symbolic-ref", "HEAD", "refs/heads/b149"]);
        let count = walked_the_same(&clone);
        assert!(count > 60);
        git(&clone, &["multi-pack-index", "write"]);
        walked_the_same(&clone);

        let shared = whole.path().join("shared");
        git(
            &clone,
            &["clone", "-q", "--bare", "--shared", ".", shared.to_str().expect("a path")],
        );
        assert_eq!(walked_the_same(&shared), count);

        let pack = clone.join("objects/pack");
        let loose = whole.path().join("loose");
        git(&clone, &["init", "-q", "--bare", loose.to_str().expect("a path")]);
        for entry in std::fs::read_dir(pack).expect("the packs").flatten() {
            if entry.path().extension().is_some_and(|e| e == "pack") {
                let pack = std::fs::File::open(entry.path()).expect("a pack");
                let done = std::process::Command::new("git")
                    .current_dir(&loose)
                    .args(["unpack-objects", "-q"])
                    .stdin(pack)
                    .output()
                    .expect("git");
                assert!(done.status.success());
            }
        }
        let refs = git(&clone, &["for-each-ref", "--format=%(objectname) %(refname)"]);
        for line in refs.lines() {
            let (id, name) = line.split_once(' ').expect("a ref");
            git(&loose, &["update-ref", name, id]);
        }
        git(&loose, &["symbolic-ref", "HEAD", "refs/heads/b149"]);
        assert_eq!(walked_the_same(&loose), count);
    }

    #[test]
    fn a_shallow_history_is_walked_the_same() {
        let made = history(300, 150);
        let whole = tempfile::tempdir().expect("a folder");
        let url = format!("file://{}", made.path().display());
        for depth in ["1", "4", "12"] {
            let clone = whole.path().join(depth);
            git(
                made.path(),
                &[
                    "clone",
                    "-q",
                    "--bare",
                    "--no-single-branch",
                    "--depth",
                    depth,
                    &url,
                    clone.to_str().expect("a path"),
                ],
            );
            assert!(walked_the_same(&clone) > 0);
        }
    }

    #[test]
    fn a_history_with_replaced_commits_is_walked_the_same() {
        let made = history(400, 60);
        let dir = made.path();
        for (n, by) in [(50, 20), (30, 45), (12, 3)] {
            let id = |n: usize| git(dir, &["rev-parse", &format!("refs/made/{n}")]);
            git(dir, &["replace", "-f", id(n).trim(), id(by).trim()]);
        }
        walked_the_same(dir);
    }

    #[test]
    fn trees_git_would_not_write_are_told_as_gix_tells_them() {
        let made = history(500, 30);
        let dir = made.path();
        std::fs::write(dir.join("text"), "text\n").expect("written");
        let id = |hex: String| Oid::from_hex(hex.trim()).expect("an id").0;
        let blob = id(git(dir, &["hash-object", "-w", "text"]));
        let folder = id(git(dir, &["rev-parse", "refs/made/29^{tree}"]));
        let tree = |lines: &[(&str, &str)]| {
            let mut bytes = Vec::new();
            for (mode, name) in lines {
                bytes.extend_from_slice(format!("{mode} {name}\0").as_bytes());
                let is_folder = mode.ends_with("40000");
                bytes.extend_from_slice(if is_folder { &folder } else { &blob });
            }
            let path = dir.join("tree");
            std::fs::write(&path, bytes).expect("written");
            git(
                dir,
                &["hash-object", "-t", "tree", "-w", "--literally", "tree"],
            )
        };
        let mut before: Option<String> = None;
        for lines in [
            &[("100644", "b"), ("100644", "a")][..],
            &[("100644", "a"), ("100644", "a"), ("100644", "c")],
            &[("100664", "a"), ("40000", "folder"), ("100644", "z")],
            &[("100644", "a"), ("040000", "folder"), ("100755", "z")],
            &[("100600", "a"), ("160000", "folder"), ("120777", "z")],
        ] {
            let tree = tree(lines);
            let mut args = vec!["commit-tree", tree.trim(), "-m", "odd"];
            if let Some(before) = &before {
                args.extend(["-p", before.trim()]);
            }
            let commit = git(
                dir,
                &[&["-c", "user.name=A", "-c", "user.email=a@b"][..], &args].concat(),
            );
            git(dir, &["update-ref", "refs/heads/odd", commit.trim()]);
            before = Some(commit);
        }
        walked_the_same(dir);
        git(dir, &["repack", "-q", "-a", "-d"]);
        walked_the_same(dir);
    }

    #[test]
    fn a_commit_that_is_gone_is_an_error() {
        let made = history(600, 40);
        let dir = made.path();
        let gone = git(dir, &["rev-parse", "refs/made/39^"]);
        let packs = dir.join(".git/objects/pack");
        let away = tempfile::tempdir().expect("a folder");
        for entry in std::fs::read_dir(packs).expect("the packs").flatten() {
            let to = away.path().join(entry.file_name());
            std::fs::copy(entry.path(), &to).expect("copied");
            std::fs::remove_file(entry.path()).expect("removed");
            if to.extension().is_some_and(|e| e == "pack") {
                let pack = std::fs::File::open(to).expect("a pack");
                let done = std::process::Command::new("git")
                    .current_dir(dir)
                    .args(["unpack-objects", "-q"])
                    .stdin(pack)
                    .output()
                    .expect("git");
                assert!(done.status.success());
            }
        }
        walked_the_same(dir);
        let (folder, file) = gone.trim().split_at(2);
        std::fs::remove_file(dir.join(".git/objects").join(folder).join(file)).expect("removed");
        let source = GixRepo::open(dir).expect("a repository");
        let mut kept = Kept::default();
        assert!(walk(&source, &HashSet::new(), &mut kept).is_err());
        assert!(kept.seen.is_empty());
    }

    struct Unnumbered<'a>(&'a mut IndexBuilder);

    impl CommitSink for Unnumbered<'_> {
        fn on_commit(
            &mut self,
            commit: &RawCommit<'_>,
            changes: &[RawChange<'_>],
        ) -> ControlFlow<()> {
            let commit = RawCommit {
                numbers: None,
                ..*commit
            };
            self.0.on_commit(&commit, changes)
        }
    }

    #[test]
    fn an_index_is_the_same_with_the_numbers_of_the_walk_and_without() {
        let made = history(700, 250);
        let source = GixRepo::open(made.path()).expect("a repository");
        let built = |numbered: bool| {
            let mut builder = IndexBuilder::new(IdentityRules::default());
            let mut unnumbered = Unnumbered(&mut builder);
            let sink: &mut dyn CommitSink = if numbered {
                &mut *unnumbered.0
            } else {
                &mut unnumbered
            };
            walk_in(&source, &HashSet::new(), sink, 50).expect("walked");
            builder.finish(source.identity().expect("an identity"), Vec::new(), false)
        };
        let index = built(true);
        assert!(index.commits.len() > 100);
        assert_eq!(index, built(false));
    }

    #[test]
    fn the_graph_of_a_history_just_read_is_the_graph_git_tells() {
        let made = history(800, 250);
        let source = GixRepo::open(made.path()).expect("a repository");
        let options = CacheOptions::default();
        let mut loaded = load(&source, &options, &mut |_| {}).expect("loaded");
        assert!(loaded.parents.is_some());
        let told = parent_table(&source, &loaded.index).expect("the parents");
        let graph = CommitGraph::of_loaded(&source, &options, &mut loaded).expect("a graph");
        assert_eq!(graph.parent_table(), told);
        assert!(told.known(loaded.index.commits.len()));
    }

    #[test]
    fn the_graph_of_a_history_that_grew_is_the_graph_git_tells() {
        let made = history(801, 250);
        let line = |n: usize| {
            let tip = format!("refs/made/{n}");
            let line = git(made.path(), &["rev-list", "--first-parent", "--reverse", &tip]);
            line.lines().map(str::to_string).collect::<Vec<_>>()
        };
        let line = (200..250).map(line).max_by_key(Vec::len).expect("a line");
        assert!(line.len() > 12, "{}", line.len());
        let whole = tempfile::tempdir().expect("a folder");
        let clone = whole.path().join("clone");
        let at = clone.to_str().expect("a path");
        git(made.path(), &["init", "-q", "--bare", at]);
        git(&clone, &["symbolic-ref", "HEAD", "refs/heads/main"]);
        let url = format!("file://{}", made.path().display());
        let options = CacheOptions {
            root: Some(whole.path().join("cache")),
            key: None,
        };
        for (step, before) in [8, 5, 4, 0].into_iter().enumerate() {
            let tip = &line[line.len() - 1 - before];
            git(made.path(), &["update-ref", "refs/line/tip", tip]);
            let fetched = "+refs/line/tip:refs/heads/main";
            let side = format!("refs/made/{}:refs/heads/b{step}", step * 60);
            git(&clone, &["fetch", "-q", &url, fetched, &side]);
            let source = GixRepo::open(&clone).expect("a repository");
            let mut loaded = load(&source, &options, &mut |_| {}).expect("loaded");
            assert!(loaded.parents.is_some());
            let git_tells = parent_table(&source, &loaded.index).expect("the parents");
            let asked = CommitGraph::of(&source, &options, &loaded.index, loaded.lineage);
            let mut graph =
                CommitGraph::of_loaded(&source, &options, &mut loaded).expect("a graph");
            assert_eq!(matches!(graph.kept, KeptGraph::Updated { .. }), step > 0);
            assert_eq!(asked.expect("a graph").kept, graph.kept);
            assert_eq!(graph.parent_table(), git_tells);
            graph.keep(&loaded.index);
        }
    }

    #[test]
    fn work_is_shared_once_each() {
        for (work, threads) in [(0, 3), (1, 4), (1000, 1), (5000, 4), (33, 16)] {
            let shares = Shares::of(work, threads);
            let mut random = Random::new(9);
            let mut done = vec![0; work];
            let mut idle = 0;
            while idle < 100 {
                match shares.next(random.below(threads)) {
                    Some(batch) => batch.for_each(|n| done[n] += 1),
                    None => idle += 1,
                }
            }
            assert!(done.iter().all(|&n| n == 1));
            shares.end();
            assert_eq!(shares.next(0), None);
        }
    }
}
