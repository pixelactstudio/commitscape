use std::cmp::Ordering;
use std::collections::BTreeMap;

use commitscape_core::Role;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const PARAMS: [&str; 10] = [
    "list", "top", "offset", "sort", "prefix", "roles", "strength", "family", "channel", "line",
];

pub const TOP_MAX: usize = 1000;

pub const EVERY_ROLE: &str = "all";

pub const STRENGTHS: [&str; 3] = ["strong", "moderate", "weak"];

const DEFAULT_STRENGTHS: &[&str] = &["strong", "moderate"];

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ListPage {
    pub total: u32,
    pub offset: u32,
    pub shown: u32,
    pub sort: Option<String>,
    pub prefix: Option<String>,
    pub roles: Option<Vec<String>>,
    pub by_role: Option<BTreeMap<String, u32>>,
    #[serde(default)]
    pub strengths: Option<Vec<String>>,
    #[serde(default)]
    pub by_strength: Option<BTreeMap<String, u32>>,
    #[serde(default)]
    pub facets: Option<BTreeMap<String, String>>,
    pub complete: bool,
}

pub type Lists = BTreeMap<String, ListPage>;

impl ListPage {
    /// What an answer says of a list it cut itself at a safety limit: how many rows there were, and that no page beyond them can be asked.
    pub fn capped(total: usize, shown: usize) -> ListPage {
        ListPage {
            total: total as u32,
            shown: shown as u32,
            complete: false,
            ..ListPage::default()
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FacetDefault {
    Every,
    Word(&'static str),
    Field(&'static str),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Facet {
    pub name: &'static str,
    pub default: FacetDefault,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct List {
    pub name: &'static str,
    pub top: Option<usize>,
    pub paths: &'static [&'static str],
    pub roles: &'static [&'static str],
    pub default_roles: &'static [Role],
    pub strength: Option<&'static str>,
    pub facets: &'static [Facet],
}

const fn list(name: &'static str, top: Option<usize>) -> List {
    List {
        name,
        top,
        paths: &[],
        roles: &[],
        default_roles: &[],
        strength: None,
        facets: &[],
    }
}

const fn by_path(name: &'static str, top: usize, paths: &'static [&'static str]) -> List {
    List {
        name,
        top: Some(top),
        paths,
        roles: &[],
        default_roles: &[],
        strength: None,
        facets: &[],
    }
}

const CODE: &[Role] = &[Role::Code];

const OVERVIEW: &[List] = &[list("people", Some(100))];
const PEOPLE: &[List] = &[list("people", None)];
const PERSON: &[List] = &[
    List {
        name: "work",
        top: Some(20),
        paths: &["path"],
        roles: &["role"],
        default_roles: &[],
        strength: None,
        facets: &[],
    },
    by_path("areas", 50, &["folder"]),
];
const MAP: &[List] = &[List {
    name: "children",
    top: Some(200),
    paths: &["path"],
    roles: &["role"],
    default_roles: &[],
    strength: None,
    facets: &[],
}];
const FILE: &[List] = &[
    list("commits", Some(30)),
    list("owners", Some(50)),
    List {
        name: "coupled",
        top: Some(12),
        paths: &["path"],
        roles: &["role"],
        default_roles: &[],
        strength: None,
        facets: &[],
    },
];
const RISK: &[List] = &[
    List {
        name: "hotspots",
        top: Some(50),
        paths: &["path"],
        roles: &["role"],
        default_roles: CODE,
        strength: None,
        facets: &[],
    },
    List {
        name: "coupling",
        top: Some(50),
        paths: &["first", "second"],
        roles: &["first_role", "second_role"],
        default_roles: CODE,
        strength: Some("strength"),
        facets: &[],
    },
    List {
        name: "coupling_same_folder",
        top: Some(50),
        paths: &["first", "second"],
        roles: &["first_role", "second_role"],
        default_roles: CODE,
        strength: Some("strength"),
        facets: &[],
    },
    List {
        name: "groups",
        top: Some(30),
        paths: &["folder"],
        roles: &["role"],
        default_roles: CODE,
        strength: None,
        facets: &[],
    },
    List {
        name: "coupled_files",
        top: Some(30),
        paths: &["path"],
        roles: &["role"],
        default_roles: CODE,
        strength: None,
        facets: &[],
    },
    by_path("departed", 30, &["folder"]),
    by_path("quiet", 30, &["folder"]),
    by_path("islands", 30, &["folder"]),
    by_path("folders", 1000, &["folder"]),
    by_path("folder_coupling", 50, &["first", "second"]),
];
const RISK_PERSON: &[List] = &[
    by_path("folders", 50, &["folder"]),
    List {
        name: "hotspots",
        top: Some(50),
        paths: &["path"],
        roles: &["role"],
        default_roles: &[],
        strength: None,
        facets: &[],
    },
    List {
        name: "files",
        top: Some(100),
        paths: &["path"],
        roles: &["role"],
        default_roles: &[],
        strength: None,
        facets: &[],
    },
];
const RISK_PEOPLE: &[List] = &[
    by_path("folders", 50, &["folder"]),
    List {
        name: "files",
        top: Some(100),
        paths: &["path"],
        roles: &["role"],
        default_roles: &[],
        strength: None,
        facets: &[],
    },
];
const FILES: &[List] = &[List {
    name: "files",
    top: Some(100),
    paths: &["path"],
    roles: &["role"],
    default_roles: &[],
    strength: None,
    facets: &[],
}];
const CODEOWNERS: &[List] = &[list("rules", Some(200))];
const RELEASES: &[List] = &[List {
    name: "tags",
    top: Some(100),
    paths: &["name"],
    roles: &[],
    default_roles: &[],
    strength: None,
    facets: &[
        Facet {
            name: "family",
            default: FacetDefault::Field("main_family"),
        },
        Facet {
            name: "channel",
            default: FacetDefault::Word("stable"),
        },
        Facet {
            name: "line",
            default: FacetDefault::Every,
        },
    ],
}];
const RELEASE: &[List] = &[list("people", Some(100)), by_path("areas", 15, &["folder"])];
const RELEASE_COMMITS: &[List] = &[list("commits", Some(100))];
const DEPS: &[List] = &[by_path("packages", 1000, &["name"])];

pub const PATHS: &[(&str, &[List])] = &[
    ("/api/overview", OVERVIEW),
    ("/api/people", PEOPLE),
    ("/api/person", PERSON),
    ("/api/map", MAP),
    ("/api/file", FILE),
    ("/api/risk", RISK),
    ("/api/risk/person", RISK_PERSON),
    ("/api/risk/people", RISK_PEOPLE),
    ("/api/files", FILES),
    ("/api/codeowners", CODEOWNERS),
    ("/api/releases", RELEASES),
    ("/api/release", RELEASE),
    ("/api/release/commits", RELEASE_COMMITS),
    ("/api/deps", DEPS),
];

/// The lists an answer's path holds, the one a request pages when it names none first.
pub fn lists_of(path: &str) -> &'static [List] {
    PATHS
        .iter()
        .find(|(p, _)| *p == path)
        .map_or(&[], |(_, lists)| lists)
}

/// Whether an answer's path holds lists that are cut.
pub fn cuts(path: &str) -> bool {
    !lists_of(path).is_empty()
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Ask {
    pub list: Option<String>,
    pub top: Option<usize>,
    pub offset: usize,
    pub sort: Option<String>,
    pub prefix: Option<String>,
    pub roles: Option<Vec<Role>>,
    pub strengths: Option<Vec<String>>,
    pub facets: BTreeMap<String, String>,
}

/// The Change Coupling strengths a `strength` param names, as a comma list of `strong`, `moderate` and `weak` or `all`, in that order; None when it names none.
pub fn strengths_of(text: &str) -> Option<Vec<String>> {
    let asked: Vec<String> = text
        .split(',')
        .map(|w| w.trim().to_ascii_lowercase())
        .collect();
    let every = asked.iter().any(|w| w == EVERY_ROLE);
    let out: Vec<String> = STRENGTHS
        .iter()
        .filter(|s| every || asked.iter().any(|w| w == *s))
        .map(|s| s.to_string())
        .collect();
    (!out.is_empty()).then_some(out)
}

/// The Roles a `roles` param names, as a comma list of Role words or `all`; None when it names none.
pub fn roles_of(text: &str) -> Option<Vec<Role>> {
    if text.trim().eq_ignore_ascii_case(EVERY_ROLE) {
        return Some(Role::EVERY.to_vec());
    }
    let mut roles: Vec<Role> = text.split(',').filter_map(Role::of_word).collect();
    roles.sort_by_key(|r| Role::EVERY.iter().position(|e| e == r));
    roles.dedup();
    (!roles.is_empty()).then_some(roles)
}

/// Whether a `sort` param names a field: letters, digits and `_`, dotted into nested ones, after an optional `-`.
pub fn is_sort(text: &str) -> bool {
    let field = text.strip_prefix('-').unwrap_or(text);
    !field.is_empty()
        && field.split('.').all(|part| {
            part.bytes()
                .next()
                .is_some_and(|b| b.is_ascii_lowercase() || b == b'_')
                && part
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
        })
}

fn field<'v>(row: &'v Value, path: &str) -> &'v Value {
    path.split('.')
        .try_fold(row, |v, k| v.get(k))
        .unwrap_or(&Value::Null)
}

fn rank(v: &Value) -> u8 {
    match v {
        Value::Number(_) => 0,
        Value::String(_) => 1,
        Value::Bool(_) => 2,
        Value::Null => 4,
        _ => 3,
    }
}

fn compare(a: &Value, b: &Value) -> Ordering {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => x
            .as_f64()
            .unwrap_or(0.0)
            .total_cmp(&y.as_f64().unwrap_or(0.0)),
        (Value::String(x), Value::String(y)) => x.cmp(y),
        (Value::Bool(x), Value::Bool(y)) => x.cmp(y),
        _ => rank(a).cmp(&rank(b)),
    }
}

/// A row of a list as its filters and its sorting read it.
pub trait Row: Sync {
    /// The whole row as the answer gives it, for a list sorted by one of its fields.
    fn json(&self) -> Value;

    /// Whether one of the row's paths starts with a prefix.
    fn is_under(&self, _prefix: &str) -> bool {
        false
    }

    /// The Roles of the row's files.
    fn roles(&self) -> [Option<Role>; 2] {
        [None, None]
    }

    /// The word a field of the row holds: its Change Coupling strength or one of its facets.
    fn word(&self, _field: &str) -> Option<&str> {
        None
    }
}

struct Told<'v> {
    spec: &'v List,
    row: &'v Value,
}

impl Row for Told<'_> {
    fn json(&self) -> Value {
        self.row.clone()
    }

