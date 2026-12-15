use std::collections::{HashMap, HashSet};
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};

use clap::Args;
use commitscape_core::{CommitFlags, Index, Oid, ParentTable};
use commitscape_index::graph::CommitGraph;
use commitscape_index::mainline::mainline_since;
use commitscape_index::{
    cache_generations, load, parent_table, GixRepo, LineStore, Loaded, Mainline, RepoSource,
};
use commitscape_metrics::Span;
use commitscape_report::export::{self, Manifest, Since};
use commitscape_report::pack::{
    write_pack, write_pack_2, write_pack_3, write_pack_4, Pack, Reading,
};
use commitscape_report::report::{summary, Report};
use tracing::field::Empty;

use crate::mark::{fingerprint, Mark};
use crate::{
    commit_link, count_lines_kept, events, read_accounts, repo_name, with_accounts, Common,
    LineCount, ProgressLine, RunArgs,
};

#[derive(Args)]
pub struct ExportArgs {
    /// Path to the repository.
    #[arg(default_value = ".")]
    repo: PathBuf,

    /// The folder to write the files into.
    #[arg(long, value_name = "DIR")]
    out: PathBuf,

    /// A JSON object of email addresses to GitHub logins.
    #[arg(long, value_name = "FILE")]
    accounts: Option<PathBuf>,

    /// Leave out the lines each change added and removed.
    #[arg(long)]
    no_lines: bool,

    /// Another repository's line store (its cache's `lines`), such as the
    /// one this is a fork of: a cache with none yet starts as a copy, so the
    /// lines counted there for the commits both share are not counted again.
    #[arg(long, value_name = "FILE", hide = true)]
    lines_from: Option<PathBuf>,

    /// A file of commit ids, one per line: the frontier of the previous
    /// export. Only commits not reachable from them are written.
    #[arg(long, value_name = "FILE", requires = "lineage")]
    after: Option<PathBuf>,

    /// The lineage of the cache the previous export came from. When the
    /// cache has another, everything is written.
    #[arg(long)]
    lineage: Option<u64>,

    /// The mark the export the Site last loaded left in its manifest. While
    /// it holds, only the Mainline that moved and the Lines Changed counted
    /// since are written for the commits the Site has.
    #[arg(long, value_name = "MARK", requires = "after")]
    since: Option<String>,

    /// The pack format to write: 5, or 4, 3 or 2 for an engine service of an
    /// earlier release, which reads no newer one.
    #[arg(long, default_value_t = 5, value_parser = clap::value_parser!(u32).range(2..=5), hide = true)]
    pack_format: u32,

    #[command(flatten)]
    run: RunArgs,

    #[command(flatten)]
    common: Common,
}

struct Read {
    repo: GixRepo,
    loaded: Loaded,
    mainline: Mainline,
    parents: ParentTable,
    lines: Option<LineCount>,
    accounts: HashMap<String, String>,
    known: Option<Vec<bool>>,
    moved: Option<Vec<bool>>,
    counted: Option<HashSet<Oid>>,
    mark: Mark,
    releases: Vec<(String, i64)>,
    release_commits: Vec<(String, Oid)>,
    anchor: i64,
}

