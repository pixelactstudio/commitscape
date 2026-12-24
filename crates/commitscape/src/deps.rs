use std::path::{Path, PathBuf};

use clap::{Args, ValueEnum};
use commitscape_forge::registry::Registries;
use commitscape_forge::GitHubClient;
use commitscape_index::GixRepo;
use commitscape_report::sections::deps::{
    BehindLevel, DepPriority, DepReason, DepStatus, Dependencies, Dependency, DepsGitHub, Severity,
};

use crate::format::{ago, days};
use crate::gather::{dependencies, manifest_files, own_names, GitHubAsked};
use crate::{repo_source, Local};

#[derive(Clone, Copy, ValueEnum)]
enum Format {
    Table,
    Json,
    Markdown,
}

#[derive(Clone, Copy, ValueEnum)]
enum FailOn {
    Act,
    Plan,
}

#[derive(Args)]
pub struct DepsArgs {
    /// Path to the repository, or a GitHub URL or owner/name, which is
    /// cloned into the cache without old file contents. Defaults to the
    /// current directory.
    #[arg(default_value = ".")]
    repo: String,

    /// A table, the whole answer as JSON, or Markdown: a summary line and a
    /// table of the dependencies with their priority and why.
    #[arg(long, value_enum, default_value = "table")]
    format: Format,

    /// The same as --format json.
    #[arg(long, conflicts_with = "format")]
    json: bool,

    /// List only the flagged dependencies: those to act on or plan for.
    #[arg(long)]
    flagged: bool,

    /// Also write the whole answer as JSON to this file (with --flagged,
    /// only the flagged dependencies), whatever --format prints.
    #[arg(long, value_name = "FILE")]
    json_file: Option<PathBuf>,

    /// Exit 1 when any dependency is at this priority or above: `act` (a
    /// known vulnerability, or deprecated or archived at run time) or `plan`.
    #[arg(long, value_enum, value_name = "PRIORITY")]
    fail_on: Option<FailOn>,

    #[command(flatten)]
    common: Local,
}

const DAY: i64 = 86_400;

fn plural(n: usize, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

fn vulns_words(dep: &Dependency) -> String {
    let worst = dep
        .vulns
        .iter()
        .map(|v| v.severity)
        .min()
        .unwrap_or(Severity::Unknown);
    let worst = match worst {
        Severity::Unknown => String::new(),
        s => format!(", the worst {}", s.word()),
    };
    let fixed = dep
        .vulns
        .iter()
        .filter_map(|v| v.fixed.as_deref())
        .max_by(|a, b| commitscape_core::compare_versions(a, b))
        .map(|f| format!("; fixed in {f}"))
        .unwrap_or_default();
    format!(
        "{}{worst}{fixed}",
        plural(
            dep.vulns.len(),
            "known vulnerability",
            "known vulnerabilities"
        )
    )
}

fn behind_words(dep: &Dependency) -> String {
    let latest = dep
        .latest
        .as_deref()
        .map(|l| format!(" (latest {l})"))
        .unwrap_or_default();
    format!(
        "{} behind{latest}",
        plural(dep.behind.majors as usize, "major", "majors")
    )
}

fn reason_words(dep: &Dependency, reason: DepReason, anchor: i64) -> String {
    let of_newest = if dep.sampled {
        " (of its newest 100 commits)"
    } else {
        ""
    };
    match reason {
        DepReason::Vulnerable => vulns_words(dep),
        DepReason::Deprecated => match &dep.deprecation {
            Some(message) => format!("Deprecated: {message}"),
            None => "Deprecated on its registry".into(),
        },
        DepReason::Archived => "Archived on GitHub".into(),
        DepReason::Abandoned => {
            let released = dep
                .latest_at
                .map(|at| format!(", last release {}", ago((anchor - at) / DAY)))
                .unwrap_or_default();
            format!("No commit or release in a year{released}")
        }
        DepReason::MajorsBehind | DepReason::MajorBehind => behind_words(dep),
        DepReason::OnePerson => {
            format!("One person made over 80% of its commits in the last year{of_newest}")
        }
        DepReason::Quiet => "Nobody made 3 commits in the last 90 days".into(),
    }
}

/// Why a dependency has its priority, in a few words: each reason, or for one without any, what is known of it.
pub fn reason(dep: &Dependency, anchor: i64) -> String {
    if !dep.reasons.is_empty() {
        let words: Vec<String> = dep
            .reasons
            .iter()
            .map(|r| reason_words(dep, *r, anchor))
            .collect();
        return words.join("; ");
    }
    let of_newest = if dep.sampled {
        " (of its newest 100 commits)"
    } else {
        ""
    };
    match dep.status {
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
        _ => String::new(),
    }
}

/// How far behind the version in use is, in a few words, such as `2 majors, 400 days` or `current`.
pub fn behind(dep: &Dependency) -> String {
    let b = &dep.behind;
    let how = match b.level {
        BehindLevel::Major => plural(b.majors as usize, "major", "majors"),
        BehindLevel::Minor => plural(b.minors as usize, "minor", "minors"),
        BehindLevel::Patch => plural(b.patches.max(1) as usize, "patch", "patches"),
        BehindLevel::Current => return "current".into(),
        BehindLevel::Ahead => return "ahead".into(),
        BehindLevel::Unknown => return "-".into(),
    };
    match b.days {
        Some(d) if d > 0 => format!("{how}, {}", days(d)),
        _ => how,
    }
}

fn label(priority: DepPriority) -> &'static str {
    priority.word()
}

