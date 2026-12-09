use std::collections::BTreeMap;

use clap::Args;
use commitscape_metrics::Span;
use commitscape_report::lists::{self, Ask};
use commitscape_report::sections::releases::{
    Channel as RowChannel, ReleaseRow, Releases, Step, LIST_PATH,
};
use commitscape_report::sections::Input;

use crate::format::{chosen, grouped, Format};
use crate::release_notes::Channel;
use crate::{make_report, repo_source, Common};

#[derive(Args)]
pub struct ReleasesArgs {
    /// Path to the repository, or a GitHub URL or owner/name, which is
    /// cloned into the cache. Defaults to the current directory.
    #[arg(default_value = ".")]
    repo: String,

    /// A table, the whole answer as JSON (the tags cut to the page asked,
    /// with their total), or Markdown.
    #[arg(long, value_enum, default_value = "table")]
    format: Format,

    /// The same as --format json.
    #[arg(long, conflicts_with = "format")]
    json: bool,

    /// The tag family to list, by the name before its version
    /// (`eslint-plugin-react-hooks`), or all. Defaults to the main family.
    #[arg(long)]
    family: Option<String>,

    /// The channel to list: stable releases, pre-releases, or all.
    #[arg(long, value_enum, default_value = "stable")]
    channel: Channel,

    /// Only the tags of one release line, such as 19.1.
    #[arg(long)]
    line: Option<String>,

    /// How many tags to list, newest first.
    #[arg(long, default_value_t = 20)]
    top: usize,

    /// Leave Lines Changed out, so no old file contents are read.
    #[arg(long)]
    no_lines: bool,

    /// Given a GitHub project: clone its history without old file
    /// contents. Implies --no-lines.
    #[arg(long)]
    partial: bool,

    #[command(flatten)]
    common: Common,
}

/// The tags `commitscape releases` lists: those of the family, channel and line asked, as the Site's `family`, `channel` and `line` params pick them (the main family and the stable channel by default, `all` for every one).
pub fn picked<'r>(
    r: &'r Releases,
    family: Option<&str>,
    channel: &str,
    line: Option<&str>,
) -> Vec<&'r ReleaseRow> {
    let family = family.map(str::to_string).or_else(|| r.main_family.clone());
    r.tags
        .iter()
        .filter(|t| match family.as_deref() {
            Some("all") => true,
            Some(f) => t.family.as_deref() == Some(f),
            None => true,
        })
        .filter(|t| match channel {
            "all" => true,
            "stable" => t.channel == Some(RowChannel::Stable),
            _ => t.channel == Some(RowChannel::PreRelease),
        })
        .filter(|t| match line {
            Some("all") | None => true,
            Some(l) => t.line.as_deref() == Some(l),
        })
        .collect()
}

fn channel_word(c: Channel) -> &'static str {
    match c {
        Channel::Stable => "stable",
        Channel::PreRelease => "pre-release",
        Channel::All => "all",
    }
}

fn date(t: i64) -> String {
    let (y, m, d) = commitscape_core::civil_from_unix(t);
    format!("{y:04}-{m:02}-{d:02}")
}

fn step_word(s: Option<Step>) -> &'static str {
    match s {
        Some(Step::Major) => "major",
        Some(Step::Minor) => "minor",
        Some(Step::Patch) => "patch",
        None => "-",
    }
}

fn lines_cell(t: &ReleaseRow) -> String {
    match (t.lines_added, t.lines_removed, &t.lines_note) {
        (Some(a), Some(r), _) => format!("+{} -{}", grouped(a), grouped(r)),
        (_, _, Some(_)) => "not counted".to_string(),
        _ => "-".to_string(),
    }
}

fn wait_cell(t: &ReleaseRow) -> String {
    match (t.wait_median_days, t.wait_p90_days) {
        (Some(m), Some(p)) => format!("{m}d / {p}d"),
        _ => "-".to_string(),
    }
}

