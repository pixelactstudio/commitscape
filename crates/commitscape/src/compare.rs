use std::collections::BTreeMap;
use std::io::{BufRead, IsTerminal, Write};
use std::path::PathBuf;

use clap::Args;
use commitscape_forge::{GitHubClient, Remote};
use commitscape_index::{default_cache_root, load, GixRepo};
use commitscape_metrics::Span;
use commitscape_report::api;
use commitscape_report::report::Report;
use commitscape_report::sections::{affiliation, head, responses, vitals, Input};
use serde_json::{json, Value};

use crate::clone::{self, Clone};
use crate::format::{ago, chosen, fenced, grouped, Format};
use crate::gather::{self, remote_of, GitHubAsked};
use crate::{commit_link, repo_name, share, with_accounts, Common, ProgressLine};

pub const MIN_COMPARED: usize = 2;
pub const MAX_COMPARED: usize = 4;

const WIDTH: usize = 100;

const STATS: &str = "/api/stats?";

const NOT_ASKED: &str = "GitHub was not asked";
const NOT_HELD: &str = "Not in this Report";

#[derive(Args)]
pub struct CompareArgs {
    /// The repositories, 2 to 4: each a path, a GitHub URL or owner/name.
    /// One on GitHub is cloned into the cache, history only.
    #[arg(value_name = "REPO")]
    repos: Vec<String>,

    /// Print each repository's meta and data as JSON: what --share uploads.
    #[arg(long, conflicts_with = "share")]
    json: bool,

    /// A table (the default), JSON (the same as --json) or the table as
    /// Markdown.
    #[arg(long, value_enum, default_value = "table", conflicts_with = "share")]
    format: Format,

    /// Upload the comparison, locked with a key only the printed link holds,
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

/// Compare was given fewer than 2 or more than 4 repositories.
#[derive(Debug)]
pub struct WrongCount(pub usize);

impl std::fmt::Display for WrongCount {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "compare takes {MIN_COMPARED} to {MAX_COMPARED} repositories, and {} {} given",
            self.0,
            if self.0 == 1 { "was" } else { "were" }
        )
    }
}

impl std::error::Error for WrongCount {}

struct Target {
    given: String,
    local: Option<PathBuf>,
    remote: Option<Remote>,
}

/// One repository of a comparison: its meta, its four compared answers, and whether GitHub answered.
pub struct Compared {
    pub meta: api::Meta,
    pub data: BTreeMap<String, Value>,
    pub github: GitHubAsked,
}

fn target(given: &str) -> anyhow::Result<Target> {
    let local = PathBuf::from(given);
    if local.exists() {
        let remote = GixRepo::open(&local).ok().as_ref().and_then(remote_of);
        return Ok(Target {
            given: given.to_string(),
            local: Some(local),
            remote,
        });
    }
    let remote = clone::remote(given)
        .ok_or_else(|| anyhow::anyhow!("{given} is neither a folder here nor a GitHub project"))?;
    Ok(Target {
        given: given.to_string(),
        local: None,
        remote: Some(remote),
    })
}

fn shown(t: &Target) -> String {
    match &t.remote {
        Some(r) => format!("{}/{}", r.owner, r.name),
        None => t.given.clone(),
    }
}