    fn is_under(&self, prefix: &str) -> bool {
        self.spec.paths.iter().any(|f| {
            let path = field(self.row, f).as_str();
            path.is_some_and(|p| p.starts_with(prefix))
        })
    }

    fn roles(&self) -> [Option<Role>; 2] {
        let role = |n: usize| {
            let f = self.spec.roles.get(n)?;
            field(self.row, f).as_str().and_then(Role::of_word)
        };
        [role(0), role(1)]
    }

    fn word(&self, name: &str) -> Option<&str> {
        field(self.row, name).as_str()
    }
}

fn sorted<R: Row>(rows: &[R], places: &mut Vec<usize>, sort: &str) {
    let (down, path) = match sort.strip_prefix('-') {
        Some(p) => (true, p),
        None => (false, sort),
    };
    let mut keyed: Vec<(usize, Value)> = places
        .par_drain(..)
        .filter_map(|n| Some((n, field(&rows.get(n)?.json(), path).clone())))
        .collect();
    keyed.sort_by(|(_, x), (_, y)| {
        if x.is_null() || y.is_null() {
            return x.is_null().cmp(&y.is_null());
        }
        let o = compare(x, y);
        if down {
            o.reverse()
        } else {
            o
        }
    });
    places.extend(keyed.into_iter().map(|(n, _)| n));
}

