pub mod blame;
pub mod build;
pub mod cache;
mod classify;
mod commit_at;
pub mod differ;
pub mod gix_source;
pub mod graph;
mod hash_index;
mod head_pass;
pub mod hunks;
mod id_search;
pub mod identity;
pub mod lines;
pub mod mailmap;
pub mod mainline;
pub mod measure;
mod message;
pub mod ownership;
pub mod scripted;
pub mod similarity;
pub mod source;
pub mod surviving;
mod threads;
mod trail;

pub use build::IndexBuilder;
pub use cache::{
    cache_generations, current, default_cache_root, load, reading, repo_dir, BlameStore,
    CacheOptions, Current, Freshness, IdentityStore, LineStore, Loaded, LogMark, Progress,
    RebuildReason,
};
pub use commitscape_core::LinePass;
pub use gix_source::{GixError, GixRepo, GixThreads, Held, Lookup, TreeChange};
pub use graph::parent_table;
pub use identity::{resolve_authors, IdentityRules};
pub use lines::{line_pass, LinePlan};
pub use mailmap::Mailmap;
pub use mainline::{mainline, Mainline};
pub use ownership::{Ownership, SomeLines};
pub use scripted::{ScriptedChangeSpec, ScriptedRepo};
pub use source::{
    Between, BlameCommit, BlameSource, BlameThreads, BlobSink, CommitSink, Comparing, Frontier,
    HeadChange, HeadEntry, HeldAt, InParent, Indexed, Moves, RawChange, RawChangeKind, RawCommit,
    RepoSource, Taken, Versions, WalkStats,
};
pub use surviving::{
    who_wrote, Everyones, OwnError, Past, Standing, Standings, Survival, Survived,
};
pub use threads::{both, threads};
pub use trail::Trail;

use commitscape_core::Index;
use head_pass::{head_pass, Paths};

/// Builds an Index by walking a repository's whole history.
pub fn index_from_scratch<S: RepoSource>(source: &S) -> Result<Index, S::Error> {
    let mut index = index_incremental(source, &Frontier::default())?;
    let paths = Paths::of(&index.paths);
    index.head = head_pass(source, &paths, None, || None)?.files.into();
    index.head_commit = source.head_commit()?;
    Ok(index)
}

pub fn index_incremental<S: RepoSource>(
    source: &S,
    indexed: &dyn Indexed,
) -> Result<Index, S::Error> {
    let identity = source.identity()?;
    let mut builder = IndexBuilder::new(IdentityRules::from_mailmap(source.mailmap()?));
    let stats = source.walk_history(indexed, &mut builder)?;
    let tips = source.tips()?;
    Ok(builder.finish(identity, tips, stats.history_truncated))
}

pub fn reresolve_authors(index: &mut Index, rules: &IdentityRules) {
    let (signatures, used) = std::mem::take(&mut index.authors).into_signatures();
    index.authors = resolve_authors(signatures, used, rules);
    index.aside = Default::default();
}
