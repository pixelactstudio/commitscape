use std::collections::BTreeMap;
use std::io::{BufRead, IsTerminal, Write};
use std::path::{Path, PathBuf};

use clap::{ArgGroup, Args};
use commitscape_forge::depfacts::slug;
use commitscape_forge::owners::{self, RepoState};
use commitscape_forge::{GitHubClient, Remote};
use commitscape_index::{default_cache_root, load, GixRepo};
use commitscape_metrics::Span;
use commitscape_report::report::Report;
use commitscape_report::sections::affiliation::Affiliation;
use commitscape_report::sections::org::{self, Org, OrgRow};
use commitscape_report::sections::vitals::{Vitals, VitalsStatus};
use commitscape_report::sections::{Fresh, Input};
use serde_json::{json, Value};

use crate::clone::{self, Clone};
use crate::format::{ago, chosen, fenced, grouped, Format};
use crate::gather::remote_of;
use crate::{commit_link, share, with_accounts, Common, ProgressLine};

pub const LIMIT: usize = 30;

const DAY: i64 = 86_400;

#[derive(Args)]
#[command(group(ArgGroup::new("source").required(true).args(["dir", "repos", "owner"])))]
pub struct OrgArgs {
    /// A folder whose direct subfolders are git repositories: each one is a row.
    #[arg(value_name = "DIR")]
    dir: Option<PathBuf>,

    /// The repositories: a file with one owner/name or GitHub URL a line, or
    /// a list such as owner/a,owner/b. Each is cloned into the cache,
    /// history only.
    #[arg(long, value_name = "FILE|LIST")]
    repos: Option<String>,

    /// An organisation or user on GitHub: lists the repositories it owns that
    /// your GitHub token can see, most recently pushed first, and clones each
    /// into the cache, history only.
    #[arg(long, value_name = "LOGIN")]
    owner: Option<String>,

    /// With --owner: how many repositories to read, the most recently pushed.
    #[arg(long, default_value_t = LIMIT, requires = "owner")]
    limit: usize,

    /// Print the overview as JSON: what --share uploads.
    #[arg(long, conflicts_with = "share")]
    json: bool,

    /// A table (the default), JSON (the same as --json) or the table as
    /// Markdown.
    #[arg(long, value_enum, default_value = "table", conflicts_with = "share")]
    format: Format,

    /// Upload the overview, locked with a key only the printed link holds,
    /// and print the link. Asks first unless --yes.
    #[arg(long)]
    share: bool,

    /// With --share: upload without asking first.
    #[arg(long, requires = "share")]
    yes: bool,

    /// With --share: how long the link works, in hours: 1 to 12.
    #[arg(long, value_name = "HOURS", default_value_t = 4, requires = "share", value_parser = clap::value_parser!(u32).range(1..=12))]
    expires: u32,

    #[command(flatten)]
    common: Common,
}

struct Target {
    name: String,
    local: Option<PathBuf>,
    remote: Option<Remote>,
    state: Option<RepoState>,
}

fn of_remote(remote: Remote, state: Option<RepoState>) -> Target {
    Target {
        name: remote.name.clone(),
        local: None,
        remote: Some(remote),
        state,
    }
}

/// Each direct subfolder of `dir` that is a git repository, by name.
fn in_folder(dir: &Path) -> anyhow::Result<Vec<Target>> {
    let mut found = Vec::new();
    for entry in std::fs::read_dir(dir)? {
        let path = entry?.path();
        if !path.is_dir() {
            continue;
        }
        let Ok(repo) = GixRepo::open(&path) else {
            continue;
        };
        let name = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        found.push(Target {
            name,
            remote: remote_of(&repo),
            local: Some(path),
            state: None,
        });
    }
    found.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(found)
}

/// The repositories `--repos` names: a file's lines, or a comma-separated list.
fn listed(given: &str) -> anyhow::Result<Vec<Target>> {
    let text = if Path::new(given).is_file() {
        std::fs::read_to_string(given)?
    } else {
        given.replace(',', "\n")
    };
    let mut seen = std::collections::BTreeSet::new();
    let mut found = Vec::new();
    for line in text.lines().map(str::trim) {
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let remote =
            clone::remote(line).ok_or_else(|| anyhow::anyhow!("{line} is not a GitHub project"))?;
        if seen.insert(slug(&remote)) {
            found.push(of_remote(remote, None));
        }
    }
    anyhow::ensure!(!found.is_empty(), "--repos names no repository");
    Ok(found)
}