fn read(args: &ExportArgs) -> anyhow::Result<Read> {
    let options = args.common.cache();
    let given = args.accounts.as_deref().map(read_accounts).transpose()?;
    let repo = GixRepo::open(&args.repo)?;
    let mut meter = ProgressLine::new();
    let mut loaded = load(&repo, &options, &mut |p| meter.show(p))?;
    meter.clear();
    let truncated = loaded.index.history_truncated;
    let mut graph = (!truncated)
        .then(|| CommitGraph::of(&repo, &options, &loaded.index, loaded.lineage))
        .transpose()?;
    let generation = loaded.columns.at.as_ref().map(|(_, g)| *g);
    let since = args.since.as_deref().and_then(Mark::parse);
    let extends = since
        .and_then(|m| m.generation)
        .is_some_and(|g| cache_generations(&options, &loaded.index.repo).contains(&g));
    let known = match (&args.after, args.lineage) {
        (Some(file), Some(lineage)) if lineage == loaded.lineage && extends => match &graph {
            Some(g) => g.reached_from(&loaded.index, &frontier(file)?),
            None => repo.ancestors(&frontier(file)?)?.map(|reached| {
                loaded
                    .index
                    .commits
                    .iter()
                    .map(|c| reached.contains(&c.id))
                    .collect()
            }),
        },
        _ => None,
    };
    let ignored = repo.blame_ignore_revs()?;
    let skipped = commitscape_metrics::skipped_files(&loaded.index);
    let left_out: Vec<(u32, &[u8])> = loaded
        .index
        .paths
        .iter()
        .filter(|(id, _)| skipped.get(id.idx()).copied().unwrap_or(false))
        .map(|(id, path)| (id.0, path))
        .collect();
    let fingerprint = fingerprint(
        args.common.metrics().max_changeset_size,
        &ignored,
        truncated,
        &left_out,
    );
    let held = since.filter(|m| known.is_some() && m.fingerprint == fingerprint);
    let before = held.and_then(|m| m.head).filter(|_| !truncated);
    let (mainline, moved) = match graph.as_mut() {
        Some(g) => {
            let found = g.mainline_since(&loaded.index, before);
            g.keep(&loaded.index);
            found
        }
        None => mainline_since(&repo, &loaded.index, before)?,
    };
    let parents = match graph.as_ref() {
        Some(g) => g.parent_table(),
        None => parent_table(&repo, &loaded.index)?,
    };
    if let (Some(from), Some(store), false) = (
        args.lines_from.as_deref(),
        LineStore::for_repo(&options, &loaded.index.repo),
        args.no_lines,
    ) {
        let skipped = commitscape_metrics::skipped_files(&loaded.index);
        if store.seed(from, &loaded.index, &skipped) {
            tracing::info!("the line store starts from {}", from.display());
        }
    }
    let lines = if args.no_lines {
        None
    } else {
        Some(count_lines_kept(
            &repo,
            &options,
            &mut loaded,
            args.common.metrics(),
            args.run.budget(),
            Some(mainline.bits.clone()),
        )?)
    };
    let (log, counted) = match LineStore::for_repo(&options, &loaded.index.repo) {
        Some(store) => {
            let (now, after) = store.since(held.and_then(|m| m.lines));
            (Some(now), after.map(|a| a.into_iter().collect()))
        }
        None => (None, None),
    };
    let mark = Mark {
        head: loaded.index.head_commit,
        lines: match (&lines, &known) {
            (Some(_), _) => log,
            (None, Some(_)) => held.and_then(|m| m.lines),
            (None, None) => None,
        },
        fingerprint,
        generation,
    };
    mark_ignored(&mut loaded.index, &ignored);
    let accounts = with_accounts(&repo, &options, &mut loaded.index, given.as_ref())?;
    let tags = repo.tags();
    Ok(Read {
        releases: tags
            .iter()
            .filter(|(n, _, _)| commitscape_core::is_release(n))
            .map(|(n, t, _)| (n.clone(), *t))
            .collect(),
        release_commits: tags.into_iter().map(|(n, _, c)| (n, c)).collect(),
        repo,
        loaded,
        mainline,
        parents,
        lines,
        accounts,
        known,
        moved,
        counted,
        mark,
        anchor: args.common.anchor(),
    })
}

fn frontier(file: &Path) -> anyhow::Result<Vec<Oid>> {
    std::fs::read_to_string(file)?
        .split_whitespace()
        .map(|t| Oid::from_hex(t).ok_or_else(|| anyhow::anyhow!("{t} is not a commit id")))
        .collect()
}

fn mark_ignored(index: &mut Index, ignored: &[Oid]) {
    let ignored: HashSet<Oid> = ignored.iter().copied().collect();
    if ignored.is_empty() {
        return;
    }
    for c in index.commits.iter_mut() {
        if ignored.contains(&c.id) {
            c.flags = c.flags.with(CommitFlags::BLAME_IGNORED);
        }
    }
}