fn compared(
    t: &Target,
    common: &Common,
    client: Option<&GitHubClient>,
) -> anyhow::Result<Compared> {
    let options = common.cache();
    let path = match (&t.local, &t.remote) {
        (Some(path), _) => path.clone(),
        (None, Some(remote)) => {
            anyhow::ensure!(
                !common.offline,
                "{} is not a folder here, and --offline does not clone it",
                t.given
            );
            let root = options
                .root
                .clone()
                .or_else(default_cache_root)
                .ok_or_else(|| {
                    anyhow::anyhow!("there is no cache directory to clone into; pass --cache-dir")
                })?;
            clone::clone(remote, &root, Clone::Partial)?
        }
        (None, None) => anyhow::bail!("{} is neither a folder here nor a GitHub project", t.given),
    };
    let repo = GixRepo::open(&path)?;
    let mut meter = ProgressLine::new();
    let mut loaded = load(&repo, &options, &mut |p| meter.show(p))?;
    meter.clear();
    let accounts = with_accounts(&repo, &options, &mut loaded.index, None)?;
    let anchor = common.anchor();
    let mainline = commitscape_index::mainline(&repo, &loaded.index)?;
    let mut heads = head::of(&loaded.index, &mainline.bits, anchor);
    let name = t
        .remote
        .as_ref()
        .map(|r| format!("{}/{}", r.owner, r.name))
        .unwrap_or_else(|| repo_name(&loaded.index));
    let report = Report {
        name,
        index: loaded.index,
        anchor,
        span: Span::Year,
        options: common.metrics(),
        releases: repo
            .release_tags()
            .into_iter()
            .map(|(n, t, _)| (n, t))
            .collect(),
        lines_counted: false,
        accounts,
        avatars: !common.offline,
        commit_link: commit_link(&repo),
        emails: false,
        mainline: mainline.bits,
        arrival: mainline.arrival,
        release_commits: Vec::new(),
        parents: Default::default(),
        extra: BTreeMap::new(),
    };
    let stats = api::Stats::of(
        &report.index,
        &report.mainline,
        anchor,
        report.options,
        &report.releases,
    );
    let vitals = vitals::Vitals::of(&Input::of_report(&report));
    let (answer, github) = if common.offline {
        (
            Value::Null,
            GitHubAsked::NotAsked("--offline was given".into()),
        )
    } else {
        gather::responses(&repo, t.remote.as_ref(), client)
    };
    let mut data = BTreeMap::new();
    data.insert(STATS.to_string(), serde_json::to_value(stats)?);
    data.insert(format!("{}?", vitals::PATH), serde_json::to_value(vitals)?);
    data.insert(
        affiliation::KEY.to_string(),
        heads.remove(affiliation::KEY).unwrap_or(Value::Null),
    );
    data.insert(responses::KEY.to_string(), answer);
    Ok(Compared {
        meta: report.meta(),
        data,
        github,
    })
}

/// The compare bundle a Shared Report holds: `{ kind: "compare", reports: [{ meta, data }] }`.
pub fn bundle(compared: &[Compared]) -> Value {
    json!({
        "kind": "compare",
        "reports": compared
            .iter()
            .map(|c| json!({ "meta": c.meta, "data": c.data }))
            .collect::<Vec<_>>(),
    })
}

