mod coupling;
mod log;
mod tree;

use std::collections::HashSet;

use commitscape_core::Index;
use commitscape_metrics::quick::QuickMap;
use commitscape_report::api::PersonRef;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::loaded::LoadedPack;
use crate::view::{path_of, Marked};

pub use coupling::{coupling, coupling_within};
pub use log::{log, GitLogPerson};
pub use tree::tree;

pub const GIT_FORMAT: u8 = 1;

pub const FILE_BINARY: u8 = 1;
pub const FILE_STORED: u8 = 2;
pub const FILE_BIG: u8 = 4;
pub const FILE_LINK: u8 = 8;
pub const FILE_BYTES_MAX: u64 = 256 * 1024;

const PATH_RECENT: usize = 12;
const FOLDER_MAX: usize = 1000;

pub const MONTH: i64 = 2_630_016;

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
pub struct BlobFacts {
    #[serde(default)]
    pub binary: bool,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct TreeOf {
    #[serde(rename = "builtAt")]
    pub built_at: Value,
    pub head: String,
    pub branch: String,
    #[serde(default)]
    pub raw: Option<String>,
    #[serde(rename = "fileBytes", default)]
    pub file_bytes: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct GitPerson {
    pub name: String,
    pub login: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PathCommit {
    pub sha: String,
    pub at: i64,
    pub offset: i16,
    pub subject: String,
    pub merge: bool,
    pub person: Option<PersonRef>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Months {
    pub from: i64,
    pub step: i64,
    pub counts: Vec<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PathHistory {
    pub path: String,
    pub total: usize,
    pub commits: Vec<PathCommit>,
    pub logged: u32,
    pub complete: bool,
    pub months: Option<Months>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct FolderEntryLast {
    pub name: String,
    pub dir: bool,
    pub sha: String,
    pub subject: String,
    pub at: i64,
    pub person: Option<PersonRef>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct FolderLast {
    pub path: String,
    pub entries: Vec<FolderEntryLast>,
}

/// How many of some commits fell in each month, from the first of them up to `until`, oldest month first.
fn months_of(index: &Index, commits: &Marked, until: i64) -> Option<Months> {
    let times = || {
        let places = commits.newest(0);
        places.filter_map(move |c| index.commits.get(c as usize).map(|m| m.time))
    };
    let first = times().min()?;
    let span = until.max(first) - first;
    let months = ((span + MONTH - 1) / MONTH).max(1);
    let mut counts = vec![0u32; months as usize];
    for t in times() {
        let m = ((t - first).div_euclid(MONTH)).clamp(0, months - 1);
        if let Some(n) = counts.get_mut(m as usize) {
            *n += 1;
        }
    }
    Some(Months {
        from: first,
        step: MONTH,
        counts,
    })
}

/// How often and how recently a file or folder changed, as `pathHistory` answered: its commits by month, and its newest commits with their subjects and who made them.
pub fn path_history(held: &LoadedPack, path: &str) -> PathHistory {
    let pack = &held.pack;
    let index = &pack.index;
    let under = held.under(path);
    let commits = &under.on_mainline;
    let list = commits
        .newest(0)
        .take(PATH_RECENT)
        .filter_map(|c| index.commits.get(c as usize))
        .map(|c| PathCommit {
            sha: c.id.to_hex(),
            at: c.time,
            offset: c.offset_minutes,
            subject: index.subject_of(c).to_string(),
            merge: false,
            person: index.author_of(c).map(|p| held.person(p)),
        })
        .collect();
    let until = pack.anchor.max(index.commits.last().map_or(0, |c| c.time));
    PathHistory {
        path: path.to_string(),
        total: commits.len(),
        commits: list,
        logged: held.facts().track(index).len() as u32,
        complete: true,
        months: months_of(index, commits, until),
    }
}

/// For each file and folder right inside a folder at HEAD, the newest commit that touched it, Merge Commits left out, newest found first.
fn last_in_folder(held: &LoadedPack, path: &str) -> Vec<(String, u32)> {
    let index = &held.pack.index;
    let view = held.view();
    let mut names: Vec<String> = Vec::new();
    let mut inside: QuickMap<u32, usize> = QuickMap::default();
    for &row in view
        .order(index)
        .get(view.range(index, path))
        .unwrap_or_default()
    {
        let Some(h) = index.head.get(row as usize) else {
            continue;
        };
        let whole = path_of(index, h.file);
        let Some(rest) = whole.strip_prefix(path) else {
            continue;
        };
        let name = match rest.find('/') {
            Some(cut) => rest.get(..cut + 1).unwrap_or(rest),
            None => rest,
        };
        if names.last().is_none_or(|last| last != name) {
            names.push(name.to_string());
        }
        inside.insert(h.file.0, names.len() - 1);
    }
    let track = held.facts().track(index);
    let mut found: Vec<(String, u32)> = Vec::new();
    let mut seen: HashSet<&str> = HashSet::new();
    let many = names.iter().collect::<HashSet<_>>().len();
    for p in (0..track.len()).rev() {
        if seen.len() >= many {
            break;
        }
        for ch in track.changes(index, p) {
            let Some(name) = inside.get(&ch.file.0).and_then(|&n| names.get(n)) else {
                continue;
            };
            if seen.insert(name) {
                let at = track.at.get(p).copied().unwrap_or(0);
                found.push((name.clone(), at));
            }
        }
    }
    found
}

/// For each file and folder right inside a folder, the newest commit that touched it with its subject and who made it, as `folderLast` answered.
pub fn folder_last(held: &LoadedPack, path: &str) -> FolderLast {
    let index = &held.pack.index;
    let entries = last_in_folder(held, path)
        .into_iter()
        .take(FOLDER_MAX)
        .filter_map(|(entry, at)| {
            let c = index.commits.get(at as usize)?;
            let dir = entry.ends_with('/');
            let name = entry.strip_suffix('/').unwrap_or(&entry).to_string();
            Some(FolderEntryLast {
                name,
                dir,
                sha: c.id.to_hex(),
                subject: index.subject_of(c).to_string(),
                at: c.time,
                person: index.author_of(c).map(|p| held.person(p)),
            })
        })
        .collect();
    FolderLast {
        path: path.to_string(),
        entries,
    }
}
