use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Arc;

use commitscape_core::{AuthorId, Index};
use commitscape_metrics::{Analysis, Coupling, Options, Span, Window};
use rayon::prelude::*;
use serde::Serialize;
use serde_json::Value;

use crate::api;
use crate::pack::Pack;
use crate::report::Report;
use crate::screens::key;

pub mod affiliation;
pub mod codeowners;
pub mod deps;
pub mod head;
pub mod org;
pub mod releases;
pub mod responses;
pub mod risk;
#[cfg(test)]
mod scripted;
pub mod vitals;

pub type Asked = BTreeMap<String, String>;

pub const ACTIVE_DAYS: i64 = 180;

pub const WINDOWED: &[&str] = &[risk::PATH, codeowners::PATH];

pub const UNWINDOWED: &[&str] = &[vitals::PATH, releases::LIST_PATH, releases::PATH];

pub const HEAD_KEYS: &[&str] = &[affiliation::KEY];

pub const GATHERED_KEYS: &[&str] = &[responses::KEY, deps::KEY];

pub struct Input<'a> {
    pub index: &'a Index,
    pub anchor: i64,
    pub options: Options,
    pub releases: &'a [(String, i64)],
    pub release_commits: &'a [(String, String)],
    pub mainline: &'a [u8],
    pub arrival: &'a [Option<i64>],
    pub lines_counted: bool,
    pub commit_link: Option<&'a str>,
    pub colours: Cow<'a, HashMap<AuthorId, u8>>,
    pub login_of: Cow<'a, HashMap<AuthorId, String>>,
}

impl<'a> Input<'a> {
    /// What a pack's Sections are worked out from, with its colours and logins converted here.
    pub fn of_pack(pack: &'a Pack) -> Input<'a> {
        let colours = pack
            .colours
            .iter()
            .map(|&(id, colour)| (AuthorId(id), colour))
            .collect();
        let login_of = pack
            .logins
            .iter()
            .map(|(id, login)| (AuthorId(*id), login.clone()))
            .collect();
        Input::of_pack_with(pack, Cow::Owned(colours), Cow::Owned(login_of))
    }

    /// What a pack's Sections are worked out from, with colours and logins already converted.
    pub fn of_pack_with(
        pack: &'a Pack,
        colours: Cow<'a, HashMap<AuthorId, u8>>,
        login_of: Cow<'a, HashMap<AuthorId, String>>,
    ) -> Input<'a> {
        Input {
            index: &pack.index,
            anchor: pack.anchor,
            options: pack.options,
            releases: &pack.releases,
            release_commits: &pack.release_commits,
            mainline: &pack.mainline,
            arrival: &pack.arrival,
            lines_counted: pack.lines_mainline,
            commit_link: None,
            colours,
            login_of,
        }
    }