fn every(n: Option<i64>) -> String {
    match n {
        Some(d) if d <= 1 => "typically a day apart".to_string(),
        Some(d) => format!("typically {d} days apart"),
        None => "too few to have a typical gap".to_string(),
    }
}

/// The summary beside the rows as sentences: release events in the last year and overall, quick patches, events per year by channel and the Unreleased work.
pub fn summary(r: &Releases) -> Vec<String> {
    let s = &r.summary;
    let mut out = vec![
        format!(
            "Release events (stable tags of the main family, tags within {} hours counted once): {} in the last year, {}; {} in all, {}.",
            s.event_hours,
            s.in_year,
            every(s.typical_gap_days),
            s.events,
            every(s.typical_gap_days_all)
        ),
        format!(
            "Patch releases: {}, of which {} came within {} days of the release they patch.",
            s.patches, s.quick_patches, s.quick_days
        ),
    ];
    if !s.years.is_empty() {
        let years: Vec<String> = s
            .years
            .iter()
            .rev()
            .take(5)
            .map(|y| {
                format!(
                    "{} {} stable ({} tags), {} pre-release ({} tags)",
                    y.year, y.stable, y.stable_tags, y.pre_release, y.pre_release_tags
                )
            })
            .collect();
        out.push(format!("Events per year: {}.", years.join("; ")));
    }
    if let Some(u) = &r.unreleased {
        out.push(format!(
            "Unreleased: {} commits by {} people since {}{}.",
            grouped(u64::from(u.commits)),
            u.people,
            u.base.as_deref().unwrap_or("the first commit"),
            u.days_waiting
                .map(|d| format!(", the oldest waiting {d} days"))
                .unwrap_or_default()
        ));
    }
    out
}

const HEADER: [&str; 14] = [
    "TAG",
    "DATE",
    "BASE",
    "STEP",
    "COMMITS",
    "MERGES",
    "PEOPLE",
    "NEW",
    "FILES",
    "LINES",
    "DAYS",
    "WAIT (MEDIAN / P90)",
    "BREAKING",
    "AREAS",
];

fn row_cells(t: &ReleaseRow) -> Vec<String> {
    let areas: Vec<String> = t
        .areas
        .iter()
        .map(|a| {
            let folder = if a.folder.is_empty() {
                "top level"
            } else {
                a.folder.as_str()
            };
            format!("{folder} {}", a.commits)
        })
        .collect();
    vec![
        t.name.clone(),
        date(t.time),
        t.base.clone().unwrap_or_else(|| "-".to_string()),
        step_word(t.step).to_string(),
        grouped(u64::from(t.commits)),
        grouped(u64::from(t.merges)),
        t.people.to_string(),
        t.first_time.to_string(),
        grouped(u64::from(t.files)),
        lines_cell(t),
        t.days_since_base
            .map_or_else(|| "-".to_string(), |d| d.to_string()),
        wait_cell(t),
        format!("{} ({} reverts)", t.breaking, t.reverts),
        if areas.is_empty() {
            t.why_empty.clone().unwrap_or_else(|| "-".to_string())
        } else {
            areas.join(", ")
        },
    ]
}

fn title(rows: usize, shown: usize, family: &str, channel: &str) -> String {
    let mut words = format!("{channel} tags of {family} ({shown} of {rows}, newest first)");
    if let Some(first) = words.get_mut(..1) {
        first.make_ascii_uppercase();
    }
    words
}

/// A plain table for the terminal: the summary, then the rows.
pub fn table(name: &str, r: &Releases, rows: &[&ReleaseRow], heading: &str) -> String {
    let mut out = format!("{name}: Releases\n\n");
    for line in summary(r) {
        out.push_str(&format!("  {line}\n"));
    }
    out.push_str(&format!("\n{heading}\n"));
    if rows.is_empty() {
        out.push_str("  No tag of this family and channel.\n");
        return out;
    }
    let cells: Vec<Vec<String>> = rows.iter().map(|t| row_cells(t)).collect();
    let header: Vec<String> = HEADER.iter().map(|h| h.to_string()).collect();
    let widths: Vec<usize> = (0..HEADER.len())
        .map(|i| {
            cells
                .iter()
                .chain([&header])
                .map(|r| r.get(i).map_or(0, |c| c.chars().count()))
                .max()
                .unwrap_or(0)
        })
        .collect();
    for row in std::iter::once(&header).chain(&cells) {
        let line: Vec<String> = row
            .iter()
            .zip(&widths)
            .map(|(c, w)| format!("{c:<w$}"))
            .collect();
        out.push_str("  ");
        out.push_str(line.join("  ").trim_end());
        out.push('\n');
    }
    out
}