fn words(roles: &[Role]) -> Vec<String> {
    roles.iter().map(|r| r.word().to_string()).collect()
}

/// The places of the rows one page of a list shows, in the order it shows them, and what the page is of.
fn page<R: Row>(
    spec: &List,
    ask: &Ask,
    rows: &[R],
    prior: Option<ListPage>,
    stored: bool,
    defaults: &[(&str, Option<String>)],
) -> (Vec<usize>, ListPage) {
    let top = ask.top.or(spec.top).unwrap_or(usize::MAX);
    let sort = ask.sort.clone().filter(|s| is_sort(s));
    let cut = |mut places: Vec<usize>| -> Vec<usize> {
        if let Some(s) = &sort {
            sorted(rows, &mut places, s);
        }
        places.into_iter().skip(ask.offset).take(top).collect()
    };
    let held = rows.len();
    if let Some(prior) = prior.filter(|p| !p.complete) {
        let from = ask.offset.min(held);
        let shown = cut((0..held).collect());
        let page = ListPage {
            offset: prior.offset + from as u32,
            shown: shown.len() as u32,
            sort: sort.clone().or(prior.sort.clone()),
            ..prior
        };
        return (shown, page);
    }
    let prefix = ask
        .prefix
        .clone()
        .filter(|p| !p.is_empty() && !spec.paths.is_empty());
    let mut kept: Vec<usize> = (0..held).collect();
    let row = |n: usize| rows.get(n);
    if let Some(prefix) = &prefix {
        kept.retain(|&n| row(n).is_some_and(|r| r.is_under(prefix)));
    }
    let (mut roles, mut by_role) = (None, None);
    if !spec.roles.is_empty() {
        let wanted = ask.roles.clone().unwrap_or_else(|| {
            if spec.default_roles.is_empty() {
                Role::EVERY.to_vec()
            } else {
                spec.default_roles.to_vec()
            }
        });
        let mut by: BTreeMap<&str, u32> = BTreeMap::new();
        kept.retain(|&n| {
            let [first, second] = row(n).map_or([None, None], Row::roles);
            let second = second.filter(|_| second != first);
            let mut has = first.into_iter().chain(second).peekable();
            let none = has.peek().is_none();
            has.fold(none, |shown, role| {
                *by.entry(role.word()).or_default() += 1;
                shown || wanted.contains(&role)
            })
        });
        roles = Some(words(&wanted));
        by_role = Some(by.into_iter().map(|(r, n)| (r.to_string(), n)).collect());
    }
    let (mut strengths, mut by_strength) = (None, None);
    if let Some(name) = spec.strength {
        let wanted: Vec<String> = ask
            .strengths
            .clone()
            .unwrap_or_else(|| DEFAULT_STRENGTHS.iter().map(|s| s.to_string()).collect());
        let mut by: BTreeMap<String, u32> = BTreeMap::new();
        kept.retain(|&n| match row(n).and_then(|r| r.word(name)) {
            Some(word) => {
                match by.get_mut(word) {
                    Some(n) => *n += 1,
                    None => {
                        by.insert(word.to_string(), 1);
                    }
                }
                wanted.iter().any(|w| w == word)
            }
            None => true,
        });
        strengths = Some(wanted);
        by_strength = Some(by);
    }
    let mut facets = None;
    if !spec.facets.is_empty() {
        let mut applied: BTreeMap<String, String> = BTreeMap::new();
        for (name, default) in defaults {
            let wanted = ask
                .facets
                .get(*name)
                .cloned()
                .filter(|w| !w.is_empty())
                .or_else(|| default.clone())
                .unwrap_or_else(|| EVERY_ROLE.to_string());
            if wanted != EVERY_ROLE {
                kept.retain(|&n| row(n).and_then(|r| r.word(name)) == Some(wanted.as_str()));
            }
            applied.insert((*name).to_string(), wanted);
        }
        facets = Some(applied);
    }
    let total = kept.len();
    let from = ask.offset.min(total);
    let shown = cut(kept);
    let complete = !stored || (from == 0 && shown.len() == held);
    let page = ListPage {
        total: total as u32,
        offset: from as u32,
        shown: shown.len() as u32,
        sort,
        prefix,
        roles,
        by_role,
        strengths,
        by_strength,
        facets,
        complete,
    };
    (shown, page)
}

