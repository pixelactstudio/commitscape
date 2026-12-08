use std::collections::HashSet;

use commitscape_core::AuthorId;
use commitscape_metrics::{Analysis, DirectoryOwnership};
use serde::Serialize;

use super::{active, Held, Input};
use crate::api;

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
    pub lists: crate::lists::Lists,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct OwnerRule {
    pub pattern: String,
    pub owners: Vec<api::PersonRef>,
}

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
    d.owners
        .iter()
        .filter(|o| active.contains(&o.author))
        .filter(|o| f64::from(o.commits) >= MIN_SHARE * f64::from(d.commits))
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
    let parent_names = |r: &Rule| {
        listed
            .iter()
            .filter(|p| p.dir.len() < r.dir.len() && r.dir.starts_with(&p.dir))
            .max_by_key(|p| p.dir.len())
            .map(|p| p.names.clone())
    };
    let dropped: Vec<bool> = listed
        .iter()
        .map(|r| parent_names(r).as_ref() == Some(&r.names))
        .collect();
    listed
        .into_iter()
        .zip(dropped)
        .filter_map(|(r, d)| (!d).then_some(r))
        .collect()
}

/// A CODEOWNERS file of the rules, with a header saying how they were chosen and how people without a GitHub login are written.
pub fn text(window: &str, emails: bool, rules: &[Rule]) -> String {
    let who = if emails {
        "People without a GitHub login are named by their email address."
    } else {
        "People without a GitHub login are left out."
    };
    let commits = match window {
        "30d" => "the last 30 days",
        "90d" => "the last 90 days",
        "1y" => "the last year",
        "all" => "the whole history",
        other => other,
    };
    let mut out = format!(
        "# Written by commitscape codeowners from the commits of {commits}.\n\
         # Each folder with at least {MIN_COMMITS} commits is owned by its Active people with at least {}% of them, at most {MAX_OWNERS}.\n\
         # {who}\n",
        (MIN_SHARE * 100.0).round()
    );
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

impl CodeOwners {
    /// A CODEOWNERS file for one Window, naming people by GitHub login only: a Pack holds no email addresses.
    pub fn of(input: &Input<'_>, held: &impl Held, a: &Analysis<'_>, label: &str) -> CodeOwners {
        let index = input.index;
        let cx = input.context(label);
        let active = active(index, input.mainline, input.anchor);
        let shared = held.shared(a);
        let rules = rules(&shared.ownership.directories, &active, |id| {
            input.login_of.get(&id).map(|l| format!("@{l}"))
        });
        CodeOwners {
            window: label.to_string(),
            text: text(label, false, &rules),
            rules: rules
                .iter()
                .map(|r| OwnerRule {
                    pattern: r.pattern.clone(),
                    owners: r.people.iter().map(|&id| cx.person(index, id)).collect(),
                })
                .collect(),
            lists: crate::lists::Lists::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use commitscape_core::Index;
    use commitscape_metrics::{Options, Span, Window};

    use super::super::scripted::{id_of, input, Script, ANCHOR, ANN, BOB, CAT, DAN};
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
        let text = text("all", true, &found);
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
    fn a_pattern_is_the_folder_from_the_root() {
        assert_eq!(pattern_of(b""), "*");
        assert_eq!(pattern_of(b"src/parser/"), "/src/parser/");
        assert_eq!(pattern_of(b"my docs/"), "/my\\ docs/");
    }
}
