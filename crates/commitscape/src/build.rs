use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};

use clap::Args;
use commitscape_core::{CommitFlags, Index, Oid, ParentTable};
use commitscape_index::graph::CommitGraph;
use commitscape_index::mainline::mainline_since;
use commitscape_index::{
    cache_generations, load, parent_table, Freshness, GixRepo, LineStore, Loaded, Mainline,
    RepoSource,
};
use commitscape_metrics::Span;
use commitscape_report::api;
use commitscape_report::export::{self, Manifest, Since};
use commitscape_report::pack::{
    write_again, write_pack, write_pack_2, write_pack_3, write_pack_4, write_pack_5,
    write_pack_after, Pack, Previous, FORMAT,
};
use commitscape_report::report::{summary, Known, Report};
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;
use tracing::field::Empty;

use crate::kept::{self, number_of, Keeping, Kept};
use crate::last::{self, Last, META, PACK, SECTIONS};
use crate::mark::{fingerprint, Mark};
use crate::{
    commit_link, count_lines_kept, events, read_accounts, releases_of, repo_name, with_accounts,
    Common, LineCount, ProgressLine, RunArgs,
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

    /// The pack format to write: 6, or 5, 4, 3 or 2 for an engine service of
    /// an earlier release, which reads no newer one.
    #[arg(long, default_value_t = FORMAT, value_parser = clap::value_parser!(u32).range(2..=6), hide = true)]
    pack_format: u32,

    #[command(flatten)]
    run: RunArgs,

    #[command(flatten)]
    common: Common,
}

struct Read {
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
}

fn read(
    args: &ExportArgs,
    repo: &mut GixRepo,
    given: Option<&HashMap<String, String>>,
) -> anyhow::Result<Read> {
    let options = args.common.cache();
    let mut meter = ProgressLine::new();
    let mut loaded = load(repo, &options, &mut |p| meter.show(p))?;
    meter.clear();
    let truncated = loaded.index.history_truncated;
    let mut graph = (!truncated)
        .then(|| CommitGraph::of_loaded(repo, &options, &mut loaded))
        .transpose()?;
    if matches!(loaded.freshness, Freshness::Built { .. }) {
        *repo = GixRepo::open(&args.repo)?;
        commitscape_map::release_free_memory();
    }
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
        None => mainline_since(repo, &loaded.index, before)?,
    };
    let parents = match graph.as_ref() {
        Some(g) => g.parent_table(),
        None => parent_table(repo, &loaded.index)?,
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
            repo,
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
    let accounts = with_accounts(repo, &options, &mut loaded.index, given)?;
    let tags = repo.tags();
    Ok(Read {
        releases: releases_of(&tags),
        release_commits: tags.into_iter().map(|(n, _, c)| (n, c)).collect(),
        loaded,
        mainline,
        parents,
        lines,
        accounts,
        known,
        moved,
        counted,
        mark,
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

struct Exporting<'a> {
    pack: &'a Pack,
    people: &'a Known,
    release_commits: &'a [(String, Oid)],
    lines: Option<&'a LineCount>,
    known: Option<&'a [bool]>,
    since: Since<'a>,
    mark: &'a Mark,
    kept: bool,
}

fn write_export(e: &Exporting<'_>, args: &ExportArgs, anchor: i64) -> anyhow::Result<Manifest> {
    let span = tracing::info_span!("export", commits = Empty, total = Empty);
    let _entered = span.enter();
    let manifest = export::write(
        &export::Export {
            index: &e.pack.index,
            people: e.people,
            options: args.common.metrics(),
            anchor,
            releases: &e.pack.releases,
            release_commits: e.release_commits,
            lines: e.lines.map(|l| export::Lines {
                settled: &l.settled,
                counted: l.counted,
                left: l.left,
            }),
            mainline: export::Mainline {
                bits: &e.pack.mainline,
                arrival: (&e.pack.arrival).into(),
            },
            known: e.known,
            since: e.since,
            mark: e.mark.to_string(),
            lineage: e.pack.lineage,
            kept: e.kept,
        },
        &args.out,
    )?;
    span.record("commits", manifest.commits);
    span.record("total", manifest.total);
    Ok(manifest)
}

fn built(commits: u64, total: u64, full: bool, out: &Path) -> String {
    let what = if full {
        "everything"
    } else {
        "new since the last export"
    };
    format!(
        "built {commits} of {total} commits ({what}) into {}",
        out.display()
    )
}

/// What a Build was asked for, as one number: everything in its arguments and its accounts that changes what it writes, but the moment its Windows end.
fn asked(args: &ExportArgs, given: u64) -> anyhow::Result<u64> {
    let after = args.after.as_deref().map(std::fs::read).transpose()?;
    Ok(number_of([
        format!("{:?}", args.common.metrics()).into_bytes(),
        format!(
            "{:?} {:?} {:?} {} {} {given}",
            args.lineage, args.since, after, args.no_lines, args.pack_format
        )
        .into_bytes(),
    ]))
}

fn report_of(pack: Pack, repo: &GixRepo, args: &ExportArgs, anchor: i64) -> Report {
    let mut report = Report::from(pack);
    report.name = repo_name(&report.index);
    report.anchor = anchor;
    report.options = args.common.metrics();
    report.lines_counted = !args.no_lines;
    report.avatars = !args.common.offline;
    report.commit_link = commit_link(repo);
    report
}

fn write_sections(report: &Report, out: &Path) -> anyhow::Result<()> {
    let head =
        commitscape_report::sections::head::of(&report.index, &report.mainline, report.anchor);
    std::fs::write(out.join(SECTIONS), serde_json::to_vec(&head)?)?;
    Ok(())
}

#[derive(Deserialize)]
struct LastMeta<'a> {
    #[serde(borrow)]
    people: &'a RawValue,
}

#[derive(Serialize)]
struct Meta<'a> {
    meta: api::Meta,
    stats: api::Stats,
    people: &'a RawValue,
    head: Option<String>,
    lines_counted: bool,
}

