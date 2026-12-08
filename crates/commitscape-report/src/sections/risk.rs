use std::collections::{HashMap, HashSet};

use commitscape_core::{AuthorId, FileId, Index};
use commitscape_metrics::{is_lockfile, Analysis, DirectoryOwnership, Owner, Window};
use serde::Serialize;

use super::{active, Held, Input};
use crate::api::{self, role_word, Context};
use crate::lists::{ListPage, Lists};

pub const PATH: &str = "/api/risk";

pub const HOTSPOT_CHURN: u32 = 3;

pub const HOTSPOT_PERCENTILE: usize = 75;

pub const COUPLED_DEGREE: f64 = 0.3;

pub const COUPLED_LIMIT: usize = 20_000;

pub const DEPARTED_SHARE: f64 = 0.5;

pub const ISLAND_COMMITS: u32 = 10;

pub const OWNERS_SHOWN: usize = 3;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Risk {
    pub window: String,
    pub hotspots: Vec<Hotspot>,
    pub coupling: Vec<CoupledRow>,
    pub departed: Vec<DepartedFolder>,
    pub islands: Vec<Island>,
    pub folders: Vec<FolderOwners>,
    pub lists: Lists,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Hotspot {
    pub path: String,
    pub role: String,
    pub lines: u32,
    pub churn: u32,
    pub score: u64,
    pub last_touched: i64,
    pub owners: Vec<api::PersonCommits>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CoupledRow {
    pub first: String,
    pub second: String,
    pub first_role: String,
    pub second_role: String,
    pub together: u32,
    pub degree: f64,
    pub first_given_second: f64,
    pub second_given_first: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct OwnerShare {
    pub person: api::PersonRef,
    pub commits: u32,
    pub share: f64,
    pub active: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct DepartedFolder {
    pub folder: String,
    pub lines: u64,
    pub commits: u32,
    pub departed_share: f64,
    pub owners: Vec<OwnerShare>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Island {
    pub folder: String,
    pub lines: u64,
    pub commits: u32,
    pub owner: OwnerShare,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FolderOwners {
    pub folder: String,
    pub commits: u32,
    pub bus_factor: u32,
    pub owners: Vec<OwnerShare>,
}

fn rounded(x: f64) -> f64 {
    (x * 1000.0).round() / 1000.0
}

fn share(part: u32, whole: u32) -> f64 {
    if whole == 0 {
        0.0
    } else {
        rounded(f64::from(part) / f64::from(whole))
    }
}

/// The value at a percentile of some numbers by nearest rank: the smallest one at least that share of them are at or below. With fewer than four numbers the 75th is the largest.
pub fn percentile(values: &[u64], percent: usize) -> Option<u64> {
    let mut sorted = values.to_vec();
    sorted.sort_unstable();
    let rank = (sorted.len() * percent).div_ceil(100);
    sorted.get(rank.max(1) - 1).copied()
}

/// A folder as the Risk map names it: its path with a trailing slash, and empty for the repository's root.
pub fn folder_name(dir: &[u8]) -> String {
    String::from_utf8_lossy(dir).into_owned()
}

/// The lines of the Source files at HEAD under each folder, the root included.
pub fn source_lines(index: &Index) -> HashMap<Vec<u8>, u64> {
    let mut out: HashMap<Vec<u8>, u64> = HashMap::new();
    for h in index.head.iter().filter(|h| h.class.is_code()) {
        let Some(path) = index.paths.path(h.file) else {
            continue;
        };
        *out.entry(Vec::new()).or_default() += u64::from(h.loc);
        for (i, &b) in path.iter().enumerate() {
            if let (b'/', Some(dir)) = (b, path.get(..=i)) {
                *out.entry(dir.to_vec()).or_default() += u64::from(h.loc);
            }
        }
    }
    out
}

fn owners_of(a: &Analysis<'_>, files: &HashSet<FileId>) -> HashMap<FileId, Vec<Owner>> {
    let index = a.index();
    let options = a.options();
    let mut counted: HashMap<(FileId, AuthorId), u32> = HashMap::new();
    for c in a.window_commits() {
        if c.is_merge() || options.is_bulk(c) {
            continue;
        }
        let Some(person) = a.person_of(c) else {
            continue;
        };
        for change in index.changes_of(c) {
            if files.contains(&change.file) {
                *counted.entry((change.file, person)).or_default() += 1;
            }
        }
    }
    let mut out: HashMap<FileId, Vec<Owner>> = HashMap::new();
    for ((file, author), commits) in counted {
        out.entry(file).or_default().push(Owner { author, commits });
    }
    for owners in out.values_mut() {
        owners.sort_by(|a, b| b.commits.cmp(&a.commits).then(a.author.cmp(&b.author)));
    }
    out
}

/// The Hotspots of a Window: Source files at HEAD of every Role, lockfiles aside, with Churn of at least 3 whose Churn and lines are both at or above the 75th percentile of the Source files the Window changed, ranked by Churn times lines.
pub fn hotspots(a: &Analysis<'_>, cx: &Context<'_>) -> Vec<Hotspot> {
    let index = a.index();
    let changed: Vec<(FileId, u32, u32)> = index
        .head
        .iter()
        .filter(|h| h.class.is_code())
        .filter(|h| !index.paths.path(h.file).is_some_and(is_lockfile))
        .map(|h| (h.file, a.churn_of(h.file), h.loc))
        .filter(|&(_, churn, _)| churn >= 1)
        .collect();
    let churns: Vec<u64> = changed.iter().map(|&(_, c, _)| u64::from(c)).collect();
    let lines: Vec<u64> = changed.iter().map(|&(_, _, l)| u64::from(l)).collect();
    let (Some(least_churn), Some(least_lines)) = (
        percentile(&churns, HOTSPOT_PERCENTILE),
        percentile(&lines, HOTSPOT_PERCENTILE),
    ) else {
        return Vec::new();
    };
    let mut hot: Vec<(FileId, u32, u32, u64, String)> = changed
        .into_iter()
        .filter(|&(_, churn, loc)| {
            churn >= HOTSPOT_CHURN
                && u64::from(churn) >= least_churn
                && u64::from(loc) >= least_lines
        })
        .map(|(file, churn, loc)| {
            (
                file,
                churn,
                loc,
                u64::from(churn) * u64::from(loc),
                index.paths.path_lossy(file),
            )
        })
        .collect();
    hot.sort_by(|x, y| y.3.cmp(&x.3).then_with(|| x.4.cmp(&y.4)));
    let files: HashSet<FileId> = hot.iter().map(|h| h.0).collect();
    let owners = owners_of(a, &files);
    hot.into_iter()
        .map(|(file, churn, loc, score, path)| Hotspot {
            role: role_word(path.as_bytes()),
            path,
            lines: loc,
            churn,
            score,
            last_touched: a.history_of(file).map_or(0, |h| h.last_touched),
            owners: owners
                .get(&file)
                .map(|o| {
                    o.iter()
                        .take(OWNERS_SHOWN)
                        .map(|o| api::PersonCommits {
                            person: cx.person(index, o.author),
                            commits: o.commits,
                        })
                        .collect()
                })
                .unwrap_or_default(),
        })
        .collect()
}

fn owner_shares(
    index: &Index,
    cx: &Context<'_>,
    d: &DirectoryOwnership,
    active: &HashSet<AuthorId>,
) -> Vec<OwnerShare> {
    d.owners
        .iter()
        .take(OWNERS_SHOWN)
        .map(|o| OwnerShare {
            person: cx.person(index, o.author),
            commits: o.commits,
            share: share(o.commits, d.commits),
            active: active.contains(&o.author),
        })
        .collect()
}

/// The folders whose commits over the whole history were mostly made by people who are no longer Active, a folder nested in a listed one dropped when that one's departed share is at least its own, ranked by Source lines times the departed share.
pub fn departed(
    index: &Index,
    cx: &Context<'_>,
    directories: &[DirectoryOwnership],
    active: &HashSet<AuthorId>,
    lines: &HashMap<Vec<u8>, u64>,
) -> Vec<DepartedFolder> {
    let listed: Vec<(&DirectoryOwnership, u32, f64)> = directories
        .iter()
        .filter_map(|d| {
            let gone: u32 = d
                .owners
                .iter()
                .filter(|o| !active.contains(&o.author))
                .map(|o| o.commits)
                .sum();
            let left = f64::from(gone) / f64::from(d.commits.max(1));
            (d.commits > 0 && left > DEPARTED_SHARE).then_some((d, gone, left))
        })
        .collect();
    let mut kept: Vec<(DepartedFolder, f64)> = listed
        .iter()
        .filter(|&&(d, _, left)| {
            !listed.iter().any(|&(outer, _, outer_left)| {
                outer.dir.len() < d.dir.len() && d.dir.starts_with(&outer.dir) && outer_left >= left
            })
        })
        .map(|&(d, gone, _)| {
            let lines = lines.get(&d.dir).copied().unwrap_or(0);
            let left = share(gone, d.commits);
            (
                DepartedFolder {
                    folder: folder_name(&d.dir),
                    lines,
                    commits: d.commits,
                    departed_share: left,
                    owners: owner_shares(index, cx, d, active),
                },
                lines as f64 * f64::from(gone) / f64::from(d.commits),
            )
        })
        .collect();
    kept.sort_by(|x, y| {
        y.1.total_cmp(&x.1)
            .then_with(|| x.0.folder.cmp(&y.0.folder))
    });
    kept.into_iter().map(|(d, _)| d).collect()
}

/// The Knowledge Islands of a Window: folders with Bus Factor 1 and at least 10 commits whose one holder is Active, ranked by Source lines.
pub fn islands(
    index: &Index,
    cx: &Context<'_>,
    held_alone: &[&DirectoryOwnership],
    active: &HashSet<AuthorId>,
    lines: &HashMap<Vec<u8>, u64>,
) -> Vec<Island> {
    let mut out: Vec<Island> = held_alone
        .iter()
        .filter(|d| d.commits >= ISLAND_COMMITS)
        .filter_map(|d| {
            let holder = d.owners.first()?;
            active.contains(&holder.author).then(|| Island {
                folder: folder_name(&d.dir),
                lines: lines.get(&d.dir).copied().unwrap_or(0),
                commits: d.commits,
                owner: OwnerShare {
                    person: cx.person(index, holder.author),
                    commits: holder.commits,
                    share: share(holder.commits, d.commits),
                    active: true,
                },
            })
        })
        .collect();
    out.sort_by(|x, y| y.lines.cmp(&x.lines).then_with(|| x.folder.cmp(&y.folder)));
    out
}

impl Risk {
    /// The Risk map of one Window: Hotspots, Change Coupling, Code whose owners left (always over the whole history), Knowledge Islands, and every folder Ownership lists with its top three owners.
    pub fn of(input: &Input<'_>, held: &impl Held, a: &Analysis<'_>, label: &str) -> Risk {
        let index = input.index;
        let cx = input.context(label);
        let active = active(index, input.mainline, input.anchor);
        let lines = source_lines(index);
        let shared = held.shared(a);
        let support = a.options().coupling_support.max(1);
        let coupling = a.coupling_by_people_where(
            &|p| p.both >= support && p.jaccard >= COUPLED_DEGREE,
            COUPLED_LIMIT,
        );
        let whole = Analysis::on(
            index,
            input.mainline,
            Window::all(input.anchor),
            input.options,
        );
        let all = held.shared(&whole);
        let mut folders: Vec<FolderOwners> = shared
            .ownership
            .directories
            .iter()
            .map(|d| FolderOwners {
                folder: folder_name(&d.dir),
                commits: d.commits,
                bus_factor: d.bus_factor,
                owners: owner_shares(index, &cx, d, &active),
            })
            .collect();
        folders.sort_by(|x, y| x.folder.cmp(&y.folder));
        let mut lists = Lists::new();
        let directories = shared.ownership.directory_count as usize;
        if directories > folders.len() {
            lists.insert(
                "folders".to_string(),
                ListPage::capped(directories, folders.len()),
            );
        }
        if coupling.kept as usize > coupling.pairs.len() {
            lists.insert(
                "coupling".to_string(),
                ListPage::capped(coupling.kept as usize, coupling.pairs.len()),
            );
        }
        Risk {
            window: label.to_string(),
            hotspots: hotspots(a, &cx),
            coupling: coupling
                .pairs
                .iter()
                .map(|p| CoupledRow {
                    first: index.paths.path_lossy(p.first),
                    second: index.paths.path_lossy(p.second),
                    first_role: role_word(index.paths.path(p.first).unwrap_or_default()),
                    second_role: role_word(index.paths.path(p.second).unwrap_or_default()),
                    together: p.both,
                    degree: rounded(p.jaccard),
                    first_given_second: rounded(p.first_given_second),
                    second_given_first: rounded(p.second_given_first),
                })
                .collect(),
            departed: departed(index, &cx, &all.ownership.directories, &active, &lines),
            islands: islands(index, &cx, &shared.ownership.held_alone(), &active, &lines),
            folders,
            lists,
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use commitscape_core::Index;
    use commitscape_metrics::{Options, Span};

    use super::super::scripted::{input, Script, ANCHOR, ANN, BOB, CAT, DAY};
    use super::super::Fresh;
    use super::*;

    fn risk_of(index: &Index, span: Span) -> Risk {
        let a = Analysis::new(index, span.window(ANCHOR), Options::default());
        Risk::of(&input(index, &[]), &Fresh, &a, span.label())
    }

    fn paths(hotspots: &[Hotspot]) -> Vec<&str> {
        hotspots.iter().map(|h| h.path.as_str()).collect()
    }

    fn folders<T>(rows: &[T], name: impl Fn(&T) -> &str) -> Vec<&str> {
        rows.iter().map(name).collect()
    }

    #[test]
    fn the_75th_percentile_is_by_nearest_rank() {
        assert_eq!(percentile(&[], 75), None);
        assert_eq!(percentile(&[5], 75), Some(5));
        assert_eq!(percentile(&[9, 1], 75), Some(9));
        assert_eq!(percentile(&[1, 2, 3], 75), Some(3));
        assert_eq!(percentile(&[4, 1, 3, 2], 75), Some(3));
        assert_eq!(percentile(&[1, 2, 3, 4, 5, 6, 7, 8], 75), Some(6));
    }

    #[test]
    fn with_fewer_than_four_files_a_hotspot_must_lead_on_both_churn_and_lines() {
        let script = || {
            Script::new()
                .commits(5, 50, ANN, &["src/a.rs"])
                .commits(3, 40, BOB, &["src/b.rs"])
                .commits(1, 30, ANN, &["src/c.rs"])
                .lines("src/b.rs", 30)
                .lines("src/c.rs", 5)
        };
        let r = risk_of(&script().lines("src/a.rs", 40).index(), Span::All);
        assert_eq!(paths(&r.hotspots), ["src/a.rs"]);
        let a = &r.hotspots[0];
        assert_eq!((a.churn, a.lines, a.score), (5, 40, 200));
        assert_eq!(a.owners.len(), 1);
        assert_eq!(a.owners[0].person.name, "Ann");
        assert_eq!(a.owners[0].commits, 5);
        assert_eq!(a.last_touched, ANCHOR - 46 * DAY);
        let none = risk_of(&script().lines("src/a.rs", 20).index(), Span::All);
        assert!(none.hotspots.is_empty());
        let few = risk_of(
            &Script::new().commits(2, 10, ANN, &["src/a.rs"]).index(),
            Span::All,
        );
        assert!(few.hotspots.is_empty());
    }

    #[test]
    fn prose_generated_files_and_lockfiles_are_never_hotspots_nor_counted() {
        let index = Script::new()
            .commits(10, 100, ANN, &["README.md"])
            .commits(10, 80, ANN, &["gen/x.generated.rs"])
            .commits(10, 60, ANN, &["Cargo.lock"])
            .commits(4, 40, BOB, &["src/a.rs"])
            .commits(3, 30, BOB, &["src/b.rs"])
            .lines("README.md", 500)
            .lines("gen/x.generated.rs", 500)
            .lines("Cargo.lock", 500)
            .lines("src/a.rs", 10)
            .lines("src/b.rs", 5)
            .index();
        assert_eq!(paths(&risk_of(&index, Span::All).hotspots), ["src/a.rs"]);
    }

    #[test]
    fn coupling_needs_five_commits_together_and_a_degree_of_point_three() {
        let index = Script::new()
            .commits(6, 100, ANN, &["src/x.rs", "src/y.rs"])
            .commits(5, 80, ANN, &["src/x.rs", "src/z.rs"])
            .commits(20, 60, BOB, &["src/z.rs"])
            .index();
        let r = risk_of(&index, Span::All);
        assert_eq!(r.coupling.len(), 1);
        let c = &r.coupling[0];
        assert_eq!(
            (c.first.as_str(), c.second.as_str()),
            ("src/x.rs", "src/y.rs")
        );
        assert_eq!(c.together, 6);
        assert_eq!(c.degree, 0.545);
        assert_eq!(c.second_given_first, 0.545);
        assert_eq!(c.first_given_second, 1.0);
    }

    #[test]
    fn a_bots_commits_never_make_a_coupling() {
        let bot = (
            "dependabot[bot]",
            "49699333+dependabot[bot]@users.noreply.github.com",
        );
        let index = Script::new()
            .commits(8, 100, bot, &["package.json", "web/package.json"])
            .commits(6, 80, ANN, &["src/x.rs", "src/y.rs"])
            .commits(2, 60, ANN, &["package.json"])
            .index();
        let r = risk_of(&index, Span::All);
        let pairs: Vec<(&str, &str)> = r
            .coupling
            .iter()
            .map(|c| (c.first.as_str(), c.second.as_str()))
            .collect();
        assert_eq!(pairs, [("src/x.rs", "src/y.rs")]);
    }

    #[test]
    fn code_whose_owners_left_is_over_the_whole_history_whatever_the_window() {
        let index = Script::new()
            .commits(10, 400, ANN, &["old/x.rs"])
            .commits(3, 10, BOB, &["new/y.rs"])
            .lines("old/x.rs", 50)
            .index();
        for span in [Span::Month, Span::All] {
            let r = risk_of(&index, span);
            assert_eq!(
                folders(&r.departed, |d| &d.folder),
                ["old/", ""],
                "{span:?}"
            );
            let old = &r.departed[0];
            assert_eq!((old.lines, old.commits, old.departed_share), (50, 10, 1.0));
            assert_eq!(old.owners.len(), 1);
            assert_eq!(old.owners[0].person.name, "Ann");
            assert!(!old.owners[0].active);
            assert_eq!(old.owners[0].share, 1.0);
            assert_eq!(r.departed[1].departed_share, 0.769);
        }
    }

    #[test]
    fn a_departed_folder_inside_one_left_at_least_as_much_is_dropped() {
        let index = Script::new()
            .commits(10, 400, ANN, &["legacy/inner/a.rs"])
            .commits(6, 380, ANN, &["keep/a.rs"])
            .commits(10, 360, ANN, &["keep/deep/c.rs"])
            .commits(4, 20, BOB, &["keep/b.rs"])
            .commits(30, 50, BOB, &["other/z.rs"])
            .index();
        let r = risk_of(&index, Span::All);
        let mut listed = folders(&r.departed, |d| &d.folder);
        listed.sort_unstable();
        assert_eq!(listed, ["keep/", "keep/deep/", "legacy/"]);
        let keep = r.departed.iter().find(|d| d.folder == "keep/");
        assert_eq!(keep.map(|d| d.departed_share), Some(0.8));
    }

    #[test]
    fn an_island_whose_holder_left_is_departed_code_and_not_an_island() {
        let index = Script::new()
            .commits(12, 300, ANN, &["solo/a.rs"])
            .commits(12, 20, CAT, &["mine/b.rs"])
            .lines("solo/a.rs", 7)
            .lines("mine/b.rs", 9)
            .index();
        let r = risk_of(&index, Span::All);
        assert_eq!(folders(&r.islands, |i| &i.folder), ["mine/"]);
        let island = &r.islands[0];
        assert_eq!((island.lines, island.commits), (9, 12));
        assert_eq!(island.owner.person.name, "Cat");
        assert!(island.owner.active);
        assert_eq!(island.owner.share, 1.0);
        assert_eq!(folders(&r.departed, |d| &d.folder), ["solo/"]);
        assert_eq!(folders(&r.folders, |f| &f.folder), ["", "mine/", "solo/"]);
        let root = &r.folders[0];
        assert_eq!(
            (root.commits, root.bus_factor, root.owners.len()),
            (24, 2, 2)
        );
        let month = risk_of(&index, Span::Month);
        assert_eq!(folders(&month.islands, |i| &i.folder), [""]);
        assert_eq!(folders(&month.departed, |d| &d.folder), ["solo/"]);
    }

    #[test]
    fn source_lines_add_up_under_every_folder() {
        let index = Script::new()
            .commit(1, ANN, &["a/b/c.rs", "a/d.rs", "README.md"])
            .lines("a/b/c.rs", 3)
            .lines("a/d.rs", 2)
            .lines("README.md", 9)
            .index();
        let lines = source_lines(&index);
        assert_eq!(lines.get(b"".as_slice()), Some(&5));
        assert_eq!(lines.get(b"a/".as_slice()), Some(&5));
        assert_eq!(lines.get(b"a/b/".as_slice()), Some(&3));
    }
}