/// `commitscape compare`: 2 to 4 repositories side by side, as a table, as JSON, or uploaded as a Shared Report.
pub fn run(args: CompareArgs) -> anyhow::Result<()> {
    let count = args.repos.len();
    if !(MIN_COMPARED..=MAX_COMPARED).contains(&count) {
        return Err(WrongCount(count).into());
    }
    let targets = args
        .repos
        .iter()
        .map(|r| target(r))
        .collect::<anyhow::Result<Vec<_>>>()?;
    let any_remote = targets.iter().any(|t| t.remote.is_some());
    let client = (!args.common.offline && any_remote)
        .then(GitHubClient::from_env)
        .flatten();
    let asking = std::io::stdin().is_terminal();
    if args.share && !args.yes {
        let names: Vec<String> = targets.iter().map(shown).collect();
        let remotes: Vec<&Remote> = targets.iter().filter_map(|t| t.remote.as_ref()).collect();
        let github = asks_github(&remotes, client.is_some(), args.common.offline);
        eprintln!(
            "{}",
            explain(&names, &share::site(), args.expires, github.as_deref())
        );
        anyhow::ensure!(
            asking,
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
    let mut all = Vec::with_capacity(count);
    for t in &targets {
        let c = compared(t, &args.common, client.as_ref())?;
        if let GitHubAsked::Failed(why) = &c.github {
            eprintln!("{}: GitHub did not answer ({why})", c.meta.name);
        }
        all.push(c);
    }
    if !args.common.offline {
        if let Some(GitHubAsked::NotAsked(why)) = all
            .iter()
            .map(|c| &c.github)
            .find(|g| matches!(g, GitHubAsked::NotAsked(_)))
        {
            eprintln!("Response times are left out where GitHub was not asked: {why}.");
        }
    }
    let value = bundle(&all);
    let mut out = std::io::stdout().lock();
    let format = chosen(args.format, args.json);
    if format == Format::Json {
        serde_json::to_writer_pretty(&mut out, &value)?;
        writeln!(out)?;
        return Ok(());
    }
    if args.share {
        let name = all
            .iter()
            .map(|c| c.meta.name.as_str())
            .collect::<Vec<_>>()
            .join(" vs ");
        let shared = share::upload(&name, &value.to_string(), args.expires, &args.common)?;
        writeln!(out, "{}", shared.link)?;
        eprintln!(
            "It works in any browser for {}. Its page has a Delete button, or: commitscape share --delete <link>",
            share::hours_text(args.expires)
        );
        return Ok(());
    }
    let columns: Vec<(&str, &BTreeMap<String, Value>)> = all
        .iter()
        .map(|c| (c.meta.name.as_str(), &c.data))
        .collect();
    let text = table(&columns, WIDTH);
    if format == Format::Markdown {
        write!(out, "{}", fenced(&text, "Compared"))?;
    } else {
        write!(out, "{text}")?;
    }
    Ok(())
}

fn asks_github(remotes: &[&Remote], token: bool, offline: bool) -> Option<String> {
    if offline {
        return Some("  GitHub is not asked anything: --offline was given.".to_string());
    }
    if remotes.is_empty() {
        return None;
    }
    let names: Vec<String> = remotes
        .iter()
        .map(|r| format!("{}/{}", r.owner, r.name))
        .collect();
    Some(if token {
        format!(
            "  First it asks GitHub, with your GitHub token, whether {} {} archived, its stars, and how quickly its last 100 issues and pull requests were answered. --offline skips that.",
            names.join(", "),
            if names.len() == 1 { "is" } else { "are each" }
        )
    } else {
        "  GitHub is not asked how quickly issues and pull requests are answered: there is no GITHUB_TOKEN, GH_TOKEN or gh sign-in.".to_string()
    })
}

fn explain(names: &[String], site: &str, hours: u32, github: Option<&str>) -> String {
    let mut lines = vec![
        format!("This uploads a comparison of {} to {site}.", names.join(", ")),
        "  For each it holds the stats, Status, Maintainers' names and GitHub logins, Bus Factor, releases, 24 months of commits, code age, the email domains that do the work, response times and stars. No email addresses, file paths or commit subjects.".to_string(),
        "  It is locked with a key only the link holds, so the Site cannot read it.".to_string(),
        format!("  The link works for {}.", share::hours_text(hours)),
    ];
    lines.extend(github.map(str::to_string));
    lines.join("\n")
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Better {
    Higher,
    Lower,
}

#[derive(Debug, Clone, PartialEq)]
enum Cell {
    Note(String),
    Value {
        text: String,
        sub: Option<String>,
        n: Option<f64>,
    },
}

fn value(text: impl Into<String>, sub: Option<String>, n: Option<f64>) -> Cell {
    Cell::Value {
        text: text.into(),
        sub,
        n,
    }
}

struct Row {
    label: &'static str,
    better: Option<Better>,
    cells: Vec<Cell>,
}

type Data<'a> = &'a BTreeMap<String, Value>;

fn held<'a>(data: Data<'a>, key: &str) -> Option<&'a Value> {
    data.get(key).filter(|v| !v.is_null())
}

fn num(v: &Value, path: &[&str]) -> Option<f64> {
    path.iter().try_fold(v, |v, k| v.get(k))?.as_f64()
}

fn text<'a>(v: &'a Value, path: &[&str]) -> Option<&'a str> {
    path.iter().try_fold(v, |v, k| v.get(k))?.as_str()
}

fn many(n: u64, one: &str, more: &str) -> String {
    format!("{} {}", grouped(n), if n == 1 { one } else { more })
}

fn hours(h: f64) -> String {
    if h < 1.0 {
        format!("{} min", (h * 60.0).round().max(1.0))
    } else if h < 48.0 {
        format!("{} h", h.round())
    } else {
        format!("{} days", (h / 24.0).round())
    }
}

