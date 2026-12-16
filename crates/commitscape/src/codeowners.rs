use std::path::PathBuf;

use clap::Args;
use commitscape_core::{AuthorId, Index};
use commitscape_index::{load, GixRepo};
use commitscape_metrics::{Analysis, Span};
use commitscape_report::api;
use commitscape_report::presence::Lasts;
use commitscape_report::sections::owners_file::{OwnersCompared, OwnersFile};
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

    /// Write nothing: compare the repository's own CODEOWNERS file with its
    /// history in the Window instead: how many files a rule covers, which
    /// owners it names are no longer Active, and the folders whose most
    /// frequent committers it does not name. With --format json, as JSON.
    #[arg(long, conflicts_with_all = ["out", "check"])]
    compare: bool,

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

fn percent(part: u32, whole: u32) -> String {
    if whole == 0 {
        "0%".to_string()
    } else {
        format!("{}%", (f64::from(part) * 100.0 / f64::from(whole)).round())
    }
}

fn day(time: i64) -> String {
    let (y, m, d) = commitscape_core::civil_from_unix(time);
    format!("{y:04}-{m:02}-{d:02}")
}

/// The comparison of a repository's own CODEOWNERS file with its history in words, one fact a line.
pub fn compared_text(c: &OwnersCompared) -> String {
    let Some(path) = &c.path else {
        return "No CODEOWNERS file in .github/, the root or docs/ at HEAD.\n".to_string();
    };
    let mut out = format!(
        "{path}: {} rules. A rule names an owner for {} of the {} files at HEAD ({}).\n",
        c.rules,
        c.covered,
        c.files,
        percent(c.covered, c.files)
    );
    out.push_str(&format!(
        "It names {} owners: {} no longer Active, {} with no commit in the history, {} teams that cannot be checked.\n",
        c.named, c.not_active, c.unknown, c.teams
    ));
    for o in c.owners.iter().filter(|o| !o.team) {
        let state = match (o.state, o.last_commit) {
            (Some(s), Some(t)) => format!("{}, last commit {}", s.word(), day(t)),
            (Some(s), None) => s.word().to_string(),
            (None, _) => "no commit in the history".to_string(),
        };
        out.push_str(&format!("  {}  {state}, owns {} files\n", o.name, o.files));
    }
    out.push_str(&format!(
        "Folders the commits of {} give owners to: {} checked, {} where the file names none of them{}.\n",
        c.history_from,
        c.folders_checked,
        c.disagree_total,
        if c.folders_teams > 0 {
            format!(", {} owned by a team and not checked", c.folders_teams)
        } else {
            String::new()
        }
    ));
    for d in &c.disagree {
        let file = if d.file_owners.is_empty() {
            "no one".to_string()
        } else {
            d.file_owners.join(" ")
        };
        out.push_str(&format!(
            "  {}  the file: {file}; the history: {}\n",
            d.folder,
            d.history_names.join(" ")
        ));
    }
    out
}

fn compared(
    index: &Index,
    mainline: &[u8],
    accounts: &std::collections::HashMap<String, String>,
    window: Span,
    common: &Common,
    file: Option<&OwnersFile>,
) -> OwnersCompared {
    let anchor = common.anchor();
    let logins = api::login_of(&api::logins(index, accounts));
    let colours = api::colours(index);
    let a = Analysis::on(index, mainline, window.window(anchor), common.metrics());
    let cx = api::Context {
        window: window.label(),
        colours: &colours,
        releases: &[],
        lines_counted: false,
        login_of: &logins,
        emails: false,
    };
    OwnersCompared::with(
        &a,
        &cx,
        &Lasts::of(index, mainline, anchor),
        |w| w.ownership().directories,
        file,
    )
}

/// `commitscape codeowners`: prints a CODEOWNERS file worked out from who made the commits under each folder, writes it with --out, or with --check says whether the one there is up to date.
pub fn run(args: CodeownersArgs) -> anyhow::Result<()> {
    let format = args.json.then_some(Format::Json).or(args.format);
    if let Some(format) = format.filter(|_| !args.compare) {
        let asked =
            sections::Asked::from([("window".to_string(), args.window.label().to_string())]);
        return crate::get::printed(
            &args.repo,
            codeowners::PATH,
            &asked,
            format,
            &args.common,
            false,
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
    if args.compare {
        let file = crate::gather::owners_at_head(&repo);
        let c = compared(
            &loaded.index,
            &mainline.bits,
            &accounts,
            args.window,
            &args.common,
            file.as_ref(),
        );
        match format {
            Some(Format::Json) => println!("{}", serde_json::to_string_pretty(&c)?),
            Some(Format::Markdown) => print!(
                "{}",
                crate::format::fenced(&compared_text(&c), "CODEOWNERS compared with the history")
            ),
            _ => print!("{}", compared_text(&c)),
        }
        return Ok(());
    }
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
