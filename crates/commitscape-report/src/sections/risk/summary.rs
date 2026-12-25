use std::ops::Range;
use std::sync::Arc;

use commitscape_core::{AuthorId, CommitKind, FileId};
use commitscape_metrics::facts::{Tally, Track, NONE};
use commitscape_metrics::{is_lockfile, Analysis, Role};
use rayon::prelude::*;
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

/// The code at HEAD: the code files with their lines, in HEAD's order (Source files with the Code Role, lockfiles aside), how many lines they have in all, and under each folder of the Tree, at any depth, their lines and those of the Source files of every Role.
pub struct Code {
    pub files: Vec<(FileId, u32)>,
    pub lines: u64,
    pub under: Vec<u64>,
    pub source: Vec<u64>,
}

impl Code {
    /// The code at an Index's HEAD, worked out once.
    pub fn of(a: &Analysis<'_>) -> Arc<Code> {
        a.facts().keep(|| Code::read(a))
    }

    fn read(a: &Analysis<'_>) -> Code {
        let tree = a.tree();
        let mut out = Code {
            files: Vec::new(),
            lines: 0,
            under: vec![0; tree.len()],
            source: vec![0; tree.len()],
        };
        let put = |lines: &mut [u64], file: FileId, loc: u32| {
            let folder = tree.folder_of(file).map(|n| n as usize);
            if let Some(n) = folder.and_then(|n| lines.get_mut(n)) {
                *n += u64::from(loc);
            }
        };
        for h in a.index().head.iter().filter(|h| h.class.is_code()) {
            put(&mut out.source, h.file, h.loc);
            if is_code_file(a, h.file) {
                put(&mut out.under, h.file, h.loc);
                out.lines += u64::from(h.loc);
                out.files.push((h.file, h.loc));
            }
        }
        for node in (1..tree.len()).rev() {
            let Some(around) = tree.parent_of(node as u32) else {
                continue;
            };
            for lines in [&mut out.under, &mut out.source] {
                let own = lines.get(node).copied().unwrap_or(0);
                if let Some(n) = lines.get_mut(around as usize) {
                    *n += own;
                }
            }
        }
        out
    }
}

/// Whether a Source file is a code file as the Risk summary counts them: one with the Code Role that is no lockfile.
pub fn is_code_file(a: &Analysis<'_>, file: FileId) -> bool {
    let known = a.index().paths.path(file);
    known.is_some_and(|p| a.files().role_of(file) == Role::Code && !is_lockfile(p))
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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MainOwner {
    pub author: AuthorId,
    pub commits: u32,
    pub of: u32,
}

/// Each file's main owner over the whole history up to a Window's end with their commits on it and the commits it had from people: the person with the most non-merge, non-bulk commits on the Mainline that changed it, or, of a file only Bulk Commits changed, the person with the most of those; ties to the one with the lower id.
pub struct MainOwners(Vec<MainOwner>);

const NOBODY: MainOwner = MainOwner {
    author: AuthorId(NONE),
    commits: 0,
    of: 0,
};

impl MainOwners {
    /// The main owners at the end of a Window, whatever its start.
    pub fn of(a: &Analysis<'_>) -> Arc<MainOwners> {
        let until = a.until();
        a.facts().for_span(&until, || MainOwners::read(a, &until))
    }

    fn read(a: &Analysis<'_>, until: &Range<usize>) -> MainOwners {
        let (index, track, by_file) = (a.index(), a.track(), a.by_file());
        let people = index.authors.len();
        let owners = (0..index.paths.len())
            .into_par_iter()
            .with_min_len(1024)
            .map_init(
                || (Tally::new(people), Tally::new(people)),
                |(counted, bulk), file| {
                    counted.clear();
                    bulk.clear();
                    for &p in by_file.within(file, until) {
                        let who = track.who.get(p as usize);
                        let Some(person) = who.and_then(|&w| Track::person(w)) else {
                            continue;
                        };
                        if track.is_counted(p as usize) {
                            counted.add(person);
                        } else {
                            bulk.add(person);
                        }
                    }
                    let made = if counted.is_empty() { bulk } else { counted };
                    made.most().map_or(NOBODY, |o| MainOwner {
                        author: o.author,
                        commits: o.commits,
                        of: made.total(),
                    })
                },
            )
            .collect();
        MainOwners(owners)
    }

    pub fn get(&self, file: FileId) -> Option<MainOwner> {
        let owner = self.0.get(file.idx()).copied();
        owner.filter(|&o| o != NOBODY)
    }

    pub fn who(&self, file: FileId) -> Option<AuthorId> {
        self.get(file).map(|o| o.author)
    }
}

/// Code lines at HEAD by the state of each file's main owner (Active, Quiet, Gone), and the lines of files no person ever changed.
pub fn knowledge(code: &[(FileId, u32)], owners: &MainOwners, lasts: &Lasts) -> Knowledge {
    let mut k = [0u64; 4];
    for &(file, loc) in code {
        let slot = match owners.who(file).map(|p| lasts.presence(p)) {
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
pub fn touches(a: &Analysis<'_>, hot: &[FileId]) -> Touches {
    let (track, by_file, span) = (a.track(), a.by_file(), a.span());
    let mut touched = vec![false; span.len()];
    for file in hot {
        for &p in by_file.within(file.idx(), span) {
            if let Some(slot) = touched.get_mut(p as usize - span.start) {
                *slot = true;
            }
        }
    }
    let mut t = Touches {
        commits: 0,
        hotspot_commits: 0,
        fix_commits: 0,
        hotspot_fix_commits: 0,
    };
    let kinds = track.kind.get(span.clone()).unwrap_or_default();
    let makers = track.who.get(span.clone()).unwrap_or_default();
    let flags = track.flags.get(span.clone()).unwrap_or_default();
    for (((&kind, &who), &flags), touched) in kinds.iter().zip(makers).zip(flags).zip(touched) {
        if flags & Track::BULK != 0 || Track::person(who).is_none() {
            continue;
        }
        let fix = kind == CommitKind::Fix as u8;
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
        let owners = MainOwners::of(&a);
        let told = |path: &str| {
            let found = owners.get(file(path));
            found.map(|o| (o.author, o.commits, o.of))
        };
        let (ann, bob) = (id_of(&index, ANN), id_of(&index, BOB));
        assert_eq!(told("src/f00.rs"), Some((bob, 1, 1)));
        assert_eq!(told("src/f01.rs"), Some((ann, 2, 3)));
        assert_eq!(told("src/none.rs"), None);
        let lasts = Lasts::of(&index, &[], ANCHOR);
        let k = knowledge(&Code::of(&a).files, &owners, &lasts);
        assert_eq!((k.lines, k.active, k.nobody), (60, 60, 0));
    }
}