fn owner_of(targets: &[Target], dir: Option<&Path>) -> String {
    if let Some(dir) = dir {
        let full = dir.canonicalize().unwrap_or_else(|_| dir.to_path_buf());
        return full
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| "repositories".to_string());
    }
    let owners: std::collections::BTreeSet<&str> = targets
        .iter()
        .filter_map(|t| t.remote.as_ref().map(|r| r.owner.as_str()))
        .collect();
    match owners.iter().next() {
        Some(one) if owners.len() == 1 => one.to_string(),
        _ => "repositories".to_string(),
    }
}

fn folder_of(t: &Target, common: &Common) -> anyhow::Result<PathBuf> {
    match (&t.local, &t.remote) {
        (Some(path), _) => Ok(path.clone()),
        (None, Some(remote)) => {
            anyhow::ensure!(
                !common.offline,
                "{}/{} is not a folder here, and --offline does not clone it",
                remote.owner,
                remote.name
            );
            let root = common
                .cache()
                .root
                .or_else(default_cache_root)
                .ok_or_else(|| {
                    anyhow::anyhow!("there is no cache directory to clone into; pass --cache-dir")
                })?;
            clone::clone(remote, &root, Clone::Partial)
        }
        (None, None) => anyhow::bail!("{} is neither a folder nor a GitHub project", t.name),
    }
}

type Read = (
    Vitals,
    Vec<commitscape_report::api::PersonCommits>,
    Option<u32>,
);

/// One repository's Vitals, its people of the last 90 days and its Elephant Factor, worked out from its history.
fn read(path: &Path, common: &Common) -> anyhow::Result<Read> {
    let options = common.cache();
    let repo = GixRepo::open(path)?;
    let mut meter = ProgressLine::new();
    let mut loaded = load(&repo, &options, &mut |p| meter.show(p))?;
    meter.clear();
    let accounts = with_accounts(&repo, &options, &mut loaded.index, None)?;
    let mainline = commitscape_index::mainline(&repo, &loaded.index)?;
    let report = Report {
        name: String::new(),
        index: loaded.index,
        anchor: common.anchor(),
        span: Span::Quarter,
        options: common.metrics(),
        releases: repo
            .release_tags()
            .into_iter()
            .map(|(n, t, _)| (n, t))
            .collect(),
        lines_counted: false,
        accounts,
        avatars: false,
        commit_link: commit_link(&repo),
        emails: false,
        mainline: mainline.bits,
        arrival: mainline.arrival,
        release_commits: Vec::new(),
        parents: Default::default(),
        extra: BTreeMap::new(),
    };
    let elephant = Affiliation::of(&report.index, &report.mainline, report.anchor).elephant;
    let input = Input::of_report(&report);
    Ok((Vitals::of(&input), org::people(&input, &Fresh), elephant))
}

fn row(t: &Target, common: &Common) -> OrgRow {
    let mut row = OrgRow {
        name: t.name.clone(),
        remote: t.remote.as_ref().map(|r| format!("{}/{}", r.owner, r.name)),
        private: t.state.as_ref().map(|s| s.private),
        archived: t.state.as_ref().map(|s| s.archived),
        pushed_at: t.state.as_ref().and_then(|s| s.pushed_at),
        built: false,
        vitals: None,
        people: Vec::new(),
        elephant: None,
    };
    match folder_of(t, common).and_then(|path| read(&path, common)) {
        Ok((vitals, people, elephant)) => {
            row.built = true;
            row.vitals = Some(vitals);
            row.people = people;
            row.elephant = elephant;
        }
        Err(e) => eprintln!("{}: not read ({e:#})", t.name),
    }
    row
}

fn with_states(targets: &mut [Target], client: &GitHubClient) {
    let asked: Vec<Remote> = targets
        .iter()
        .filter(|t| t.state.is_none())
        .filter_map(|t| t.remote.clone())
        .collect();
    if asked.is_empty() {
        return;
    }
    match owners::states(client, &asked) {
        Ok(found) => {
            for t in targets.iter_mut() {
                if let (None, Some(remote)) = (&t.state, &t.remote) {
                    t.state = found.get(&slug(remote)).cloned();
                }
            }
        }
        Err(e) => eprintln!("GitHub did not say which are archived or private ({e})"),
    }
}

/// The org bundle a Shared Report holds: `{ kind: "org", org }`.
pub fn bundle(org: &Org) -> Value {
    json!({ "kind": "org", "org": org })
}

