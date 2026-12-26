use std::collections::HashSet;
use std::sync::Arc;

use commitscape_core::{civil_from_unix, AuthorId};
use commitscape_metrics::{Analysis, DirectoryOwnership, Span, Window};
use serde::Serialize;

use super::{Held, Input};
use crate::api;
use crate::lists::{cuts_lists, reads_rows, Lists};
use crate::presence::{Lasts, ACTIVE_DAYS};

pub const PATH: &str = "/api/codeowners";

pub const MIN_COMMITS: u32 = 10;

pub const MIN_SHARE: f64 = 0.2;

pub const MAX_OWNERS: usize = 3;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CodeOwners {
    pub window: String,
    pub text: String,
    pub rules: Vec<OwnerRule>,
    pub basis: CodeOwnersBasis,
    pub lists: Lists,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CodeOwnersBasis {
    pub window: String,
    pub from: String,
    pub fell_back: bool,
    pub commits: u32,
    pub folders: u32,
    pub min_commits: u32,
    pub min_share: f64,
    pub max_owners: u32,
    pub active_days: u32,
    pub active: u32,
    pub last_commit: Option<i64>,
    pub why_none: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct OwnerRule {
    pub pattern: String,
    pub owners: Vec<api::PersonRef>,
}

reads_rows! {
    OwnerRule: [], [];
}

cuts_lists!(CodeOwners: rules);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rule {
    pub dir: Vec<u8>,
    pub pattern: String,
    pub people: Vec<AuthorId>,
    pub names: Vec<String>,
}

/// A folder as a CODEOWNERS pattern: `*` for the root, else `/folder/`, with spaces escaped.
pub fn pattern_of(dir: &[u8]) -> String {
    if dir.is_empty() {
        "*".to_string()
    } else {
        format!("/{}", String::from_utf8_lossy(dir).replace(' ', "\\ "))
    }
}

fn owners_of(
    d: &DirectoryOwnership,
    active: &HashSet<AuthorId>,
    name: &impl Fn(AuthorId) -> Option<String>,
) -> Vec<(AuthorId, String)> {
    let least = MIN_SHARE * f64::from(d.commits);
    d.owners
        .iter()
        .take_while(|o| f64::from(o.commits) >= least)
        .filter(|o| active.contains(&o.author))
        .filter_map(|o| Some((o.author, name(o.author)?)))
        .take(MAX_OWNERS)
        .collect()
}

/// The CODEOWNERS rules of a Window's Ownership: one per folder with at least 10 commits, owned by its Active people with at least 20% of them (at most 3, each named by `name`, and left out when it gives none), a rule with no owner or with the same owners as its nearest listed parent dropped, parents first.
pub fn rules(
    directories: &[DirectoryOwnership],
    active: &HashSet<AuthorId>,
    name: impl Fn(AuthorId) -> Option<String>,
) -> Vec<Rule> {
    let mut listed: Vec<Rule> = directories
        .iter()
        .filter(|d| d.commits >= MIN_COMMITS)
        .filter_map(|d| {
            let owners = owners_of(d, active, &name);
            (!owners.is_empty()).then(|| Rule {
                dir: d.dir.clone(),
                pattern: pattern_of(&d.dir),
                people: owners.iter().map(|o| o.0).collect(),
                names: owners.into_iter().map(|o| o.1).collect(),
            })
        })
        .collect();
    listed.sort_by(|a, b| a.dir.cmp(&b.dir));
    let mut around: Vec<usize> = Vec::new();
    let mut kept: Vec<bool> = Vec::with_capacity(listed.len());
    for (n, rule) in listed.iter().enumerate() {
        let outer = loop {
            match around.last().and_then(|&o| listed.get(o)) {
                Some(outer) if !rule.dir.starts_with(&outer.dir) => around.pop(),
                outer => break outer,
            };
        };
        kept.push(outer.is_none_or(|o| o.names != rule.names));
        around.push(n);
    }
    let mut kept = kept.into_iter();
    listed.retain(|_| kept.next().unwrap_or(true));
    listed
}

fn day(time: i64) -> String {
    let (y, m, d) = civil_from_unix(time);
    format!("{y:04}-{m:02}-{d:02}")
}

fn window_words(window: &str) -> &str {
    match window {
        "30d" => "the last 30 days",
        "90d" => "the last 90 days",
        "1y" => "the last year",
        "all" => "the whole history",
        other => other,
    }
}

/// The CODEOWNERS rules of a Window, falling back to the whole history when no folder has 10 commits in it, and the basis: what the Window held, which history the rules come from, and why there are none when there are none.
pub fn chosen<D: AsRef<[DirectoryOwnership]>>(
    a: &Analysis<'_>,
    label: &str,
    ownership: impl Fn(&Analysis<'_>) -> D,
    lasts: &Lasts,
    name: impl Fn(AuthorId) -> Option<String>,
) -> (Vec<Rule>, CodeOwnersBasis) {
    let index = a.index();
    let active = lasts.active(index);
    let enough = |dirs: &D| {
        let dirs = dirs.as_ref().iter();
        dirs.filter(|d| d.commits >= MIN_COMMITS).count() as u32
    };
    let asked = ownership(a);
    let fall_back = enough(&asked) == 0 && a.window().from.is_some();
    let (directories, from) = if fall_back {
        let whole = a.over(Window::all(a.window().to));
        (ownership(&whole), Span::All.label().to_string())
    } else {
        (asked, label.to_string())
    };
    let found = rules(directories.as_ref(), &active, &name);
    let folders = enough(&directories);
    let newest = a.until().end.checked_sub(1);
    let last_commit = newest.and_then(|p| a.track().time.get(p).copied());
    let why_none = found.is_empty().then(|| {
        if folders == 0 {
            format!("no folder has {MIN_COMMITS} commits in {}", window_words(&from))
        } else if active.is_empty() {
            match last_commit {
                Some(t) => format!(
                    "nobody is Active (a commit in the {ACTIVE_DAYS} days up to {}): the newest commit is from {}",
                    day(lasts.anchor),
                    day(t)
                ),
                None => "nobody is Active".to_string(),
            }
        } else {
            format!(
                "no Active person with a name to write holds {}% of a folder's commits",
                (MIN_SHARE * 100.0).round()
            )
        }
    });
    let basis = CodeOwnersBasis {
        window: label.to_string(),
        from,
        fell_back: fall_back,
        commits: a.commits().counted as u32,
        folders,
        min_commits: MIN_COMMITS,
        min_share: MIN_SHARE,
        max_owners: MAX_OWNERS as u32,
        active_days: ACTIVE_DAYS as u32,
        active: active.len() as u32,
        last_commit,
        why_none,
    };
    (found, basis)
}

/// A CODEOWNERS file of the rules, with a header saying which commits chose them, how, why there are none when there are none, and how people without a GitHub login are written.
pub fn text(basis: &CodeOwnersBasis, emails: bool, rules: &[Rule]) -> String {
    let who = if emails {
        "People without a GitHub login are named by their email address."
    } else {
        "People without a GitHub login are left out."
    };
    let mut out = format!(
        "# Written by commitscape codeowners from the commits of {}.\n",
        window_words(&basis.from)
    );
    if basis.fell_back {
        out.push_str(&format!(
            "# {} had {} {}, too few for any folder to reach {MIN_COMMITS}, so the rules come from the whole history.\n",
            capital(window_words(&basis.window)),
            basis.commits,
            if basis.commits == 1 { "commit" } else { "commits" }
        ));
    }
    out.push_str(&format!(
        "# Each folder with at least {MIN_COMMITS} commits is owned by its Active people (a commit in the last {ACTIVE_DAYS} days) with at least {}% of them, at most {MAX_OWNERS}.\n# {who}\n",
        (MIN_SHARE * 100.0).round()
    ));
    if let Some(why) = &basis.why_none {
        out.push_str(&format!("# No rule: {why}.\n"));
    }
    if !rules.is_empty() {
        out.push('\n');
    }
    for r in rules {
        out.push_str(&r.pattern);
        for n in &r.names {
            out.push(' ');
            out.push_str(n);
        }
        out.push('\n');
    }
    out
}

fn capital(text: &str) -> String {
    let mut chars = text.chars();
    match chars.next() {
        Some(c) => c.to_uppercase().chain(chars).collect(),
        None => String::new(),
    }
}

/// The folders of a Window's Ownership as they are shared by its answers.
pub(super) struct Shared(Arc<api::Shared>);

impl Shared {
    pub(super) fn of(held: &impl Held, a: &Analysis<'_>) -> Shared {
        let shared = held.shared(a);
        shared.ownership(a);
        Shared(shared)
    }
}

impl AsRef<[DirectoryOwnership]> for Shared {
    fn as_ref(&self) -> &[DirectoryOwnership] {
        self.0.directories()
    }
}

impl CodeOwners {
    /// A CODEOWNERS file for one Window, falling back to the whole history when the Window has too few commits, naming people by GitHub login only: a Pack holds no email addresses.
    pub fn of(input: &Input<'_>, held: &impl Held, a: &Analysis<'_>, label: &str) -> CodeOwners {
        let index = input.index;
        let cx = input.context(label);
        let lasts = Lasts::of(index, input.mainline, input.anchor);
        let (rules, basis) = chosen(
            a,
            label,
            |w| Shared::of(held, w),
            &lasts,
            |id| input.login_of.get(&id).map(|l| format!("@{l}")),
        );
        CodeOwners {
            window: label.to_string(),
            text: text(&basis, false, &rules),
            rules: rules
                .iter()
                .map(|r| OwnerRule {
                    pattern: r.pattern.clone(),
                    owners: r.people.iter().map(|&id| cx.person(index, id)).collect(),
                })
                .collect(),
            basis,
            lists: Lists::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use commitscape_core::Index;
    use commitscape_metrics::{Options, Span, Window};

    use super::super::active;
    use super::super::scripted::{id_of, input, Script, ANCHOR, ANN, BOB, CAT, DAN, DAY};
    use super::super::Fresh;
    use super::*;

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

    fn lines(text: &str) -> Vec<&str> {
        text.lines()
            .filter(|l| !l.starts_with('#') && !l.is_empty())
            .collect()
    }

    #[test]
    fn the_section_names_logins_only_drops_rules_equal_to_their_parent_and_writes_parents_first() {
        let index = index();
        let a = Analysis::new(&index, Window::all(ANCHOR), Options::default());
        let c = CodeOwners::of(&input(&index, &LOGINS), &Fresh, &a, "all");
        assert_eq!(lines(&c.text), ["* @ann", "/src/core/ @ann @bob"]);
        assert!(c
            .text
            .contains("People without a GitHub login are left out."));
        assert!(!c.text.contains("example.com"));
        let patterns: Vec<&str> = c.rules.iter().map(|r| r.pattern.as_str()).collect();
        assert_eq!(patterns, ["*", "/src/core/"]);
        let core: Vec<&str> = c.rules[1].owners.iter().map(|p| p.name.as_str()).collect();
        assert_eq!(core, ["Ann", "Bob"]);
    }

    #[test]
    fn with_email_addresses_people_without_a_login_are_named_and_their_folders_kept() {
        let index = index();
        let a = Analysis::new(&index, Span::All.window(ANCHOR), Options::default());
        let login: std::collections::HashMap<AuthorId, &str> =
            LOGINS.iter().map(|&(w, l)| (id_of(&index, w), l)).collect();
        let name = |id: AuthorId| {
            login
                .get(&id)
                .map(|l| format!("@{l}"))
                .or_else(|| index.authors.get(id).map(|a| a.email.to_string()))
        };
        let found = rules(
            &a.ownership().directories,
            &active(&index, &[], ANCHOR),
            name,
        );
        let basis = CodeOwnersBasis {
            window: "all".into(),
            from: "all".into(),
            fell_back: false,
            commits: 0,
            folders: 0,
            min_commits: MIN_COMMITS,
            min_share: MIN_SHARE,
            max_owners: 3,
            active_days: 180,
            active: 0,
            last_commit: None,
            why_none: None,
        };
        let text = text(&basis, true, &found);
        assert_eq!(
            lines(&text),
            [
                "* @ann cat@example.com",
                "/docs/ cat@example.com",
                "/src/ @ann",
                "/src/core/ @ann @bob"
            ]
        );
        assert!(text.contains("named by their email address"));
    }

    #[test]
    fn owners_are_active_hold_a_fifth_of_the_commits_and_are_at_most_three() {
        let index = Script::new()
            .commits(9, 50, ANN, &["lib/a.rs"])
            .commits(8, 40, BOB, &["lib/a.rs"])
            .commits(7, 30, CAT, &["lib/a.rs"])
            .commits(6, 20, ("Eve", "eve@example.com"), &["lib/a.rs"])
            .index();
        let a = Analysis::new(&index, Window::all(ANCHOR), Options::default());
        let ownership = a.ownership();
        let named = rules(&ownership.directories, &active(&index, &[], ANCHOR), |id| {
            index.authors.get(id).map(|a| a.name.to_string())
        });
        assert_eq!(named.len(), 1);
        assert_eq!(named[0].pattern, "*");
        assert_eq!(named[0].names, ["Ann", "Bob", "Cat"]);
        let at_most_one = rules(&ownership.directories, &active(&index, &[], ANCHOR), |id| {
            (id == id_of(&index, CAT)).then(|| "cat".to_string())
        });
        assert_eq!(at_most_one[0].names, ["cat"]);
    }

    #[test]
    fn a_window_with_too_few_commits_falls_back_to_the_whole_history_and_says_so() {
        let index = Script::new()
            .commits(12, 150, ANN, &["src/a.rs"])
            .commit(5, BOB, &["src/b.rs"])
            .index();
        let a = Analysis::new(&index, Span::Month.window(ANCHOR), Options::default());
        let c = CodeOwners::of(&input(&index, &LOGINS), &Fresh, &a, "30d");
        assert!(c.basis.fell_back);
        assert_eq!(c.basis.from, "all");
        assert_eq!(c.basis.window, "30d");
        assert_eq!(c.basis.commits, 1);
        assert_eq!(c.basis.folders, 2);
        assert_eq!(c.basis.why_none, None);
        assert_eq!(lines(&c.text), ["* @ann"]);
        assert!(c.text.contains("from the commits of the whole history"));
        assert!(c
            .text
            .contains("# The last 30 days had 1 commit, too few for any folder to reach 10, so the rules come from the whole history."));
        let year = Analysis::new(&index, Span::Year.window(ANCHOR), Options::default());
        let kept = CodeOwners::of(&input(&index, &LOGINS), &Fresh, &year, "1y");
        assert!(!kept.basis.fell_back);
        assert_eq!(kept.basis.from, "1y");
    }

    #[test]
    fn with_nobody_active_the_file_says_why_it_has_no_rule() {
        let index = Script::new().commits(20, 250, ANN, &["src/a.rs"]).index();
        let a = Analysis::new(&index, Span::Year.window(ANCHOR), Options::default());
        let c = CodeOwners::of(&input(&index, &LOGINS), &Fresh, &a, "1y");
        assert!(c.rules.is_empty());
        assert_eq!(c.basis.active, 0);
        assert_eq!(c.basis.last_commit, Some(ANCHOR - 231 * DAY));
        let why = c.basis.why_none.clone().unwrap_or_default();
        assert!(why.starts_with("nobody is Active"), "{why}");
        assert!(c.text.contains("# No rule: nobody is Active"));
        let empty = Script::new().commits(3, 20, ANN, &["src/a.rs"]).index();
        let a = Analysis::new(&empty, Span::All.window(ANCHOR), Options::default());
        let c = CodeOwners::of(&input(&empty, &LOGINS), &Fresh, &a, "all");
        assert!(!c.basis.fell_back);
        assert_eq!(
            c.basis.why_none.as_deref(),
            Some("no folder has 10 commits in the whole history")
        );
    }

    #[test]
    fn a_pattern_is_the_folder_from_the_root() {
        assert_eq!(pattern_of(b""), "*");
        assert_eq!(pattern_of(b"src/parser/"), "/src/parser/");
        assert_eq!(pattern_of(b"my docs/"), "/my\\ docs/");
    }
}
