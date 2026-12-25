use std::collections::HashSet;

use commitscape_core::HeadFile;
use commitscape_metrics::facts::{Seen, NONE};
use commitscape_metrics::spread::spans_of;
use commitscape_metrics::Analysis;
use rayon::prelude::*;
use serde::Serialize;

use super::dirs::Dirs;
use super::ground::{add, first_few, Group, LandFile, TopFolders};
use super::risk::MainOwners;
use super::Input;
use crate::api::PersonRef;
use crate::presence::Lasts;

pub const PATH: &str = "/api/land";

pub const FILES: usize = 400;

const PIECE: usize = 10_000;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Land {
    pub window: String,
    pub files: u32,
    pub lines: u64,
    pub commits: u32,
    pub land: Vec<LandFile>,
    pub rest: Vec<LandRest>,
    pub people: Vec<PersonRef>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct LandRest {
    pub folder: String,
    pub files: u32,
    pub lines: u64,
    pub commits: u32,
}

/// How many of the Window's counted commits changed a file of each of some groups, `of` being each file's group (`NONE` for none).
fn commits_in(a: &Analysis<'_>, of: &[u32], groups: usize) -> Vec<u32> {
    let (index, track) = (a.index(), a.track());
    let parts: Vec<Vec<u32>> = spans_of(a.span(), PIECE)
        .into_par_iter()
        .map(|span| {
            let mut commits = vec![0u32; groups];
            let mut seen = Seen::new(groups);
            for p in span.filter(|&p| track.is_counted(p)) {
                seen.clear();
                for change in track.changes(index, p) {
                    let group = of.get(change.file.idx()).copied().unwrap_or(NONE);
                    if group != NONE && seen.add(group) {
                        add(&mut commits, group as usize);
                    }
                }
            }
            commits
        })
        .collect();
    let mut out = vec![0u32; groups];
    for part in parts {
        for (n, own) in out.iter_mut().zip(part) {
            *n += own;
        }
    }
    out
}

impl Land {
    /// The files people wrote at HEAD, small enough for a Card to draw: the 400 longest, each with its counted commits in the Window and its main owner's Presence, and the others together by Top folder (those outside every Top folder under an empty name).
    pub fn of(input: &Input<'_>, a: &Analysis<'_>, label: &str) -> Land {
        let index = input.index;
        let cx = input.context(label);
        let dirs = Dirs::of(a);
        let path = |h: &HeadFile| index.paths.path(h.file);
        let mut files: Vec<&HeadFile> = dirs.written(index).collect();
        first_few(&mut files, FILES, |x, y| {
            y.loc.cmp(&x.loc).then_with(|| path(x).cmp(&path(y)))
        });
        let mut longest = Seen::new(index.paths.len());
        for h in &files {
            longest.add(h.file.0);
        }
        let owners = MainOwners::of(a);
        let lasts = Lasts::at_end(a);
        let tops = TopFolders::of(a, &HashSet::new());
        let outside = tops.groups.list.len();
        let mut rest: Vec<Group> = tops
            .groups
            .list
            .iter()
            .map(|g| g.path.clone())
            .chain([Vec::new()])
            .map(|path| Group {
                path,
                ..Group::default()
            })
            .collect();
        let mut group_of = vec![NONE; index.paths.len()];
        for h in dirs.written(index).filter(|h| !longest.has(h.file.0)) {
            let group = tops.top_of(h.file).unwrap_or(outside);
            if let Some(slot) = group_of.get_mut(h.file.idx()) {
                *slot = group as u32;
            }
            if let Some(g) = rest.get_mut(group) {
                g.files += 1;
                if h.class.is_code() {
                    g.lines += u64::from(h.loc);
                }
            }
        }
        let commits = commits_in(a, &group_of, rest.len());
        let mut people = Vec::new();
        let land = files
            .iter()
            .map(|h| {
                let owner = owners.who(h.file);
                people.extend(owner);
                LandFile {
                    path: index.paths.path_lossy(h.file),
                    lines: h.loc,
                    commits: a.churn_of(h.file),
                    person: owner.map(|p| p.0),
                    state: owner.map(|p| lasts.presence(p)),
                }
            })
            .collect();
        people.sort_unstable();
        people.dedup();
        let held = dirs.held(0);
        Land {
            window: label.to_string(),
            files: held.files,
            lines: held.lines,
            commits: a.commits().counted as u32,
            land,
            rest: rest
                .iter()
                .zip(commits)
                .filter(|(g, _)| g.files > 0)
                .map(|(g, commits)| LandRest {
                    folder: g.name(),
                    files: g.files,
                    lines: g.lines,
                    commits,
                })
                .collect(),
            people: people.into_iter().map(|p| cx.person(index, p)).collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use commitscape_metrics::{Options, Window};

    use super::*;
    use crate::presence::Presence;
    use crate::sections::scripted::{self, Script, ANCHOR, ANN, BOB};

    #[test]
    fn the_longest_files_are_named_and_the_rest_is_counted_by_folder() {
        let names: Vec<String> = (0..402).map(|n| format!("src/f{n:03}.rs")).collect();
        let mut script = Script::new()
            .commit(5, BOB, &["main.rs", "src/f000.rs", "src/f401.rs"])
            .lines("main.rs", 1);
        for (n, group) in names.chunks(40).enumerate() {
            let paths: Vec<&str> = group.iter().map(String::as_str).collect();
            script = script.commit(400 + n as i64, ANN, &paths);
        }
        for (n, name) in names.iter().enumerate() {
            script = script.lines(name, 1000 - n);
        }
        let index = script.index();
        let a = Analysis::new(&index, Window::last(30, ANCHOR), Options::default());
        let l = Land::of(&scripted::input(&index, &[]), &a, "30d");
        assert_eq!((l.files, l.land.len(), l.commits), (403, 400, 1));
        assert_eq!(
            (l.land[0].path.as_str(), l.land[0].commits),
            ("src/f000.rs", 1)
        );
        assert_eq!(l.land[1].state, Some(Presence::Gone));
        assert_eq!(l.rest.len(), 2);
        assert_eq!((l.rest[0].folder.as_str(), l.rest[0].files), ("src/", 2));
        assert_eq!((l.rest[0].lines, l.rest[0].commits), (1199, 1));
        assert_eq!((l.rest[1].folder.as_str(), l.rest[1].files), ("", 1));
        assert!(l.people.iter().any(|p| p.name == "Ann"));
    }
}
