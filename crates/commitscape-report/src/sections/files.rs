use std::cmp::{Ordering, Reverse};
use std::sync::Arc;

use commitscape_core::{CommitKind, HeadFile, Role};
use commitscape_metrics::facts::Track;
use commitscape_metrics::{Analysis, Owner};
use rayon::prelude::*;
use serde::Serialize;
use serde_json::Value;

use super::risk::{hot, owner_share, MainOwners, OwnerShare};
use super::Input;
use crate::api::{class_word, Context};
use crate::lists::{Cutter, Lists, Row};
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

/// HEAD's rows in the order of their paths, and the place each has in it.
pub(super) struct ByPath {
    pub(super) rows: Vec<u32>,
    places: Vec<u32>,
}

fn text_order(a: &[u8], b: &[u8]) -> Ordering {
    if a.is_ascii() && b.is_ascii() {
        return a.cmp(b);
    }
    String::from_utf8_lossy(a).cmp(&String::from_utf8_lossy(b))
}

impl ByPath {
    /// The order of HEAD's paths, worked out once.
    pub(super) fn of(a: &Analysis<'_>) -> Arc<ByPath> {
        a.facts().keep(|| {
            let index = a.index();
            let path = |row: u32| {
                let head = index.head.get(row as usize);
                head.and_then(|h| index.paths.path(h.file))
                    .unwrap_or_default()
            };
            let mut rows: Vec<u32> = (0..index.head.len() as u32).collect();
            rows.par_sort_unstable_by(|&x, &y| text_order(path(x), path(y)).then(x.cmp(&y)));
            let mut places = vec![0; rows.len()];
            for (place, &row) in (0u32..).zip(&rows) {
                if let Some(slot) = places.get_mut(row as usize) {
                    *slot = place;
                }
            }
            ByPath { rows, places }
        })
    }
}

struct Source<'s> {
    a: &'s Analysis<'s>,
    cx: &'s Context<'s>,
    lasts: Lasts,
    owners: Arc<MainOwners>,
    hot: Vec<bool>,
}

struct Listed<'s> {
    from: &'s Source<'s>,
    head: &'s HeadFile,
    churn: u32,
    place: u32,
}

impl Listed<'_> {
    fn path(&self) -> &[u8] {
        let paths = &self.from.a.index().paths;
        paths.path(self.head.file).unwrap_or_default()
    }

    fn role(&self) -> Role {
        self.from.a.files().role_of(self.head.file)
    }

    fn is_hot(&self) -> bool {
        let hot = self.from.hot.get(self.head.file.idx());
        hot.copied().unwrap_or(false)
    }

    /// How many of the changes the Window's counted commits made to the file were fixes, and how many people made those commits.
    fn touched(&self) -> (u32, u32) {
        let a = self.from.a;
        let track = a.track();
        let mut fixes = 0;
        let mut people: Vec<u32> = Vec::new();
        for &p in a.by_file().within(self.head.file.idx(), a.span()) {
            let p = p as usize;
            if !track.is_counted(p) {
                continue;
            }
            fixes += u32::from(track.kind.get(p) == Some(&(CommitKind::Fix as u8)));
            let person = track.who.get(p).and_then(|&w| Track::person(w));
            people.extend(person.map(|id| id.0));
        }
        people.sort_unstable();
        people.dedup();
        (fixes, people.len() as u32)
    }

    fn row(&self) -> FileRow {
        let (h, from) = (self.head, self.from);
        let code = h.class.is_code();
        let history = from.a.history_of(h.file);
        let (fixes, authors) = self.touched();
        FileRow {
            path: String::from_utf8_lossy(self.path()).into_owned(),
            role: self.role().word().to_string(),
            class: class_word(h.class).to_string(),
            lines: h.loc,
            complexity: code.then_some(h.indent_levels),
            complexity_mean: code.then(|| (f64::from(h.indent_mean) * 100.0).round() / 100.0),
            churn: self.churn,
            fixes,
            authors,
            first_seen: history.map(|x| x.first_seen),
            last_touched: history.map(|x| x.last_touched),
            hot: self.is_hot(),
            owner: from.owners.get(h.file).map(|o| {
                let owner = Owner {
                    author: o.author,
                    commits: o.commits,
                };
                owner_share(from.a.index(), from.cx, &owner, o.of, &from.lasts)
            }),
        }
    }
}

impl Row for Listed<'_> {
    fn json(&self) -> Value {
        serde_json::to_value(self.row()).unwrap_or_default()
    }

    fn is_under(&self, prefix: &str) -> bool {
        String::from_utf8_lossy(self.path()).starts_with(prefix)
    }

    fn roles(&self) -> [Option<Role>; 2] {
        [Some(self.role()), None]
    }
}

impl FileTable {
    /// The file table of one Window: one row per file at HEAD with its Role, class, lines and Complexity, its Churn, fix commits and authors in the Window, when the Mainline first and last changed it, whether it is a Hotspot, and its main owner over the whole history with whether they are Active, Quiet or Gone at the Window's end; busiest first.
    pub fn of(input: &Input<'_>, a: &Analysis<'_>, label: &str) -> FileTable {
        FileTable::page(input, a, label, None)
    }

    /// The same table with only the rows of the page a cutter shows: no other is worked out whole.
    pub fn page(
        input: &Input<'_>,
        a: &Analysis<'_>,
        label: &str,
        cutter: Option<&Cutter<'_>>,
    ) -> FileTable {
        let index = a.index();
        let cx = input.context(label);
        let mut is_hot = vec![false; index.paths.len()];
        for h in &hot(a).found {
            if let Some(slot) = is_hot.get_mut(h.file.idx()) {
                *slot = true;
            }
        }
        let source = Source {
            a,
            cx: &cx,
            lasts: Lasts::at_end(a),
            owners: MainOwners::of(a),
            hot: is_hot,
        };
        let (churn, by_path) = (a.churned(), ByPath::of(a));
        let mut listed: Vec<Listed<'_>> = index
            .head
            .iter()
            .zip(&by_path.places)
            .map(|(head, &place)| Listed {
                from: &source,
                head,
                churn: churn.get(head.file.idx()).copied().unwrap_or(0),
                place,
            })
            .collect();
        listed.par_sort_unstable_by_key(|l| (Reverse(l.churn), Reverse(l.head.loc), l.place));
        let hotspots = listed
            .iter()
            .filter(|l| l.is_hot() && l.role() == Role::Code);
        let basis = FilesBasis {
            files: listed.len() as u32,
            lines: listed.iter().map(|l| u64::from(l.head.loc)).sum(),
            changed: listed.iter().filter(|l| l.churn > 0).count() as u32,
            hotspots: hotspots.count() as u32,
            commits: a.commit_count(),
        };
        let mut lists = Lists::new();
        let shown: Vec<usize> = match cutter {
            Some(cutter) => cutter.shown("files", &listed, &mut lists),
            None => (0..listed.len()).collect(),
        };
        FileTable {
            window: label.to_string(),
            files: shown
                .par_iter()
                .with_min_len(32)
                .filter_map(|&n| listed.get(n))
                .map(Listed::row)
                .collect(),
            basis,
            lists,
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
