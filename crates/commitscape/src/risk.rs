use std::borrow::Cow;
use std::collections::HashMap;

use clap::{Args, ValueEnum};
use commitscape_index::{load, GixRepo};
use commitscape_metrics::{Analysis, Span};
use commitscape_report::api;
use commitscape_report::lists::{self, Ask};
use commitscape_report::sections::risk::{
    self, CoupledRow, DepartedFolder, Hotspot, Island, OwnerShare, Rank, Risk, Strength,
};
use commitscape_report::sections::{Fresh, Input};

use crate::format::{chosen, grouped, Format};
use crate::{parse_span, repo_source, with_accounts, Common, ProgressLine};

#[derive(Clone, Copy, ValueEnum)]
enum Ranking {
    Lines,
    Complexity,
}

#[derive(Args)]
pub struct RiskArgs {
    /// Path to the repository, or a GitHub URL or owner/name, which is
    /// cloned into the cache. Defaults to the current directory.
    #[arg(default_value = ".")]
    repo: String,

    /// The Window: 30d, 90d, 1y or all.
    #[arg(long, default_value = "1y", value_parser = parse_span)]
    window: Span,

    /// A table, the whole answer as JSON (each list cut to the page the
    /// Site shows first, with its total), or Markdown.
    #[arg(long, value_enum, default_value = "table")]
    format: Format,

    /// The same as --format json.
    #[arg(long, conflicts_with = "format")]
    json: bool,

    /// Rank Hotspots by Churn times lines, or by Churn times Complexity.
    #[arg(long, value_enum, default_value = "lines")]
    rank: Ranking,

    /// How many rows of each list to print in a table or Markdown, and how
    /// many Hotspots JSON holds.
    #[arg(long, default_value_t = 10)]
    top: usize,

    #[command(flatten)]
    common: Common,
}

struct Lists<'r> {
    hotspots: Vec<&'r Hotspot>,
    pairs: Vec<&'r CoupledRow>,
    departed: &'r [DepartedFolder],
    islands: &'r [Island],
}

fn listed(r: &Risk) -> Lists<'_> {
    Lists {
        hotspots: r.hotspots.iter().filter(|h| h.role == "code").collect(),
        pairs: r
            .coupling
            .iter()
            .filter(|p| p.first_role == "code" || p.second_role == "code")
            .filter(|p| p.strength != Strength::Weak)
            .collect(),
        departed: &r.departed,
        islands: &r.islands,
    }
}

fn percent(share: f64) -> String {
    format!("{}%", (share * 100.0).round())
}

fn window_words(window: &str) -> &'static str {
    match window {
        "30d" => "the last 30 days",
        "90d" => "the last 90 days",
        "1y" => "the last year",
        _ => "the whole history",
    }
}

fn owner_words(o: Option<&OwnerShare>) -> String {
    o.map_or_else(
        || "-".to_string(),
        |o| {
            format!(
                "{} ({}, {})",
                o.person.name,
                percent(o.share),
                o.state.word()
            )
        },
    )
}

fn kind_word(row: &CoupledRow) -> &'static str {
    match row.kind {
        risk::CouplingKind::TestWithSource => "test with source",
        risk::CouplingKind::SameGroup => "one group",
        risk::CouplingKind::Pair => "pair",
    }
}

fn strength_word(s: Strength) -> &'static str {
    match s {
        Strength::Strong => "strong",
        Strength::Moderate => "moderate",
        Strength::Weak => "weak",
    }
}

fn many(n: u64, one: &str, more: &str) -> String {
    if n == 1 {
        format!("1 {one}")
    } else {
        format!("{} {more}", grouped(n))
    }
}

