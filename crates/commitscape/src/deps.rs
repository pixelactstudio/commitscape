use std::path::Path;

use clap::{Args, ValueEnum};
use commitscape_forge::registry::Registries;
use commitscape_forge::GitHubClient;
use commitscape_index::GixRepo;
use commitscape_report::sections::deps::{DepStatus, Dependencies, Dependency, DepsGitHub};

use crate::format::ago;
use crate::gather::{dependencies, manifest_files, GitHubAsked};
use crate::{repo_source, Common};

#[derive(Clone, Copy, ValueEnum)]
enum Format {
    Table,
    Json,
    Markdown,
}

#[derive(Args)]
pub struct DepsArgs {
    /// Path to the repository, or a GitHub URL or owner/name, which is
    /// cloned into the cache without old file contents. Defaults to the
    /// current directory.
    #[arg(default_value = ".")]
    repo: String,

    /// A table, the whole answer as JSON, or Markdown: a summary line and a
    /// table of the flagged dependencies with why each is flagged.
    #[arg(long, value_enum, default_value = "table")]
    format: Format,

    /// List only the flagged dependencies: retired, abandoned or kept by one
    /// person.
    #[arg(long)]
    flagged: bool,

    #[command(flatten)]
    common: Common,
}

const DAY: i64 = 86_400;

/// Why a dependency has its status, in a few words.
pub fn reason(dep: &Dependency, anchor: i64) -> String {
    let of_newest = if dep.sampled {
        " (of its newest 100 commits)"
    } else {
        ""
    };
    match dep.status {
        DepStatus::Retired => match (dep.deprecated, dep.archived == Some(true)) {
            (true, true) => "Deprecated on its registry and archived on GitHub".into(),
            (true, false) => "Deprecated on its registry".into(),
            _ => "Archived on GitHub".into(),
        },
        DepStatus::Abandoned => {
            let released = dep
                .latest_at
                .map(|at| format!(", last release {}", ago((anchor - at) / DAY)))
                .unwrap_or_default();
            format!("No commit or release in a year{released}")
        }
        DepStatus::OnePerson => {
            format!("One person made over 80% of its commits in the last year{of_newest}")
        }
        DepStatus::Quiet => "Nobody made 3 commits in the last 90 days".into(),
        DepStatus::Healthy => match dep.maintainers {
            Some(1) => format!("1 Maintainer{of_newest}"),
            Some(n) => format!("{n} Maintainers{of_newest}"),
            None => String::new(),
        },
        DepStatus::Unknown if dep.latest.is_none() && dep.latest_at.is_none() => {
            "Its registry was not read".into()
        }
        DepStatus::Unknown if dep.repo.is_none() => "No GitHub repository found".into(),
        DepStatus::Unknown => "Its repository was not read".into(),
    }
}

fn label(status: DepStatus) -> &'static str {
    match status {
        DepStatus::Retired => "retired",
        DepStatus::Abandoned => "abandoned",
        DepStatus::OnePerson => "one person",
        DepStatus::Quiet => "quiet",
        DepStatus::Healthy => "healthy",
        DepStatus::Unknown => "unknown",
    }
}

const ORDER: [DepStatus; 6] = [
    DepStatus::Retired,
    DepStatus::Abandoned,
    DepStatus::OnePerson,
    DepStatus::Quiet,
    DepStatus::Healthy,
    DepStatus::Unknown,
];