/// The one-line summary: how many direct dependencies there are, how many are flagged, the count at each priority, the known vulnerabilities, and what was not asked or did not answer.
pub fn summary(deps: &Dependencies) -> String {
    let total = deps.packages.len();
    let at = |p: DepPriority| deps.packages.iter().filter(|d| d.priority == p).count();
    let flagged = at(DepPriority::Act) + at(DepPriority::Plan);
    let unanswered = deps.summary.unanswered as usize;
    let whole =
        unanswered == 0 && deps.osv != DepsGitHub::Failed && deps.github != DepsGitHub::Failed;
    let mut line = if total == 0 {
        "No direct dependencies were found at HEAD.".to_string()
    } else {
        let counts: Vec<String> = DepPriority::EVERY
            .iter()
            .filter(|p| at(**p) > 0)
            .map(|p| format!("{} {}", at(*p), label(*p)))
            .collect();
        let head = if flagged == 0 {
            format!(
                "No dependency {} action among {}",
                if whole { "needs" } else { "is known to need" },
                plural(total, "direct dependency", "direct dependencies")
            )
        } else {
            format!(
                "{} of {} {} flagged",
                flagged,
                plural(total, "direct dependency", "direct dependencies"),
                if flagged == 1 { "is" } else { "are" },
            )
        };
        format!("{head}: {}.", counts.join(", "))
    };
    let vulnerable = deps.packages.iter().filter(|d| !d.vulns.is_empty()).count();
    if vulnerable > 0 {
        line.push_str(&format!(
            " {} {} a known vulnerability.",
            plural(vulnerable, "dependency", "dependencies"),
            if vulnerable == 1 { "has" } else { "have" }
        ));
    }
    match deps.osv {
        DepsGitHub::Read => {}
        DepsGitHub::NotAsked => line.push_str(" OSV was not asked, so no vulnerability is known."),
        DepsGitHub::Failed => line.push_str(" OSV did not answer, so no vulnerability is known."),
    }
    match deps.github {
        DepsGitHub::Read => {}
        DepsGitHub::NotAsked => {
            line.push_str(" GitHub was not asked, so no repository's commits were read.")
        }
        DepsGitHub::Failed => {
            line.push_str(" GitHub did not answer, so no repository's commits were read.")
        }
    }
    if unanswered > 0 {
        line.push_str(&format!(
            " {} got no answer from {} registry or GitHub, so what those would say is missing here.",
            plural(unanswered, "dependency", "dependencies"),
            if unanswered == 1 { "its" } else { "their" }
        ));
    }
    line
}

fn cell(text: &str) -> String {
    text.replace('|', "\\|").replace('\n', " ")
}

fn version(dep: &Dependency) -> String {
    dep.resolved.clone().unwrap_or_else(|| dep.wanted.clone())
}

fn listed(deps: &Dependencies, flagged_only: bool) -> Vec<&Dependency> {
    let mut list: Vec<&Dependency> = deps
        .packages
        .iter()
        .filter(|d| !flagged_only || d.priority.flagged())
        .collect();
    list.sort_by(|a, b| {
        a.priority
            .cmp(&b.priority)
            .then_with(|| b.vulns.len().cmp(&a.vulns.len()))
            .then_with(|| b.behind.majors.cmp(&a.behind.majors))
            .then_with(|| a.ecosystem.cmp(&b.ecosystem))
            .then_with(|| a.name.cmp(&b.name))
    });
    list
}

