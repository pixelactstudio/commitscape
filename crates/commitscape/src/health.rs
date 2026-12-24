use std::io::Write;
use std::path::Path;

use clap::Args;
use commitscape_forge::{GitHub, Remote};
use commitscape_index::{default_cache_root, load, GixRepo, RepoSource};
use commitscape_metrics::{Analysis, Health, Window};

use crate::clone::{clone, remote, Clone};
use crate::format::{ago, chosen, days, grouped, Format};
use crate::{Common, ProgressLine};

#[derive(Args)]
pub struct HealthArgs {
    /// Path to the repository, or a GitHub URL or owner/name, which is
    /// cloned into the cache without old file contents. Defaults to the
    /// current directory.
    #[arg(default_value = ".")]
    repo: String,

    /// A few lines for reading (the default), the whole answer as JSON, or
    /// the same lines as Markdown.
    #[arg(long, value_enum, default_value = "table")]
    format: Format,

    /// The same as --format json.
    #[arg(long, conflicts_with = "format")]
    json: bool,

    #[command(flatten)]
    common: Common,
}

/// `commitscape health`: whether a project is alive and who it rests on, from a local repository or a GitHub project.
pub fn run(args: HealthArgs) -> anyhow::Result<()> {
    let options = args.common.cache();
    let local = Path::new(&args.repo);
    let (dir, remote) = if local.exists() {
        let found = GixRepo::open(local)?
            .remote_url()
            .and_then(|u| Remote::parse(&u));
        (local.to_path_buf(), found)
    } else {
        let remote = remote(&args.repo).ok_or_else(|| {
            anyhow::anyhow!(
                "{} is neither a folder here nor a GitHub project: give a path, a URL or owner/name",
                args.repo
            )
        })?;
        anyhow::ensure!(
            !args.common.offline,
            "{} is not a folder here, and --offline does not clone it",
            args.repo
        );
        let root = options
            .root
            .clone()
            .or_else(default_cache_root)
            .ok_or_else(|| {
                anyhow::anyhow!("there is no cache directory to clone into; pass --cache-dir")
            })?;
        (clone(&remote, &root, Clone::Partial)?, Some(remote))
    };
    let repo = GixRepo::open(&dir)?;
    let mut meter = ProgressLine::new();
    let loaded = load(&repo, &options, &mut |p| meter.show(p))?;
    meter.clear();

    let github = match &remote {
        _ if args.common.offline => Err("--offline was given".to_string()),
        None => Err("the repository has no GitHub remote".to_string()),
        Some(remote) => GitHub::fetch(remote).map_err(|e| e.to_string()),
    };
    let issues: Option<Vec<(i64, Option<i64>)>> = github.as_ref().ok().map(|g| {
        g.recent_issues
            .iter()
            .map(|i| (i.created, i.first_answer))
            .collect()
    });
    let anchor = args.common.anchor();
    let mainline = commitscape_index::mainline(&repo, &loaded.index)?;
    let analysis = Analysis::on(
        &loaded.index,
        &mainline.bits,
        Window::all(anchor),
        args.common.metrics(),
    );
    let health = analysis.health(
        &commitscape_report::sections::releases::rhythm_tags(&repo.version_tags()),
        issues.as_deref(),
    );
    let affiliation = commitscape_report::sections::affiliation::Affiliation::of(
        &loaded.index,
        &mainline.bits,
        anchor,
    );
    let elephant = (affiliation.elephant, affiliation.elephant_left_out);

    let mut out = std::io::stdout().lock();
    let format = chosen(args.format, args.json);
    let archived = github.as_ref().is_ok_and(|g| g.archived);
    if format == Format::Json {
        let mut value = crate::with_names(serde_json::to_value(&health)?, &loaded.index.authors);
        if let Some(o) = value.as_object_mut() {
            o.insert("elephant".into(), serde_json::json!(elephant.0));
            o.insert("elephant_left_out".into(), serde_json::json!(elephant.1));
            o.insert("archived".into(), archived.into());
        }
        serde_json::to_writer_pretty(&mut out, &value)?;
        writeln!(out)?;
        return Ok(());
    }
    let name = |id| {
        loaded
            .index
            .authors
            .get(id)
            .map(|a| a.name.to_string())
            .unwrap_or_default()
    };
    let why = github.as_ref().err().map(String::as_str);
    let title = remote.as_ref().map_or_else(
        || crate::repo_name(&loaded.index),
        |r| format!("{}/{}", r.owner, r.name),
    );
    let text = words(&title, &health, elephant, archived, why, &name);
    if format == Format::Markdown {
        write!(out, "{}", markdown(&text))?;
    } else {
        write!(out, "{text}")?;
    }
    Ok(())
}