/// The summary of a Risk map as sentences, one per line.
pub fn summary(r: &Risk) -> Vec<String> {
    let s = &r.summary;
    let k = &s.knowledge;
    let mut out = vec![format!(
        "Code: {} and {} at HEAD; {} changed in {}, by {}.",
        many(u64::from(s.code_files), "file", "files"),
        many(s.code_lines, "line", "lines"),
        grouped(u64::from(s.changed_files)),
        window_words(&r.window),
        many(u64::from(s.commits), "commit", "commits"),
    )];
    if s.hotspots > 0 {
        out.push(format!(
            "Hotspots: {} hold {} of the code lines and took {} of the commits ({} of the fixes).",
            many(u64::from(s.hotspots), "code file", "code files"),
            percent(s.hotspot_lines_share),
            percent(s.hotspot_commits_share),
            percent(s.hotspot_fix_share),
        ));
    } else {
        out.push("Hotspots: none in code.".to_string());
    }
    if s.changed_files > 0 {
        let concentration: Vec<String> = s
            .concentration
            .iter()
            .map(|c| format!("{}% of the files took {}", c.busiest, percent(c.share)))
            .collect();
        out.push(format!(
            "Changes: of the changed code files, the busiest {}.",
            concentration.join(", ")
        ));
    }
    if k.lines > 0 {
        out.push(format!(
            "Knowledge: the main owner of the code lines is Active for {}, Quiet for {}, Gone for {}, and nobody for {}.",
            percent(k.active_share),
            percent(k.quiet_share),
            percent(k.gone_share),
            percent(k.nobody_share),
        ));
    }
    out.push(format!(
        "Knowledge Islands: {} holding {}.",
        grouped(u64::from(s.islands)),
        many(s.island_lines, "line", "lines"),
    ));
    out.push(format!(
        "Change Coupling: {}, {} across folders and {} in one folder; {} of files that always change together.",
        many(u64::from(s.coupled_pairs), "pair", "pairs"),
        grouped(u64::from(s.cross_folder_pairs)),
        grouped(u64::from(s.same_folder_pairs)),
        many(u64::from(s.groups), "group", "groups"),
    ));
    out
}

struct Table {
    title: String,
    header: Vec<&'static str>,
    rows: Vec<Vec<String>>,
    empty: &'static str,
}

fn of_total(shown: usize, total: usize) -> String {
    if shown < total {
        format!("top {shown} of {}", grouped(total as u64))
    } else {
        grouped(total as u64)
    }
}

fn tables(r: &Risk, top: usize) -> Vec<Table> {
    let l = listed(r);
    let hotspots: Vec<Vec<String>> = l
        .hotspots
        .iter()
        .take(top)
        .map(|h| {
            vec![
                h.path.clone(),
                grouped(u64::from(h.churn)),
                grouped(u64::from(h.lines)),
                grouped(u64::from(h.complexity)),
                h.authors.to_string(),
                h.fixes.to_string(),
                owner_words(h.owner.as_ref()),
            ]
        })
        .collect();
    let pairs: Vec<Vec<String>> = l
        .pairs
        .iter()
        .take(top)
        .map(|p| {
            vec![
                p.first.clone(),
                p.second.clone(),
                p.together.to_string(),
                format!("{:.2}", p.degree),
                strength_word(p.strength).to_string(),
                kind_word(p).to_string(),
            ]
        })
        .collect();
    let departed: Vec<Vec<String>> = l
        .departed
        .iter()
        .take(top)
        .map(|d| {
            vec![
                d.folder.clone(),
                grouped(d.lines),
                percent(d.departed_share),
                d.owners
                    .iter()
                    .map(|o| owner_words(Some(o)))
                    .collect::<Vec<_>>()
                    .join(", "),
            ]
        })
        .collect();
    let islands: Vec<Vec<String>> = l
        .islands
        .iter()
        .take(top)
        .map(|i| {
            vec![
                i.folder.clone(),
                grouped(i.lines),
                grouped(u64::from(i.commits)),
                owner_words(Some(&i.owner)),
            ]
        })
        .collect();
    let rank = match r.rank {
        Rank::Lines => "Churn times lines",
        Rank::Complexity => "Churn times Complexity",
    };
    vec![
        Table {
            title: format!(
                "Hotspots in code ({}, by {rank})",
                of_total(hotspots.len(), l.hotspots.len())
            ),
            header: vec![
                "FILE",
                "CHURN",
                "LINES",
                "COMPLEXITY",
                "AUTHORS",
                "FIXES",
                "MAIN OWNER",
            ],
            rows: hotspots,
            empty: "No Hotspot in this Window.",
        },
        Table {
            title: format!(
                "Files that change together across folders ({})",
                of_total(pairs.len(), l.pairs.len())
            ),
            header: vec!["FILE", "WITH", "TOGETHER", "DEGREE", "STRENGTH", "KIND"],
            rows: pairs,
            empty: "No strong or moderate pair across folders in this Window.",
        },
        Table {
            title: format!(
                "Code whose owners left, over the whole history ({})",
                of_total(departed.len(), l.departed.len())
            ),
            header: vec!["AREA", "LINES", "GONE", "OWNERS"],
            rows: departed,
            empty: "No area's owners left.",
        },
        Table {
            title: format!(
                "Knowledge Islands ({})",
                of_total(islands.len(), l.islands.len())
            ),
            header: vec!["FOLDER", "LINES", "COMMITS", "HELD BY"],
            rows: islands,
            empty: "No Knowledge Island in this Window.",
        },
    ]
}

