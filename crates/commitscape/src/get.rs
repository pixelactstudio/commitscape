use clap::Args;
use commitscape_index::GixRepo;
use commitscape_metrics::{Analysis, Span};
use commitscape_report::api;
use commitscape_report::catalog::{self, Kind};
use commitscape_report::lists::{self, Ask, Cutter};
use commitscape_report::report::Report;
use commitscape_report::sections::{
    self, owners_file, releases, Asked, Fresh, Held, Input, ToValue,
};
use serde::Serialize;
use serde_json::Value;

use crate::format::{csv_of, render, Format};
use crate::gather::owners_at_head;
use crate::{make_report, parse_span, repo_source, Common};

const OWNERS_FILE: &str = "/api/codeowners/file";

/// Whether `get` works an answer out from the repository here: every one but those the Site gathers from GitHub or the package registries. The CODEOWNERS file is read from HEAD.
pub fn local(a: &catalog::Answer) -> bool {
    a.kind != Kind::Gathered || a.path == OWNERS_FILE
}

fn site_only(path: &str) -> String {
    match path {
        "/api/deps" => format!(
            "{path} asks the package registries and GitHub: run commitscape deps for the dependencies"
        ),
        "/api/responses" => format!(
            "{path} asks GitHub how quickly issues and pull requests are answered: the Site gathers it when it builds a Report"
        ),
        "/api/digest" => format!(
            "{path} joins the pull requests the Site reads from GitHub: ask the Site for it"
        ),
        _ => format!("{path} is gathered by the Site when it builds a Report"),
    }
}

/// How `get` prints an answer.
#[derive(Clone, Copy, Debug, PartialEq, Eq, clap::ValueEnum)]
pub enum GetFormat {
    Json,
    Table,
    Markdown,
    Csv,
}

#[derive(Args)]
pub struct GetArgs {
    /// The answer, as the Site's API names it, with its params:
    /// `/api/risk?rank=complexity`, `risk/trend` or
    /// `release?tag=v1.2.0`. `list` prints every answer there is, each
    /// marked local or Site only.
    answer: String,

    /// Path to the repository, or a GitHub URL or owner/name, which is
    /// cloned into the cache. Defaults to the current directory.
    #[arg(default_value = ".")]
    repo: String,

    /// The Window, for an answer that has one: 30d, 90d, 1y or all. A
    /// `window`, `from` or `to` in the answer's params wins. Defaults to all.
    #[arg(long, value_parser = parse_span)]
    window: Option<Span>,

    /// JSON as the Site gives it (the default), its values and lists as a
    /// table or Markdown, or one list as CSV, as the Site sends it with
    /// format=csv: the list `list` names, else the answer's first.
    #[arg(long, value_enum, default_value = "json")]
    format: GetFormat,

    /// The same as --format json.
    #[arg(long, conflicts_with = "format")]
    json: bool,

    /// Leave Lines Changed out, so no old file contents are read. Quicker;
    /// the answers then say lines were not counted.
    #[arg(long)]
    no_lines: bool,

    #[command(flatten)]
    common: Common,
}