/// Writes what the last Build wrote again, when nothing it was made from has changed since and it was asked for the same: the export's files under new names, and beside them only what depends on when the Windows end. None when something changed, or when a commit is newer than either moment.
fn again(
    args: &ExportArgs,
    repo: &GixRepo,
    kept: Kept,
    asked: u64,
    anchor: i64,
) -> anyhow::Result<Option<String>> {
    let Kept {
        pack,
        dir,
        id,
        held,
    } = kept;
    let Some(mut last) = Last::read(&dir, id, asked) else {
        return Ok(None);
    };
    let newest = pack.index.span.newest.unwrap_or(i64::MIN);
    if newest > anchor.min(last.anchor) {
        return Ok(None);
    }
    let count = |of: &Last, name: &str| of.manifest.get(name).and_then(serde_json::Value::as_u64);
    let (commits, total) = (
        count(&last, "commits").unwrap_or(0),
        count(&last, "total").unwrap_or(0),
    );
    let full = last
        .manifest
        .get("full")
        .and_then(serde_json::Value::as_bool)
        .unwrap_or(false);

    let span = tracing::info_span!("export", commits, total);
    let entered = span.enter();
    last.give(&dir, &args.out)?;
    if let Some(said) = last.manifest.get_mut("anchor") {
        *said = anchor.into();
    }
    std::fs::write(
        args.out.join(export::MANIFEST),
        serde_json::to_vec_pretty(&last.manifest)?,
    )?;
    drop(entered);
    drop(span);

    let report = report_of(pack, repo, args, anchor);
    let (sections, (meta, pack)) = rayon::join(
        || write_sections(&report, &args.out),
        || {
            rayon::join(
                || meta_again(&report, &last, &dir, &args.out),
                || pack_again(&dir, &args.out, anchor),
            )
        },
    );
    drop(held);
    sections?;
    meta?;
    pack?;
    Ok(Some(built(commits, total, full, &args.out)))
}

/// Writes the Report's meta with the people of the last Build's, whom the moment the Windows end does not change.
fn meta_again(report: &Report, last: &Last, dir: &Path, out: &Path) -> anyhow::Result<()> {
    let span = tracing::info_span!("meta", people = last.people);
    let _entered = span.enter();
    let before = last.meta(dir)?;
    let before: LastMeta<'_> = serde_json::from_slice(&before)?;
    let (meta, stats) = rayon::join(
        || report.meta(),
        || {
            api::Stats::of(
                &report.index,
                &report.mainline,
                report.anchor,
                report.options,
                &report.releases,
            )
        },
    );
    let meta = Meta {
        meta,
        stats,
        people: before.people,
        head: report.index.head_commit.map(|h| h.to_hex()),
        lines_counted: report.lines_counted,
    };
    std::fs::write(out.join(META), serde_json::to_vec(&meta)?)?;
    Ok(())
}

fn pack_again(dir: &Path, out: &Path, anchor: i64) -> anyhow::Result<()> {
    let span = tracing::info_span!("pack", bytes = Empty);
    let _entered = span.enter();
    let path = out.join(PACK);
    write_again(&last::last_pack(dir), &path, anchor)?;
    span.record("bytes", std::fs::metadata(&path)?.len());
    Ok(())
}

/// Writes the Report's meta, stats and people, and returns how many people there are.
fn write_meta(report: &Report, out: &Path) -> anyhow::Result<usize> {
    let span = tracing::info_span!("meta", people = Empty);
    let _entered = span.enter();
    let meta = summary(report);
    std::fs::write(out.join(META), serde_json::to_vec(&meta)?)?;
    span.record("people", meta.people.len());
    Ok(meta.people.len())
}

fn write_pack_as(pack: &mut Pack, args: &ExportArgs, dir: Option<&Path>) -> anyhow::Result<u64> {
    let path = args.out.join(PACK);
    let mut out = BufWriter::with_capacity(1 << 20, std::fs::File::create(&path)?);
    match args.pack_format {
        2 => write_pack_2(pack, &mut out)?,
        3 => write_pack_3(pack, &mut out)?,
        4 => write_pack_4(pack, &mut out)?,
        5 => write_pack_5(pack, &mut out)?,
        _ => match dir.and_then(|dir| Previous::open(&last::last_pack(dir))) {
            Some(before) => write_pack_after(pack, &before, &mut out)?,
            None => write_pack(pack, &mut out)?,
        },
    }
    out.flush()?;
    drop(out);
    Ok(std::fs::metadata(&path)?.len())
}