fn duration(days: f64) -> String {
    if days < 45.0 {
        let d = days.round().max(0.0);
        format!("{d} {}", if d == 1.0 { "day" } else { "days" })
    } else if days < 365.0 {
        format!("{} months", (days / 30.0).round())
    } else {
        let years = (days / 365.25 * 10.0).round() / 10.0;
        format!("{years} {}", if years == 1.0 { "year" } else { "years" })
    }
}

fn compact(n: u64) -> String {
    for (size, unit) in [(1e9, "B"), (1e6, "M"), (1e3, "k")] {
        let v = n as f64 / size;
        if v >= 1.0 {
            let shown = if v >= 10.0 {
                v.round()
            } else {
                (v * 10.0).round() / 10.0
            };
            return format!("{shown}{unit}");
        }
    }
    grouped(n)
}

fn percent(share: f64) -> String {
    format!("{}%", (share * 100.0).round())
}

fn from_vitals(data: Data<'_>, f: impl Fn(&Value) -> Cell) -> Cell {
    held(data, &format!("{}?", vitals::PATH)).map_or_else(|| Cell::Note(NOT_HELD.into()), f)
}

fn from_responses(data: Data<'_>, f: impl Fn(&Value) -> Cell) -> Cell {
    match data.get(responses::KEY) {
        None => Cell::Note(NOT_HELD.into()),
        Some(Value::Null) => Cell::Note(NOT_ASKED.into()),
        Some(r) => f(r),
    }
}

fn median(r: &Value, h: &[&str], done: &[&str], of: &[&str], verb: &str, none: &str) -> Cell {
    let done = num(r, done).unwrap_or(0.0) as u64;
    let of = num(r, of).unwrap_or(0.0) as u64;
    let counted = format!("{} of {} {verb}", grouped(done), grouped(of));
    match num(r, h) {
        None => value(
            "—",
            Some(if of == 0 { none.to_string() } else { counted }),
            None,
        ),
        Some(h) => value(hours(h), Some(format!("typical, {counted}")), Some(h)),
    }
}

fn status(data: Data<'_>) -> Cell {
    let archived = held(data, responses::KEY)
        .and_then(|r| r.get("archived"))
        .and_then(Value::as_bool)
        == Some(true);
    from_vitals(data, |v| {
        let status = if archived {
            "archived"
        } else {
            text(v, &["status"]).unwrap_or("abandoned")
        };
        let (word, rank) = match status {
            "active" => ("Active", 3.0),
            "quiet" => ("Quiet", 2.0),
            "archived" => ("Archived", 0.0),
            _ => ("No commits in a year", 1.0),
        };
        let sub = match (num(v, &["last_commit"]), num(v, &["anchor"])) {
            (Some(last), Some(anchor)) => {
                format!("last commit {}", ago(((anchor - last) / 86_400.0) as i64))
            }
            _ => "no commits".to_string(),
        };
        value(word, Some(sub), Some(rank))
    })
}

fn stars(data: Data<'_>) -> Cell {
    from_responses(data, |r| {
        let n = num(r, &["stars"]).unwrap_or(0.0);
        value(grouped(n as u64), None, Some(n))
    })
}

fn maintainers(data: Data<'_>) -> Cell {
    from_vitals(data, |v| {
        let list = v
            .get("maintainers")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let names: Vec<&str> = list
            .iter()
            .take(3)
            .filter_map(|m| text(m, &["person", "login"]).or_else(|| text(m, &["person", "name"])))
            .collect();
        let more = list.len().saturating_sub(names.len());
        let sub = if names.is_empty() {
            "nobody in 90 days".to_string()
        } else if more > 0 {
            format!("{} and {more} more", names.join(", "))
        } else {
            names.join(", ")
        };
        value(
            grouped(list.len() as u64),
            Some(sub),
            Some(list.len() as f64),
        )
    })
}

fn bus_factor(data: Data<'_>) -> Cell {
    from_vitals(data, |v| match num(v, &["bus_factor"]) {
        None => value("—", Some("no commits in a year".into()), None),
        Some(b) => value(grouped(b as u64), None, Some(b)),
    })
}