/// `commitscape org`: every repository of a folder, a list or a GitHub account, with its Status, Maintainers, Bus Factor and recent commits, as a table, as JSON, or uploaded as a Shared Report.
pub fn run(args: OrgArgs) -> anyhow::Result<()> {
    let offline = args.common.offline;
    let client = if offline {
        None
    } else {
        GitHubClient::from_env()
    };
    let mut targets = match (&args.dir, &args.repos, &args.owner) {
        (Some(dir), _, _) => in_folder(dir)?,
        (_, Some(repos), _) => listed(repos)?,
        (_, _, Some(owner)) => {
            anyhow::ensure!(
                !offline,
                "--owner asks GitHub for the list, and --offline asks GitHub nothing"
            );
            let client = client.as_ref().ok_or_else(|| {
                anyhow::anyhow!(
                    "--owner needs a GitHub token to list {owner}'s repositories: set GITHUB_TOKEN or GH_TOKEN, or sign in with gh"
                )
            })?;
            owners::owned(client, owner, args.limit)?
                .ok_or_else(|| anyhow::anyhow!("GitHub has no account {owner}"))?
                .into_iter()
                .map(|s| of_remote(s.remote.clone(), Some(s)))
                .collect()
        }
        _ => anyhow::bail!("give a folder, --repos or --owner"),
    };
    anyhow::ensure!(!targets.is_empty(), "there is no repository to read here");
    let owner = args
        .owner
        .clone()
        .unwrap_or_else(|| owner_of(&targets, args.dir.as_deref()));
    if args.share && !args.yes {
        let github = asks_github(&targets, client.is_some(), offline);
        eprintln!(
            "{}",
            explain(
                &owner,
                targets.len(),
                &share::site(),
                args.expires,
                github.as_deref()
            )
        );
        anyhow::ensure!(
            std::io::stdin().is_terminal(),
            "nothing uploaded: with no terminal to answer, pass --yes to upload"
        );
        eprint!("Upload it? [Y/n] ");
        let _ = std::io::stderr().flush();
        let mut answer = String::new();
        std::io::stdin().lock().read_line(&mut answer)?;
        if !matches!(
            answer.trim().to_ascii_lowercase().as_str(),
            "" | "y" | "yes"
        ) {
            eprintln!("Nothing was uploaded.");
            return Ok(());
        }
    }
    if let Some(client) = &client {
        with_states(&mut targets, client);
    }
    let org = Org {
        owner,
        read_at: args.common.anchor(),
        rows: targets.iter().map(|t| row(t, &args.common)).collect(),
    };
    let mut out = std::io::stdout().lock();
    let format = chosen(args.format, args.json);
    if format == Format::Json {
        serde_json::to_writer_pretty(&mut out, &bundle(&org))?;
        writeln!(out)?;
        return Ok(());
    }
    if args.share {
        let shared = share::upload(
            &org.owner,
            &bundle(&org).to_string(),
            args.expires,
            &args.common,
        )?;
        writeln!(out, "{}", shared.link)?;
        eprintln!(
            "It works in any browser for {}. Its page has a Delete button, or: commitscape share --delete <link>",
            share::hours_text(args.expires)
        );
        return Ok(());
    }
    let text = table(&org);
    if format == Format::Markdown {
        write!(out, "{}", fenced(&text, &org.owner))?;
    } else {
        write!(out, "{text}")?;
    }
    Ok(())
}

fn asks_github(targets: &[Target], token: bool, offline: bool) -> Option<String> {
    if offline {
        return Some("  GitHub is not asked anything: --offline was given.".to_string());
    }
    if !targets.iter().any(|t| t.remote.is_some()) {
        return None;
    }
    Some(if token {
        "  First it asks GitHub, with your GitHub token, whether each repository is private or archived and when it was last pushed to. --offline skips that.".to_string()
    } else {
        "  GitHub is not asked which repositories are private or archived: there is no GITHUB_TOKEN, GH_TOKEN or gh sign-in.".to_string()
    })
}

