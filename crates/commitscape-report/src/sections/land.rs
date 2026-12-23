use std::collections::HashSet;

use commitscape_metrics::{Analysis, Window};
use serde::Serialize;

use super::ground::{written, Axis, Group, Groups, LandFile, TopFolders};
use super::risk::people_by_file;
use super::Input;
use crate::api::PersonRef;
use crate::presence::Lasts;

pub const PATH: &str = "/api/land";

pub const FILES: usize = 400;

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

impl Land {
    /// The files people wrote at HEAD, small enough for a Card to draw: the 400 longest, each with its counted commits in the Window and its main owner's Presence, and the others together by Top folder (those outside every Top folder under an empty name).
    pub fn of(input: &Input<'_>, a: &Analysis<'_>, label: &str) -> Land {
        let index = input.index;
        let cx = input.context(label);
        let mut files: Vec<_> = written(index).collect();
        files.sort_by(|x, y| {
            y.loc
                .cmp(&x.loc)
                .then_with(|| index.paths.path(x.file).cmp(&index.paths.path(y.file)))
        });
        let lines = files
            .iter()
            .filter(|h| h.class.is_code())
            .map(|h| u64::from(h.loc))
            .sum();
        let total = files.len() as u32;
        let others = files.split_off(files.len().min(FILES));
        let whole = Analysis::on(
            index,
            input.mainline,
            Window::all(a.window().to),
            input.options,
        );
        let owners = people_by_file(&whole, Some(&files.iter().map(|h| h.file).collect()));
        let lasts = Lasts::of(index, input.mainline, a.window().to);
        let tops = TopFolders::of(a, &HashSet::new());
        let outside = tops.groups.list.len();
        let mut rest = Groups::new(index);
        rest.list = tops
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
        for h in &others {
            rest.put(
                h.file,
                tops.groups.of(h.file).next().unwrap_or(outside),
            );
        }
        rest.measure(a, &HashSet::new());
        let found = rest.tally(a, &Axis::of(a), None);
        let mut people = Vec::new();
        let land = files
            .iter()
            .map(|h| {
                let owner = owners
                    .get(&h.file)
                    .and_then(|o| o.first())
                    .map(|o| o.author);
                if let Some(p) = owner {
                    people.push(p);
                }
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
        Land {
            window: label.to_string(),
            files: total,
            lines,
            commits: found.commits,
            land,
            rest: rest
                .list
                .iter()
                .zip(&found.groups)
                .filter(|(g, _)| g.files > 0)
                .map(|(g, t)| LandRest {
                    folder: g.name(),
                    files: g.files,
                    lines: g.lines,
                    commits: t.commits,
                })
                .collect(),
            people: people.into_iter().map(|p| cx.person(index, p)).collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use commitscape_metrics::Options;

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
        assert_eq!((l.land[0].path.as_str(), l.land[0].commits), ("src/f000.rs", 1));
        assert_eq!(l.land[1].state, Some(Presence::Gone));
        assert_eq!(l.rest.len(), 2);
        assert_eq!((l.rest[0].folder.as_str(), l.rest[0].files), ("src/", 2));
        assert_eq!((l.rest[0].lines, l.rest[0].commits), (1199, 1));
        assert_eq!((l.rest[1].folder.as_str(), l.rest[1].files), ("", 1));
        assert!(l.people.iter().any(|p| p.name == "Ann"));
    }
}