fn releases(data: Data<'_>) -> Cell {
    from_vitals(data, |v| {
        let Some(since) = num(v, &["releases", "since_last_days"]) else {
            return value("No releases", None, Some(0.0));
        };
        let in_year = num(v, &["releases", "in_year"]).unwrap_or(0.0);
        let mut parts = Vec::new();
        if let Some(gap) = num(v, &["releases", "typical_gap_days"]) {
            parts.push(format!("about every {}", duration(gap)));
        }
        parts.push(format!("last {} ago", duration(since)));
        value(
            format!("{} in a year", grouped(in_year as u64)),
            Some(parts.join(" · ")),
            Some(in_year),
        )
    })
}

fn older(data: Data<'_>) -> Cell {
    from_vitals(data, |v| match num(v, &["older_than_year"]) {
        None => value("—", Some("no Source lines".into()), None),
        Some(share) => {
            let lines = num(v, &["code_lines"]).unwrap_or(0.0) as u64;
            let of = if lines >= 10_000 {
                format!("{} lines", compact(lines))
            } else {
                many(lines, "line", "lines")
            };
            value(percent(share), Some(format!("of {of}")), Some(share))
        }
    })
}

fn concentration(data: Data<'_>) -> Cell {
    from_vitals(data, |v| match v.get("concentration") {
        None => Cell::Note(NOT_HELD.into()),
        Some(Value::Null) => value("—", Some("no code changed in a year".into()), None),
        Some(c) => {
            let share = num(c, &["share"]).unwrap_or(0.0);
            let files = num(c, &["files"]).unwrap_or(0.0) as u64;
            let changes = num(c, &["changes"]).unwrap_or(0.0) as u64;
            value(
                percent(share),
                Some(format!(
                    "of {} went to {}",
                    many(changes, "change", "changes"),
                    many(files, "file", "files")
                )),
                Some(share),
            )
        }
    })
}

fn gone(data: Data<'_>) -> Cell {
    from_vitals(data, |v| {
        let Some(k) = v.get("knowledge") else {
            return Cell::Note(NOT_HELD.into());
        };
        if num(k, &["lines"]).unwrap_or(0.0) == 0.0 {
            return value("—", Some("no code lines".into()), None);
        }
        let gone = num(k, &["gone_share"]).unwrap_or(0.0);
        value(
            percent(gone),
            Some(format!(
                "{} quiet · {} Active",
                percent(num(k, &["quiet_share"]).unwrap_or(0.0)),
                percent(num(k, &["active_share"]).unwrap_or(0.0))
            )),
            Some(gone),
        )
    })
}

fn work(data: Data<'_>) -> Cell {
    let Some(a) = held(data, affiliation::KEY) else {
        return Cell::Note(NOT_HELD.into());
    };
    let commits = num(a, &["commits"]).unwrap_or(0.0);
    let top = a
        .get("domains")
        .and_then(Value::as_array)
        .and_then(|d| d.first());
    let top_share = top.and_then(|t| num(t, &["share"]));
    if let Some(lead) = text(a, &["lead"]) {
        let sub =
            top_share.map(|s| format!("{} of {} commits", percent(s), grouped(commits as u64)));
        return value(format!("company-led ({lead})"), sub, None);
    }
    let sub = if commits == 0.0 {
        "no commits in a year".to_string()
    } else if let (Some(domain), Some(share)) = (top.and_then(|t| text(t, &["domain"])), top_share)
    {
        format!("largest: {domain}, {}", percent(share))
    } else {
        format!(
            "{} from personal addresses",
            percent(num(a, &["personal_commits"]).unwrap_or(0.0) / commits)
        )
    };
    value("community", Some(sub), None)
}

fn elephant(data: Data<'_>) -> Cell {
    let Some(a) = held(data, affiliation::KEY).filter(|a| a.get("elephant").is_some()) else {
        return Cell::Note(NOT_HELD.into());
    };
    let left_out = num(a, &["elephant_left_out"]).unwrap_or(0.0);
    match num(a, &["elephant"]) {
        Some(n) => value(
            many(n as u64, "company", "companies"),
            Some(format!("{} left out: personal or none", percent(left_out))),
            Some(n),
        ),
        None => value("—", Some("no company addresses".into()), None),
    }
}