    /// What a Report's Sections are worked out from.
    pub fn of_report(r: &'a Report) -> Input<'a> {
        let logins = api::logins(&r.index, &r.accounts);
        Input {
            index: &r.index,
            anchor: r.anchor,
            options: r.options,
            releases: &r.releases,
            release_commits: &r.release_commits,
            mainline: &r.mainline,
            arrival: &r.arrival,
            lines_counted: r.lines_counted,
            commit_link: r.commit_link.as_deref(),
            colours: Cow::Owned(api::colours(&r.index)),
            login_of: Cow::Owned(api::login_of(&logins)),
        }
    }

    /// The context a Section draws people in for one Window, with no email address.
    pub fn context<'c>(&'c self, window: &'c str) -> api::Context<'c> {
        api::Context {
            window,
            colours: &self.colours,
            releases: self.releases,
            lines_counted: self.lines_counted,
            login_of: &self.login_of,
            emails: false,
        }
    }
}

pub trait Held {
    fn shared(&self, a: &Analysis<'_>) -> Arc<api::Shared>;
    fn coupling(&self, a: &Analysis<'_>) -> Arc<Coupling>;
}

pub struct Fresh;

impl Held for Fresh {
    fn shared(&self, a: &Analysis<'_>) -> Arc<api::Shared> {
        Arc::new(api::Shared::of(a))
    }

    fn coupling(&self, a: &Analysis<'_>) -> Arc<Coupling> {
        Arc::new(a.coupling())
    }
}

/// The people who are Active at the anchor: each Author Identity, never a Bot, with a non-Merge Commit in the 180 days up to it, on the Mainline when `mainline` knows one.
pub fn active(index: &Index, mainline: &[u8], anchor: i64) -> HashSet<AuthorId> {
    let since = anchor - ACTIVE_DAYS * 86_400;
    let start = index.commits.partition_point(|c| c.time < since);
    let on = commitscape_metrics::Mainline::of(mainline);
    index
        .commits
        .get(start..)
        .unwrap_or(&[])
        .iter()
        .enumerate()
        .filter(|(n, _)| on.holds(start + n))
        .map(|(_, c)| c)
        .filter(|c| c.time <= anchor && !c.is_merge())
        .filter_map(|c| index.author_of(c))
        .filter(|&id| !index.authors.is_bot(id))
        .collect()
}

fn value(answer: impl Serialize) -> Option<Value> {
    serde_json::to_value(answer).ok()
}

fn number(text: &str) -> Option<f64> {
    text.trim().parse::<f64>().ok().filter(|n| n.is_finite())
}

/// The Window a Section is asked for, as the engine's `window_of` reads it: one of the Report's spans back from the anchor, or any `from`..`to` in seconds, rounded inward to whole seconds.
pub fn window_of(anchor: i64, asked: &Asked) -> Option<(String, Window)> {
    let from = asked.get("from");
    let to = asked.get("to");
    if from.is_some() || to.is_some() {
        let from = match from {
            Some(f) => Some(number(f)?),
            None => None,
        };
        let end = match to {
            Some(t) => number(t)?,
            None => anchor as f64,
        };
        if from.is_some_and(|f| f > end) {
            return None;
        }
        return Some((
            "range".to_string(),
            Window {
                from: from.map(|f| f.ceil() as i64),
                to: end.floor() as i64,
            },
        ));
    }
    let label = asked.get("window").map_or("all", String::as_str);
    let span = Span::from_label(label)?;
    Some((label.to_string(), span.window(anchor)))
}

/// The key a Section's answer is held under: its path and asked params, as `screens::key` writes them.
pub fn key_of(path: &str, asked: &Asked) -> String {
    let params: Vec<(&str, &str)> = asked
        .iter()
        .map(|(k, v)| (k.as_str(), v.as_str()))
        .collect();
    key(path, &params)
}

fn windowed(
    input: &Input<'_>,
    held: &impl Held,
    a: &Analysis<'_>,
    label: &str,
    path: &str,
    asked: &Asked,
) -> Option<Value> {
    let _ = asked;
    match path {
        risk::PATH => value(risk::Risk::of(input, held, a, label)),
        codeowners::PATH => value(codeowners::CodeOwners::of(input, held, a, label)),
        _ => None,
    }
}

/// One Section's answer: a Window Section for the Window `asked` names, an unwindowed one for the whole history to the anchor; None for any other path.
pub fn answer(input: &Input<'_>, held: &impl Held, path: &str, asked: &Asked) -> Option<Value> {
    match path {
        vitals::PATH => value(vitals::Vitals::of(input)),
        releases::LIST_PATH => value(releases::Releases::of(input)),
        releases::PATH => value(releases::answer(input, asked)),
        _ if WINDOWED.contains(&path) => {
            let (label, window) = window_of(input.anchor, asked)?;
            let a = Analysis::on(input.index, input.mainline, window, input.options);
            windowed(input, held, &a, &label, path, asked)
        }
        _ => None,
    }
}

fn asked_written(input: &Input<'_>, path: &str) -> Vec<Asked> {
    if path == releases::PATH {
        releases::written(input)
    } else if WINDOWED.contains(&path) {
        Span::EVERY
            .iter()
            .map(|s| Asked::from([("window".to_string(), s.label().to_string())]))
            .collect()
    } else {
        vec![Asked::new()]
    }
}

/// Every Section key a Shared Report holds with its answer: each Window Section for every Window, each unwindowed one, and the Release of each of the newest 20 tags with its default base.
pub fn written(input: &Input<'_>) -> Vec<(String, Value)> {
    let asks: Vec<(&str, Asked)> = WINDOWED
        .iter()
        .chain(UNWINDOWED)
        .flat_map(|&path| {
            asked_written(input, path)
                .into_iter()
                .map(move |a| (path, a))
        })
        .collect();
    asks.into_par_iter()
        .filter_map(|(path, asked)| {
            let found = answer(input, &Fresh, path, &asked)?;
            Some((key_of(path, &asked), found))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asking(pairs: &[(&str, &str)]) -> Asked {
        pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect()
    }

    #[test]
    fn windows_are_the_reports_spans_or_any_range() {
        let anchor = 1_000_000;
        let w = |pairs: &[(&str, &str)]| window_of(anchor, &asking(pairs));
        assert_eq!(w(&[]), Some(("all".into(), Window::all(anchor))));
        assert_eq!(
            w(&[("window", "30d")]),
            Some(("30d".into(), Window::last(30, anchor)))
        );
        assert_eq!(w(&[("window", "7d")]), None);
        assert_eq!(
            w(&[("from", "10.5"), ("to", "20.5"), ("window", "30d")]),
            Some((
                "range".into(),
                Window {
                    from: Some(11),
                    to: 20
                }
            ))
        );
        assert_eq!(
            w(&[("to", "50")]).map(|(_, w)| w),
            Some(Window { from: None, to: 50 })
        );
        assert_eq!(w(&[("from", "2000000")]), None);
        assert_eq!(w(&[("from", "x")]), None);
        assert_eq!(w(&[("to", "Infinity")]), None);
        assert_eq!(w(&[("from", "NaN")]), None);
    }

    #[test]
    fn keys_are_the_screens_keys() {
        assert_eq!(key_of("/api/vitals", &Asked::new()), "/api/vitals?");
        assert_eq!(
            key_of("/api/release", &asking(&[("tag", "v2"), ("base", "v1")])),
            "/api/release?base=v1&tag=v2"
        );
    }

    #[test]
    fn the_kinds_do_not_overlap() {
        for path in WINDOWED {
            assert!(!UNWINDOWED.contains(path), "{path}");
        }
        for k in HEAD_KEYS.iter().chain(GATHERED_KEYS) {
            let path = k.split_once('?').map_or(*k, |(p, _)| p);
            assert!(
                !WINDOWED.contains(&path) && !UNWINDOWED.contains(&path),
                "{k}"
            );
        }
        assert!(HEAD_KEYS.iter().all(|k| !GATHERED_KEYS.contains(k)));
    }

    fn web_keys() -> String {
        let list = |keys: &[&str]| serde_json::to_string(keys).unwrap_or_default();
        format!(
            "// Generated from crates/commitscape-report/src/sections/mod.rs by its tests. Do not edit.\n\nexport const GATHERED_KEYS: readonly string[] = {};\n",
            list(GATHERED_KEYS)
        )
    }

    #[test]
    fn the_web_apps_gathered_keys_match() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../packages/data/src/sections.ts");
        let now = web_keys();
        if std::env::var_os("COMMITSCAPE_UPDATE_TYPES").is_some() {
            let _ = std::fs::write(&path, &now);
            return;
        }
        let written = std::fs::read_to_string(&path).unwrap_or_default();
        assert!(
            written == now,
            "packages/data/src/sections.ts is out of date: run COMMITSCAPE_UPDATE_TYPES=1 cargo test -p commitscape-report"
        );
    }

    #[test]
    fn head_sections_are_its_keys_and_none_is_worked_out_from_a_pack() {
        let index =
            match commitscape_index::index_from_scratch(&commitscape_index::ScriptedRepo::new()) {
                Ok(i) => i,
                Err(never) => match never {},
            };
        let head = head::of(&index, &[], 1_751_328_000);
        let keys: Vec<&str> = head.keys().map(String::as_str).collect();
        assert_eq!(keys, HEAD_KEYS);
        let input = Input {
            index: &index,
            anchor: 1_751_328_000,
            options: Options::default(),
            releases: &[],
            release_commits: &[],
            mainline: &[],
            arrival: &[],
            lines_counted: false,
            commit_link: None,
            colours: Cow::Owned(HashMap::new()),
            login_of: Cow::Owned(HashMap::new()),
        };
        for k in HEAD_KEYS.iter().chain(GATHERED_KEYS) {
            let path = k.split_once('?').map_or(*k, |(p, _)| p);
            assert_eq!(answer(&input, &Fresh, path, &Asked::new()), None, "{k}");
            assert!(written(&input).iter().all(|(w, _)| w != k), "{k}");
        }
    }
}
