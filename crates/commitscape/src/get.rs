use clap::Args;
use commitscape_metrics::{Analysis, Span};
use commitscape_report::api;
use commitscape_report::lists::{self, Ask};
use commitscape_report::report::Report;
use commitscape_report::sections::{self, Asked, Fresh, Held, Input};
use serde::Serialize;
use serde_json::Value;

use crate::format::{chosen, render, Format};
use crate::{make_report, parse_span, repo_source, Common};

/// Every answer `get` gives, with what it holds and the params it takes beside the list params.
pub const ANSWERS: &[(&str, &str)] = &[
    ("/api/stats", "the repository in numbers"),
    (
        "/api/overview",
        "commits, people, languages and the timeline of a Window",
    ),
    (
        "/api/activity",
        "when the work happens, Commit Kinds and scopes (person=N for one person)",
    ),
    ("/api/people", "everyone with commits in the Window"),
    ("/api/person", "one person (id=N)"),
    ("/api/map", "the map of folders and files (path=folder/)"),
    ("/api/file", "one file (path=src/main.rs)"),
    ("/api/files", "the file table"),
    ("/api/risk", "the Risk map (rank=lines|complexity)"),
    ("/api/risk/person", "the Risk map if one person left (id=N)"),
    (
        "/api/risk/people",
        "what is left with no Active holder if several people left (ids=3,7)",
    ),
    ("/api/risk/trend", "Risk over time, quarter by quarter"),
    (
        "/api/codeowners",
        "the CODEOWNERS file the history suggests",
    ),
    (
        "/api/vitals",
        "Maintainers, Bus Factor, release rhythm and trend",
    ),
    (
        "/api/releases",
        "every tag with its Release range (family, channel, line)",
    ),
    ("/api/release", "one Release (tag=v1.2.0, base, channel)"),
    (
        "/api/release/commits",
        "the commits of one Release (tag=v1.2.0, base, channel)",
    ),
    (
        "/api/released",
        "which release first holds a commit (sha=...)",
    ),
    ("/api/affiliation", "where the people of the history work"),
];

const WINDOWED: &[&str] = &[
    "/api/overview",
    "/api/activity",
    "/api/people",
    "/api/person",
    "/api/map",
    "/api/file",
    "/api/files",
    "/api/risk",
    "/api/risk/person",
    "/api/risk/people",
    "/api/codeowners",
];

#[derive(Args)]
pub struct GetArgs {
    /// The answer, as the Site's API names it, with its params:
    /// `/api/risk?rank=complexity`, `risk/trend` or
    /// `release?tag=v1.2.0`. `list` prints every answer there is.
    answer: String,

    /// Path to the repository, or a GitHub URL or owner/name, which is
    /// cloned into the cache. Defaults to the current directory.
    #[arg(default_value = ".")]
    repo: String,

    /// The Window, for an answer that has one: 30d, 90d, 1y or all. A
    /// `window`, `from` or `to` in the answer's params wins. Defaults to all.
    #[arg(long, value_parser = parse_span)]
    window: Option<Span>,

    /// JSON as the Site gives it (the default), or its values and lists as
    /// a table or Markdown.
    #[arg(long, value_enum, default_value = "json")]
    format: Format,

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
    let mut found = whole(r, path, asked)?;
    lists::cut(path, &mut found, &ask_of(asked), false);
    Some(found)
}

fn listing() -> String {
    let wide = ANSWERS.iter().map(|(p, _)| p.len()).max().unwrap_or(0);
    let mut out = String::from("Answers (each list also takes list, top, offset, sort, prefix, roles, strength, family, channel and line):\n");
    for (path, what) in ANSWERS {
        out.push_str(&format!("  {path:<wide$}  {what}\n"));
    }
    out
}

/// `commitscape get`: prints one answer of a local repository, as the Site gives it.
pub fn run(args: GetArgs) -> anyhow::Result<()> {
    let format = chosen(args.format, args.json);
    let (path, mut asked) = asked_of(&args.answer);
    if path == "/api/list" || path == "/api/" {
        print!("{}", listing());
        return Ok(());
    }
    if path == "/api/deps" || path == "/api/responses" || path == "/api/signals" {
        anyhow::bail!(
            "{path} asks the network: run commitscape deps for the dependencies, or see the Site for issue answers"
        );
    }
    anyhow::ensure!(
        ANSWERS.iter().any(|(p, _)| *p == path),
        "there is no answer {path}.\n{}",
        listing()
    );
    if WINDOWED.contains(&path.as_str())
        && !["window", "from", "to"]
            .iter()
            .any(|k| asked.contains_key(*k))
    {
        if let Some(span) = args.window {
            asked.insert("window".to_string(), span.label().to_string());
        }
    }
    printed(
        &args.repo,
        &path,
        &asked,
        format,
        &args.common,
        !args.no_lines,
        &args.answer,
    )
}

/// Works out one answer of a repository and prints it in a format, under a title naming the repository and what was asked.
pub fn printed(
    repo: &str,
    path: &str,
    asked: &Asked,
    format: Format,
    common: &Common,
    count_lines: bool,
    title: &str,
) -> anyhow::Result<()> {
    let options = common.cache();
    let local = repo_source(repo, false, &options, common.offline)?;
    let (name, report) = make_report(&local, common, Span::All, count_lines, None, false, None)?;
    let found = answer(&report, path, asked).ok_or_else(|| {
        anyhow::anyhow!(
            "{path} has no answer for {asked:?} in {name}: a param names nothing the history holds"
        )
    })?;
    print!("{}", render(&found, format, &format!("{name}: {title}")));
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