fn months(data: Data<'_>) -> Vec<u64> {
    held(data, &format!("{}?", vitals::PATH))
        .and_then(|v| v.get("months"))
        .and_then(Value::as_array)
        .map(|m| {
            m.iter()
                .map(|m| num(m, &["commits"]).unwrap_or(0.0) as u64)
                .collect()
        })
        .unwrap_or_default()
}

const BLOCKS: [char; 8] = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];

fn spark(months: &[u64], top: u64, width: usize) -> String {
    let per = months.len().div_ceil(width.max(1)).max(1);
    let sums: Vec<u64> = months.chunks(per).map(|c| c.iter().sum()).collect();
    let top = top * per as u64;
    sums.iter()
        .map(|&n| {
            if top == 0 {
                BLOCKS[0]
            } else {
                let at = ((n as f64 / top as f64) * 7.0).round() as usize;
                BLOCKS.get(at).copied().unwrap_or(BLOCKS[7])
            }
        })
        .collect()
}

fn activity(data: Data<'_>) -> Cell {
    from_vitals(data, |_| {
        let m = months(data);
        let n: u64 = m.iter().rev().take(12).sum();
        value(
            many(n, "commit", "commits"),
            Some("in the last 12 months".into()),
            Some(n as f64),
        )
    })
}

fn rows(columns: &[(&str, Data<'_>)]) -> Vec<Row> {
    type Spec = (&'static str, Option<Better>, fn(Data<'_>) -> Cell);
    let specs: [Spec; 14] = [
        ("Status", Some(Better::Higher), status),
        ("Stars", None, stars),
        ("Maintainers", Some(Better::Higher), maintainers),
        ("Bus Factor", Some(Better::Higher), bus_factor),
        ("Release rhythm", Some(Better::Higher), releases),
        ("Issues answered in", Some(Better::Lower), |d| {
            from_responses(d, |r| {
                median(
                    r,
                    &["issues", "typical_hours"],
                    &["issues", "answered"],
                    &["issues", "asked"],
                    "answered",
                    "no issues",
                )
            })
        }),
        ("Pull requests reviewed in", Some(Better::Lower), |d| {
            from_responses(d, |r| {
                median(
                    r,
                    &["pulls", "typical_review_hours"],
                    &["pulls", "reviewed"],
                    &["pulls", "opened"],
                    "reviewed",
                    "no pull requests",
                )
            })
        }),
        ("Pull requests merged in", Some(Better::Lower), |d| {
            from_responses(d, |r| {
                median(
                    r,
                    &["pulls", "typical_merge_hours"],
                    &["pulls", "merged"],
                    &["pulls", "opened"],
                    "merged",
                    "no pull requests",
                )
            })
        }),
        ("Code older than a year", None, older),
        ("Where the changes go", None, concentration),
        ("Code whose owners are gone", Some(Better::Lower), gone),
        ("Who does the work", None, work),
        ("Elephant Factor", Some(Better::Higher), elephant),
        ("Activity", Some(Better::Higher), activity),
    ];
    specs
        .into_iter()
        .map(|(label, better, cell)| Row {
            label,
            better,
            cells: columns.iter().map(|(_, d)| cell(d)).collect(),
        })
        .collect()
}

fn strongest(cells: &[Cell], better: Option<Better>) -> Vec<usize> {
    let Some(better) = better else {
        return Vec::new();
    };
    let known: Vec<(usize, f64)> = cells
        .iter()
        .enumerate()
        .filter_map(|(i, c)| match c {
            Cell::Value { n: Some(n), .. } => Some((i, *n)),
            _ => None,
        })
        .collect();
    if known.len() < 2 {
        return Vec::new();
    }
    let pick = |a: f64, b: f64| match better {
        Better::Higher => a.max(b),
        Better::Lower => a.min(b),
    };
    let Some(best) = known.iter().map(|k| k.1).reduce(pick) else {
        return Vec::new();
    };
    if known.iter().all(|k| k.1 == best) {
        return Vec::new();
    }
    known.iter().filter(|k| k.1 == best).map(|k| k.0).collect()
}

fn width_of(s: &str) -> usize {
    s.chars().count()
}

fn wrap(s: &str, width: usize) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    let mut line = String::new();
    for word in s.split(' ') {
        let mut word = word.to_string();
        while width_of(&word) > width {
            if !line.is_empty() {
                lines.push(std::mem::take(&mut line));
            }
            let head: String = word.chars().take(width).collect();
            word = word.chars().skip(width).collect();
            lines.push(head);
        }
        if line.is_empty() {
            line = word;
        } else if width_of(&line) + 1 + width_of(&word) <= width {
            line.push(' ');
            line.push_str(&word);
        } else {
            lines.push(std::mem::replace(&mut line, word));
        }
    }
    if !line.is_empty() || lines.is_empty() {
        lines.push(line);
    }
    lines
}