/// A plain report for the terminal: the summary, then the top rows of each list.
pub fn table(name: &str, r: &Risk, top: usize) -> String {
    let mut out = format!("{name}: Risk over {}\n\n", window_words(&r.window));
    for line in summary(r) {
        out.push_str(&format!("  {line}\n"));
    }
    for t in tables(r, top) {
        out.push_str(&format!("\n{}\n", t.title));
        if t.rows.is_empty() {
            out.push_str(&format!("  {}\n", t.empty));
            continue;
        }
        let width = |i: usize| {
            t.rows
                .iter()
                .map(|r| r.get(i).map_or(0, |c| c.chars().count()))
                .chain([t.header.get(i).map_or(0, |h| h.len())])
                .max()
                .unwrap_or(0)
        };
        let widths: Vec<usize> = (0..t.header.len()).map(width).collect();
        let header: Vec<String> = t.header.iter().map(|h| h.to_string()).collect();
        for row in std::iter::once(&header).chain(&t.rows) {
            let cells: Vec<String> = row
                .iter()
                .zip(&widths)
                .map(|(c, w)| format!("{c:<w$}"))
                .collect();
            out.push_str("  ");
            out.push_str(cells.join("  ").trim_end());
            out.push('\n');
        }
    }
    out
}

fn cell(text: &str) -> String {
    text.replace('|', "\\|").replace('\n', " ")
}

/// Markdown to paste: the summary as a list, then each list as a table.
pub fn markdown(name: &str, r: &Risk, top: usize) -> String {
    let mut out = vec![
        format!("## Risk map of {name}, {}", window_words(&r.window)),
        String::new(),
    ];
    out.extend(summary(r).into_iter().map(|l| format!("- {l}")));
    for t in tables(r, top) {
        out.push(String::new());
        out.push(format!("### {}", t.title));
        out.push(String::new());
        if t.rows.is_empty() {
            out.push(t.empty.to_string());
            continue;
        }
        let header: Vec<String> = t
            .header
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
        for row in &t.rows {
            let cells: Vec<String> = row.iter().map(|c| cell(c)).collect();
            out.push(format!("| {} |", cells.join(" | ")));
        }
    }
    let mut s = out.join("\n");
    s.push('\n');
    s
}

/// `commitscape risk`: where the code is fragile and who can deal with it, over one Window: the summary, the top Hotspots, files that change together across folders, code whose owners left and Knowledge Islands.
pub fn run(args: RiskArgs) -> anyhow::Result<()> {
    let options = args.common.cache();
    let path = repo_source(&args.repo, false, &options, args.common.offline)?;
    let repo = GixRepo::open(&path)?;
    let mut meter = ProgressLine::new();
    let mut loaded = load(&repo, &options, &mut |p| meter.show(p))?;
    meter.clear();
    let accounts = with_accounts(&repo, &options, &mut loaded.index, None)?;
    let mainline = commitscape_index::mainline(&repo, &loaded.index)?;
    let index = &loaded.index;
    let anchor = args.common.anchor();
    let login_of = api::login_of(&api::logins(index, &accounts));
    let input = Input {
        index,
        anchor,
        options: args.common.metrics(),
        releases: &[],
        release_commits: &[],
        mainline: &mainline.bits,
        arrival: &[],
        parents: commitscape_core::ParentTable::unknown(),
        lines_counted: false,
        commit_link: None,
        colours: Cow::Owned(HashMap::new()),
        login_of: Cow::Owned(login_of),
    };
    let rank = match args.rank {
        Ranking::Lines => Rank::Lines,
        Ranking::Complexity => Rank::Complexity,
    };
    let a = Analysis::on(
        index,
        &mainline.bits,
        args.window.window(anchor),
        input.options,
    );
    let found = Risk::of(&input, &Fresh, &a, args.window.label(), rank);
    let name = std::fs::canonicalize(&path)
        .ok()
        .and_then(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()))
        .filter(|_| std::path::Path::new(&args.repo).exists())
        .unwrap_or_else(|| args.repo.clone());
    let text = match chosen(args.format, args.json) {
        Format::Json => {
            let mut value = serde_json::to_value(&found)?;
            let ask = Ask {
                top: Some(args.top.min(lists::TOP_MAX)),
                ..Ask::default()
            };
            lists::cut(risk::PATH, &mut value, &ask, false);
            let mut s = serde_json::to_string_pretty(&value)?;
            s.push('\n');
            s
        }
        Format::Markdown => markdown(&name, &found, args.top),
        Format::Table => table(&name, &found, args.top),
    };
    print!("{text}");
    Ok(())
}
