use std::path::PathBuf;

use clap::Args;
use commitscape_core::{Index, SignatureId};
use commitscape_index::{default_cache_root, load, CacheOptions, GixRepo, Mailmap, RepoSource};
use rayon::prelude::*;
use serde::Serialize;

use crate::{kept, ProgressLine};

const AT_ONCE: usize = 1 << 16;

#[derive(Args)]
pub struct SignaturesArgs {
    /// Path to the repository. Defaults to the current directory.
    #[arg(default_value = ".")]
    repo: PathBuf,

    /// Where to write the JSON.
    #[arg(long, value_name = "FILE")]
    out: PathBuf,

    /// Where to keep the index cache. Defaults to COMMITSCAPE_CACHE_DIR, then
    /// the platform's cache directory.
    #[arg(long, value_name = "DIR")]
    cache_dir: Option<PathBuf>,

    /// Name the cache by this key instead of the repository's path, so
    /// every clone of one repository shares one cache.
    #[arg(long, value_name = "KEY")]
    cache_key: Option<String>,

    /// Index from scratch and neither read nor write a cache.
    #[arg(long)]
    no_cache: bool,

    /// Write one JSON line here for each step as it finishes: its name, when
    /// it started and ended, and what it counted.
    #[arg(long, value_name = "FILE")]
    events: Option<PathBuf>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Address {
    pub email: String,
    pub name: String,
    pub commits: u32,
    pub sha: String,
}

/// Every author address in an Index after the mailmap, most commits first, with its usual name and its newest commit.
pub fn addresses(index: &Index, mailmap: &Mailmap) -> Vec<Address> {
    let mut used: Vec<(String, String, u32, usize)> = made_by(index)
        .into_par_iter()
        .enumerate()
        .filter(|&(_, (commits, _))| commits > 0)
        .filter_map(|(i, (commits, newest))| {
            let sig = index.authors.signature(SignatureId(i as u32))?;
            let (name, email) = mailmap.resolve(sig.name.as_bytes(), sig.email.as_bytes());
            Some((
                String::from_utf8_lossy(email).to_ascii_lowercase(),
                String::from_utf8_lossy(name).into_owned(),
                commits,
                newest,
            ))
        })
        .collect();
    used.par_sort_unstable();
    let mut out: Vec<Address> = used
        .chunk_by(|a, b| a.0 == b.0)
        .filter_map(|theirs| {
            let names = theirs.chunk_by(|a, b| a.1 == b.1).map(|named| {
                let commits: u32 = named.iter().map(|n| n.2).sum();
                (commits, named.iter().map(|n| n.3).max(), named)
            });
            let (_, _, usual) = names.max_by_key(|&(commits, newest, _)| (commits, newest))?;
            let newest = theirs.iter().map(|n| n.3).max()?;
            Some(Address {
                email: theirs.first()?.0.clone(),
                name: usual.first()?.1.clone(),
                commits: theirs.iter().map(|n| n.2).sum(),
                sha: index.commits.get(newest)?.id.to_string(),
            })
        })
        .collect();
    out.sort_by(|a, b| {
        b.commits
            .cmp(&a.commits)
            .then_with(|| a.email.cmp(&b.email))
    });
    out
}

/// How many commits each signature made, and the place of its newest.
fn made_by(index: &Index) -> Vec<(u32, usize)> {
    let none = || vec![(0u32, 0usize); index.authors.signature_count()];
    let each = index.commits.len().div_ceil(rayon::current_num_threads());
    let each = each.max(AT_ONCE);
    index
        .commits
        .par_chunks(each)
        .enumerate()
        .fold(none, |mut made, (chunk, commits)| {
            for (at, c) in commits.iter().enumerate() {
                if let Some(m) = made.get_mut(c.signature.idx()) {
                    *m = (m.0 + 1, m.1.max(chunk * each + at));
                }
            }
            made
        })
        .reduce(none, |mut a, b| {
            for (x, y) in a.iter_mut().zip(b) {
                *x = (x.0 + y.0, x.1.max(y.1));
            }
            a
        })
}

/// `commitscape signatures`: writes every author address in the history as JSON.
pub fn run(args: SignaturesArgs) -> anyhow::Result<()> {
    crate::events::record_to(args.events.as_deref())?;
    let options = CacheOptions {
        root: if args.no_cache {
            None
        } else {
            args.cache_dir.clone().or_else(default_cache_root)
        },
        key: args.cache_key.clone(),
    };
    let repo = GixRepo::open(&args.repo)?;
    let index = match kept::read(&repo, &options, None, None) {
        Some(kept) => kept.pack.index,
        None => {
            let mut meter = ProgressLine::new();
            let loaded = load(&repo, &options, &mut |p| meter.show(p))?;
            meter.clear();
            loaded.index
        }
    };
    let span = tracing::info_span!("signatures", addresses = tracing::field::Empty);
    let entered = span.enter();
    let list = addresses(&index, &repo.mailmap()?);
    std::fs::write(&args.out, serde_json::to_vec(&list)?)?;
    span.record("addresses", list.len());
    drop(entered);
    drop(span);
    println!("wrote {}", args.out.display());
    Ok(())
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use super::*;
    use commitscape_core::Oid;
    use commitscape_index::source::RawChangeKind::Added;
    use commitscape_index::{index_from_scratch, ScriptedRepo};

    fn slowly(index: &Index, mailmap: &Mailmap) -> Vec<Address> {
        let mut found: Vec<(String, String, String)> = Vec::new();
        for c in index.commits.iter().rev() {
            let Some(sig) = index.authors.signature(c.signature) else {
                continue;
            };
            let (name, email) = mailmap.resolve(sig.name.as_bytes(), sig.email.as_bytes());
            found.push((
                String::from_utf8_lossy(email).to_ascii_lowercase(),
                String::from_utf8_lossy(name).into_owned(),
                c.id.to_string(),
            ));
        }
        let mut out: Vec<Address> = Vec::new();
        for (email, _, sha) in &found {
            if out.iter().any(|a| &a.email == email) {
                continue;
            }
            let theirs: Vec<_> = found.iter().filter(|f| &f.0 == email).collect();
            let used = |name: &str| theirs.iter().filter(|f| f.1 == name).count();
            let most = theirs.iter().map(|f| used(&f.1)).max().unwrap_or(0);
            let name = theirs.iter().find(|f| used(&f.1) == most);
            out.push(Address {
                email: email.clone(),
                name: name.map(|f| f.1.clone()).unwrap_or_default(),
                commits: theirs.len() as u32,
                sha: sha.clone(),
            });
        }
        out.sort_by(|a, b| (b.commits, &a.email).cmp(&(a.commits, &b.email)));
        out
    }

    #[test]
    fn addresses_counted_by_signature_are_those_counted_commit_by_commit() {
        let names = ["Ada", "ada l", "Bob", "bob"];
        let emails = ["ada@example.com", "ADA@example.com", "bob@example.com", ""];
        let mut repo = ScriptedRepo::new();
        let mut seed = 7usize;
        for i in 0..200u8 {
            seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12_345) % (1 << 31);
            let mut id = [0u8; 20];
            id[0] = i;
            repo = repo.commit(
                1_704_067_200 + i64::from(i) * 60,
                (names[seed / 7 % 4], emails[seed / 91 % 4]),
                &[(b"a.rs", Added, Oid(id))],
            );
        }
        let index = match index_from_scratch(&repo) {
            Ok(i) => i,
            Err(never) => match never {},
        };
        let mailmap = Mailmap::default();
        let found = addresses(&index, &mailmap);
        assert!(found.len() >= 3);
        assert_eq!(found, slowly(&index, &mailmap));
    }
}