fn pad(s: &str, width: usize) -> String {
    let fill = width.saturating_sub(width_of(s));
    format!("{s}{}", " ".repeat(fill))
}

/// The comparison as a table for a terminal of `width` columns: a row per compared value, a column per repository, the strongest of each row marked with `*`.
fn table(columns: &[(&str, Data<'_>)], width: usize) -> String {
    let rows = rows(columns);
    let label_w = rows.iter().map(|r| width_of(r.label)).max().unwrap_or(0);
    let gap = 2;
    let room = width.saturating_sub(label_w + gap) / columns.len().max(1);
    let cell_lines = |c: &Cell, star: bool| -> Vec<String> {
        match c {
            Cell::Note(words) => vec![words.clone()],
            Cell::Value { text, sub, .. } => {
                let mut out = vec![if star {
                    format!("{text} *")
                } else {
                    text.clone()
                }];
                out.extend(sub.clone());
                out
            }
        }
    };
    let longest = rows
        .iter()
        .flat_map(|r| r.cells.iter().flat_map(|c| cell_lines(c, true)))
        .chain(columns.iter().map(|(name, _)| name.to_string()))
        .map(|s| width_of(&s))
        .max()
        .unwrap_or(0);
    let col_w = longest.min(room.saturating_sub(gap)).max(12);
    let line_of = |label: &str, cells: &[Vec<String>], at: usize| -> String {
        let mut s = pad(label, label_w);
        for c in cells {
            s.push_str(&" ".repeat(gap));
            s.push_str(&pad(c.get(at).map_or("", String::as_str), col_w));
        }
        s.trim_end().to_string()
    };
    let block = |label: &str, cells: Vec<Vec<String>>| -> Vec<String> {
        let wrapped: Vec<Vec<String>> = cells
            .iter()
            .map(|lines| lines.iter().flat_map(|l| wrap(l, col_w)).collect())
            .collect();
        let tall = wrapped.iter().map(Vec::len).max().unwrap_or(1).max(1);
        (0..tall)
            .map(|at| line_of(if at == 0 { label } else { "" }, &wrapped, at))
            .collect()
    };
    let mut out: Vec<String> = Vec::new();
    out.extend(block(
        "",
        columns.iter().map(|(n, _)| vec![n.to_string()]).collect(),
    ));
    out.push(format!(
        "{}{}",
        "─".repeat(label_w),
        format!("{}{}", " ".repeat(gap), "─".repeat(col_w)).repeat(columns.len())
    ));
    let top = columns
        .iter()
        .flat_map(|(_, d)| months(d))
        .max()
        .unwrap_or(0);
    for row in &rows {
        let best = strongest(&row.cells, row.better);
        let mut cells: Vec<Vec<String>> = row
            .cells
            .iter()
            .enumerate()
            .map(|(i, c)| cell_lines(c, best.contains(&i)))
            .collect();
        if row.label == "Activity" {
            for (cell, (_, d)) in cells.iter_mut().zip(columns) {
                let m = months(d);
                if !m.is_empty() {
                    cell.push(spark(&m, top, col_w));
                }
            }
        }
        out.extend(block(row.label, cells));
        out.push(String::new());
    }
    out.push(
        "* the strongest in its row. Stars, code age and who does the work are not ranked.".into(),
    );
    let mut s = out.join("\n");
    s.push('\n');
    s
}

#[cfg(test)]
#[path = "../tests/unit/compare.rs"]
mod tests;
