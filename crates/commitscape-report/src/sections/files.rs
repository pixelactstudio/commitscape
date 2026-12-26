use std::collections::{HashMap, HashSet};

use commitscape_core::{AuthorId, CommitKind, FileId};
use commitscape_metrics::{Analysis, Owner};
use serde::Serialize;

use super::risk::{hot, owner_share, summary::main_owners_counted, OwnerShare};
use super::Input;
use crate::api::{class_word, role_word};
use crate::lists::Lists;
use crate::presence::Lasts;

pub const PATH: &str = "/api/files";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FileTable {
    pub window: String,
    pub files: Vec<FileRow>,
    pub basis: FilesBasis,
    pub lists: Lists,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FilesBasis {
    pub files: u32,
    pub lines: u64,
    pub changed: u32,
    pub hotspots: u32,
    pub commits: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FileRow {
    pub path: String,
    pub role: String,
    pub class: String,
    pub lines: u32,
    pub complexity: Option<u32>,
    pub complexity_mean: Option<f64>,
    pub churn: u32,
    pub fixes: u32,
    pub authors: u32,
    pub first_seen: Option<i64>,
    pub last_touched: Option<i64>,
    pub hot: bool,
    pub owner: Option<OwnerShare>,
}

#[derive(Default)]
struct Touched {
    fixes: u32,
    authors: HashSet<AuthorId>,
}

fn touched(a: &Analysis<'_>) -> HashMap<FileId, Touched> {
    let index = a.index();
    let options = a.options();
    let mut out: HashMap<FileId, Touched> = HashMap::new();
    for c in a.window_commits() {
        if c.is_merge() || options.is_bulk(c) {
            continue;
        }
        let fix = c.kind == CommitKind::Fix;
        let person = a.person_of(c);
        for ch in index.changes_of(c) {
            let t = out.entry(ch.file).or_default();
            t.fixes += u32::from(fix);
            if let Some(p) = person {
                t.authors.insert(p);
            }
        }
    }
    out
}

impl FileTable {
    /// The file table of one Window: one row per file at HEAD with its Role, class, lines and Complexity, its Churn, fix commits and authors in the Window, when the Mainline first and last changed it, whether it is a Hotspot, and its main owner over the whole history with whether they are Active, Quiet or Gone at the Window's end; busiest first.
    pub fn of(input: &Input<'_>, a: &Analysis<'_>, label: &str) -> FileTable {
        let index = input.index;
        let cx = input.context(label);
        let lasts = Lasts::of(index, input.mainline, a.window().to);
        let hot: HashSet<FileId> = hot(a).found.iter().map(|h| h.file).collect();
        let owners = main_owners_counted(a, None);
        let touched = touched(a);
        let mut files: Vec<FileRow> = index
            .head
            .iter()
            .map(|h| {
                let path = index.paths.path(h.file).unwrap_or_default();
                let code = h.class.is_code();
                let t = touched.get(&h.file);
                let history = a.history_of(h.file);
                FileRow {
                    path: String::from_utf8_lossy(path).into_owned(),
                    role: role_word(path),
                    class: class_word(h.class).to_string(),
                    lines: h.loc,
                    complexity: code.then_some(h.indent_levels),
                    complexity_mean: code
                        .then(|| (f64::from(h.indent_mean) * 100.0).round() / 100.0),
                    churn: a.churn_of(h.file),
                    fixes: t.map_or(0, |t| t.fixes),
                    authors: t.map_or(0, |t| t.authors.len() as u32),
                    first_seen: history.map(|x| x.first_seen),
                    last_touched: history.map(|x| x.last_touched),
                    hot: hot.contains(&h.file),
                    owner: owners.get(&h.file).map(|o| {
                        owner_share(
                            index,
                            &cx,
                            &Owner {
                                author: o.author,
                                commits: o.commits,
                            },
                            o.of,
                            &lasts,
                        )
                    }),
                }
            })
            .collect();
        files.sort_by(|x, y| {
            y.churn
                .cmp(&x.churn)
                .then(y.lines.cmp(&x.lines))
                .then_with(|| x.path.cmp(&y.path))
        });
        let basis = FilesBasis {
            files: files.len() as u32,
            lines: files.iter().map(|f| u64::from(f.lines)).sum(),
            changed: files.iter().filter(|f| f.churn > 0).count() as u32,
            hotspots: files.iter().filter(|f| f.hot && f.role == "code").count() as u32,
            commits: a.commit_count(),
        };
        FileTable {
            window: label.to_string(),
            files,
            basis,
            lists: Lists::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use super::*;
    use crate::presence::Presence;
    use crate::sections::scripted::{self, Script, ANCHOR, ANN, BOB, DAY};
    use commitscape_metrics::{Options, Window};

    #[test]
    fn every_file_at_head_says_its_churn_fixes_authors_and_main_owner() {
        let index = Script::new()
            .commits(6, 600, ANN, &["src/a.rs"])
            .commits_saying(2, 20, BOB, &["src/a.rs", "docs/b.md"], "fix: the thing")
            .text("src/a.rs", "fn a() {\n    if x {\n        y();\n    }\n}\n")
            .lines("docs/b.md", 4)
            .index();
        let input = scripted::input(&index, &[]);
        let a = Analysis::on(&index, &[], Window::last(365, ANCHOR), Options::default());
        let table = FileTable::of(&input, &a, "1y");
        let row = |p: &str| table.files.iter().find(|f| f.path == p).cloned();
        let code = row("src/a.rs").expect("a row for src/a.rs");
        assert_eq!(table.files[0].path, "src/a.rs");
        assert_eq!((code.churn, code.fixes, code.authors), (2, 2, 1));
        assert_eq!(
            (code.role.as_str(), code.class.as_str()),
            ("code", "source")
        );
        assert_eq!(code.complexity, Some(4));
        assert_eq!(code.first_seen, Some(ANCHOR - 600 * DAY));
        assert_eq!(code.last_touched, Some(ANCHOR - 19 * DAY));
        let owner = code.owner.expect("a main owner");
        assert_eq!(owner.person.name, "Ann");
        assert_eq!((owner.commits, owner.share), (6, 0.75));
        assert_eq!(owner.state, Presence::Gone);
        let docs = row("docs/b.md").expect("a row for docs/b.md");
        assert_eq!((docs.role.as_str(), docs.complexity), ("docs", None));
        assert_eq!(docs.owner.map(|o| o.state), Some(Presence::Active));
        assert_eq!(table.basis.files, 2);
        assert_eq!(table.basis.changed, 2);
    }
}
