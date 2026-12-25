use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

use commitscape_core::{AuthorId, Index};
use commitscape_metrics::facts::NONE;
use commitscape_metrics::{Analysis, DirectoryOwnership, Span};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::codeowners::{self, Shared};
use super::files::ByPath;
use super::{Held, Input};
use crate::api;
use crate::presence::{Lasts, Presence};

pub const KEY: &str = "/api/codeowners/file?";

pub const COMPARE_PATH: &str = "/api/codeowners/compare";

pub const PLACES: [&str; 3] = [".github/CODEOWNERS", "CODEOWNERS", "docs/CODEOWNERS"];

pub const LISTED: usize = 50;

const DEEP: usize = 24;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct OwnersFile {
    pub path: String,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileRule {
    pub line: u32,
    pub pattern: String,
    pub owners: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct NamedOwner {
    pub name: String,
    pub team: bool,
    pub person: Option<api::PersonRef>,
    pub state: Option<Presence>,
    pub last_commit: Option<i64>,
    pub files: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FolderDisagrees {
    pub folder: String,
    pub file_owners: Vec<String>,
    pub history: Vec<api::PersonRef>,
    pub history_names: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct OwnersCompared {
    pub window: String,
    pub path: Option<String>,
    pub rules: u32,
    pub files: u32,
    pub covered: u32,
    pub covered_share: f64,
    pub named: u32,
    pub owners: Vec<NamedOwner>,
    pub not_active: u32,
    pub unknown: u32,
    pub teams: u32,
    pub history_from: String,
    pub folders_checked: u32,
    pub folders_teams: u32,
    pub disagree: Vec<FolderDisagrees>,
    pub disagree_total: u32,
}

/// The rules of a CODEOWNERS file in order: each line's pattern and owners, comments and blank lines left out, with `\ ` kept as a space in the pattern.
pub fn parse(text: &str) -> Vec<FileRule> {
    text.lines()
        .enumerate()
        .filter_map(|(n, raw)| {
            let line = raw.split(" #").next().unwrap_or("").trim();
            if line.is_empty() || line.starts_with('#') {
                return None;
            }
            let mut words: Vec<String> = Vec::new();
            let mut word = String::new();
            let mut chars = line.chars().peekable();
            while let Some(c) = chars.next() {
                if c == '\\' && chars.peek() == Some(&' ') {
                    word.push(' ');
                    chars.next();
                } else if c.is_whitespace() {
                    if !word.is_empty() {
                        words.push(std::mem::take(&mut word));
                    }
                } else {
                    word.push(c);
                }
            }
            if !word.is_empty() {
                words.push(word);
            }
            let mut words = words.into_iter();
            let pattern = words.next()?;
            Some(FileRule {
                line: n as u32 + 1,
                pattern,
                owners: words.collect(),
            })
        })
        .collect()
}

fn glob(pattern: &[u8], text: &[u8]) -> bool {
    match pattern.split_first() {
        None => text.is_empty(),
        Some((&b'*', [])) => true,
        Some((&b'*', rest)) => (0..=text.len()).any(|i| glob(rest, text.get(i..).unwrap_or(&[]))),
        Some((&b'?', rest)) => text.split_first().is_some_and(|(_, t)| glob(rest, t)),
        Some((c, rest)) => text
            .split_first()
            .is_some_and(|(t, tail)| t == c && glob(rest, tail)),
    }
}

fn segments(pattern: &[&str], path: &[&str], directory: bool, within: bool) -> bool {
    match pattern.split_first() {
        None if path.is_empty() => !directory,
        None => within,
        Some((&"**", rest)) => (0..=path.len())
            .any(|i| segments(rest, path.get(i..).unwrap_or(&[]), directory, within)),
        Some((p, rest)) => path.split_first().is_some_and(|(s, tail)| {
            glob(p.as_bytes(), s.as_bytes()) && segments(rest, tail, directory, within)
        }),
    }
}

struct Matcher<'p> {
    parts: Vec<&'p str>,
    anchored: bool,
    directory: bool,
    within: bool,
}

impl<'p> Matcher<'p> {
    fn of(pattern: &'p str) -> Matcher<'p> {
        let core = pattern.trim_end_matches('/');
        let named = core.trim_start_matches('/');
        let parts: Vec<&str> = if named.is_empty() {
            Vec::new()
        } else {
            named.split('/').collect()
        };
        Matcher {
            anchored: core.contains('/'),
            directory: pattern.ends_with('/'),
            within: parts.last() != Some(&"*"),
            parts,
        }
    }

    fn covers_all(&self) -> bool {
        let anywhere = !self.anchored && !self.directory;
        self.parts.is_empty() || anywhere && self.parts.as_slice() == ["*"]
    }

    fn covers(&self, path: &[&str]) -> bool {
        let from = |i: usize| {
            let rest = path.get(i..).unwrap_or(&[]);
            segments(&self.parts, rest, self.directory, self.within)
        };
        if self.parts.is_empty() {
            true
        } else if self.anchored {
            from(0)
        } else {
            (0..path.len()).any(from)
        }
    }
}

/// Tells `then` the parts of a path between its slashes, without room of their own unless it is very deep.
fn in_parts<'p, T>(path: &'p str, then: impl FnOnce(&[&'p str]) -> T) -> T {
    let mut parts = [""; DEEP];
    let mut many = 0;
    for part in path.split('/') {
        let Some(slot) = parts.get_mut(many) else {
            return then(&path.split('/').collect::<Vec<&str>>());
        };
        *slot = part;
        many += 1;
    }
    then(parts.get(..many).unwrap_or_default())
}

/// Whether a CODEOWNERS pattern covers a file, as GitHub reads one: a pattern with a slash at its start or in its middle is matched from the root, any other at any depth; `*` stays within a folder and `**` crosses folders; a pattern ending in `/`, or naming a folder, covers everything in it, except one ending in `/*`, which covers only the files directly in it.
pub fn matches(pattern: &str, path: &str) -> bool {
    in_parts(path, |path| Matcher::of(pattern).covers(path))
}

/// The rule that decides who owns a file: the last one in the file whose pattern covers it.
pub fn owning<'r>(rules: &'r [FileRule], path: &str) -> Option<&'r FileRule> {
    rules.iter().rev().find(|r| matches(&r.pattern, path))
}

fn is_team(name: &str) -> bool {
    name.starts_with('@') && name.contains('/')
}

/// The people a CODEOWNERS file may name: by GitHub login and by email address, in lower case.
struct Known {
    logins: HashMap<String, Vec<AuthorId>>,
    emails: HashMap<String, Vec<AuthorId>>,
}

impl Known {
    fn to(names: &[String], index: &Index, login_of: &HashMap<AuthorId, String>) -> Known {
        let mut out = Known {
            logins: HashMap::new(),
            emails: HashMap::new(),
        };
        let people = || names.iter().filter(|n| !is_team(n));
        if people().any(|n| n.starts_with('@')) {
            for (&id, login) in login_of {
                out.logins.entry(login.to_lowercase()).or_default().push(id);
            }
        }
        if people().any(|n| !n.starts_with('@')) {
            for (id, a) in index.authors.iter().filter(|(_, a)| !a.email.is_empty()) {
                out.emails
                    .entry(a.email.to_lowercase())
                    .or_default()
                    .push(id);
            }
        }
        out
    }

    fn named(&self, name: &str) -> &[AuthorId] {
        let wanted = name.trim_start_matches('@').to_lowercase();
        let known = if name.starts_with('@') {
            &self.logins
        } else {
            &self.emails
        };
        known.get(&wanted).map_or(&[], Vec::as_slice)
    }
}

/// The rule that owns each file at HEAD, as a place in `rules` (`NONE` for a file no rule covers), by the file's place in the order of their paths, and the lists of owners the rules name in their order, with the list of each rule.
struct Owned<'r, 'i> {
    index: &'i Index,
    by_path: Arc<ByPath>,
    rule: Vec<u32>,
    rules: &'r [FileRule],
    lists: Vec<&'r [String]>,
    list_of: Vec<usize>,
}

fn path_at(index: &Index, row: u32) -> Cow<'_, str> {
    let head = index.head.get(row as usize);
    head.and_then(|h| index.paths.path(h.file))
        .map(String::from_utf8_lossy)
        .unwrap_or_default()
}

impl<'r, 'i> Owned<'r, 'i> {
    fn of(a: &Analysis<'i>, rules: &'r [FileRule]) -> Owned<'r, 'i> {
        let index = a.index();
        let matchers: Vec<Matcher<'_>> = rules.iter().map(|r| Matcher::of(&r.pattern)).collect();
        let all = matchers.iter().rposition(Matcher::covers_all);
        let after = all.map_or(0, |at| at + 1);
        let others = matchers.get(after..).unwrap_or_default();
        let otherwise = all.map_or(NONE, |at| at as u32);
        let rule_of = |path: &str| {
            in_parts(path, |path| others.iter().rposition(|m| m.covers(path)))
                .map_or(otherwise, |at| (after + at) as u32)
        };
        let by_path = ByPath::of(a);
        let rule = if others.is_empty() {
            vec![otherwise; by_path.rows.len()]
        } else {
            let rows = by_path.rows.par_iter().with_min_len(256);
            rows.map(|&row| rule_of(&path_at(index, row))).collect()
        };
        let mut lists: Vec<&[String]> = rules.iter().map(|r| r.owners.as_slice()).collect();
        lists.push(&[]);
        lists.sort_unstable();
        lists.dedup();
        let list_of = rules
            .iter()
            .map(|r| lists.partition_point(|l| *l < r.owners.as_slice()))
            .collect();
        Owned {
            index,
            by_path,
            rule,
            rules,
            lists,
            list_of,
        }
    }

    /// How many files each rule owns.
    fn covers(&self) -> Vec<u32> {
        let mut out = vec![0u32; self.rules.len()];
        for &rule in &self.rule {
            if let Some(n) = out.get_mut(rule as usize) {
                *n += 1;
            }
        }
        out
    }

    /// The owners most files in a folder have, the first list in order among equals; None for a folder with no file.
    fn folder(&self, dir: &str) -> Option<&'r [String]> {
        let rows = &self.by_path.rows;
        let path = |row: u32| path_at(self.index, row);
        let from = rows.partition_point(|&row| path(row).as_ref() < dir);
        let after = rows.get(from..)?;
        let inside = after.partition_point(|&row| path(row).starts_with(dir));
        let mut counts = vec![0u32; self.lists.len()];
        for &rule in self.rule.get(from..from + inside)? {
            let list = self.list_of.get(rule as usize).copied().unwrap_or(0);
            if let Some(n) = counts.get_mut(list) {
                *n += 1;
            }
        }
        let most = counts.iter().copied().max().filter(|&n| n > 0)?;
        let first = counts.iter().position(|&n| n == most)?;
        self.lists.get(first).copied()
    }
}

impl OwnersCompared {
    /// The repository's own CODEOWNERS file set against its history in one Window: the share of the files at HEAD a rule names an owner for, each owner the file names with whether they are still Active (teams cannot be checked), and the folders where the rules `codeowners` would write from the Window's commits share no one with the file. With no file, only the history's side.
    pub fn of(
        input: &Input<'_>,
        held: &impl Held,
        a: &Analysis<'_>,
        label: &str,
        file: Option<&OwnersFile>,
    ) -> OwnersCompared {
        let cx = input.context(label);
        let lasts = Lasts::of(input.index, input.mainline, input.anchor);
        OwnersCompared::with(a, &cx, &lasts, |w| Shared::of(held, w), file)
    }

    /// The same comparison from its parts: the Window's Analysis, the context people are drawn in (whose logins name them), where each person stands, and how a Window's Ownership is worked out.
    pub fn with<D: AsRef<[DirectoryOwnership]>>(
        a: &Analysis<'_>,
        cx: &api::Context<'_>,
        lasts: &Lasts,
        ownership: impl Fn(&Analysis<'_>) -> D,
        file: Option<&OwnersFile>,
    ) -> OwnersCompared {
        let index = a.index();
        let label = cx.window;
        let rules = file.map(|f| parse(&f.text)).unwrap_or_default();
        let owned = file.map(|_| Owned::of(a, &rules));
        let mut by_owner: HashMap<&str, u32> = HashMap::new();
        let mut covered = 0u32;
        let covers = owned.as_ref().map(Owned::covers).unwrap_or_default();
        for (rule, files) in rules.iter().zip(covers) {
            if !rule.owners.is_empty() {
                covered += files;
            }
            for owner in &rule.owners {
                *by_owner.entry(owner).or_insert(0) += files;
            }
        }
        let mut names: Vec<String> = rules
            .iter()
            .flat_map(|r| r.owners.iter().cloned())
            .collect();
        names.sort();
        names.dedup();
        let known = Known::to(&names, index, cx.login_of);
        let mut owners: Vec<NamedOwner> = names
            .into_iter()
            .map(|name| {
                let team = is_team(&name);
                let found = if team {
                    None
                } else {
                    let people = known.named(&name).iter().copied();
                    people.max_by_key(|&id| (lasts.last(id), std::cmp::Reverse(id.0)))
                };
                NamedOwner {
                    files: by_owner.get(name.as_str()).copied().unwrap_or(0),
                    person: found.map(|id| cx.person(index, id)),
                    state: found.map(|id| lasts.presence(id)),
                    last_commit: found.and_then(|id| lasts.last(id)),
                    team,
                    name,
                }
            })
            .collect();
        let rank = |o: &NamedOwner| match (o.team, o.state) {
            (false, Some(Presence::Gone)) => 0,
            (false, Some(Presence::Quiet)) => 1,
            (false, None) => 2,
            (false, Some(Presence::Active)) => 3,
            (true, _) => 4,
        };
        owners.sort_by(|x, y| {
            rank(x)
                .cmp(&rank(y))
                .then(y.files.cmp(&x.files))
                .then(x.name.cmp(&y.name))
        });
        let not_active = owners
            .iter()
            .filter(|o| matches!(o.state, Some(Presence::Quiet | Presence::Gone)))
            .count() as u32;
        let unknown = owners
            .iter()
            .filter(|o| !o.team && o.person.is_none())
            .count() as u32;
        let teams = owners.iter().filter(|o| o.team).count() as u32;
        let (history, basis) = codeowners::chosen(a, label, ownership, lasts, |id| {
            cx.login_of.get(&id).map(|l| format!("@{l}"))
        });
        let mut checked = 0u32;
        let mut folders_teams = 0u32;
        let mut disagree: Vec<FolderDisagrees> = Vec::new();
        if let Some(owned) = &owned {
            for r in &history {
                let dir = String::from_utf8_lossy(&r.dir).into_owned();
                let Some(said) = owned.folder(&dir) else {
                    continue;
                };
                let lower: Vec<String> = said.iter().map(|s| s.to_lowercase()).collect();
                let shared = r.names.iter().any(|n| lower.contains(&n.to_lowercase()));
                if !shared && said.iter().any(|s| is_team(s)) {
                    folders_teams += 1;
                    continue;
                }
                checked += 1;
                if !shared {
                    disagree.push(FolderDisagrees {
                        folder: if dir.is_empty() { "/".to_string() } else { dir },
                        file_owners: said.to_vec(),
                        history: r.people.iter().map(|&id| cx.person(index, id)).collect(),
                        history_names: r.names.clone(),
                    });
                }
            }
        }
        let disagree_total = disagree.len() as u32;
        disagree.truncate(LISTED);
        let head = index.head.iter();
        let files = head.filter(|h| index.paths.path_id(h.file).is_some()).count() as u32;
        OwnersCompared {
            window: label.to_string(),
            path: file.map(|f| f.path.clone()),
            rules: rules.len() as u32,
            files,
            covered,
            covered_share: if files == 0 {
                0.0
            } else {
                (f64::from(covered) / f64::from(files) * 1000.0).round() / 1000.0
            },
            named: owners.len() as u32,
            owners,
            not_active,
            unknown,
            teams,
            history_from: basis.from,
            folders_checked: checked,
            folders_teams,
            disagree,
            disagree_total,
        }
    }
}

/// The repository's CODEOWNERS file as a Gathered Section stored it: None when there is none, or when the answers hold no such Section.
pub fn from_answers(answers: &BTreeMap<String, Value>) -> Option<OwnersFile> {
    serde_json::from_value(answers.get(KEY)?.clone()).ok()
}

/// The comparison for every Window, as a Shared Report holds it, under `/api/codeowners/compare?window=`.
pub fn written(input: &Input<'_>, file: Option<&OwnersFile>) -> Vec<(String, Value)> {
    Span::EVERY
        .iter()
        .filter_map(|s| {
            let a = Analysis::on(
                input.index,
                input.mainline,
                s.window(input.anchor),
                input.options,
            );
            let compared = OwnersCompared::of(input, &super::Fresh, &a, s.label(), file);
            let asked = super::Asked::from([("window".to_string(), s.label().to_string())]);
            Some((
                super::key_of(COMPARE_PATH, &asked),
                serde_json::to_value(compared).ok()?,
            ))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use commitscape_core::Index;
    use commitscape_metrics::{Options, Window};

    use super::super::scripted::{input, Script, ANCHOR, ANN, BOB, CAT, DAN};
    use super::super::Fresh;
    use super::*;

    #[test]
    fn patterns_match_as_github_reads_them() {
        assert!(matches("*", "src/a.rs"));
        assert!(matches("*.rs", "src/deep/a.rs"));
        assert!(!matches("*.rs", "src/a.ts"));
        assert!(matches("/src/", "src/a.rs"));
        assert!(!matches("/src/", "lib/src/a.rs"));
        assert!(matches("src/", "lib/src/a.rs"));
        assert!(matches("docs/*", "docs/a.md"));
        assert!(!matches("docs/*", "docs/deep/a.md"));
        assert!(matches("/docs", "docs/deep/a.md"));
        assert!(matches("**/logs", "a/b/logs/x.txt"));
        assert!(matches("/a/**/z.rs", "a/b/c/z.rs"));
        assert!(!matches("/src/core/", "src/main.rs"));
    }

    #[test]
    fn the_last_rule_that_matches_owns_and_comments_are_left_out() {
        let rules = parse("# owners\n* @ann\n\n/src/core/ @bob @org/team # core\n/docs/\n");
        assert_eq!(rules.len(), 3);
        assert_eq!(rules[1].owners, ["@bob", "@org/team"]);
        assert_eq!(owning(&rules, "src/core/c.rs").map(|r| r.line), Some(4));
        assert_eq!(owning(&rules, "src/main.rs").map(|r| r.line), Some(2));
        assert!(owning(&rules, "docs/guide.rs").is_some_and(|r| r.owners.is_empty()));
    }

    fn index() -> Index {
        Script::new()
            .commits(6, 400, DAN, &["src/main.rs"])
            .commits(10, 60, ANN, &["src/parser/p.rs"])
            .commits(6, 40, ANN, &["src/core/c.rs"])
            .commits(4, 30, BOB, &["src/core/c.rs"])
            .commits(10, 20, CAT, &["docs/guide.rs"])
            .index()
    }

    const LOGINS: [((&str, &str), &str); 3] = [(ANN, "ann"), (BOB, "bob"), (DAN, "dan")];

    #[test]
    fn coverage_owners_gone_and_folders_that_disagree_are_counted() {
        let index = index();
        let a = Analysis::new(&index, Window::all(ANCHOR), Options::default());
        let file = OwnersFile {
            path: ".github/CODEOWNERS".to_string(),
            text: "/src/ @dan\n/docs/ @org/docs\n/src/core/ @nobody\n".to_string(),
        };
        let c = OwnersCompared::of(&input(&index, &LOGINS), &Fresh, &a, "all", Some(&file));
        assert_eq!(c.files, 4);
        assert_eq!(c.covered, 4);
        assert_eq!(c.rules, 3);
        let dan = c.owners.iter().find(|o| o.name == "@dan").expect("dan");
        assert_eq!(dan.state, Some(Presence::Gone));
        assert_eq!(c.not_active, 1);
        assert_eq!(c.unknown, 1);
        assert_eq!(c.teams, 1);
        assert_eq!(c.owners[0].name, "@dan");
        assert!(c.disagree.iter().any(|d| d.folder == "src/core/"));
        assert!(c.disagree.iter().all(|d| !d.folder.starts_with("docs")));
        let none = OwnersCompared::of(&input(&index, &LOGINS), &Fresh, &a, "all", None);
        assert_eq!(none.path, None);
        assert_eq!(none.covered, 0);
        assert!(none.disagree.is_empty());
    }

    #[test]
    fn files_and_folders_have_the_owners_each_path_alone_gives() {
        const PATTERNS: [&str; 16] = [
            "*",
            "*.rs",
            "/src/",
            "src/",
            "docs/*",
            "/docs",
            "**/deep",
            "/src/**/c.rs",
            "**",
            "/*",
            "*/",
            "a?.md",
            "/",
            "lib",
            "/src/core/c.rs",
            "**/",
        ];
        const OWNERS: [&str; 3] = ["", " @ann", " @bob @ann"];
        let deep = format!("{}z.rs", "deep/".repeat(DEEP + 2));
        let paths = [
            "a.rs",
            "ab.md",
            "src/main.rs",
            "src/core/c.rs",
            "src/core/deep/c.rs",
            "src-gen/x.rs",
            "docs/guide.md",
            "docs/deep/ab.md",
            "lib/src/a.rs",
            deep.as_str(),
        ];
        let index = Script::new().commits(1, 5, ANN, &paths).index();
        let a = Analysis::new(&index, Window::all(ANCHOR), Options::default());
        for seed in 0..600usize {
            let text: String = (0..seed % 6)
                .map(|n| {
                    let pattern = PATTERNS[(seed / 6 + n * (seed % 7 + 1)) % PATTERNS.len()];
                    format!("{pattern}{}\n", OWNERS[(seed + n) % OWNERS.len()])
                })
                .collect();
            let rules = parse(&text);
            let owned = Owned::of(&a, &rules);
            let line = |path: &str| owning(&rules, path).map(|r| r.line);
            let covers: Vec<u32> = rules
                .iter()
                .map(|r| paths.iter().filter(|p| line(p) == Some(r.line)).count() as u32)
                .collect();
            assert_eq!(owned.covers(), covers, "{text}");
            for dir in ["", "src/", "src/core/", "docs/", "deep/", "lib/src/", "none/"] {
                let mut by: BTreeMap<&[String], u32> = BTreeMap::new();
                for path in paths.iter().filter(|p| p.starts_with(dir)) {
                    let owners = owning(&rules, path).map_or(&[][..], |r| r.owners.as_slice());
                    *by.entry(owners).or_default() += 1;
                }
                let most = by.values().copied().max();
                let first = by.into_iter().find(|(_, n)| Some(*n) == most);
                assert_eq!(owned.folder(dir), first.map(|(o, _)| o), "{dir} of {text}");
            }
        }
    }
}