/// Markdown to paste: the summary as a list, then the rows as a table.
pub fn markdown(name: &str, r: &Releases, rows: &[&ReleaseRow], heading: &str) -> String {
    let mut out = vec![format!("## Releases of {name}"), String::new()];
    out.extend(summary(r).into_iter().map(|l| format!("- {l}")));
    out.push(String::new());
    out.push(format!("### {heading}"));
    out.push(String::new());
    if rows.is_empty() {
        out.push("No tag of this family and channel.".to_string());
    } else {
        let header: Vec<String> = HEADER
            .iter()
            .map(|h| {
                let mut w = h.to_lowercase();
                if let Some(first) = w.get_mut(..1) {
                    first.make_ascii_uppercase();
                }
                w
            })
            .collect();
        out.push(format!("| {} |", header.join(" | ")));
        out.push(format!("|{}", "---|".repeat(header.len())));
        for t in rows {
            let cells: Vec<String> = row_cells(t)
                .into_iter()
                .map(|c| c.replace('|', "\\|"))
                .collect();
            out.push(format!("| {} |", cells.join(" | ")));
        }
    }
    let mut s = out.join("\n");
    s.push('\n');
    s
}

/// `commitscape releases`: every release of a family and channel, newest first, with its size, Commit Kinds, waits and biggest areas, and the release rhythm beside them.
pub fn run(args: ReleasesArgs) -> anyhow::Result<()> {
    let options = args.common.cache();
    let path = repo_source(&args.repo, args.partial, &options, args.common.offline)?;
    let count_lines = !(args.no_lines || args.partial);
    let (_, report) = make_report(
        &path,
        &args.common,
        Span::All,
        count_lines,
        None,
        false,
        None,
    )?;
    let input = Input::of_report(&report);
    let found = Releases::of(&input);
    let channel = channel_word(args.channel);
    let rows = picked(
        &found,
        args.family.as_deref(),
        channel,
        args.line.as_deref(),
    );
    let shown: Vec<&ReleaseRow> = rows.iter().take(args.top).copied().collect();
    let family = match args.family.as_deref().or(found.main_family.as_deref()) {
        Some("") => "the main family".to_string(),
        Some("all") => "every family".to_string(),
        Some(f) => f.to_string(),
        None => "no family".to_string(),
    };
    let heading = title(rows.len(), shown.len(), &family, channel);
    let name = std::fs::canonicalize(&path)
        .ok()
        .and_then(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()))
        .filter(|_| std::path::Path::new(&args.repo).exists())
        .unwrap_or_else(|| args.repo.clone());
    let text = match chosen(args.format, args.json) {
        Format::Json => {
            let mut value = serde_json::to_value(&found)?;
            let mut facets = BTreeMap::new();
            if let Some(f) = &args.family {
                facets.insert("family".to_string(), f.clone());
            }
            facets.insert("channel".to_string(), channel.to_string());
            if let Some(l) = &args.line {
                facets.insert("line".to_string(), l.clone());
            }
            let ask = Ask {
                top: Some(args.top),
                facets,
                ..Ask::default()
            };
            lists::cut(LIST_PATH, &mut value, &ask, false);
            let mut s = serde_json::to_string_pretty(&value)?;
            s.push('\n');
            s
        }
        Format::Markdown => markdown(&name, &found, &shown, &heading),
        Format::Table => table(&name, &found, &shown, &heading),
    };
    print!("{text}");
    Ok(())
}
