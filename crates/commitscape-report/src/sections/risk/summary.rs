use std::collections::{HashMap, HashSet};

use commitscape_core::{AuthorId, CommitKind, FileId, Index};
use commitscape_metrics::{is_lockfile, role_of, Analysis, Role};
use serde::Serialize;

use crate::presence::{Lasts, Presence};

pub const BUSIEST: [u32; 5] = [1, 5, 10, 20, 50];

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RiskSummary {
    pub code_files: u32,
    pub code_lines: u64,
    pub changed_files: u32,
    pub changed_lines: u64,
    pub commits: u32,
    pub hotspots: u32,
    pub hotspot_lines: u64,
    pub hotspot_lines_share: f64,
    pub hotspot_commits: u32,
    pub hotspot_commits_share: f64,
    pub fix_commits: u32,
    pub hotspot_fix_commits: u32,
    pub hotspot_fix_share: f64,
    pub concentration: Vec<Concentration>,
    pub knowledge: Knowledge,
    pub islands: u32,
    pub island_lines: u64,
    pub coupled_pairs: u32,
    pub cross_folder_pairs: u32,
    pub same_folder_pairs: u32,
    pub test_pairs: u32,
    pub groups: u32,
    pub grouped_files: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Concentration {
    pub busiest: u32,
    pub files: u32,
    pub changes: u32,
    pub share: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Knowledge {
    pub lines: u64,
    pub active: u64,
    pub quiet: u64,
    pub gone: u64,
    pub nobody: u64,
    pub active_share: f64,
    pub quiet_share: f64,
    pub gone_share: f64,
    pub nobody_share: f64,
}

/// Whether a file at HEAD is a code file as the Risk summary counts them: a Source file with the Code Role that is no lockfile.
pub fn is_code_file(index: &Index, file: FileId) -> bool {
    index
        .paths
        .path(file)
        .is_some_and(|p| role_of(p) == Role::Code && !is_lockfile(p))
}

/// The code files at HEAD with their lines: Source files with the Code Role, lockfiles aside.
pub fn code_files(index: &Index) -> Vec<(FileId, u32)> {
    index
        .head
        .iter()
        .filter(|h| h.class.is_code() && is_code_file(index, h.file))
        .map(|h| (h.file, h.loc))
        .collect()
}

/// The share of all changes to the changed code files that the busiest 1, 5, 10, 20 and 50% of them took: each step's file count rounded up, at least one.
pub fn concentration(churns: &[u32]) -> Vec<Concentration> {
    let mut sorted: Vec<u32> = churns.iter().copied().filter(|&c| c > 0).collect();
    sorted.sort_unstable_by(|a, b| b.cmp(a));
    let whole: u64 = sorted.iter().map(|&c| u64::from(c)).sum();
    BUSIEST
        .iter()
        .map(|&p| {
            let n = if sorted.is_empty() {
                0
            } else {
                (sorted.len() * p as usize).div_ceil(100).max(1)
            };
            let taken: u64 = sorted.iter().take(n).map(|&c| u64::from(c)).sum();
            Concentration {
                busiest: p,
                files: n as u32,
                changes: taken as u32,
                share: if whole == 0 {
                    0.0
                } else {
                    super::rounded(taken as f64 / whole as f64)
                },
            }
        })
        .collect()
}

pub struct MainOwner {
    pub author: AuthorId,
    pub commits: u32,
    pub of: u32,
}

fn most_of(made: HashMap<(FileId, AuthorId), u32>) -> HashMap<FileId, MainOwner> {
    let mut best: HashMap<FileId, MainOwner> = HashMap::new();
    for ((file, person), n) in made {
        let e = best.entry(file).or_insert(MainOwner {
            author: person,
            commits: n,
            of: 0,
        });
        e.of += n;
        if n > e.commits || (n == e.commits && person < e.author) {
            e.author = person;
            e.commits = n;
        }
    }
    best
}

/// Each file's main owner over the whole history up to the Window's end with their commits on it and the commits it had from people: the person with the most non-merge, non-bulk commits on the Mainline that changed it, or, of a file only Bulk Commits changed, the person with the most of those; ties to the one with the lower id. `only` narrows it to some files.
pub fn main_owners_counted(
    a: &Analysis<'_>,
    only: Option<&HashSet<FileId>>,
) -> HashMap<FileId, MainOwner> {
    let index = a.index();
    let options = a.options();
    let mut counted: HashMap<(FileId, AuthorId), u32> = HashMap::new();
    let mut bulk: HashMap<(FileId, AuthorId), u32> = HashMap::new();
    for c in a.history_commits().filter(|c| !c.is_merge()) {
        let Some(person) = a.person_of(c) else {
            continue;
        };
        let made = if options.is_bulk(c) {
            &mut bulk
        } else {
            &mut counted
        };
        for ch in index.changes_of(c) {
            if only.is_none_or(|files| files.contains(&ch.file)) {
                *made.entry((ch.file, person)).or_default() += 1;
            }
        }
    }
    let mut best = most_of(counted);
    bulk.retain(|(file, _), _| !best.contains_key(file));
    best.extend(most_of(bulk));
    best
}

/// Each file's main owner, as `main_owners_counted` finds them.
pub fn main_owners(a: &Analysis<'_>) -> HashMap<FileId, AuthorId> {
    main_owners_counted(a, None)
        .into_iter()
        .map(|(f, o)| (f, o.author))
        .collect()
}

/// Code lines at HEAD by the state of each file's main owner (Active, Quiet, Gone), and the lines of files no person ever changed.
pub fn knowledge(
    code: &[(FileId, u32)],
    owners: &HashMap<FileId, AuthorId>,
    lasts: &Lasts,
) -> Knowledge {
    let mut k = [0u64; 4];
    for &(file, loc) in code {
        let slot = match owners.get(&file).map(|&p| lasts.presence(p)) {
            Some(Presence::Active) => 0,
            Some(Presence::Quiet) => 1,
            Some(Presence::Gone) => 2,
            None => 3,
        };
        if let Some(n) = k.get_mut(slot) {
            *n += u64::from(loc);
        }
    }
    let [active, quiet, gone, nobody] = k;
    let lines = active + quiet + gone + nobody;
    let of = |n: u64| {
        if lines == 0 {
            0.0
        } else {
            super::rounded(n as f64 / lines as f64)
        }
    };
    Knowledge {
        lines,
        active,
        quiet,
        gone,
        nobody,
        active_share: of(active),
        quiet_share: of(quiet),
        gone_share: of(gone),
        nobody_share: of(nobody),
    }
}

pub struct Touches {
    pub commits: u32,
    pub hotspot_commits: u32,
    pub fix_commits: u32,
    pub hotspot_fix_commits: u32,
}

/// How many commits people made in the Window (merges and Bulk Commits aside), how many touched a Hotspot in `hot`, and how many of each were fixes.
pub fn touches(a: &Analysis<'_>, hot: &HashSet<FileId>) -> Touches {
    let index = a.index();
    let options = a.options();
    let mut t = Touches {
        commits: 0,
        hotspot_commits: 0,
        fix_commits: 0,
        hotspot_fix_commits: 0,
    };
    for c in a.window_commits() {
        if c.is_merge() || options.is_bulk(c) || a.person_of(c).is_none() {
            continue;
        }
        let fix = c.kind == CommitKind::Fix;
        let touched = index.changes_of(c).iter().any(|ch| hot.contains(&ch.file));
        t.commits += 1;
        t.fix_commits += u32::from(fix);
        t.hotspot_commits += u32::from(touched);
        t.hotspot_fix_commits += u32::from(fix && touched);
    }
    t
}

#[cfg(test)]
mod tests {
    use commitscape_metrics::{Options, Window};

    use super::*;
    use crate::sections::scripted::{id_of, Script, ANCHOR, ANN, BOB};

    #[test]
    fn the_busiest_files_take_their_share_of_the_changes() {
        let churns: Vec<u32> = (1..=20).collect();
        let curve = concentration(&churns);
        let at = |p: u32| {
            curve
                .iter()
                .find(|c| c.busiest == p)
                .map(|c| (c.files, c.changes, c.share))
        };
        assert_eq!(at(1), Some((1, 20, 0.095)));
        assert_eq!(at(5), Some((1, 20, 0.095)));
        assert_eq!(at(10), Some((2, 39, 0.186)));
        assert_eq!(at(20), Some((4, 74, 0.352)));
        assert_eq!(at(50), Some((10, 155, 0.738)));
        let one = concentration(&[0, 7, 0]);
        assert!(one.iter().all(|c| c.files == 1 && c.share == 1.0));
        assert!(concentration(&[])
            .iter()
            .all(|c| c.files == 0 && c.share == 0.0));
    }

    #[test]
    fn a_file_only_bulk_commits_changed_belongs_to_whoever_made_most_of_them() {
        let names: Vec<String> = (0..60).map(|n| format!("src/f{n:02}.rs")).collect();
        let all: Vec<&str> = names.iter().map(String::as_str).collect();
        let index = Script::new()
            .commits(2, 50, ANN, &all)
            .commit(40, BOB, &all)
            .commit(30, BOB, &["src/f00.rs"])
            .index();
        let a = Analysis::new(&index, Window::all(ANCHOR), Options::default());
        let file = |path: &str| index.paths.get(path.as_bytes()).unwrap_or(FileId(u32::MAX));
        let told = |only: Option<&HashSet<FileId>>, path: &str| {
            main_owners_counted(&a, only)
                .get(&file(path))
                .map(|o| (o.author, o.commits, o.of))
        };
        let (ann, bob) = (id_of(&index, ANN), id_of(&index, BOB));
        assert_eq!(told(None, "src/f00.rs"), Some((bob, 1, 1)));
        assert_eq!(told(None, "src/f01.rs"), Some((ann, 2, 3)));
        let one = HashSet::from([file("src/f01.rs")]);
        assert_eq!(told(Some(&one), "src/f01.rs"), Some((ann, 2, 3)));
        assert_eq!(told(Some(&one), "src/f00.rs"), None);
        let lasts = Lasts::of(&index, &[], ANCHOR);
        let k = knowledge(&code_files(&index), &main_owners(&a), &lasts);
        assert_eq!((k.lines, k.active, k.nobody), (60, 60, 0));
    }
}