/// The rows at some places of a list, in the order of the places.
fn taken<T>(rows: Vec<T>, places: &[usize]) -> Vec<T> {
    let mut rows: Vec<Option<T>> = rows.into_iter().map(Some).collect();
    places
        .iter()
        .filter_map(|&n| rows.get_mut(n)?.take())
        .collect()
}

/// Cuts the lists of one path's answer before it is written out, as `cut` cuts them in its JSON.
pub struct Cutter<'c> {
    path: &'c str,
    ask: &'c Ask,
}

impl<'c> Cutter<'c> {
    pub fn new(path: &'c str, ask: &'c Ask) -> Cutter<'c> {
        Cutter { path, ask }
    }

    /// The places of the rows of a list its page shows, with what the page is of written in `lists`: a list the answer cut itself already says so there.
    pub fn shown<R: Row>(&self, name: &str, rows: &[R], lists: &mut Lists) -> Vec<usize> {
        let specs = lists_of(self.path);
        let Some((n, spec)) = specs.iter().enumerate().find(|(_, s)| s.name == name) else {
            return (0..rows.len()).collect();
        };
        let plain = Ask::default();
        let asked = self.ask.list.as_deref().map_or(n == 0, |l| l == name);
        let ask = if asked { self.ask } else { &plain };
        let (shown, made) = page(spec, ask, rows, lists.remove(name), false, &[]);
        lists.insert(name.to_string(), made);
        shown
    }

    /// Cuts a list to its page.
    pub fn cut<R: Row>(&self, name: &str, rows: &mut Vec<R>, lists: &mut Lists) {
        let shown = self.shown(name, rows, lists);
        if shown.len() < rows.len() || !shown.is_sorted() {
            *rows = taken(std::mem::take(rows), &shown);
        }
    }

    /// An answer as JSON with its lists cut there.
    pub fn value(&self, answer: impl Serialize) -> Option<Value> {
        let mut value = serde_json::to_value(answer).ok()?;
        cut(self.path, &mut value, self.ask, false);
        Some(value)
    }
}