fn plural(n: usize, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

/// The one-line summary: how many direct dependencies there are, how many are flagged and why, and what was not asked.
pub fn summary(deps: &Dependencies) -> String {
    let total = deps.packages.len();
    let counts: Vec<String> = ORDER
        .iter()
        .filter(|s| s.flagged())
        .filter_map(|s| {
            let n = deps.packages.iter().filter(|d| d.status == *s).count();
            (n > 0).then(|| format!("{n} {}", label(*s)))
        })
        .collect();
    let flagged: usize = deps.packages.iter().filter(|d| d.status.flagged()).count();
    let mut line = if total == 0 {
        "No direct dependencies were found at HEAD.".to_string()
    } else if flagged == 0 {
        format!(
            "No dependency is flagged among {}.",
            plural(total, "direct dependency", "direct dependencies")
        )
    } else {
        format!(
            "{} of {} {} flagged: {}.",
            flagged,
            plural(total, "direct dependency", "direct dependencies"),
            if flagged == 1 { "is" } else { "are" },
            counts.join(", ")
        )
    };
    match deps.github {
        DepsGitHub::Read => {}
        DepsGitHub::NotAsked => {
            line.push_str(" GitHub was not asked, so no repository's commits were read.")
        }
        DepsGitHub::Failed => {
            line.push_str(" GitHub did not answer, so no repository's commits were read.")
        }
    }
    line
}

fn cell(text: &str) -> String {
    text.replace('|', "\\|").replace('\n', " ")
}

fn version(dep: &Dependency) -> String {
    dep.resolved.clone().unwrap_or_else(|| dep.wanted.clone())
}

/// The Markdown the Action posts: the summary line, then a table of the listed dependencies with why each has its status.
pub fn markdown(deps: &Dependencies, anchor: i64, flagged_only: bool) -> String {
    let mut out = vec![
        format!("**Dependency watch.** {}", summary(deps)),
        String::new(),
    ];
    let listed: Vec<&Dependency> = ORDER
        .iter()
        .flat_map(|s| deps.packages.iter().filter(move |d| d.status == *s))
        .filter(|d| !flagged_only || d.status.flagged())
        .collect();
    if !listed.is_empty() {
        out.push("| Dependency | Ecosystem | Version | Latest | Status | Why |".into());
        out.push("|---|---|---|---|---|---|".into());
        for d in listed {
            let name = match &d.repo {
                Some(repo) => format!("[`{}`](https://github.com/{repo})", cell(&d.name)),
                None => format!("`{}`", cell(&d.name)),
            };
            out.push(format!(
                "| {name} | {} | {} | {} | {} | {} |",
                d.ecosystem,
                cell(&version(d)),
                cell(d.latest.as_deref().unwrap_or("")),
                label(d.status),
                cell(&reason(d, anchor)),
            ));
        }
        out.push(String::new());
    }
    out.push(format!(
        "Read from {} at HEAD. Flagged means retired, abandoned or kept by one person.",
        plural(deps.manifests.len(), "manifest", "manifests")
    ));
    let mut s = out.join("\n");
    s.push('\n');
    s
}

/// A plain table for the terminal: one row per dependency, grouped by status.
pub fn table(deps: &Dependencies, anchor: i64, flagged_only: bool) -> String {
    let header = [
        "STATUS",
        "ECOSYSTEM",
        "NAME",
        "VERSION",
        "LATEST",
        "LAST COMMIT",
        "MAINT",
        "BUS",
        "WHY",
    ];
    let mut rows: Vec<Vec<String>> = vec![header.iter().map(|h| h.to_string()).collect()];
    for s in ORDER {
        for d in deps.packages.iter().filter(|d| d.status == s) {
            if flagged_only && !d.status.flagged() {
                continue;
            }
            let number = |n: Option<u32>| n.map_or("-".to_string(), |n| n.to_string());
            rows.push(vec![
                d.status.word().to_string(),
                d.ecosystem.clone(),
                d.name.clone(),
                version(d),
                d.latest.clone().unwrap_or_else(|| "-".into()),
                d.last_commit
                    .map_or("-".to_string(), |at| ago((anchor - at) / DAY)),
                number(d.maintainers),
                number(d.bus_factor),
                reason(d, anchor),
            ]);
        }
    }
    let widths: Vec<usize> = (0..header.len())
        .map(|i| {
            rows.iter()
                .map(|r| r.get(i).map_or(0, |c| c.chars().count()))
                .max()
                .unwrap_or(0)
        })
        .collect();
    let mut out = String::new();
    for row in &rows {
        let line: Vec<String> = row
            .iter()
            .zip(&widths)
            .map(|(c, w)| format!("{c:<w$}"))
            .collect();
        out.push_str(line.join("  ").trim_end());
        out.push('\n');
    }
    out.push('\n');
    out.push_str(&summary(deps));
    out.push('\n');
    out
}

/// `commitscape deps`: every direct dependency at HEAD with its registry and GitHub facts and its status.
pub fn run(args: DepsArgs) -> anyhow::Result<()> {
    let options = args.common.cache();
    let partial = !Path::new(&args.repo).exists();
    let path = repo_source(&args.repo, partial, &options, args.common.offline)?;
    let repo = GixRepo::open(&path)?;
    let anchor = args.common.anchor();
    let files = manifest_files(&repo);
    let registries = (!args.common.offline).then(Registries::new);
    let client = if args.common.offline {
        Err("--offline was given".to_string())
    } else {
        GitHubClient::from_env().ok_or_else(|| {
            "there is no GitHub token: set GITHUB_TOKEN or GH_TOKEN, or sign in with gh".to_string()
        })
    };
    let (mut deps, asked) = dependencies(
        &files,
        registries.as_ref(),
        client.as_ref().map_err(Clone::clone),
        anchor,
    );
    match &asked {
        GitHubAsked::Read => {}
        GitHubAsked::NotAsked(why) => eprintln!("GitHub was not asked: {why}"),
        GitHubAsked::Failed(why) => eprintln!("GitHub did not answer: {why}"),
    }
    if args.flagged && matches!(args.format, Format::Json) {
        deps.packages.retain(|d| d.status.flagged());
    }
    let text = match args.format {
        Format::Json => {
            let mut s = serde_json::to_string_pretty(&deps)?;
            s.push('\n');
            s
        }
        Format::Markdown => markdown(&deps, anchor, args.flagged),
        Format::Table => table(&deps, anchor, args.flagged),
    };
    print!("{text}");
    Ok(())
}

#[cfg(test)]
#[path = "../tests/unit/deps.rs"]
mod tests;