fn explain(owner: &str, count: usize, site: &str, hours: u32, github: Option<&str>) -> String {
    let mut lines = vec![
        format!(
            "This uploads an overview of {owner}'s {} to {site}.",
            if count == 1 {
                "repository".to_string()
            } else {
                format!("{count} repositories")
            }
        ),
        "  For each it holds its name, whether it is private or archived, its Status, Maintainers, Bus Factor, releases, 24 months of commits, code age, and the names, GitHub logins and commit counts of its people in the last 90 days. No email addresses, file paths or commit subjects.".to_string(),
        "  It is locked with a key only the link holds, so the Site cannot read it.".to_string(),
        format!("  The link works for {}.", share::hours_text(hours)),
    ];
    lines.extend(github.map(str::to_string));
    lines.join("\n")
}

fn status_word(row: &OrgRow) -> String {
    if row.archived == Some(true) {
        return "Archived".to_string();
    }
    match &row.vitals {
        None => "Not read".to_string(),
        Some(v) => match v.status {
            VitalsStatus::Active => "Active",
            VitalsStatus::Quiet => "Quiet",
            VitalsStatus::Abandoned => "Abandoned",
            VitalsStatus::Archived => "Archived",
        }
        .to_string(),
    }
}

fn days_ago(at: i64, anchor: i64) -> String {
    ago((anchor - at).div_euclid(DAY))
}

fn percent_of(share: f64) -> String {
    format!("{}%", (share * 100.0).round())
}

/// The overview as a table: a row per repository with its Status, Maintainers, Bus Factor, the share of the last year's changes its busiest 20% of code files took, the share of its code whose main owner is gone, commits in the last 90 days and last commit.
fn table(org: &Org) -> String {
    let dash = || "—".to_string();
    let header = [
        "Repository",
        "Status",
        "Maintainers",
        "Bus Factor",
        "Busiest 20%",
        "Owner gone",
        "Commits, 90 days",
        "Last commit",
    ];
    let mut lines: Vec<[String; 8]> = vec![header.map(str::to_string)];
    for row in &org.rows {
        let name = match (&row.remote, row.private) {
            (Some(r), Some(true)) => format!("{r} (private)"),
            (Some(r), _) => r.clone(),
            (None, _) => row.name.clone(),
        };
        let cells = match &row.vitals {
            Some(v) => [
                name,
                status_word(row),
                grouped(v.maintainers.len() as u64),
                v.bus_factor.map_or_else(dash, |b| grouped(u64::from(b))),
                v.concentration
                    .as_ref()
                    .map_or_else(dash, |c| percent_of(c.share)),
                if v.knowledge.lines == 0 {
                    dash()
                } else {
                    percent_of(v.knowledge.gone_share)
                },
                grouped(u64::from(v.trend.commits)),
                v.last_commit
                    .map_or_else(|| "none".to_string(), |at| days_ago(at, v.anchor)),
            ],
            None => [
                name,
                status_word(row),
                dash(),
                dash(),
                dash(),
                dash(),
                dash(),
                row.pushed_at
                    .map_or_else(dash, |at| format!("pushed {}", days_ago(at, org.read_at))),
            ],
        };
        lines.push(cells);
    }
    let widths: Vec<usize> = (0..8)
        .map(|i| {
            lines
                .iter()
                .map(|l| l.get(i).map_or(0, |c| c.chars().count()))
                .max()
                .unwrap_or(0)
        })
        .collect();
    let numeric = [false, false, true, true, true, true, true, false];
    let mut out = String::new();
    for (n, line) in lines.iter().enumerate() {
        let mut text = String::new();
        for (i, cell) in line.iter().enumerate() {
            let width = widths.get(i).copied().unwrap_or(0);
            let fill = " ".repeat(width.saturating_sub(cell.chars().count()));
            if i > 0 {
                text.push_str("  ");
            }
            if numeric.get(i).copied().unwrap_or(false) && n > 0 {
                text.push_str(&fill);
                text.push_str(cell);
            } else {
                text.push_str(cell);
                text.push_str(&fill);
            }
        }
        out.push_str(text.trim_end());
        out.push('\n');
        if n == 0 {
            let total = widths.iter().sum::<usize>() + 2 * widths.len().saturating_sub(1);
            out.push_str(&"─".repeat(total));
            out.push('\n');
        }
    }
    let unread = org.rows.iter().filter(|r| !r.built).count();
    if unread > 0 {
        out.push_str(&format!(
            "\n{} not read: the reason is printed above.\n",
            many(unread)
        ));
    }
    out
}

fn many(n: usize) -> String {
    if n == 1 {
        "1 repository was".to_string()
    } else {
        format!("{n} repositories were")
    }
}

#[cfg(test)]
#[path = "../tests/unit/org.rs"]
mod tests;