/// The places of the rows of a list its page shows, with what the page is of written in `lists`; every one of them when nothing cuts the list.
pub fn shown<R: Row>(
    cutter: Option<&Cutter<'_>>,
    name: &str,
    rows: &[R],
    lists: &mut Lists,
) -> Vec<usize> {
    match cutter {
        Some(cutter) => cutter.shown(name, rows, lists),
        None => (0..rows.len()).collect(),
    }
}

/// An answer whose lists can be cut to the page asked for before it is written out.
pub trait Cut {
    fn cut(&mut self, cutter: &Cutter<'_>);
}

/// Reads a row's paths and Roles from the fields that hold them.
macro_rules! reads_rows {
    ($($of:ty: [$($path:ident),*], [$($role:ident),*];)+) => {
        $(impl $crate::lists::Row for $of {
            fn json(&self) -> serde_json::Value {
                serde_json::to_value(self).unwrap_or_default()
            }

            fn is_under(&self, prefix: &str) -> bool {
                let paths: &[&str] = &[$(&self.$path),*];
                paths.iter().any(|p| p.starts_with(prefix))
            }

            fn roles(&self) -> [Option<commitscape_core::Role>; 2] {
                let roles: &[&str] = &[$(&self.$role),*];
                let role = |n: usize| commitscape_core::Role::of_word(roles.get(n)?);
                [role(0), role(1)]
            }
        })+
    };
}
pub(crate) use reads_rows;

/// Cuts the named lists of an answer, in the order the page's params read them.
macro_rules! cuts_lists {
    ($of:ty: $($list:ident),+) => {
        impl $crate::lists::Cut for $of {
            fn cut(&mut self, cutter: &$crate::lists::Cutter<'_>) {
                $(cutter.cut(stringify!($list), &mut self.$list, &mut self.lists);)+
            }
        }
    };
}
pub(crate) use cuts_lists;

fn facet_defaults(
    spec: &List,
    answer: &serde_json::Map<String, Value>,
) -> Vec<(&'static str, Option<String>)> {
    spec.facets
        .iter()
        .map(|f| {
            let default = match f.default {
                FacetDefault::Every => None,
                FacetDefault::Word(w) => Some(w.to_string()),
                FacetDefault::Field(k) => answer.get(k).and_then(Value::as_str).map(str::to_string),
            };
            (f.name, default)
        })
        .collect()
}

fn whole(spec: &List) -> Ask {
    Ask {
        top: Some(TOP_MAX),
        facets: spec
            .facets
            .iter()
            .map(|f| (f.name.to_string(), EVERY_ROLE.to_string()))
            .collect(),
        ..Ask::default()
    }
}

/// Cuts every list of an answer to one page and writes what each page is of under `lists`: the list `ask` names (the path's first when it names none) as asked, every other one by its defaults. With `stored` the answer is being written into a Shared Report, so a list it leaves rows out of is marked as not `complete`. A list already marked not `complete` keeps its total, filters and Roles and is only paged within the rows it holds.
pub fn cut(path: &str, value: &mut Value, ask: &Ask, stored: bool) {
    let specs = lists_of(path);
    let Some(object) = value.as_object_mut() else {
        return;
    };
    let plain = Ask::default();
    for (i, spec) in specs.iter().enumerate() {
        let asked = ask.list.as_deref().map_or(i == 0, |n| n == spec.name);
        let held = whole(spec);
        let a = if stored && !spec.facets.is_empty() {
            &held
        } else if asked {
            ask
        } else {
            &plain
        };
        let defaults = facet_defaults(spec, object);
        let prior: Option<ListPage> = object
            .get("lists")
            .and_then(|l| l.get(spec.name))
            .and_then(|v| serde_json::from_value(v.clone()).ok());
        let Some(Value::Array(rows)) = object.get_mut(spec.name) else {
            continue;
        };
        let told: Vec<Told<'_>> = rows.iter().map(|row| Told { spec, row }).collect();
        let (shown, made) = page(spec, a, &told, prior, stored, &defaults);
        *rows = taken(std::mem::take(rows), &shown);
        let lists = object
            .entry("lists")
            .or_insert_with(|| Value::Object(serde_json::Map::new()));
        if !lists.is_object() {
            *lists = Value::Object(serde_json::Map::new());
        }
        if let (Some(lists), Ok(made)) = (lists.as_object_mut(), serde_json::to_value(made)) {
            lists.insert(spec.name.to_string(), made);
        }
    }
}

/// An answer as a Shared Report holds it: every list cut to its default page, each saying its total and whether it holds every row; a list with facets (the Releases' tags) is held whole up to a thousand rows, so any facet can be asked of it later.
pub fn written(path: &str, mut value: Value) -> Value {
    cut(path, &mut value, &Ask::default(), true);
    value
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use serde_json::json;

    use super::*;

    fn hotspot(path: &str, role: &str, churn: u32) -> Value {
        json!({ "path": path, "role": role, "churn": churn })
    }

    fn risk() -> Value {
        let mut hotspots: Vec<Value> = (0..60)
            .map(|i| hotspot(&format!("src/f{i:02}.js"), "code", 100 - i))
            .collect();
        hotspots.push(hotspot("src/__tests__/a-test.js", "test", 500));
        hotspots.push(hotspot("ci.yml", "ci", 1));
        json!({
            "window": "all",
            "hotspots": hotspots,
            "coupling": [
                { "first": "a.expect.md", "second": "b.expect.md", "first_role": "test", "second_role": "test" },
                { "first": "src/a.js", "second": "src/a-test.js", "first_role": "code", "second_role": "test" },
            ],
            "departed": [],
            "islands": [{ "folder": "src/" }],
            "folders": [{ "folder": "" }, { "folder": "src/" }],
            "lists": {}
        })
    }

    fn paths(v: &Value, list: &str) -> Vec<String> {
        v[list]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| r["path"].as_str().unwrap_or_default().to_string())
            .collect()
    }

