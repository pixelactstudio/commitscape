use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap};

use commitscape_core::{AuthorId, Index, Oid};
use commitscape_index::source::RawChangeKind::{Added, Modified};
use commitscape_index::{index_from_scratch, ScriptedRepo};
use commitscape_metrics::Options;

use super::Input;

pub const ANCHOR: i64 = 1_751_328_000;
pub const DAY: i64 = 86_400;

pub type Who = (&'static str, &'static str);

pub const ANN: Who = ("Ann", "ann@example.com");
pub const BOB: Who = ("Bob", "bob@example.com");
pub const CAT: Who = ("Cat", "cat@example.com");
pub const DAN: Who = ("Dan", "dan@example.com");

#[derive(Default)]
pub struct Script {
    commits: Vec<(i64, Who, Vec<String>, Option<String>)>,
    lines: BTreeMap<String, usize>,
    texts: BTreeMap<String, String>,
}

impl Script {
    pub fn new() -> Script {
        Script::default()
    }

    pub fn commit(mut self, days_ago: i64, who: Who, paths: &[&str]) -> Script {
        self.commits.push((
            ANCHOR - days_ago * DAY,
            who,
            paths.iter().map(|p| p.to_string()).collect(),
            None,
        ));
        self
    }

    pub fn commits_saying(
        mut self,
        times: i64,
        days_ago: i64,
        who: Who,
        paths: &[&str],
        message: &str,
    ) -> Script {
        for n in 0..times {
            self = self.commit(days_ago - n, who, paths);
            if let Some(c) = self.commits.last_mut() {
                c.3 = Some(message.to_string());
            }
        }
        self
    }

    pub fn text(mut self, path: &str, contents: &str) -> Script {
        self.texts.insert(path.to_string(), contents.to_string());
        self
    }

    pub fn commits(mut self, times: i64, days_ago: i64, who: Who, paths: &[&str]) -> Script {
        for n in 0..times {
            self = self.commit(days_ago - n, who, paths);
        }
        self
    }

    pub fn lines(mut self, path: &str, lines: usize) -> Script {
        self.lines.insert(path.to_string(), lines);
        self
    }

    pub fn index(mut self) -> Index {
        self.commits.sort_by_key(|c| c.0);
        let mut repo = ScriptedRepo::new();
        let mut seen: HashMap<String, u32> = HashMap::new();
        let mut blob = 0u32;
        for (time, who, paths, message) in &self.commits {
            let changes: Vec<(Vec<u8>, _, Oid)> = paths
                .iter()
                .map(|p| {
                    blob += 1;
                    let mut id = [1u8; 20];
                    for (slot, b) in id.iter_mut().zip(blob.to_be_bytes()) {
                        *slot = b;
                    }
                    let kind = if seen.insert(p.clone(), blob).is_some() {
                        Modified
                    } else {
                        Added
                    };
                    (p.as_bytes().to_vec(), kind, Oid(id))
                })
                .collect();
            let spec: Vec<(&[u8], _, Oid)> = changes
                .iter()
                .map(|(p, k, b)| (p.as_slice(), *k, *b))
                .collect();
            repo = repo.commit(*time, *who, &spec);
            if let Some(m) = message {
                repo = repo.said(m);
            }
        }
        let mut paths: Vec<&String> = seen.keys().collect();
        paths.sort();
        for p in paths {
            let n = self.lines.get(p).copied().unwrap_or(1);
            let text = self
                .texts
                .get(p)
                .cloned()
                .unwrap_or_else(|| "x\n".repeat(n));
            repo = repo.head_file(p.as_bytes(), &text);
        }
        match index_from_scratch(&repo) {
            Ok(i) => i,
            Err(never) => match never {},
        }
    }
}

pub fn id_of(index: &Index, who: Who) -> AuthorId {
    index
        .authors
        .iter()
        .find(|(_, a)| a.name == who.0)
        .map(|(id, _)| id)
        .unwrap_or(AuthorId(u32::MAX))
}

pub fn input<'a>(index: &'a Index, logins: &[(Who, &str)]) -> Input<'a> {
    Input {
        index,
        anchor: ANCHOR,
        options: Options::default(),
        releases: &[],
        release_commits: &[],
        mainline: &[],
        arrival: Default::default(),
        parents: commitscape_core::ParentTable::unknown(),
        lines_counted: false,
        commit_link: None,
        colours: Cow::Owned(HashMap::new()),
        login_of: Cow::Owned(
            logins
                .iter()
                .map(|&(who, login)| (id_of(index, who), login.to_string()))
                .collect(),
        ),
    }
}