/// `commitscape build`: from one reading of the history, writes the export, the Report's meta, stats and people as `meta.json`, the Head Sections as `sections.json`, and the pack as `pack.bin`. A Build with nothing new since the last one of its cache gives that one's files again.
pub fn build(args: ExportArgs) -> anyhow::Result<()> {
    events::record_to(args.run.events.as_deref())?;
    let options = args.common.cache();
    let anchor = args.common.anchor();
    let accounts = args.accounts.as_deref().map(read_accounts).transpose()?;
    let given = kept::given_by(accounts.as_ref());
    let asked = asked(&args, given)?;
    let mut repo = GixRepo::open(&args.repo)?;
    let bulk = args.common.metrics().max_changeset_size;
    last::clear(&args.out)?;
    if args.pack_format == FORMAT {
        let lines = (!args.no_lines).then_some(bulk);
        if let Some(kept) = kept::read(&repo, &options, lines, Some(given)) {
            match again(&args, &repo, kept, asked, anchor) {
                Ok(Some(said)) => {
                    println!("{said}");
                    return Ok(());
                }
                Ok(None) => {}
                Err(e) => {
                    tracing::warn!("the last build's files could not be given again: {e:#}");
                    last::clear(&args.out)?;
                }
            }
        }
    }

    let state = repo.state();
    let Read {
        loaded,
        mainline,
        parents,
        lines,
        accounts,
        known,
        moved,
        counted,
        mark,
        releases,
        release_commits,
    } = read(&args, &mut repo, accounts.as_ref())?;
    let all_counted = lines.as_ref().is_some_and(|l| l.left == 0);
    let keeping = Keeping::of(
        &repo,
        &options,
        &loaded,
        state,
        all_counted.then_some(bulk),
        given,
    );
    let dir = loaded.columns.at.as_ref().map(|(dir, _)| dir.clone());
    if let Some(dir) = &dir {
        last::forget(dir);
    }
    let mut pack = Pack::with_addresses(Report {
        name: repo_name(&loaded.index),
        index: loaded.index,
        anchor,
        span: Span::All,
        options: args.common.metrics(),
        releases,
        lines_counted: lines.is_some(),
        accounts,
        known: None,
        avatars: false,
        commit_link: None,
        emails: false,
        mainline: mainline.bits.into(),
        arrival: mainline.arrival.into(),
        release_commits: release_commits
            .iter()
            .map(|(name, commit)| (name.clone(), commit.to_hex()))
            .collect(),
        parents,
        extra: BTreeMap::new(),
    });
    pack.lineage = loaded.lineage;
    let people = Known {
        logins: pack.logins.clone(),
        colours: pack.colours.clone(),
    };
    let whole = &pack;
    let (manifest, is_kept) = std::thread::scope(|s| {
        let keeping = keeping
            .as_ref()
            .map(|keeping| s.spawn(move || keeping.keep(whole)));
        let manifest = write_export(
            &Exporting {
                pack: whole,
                people: &people,
                release_commits: &release_commits,
                lines: lines.as_ref(),
                known: known.as_deref(),
                since: Since {
                    moved: moved.as_deref(),
                    counted: counted.as_ref(),
                },
                mark: &mark,
                kept: loaded.kept,
            },
            &args,
            anchor,
        );
        let is_kept = keeping.is_some_and(|k| k.join().unwrap_or(false));
        (manifest, is_kept)
    });
    let manifest = manifest?;
    let report = report_of(pack, &repo, &args, anchor);
    let (sections, people) = rayon::join(
        || write_sections(&report, &args.out),
        || write_meta(&report, &args.out),
    );
    sections?;
    let people = people?;

    let span = tracing::info_span!("pack", bytes = Empty);
    let entered = span.enter();
    let mut pack = Pack::with_addresses(report);
    pack.lineage = loaded.lineage;
    pack.lines_complete = manifest.lines;
    pack.lines_mainline = manifest.lines_mainline;
    pack.index.authors.blank_emails();
    span.record("bytes", write_pack_as(&mut pack, &args, dir.as_deref())?);
    drop(entered);
    drop(span);

    if let Some(dir) = dir.filter(|_| args.pack_format == FORMAT) {
        let pack_kept = last::keep_pack(&dir, &args.out);
        if let (Ok(()), Some(keeping), true) = (pack_kept, &keeping, is_kept) {
            Last::keep(
                &dir,
                &args.out,
                (keeping.id, asked),
                anchor,
                people,
                serde_json::to_value(&manifest)?,
            );
        }
    }

    println!(
        "{}",
        built(
            manifest.commits as u64,
            manifest.total as u64,
            manifest.full,
            &args.out
        )
    );
    Ok(())
}