/// The Markdown the Action posts: the summary line, then a table of the listed dependencies with their priority and why.
pub fn markdown(deps: &Dependencies, anchor: i64, flagged_only: bool) -> String {
    let mut out = vec![
        format!("**Dependency watch.** {}", summary(deps)),
        String::new(),
    ];
    let listed = listed(deps, flagged_only);
    if !listed.is_empty() {
        out.push("| Dependency | Ecosystem | Version | Latest | Behind | Priority | Why |".into());
        out.push("|---|---|---|---|---|---|---|".into());
        for d in listed {
            let name = match &d.repo {
                Some(repo) => format!("[`{}`](https://github.com/{repo})", cell(&d.name)),
                None => format!("`{}`", cell(&d.name)),
            };
            let dev = if d.dev { " (dev)" } else { "" };
            out.push(format!(
                "| {name}{dev} | {} | {} | {} | {} | {} | {} |",
                d.ecosystem,
                cell(&version(d)),
                cell(d.latest.as_deref().unwrap_or("")),
                behind(d),
                label(d.priority),
                cell(&reason(d, anchor)),
            ));
        }
        out.push(String::new());
    }
    out.push(format!(
        "Read from {} at HEAD. Flagged means act (a known vulnerability, or deprecated or archived at run time) or plan (deprecated or archived in development, abandoned at run time, or two or more majors behind at run time).",
        plural(deps.manifests.len(), "manifest", "manifests")
    ));
    let mut s = out.join("\n");
    s.push('\n');
    s
}

/// A plain table for the terminal: one row per dependency, by priority.
pub fn table(deps: &Dependencies, anchor: i64, flagged_only: bool) -> String {
    let header = [
        "PRIORITY",
        "ECOSYSTEM",
        "NAME",
        "VERSION",
        "LATEST",
        "BEHIND",
        "VULNS",
        "LAST COMMIT",
        "BUS",
        "WHY",
    ];
    let mut rows: Vec<Vec<String>> = vec![header.iter().map(|h| h.to_string()).collect()];
    for d in listed(deps, flagged_only) {
        let number = |n: Option<u32>| n.map_or("-".to_string(), |n| n.to_string());
        rows.push(vec![
            d.priority.word().to_string(),
            d.ecosystem.clone(),
            d.name.clone(),
            version(d),
            d.latest.clone().unwrap_or_else(|| "-".into()),
            behind(d),
            d.vulns.len().to_string(),
            d.last_commit
                .map_or("-".to_string(), |at| ago((anchor - at) / DAY)),
            number(d.bus_factor),
            reason(d, anchor),
        ]);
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

/// How many dependencies are at a priority or above it.
pub fn at_or_above(deps: &Dependencies, worst: DepPriority) -> usize {
    deps.packages.iter().filter(|d| d.priority <= worst).count()
}

#[derive(Debug)]
pub struct Failing {
    count: usize,
    word: &'static str,
}

impl std::fmt::Display for Failing {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let are = if self.count == 1 {
            "dependency is"
        } else {
            "dependencies are"
        };
        write!(f, "{} {are} at {} or above", self.count, self.word)
    }
}

impl std::error::Error for Failing {}

/// `commitscape deps`: every direct dependency at HEAD with its registry, OSV and GitHub facts, its status and priority, and what the manifests' history says of it.
pub fn run(args: DepsArgs) -> anyhow::Result<()> {
    let options = args.common.cache();
    let partial = !Path::new(&args.repo).exists();
    let path = repo_source(&args.repo, partial, &options, args.common.offline)?;
    let repo = GixRepo::open(&path)?;
    let anchor = args.common.anchor();
    let files = manifest_files(&repo);
    let changes = crate::manifest_history::changes(
        &repo,
        &own_names(&files),
        args.common.offline,
        &options,
    );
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
        changes,
        registries.as_ref(),
        client.as_ref().map_err(Clone::clone),
        anchor,
        None,
    );
    match &asked {
        GitHubAsked::Read => {}
        GitHubAsked::NotAsked(why) => eprintln!("GitHub was not asked: {why}"),
        GitHubAsked::Failed(why) => eprintln!("GitHub did not answer: {why}"),
    }
    if let Some(why) = &deps.history.why {
        eprintln!("{why}");
    }
    let failing = args.fail_on.map(|f| {
        let worst = match f {
            FailOn::Act => DepPriority::Act,
            FailOn::Plan => DepPriority::Plan,
        };
        (at_or_above(&deps, worst), worst.word())
    });
    if let Some(file) = &args.json_file {
        let mut written = deps.clone();
        if args.flagged {
            written.packages.retain(|d| d.priority.flagged());
        }
        std::fs::write(file, serde_json::to_string_pretty(&written)? + "\n")?;
    }
    let format = if args.json { Format::Json } else { args.format };
    if args.flagged && matches!(format, Format::Json) {
        deps.packages.retain(|d| d.priority.flagged());
    }
    let text = match format {
        Format::Json => {
            let mut s = serde_json::to_string_pretty(&deps)?;
            s.push('\n');
            s
        }
        Format::Markdown => markdown(&deps, anchor, args.flagged),
        Format::Table => table(&deps, anchor, args.flagged),
    };
    print!("{text}");
    match failing {
        Some((count, word)) if count > 0 => Err(Failing { count, word }.into()),
        _ => Ok(()),
    }
}

#[cfg(test)]
#[path = "../tests/unit/deps.rs"]
mod tests;