    #[test]
    fn coupled_pairs_show_strong_and_moderate_ones_unless_weak_ones_are_asked_for() {
        let pair = |first: &str, strength: &str| json!({ "first": first, "second": "z.js", "first_role": "code", "second_role": "code", "strength": strength });
        let risk = || json!({ "coupling": [pair("a.js", "strong"), pair("b.js", "moderate"), pair("c.js", "weak")] });
        let mut plain = risk();
        cut("/api/risk", &mut plain, &Ask::default(), false);
        assert_eq!(plain["coupling"].as_array().map(Vec::len), Some(2));
        let page: ListPage = serde_json::from_value(plain["lists"]["coupling"].clone()).unwrap();
        assert_eq!(page.total, 2);
        assert_eq!(page.by_strength.unwrap().get("weak"), Some(&1));
        let mut weak = risk();
        let ask = Ask {
            list: Some("coupling".into()),
            strengths: strengths_of("Weak"),
            ..Ask::default()
        };
        cut("/api/risk", &mut weak, &ask, false);
        assert_eq!(weak["coupling"][0]["first"], "c.js");
        assert_eq!(weak["lists"]["coupling"]["total"], 1);
        assert_eq!(strengths_of("all").map(|s| s.len()), Some(3));
        assert_eq!(strengths_of("nope"), None);
    }

