use std::collections::{HashMap, HashSet};

use commitscape_core::{AuthorId, FileId, HeadFile, Index};
use commitscape_metrics::{Analysis, Window};
use serde::Serialize;

use super::ground::{
    counted, inside_of, next_of, written, Axis, Counted, Group, Groups, Knower, LandFile, Nested,
    RowMain, Tally, TopFolders,
};
use super::risk::{
    self, hot,
    summary::{is_code_file, main_owners_counted},
    Periods,
};
use super::Input;
use crate::api::{role_word, Context, PersonRef};
use crate::presence::{Lasts, Presence};

pub const PATH: &str = "/api/folders";

pub const FOLDER_PATH: &str = "/api/folder";

pub const TOPS: usize = 40;

pub const INSIDE: usize = 12;

pub const ROWS: usize = 200;

pub const LONGEST: usize = 10;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Folders {
    pub window: String,
    pub place: String,
    pub periods: Periods,
    pub lines: u64,
    pub files: u32,
    pub commits: u32,
    pub hotspots: u32,
    pub folders: Vec<FolderRow>,
    pub total: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FolderRow {
    pub path: String,
    pub lines: u64,
    pub files: u32,
    pub commits: u32,
    pub counts: Vec<u32>,
    pub last: Option<i64>,
    pub hotspots: u32,
    pub main: Option<RowMain>,
    pub inside: Vec<InnerFolder>,
    pub inside_total: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct InnerFolder {
    pub path: String,
    pub lines: u64,
    pub files: u32,
    pub commits: u32,
    pub counts: Vec<u32>,
    pub last: Option<i64>,
    pub hotspots: u32,
    pub main: Option<RowMain>,
    pub yours: Option<Counted>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FolderFacts {
    pub window: String,
    pub path: String,
    pub parent: Option<String>,
    pub parent_lines: u64,
    pub periods: Periods,
    pub lines: u64,
    pub files: u32,
    pub commits: u32,
    pub counts: Vec<u32>,
    pub fixes: u32,
    pub repo_commits: u32,
    pub repo_fixes: u32,
    pub last: Option<i64>,
    pub hotspots: u32,
    pub main: Option<RowMain>,
    pub holder: Option<FolderHolder>,
    pub next: Option<Knower>,
    pub folders: Vec<InnerFolder>,
    pub folders_total: u32,
    pub rows: Vec<FileLine>,
    pub rows_total: u32,
    pub longest: Vec<LandFile>,
    pub yours: Option<Counted>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FolderHolder {
    pub person: PersonRef,
    pub state: Presence,
    pub files: u32,
    pub lines: u64,
    pub last: Option<i64>,
    pub since: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FileLine {
    pub path: String,
    pub role: String,
    pub lines: u32,
    pub commits: u32,
    pub counts: Vec<u32>,
    pub last: Option<i64>,
    pub hotspot: bool,
    pub main: Option<RowMain>,
    pub yours: Option<Counted>,
}

/// The Window's Hotspots with the Code Role, the ones the Risk map lists.
pub fn hot_files(a: &Analysis<'_>) -> HashSet<FileId> {
    hot(a)
        .found
        .iter()
        .map(|h| h.file)
        .filter(|&f| is_code_file(a.index(), f))
        .collect()
}

struct Teller<'c> {
    index: &'c Index,
    cx: &'c Context<'c>,
    lasts: &'c Lasts,
}

impl Teller<'_> {
    fn inner(&self, g: &Group, t: &Tally, yours: Option<&Tally>) -> InnerFolder {
        InnerFolder {
            path: g.name(),
            lines: g.lines,
            files: g.files,
            commits: t.commits,
            counts: t.counts.clone(),
            last: g.last.max(t.last),
            hotspots: g.hotspots,
            main: t.main(self.index, self.cx, self.lasts),
            yours: yours.map(Tally::counted),
        }
    }
}

fn longest_first(x: &Group, y: &Group) -> std::cmp::Ordering {
    y.lines.cmp(&x.lines).then_with(|| x.path.cmp(&y.path))
}

impl Folders {
    /// The Top folders of a repository, those with the most code lines first, each with the longest folders right inside it: their lines and files at HEAD, their counted commits over the Window, when one was last changed, their Hotspots, and who made the most of their commits.
    pub fn of(input: &Input<'_>, a: &Analysis<'_>, label: &str) -> Folders {
        let index = input.index;
        let cx = input.context(label);
        let axis = Axis::of(a);
        let hot = hot_files(a);
        let lasts = Lasts::of(index, input.mainline, a.window().to);
        let tops = TopFolders::of(a, &hot);
        let nested = Nested::of(a, &hot, &tops, TOPS);
        let found = nested.groups.tally(a, &axis, None);
        let teller = Teller {
            index,
            cx: &cx,
            lasts: &lasts,
        };
        let folders = nested
            .groups
            .list
            .iter()
            .zip(&found.groups)
            .take(nested.tops)
            .enumerate()
            .map(|(top, (g, t))| {
                let mut inside: Vec<(&Group, &Tally)> = nested
                    .inside(top)
                    .filter_map(|n| Some((nested.groups.list.get(n)?, found.groups.get(n)?)))
                    .collect();
                let inside_total = inside.len() as u32;
                inside.sort_by(|x, y| longest_first(x.0, y.0));
                FolderRow {
                    path: g.name(),
                    lines: g.lines,
                    files: g.files,
                    commits: t.commits,
                    counts: t.counts.clone(),
                    last: g.last.max(t.last),
                    hotspots: g.hotspots,
                    main: t.main(index, &cx, &lasts),
                    inside: inside
                        .into_iter()
                        .take(INSIDE)
                        .map(|(g, t)| teller.inner(g, t, None))
                        .collect(),
                    inside_total,
                }
            })
            .collect();
        let (mut lines, mut files) = (0u64, 0u32);
        for h in written(index) {
            files += 1;
            if h.class.is_code() {
                lines += u64::from(h.loc);
            }
        }
        Folders {
            window: label.to_string(),
            place: tops.place(),
            periods: axis.told(),
            lines,
            files,
            commits: found.commits,
            hotspots: hot.len() as u32,
            folders,
            total: tops.groups.list.len() as u32,
        }
    }
}

/// A folder and what is right inside it as groups: the folder itself first, then its folders, then its longest files.
struct Opened<'i> {
    groups: Groups,
    folders: usize,
    files: Vec<&'i HeadFile>,
    files_total: u32,
}

impl<'i> Opened<'i> {
    fn of(a: &Analysis<'i>, dir: &[u8], hot: &HashSet<FileId>) -> Option<Opened<'i>> {
        let index = a.index();
        let inner = inside_of(index, dir);
        let mut groups = Groups::new(index);
        groups.list.push(Group {
            path: dir.to_vec(),
            ..Group::default()
        });
        groups.list.extend(inner.list.iter().map(|g| Group {
            path: g.path.clone(),
            ..Group::default()
        }));
        let folders = inner.list.len();
        let mut files: Vec<&HeadFile> = Vec::new();
        let mut any = false;
        for h in written(index) {
            let Some(rest) = index.paths.path(h.file).and_then(|p| p.strip_prefix(dir)) else {
                continue;
            };
            any = true;
            if !rest.contains(&b'/') {
                files.push(h);
            }
        }
        if !any {
            return None;
        }
        let files_total = files.len() as u32;
        files.sort_by(|x, y| {
            y.loc
                .cmp(&x.loc)
                .then_with(|| index.paths.path(x.file).cmp(&index.paths.path(y.file)))
        });
        files.truncate(ROWS);
        let skipped = commitscape_metrics::skipped_files(index);
        for i in 0..index.paths.len() {
            let file = FileId(i as u32);
            let under = index.paths.path(file).is_some_and(|p| p.starts_with(dir));
            if !under || skipped.get(i).copied().unwrap_or(true) {
                continue;
            }
            groups.put(file, 0);
            for g in inner.of(file) {
                groups.put(file, 1 + g);
            }
        }
        for (n, h) in files.iter().enumerate() {
            groups.list.push(Group {
                path: index.paths.path(h.file).unwrap_or_default().to_vec(),
                ..Group::default()
            });
            groups.put(h.file, 1 + folders + n);
        }
        groups.measure(a, hot);
        Some(Opened {
            groups,
            folders,
            files,
            files_total,
        })
    }
}

fn parent_of(dir: &str) -> Option<String> {
    let inner = dir.strip_suffix('/')?;
    Some(match inner.rfind('/') {
        Some(at) => inner.get(..=at)?.to_string(),
        None => String::new(),
    })
}

impl FolderFacts {
    /// One folder over a Window: its lines beside its parent's, its counted commits and fixes beside the repository's, who is the main owner of most of its files, how many commits changed it since their last and who Active knows it next, and the folders and files right inside it. `reader` adds one person's part to every row. None when no file people wrote is under `path` at HEAD.
    pub fn of(
        input: &Input<'_>,
        a: &Analysis<'_>,
        label: &str,
        path: &str,
        reader: Option<AuthorId>,
    ) -> Option<FolderFacts> {
        let index = input.index;
        let dir = match path {
            "" => String::new(),
            p if p.ends_with('/') => p.to_string(),
            p => format!("{p}/"),
        };
        let cx = input.context(label);
        let axis = Axis::of(a);
        let hot = hot_files(a);
        let lasts = Lasts::of(index, input.mainline, a.window().to);
        let opened = Opened::of(a, dir.as_bytes(), &hot)?;
        let list = &opened.groups.list;
        let found = opened.groups.tally(a, &axis, None);
        let theirs = reader.map(|id| opened.groups.tally(a, &axis, Some(id)));
        let yours = |n: usize| theirs.as_ref().and_then(|t| t.groups.get(n));
        let teller = Teller {
            index,
            cx: &cx,
            lasts: &lasts,
        };
        let whole = Analysis::on(
            index,
            input.mainline,
            Window::all(a.window().to),
            input.options,
        );
        let under: Vec<&HeadFile> = written(index)
            .filter(|h| opened.groups.of(h.file).any(|g| g == 0))
            .collect();
        let owners = main_owners_counted(&whole, Some(&under.iter().map(|h| h.file).collect()));
        let mut by_owner: HashMap<AuthorId, (u32, u64)> = HashMap::new();
        for h in &under {
            if let Some(p) = owners.get(&h.file).map(|o| o.author) {
                let e = by_owner.entry(p).or_default();
                e.0 += 1;
                e.1 += u64::from(h.loc);
            }
        }
        let holder = by_owner
            .into_iter()
            .max_by(|(p, x), (q, y)| x.cmp(y).then(q.cmp(p)));
        let mut since = 0;
        let mut people: HashMap<AuthorId, u32> = HashMap::new();
        let last = holder.and_then(|(p, _)| lasts.last(p));
        for c in whole.window_commits().filter(|c| counted(&whole, c)) {
            let here = index
                .changes_of(c)
                .iter()
                .any(|ch| opened.groups.of(ch.file).any(|g| g == 0));
            if !here {
                continue;
            }
            since += u32::from(last.is_some_and(|t| c.time > t));
            if let Some(p) = whole.person_of(c) {
                *people.entry(p).or_default() += 1;
            }
        }
        let parent = parent_of(&dir);
        let parent_lines = parent.as_deref().map_or(0, |p| {
            written(index)
                .filter(|h| h.class.is_code())
                .filter(|h| {
                    index
                        .paths
                        .path(h.file)
                        .is_some_and(|x| x.starts_with(p.as_bytes()))
                })
                .map(|h| u64::from(h.loc))
                .sum()
        });
        let row = list.first()?;
        let tally = found.groups.first()?;
        let mut folders: Vec<usize> = (1..=opened.folders).collect();
        folders.sort_by(|&x, &y| match (list.get(x), list.get(y)) {
            (Some(x), Some(y)) => longest_first(x, y),
            _ => std::cmp::Ordering::Equal,
        });
        let mut longest = under.clone();
        longest.sort_by(|x, y| {
            y.loc
                .cmp(&x.loc)
                .then_with(|| index.paths.path(x.file).cmp(&index.paths.path(y.file)))
        });
        Some(FolderFacts {
            window: label.to_string(),
            parent_lines,
            parent,
            periods: axis.told(),
            lines: row.lines,
            files: row.files,
            commits: tally.commits,
            counts: tally.counts.clone(),
            fixes: tally.fixes,
            repo_commits: found.commits,
            repo_fixes: found.fixes,
            last: row.last.max(tally.last),
            hotspots: row.hotspots,
            main: tally.main(index, &cx, &lasts),
            holder: holder.map(|(p, (files, lines))| FolderHolder {
                person: cx.person(index, p),
                state: lasts.presence(p),
                files,
                lines,
                last,
                since,
            }),
            next: holder.and_then(|(p, _)| next_of(people.into_iter(), index, &cx, &lasts, p)),
            folders_total: opened.folders as u32,
            folders: folders
                .into_iter()
                .take(ROWS)
                .filter_map(|n| Some(teller.inner(list.get(n)?, found.groups.get(n)?, yours(n))))
                .collect(),
            rows_total: opened.files_total,
            rows: opened
                .files
                .iter()
                .enumerate()
                .filter_map(|(n, h)| {
                    let n = 1 + opened.folders + n;
                    let (g, t) = (list.get(n)?, found.groups.get(n)?);
                    Some(FileLine {
                        path: g.name(),
                        role: role_word(&g.path),
                        lines: h.loc,
                        commits: t.commits,
                        counts: t.counts.clone(),
                        last: g.last,
                        hotspot: g.hotspots > 0,
                        main: t.main(index, &cx, &lasts),
                        yours: yours(n).map(Tally::counted),
                    })
                })
                .collect(),
            longest: longest
                .into_iter()
                .take(LONGEST)
                .map(|h| {
                    let owner = owners.get(&h.file).map(|o| o.author);
                    LandFile {
                        path: index.paths.path_lossy(h.file),
                        lines: h.loc,
                        commits: a.churn_of(h.file),
                        person: owner.map(|p| p.0),
                        state: owner.map(|p| lasts.presence(p)),
                    }
                })
                .collect(),
            yours: yours(0).map(Tally::counted),
            path: risk::folder_name(dir.as_bytes()),
        })
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use commitscape_metrics::Options;

    use super::*;
    use crate::sections::scripted::{self, id_of, Script, ANCHOR, ANN, BOB, DAN};

    fn index() -> Index {
        Script::new()
            .commits(5, 900, DAN, &["src/web/a.rs", "src/web/deep/b.rs"])
            .commits(3, 60, BOB, &["src/web/a.rs"])
            .commits_saying(2, 40, ANN, &["src/web/a.rs", "src/core/c.rs"], "fix: c")
            .commit(9, ANN, &["src/top.rs", "tools/t.rs"])
            .lines("src/web/a.rs", 20)
            .lines("src/web/deep/b.rs", 10)
            .lines("src/core/c.rs", 30)
            .lines("src/top.rs", 5)
            .lines("tools/t.rs", 35)
            .index()
    }

    #[test]
    fn the_top_folders_with_the_folders_inside_them() {
        let index = index();
        let a = Analysis::new(&index, Window::last(90, ANCHOR), Options::default());
        let f = Folders::of(&scripted::input(&index, &[]), &a, "90d");
        assert_eq!(
            (f.place.as_str(), f.lines, f.files, f.total),
            ("", 100, 5, 2)
        );
        assert_eq!(f.commits, 6);
        let src = &f.folders[0];
        assert_eq!((src.path.as_str(), src.lines, src.files), ("src/", 65, 4));
        assert_eq!((src.commits, src.inside_total), (6, 2));
        let inside: Vec<(&str, u64, u32)> = src
            .inside
            .iter()
            .map(|i| (i.path.as_str(), i.lines, i.commits))
            .collect();
        assert_eq!(inside, [("src/core/", 30, 2), ("src/web/", 30, 5)]);
        let main = src.inside[1].main.as_ref().unwrap();
        assert_eq!(
            (main.person.name.as_str(), main.commits, main.share),
            ("Bob", 3, 0.6)
        );
        assert_eq!(f.folders[1].last, Some(ANCHOR - 9 * 86_400));
    }

    #[test]
    fn a_folder_last_changed_when_a_file_no_longer_in_it_did() {
        let mut index = Script::new()
            .commit(80, ANN, &["src/kept.rs"])
            .commit(20, ANN, &["src/gone.rs"])
            .lines("src/kept.rs", 10)
            .index();
        let gone = index.paths.get(b"src/gone.rs").unwrap();
        index.head.retain(|h| h.file != gone);
        let a = Analysis::new(&index, Window::last(90, ANCHOR), Options::default());
        let input = scripted::input(&index, &[]);
        let last = Some(ANCHOR - 20 * 86_400);
        assert_eq!(Folders::of(&input, &a, "90d").folders[0].last, last);
        let facts = FolderFacts::of(&input, &a, "90d", "src/", None).unwrap();
        assert_eq!(facts.last, last);
    }

    #[test]
    fn folders_count_the_hotspots_the_risk_map_lists_the_code_ones() {
        let index = Script::new()
            .commits(5, 20, ANN, &["src/a.rs", "tests/a_test.rs"])
            .commit(9, ANN, &["src/b.rs", "src/c.rs"])
            .lines("src/a.rs", 50)
            .lines("tests/a_test.rs", 50)
            .lines("src/b.rs", 1)
            .lines("src/c.rs", 1)
            .index();
        let a = Analysis::new(&index, Window::last(90, ANCHOR), Options::default());
        assert_eq!(hot(&a).found.len(), 2);
        let f = Folders::of(&scripted::input(&index, &[]), &a, "90d");
        assert_eq!(f.hotspots, 1);
        assert_eq!(f.folders.iter().map(|g| g.hotspots).sum::<u32>(), 1);
    }

    #[test]
    fn one_folder_says_who_holds_it_what_came_since_and_who_is_next() {
        let index = index();
        let a = Analysis::new(&index, Window::last(90, ANCHOR), Options::default());
        let input = scripted::input(&index, &[]);
        let ann = Some(id_of(&index, ANN));
        let f = FolderFacts::of(&input, &a, "90d", "src/web", ann).unwrap();
        assert_eq!(
            (f.path.as_str(), f.parent.as_deref()),
            ("src/web/", Some("src/"))
        );
        assert_eq!((f.lines, f.parent_lines, f.files), (30, 65, 2));
        assert_eq!((f.commits, f.fixes), (5, 2));
        assert_eq!((f.repo_commits, f.repo_fixes), (6, 2));
        let holder = f.holder.unwrap();
        assert_eq!(holder.person.name, "Dan");
        assert_eq!((holder.files, holder.lines, holder.since), (2, 30, 5));
        assert_eq!(holder.state, Presence::Gone);
        assert_eq!(f.next.unwrap().person.name, "Bob");
        assert_eq!(f.yours.unwrap().commits, 2);
        assert_eq!(
            (f.folders_total, f.folders[0].path.as_str()),
            (1, "src/web/deep/")
        );
        assert_eq!((f.rows_total, f.rows[0].path.as_str()), (1, "src/web/a.rs"));
        assert_eq!(f.rows[0].yours.as_ref().map(|y| y.commits), Some(2));
        assert_eq!(f.longest[0].path, "src/web/a.rs");
        let root = FolderFacts::of(&input, &a, "90d", "", None).unwrap();
        assert_eq!((root.parent, root.lines, root.yours), (None, 100, None));
        assert_eq!(FolderFacts::of(&input, &a, "90d", "nothing/", None), None);
    }
}
