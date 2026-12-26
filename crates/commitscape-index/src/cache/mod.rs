mod blame_store;
pub mod cols;
mod format;
mod hunk_store;
mod identity_store;
mod line_store;
mod location;
mod log;
mod rename_store;

use std::collections::HashSet;
use std::ops::ControlFlow;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, Weak};

use commitscape_core::{Index, Oid, RepoIdentity};

use crate::build::{IndexBuilder, WalkedParents};
use crate::head_pass::{head_pass, Ahead, ClassifyContext, Paths, Previous as PreviousHead};
use crate::identity::IdentityRules;
use crate::reresolve_authors;
use crate::source::{CommitSink, RawChange, RawCommit, RepoSource};
use crate::threads::threads;
use crate::trail::{Scribe, Trail};
use format::{BlockEntry, Head, Previous, SortedIds, Unusable};

pub use blame_store::{BlameStore, Known, Moved};
pub(crate) use hunk_store::{HunkBlock, HunkStore, KeptHunks};
pub use identity_store::IdentityStore;
pub(crate) use line_store::{leb128, pack_lines, read_leb128, Counted};
pub use line_store::{LineStore, LogMark};
pub use location::default_cache_root;
pub(crate) use log::{Blocks, Fresh, Log};
pub(crate) use rename_store::{Came, RenameStore};

const LOAD_LOCK: &str = "index.load";

const MANY_COMMITS: usize = 1000;

/// The generations a repository's cache passed through, oldest first, the current one last: a generation in it was made from each before it, so the cache's ids extend that generation's. Empty without a cache.
pub fn cache_generations(options: &CacheOptions, repo: &RepoIdentity) -> Vec<u64> {
    repo_dir(options, repo)
        .map(|dir| format::generations(&dir))
        .unwrap_or_default()
}

/// The folder a repository's cache lives in: named by the cache key when one is given, so every clone of one repository shares it, or else by the clone's path.
pub fn repo_dir(options: &CacheOptions, repo: &RepoIdentity) -> Option<PathBuf> {
    let root = options.root.as_deref()?;
    Some(match options.key.as_deref() {
        Some(key) => root.join(keyed(key)),
        None => root.join(repo.cache_key()),
    })
}

