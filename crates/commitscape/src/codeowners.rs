use std::path::PathBuf;

use clap::Args;
use commitscape_core::{AuthorId, Index};
use commitscape_index::{load, GixRepo};
use commitscape_metrics::{Analysis, Span};
use commitscape_report::api;
use commitscape_report::presence::Lasts;
use commitscape_report::sections::{self, codeowners};

use crate::format::Format;
use crate::{parse_span, repo_source, with_accounts, Common, ProgressLine};

#[derive(Args)]
pub struct CodeownersArgs {
    /// Path to the repository, or a GitHub URL or owner/name, which is
    /// cloned into the cache. Defaults to the current directory.
    #[arg(default_value = ".")]
    repo: String,

    /// The Window whose commits choose the owners: 30d, 90d, 1y or all. When
    /// no folder has 10 commits in it, the whole history chooses them.
    #[arg(long, default_value = "1y", value_parser = parse_span)]
    window: Span,

    /// Write the file here instead of printing it, for example
    /// .github/CODEOWNERS.
    #[arg(long, value_name = "FILE")]
    out: Option<PathBuf>,

    /// Write nothing: exit 1 when the file at --out (or the repository's
    /// .github/CODEOWNERS) differs from what this would write, and 0 when it
    /// matches.
    #[arg(long)]
    check: bool,

    /// Print the answer the file is made from instead of the file: who owns
    /// each folder and why, as a table, JSON or Markdown.
    #[arg(long, value_enum, conflicts_with_all = ["out", "check"])]
    format: Option<Format>,

    /// The same as --format json.
    #[arg(long, conflicts_with_all = ["format", "out", "check"])]
    json: bool,

    #[command(flatten)]
    common: Common,
}

/// A CODEOWNERS file for an Index: each person by their GitHub login, else by their email address, from the whole history when the Window has too few commits.
fn written(
    index: &Index,
    mainline: &[u8],
    accounts: &std::collections::HashMap<String, String>,
    window: Span,
    common: &Common,
) -> String {
    let anchor = common.anchor();
    let login_of = api::login_of(&api::logins(index, accounts));
    let a = Analysis::on(index, mainline, window.window(anchor), common.metrics());
    let name = |id: AuthorId| {
        login_of.get(&id).map(|l| format!("@{l}")).or_else(|| {
            index
                .authors
                .get(id)
                .map(|a| a.email.trim().to_string())
                .filter(|e| e.contains('@'))
        })
    };
    let (rules, basis) = codeowners::chosen(
        &a,
        window.label(),
        |w| w.ownership().directories,
        &Lasts::of(index, mainline, anchor),
        name,
    );
    codeowners::text(&basis, true, &rules)
}

/// `commitscape codeowners`: prints a CODEOWNERS file worked out from who made the commits under each folder, writes it with --out, or with --check says whether the one there is up to date.
pub fn run(args: CodeownersArgs) -> anyhow::Result<()> {
    if let Some(format) = args.json.then_some(Format::Json).or(args.format) {
        let asked =
            sections::Asked::from([("window".to_string(), args.window.label().to_string())]);
        return crate::get::printed(
            &args.repo,
            codeowners::PATH,
            &asked,
            format,
            &args.common,
            false,
            "CODEOWNERS",
        );
    }
    let options = args.common.cache();
    let path = repo_source(&args.repo, false, &options, args.common.offline)?;
    let repo = GixRepo::open(&path)?;
    let mut meter = ProgressLine::new();
    let mut loaded = load(&repo, &options, &mut |p| meter.show(p))?;
    meter.clear();
    let accounts = with_accounts(&repo, &options, &mut loaded.index, None)?;
    let mainline = commitscape_index::mainline(&repo, &loaded.index)?;
    let text = written(
        &loaded.index,
        &mainline.bits,
        &accounts,
        args.window,
        &args.common,
    );
    if args.check {
        let at = args
            .out
            .unwrap_or_else(|| path.join(".github").join("CODEOWNERS"));
        let there = std::fs::read_to_string(&at).unwrap_or_default();
        anyhow::ensure!(
            there == text,
            "{} is not what commitscape codeowners writes now: run commitscape codeowners {} --window {} --out {}",
            at.display(),
            args.repo,
            args.window.label(),
            at.display()
        );
        println!("{} is up to date", at.display());
        return Ok(());
    }
    match args.out {
        Some(out) => {
            if let Some(dir) = out.parent().filter(|d| !d.as_os_str().is_empty()) {
                std::fs::create_dir_all(dir)?;
            }
            std::fs::write(&out, &text)?;
            println!("wrote {}", out.display());
        }
        None => print!("{text}"),
    }
    Ok(())
}