    #[test]
    fn every_list_says_its_total_and_the_default_page_is_code() {
        let mut v = risk();
        cut("/api/risk", &mut v, &Ask::default(), false);
        let page: ListPage = serde_json::from_value(v["lists"]["hotspots"].clone()).unwrap();
        assert_eq!((page.total, page.shown, page.offset), (60, 50, 0));
        assert_eq!(page.roles, Some(vec!["code".to_string()]));
        let by_role = page.by_role.unwrap();
        assert_eq!(
            (by_role.get("code"), by_role.get("test"), by_role.get("ci")),
            (Some(&60), Some(&1), Some(&1))
        );
        assert!(page.complete);
        assert_eq!(v["coupling"].as_array().unwrap().len(), 1);
        assert_eq!(v["lists"]["coupling"]["total"], 1);
        assert_eq!(v["lists"]["islands"]["total"], 1);
        assert_eq!(v["lists"]["departed"]["total"], 0);
    }

    #[test]
    fn a_request_pages_sorts_and_filters_one_list_by_name() {
        let mut v = risk();
        let ask = Ask {
            list: Some("hotspots".into()),
            top: Some(5),
            offset: 50,
            ..Ask::default()
        };
        cut("/api/risk", &mut v, &ask, false);
        assert_eq!(
            paths(&v, "hotspots"),
            [
                "src/f50.js",
                "src/f51.js",
                "src/f52.js",
                "src/f53.js",
                "src/f54.js"
            ]
        );
        assert_eq!(v["lists"]["hotspots"]["offset"], 50);
        let mut v = risk();
        let ask = Ask {
            roles: roles_of("code,test"),
            sort: Some("-churn".into()),
            top: Some(2),
            ..Ask::default()
        };
        cut("/api/risk", &mut v, &ask, false);
        assert_eq!(
            paths(&v, "hotspots"),
            ["src/__tests__/a-test.js", "src/f00.js"]
        );
        assert_eq!(v["lists"]["hotspots"]["total"], 61);
        let mut v = risk();
        let ask = Ask {
            list: Some("coupling".into()),
            roles: roles_of("test"),
            prefix: Some("src/".into()),
            ..Ask::default()
        };
        cut("/api/risk", &mut v, &ask, false);
        assert_eq!(v["coupling"][0]["first"], "src/a.js");
        assert_eq!(v["lists"]["coupling"]["total"], 1);
        assert_eq!(v["lists"]["hotspots"]["shown"], 50);
    }

    #[test]
    fn a_shared_report_holds_the_default_page_and_says_what_it_left_out() {
        let v = written("/api/risk", risk());
        assert_eq!(v["lists"]["hotspots"]["complete"], false);
        assert_eq!(v["lists"]["islands"]["complete"], true);
        let mut again = v.clone();
        let ask = Ask {
            offset: 10,
            top: Some(5),
            roles: roles_of("all"),
            ..Ask::default()
        };
        cut("/api/risk", &mut again, &ask, false);
        assert_eq!(
            paths(&again, "hotspots"),
            [
                "src/f10.js",
                "src/f11.js",
                "src/f12.js",
                "src/f13.js",
                "src/f14.js"
            ]
        );
        let page: ListPage = serde_json::from_value(again["lists"]["hotspots"].clone()).unwrap();
        assert_eq!(
            (page.total, page.offset, page.shown, page.complete),
            (60, 10, 5, false)
        );
        assert_eq!(page.roles, Some(vec!["code".to_string()]));
    }