fn keyed(key: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for b in key.bytes() {
        hash ^= u64::from(b);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    format!("key-{hash:016x}")
}

#[derive(Debug, Clone, Default)]
pub struct CacheOptions {
    pub root: Option<PathBuf>,
    pub key: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Freshness {
    Warm,
    Updated { added: u64 },
    Built { reason: RebuildReason },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RebuildReason {
    Disabled,
    NoCache,
    SchemaChanged,
    Unreadable,
    HistoryRewritten,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Progress {
    History { done: u64, total: u64 },
    HeadFiles,
}

pub struct Loaded {
    pub index: Index,
    pub freshness: Freshness,
    pub lineage: u64,
    pub kept: bool,
    pub columns: Columns,
    pub trail: Option<Arc<Trail>>,
    /// The parents of the commits read just now, when the walk told them.
    pub parents: Option<WalkedParents>,
    held: Option<Arc<LoadLock>>,
}

impl Loaded {
    /// The Trail of the Index: the one kept with its cache, or the one its walk left in memory.
    pub fn trail<S: RepoSource>(
        &mut self,
        source: &S,
        options: &CacheOptions,
    ) -> Result<Arc<Trail>, S::Error> {
        let trail = match self.trail.take() {
            Some(trail) => trail,
            None => {
                let dir = repo_dir(options, &self.index.repo);
                Arc::new(Trail::of(source, dir.as_deref(), &self.index)?)
            }
        };
        Ok(Arc::clone(self.trail.insert(trail)))
    }
}

/// Where the Index's columns are kept beside the cache: the folder and the generation they belong to, and the kept columns when the Index was read from them.
#[derive(Default)]
pub struct Columns {
    pub at: Option<(PathBuf, u64)>,
    pub kept: Option<cols::Kept>,
}

/// Loads a repository's Index from the cache, reading only the history that is new.
pub fn load<S: RepoSource>(
    source: &S,
    options: &CacheOptions,
    progress: &mut dyn FnMut(Progress),
) -> Result<Loaded, S::Error> {
    let span = tracing::info_span!(
        "load",
        commits = tracing::field::Empty,
        added = tracing::field::Empty,
        freshness = tracing::field::Empty
    );
    let _entered = span.enter();
    let loaded = load_index(source, options, progress)?;
    span.record("commits", loaded.index.commits.len());
    let (freshness, added) = match loaded.freshness {
        Freshness::Warm => ("warm", 0),
        Freshness::Updated { added } => ("updated", added),
        Freshness::Built { .. } => ("built", loaded.index.commits.len() as u64),
    };
    span.record("freshness", freshness);
    span.record("added", added);
    Ok(loaded)
}

fn load_index<S: RepoSource>(
    source: &S,
    options: &CacheOptions,
    progress: &mut dyn FnMut(Progress),
) -> Result<Loaded, S::Error> {
    let identity = source.identity()?;
    let Some(dir) = repo_dir(options, &identity) else {
        return uncached(source, identity, progress);
    };
    let held = lock_loading(&dir);
    let mut loaded = load_held(source, options, &dir, identity, progress)?;
    loaded.held = held;
    Ok(loaded)
}

fn load_held<S: RepoSource>(
    source: &S,
    options: &CacheOptions,
    dir: &Path,
    identity: RepoIdentity,
    progress: &mut dyn FnMut(Progress),
) -> Result<Loaded, S::Error> {
    let dir = dir.to_path_buf();
    let keyed = options.key.is_some();
    let fingerprint = source.refs_fingerprint()?;
    let store = IdentityStore::in_dir(&dir);
    let stored = store.rules(crate::mailmap::Mailmap::default());
    let mailmap_fingerprint = {
        let mut h = xxhash_rust::xxh3::Xxh3::new();
        h.update(&source.mailmap_fingerprint()?.to_le_bytes());
        h.update(&stored.extras_fingerprint().to_le_bytes());
        h.digest()
    };
    let ctx = Context {
        dir: &dir,
        identity,
        fingerprint,
        mailmap_fingerprint,
        stored,
    };

    let head = match format::read_head(&dir) {
        Ok(head) if keyed || head.repo == ctx.identity => head,
        Ok(_) | Err(Unusable::Damaged) => {
            return rebuild(source, ctx, RebuildReason::Unreadable, progress)
        }
        Err(Unusable::Missing) => return rebuild(source, ctx, RebuildReason::NoCache, progress),
        Err(Unusable::OtherSchema) => {
            return rebuild(source, ctx, RebuildReason::SchemaChanged, progress)
        }
    };

    let reclassify = head.classify.version != crate::classify::CLASSIFIER_VERSION;
    if head.refs_fingerprint == fingerprint && !reclassify {
        let rules = if head.mailmap_fingerprint == ctx.mailmap_fingerprint {
            None
        } else {
            Some(ctx.rules(source)?)
        };
        let r = warm(&ctx, head, rules.as_ref());
        return match r {
            Ok(loaded) => Ok(loaded),
            Err(_) => rebuild(source, ctx, RebuildReason::Unreadable, progress),
        };
    }
    resume(source, ctx, head, reclassify, progress)
}

fn uncached<S: RepoSource>(
    source: &S,
    identity: RepoIdentity,
    progress: &mut dyn FnMut(Progress),
) -> Result<Loaded, S::Error> {
    let rules = IdentityRules::from_mailmap(source.mailmap()?);
    let built = build(source, identity, rules, progress, None)?;
    Ok(Loaded {
        trail: Some(Arc::new(Trail::in_memory(built.scribe, &built.index.paths))),
        index: built.index,
        freshness: Freshness::Built {
            reason: RebuildReason::Disabled,
        },
        lineage: format::new_generation(),
        kept: false,
        columns: Columns::default(),
        parents: built.parents,
        held: None,
    })
}

/// What a repository's cache holds now: its generation, and one number for everything that decides what is worked out from it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Current {
    pub generation: u64,
    pub fingerprint: u64,
}

/// What a repository's cache holds now, told from the few small files that say so: the number covers its generation, the accounts that join and part its people, the repository's own `state` and the `program` that asks. None without a cache.
pub fn current(
    options: &CacheOptions,
    repo: &RepoIdentity,
    state: u64,
    program: &str,
) -> Option<Current> {
    let dir = repo_dir(options, repo)?;
    let generation = format::current_generation(&dir).ok()?;
    let mut h = xxhash_rust::xxh3::Xxh3::new();
    h.update(&commitscape_core::SCHEMA_VERSION.to_le_bytes());
    h.update(&crate::classify::CLASSIFIER_VERSION.to_le_bytes());
    h.update(&generation.to_le_bytes());
    h.update(&state.to_le_bytes());
    h.update(program.as_bytes());
    for bytes in identity_store::files(&dir) {
        h.update(&(bytes.len() as u64).to_le_bytes());
        h.update(&bytes);
    }
    Some(Current {
        generation,
        fingerprint: h.digest(),
    })
}

/// Keeps every Build from changing a cache while it is read, for as long as what this returns lives. `load` waits for that, in this process too, so it is let go before anything loads. None while a Build is at work on it.
pub fn reading(dir: &Path) -> Option<LoadLock> {
    let file = std::fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(dir.join(LOAD_LOCK))
        .ok()?;
    match file.try_lock_shared() {
        Err(std::fs::TryLockError::WouldBlock) => None,
        _ => Some(LoadLock(file)),
    }
}

/// A cache's lock, held for as long as this lives.
pub struct LoadLock(std::fs::File);

impl Drop for LoadLock {
    fn drop(&mut self) {
        let _ = self.0.unlock();
    }
}

static HELD: Mutex<Vec<(PathBuf, Weak<LoadLock>)>> = Mutex::new(Vec::new());

fn lock_loading(dir: &Path) -> Option<Arc<LoadLock>> {
    let held_here = |held: &mut Vec<(PathBuf, Weak<LoadLock>)>| {
        held.retain(|(_, lock)| lock.strong_count() > 0);
        held.iter()
            .find(|(at, _)| at == dir)
            .and_then(|(_, lock)| lock.upgrade())
    };
    if let Some(lock) = HELD.lock().ok().as_mut().and_then(|h| held_here(h)) {
        return Some(lock);
    }
    std::fs::create_dir_all(dir).ok()?;
    let file = std::fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(dir.join(LOAD_LOCK))
        .ok()?;
    file.lock().ok()?;
    let lock = Arc::new(LoadLock(file));
    if let Ok(mut held) = HELD.lock() {
        held.push((dir.to_path_buf(), Arc::downgrade(&lock)));
    }
    Some(lock)
}

struct Context<'a> {
    dir: &'a Path,
    identity: RepoIdentity,
    fingerprint: u64,
    mailmap_fingerprint: u64,
    stored: IdentityRules,
}

impl Context<'_> {
    fn rules<S: RepoSource>(&self, source: &S) -> Result<IdentityRules, S::Error> {
        Ok(IdentityRules {
            mailmap: source.mailmap()?,
            ..self.stored.clone()
        })
    }
}

struct Built {
    index: Index,
    classify: ClassifyContext,
    parents: Option<WalkedParents>,
    scribe: Scribe,
}

fn build<S: RepoSource>(
    source: &S,
    identity: RepoIdentity,
    rules: IdentityRules,
    progress: &mut dyn FnMut(Progress),
    dir: Option<&Path>,
) -> Result<Built, S::Error> {
    let others = threads(usize::MAX) - 1;
    let opener = source.opener().filter(|_| others > 0);
    let ahead = opener.map(|open| Arc::new(Ahead::new(open)));
    std::thread::scope(|scope| -> Result<Built, S::Error> {
        let mut at_work = Vec::new();
        let mut begin = || {
            if let Some(ahead) = &ahead {
                at_work.extend((0..others).map(|_| {
                    let ahead = ahead.clone();
                    scope.spawn(move || ahead.work())
                }));
            }
        };
        let mut builder = IndexBuilder::new(rules);
        let mut scribe = Trail::begun(dir);
        let walking = tracing::info_span!("walk").entered();
        let stats = source.walk_history(
            &HashSet::new(),
            &mut Reporting {
                builder: &mut builder,
                scribe: &mut scribe,
                progress,
                at_many: Some(&mut begin),
            },
        )?;
        scribe.end(&builder.names());
        drop(walking);
        let tips = {
            let _span = tracing::info_span!("tips").entered();
            source.tips()?
        };
        let finishing = tracing::info_span!("finish").entered();
        let truncated = stats.history_truncated;
        let path_ids = builder.take_path_ids();
        let (mut index, parents) =
            builder.finish_merging(identity, tips, truncated, &mut |_, _, _, _| None);
        drop(finishing);
        progress(Progress::HeadFiles);
        let measured = || {
            let ahead = ahead.filter(|_| !at_work.is_empty())?;
            ahead.work();
            for other in at_work {
                other.join().ok()?;
            }
            Arc::into_inner(ahead)
        };
        let paths = Paths::new(&index.paths, path_ids);
        let head = head_pass(source, &paths, None, measured)?;
        index.head = head.files.into();
        index.head_commit = source.head_commit()?;
        Ok(Built {
            index,
            classify: head.context,
            parents: parents.filter(|_| !truncated),
            scribe,
        })
    })
}

fn rebuild<S: RepoSource>(
    source: &S,
    ctx: Context<'_>,
    reason: RebuildReason,
    progress: &mut dyn FnMut(Progress),
) -> Result<Loaded, S::Error> {
    let Built {
        index,
        classify,
        parents,
        scribe,
    } = build(
        source,
        ctx.identity.clone(),
        ctx.rules(source)?,
        progress,
        Some(ctx.dir),
    )?;
    let lineage = format::new_generation();
    let _writing = tracing::info_span!("cache_write").entered();
    let head = format::head_of(
        &index,
        lineage,
        ctx.fingerprint,
        ctx.mailmap_fingerprint,
        classify,
    );
    let written = format::write(format::Writing {
        head,
        index: &index,
        previous: None,
        fresh: format::encode_blocks(&index, |_| true),
        new_ids: SortedIds::run_of(index.commits.iter().map(|c| c.id)),
        dir: ctx.dir,
    })
    .ok();
    if written.is_some() {
        Trail::keep(ctx.dir, scribe, true);
    }
    Ok(Loaded {
        trail: None,
        index,
        freshness: Freshness::Built { reason },
        lineage,
        kept: written.is_some(),
        columns: Columns {
            at: written.map(|g| (ctx.dir.to_path_buf(), g)),
            kept: None,
        },
        parents,
        held: None,
    })
}

fn index_from(head: Head, decoded: format::Decoded) -> Index {
    Index {
        schema_version: head.schema_version,
        repo: head.repo,
        frontier: head.frontier,
        commits: decoded.commits.into(),
        changes: decoded.changes.into(),
        subjects: decoded.subjects.into(),
        paths: head.paths,
        authors: head.authors,
        head: head.head,
        file_history: head.file_history,
        head_commit: head.head_commit,
        history_truncated: head.history_truncated,
        span: head.span,
        co_authors: head.co_authors,
        aside: Default::default(),
    }
}

fn counts(blocks: &[BlockEntry]) -> (usize, usize) {
    blocks.iter().fold((0, 0), |(c, ch), b| {
        (c + b.commits as usize, ch + b.changes as usize)
    })
}

fn warm(
    ctx: &Context<'_>,
    head: Head,
    changed_rules: Option<&IdentityRules>,
) -> Result<Loaded, Unusable> {
    let generation = head.generation;
    let found = cols::read(ctx.dir, generation, counts(&head.blocks));
    let decoded = if found.is_some() {
        format::Decoded::default()
    } else {
        format::read_blocks(ctx.dir, &head.data_file, &head.blocks)?
    };
    let previous = changed_rules.map(|_| PreviousParts {
        data_file: head.data_file.clone(),
        blocks: head.blocks.clone(),
        id_runs: head.id_runs.clone(),
        ids: format::read_ids(ctx.dir, &head),
    });
    let classify = head.classify.clone();
    let lineage = head.lineage;

    let mut index = index_from(head, decoded);
    let mut kept = found.map(|((commits, changes, subjects), kept)| {
        index.commits = commits;
        index.changes = changes;
        index.subjects = subjects;
        kept
    });
    index.repo = ctx.identity.clone();
    let mut at = Some((ctx.dir.to_path_buf(), generation));
    if let (Some(rules), Some(previous)) = (changed_rules, previous) {
        reresolve_authors(&mut index, rules);
        if let Ok(ids) = previous.ids {
            let written = format::write(format::Writing {
                head: format::head_of(
                    &index,
                    lineage,
                    ctx.fingerprint,
                    ctx.mailmap_fingerprint,
                    classify,
                ),
                index: &index,
                previous: Some(format::Previous {
                    data_file: previous.data_file,
                    blocks: previous.blocks,
                    id_runs: previous.id_runs,
                    ids,
                }),
                fresh: Vec::new(),
                new_ids: Vec::new(),
                dir: ctx.dir,
            });
            at = written.ok().map(|g| (ctx.dir.to_path_buf(), g));
            if let (Some(k), Some((_, g))) = (kept.as_mut(), at.as_ref()) {
                if k.link_as(ctx.dir, *g).is_err() {
                    kept = None;
                }
            }
        }
    }
    Ok(Loaded {
        index,
        freshness: Freshness::Warm,
        lineage,
        kept: true,
        columns: Columns { at, kept },
        trail: None,
        parents: None,
        held: None,
    })
}

struct PreviousParts {
    data_file: String,
    blocks: Vec<BlockEntry>,
    id_runs: Vec<format::Extent>,
    ids: Result<SortedIds, Unusable>,
}

fn resume<S: RepoSource>(
    source: &S,
    ctx: Context<'_>,
    head: Head,
    reclassify: bool,
    progress: &mut dyn FnMut(Progress),
) -> Result<Loaded, S::Error> {
    let tips = source.tips()?;
    let data_file = head.data_file.clone();
    let old_blocks = head.blocks.clone();
    let id_runs = head.id_runs.clone();
    let frontier = head.frontier.clone();
    let mut classify = head.classify.clone();
    let lineage = if reclassify {
        format::new_generation()
    } else {
        head.lineage
    };
    let indexed = match format::read_ids(ctx.dir, &head) {
        Ok(ids) => ids,
        Err(_) => return rebuild(source, ctx, RebuildReason::Unreadable, progress),
    };
    let found = cols::read(ctx.dir, head.generation, counts(&old_blocks));
    let decoded = if found.is_some() {
        format::Decoded::default()
    } else {
        match format::read_blocks(ctx.dir, &data_file, &old_blocks) {
            Ok(d) => d,
            Err(_) => return rebuild(source, ctx, RebuildReason::Unreadable, progress),
        }
    };
    let mut base = index_from(head, decoded);
    let mut kept = found.map(|((commits, changes, subjects), kept)| {
        base.commits = commits;
        base.changes = changes;
        base.subjects = subjects;
        kept
    });

    let resuming = tracing::info_span!("resume").entered();
    let mut builder = IndexBuilder::resume(base, ctx.rules(source)?);
    drop(resuming);
    let mut scribe = Trail::begun(None);
    let walking = tracing::info_span!("walk").entered();
    let stats = source.walk_history(
        &indexed,
        &mut Reporting {
            builder: &mut builder,
            scribe: &mut scribe,
            progress,
            at_many: None,
        },
    )?;
    scribe.end(&builder.names());
    drop(walking);
    let reached: HashSet<Oid> = builder.stopped_at().collect();
    let unsure: Vec<Oid> = frontier
        .into_iter()
        .filter(|id| stats.history_truncated || !reached.contains(id))
        .collect();
    if !source.all_reachable(&unsure, &tips)? {
        return rebuild(source, ctx, RebuildReason::HistoryRewritten, progress);
    }
    let added = builder.commit_count() as u64;
    let grown = builder.added_months();

    let new_ids = SortedIds::run_of(builder.added_ids().into_iter());
    let path_ids = builder.take_path_ids();
    let mut merged: Option<cols::Kept> = None;
    let finishing = tracing::info_span!("finish").entered();
    let (mut index, parents) = match kept.take() {
        Some(base_kept) => {
            let dir = ctx.dir;
            builder.finish_merging(
                ctx.identity.clone(),
                tips,
                stats.history_truncated,
                &mut |base, commits, changes, subjects| {
                    let (columns, k) = cols::merge(
                        dir,
                        base,
                        &base_kept.settled,
                        &base_kept.masking,
                        commits,
                        changes,
                        subjects,
                    )
                    .ok()?;
                    merged = Some(k);
                    Some(columns)
                },
            )
        }
        None => builder.finish_merging(
            ctx.identity.clone(),
            tips,
            stats.history_truncated,
            &mut |_, _, _, _| None,
        ),
    };
    drop(finishing);

    let head_commit = source.head_commit()?;
    if head_commit != index.head_commit || reclassify {
        progress(Progress::HeadFiles);
        let table = head_pass(
            source,
            &Paths::new(&index.paths, path_ids),
            Some(PreviousHead {
                files: &index.head,
                context: &classify,
                commit: index.head_commit,
            }),
            || None,
        )?;
        index.head = table.files.into();
        index.head_commit = head_commit;
        classify = table.context;
    }

    let _writing = tracing::info_span!("cache_write").entered();
    let fresh = format::encode_blocks(&index, |month| grown.contains(&month));
    let unchanged = old_blocks
        .into_iter()
        .filter(|b| !grown.contains(&b.month))
        .collect();
    let written = format::write(format::Writing {
        head: format::head_of(
            &index,
            lineage,
            ctx.fingerprint,
            ctx.mailmap_fingerprint,
            classify,
        ),
        index: &index,
        previous: Some(Previous {
            data_file: data_file.clone(),
            blocks: unchanged,
            id_runs,
            ids: indexed,
        }),
        fresh,
        new_ids,
        dir: ctx.dir,
    })
    .ok();
    if let (Some(k), Some(g)) = (merged.as_mut(), written) {
        if k.settle_as(ctx.dir, g).is_err() {
            merged = None;
        }
    }
    if written.is_some() && added > 0 {
        Trail::keep(ctx.dir, scribe, false);
    }
    Ok(Loaded {
        trail: None,
        index,
        freshness: Freshness::Updated { added },
        lineage,
        kept: written.is_some(),
        columns: Columns {
            at: written.map(|g| (ctx.dir.to_path_buf(), g)),
            kept: merged.filter(|_| written.is_some()),
        },
        parents: parents.filter(|_| !stats.history_truncated),
        held: None,
    })
}

struct Reporting<'a> {
    builder: &'a mut IndexBuilder,
    scribe: &'a mut Scribe,
    progress: &'a mut dyn FnMut(Progress),
    at_many: Option<&'a mut dyn FnMut()>,
}