fn decoded(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while let Some(&b) = bytes.get(i) {
        match b {
            b'+' => out.push(b' '),
            b'%' => {
                let hex = bytes
                    .get(i + 1..i + 3)
                    .and_then(|h| std::str::from_utf8(h).ok())
                    .and_then(|h| u8::from_str_radix(h, 16).ok());
                if let Some(h) = hex {
                    out.push(h);
                    i += 2;
                } else {
                    out.push(b);
                }
            }
            _ => out.push(b),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// An answer's path and params from what a person typed: `/api/risk?rank=complexity`, `api/risk` or `risk`.
pub fn asked_of(text: &str) -> (String, Asked) {
    let (path, query) = text.split_once('?').unwrap_or((text, ""));
    let path = path.trim().trim_matches('/');
    let path = path.strip_prefix("api/").unwrap_or(path);
    let asked: Asked = query
        .split('&')
        .filter(|p| !p.is_empty())
        .map(|p| {
            let (k, v) = p.split_once('=').unwrap_or((p, ""));
            (decoded(k), decoded(v))
        })
        .collect();
    (format!("/api/{path}"), asked)
}

fn whole_number(text: &str) -> Option<usize> {
    let n = text.trim().parse::<f64>().ok()?;
    (n.is_finite() && n >= 0.0).then_some(n.floor() as usize)
}

/// The page of one list the params ask for, as the Site reads them.
pub fn ask_of(asked: &Asked) -> Ask {
    let text = |k: &str| {
        asked
            .get(k)
            .map(|v| v.trim().to_string())
            .filter(|t| !t.is_empty())
    };
    Ask {
        list: text("list"),
        top: text("top")
            .and_then(|t| whole_number(&t))
            .map(|n| n.min(lists::TOP_MAX)),
        offset: text("offset").and_then(|t| whole_number(&t)).unwrap_or(0),
        sort: text("sort").filter(|s| lists::is_sort(s)),
        prefix: text("prefix"),
        roles: text("roles").and_then(|r| lists::roles_of(&r)),
        strengths: text("strength").and_then(|r| lists::strengths_of(&r)),
        facets: ["family", "channel", "line"]
            .into_iter()
            .filter_map(|k| text(k).map(|v| (k.to_string(), v)))
            .collect(),
    }
}

fn value(answer: impl Serialize) -> Option<Value> {
    serde_json::to_value(answer).ok()
}

/// One answer of a local repository's Report, before its lists are cut: the screens of any Window, the stats, the Head Sections and every Section, worked out as the engine works them out from a pack. None where the Site answers 404.
pub fn whole(r: &Report, path: &str, asked: &Asked) -> Option<Value> {
    let input = Input::of_report(r);
    if path == "/api/stats" {
        return value(api::Stats::of(
            &r.index,
            &r.mainline,
            r.anchor,
            r.options,
            &r.releases,
        ));
    }
    if let Some(found) = r.extra.get(&sections::key_of(path, &Asked::new())) {
        return Some(found.clone());
    }
    let screens = [
        "/api/overview",
        "/api/activity",
        "/api/people",
        "/api/person",
        "/api/map",
        "/api/file",
    ];
    if !screens.contains(&path) {
        return sections::answer(&input, &Fresh, path, asked);
    }
    let (label, window) = sections::window_of(r.anchor, asked)?;
    let cx = input.context(&label);
    if path == "/api/activity" {
        if let Some(person) = asked.get("person") {
            let id = person.trim().parse::<u32>().ok()?;
            return value(api::Activity::of_person(
                &r.index,
                &r.mainline,
                window,
                r.options,
                &cx,
                commitscape_core::AuthorId(id),
            ));
        }
    }
    let a = Analysis::on(&r.index, &r.mainline, window, r.options);
    let shared = api::Shared::of(&a);
    match path {
        "/api/overview" => value(api::Overview::of(&a, &cx, &shared)),
        "/api/activity" => value(api::Activity::of(&a, &cx, &shared)),
        "/api/people" => value(api::People::of(&a, &cx, &shared)),
        "/api/person" => {
            let id = asked.get("id")?.trim().parse::<u32>().ok()?;
            value(api::Person::of(
                &a,
                &cx,
                &shared,
                commitscape_core::AuthorId(id),
            )?)
        }
        "/api/map" => {
            let at = asked.get("path").cloned().unwrap_or_default();
            value(api::MapLevel::of(&a, &cx, &shared, &at)?)
        }
        "/api/file" => {
            let at = asked.get("path").filter(|p| !p.is_empty())?;
            value(api::File::of(&a, &cx, &Fresh.coupling(&a), at)?)
        }
        _ => None,
    }
}

/// One answer as the Site gives it: worked out whole, then each list cut to the page the params ask for, with its total.
pub fn answer(r: &Report, path: &str, asked: &Asked) -> Option<Value> {
    let ask = ask_of(asked);
    if path == releases::PATH || path == releases::COMMITS_PATH {
        let page = ToValue(Some(Cutter::new(path, &ask)));
        return sections::answer_in(&page, &Input::of_report(r), &Fresh, path, asked);
    }
    let mut found = whole(r, path, asked)?;
    lists::cut(path, &mut found, &ask, false);
    Some(found)
}

fn listing() -> String {
    let wide = catalog::ANSWERS
        .iter()
        .map(|a| a.path.len())
        .max()
        .unwrap_or(0);
    let mut out = String::from("Answers (each list also takes list, top, offset, sort, prefix, roles, strength, family, channel and line):\n");
    for a in catalog::ANSWERS {
        let place = if local(a) { "local" } else { "Site only" };
        let params: Vec<&str> = a.params.iter().map(|p| p.name).collect();
        let takes = if params.is_empty() {
            String::new()
        } else {
            format!(" ({})", params.join(", "))
        };
        out.push_str(&format!(
            "  {:<wide$}  {place:<9}  {}{takes}\n",
            a.path, a.title
        ));
    }
    out
}

/// `commitscape get`: prints one answer of a local repository, as the Site gives it.
pub fn run(args: GetArgs) -> anyhow::Result<()> {
    let format = if args.json {
        GetFormat::Json
    } else {
        args.format
    };
    let (path, mut asked) = asked_of(&args.answer);
    if path == "/api/list" || path == "/api/" {
        print!("{}", listing());
        return Ok(());
    }
    let entry = catalog::answer_of(&path)
        .ok_or_else(|| anyhow::anyhow!("there is no answer {path}.\n{}", listing()))?;
    anyhow::ensure!(local(entry), "{}", site_only(&path));
    if let Some(missing) = entry
        .params
        .iter()
        .find(|p| p.required && asked.get(p.name).is_none_or(|v| v.trim().is_empty()))
    {
        anyhow::bail!("{} needs {}: {}", entry.title, missing.name, missing.about);
    }
    if entry.window
        && !["window", "from", "to"]
            .iter()
            .any(|k| asked.contains_key(*k))
    {
        if let Some(span) = args.window {
            asked.insert("window".to_string(), span.label().to_string());
        }
    }
    let shown = match format {
        GetFormat::Json => Shown::As(Format::Json),
        GetFormat::Table => Shown::As(Format::Table),
        GetFormat::Markdown => Shown::As(Format::Markdown),
        GetFormat::Csv => Shown::Csv,
    };
    printed_as(
        &args.repo,
        &path,
        &asked,
        shown,
        &args.common,
        (!args.no_lines, false),
        &args.answer,
    )
}

enum Shown {
    As(Format),
    Csv,
}

/// Works out one answer of a repository and prints it in a format, under a title naming the repository and what was asked.
#[allow(clippy::too_many_arguments)]
pub fn printed(
    repo: &str,
    path: &str,
    asked: &Asked,
    format: Format,
    common: &Common,
    count_lines: bool,
    partial: bool,
    title: &str,
) -> anyhow::Result<()> {
    let shown = Shown::As(format);
    printed_as(
        repo,
        path,
        asked,
        shown,
        common,
        (count_lines, partial),
        title,
    )
}

fn printed_as(
    repo: &str,
    path: &str,
    asked: &Asked,
    shown: Shown,
    common: &Common,
    (count_lines, partial): (bool, bool),
    title: &str,
) -> anyhow::Result<()> {
    let options = common.cache();
    let local = repo_source(repo, partial, &options, common.offline)?;
    let mut report = make_report(&local, common, Span::All, count_lines)?;
    let name = report.name.clone();
    let mut asked = asked.clone();
    if sections::HEAD_KEYS.contains(&sections::key_of(path, &Asked::new()).as_str()) {
        report.extra = sections::head::of(&report.index, &report.mainline, report.anchor);
    }
    if path == OWNERS_FILE || path == owners_file::COMPARE_PATH {
        let file = owners_at_head(&GixRepo::open(&local)?);
        if path == OWNERS_FILE {
            report
                .extra
                .insert(owners_file::KEY.to_string(), serde_json::to_value(&file)?);
        } else if let Some(file) = file.filter(|_| !asked.contains_key("owners")) {
            asked.insert("owners".to_string(), file.text);
            asked.insert("owners_path".to_string(), file.path);
        }
    }
    let found = answer(&report, path, &asked).ok_or_else(|| {
        anyhow::anyhow!(
            "{path} has no answer for {asked:?} in {name}: a param names nothing the history holds"
        )
    })?;
    match shown {
        Shown::As(format) => print!("{}", render(&found, format, &format!("{name}: {title}"))),
        Shown::Csv => {
            let list = asked
                .get("list")
                .map(String::as_str)
                .filter(|l| !l.is_empty());
            print!("{}", csv_of(path, &found, list)?);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_are_read_with_or_without_api_and_their_params_decoded() {
        let (path, asked) = asked_of("/api/risk?rank=complexity&prefix=src%2Fa+b");
        assert_eq!(path, "/api/risk");
        assert_eq!(asked.get("rank").map(String::as_str), Some("complexity"));
        assert_eq!(asked.get("prefix").map(String::as_str), Some("src/a b"));
        assert_eq!(asked_of("risk/trend").0, "/api/risk/trend");
        assert_eq!(asked_of("api/releases").0, "/api/releases");
    }

    #[test]
    fn list_params_are_read_as_the_site_reads_them() {
        let asked: Asked = [
            ("top", "5"),
            ("offset", "10"),
            ("roles", "all"),
            ("sort", "-churn"),
        ]
        .iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();
        let ask = ask_of(&asked);
        assert_eq!(ask.top, Some(5));
        assert_eq!(ask.offset, 10);
        assert_eq!(ask.sort.as_deref(), Some("-churn"));
        assert!(ask.roles.is_some_and(|r| r.len() > 1));
        assert_eq!(ask_of(&Asked::new()), Ask::default());
    }
}
