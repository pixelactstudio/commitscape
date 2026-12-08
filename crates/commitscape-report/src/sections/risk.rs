use std::collections::{HashMap, HashSet};

use commitscape_core::{AuthorId, FileId, Index};
use commitscape_metrics::{is_lockfile, Analysis, DirectoryOwnership, Owner, Window};
use serde::Serialize;

use super::{Held, Input};
use crate::api::{self, role_word, wider_where, Context};
use crate::lists::{ListPage, Lists};
use crate::presence::{Lasts, Presence, ACTIVE_DAYS, QUIET_DAYS};

pub const PATH: &str = "/api/risk";

pub const HOTSPOT_CHURN: u32 = 3;

pub const HOTSPOT_PERCENTILE: usize = 75;

pub const COUPLED_STRONG: f64 = 0.5;

pub const COUPLED_MODERATE: f64 = 0.3;

pub const COUPLED_WEAK: f64 = 0.15;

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
    pub quiet: Vec<DepartedFolder>,
    pub islands: Vec<Island>,
    pub folders: Vec<FolderOwners>,
    pub basis: RiskBasis,
    pub lists: Lists,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum Strength {
    Strong,
    Moderate,
    Weak,
}

impl Strength {
    /// How strong a Change Coupling degree is: strong from 0.5, moderate from 0.3, weak from 0.15; None below.
    pub fn of(degree: f64) -> Option<Strength> {
        if degree >= COUPLED_STRONG {
            Some(Strength::Strong)
        } else if degree >= COUPLED_MODERATE {
            Some(Strength::Moderate)
        } else if degree >= COUPLED_WEAK {
            Some(Strength::Weak)
        } else {
            None
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RiskBasis {
    pub commits: u32,
    pub files: u32,
    pub code_files: u32,
    pub hotspots: HotspotBasis,
    pub coupling: CouplingBasis,
    pub owners: OwnersBasis,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct HotspotBasis {
    pub min_churn: u32,
    pub percentile: u32,
    pub least_churn: Option<u32>,
    pub least_lines: Option<u32>,
    pub files: u32,
    pub wider: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CouplingBasis {
    pub support: u32,
    pub strong: f64,
    pub moderate: f64,
    pub weak: f64,
    pub files: u32,
    pub pairs: u32,
    pub strong_pairs: u32,
    pub moderate_pairs: u32,
    pub weak_pairs: u32,
    pub wider: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct OwnersBasis {
    pub active_days: u32,
    pub quiet_days: u32,
    pub departed_share: f64,
    pub island_commits: u32,
    pub min_commits: u32,
    pub folders: u32,
    pub folders_all: u32,
    pub active: u32,
    pub quiet: u32,
    pub gone: u32,
    pub islands_wider: Option<String>,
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
    pub strength: Strength,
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
    pub state: Presence,
    pub last_commit: Option<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct DepartedFolder {
    pub folder: String,
    pub lines: u64,
    pub commits: u32,
    pub departed_share: f64,
    pub quiet_share: f64,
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

struct Hot {
    found: Vec<(FileId, u32, u32, u64, String)>,
    least_churn: Option<u64>,
    least_lines: Option<u64>,
    changed: usize,
}

fn hot(a: &Analysis<'_>) -> Hot {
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
    let least_churn = percentile(&churns, HOTSPOT_PERCENTILE);
    let least_lines = percentile(&lines, HOTSPOT_PERCENTILE);
    let count = changed.len();
    let (Some(lc), Some(ll)) = (least_churn, least_lines) else {
        return Hot {
            found: Vec::new(),
            least_churn,
            least_lines,
            changed: count,
        };
    };
    let mut found: Vec<(FileId, u32, u32, u64, String)> = changed
        .into_iter()
        .filter(|&(_, churn, loc)| {
            churn >= HOTSPOT_CHURN && u64::from(churn) >= lc && u64::from(loc) >= ll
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
    found.sort_by(|x, y| y.3.cmp(&x.3).then_with(|| x.4.cmp(&y.4)));
    Hot {
        found,
        least_churn,
        least_lines,
        changed: count,
    }
}

/// The Hotspots of a Window: Source files at HEAD of every Role, lockfiles aside, with Churn of at least 3 whose Churn and lines are both at or above the 75th percentile of the Source files the Window changed, ranked by Churn times lines.
pub fn hotspots(a: &Analysis<'_>, cx: &Context<'_>) -> Vec<Hotspot> {
    rows_of(a, cx, hot(a).found)
}

fn rows_of(
    a: &Analysis<'_>,
    cx: &Context<'_>,
    hot: Vec<(FileId, u32, u32, u64, String)>,
) -> Vec<Hotspot> {
    let index = a.index();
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

fn files_changed(a: &Analysis<'_>) -> u32 {
    let options = a.options();
    let mut seen: HashSet<FileId> = HashSet::new();
    for c in a.window_commits() {
        if c.is_merge() || options.is_bulk(c) {
            continue;
        }
        seen.extend(a.index().changes_of(c).iter().map(|ch| ch.file));
    }
    seen.len() as u32
}

fn coupled(a: &Analysis<'_>) -> commitscape_metrics::Coupling {
    let support = a.options().coupling_support.max(1);
    a.coupling_by_people_where(
        &|p| p.both >= support && p.jaccard >= COUPLED_WEAK,
        COUPLED_LIMIT,
    )
}

fn owner_share(index: &Index, cx: &Context<'_>, o: &Owner, whole: u32, lasts: &Lasts) -> OwnerShare {
    let state = lasts.presence(o.author);
    OwnerShare {
        person: cx.person(index, o.author),
        commits: o.commits,
        share: share(o.commits, whole),
        active: state == Presence::Active,
        state,
        last_commit: lasts.last(o.author),
    }
}

fn owner_shares(
    index: &Index,
    cx: &Context<'_>,
    d: &DirectoryOwnership,
    lasts: &Lasts,
) -> Vec<OwnerShare> {
    d.owners
        .iter()
        .take(OWNERS_SHOWN)
        .map(|o| owner_share(index, cx, o, d.commits, lasts))
        .collect()
}

fn commits_by(d: &DirectoryOwnership, lasts: &Lasts, state: Presence) -> u32 {
    d.owners
        .iter()
        .filter(|o| lasts.presence(o.author) == state)
        .map(|o| o.commits)
        .sum()
}

fn kept_folders(
    index: &Index,
    cx: &Context<'_>,
    listed: Vec<(&DirectoryOwnership, f64)>,
    lasts: &Lasts,
    lines: &HashMap<Vec<u8>, u64>,
) -> Vec<DepartedFolder> {
    let mut kept: Vec<(DepartedFolder, f64)> = listed
        .iter()
        .filter(|&&(d, left)| {
            !listed.iter().any(|&(outer, outer_left)| {
                outer.dir.len() < d.dir.len() && d.dir.starts_with(&outer.dir) && outer_left >= left
            })
        })
        .map(|&(d, left)| {
            let lines = lines.get(&d.dir).copied().unwrap_or(0);
            (
                DepartedFolder {
                    folder: folder_name(&d.dir),
                    lines,
                    commits: d.commits,
                    departed_share: share(commits_by(d, lasts, Presence::Gone), d.commits),
                    quiet_share: share(commits_by(d, lasts, Presence::Quiet), d.commits),
                    owners: owner_shares(index, cx, d, lasts),
                },
                lines as f64 * left,
            )
        })
        .collect();
    kept.sort_by(|x, y| {
        y.1.total_cmp(&x.1)
            .then_with(|| x.0.folder.cmp(&y.0.folder))
    });
    kept.into_iter().map(|(d, _)| d).collect()
}

/// The folders whose commits over the whole history were mostly made by people who are Gone (no default-branch commit in the 365 days up to the anchor), a folder nested in a listed one dropped when that one's departed share is at least its own, ranked by Source lines times the departed share.
pub fn departed(
    index: &Index,
    cx: &Context<'_>,
    directories: &[DirectoryOwnership],
    lasts: &Lasts,
    lines: &HashMap<Vec<u8>, u64>,
) -> Vec<DepartedFolder> {
    let listed: Vec<(&DirectoryOwnership, f64)> = directories
        .iter()
        .filter(|d| d.commits > 0)
        .map(|d| {
            let gone = commits_by(d, lasts, Presence::Gone);
            (d, f64::from(gone) / f64::from(d.commits))
        })
        .filter(|&(_, left)| left > DEPARTED_SHARE)
        .collect();
    kept_folders(index, cx, listed, lasts, lines)
}

/// The folders not listed as departed whose commits over the whole history were mostly made by people who are Quiet or Gone, ranked by Source lines times that share: owners who may be leaving.
pub fn quiet(
    index: &Index,
    cx: &Context<'_>,
    directories: &[DirectoryOwnership],
    lasts: &Lasts,
    lines: &HashMap<Vec<u8>, u64>,
) -> Vec<DepartedFolder> {
    let listed: Vec<(&DirectoryOwnership, f64)> = directories
        .iter()
        .filter(|d| d.commits > 0)
        .filter_map(|d| {
            let gone = commits_by(d, lasts, Presence::Gone);
            let quiet = commits_by(d, lasts, Presence::Quiet);
            let whole = f64::from(d.commits);
            let away = f64::from(gone + quiet) / whole;
            (f64::from(gone) / whole <= DEPARTED_SHARE && away > DEPARTED_SHARE)
                .then_some((d, away))
        })
        .collect();
    kept_folders(index, cx, listed, lasts, lines)
}

/// The Knowledge Islands of a Window: folders with Bus Factor 1 and at least 10 commits whose one holder is Active, ranked by Source lines.
pub fn islands(
    index: &Index,
    cx: &Context<'_>,
    held_alone: &[&DirectoryOwnership],
    lasts: &Lasts,
    lines: &HashMap<Vec<u8>, u64>,
) -> Vec<Island> {
    let mut out: Vec<Island> = held_alone
        .iter()
        .filter(|d| d.commits >= ISLAND_COMMITS)
        .filter_map(|d| {
            let holder = d.owners.first()?;
            (lasts.presence(holder.author) == Presence::Active).then(|| Island {
                folder: folder_name(&d.dir),
                lines: lines.get(&d.dir).copied().unwrap_or(0),
                commits: d.commits,
                owner: owner_share(index, cx, holder, d.commits, lasts),
            })
        })
        .collect();
    out.sort_by(|x, y| y.lines.cmp(&x.lines).then_with(|| x.folder.cmp(&y.folder)));
    out
}

fn has_island(d: &[&DirectoryOwnership], lasts: &Lasts) -> bool {
    d.iter().any(|d| {
        d.commits >= ISLAND_COMMITS
            && d.owners
                .first()
                .is_some_and(|h| lasts.presence(h.author) == Presence::Active)
    })
}

fn people_by_state(directories: &[DirectoryOwnership], lasts: &Lasts) -> [u32; 3] {
    let owners: HashSet<AuthorId> = directories
        .iter()
        .flat_map(|d| d.owners.iter().map(|o| o.author))
        .collect();
    let mut out = [0u32; 3];
    for id in owners {
        let slot = match lasts.presence(id) {
            Presence::Active => 0,
            Presence::Quiet => 1,
            Presence::Gone => 2,
        };
        if let Some(n) = out.get_mut(slot) {
            *n += 1;
        }
    }
    out
}

impl Risk {
    /// The Risk map of one Window: Hotspots, Change Coupling (strong, moderate and weak pairs), Code whose owners left and whose owners are quiet (always over the whole history), Knowledge Islands, every folder Ownership lists with its top three owners, and the basis: what the Window held and the thresholds each list needed.
    pub fn of(input: &Input<'_>, held: &impl Held, a: &Analysis<'_>, label: &str) -> Risk {
        let index = input.index;
        let cx = input.context(label);
        let lasts = Lasts::of(index, input.mainline, input.anchor);
        let lines = source_lines(index);
        let shared = held.shared(a);
        let coupling = coupled(a);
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
                owners: owner_shares(index, &cx, d, &lasts),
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
        let found = hot(a);
        let hot_files = found.found.len() as u32;
        let hotspots_wider = if found.found.is_empty() {
            wider_where(a, |w| !hot(w).found.is_empty())
        } else {
            None
        };
        let coupling_rows: Vec<CoupledRow> = coupling
            .pairs
            .iter()
            .map(|p| CoupledRow {
                first: index.paths.path_lossy(p.first),
                second: index.paths.path_lossy(p.second),
                first_role: role_word(index.paths.path(p.first).unwrap_or_default()),
                second_role: role_word(index.paths.path(p.second).unwrap_or_default()),
                together: p.both,
                degree: rounded(p.jaccard),
                strength: Strength::of(p.jaccard).unwrap_or(Strength::Weak),
                first_given_second: rounded(p.first_given_second),
                second_given_first: rounded(p.second_given_first),
            })
            .collect();
        let pairs_of = |s: Strength| coupling_rows.iter().filter(|c| c.strength == s).count() as u32;
        let coupling_wider = if coupling.kept == 0 {
            wider_where(a, |w| coupled(w).kept > 0)
        } else {
            None
        };
        let held_alone = shared.ownership.held_alone();
        let islands_wider = if has_island(&held_alone, &lasts) {
            None
        } else {
            wider_where(a, |w| has_island(&held.shared(w).ownership.held_alone(), &lasts))
        };
        let [active, quiet_people, gone] = people_by_state(&all.ownership.directories, &lasts);
        let min_commits = a.options().ownership_min_commits;
        let enough = |d: &&DirectoryOwnership| d.commits >= min_commits;
        let counts = a.commits();
        let basis = RiskBasis {
            commits: counts.counted as u32,
            files: files_changed(a),
            code_files: found.changed as u32,
            hotspots: HotspotBasis {
                min_churn: HOTSPOT_CHURN,
                percentile: HOTSPOT_PERCENTILE as u32,
                least_churn: found.least_churn.map(|n| n as u32),
                least_lines: found.least_lines.map(|n| n as u32),
                files: hot_files,
                wider: hotspots_wider,
            },
            coupling: CouplingBasis {
                support: coupling.support,
                strong: COUPLED_STRONG,
                moderate: COUPLED_MODERATE,
                weak: COUPLED_WEAK,
                files: coupling.files,
                pairs: coupling.kept as u32,
                strong_pairs: pairs_of(Strength::Strong),
                moderate_pairs: pairs_of(Strength::Moderate),
                weak_pairs: pairs_of(Strength::Weak),
                wider: coupling_wider,
            },
            owners: OwnersBasis {
                active_days: ACTIVE_DAYS as u32,
                quiet_days: QUIET_DAYS as u32,
                departed_share: DEPARTED_SHARE,
                island_commits: ISLAND_COMMITS,
                min_commits,
                folders: shared.ownership.directories.iter().filter(enough).count() as u32,
                folders_all: all.ownership.directories.iter().filter(enough).count() as u32,
                active,
                quiet: quiet_people,
                gone,
                islands_wider,
            },
        };
        Risk {
            window: label.to_string(),
            hotspots: rows_of(a, &cx, found.found),
            coupling: coupling_rows,
            departed: departed(index, &cx, &all.ownership.directories, &lasts, &lines),
            quiet: quiet(index, &cx, &all.ownership.directories, &lasts, &lines),
            islands: islands(index, &cx, &held_alone, &lasts, &lines),
            folders,
            basis,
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
    use crate::presence::Presence;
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
    fn coupling_needs_five_commits_together_and_is_strong_moderate_or_weak() {
        let index = Script::new()
            .commits(6, 100, ANN, &["src/x.rs", "src/y.rs"])
            .commits(5, 80, ANN, &["src/x.rs", "src/z.rs"])
            .commits(20, 60, BOB, &["src/z.rs"])
            .commits(4, 40, BOB, &["src/u.rs", "src/v.rs"])
            .index();
        let r = risk_of(&index, Span::All);
        assert_eq!(r.coupling.len(), 2);
        assert_eq!(r.coupling[1].strength, Strength::Weak);
        assert_eq!(r.coupling[1].degree, 0.161);
        assert_eq!(r.coupling[0].strength, Strength::Strong);
        assert_eq!(r.basis.coupling.pairs, 2);
        assert_eq!(
            (r.basis.coupling.strong_pairs, r.basis.coupling.weak_pairs),
            (1, 1)
        );
        assert_eq!(r.basis.coupling.support, 5);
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
            .commits(10, 600, ANN, &["legacy/inner/a.rs"])
            .commits(6, 580, ANN, &["keep/a.rs"])
            .commits(10, 560, ANN, &["keep/deep/c.rs"])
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
            .commits(12, 500, ANN, &["solo/a.rs"])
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
    fn strengths_start_at_half_a_third_and_a_sixth() {
        assert_eq!(Strength::of(0.5), Some(Strength::Strong));
        assert_eq!(Strength::of(0.499), Some(Strength::Moderate));
        assert_eq!(Strength::of(0.3), Some(Strength::Moderate));
        assert_eq!(Strength::of(0.299), Some(Strength::Weak));
        assert_eq!(Strength::of(0.15), Some(Strength::Weak));
        assert_eq!(Strength::of(0.149), None);
    }

    #[test]
    fn owners_quiet_for_half_a_year_are_a_warning_not_owners_who_left() {
        let index = Script::new()
            .commits(10, 900, ANN, &["gone/a.rs"])
            .commits(10, 200, CAT, &["quiet/a.rs"])
            .commits(2, 30, BOB, &["quiet/b.rs"])
            .commits(30, 20, BOB, &["busy/a.rs"])
            .lines("gone/a.rs", 10)
            .lines("quiet/a.rs", 30)
            .index();
        let r = risk_of(&index, Span::All);
        assert_eq!(folders(&r.departed, |d| &d.folder), ["gone/"]);
        assert_eq!(folders(&r.quiet, |d| &d.folder), ["quiet/"]);
        let quiet = &r.quiet[0];
        assert_eq!((quiet.departed_share, quiet.quiet_share), (0.0, 0.833));
        let cat = &quiet.owners[0];
        assert_eq!(cat.person.name, "Cat");
        assert_eq!(cat.state, Presence::Quiet);
        assert!(!cat.active);
        assert_eq!(cat.last_commit, Some(ANCHOR - 191 * DAY));
        let ann = &r.departed[0].owners[0];
        assert_eq!(ann.state, Presence::Gone);
        assert_eq!(ann.last_commit, Some(ANCHOR - 891 * DAY));
        let owners = &r.basis.owners;
        assert_eq!(
            (owners.active, owners.quiet, owners.gone),
            (1, 1, 1)
        );
        assert_eq!((owners.active_days, owners.quiet_days), (180, 365));
    }

    #[test]
    fn an_empty_list_says_what_the_window_held_and_which_wider_window_has_enough() {
        let index = Script::new()
            .commits(8, 300, ANN, &["src/a.rs", "src/b.rs"])
            .commits(3, 200, ANN, &["src/c.rs"])
            .commit(10, BOB, &["README.md"])
            .lines("src/a.rs", 40)
            .lines("src/b.rs", 40)
            .lines("src/c.rs", 5)
            .index();
        let month = risk_of(&index, Span::Month);
        assert!(month.hotspots.is_empty());
        assert!(month.coupling.is_empty());
        assert_eq!(month.basis.commits, 1);
        assert_eq!(month.basis.files, 1);
        assert_eq!(month.basis.code_files, 0);
        assert_eq!(month.basis.hotspots.min_churn, 3);
        assert_eq!(month.basis.hotspots.percentile, 75);
        assert_eq!(month.basis.hotspots.files, 0);
        assert_eq!(month.basis.hotspots.wider.as_deref(), Some("1y"));
        assert_eq!(month.basis.coupling.wider.as_deref(), Some("1y"));
        let year = risk_of(&index, Span::Year);
        assert_eq!(year.basis.hotspots.wider, None);
        assert!(!year.hotspots.is_empty());
        assert_eq!(year.basis.hotspots.least_churn, Some(8));
        let all = risk_of(&index, Span::All);
        assert_eq!(all.basis.coupling.wider, None);
        let never = risk_of(
            &Script::new().commit(5, ANN, &["src/a.rs"]).index(),
            Span::All,
        );
        assert!(never.coupling.is_empty());
        assert_eq!(never.basis.coupling.wider, None);
        assert_eq!(never.basis.coupling.files, 0);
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