fn many(n: u32, one: &str, more: &str) -> String {
    if n == 1 {
        format!("1 {one}")
    } else {
        format!("{} {more}", grouped(u64::from(n)))
    }
}

fn words(
    title: &str,
    h: &Health,
    elephant: (Option<u32>, f64),
    archived: bool,
    github_why: Option<&str>,
    name: &dyn Fn(commitscape_core::AuthorId) -> String,
) -> String {
    let t = &h.trend;
    let alive = if archived {
        "archived on GitHub".to_string()
    } else if t.people == 0 {
        let who = if t.commits == 0 { "" } else { " by a person" };
        format!("quiet: no commits{who} in the last 90 days")
    } else {
        "alive".to_string()
    };
    let depends = match h.bus_factor {
        Some(1) => "and it depends on one person",
        Some(_) => "and it does not depend on one person",
        None => "with no commits in the last year to say who it depends on",
    };
    let mut s = format!("{title}: {alive}, {depends}.\n\n");

    let maintainers = if h.maintainers.is_empty() {
        "nobody made 3 or more commits in the last 90 days".to_string()
    } else {
        let names: Vec<String> = h
            .maintainers
            .iter()
            .take(5)
            .map(|m| format!("{} ({})", name(m.author), grouped(u64::from(m.commits))))
            .collect();
        let more = h.maintainers.len().saturating_sub(5);
        format!(
            "{} with 3 or more commits in the last 90 days: {}{}",
            many(h.maintainers.len() as u32, "person", "people"),
            names.join(", "),
            if more > 0 {
                format!(" and {more} more")
            } else {
                String::new()
            }
        )
    };
    s.push_str(&format!("  Maintainers: {maintainers}\n"));
    s.push_str(&match h.bus_factor {
        Some(b) => format!(
            "  Bus factor:  {b}, the fewest people who made over 80% of the last year's commits\n"
        ),
        None => "  Bus factor:  not known, with no commits in the last year\n".to_string(),
    });
    s.push_str(&match elephant {
        (Some(n), left_out) => format!(
            "  Elephant:    {}, the fewest that made half the last year's commits from company addresses; {}% of commits left out, from personal addresses or none\n",
            many(n, "company", "companies"),
            (left_out * 100.0).round()
        ),
        (None, _) => "  Elephant:    not known, with no commits from company addresses in the last year\n".to_string(),
    });
    let r = &h.releases;
    let releases = match (r.in_year, r.typical_gap_days, r.since_last_days) {
        (_, _, None) => "no version tags".to_string(),
        (0, _, Some(last)) => format!("none in the last year; the last {}", ago(last)),
        (n, Some(gap), Some(last)) => format!(
            "{} in the last year, typically {} apart; the last {}",
            many(n, "release", "releases"),
            days(gap),
            ago(last)
        ),
        (n, None, Some(last)) => format!(
            "{} in the last year, {}",
            many(n, "release", "releases"),
            ago(last)
        ),
    };
    s.push_str(&format!("  Releases:    {releases}\n"));
    s.push_str(&match &h.answers {
        None => format!(
            "  Issues:      not known: {}\n",
            github_why.unwrap_or("GitHub was not asked")
        ),
        Some(a) if a.asked == 0 => "  Issues:      none opened lately\n".to_string(),
        Some(a) => {
            let typical = a.typical_hours.map_or(String::new(), |h| {
                if h < 48.0 {
                    format!(", typically within {} hours", h.round().max(1.0))
                } else {
                    format!(", typically within {} days", (h / 24.0).round())
                }
            });
            format!(
                "  Issues:      {} of the last {} got a first answer from someone else{typical}\n",
                grouped(u64::from(a.answered)),
                many(a.asked, "issue", "issues")
            )
        }
    });
    let way = |now: u32, before: u32| {
        let (n, b) = (f64::from(now), f64::from(before));
        if n > b * 1.2 {
            "up from"
        } else if n < b * 0.8 {
            "down from"
        } else {
            "about the same as"
        }
    };
    s.push_str(&format!(
        "  Trend:       {} in the last 90 days, {} {} in the 90 before; {}, {} {}\n",
        many(t.commits, "commit", "commits"),
        way(t.commits, t.commits_before),
        grouped(u64::from(t.commits_before)),
        many(t.people, "person", "people"),
        way(t.people, t.people_before),
        grouped(u64::from(t.people_before))
    ));
    s
}

/// The health lines as Markdown: the sentence as a heading, each line a bullet with its name in bold.
fn markdown(text: &str) -> String {
    let mut out = String::new();
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        match line.split_once(':') {
            Some((name, rest)) if !out.is_empty() => {
                out.push_str(&format!("- **{name}:** {}\n", rest.trim()));
            }
            _ => out.push_str(&format!("## {line}\n\n")),
        }
    }
    out
}