fn write_export(r: &Read, args: &ExportArgs) -> anyhow::Result<Manifest> {
    let span = tracing::info_span!("export", commits = Empty, total = Empty);
    let _entered = span.enter();
    let manifest = export::write(
        &export::Export {
            index: &r.loaded.index,
            accounts: &r.accounts,
            options: args.common.metrics(),
            anchor: r.anchor,
            releases: &r.releases,
            release_commits: &r.release_commits,
            lines: r.lines.as_ref().map(|l| export::Lines {
                settled: &l.settled,
                counted: l.counted,
                left: l.left,
            }),
            mainline: export::Mainline {
                bits: &r.mainline.bits,
                arrival: &r.mainline.arrival,
            },
            known: r.known.as_deref(),
            since: Since {
                moved: r.moved.as_deref(),
                counted: r.counted.as_ref(),
            },
            mark: r.mark.to_string(),
            lineage: r.loaded.lineage,
            kept: r.loaded.kept,
        },
        &args.out,
    )?;
    span.record("commits", manifest.commits);
    span.record("total", manifest.total);
    Ok(manifest)
}

fn said(manifest: &Manifest) -> &'static str {
    if manifest.full {
        "everything"
    } else {
        "new since the last export"
    }
}

/// `commitscape export`: writes the Index as Postgres `COPY` files.
pub fn export(args: ExportArgs) -> anyhow::Result<()> {
    events::record_to(args.run.events.as_deref())?;
    let r = read(&args)?;
    let manifest = write_export(&r, &args)?;
    println!(
        "exported {} of {} commits ({}) to {}",
        manifest.commits,
        manifest.total,
        said(&manifest),
        args.out.display()
    );
    Ok(())
}

/// `commitscape build`: from one reading of the history, writes the export, the Report's meta, stats and people as `meta.json`, the Head Sections as `sections.json`, and the pack as `pack.bin`.
pub fn build(args: ExportArgs) -> anyhow::Result<()> {
    events::record_to(args.run.events.as_deref())?;
    let r = read(&args)?;
    let manifest = write_export(&r, &args)?;
    let Read {
        repo,
        loaded,
        mainline,
        parents,
        lines,
        accounts,
        releases,
        release_commits,
        anchor,
        ..
    } = r;
    let head = commitscape_report::sections::head::of(&loaded.index, &mainline.bits, anchor);
    std::fs::write(args.out.join("sections.json"), serde_json::to_vec(&head)?)?;
    let report = Report {
        name: repo_name(&loaded.index),
        index: loaded.index,
        anchor,
        span: Span::All,
        options: args.common.metrics(),
        releases,
        lines_counted: lines.is_some(),
        accounts,
        avatars: !args.common.offline,
        commit_link: commit_link(&repo),
        emails: false,
        mainline: mainline.bits.clone(),
        arrival: Vec::new(),
        release_commits: Vec::new(),
        parents: ParentTable::default(),
        extra: Default::default(),
    };

    let span = tracing::info_span!("meta", people = Empty);
    let entered = span.enter();
    let meta = summary(&report);
    std::fs::write(args.out.join("meta.json"), serde_json::to_vec(&meta)?)?;
    span.record("people", meta.people.len());
    drop(entered);
    drop(span);

    let span = tracing::info_span!("pack", bytes = Empty);
    let entered = span.enter();
    let mut pack = Pack::of(
        report,
        Reading {
            lineage: loaded.lineage,
            lines_complete: manifest.lines,
            lines_mainline: manifest.lines_mainline,
            mainline: mainline.bits,
            arrival: mainline.arrival,
            release_commits: release_commits
                .into_iter()
                .map(|(name, commit)| (name, commit.to_hex()))
                .collect(),
            parents,
        },
    );
    let path = args.out.join("pack.bin");
    let mut out = BufWriter::with_capacity(1 << 20, std::fs::File::create(&path)?);
    match args.pack_format {
        2 => write_pack_2(&mut pack, &mut out)?,
        3 => write_pack_3(&mut pack, &mut out)?,
        4 => write_pack_4(&mut pack, &mut out)?,
        _ => write_pack(&mut pack, &mut out)?,
    }
    out.flush()?;
    drop(out);
    span.record("bytes", std::fs::metadata(&path)?.len());
    drop(entered);
    drop(span);

    println!(
        "built {} of {} commits ({}) into {}",
        manifest.commits,
        manifest.total,
        said(&manifest),
        args.out.display()
    );
    Ok(())
}