    #[test]
    fn a_list_the_answer_capped_keeps_its_total() {
        let mut v =
            json!({ "people": [1, 2, 3], "lists": { "people": ListPage::capped(1953, 3) } });
        cut(
            "/api/people",
            &mut v,
            &Ask {
                top: Some(2),
                ..Ask::default()
            },
            false,
        );
        assert_eq!(v["people"], json!([1, 2]));
        assert_eq!(v["lists"]["people"]["total"], 1953);
        assert_eq!(v["lists"]["people"]["complete"], false);
    }

    #[test]
    fn rows_without_a_role_pass_any_filter_and_other_answers_are_left_alone() {
        let mut old = json!({ "hotspots": [{ "path": "a" }] });
        cut("/api/risk", &mut old, &Ask::default(), false);
        assert_eq!(old["hotspots"].as_array().unwrap().len(), 1);
        let mut other = json!({ "people": [1] });
        cut("/api/activity", &mut other, &Ask::default(), false);
        assert_eq!(other, json!({ "people": [1] }));
    }

    #[test]
    fn params_are_read_strictly() {
        assert_eq!(
            roles_of("code, Test,nope,code"),
            Some(vec![Role::Code, Role::Test])
        );
        assert_eq!(roles_of("nope"), None);
        assert_eq!(roles_of("all").map(|r| r.len()), Some(5));
        assert!(is_sort("-churn") && is_sort("person.name") && is_sort("lines_added"));
        assert!(
            !is_sort("")
                && !is_sort("-")
                && !is_sort("a..b")
                && !is_sort("Churn")
                && !is_sort("1x")
        );
    }

    fn web_lists() -> String {
        let lists: Vec<Value> = PATHS
            .iter()
            .map(|(path, lists)| {
                let specs: Vec<Value> = lists
                    .iter()
                    .map(|l| {
                        json!({
                            "default_roles": words(l.default_roles),
                            "facets": l.facets.iter().map(|f| {
                                let (default, field) = match f.default {
                                    FacetDefault::Every => (None, None),
                                    FacetDefault::Word(w) => (Some(w), None),
                                    FacetDefault::Field(k) => (None, Some(k)),
                                };
                                json!({ "default": default, "field": field, "name": f.name })
                            }).collect::<Vec<_>>(),
                            "name": l.name,
                            "paths": l.paths,
                            "roles": l.roles,
                            "strength": l.strength,
                            "top": l.top,
                        })
                    })
                    .collect();
                json!([path, specs])
            })
            .collect();
        format!(
            "// Generated from crates/commitscape-report/src/lists.rs by its tests. Do not edit.\n\nexport type ListSpec = {{ name: string; top: number | null; paths: string[]; roles: string[]; default_roles: string[]; strength: string | null; facets: {{ name: string; default: string | null; field: string | null }}[] }};\n\nexport const LIST_PARAMS: readonly string[] = {};\n\nexport const LIST_TOP_MAX = {TOP_MAX};\n\nexport const ROLE_WORDS: readonly string[] = {};\n\nexport const STRENGTH_WORDS: readonly string[] = {};\n\nexport const LISTS: Record<string, ListSpec[]> = Object.fromEntries({});\n",
            serde_json::to_string(&PARAMS).unwrap_or_default(),
            serde_json::to_string(&words(&Role::EVERY)).unwrap_or_default(),
            serde_json::to_string(&STRENGTHS).unwrap_or_default(),
            serde_json::to_string(&lists).unwrap_or_default(),
        )
    }

    #[test]
    fn the_web_apps_lists_match() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../packages/data/src/lists.ts");
        let now = web_lists();
        if std::env::var_os("COMMITSCAPE_UPDATE_TYPES").is_some() {
            let _ = std::fs::write(&path, &now);
            return;
        }
        let written = std::fs::read_to_string(&path).unwrap_or_default();
        assert!(
            written == now,
            "packages/data/src/lists.ts is out of date: run COMMITSCAPE_UPDATE_TYPES=1 cargo test -p commitscape-report"
        );
    }
}