impl CommitSink for Reporting<'_> {
    fn on_start(&mut self, commits: usize, changes: usize) {
        self.builder.on_start(commits, changes);
    }

    fn on_commit(&mut self, commit: &RawCommit<'_>, changes: &[RawChange<'_>]) -> ControlFlow<()> {
        if self.builder.commit_count() == MANY_COMMITS {
            if let Some(begin) = self.at_many.take() {
                begin();
            }
        }
        let flow = self.builder.on_commit(commit, changes);
        self.scribe.commit(commit, changes, &self.builder.names());
        flow
    }

    fn on_progress(&mut self, done: u64, total: u64) {
        (self.progress)(Progress::History { done, total });
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::expect_used, clippy::panic)]

    use super::*;
    use crate::source::RawChangeKind::Added;
    use crate::ScriptedRepo;

    fn load_in(repo: &ScriptedRepo, root: &Path) -> Loaded {
        let options = CacheOptions {
            root: Some(root.to_path_buf()),
            key: None,
        };
        match load(repo, &options, &mut |_| {}) {
            Ok(l) => l,
            Err(never) => match never {},
        }
    }

    #[test]
    fn a_cache_classified_by_older_rules_is_classified_again_without_rewalking() {
        let repo = ScriptedRepo::new()
            .commit(
                1_704_067_200,
                ("Alice", "alice@example.com"),
                &[
                    (b"src/lib.rs", Added, Oid([1; 20])),
                    (b"Cargo.lock", Added, Oid([2; 20])),
                ],
            )
            .head_file(b"src/lib.rs", "fn a() {}\n")
            .head_file(b"Cargo.lock", "version = 3\n");
        let dir = tempfile::tempdir().expect("temp dir");
        load_in(&repo, dir.path());
        let read = repo.blobs_read();

        let cache = dir.path().join(
            RepoIdentity {
                git_dir: "/scripted/.git".into(),
            }
            .cache_key(),
        );
        let head = format::read_head(&cache).expect("a cache");
        let lineage = head.lineage;
        let (refs, mailmap) = (head.refs_fingerprint, head.mailmap_fingerprint);
        let classify = ClassifyContext {
            version: 0,
            ..head.classify.clone()
        };
        let previous = Previous {
            data_file: head.data_file.clone(),
            blocks: head.blocks.clone(),
            id_runs: head.id_runs.clone(),
            ids: format::read_ids(&cache, &head).expect("ids"),
        };
        let index = index_from(head, format::Decoded::default());
        format::write(format::Writing {
            head: format::head_of(&index, lineage, refs, mailmap, classify),
            index: &index,
            previous: Some(previous),
            fresh: Vec::new(),
            new_ids: Vec::new(),
            dir: &cache,
        })
        .expect("rewriting the head");

        let again = load_in(&repo, dir.path());
        assert_eq!(again.freshness, Freshness::Updated { added: 0 });
        assert_eq!(repo.blobs_read() - read, 2, "both files read again");
        assert_ne!(
            again.lineage, lineage,
            "commit rows exported before are not appended to"
        );
        let warm = load_in(&repo, dir.path());
        assert_eq!(warm.freshness, Freshness::Warm, "and saved");
        assert_eq!(warm.lineage, again.lineage);
    }
}
