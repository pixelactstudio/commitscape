use std::collections::{HashMap, HashSet};

use commitscape_core::{AuthorId, CommitKind, FileId, Index, Month};
use commitscape_metrics::{is_lockfile, Analysis, DirectoryOwnership, Owner, Window};
use serde::Serialize;

use super::{Asked, Held, Input};
use crate::api::{self, role_word, wider_where, Context};
use crate::lists::{ListPage, Lists};
use crate::presence::{Lasts, Presence, ACTIVE_DAYS, QUIET_DAYS};

pub mod areas;
pub mod components;
pub mod coupling;
pub mod person;
pub mod summary;
pub mod trend;

pub use areas::HeldArea;
pub use coupling::{CoupledFile, CoupledGroup, CouplingKind};
pub use person::{RiskPeople, RiskPerson, PEOPLE_PATH, PERSON_PATH};
pub use summary::{Concentration, Knowledge, RiskSummary};
pub use trend::{RiskTrend, TREND_PATH};

pub const PATH: &str = "/api/risk";

pub const HOTSPOT_CHURN: u32 = 3;

pub const HOTSPOT_PERCENTILE: usize = 75;

pub const COUPLED_STRONG: f64 = 0.5;

pub const COUPLED_MODERATE: f64 = 0.3;

pub const COUPLED_WEAK: f64 = 0.15;

pub const COUPLED_LIMIT: usize = 20_000;

pub const DEPARTED_SHARE: f64 = 0.5;

pub const AREA_LINES: f64 = 0.8;

pub const ISLAND_COMMITS: u32 = 10;

pub const OWNERS_SHOWN: usize = 3;

pub const SPARK_POINTS: i64 = 60;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Risk {
    pub window: String,
    pub rank: Rank,
    pub summary: RiskSummary,
    pub periods: Periods,
    pub hotspots: Vec<Hotspot>,
    pub coupling: Vec<CoupledRow>,
    pub coupling_same_folder: Vec<CoupledRow>,
    pub groups: Vec<CoupledGroup>,
    pub coupled_files: Vec<CoupledFile>,
    pub folder_coupling: Vec<components::FolderCoupledRow>,
    pub departed: Vec<DepartedFolder>,
    pub quiet: Vec<DepartedFolder>,
    pub islands: Vec<Island>,
    pub folders: Vec<FolderOwners>,
    pub areas: Vec<HeldArea>,
    pub basis: RiskBasis,
    pub lists: Lists,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum Rank {
    Lines,
    Complexity,
}

impl Rank {
    /// The ranking a `rank` param names: `complexity` ranks Hotspots by Churn times complexity, anything else by Churn times lines.
    pub fn of(asked: &Asked) -> Rank {
        match asked.get("rank").map(String::as_str) {
            Some("complexity") => Rank::Complexity,
            _ => Rank::Lines,
        }
    }

    pub fn word(self) -> &'static str {
        match self {
            Rank::Lines => "lines",
            Rank::Complexity => "complexity",
        }
    }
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
pub struct Periods {
    pub step: String,
    pub starts: Vec<i64>,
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
    pub group_degree: f64,
    pub group_files: u32,
    pub files: u32,
    pub pairs: u32,
    pub strong_pairs: u32,
    pub moderate_pairs: u32,
    pub weak_pairs: u32,
    pub grouped_pairs: u32,
    pub wider: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct OwnersBasis {
    pub active_days: u32,
    pub quiet_days: u32,
    pub departed_share: f64,
    pub area_lines: f64,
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
    pub complexity: u32,
    pub complexity_mean: f64,
    pub complexity_score: u64,
    pub authors: u32,
    pub fixes: u32,
    pub churn_by: Vec<u32>,
    pub lines_added: Option<u64>,
    pub lines_removed: Option<u64>,
    pub net_lines: Option<i64>,
    pub last_touched: i64,
    pub owner: Option<OwnerShare>,
    pub owners: Vec<api::PersonCommits>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CoupledRow {
    pub first: String,
    pub second: String,
    pub first_role: String,
    pub second_role: String,
    pub cross_folder: bool,
    pub kind: CouplingKind,
    pub together: u32,
    pub first_commits: u32,
    pub second_commits: u32,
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
    pub next: Option<OwnerShare>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FolderOwners {
    pub folder: String,
    pub parent: Option<String>,
    pub depth: u32,
    pub lines: u64,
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

/// How deep a folder is: the root 0, `src/` 1, `src/a/` 2.
pub fn depth_of(dir: &[u8]) -> u32 {
    dir.iter().filter(|&&b| b == b'/').count() as u32
}

fn parent_dir(dir: &[u8]) -> Option<&[u8]> {
    if dir.is_empty() {
        return None;
    }
    let inner = dir.get(..dir.len() - 1).unwrap_or_default();
    Some(match inner.iter().rposition(|&b| b == b'/') {
        Some(i) => dir.get(..=i).unwrap_or_default(),
        None => &[],
    })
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

/// The people who changed each file in a Window's commits people made (merges and Bulk Commits aside), with their commits on it, most first.
pub fn people_by_file(
    a: &Analysis<'_>,
    only: Option<&HashSet<FileId>>,
) -> HashMap<FileId, Vec<Owner>> {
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
            if only.is_none_or(|files| files.contains(&change.file)) {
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

#[derive(Debug, Clone)]
pub struct HotFile {
    pub file: FileId,
    pub churn: u32,
    pub loc: u32,
    pub score: u64,
    pub complexity: u32,
    pub complexity_mean: f32,
    pub path: String,
}

impl HotFile {
    pub fn complexity_score(&self) -> u64 {
        u64::from(self.churn) * u64::from(self.complexity)
    }
}

pub struct Hot {
    pub found: Vec<HotFile>,
    least_churn: Option<u64>,
    least_lines: Option<u64>,
    changed: usize,
}

/// The Hotspots of a Window by the rule: Source files at HEAD of every Role, lockfiles aside, with Churn of at least 3 whose Churn and lines are both at or above the 75th percentile of the Source files the Window changed, ranked by Churn times lines.
pub fn hot(a: &Analysis<'_>) -> Hot {
    let index = a.index();
    let changed: Vec<(&commitscape_core::HeadFile, u32)> = index
        .head
        .iter()
        .filter(|h| h.class.is_code())
        .filter(|h| !index.paths.path(h.file).is_some_and(is_lockfile))
        .map(|h| (h, a.churn_of(h.file)))
        .filter(|&(_, churn)| churn >= 1)
        .collect();
    let churns: Vec<u64> = changed.iter().map(|&(_, c)| u64::from(c)).collect();
    let lines: Vec<u64> = changed.iter().map(|&(h, _)| u64::from(h.loc)).collect();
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
    let mut found: Vec<HotFile> = changed
        .into_iter()
        .filter(|&(h, churn)| {
            churn >= HOTSPOT_CHURN && u64::from(churn) >= lc && u64::from(h.loc) >= ll
        })
        .map(|(h, churn)| HotFile {
            file: h.file,
            churn,
            loc: h.loc,
            score: u64::from(churn) * u64::from(h.loc),
            complexity: h.indent_levels,
            complexity_mean: h.indent_mean,
            path: index.paths.path_lossy(h.file),
        })
        .collect();
    found.sort_by(|x, y| y.score.cmp(&x.score).then_with(|| x.path.cmp(&y.path)));
    Hot {
        found,
        least_churn,
        least_lines,
        changed: count,
    }
}

/// The Hotspots of a Window: Source files at HEAD of every Role, lockfiles aside, with Churn of at least 3 whose Churn and lines are both at or above the 75th percentile of the Source files the Window changed, ranked by Churn times lines.
pub fn hotspots(a: &Analysis<'_>, cx: &Context<'_>) -> Vec<Hotspot> {
    let periods = periods_of(a);
    let lasts = Lasts::of(a.index(), a.mainline().bits(), a.window().to);
    rows_of(a, cx, hot(a).found, &periods, &lasts)
}

enum Step {
    Month,
    Quarter,
    Year,
}

impl Step {
    fn unit(&self, month: Month) -> i64 {
        match self {
            Step::Month => month.0,
            Step::Quarter => month.0.div_euclid(3),
            Step::Year => month.0.div_euclid(12),
        }
    }

    fn start(&self, unit: i64) -> i64 {
        match self {
            Step::Month => Month(unit).start(),
            Step::Quarter => Month(unit * 3).start(),
            Step::Year => Month(unit * 12).start(),
        }
    }

    fn word(&self) -> &'static str {
        match self {
            Step::Month => "month",
            Step::Quarter => "quarter",
            Step::Year => "year",
        }
    }
}

struct Buckets {
    step: Step,
    first: i64,
    count: usize,
}

impl Buckets {
    fn of(a: &Analysis<'_>) -> Option<Buckets> {
        let window = a.window();
        let from = window
            .from
            .or_else(|| a.window_commits().next().map(|c| c.time))?;
        let to = window.to.max(from);
        let (start, end) = (Month::of(from), Month::of(to));
        let step = [Step::Month, Step::Quarter, Step::Year]
            .into_iter()
            .find(|s| s.unit(end) - s.unit(start) < SPARK_POINTS)
            .unwrap_or(Step::Year);
        let first = step.unit(start);
        let count = (step.unit(end) - first + 1).max(1) as usize;
        Some(Buckets { step, first, count })
    }

    fn at(&self, time: i64) -> Option<usize> {
        let n = self.step.unit(Month::of(time)) - self.first;
        usize::try_from(n).ok().filter(|&n| n < self.count)
    }
}

/// The calendar periods a Hotspot's Churn is counted by over a Window, for a sparkline: months, or quarters when that would be 60 points or more, or years; the whole history starts at its first commit.
pub fn periods_of(a: &Analysis<'_>) -> Periods {
    match Buckets::of(a) {
        Some(b) => Periods {
            step: b.step.word().to_string(),
            starts: (0..b.count as i64)
                .map(|n| b.step.start(b.first + n))
                .collect(),
        },
        None => Periods {
            step: "month".to_string(),
            starts: Vec::new(),
        },
    }
}

struct Detail {
    fixes: u32,
    churn_by: Vec<u32>,
    added: u64,
    removed: u64,
    counted: bool,
}

fn details(a: &Analysis<'_>, files: &HashSet<FileId>, count: usize) -> HashMap<FileId, Detail> {
    let index = a.index();
    let options = a.options();
    let buckets = Buckets::of(a);
    let mut out: HashMap<FileId, Detail> = HashMap::new();
    for c in a.window_commits() {
        if c.is_merge() || options.is_bulk(c) {
            continue;
        }
        let fix = c.kind == CommitKind::Fix;
        let at = buckets.as_ref().and_then(|b| b.at(c.time));
        for ch in index.changes_of(c) {
            if !files.contains(&ch.file) {
                continue;
            }
            let d = out.entry(ch.file).or_insert_with(|| Detail {
                fixes: 0,
                churn_by: vec![0; count],
                added: 0,
                removed: 0,
                counted: true,
            });
            d.fixes += u32::from(fix);
            if let Some(slot) = at.and_then(|n| d.churn_by.get_mut(n)) {
                *slot += 1;
            }
            match ch.lines() {
                Some(l) => {
                    d.added += u64::from(l.added);
                    d.removed += u64::from(l.removed);
                }
                None => d.counted = false,
            }
        }
    }
    out
}

fn rows_of(
    a: &Analysis<'_>,
    cx: &Context<'_>,
    hot: Vec<HotFile>,
    periods: &Periods,
    lasts: &Lasts,
) -> Vec<Hotspot> {
    let index = a.index();
    let files: HashSet<FileId> = hot.iter().map(|h| h.file).collect();
    let owners = people_by_file(a, Some(&files));
    let count = periods.starts.len();
    let details = details(a, &files, count);
    hot.into_iter()
        .map(|h| {
            let mine = owners.get(&h.file).map(Vec::as_slice).unwrap_or_default();
            let people: u32 = mine.iter().map(|o| o.commits).sum();
            let d = details.get(&h.file);
            let lines = d.filter(|d| d.counted && cx.lines_counted);
            Hotspot {
                role: role_word(h.path.as_bytes()),
                lines: h.loc,
                churn: h.churn,
                score: h.score,
                complexity: h.complexity,
                complexity_mean: (f64::from(h.complexity_mean) * 100.0).round() / 100.0,
                complexity_score: h.complexity_score(),
                authors: mine.len() as u32,
                fixes: d.map_or(0, |d| d.fixes),
                churn_by: d.map_or_else(|| vec![0; count], |d| d.churn_by.clone()),
                lines_added: lines.map(|d| d.added),
                lines_removed: lines.map(|d| d.removed),
                net_lines: lines.map(|d| d.added as i64 - d.removed as i64),
                last_touched: a.history_of(h.file).map_or(0, |x| x.last_touched),
                owner: mine
                    .first()
                    .map(|o| owner_share(index, cx, o, people, lasts)),
                owners: mine
                    .iter()
                    .take(OWNERS_SHOWN)
                    .map(|o| api::PersonCommits {
                        person: cx.person(index, o.author),
                        commits: o.commits,
                    })
                    .collect(),
                path: h.path,
            }
        })
        .collect()
}

fn ranked(hotspots: &mut [Hotspot], rank: Rank) {
    match rank {
        Rank::Lines => {
            hotspots.sort_by(|x, y| y.score.cmp(&x.score).then_with(|| x.path.cmp(&y.path)))
        }
        Rank::Complexity => hotspots.sort_by(|x, y| {
            y.complexity_score
                .cmp(&x.complexity_score)
                .then(y.score.cmp(&x.score))
                .then_with(|| x.path.cmp(&y.path))
        }),
    }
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

/// The Change Coupling the Risk map lists for a Window: pairs over the commits people made with at least the coupling support together and a degree of 0.15 or more, the strongest 20,000.
pub fn coupled(a: &Analysis<'_>) -> commitscape_metrics::Coupling {
    let support = a.options().coupling_support.max(1);
    a.coupling_by_people_where(
        &|p| p.both >= support && p.jaccard >= COUPLED_WEAK,
        COUPLED_LIMIT,
    )
}

pub(crate) fn owner_share(
    index: &Index,
    cx: &Context<'_>,
    o: &Owner,
    whole: u32,
    lasts: &Lasts,
) -> OwnerShare {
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

fn is_child(child: &[u8], of: &[u8]) -> bool {
    child.len() > of.len() && child.starts_with(of) && parent_dir(child) == Some(of)
}

/// The areas among folders that share a verdict, each with its share: the root never, a folder left out when a folder right inside it with the same verdict holds at least 80% of its Source lines (so the deepest folder that still holds most of the area stands for it), and a folder inside a kept one left out, so no area is listed twice. Ranked by Source lines times the share.
pub fn areas<'d>(
    listed: Vec<(&'d DirectoryOwnership, f64)>,
    lines: &HashMap<Vec<u8>, u64>,
) -> Vec<(&'d DirectoryOwnership, f64)> {
    let lines_of = |d: &[u8]| lines.get(d).copied().unwrap_or(0);
    let listed: Vec<(&DirectoryOwnership, f64)> = listed
        .into_iter()
        .filter(|(d, _)| !d.dir.is_empty())
        .collect();
    let narrowed: Vec<(&DirectoryOwnership, f64)> = listed
        .iter()
        .filter(|(d, _)| {
            let whole = lines_of(&d.dir) as f64;
            !listed.iter().any(|(c, _)| {
                is_child(&c.dir, &d.dir) && lines_of(&c.dir) as f64 >= AREA_LINES * whole
            })
        })
        .copied()
        .collect();
    let mut kept: Vec<(&DirectoryOwnership, f64)> = narrowed
        .iter()
        .filter(|&&(d, _)| {
            !narrowed
                .iter()
                .any(|&(outer, _)| outer.dir.len() < d.dir.len() && d.dir.starts_with(&outer.dir))
        })
        .copied()
        .collect();
    kept.sort_by(|x, y| {
        let weight = |(d, s): &(&DirectoryOwnership, f64)| lines_of(&d.dir) as f64 * s;
        weight(y)
            .total_cmp(&weight(x))
            .then_with(|| x.0.dir.cmp(&y.0.dir))
    });
    kept
}

fn kept_folders(
    index: &Index,
    cx: &Context<'_>,
    listed: Vec<(&DirectoryOwnership, f64)>,
    lasts: &Lasts,
    lines: &HashMap<Vec<u8>, u64>,
) -> Vec<DepartedFolder> {
    areas(listed, lines)
        .into_iter()
        .map(|(d, _)| DepartedFolder {
            folder: folder_name(&d.dir),
            lines: lines.get(&d.dir).copied().unwrap_or(0),
            commits: d.commits,
            departed_share: share(commits_by(d, lasts, Presence::Gone), d.commits),
            quiet_share: share(commits_by(d, lasts, Presence::Quiet), d.commits),
            owners: owner_shares(index, cx, d, lasts),
        })
        .collect()
}

/// The areas whose commits over the whole history were mostly made by people who are Gone (no default-branch commit in the 365 days up to the anchor): one row per area as `areas` picks them, ranked by Source lines times the departed share.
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

/// The areas not listed as departed whose commits over the whole history were mostly made by people who are Quiet or Gone, one row per area, ranked by Source lines times that share: owners who may be leaving.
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
                next: d
                    .owners
                    .get(1)
                    .map(|o| owner_share(index, cx, o, d.commits, lasts)),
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

/// Every folder Ownership lists as a tree: each with the nearest listed folder above it, its depth and its Source lines, in path order so a folder comes right before what is inside it.
fn folder_tree(
    index: &Index,
    cx: &Context<'_>,
    directories: &[DirectoryOwnership],
    lasts: &Lasts,
    lines: &HashMap<Vec<u8>, u64>,
) -> Vec<FolderOwners> {
    let listed: HashSet<&[u8]> = directories.iter().map(|d| d.dir.as_slice()).collect();
    let mut out: Vec<FolderOwners> = directories
        .iter()
        .map(|d| {
            let mut up = parent_dir(&d.dir);
            while let Some(p) = up {
                if listed.contains(p) {
                    break;
                }
                up = parent_dir(p);
            }
            FolderOwners {
                folder: folder_name(&d.dir),
                parent: up.map(folder_name),
                depth: depth_of(&d.dir),
                lines: lines.get(&d.dir).copied().unwrap_or(0),
                commits: d.commits,
                bus_factor: d.bus_factor,
                owners: owner_shares(index, cx, d, lasts),
            }
        })
        .collect();
    out.sort_by(|x, y| x.folder.cmp(&y.folder));
    out
}

fn coupled_row(
    index: &Index,
    groups: &coupling::Groups,
    p: &commitscape_metrics::CoupledPair,
) -> CoupledRow {
    let first = index.paths.path(p.first).unwrap_or_default();
    let second = index.paths.path(p.second).unwrap_or_default();
    CoupledRow {
        first: String::from_utf8_lossy(first).into_owned(),
        second: String::from_utf8_lossy(second).into_owned(),
        first_role: role_word(first),
        second_role: role_word(second),
        cross_folder: p.cross_directory,
        kind: coupling::kind_of(index, groups, p.first, p.second),
        together: p.both,
        first_commits: p.first_commits,
        second_commits: p.second_commits,
        degree: rounded(p.jaccard),
        strength: Strength::of(p.jaccard).unwrap_or(Strength::Weak),
        first_given_second: rounded(p.first_given_second),
        second_given_first: rounded(p.second_given_first),
    }
}

fn shown_by_default(roles: &[&str], strength: Option<Strength>) -> bool {
    roles.contains(&"code") && matches!(strength, Some(Strength::Strong | Strength::Moderate))
}

fn outermost_lines<T>(rows: &[T], folder: impl Fn(&T) -> &str, lines: impl Fn(&T) -> u64) -> u64 {
    rows.iter()
        .filter(|r| {
            let f = folder(r);
            !rows.iter().any(|o| {
                let of = folder(o);
                of.len() < f.len() && f.starts_with(of)
            })
        })
        .map(lines)
        .sum()
}

impl Risk {
    /// The Risk map of one Window: a summary, Hotspots ranked by `rank`, Change Coupling (pairs across folders, pairs in one folder, groups of files that all change together, the files coupled to the most others), Code whose owners left and whose owners are quiet (always over the whole history, one row per area), Knowledge Islands, every folder Ownership lists as a tree with its top three owners, and the basis: what the Window held and the thresholds each list needed.
    pub fn of(
        input: &Input<'_>,
        held: &impl Held,
        a: &Analysis<'_>,
        label: &str,
        rank: Rank,
    ) -> Risk {
        let index = input.index;
        let cx = input.context(label);
        let lasts = Lasts::of(index, input.mainline, input.anchor);
        let lines = source_lines(index);
        let shared = held.shared(a);
        let coupling = held.coupling(a);
        let whole = Analysis::on(
            index,
            input.mainline,
            Window::all(input.anchor),
            input.options,
        );
        let all = held.shared(&whole);
        let folders = folder_tree(index, &cx, &shared.ownership.directories, &lasts, &lines);
        let mut lists = Lists::new();
        let directories = shared.ownership.directory_count as usize;
        if directories > folders.len() {
            lists.insert(
                "folders".to_string(),
                ListPage::capped(directories, folders.len()),
            );
        }
        let groups = coupling::groups_of(index, &coupling.pairs);
        let mut cross: Vec<CoupledRow> = Vec::new();
        let mut near: Vec<CoupledRow> = Vec::new();
        let mut grouped_pairs = 0u32;
        for p in &coupling.pairs {
            if groups.same(p.first, p.second) {
                grouped_pairs += 1;
                continue;
            }
            let row = coupled_row(index, &groups, p);
            if row.cross_folder {
                cross.push(row);
            } else {
                near.push(row);
            }
        }
        if coupling.kept as usize > coupling.pairs.len() {
            let beyond = coupling.kept as usize - coupling.pairs.len();
            lists.insert(
                "coupling".to_string(),
                ListPage::capped(cross.len() + beyond, cross.len()),
            );
            lists.insert(
                "coupling_same_folder".to_string(),
                ListPage::capped(near.len(), near.len()),
            );
        }
        let found = hot(a);
        let hot_files = found.found.len() as u32;
        let hotspots_wider = if found.found.is_empty() {
            wider_where(a, |w| !hot(w).found.is_empty())
        } else {
            None
        };
        let pairs_of = |s: Strength| {
            coupling
                .pairs
                .iter()
                .filter(|p| Strength::of(p.jaccard) == Some(s))
                .count() as u32
        };
        let coupling_wider = if coupling.kept == 0 {
            wider_where(a, |w| coupled(w).kept > 0)
        } else {
            None
        };
        let held_alone = shared.ownership.held_alone();
        let islands_wider = if has_island(&held_alone, &lasts) {
            None
        } else {
            wider_where(a, |w| {
                has_island(&held.shared(w).ownership.held_alone(), &lasts)
            })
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
                group_degree: coupling::GROUP_DEGREE,
                group_files: coupling::GROUP_FILES as u32,
                files: coupling.files,
                pairs: coupling.kept as u32,
                strong_pairs: pairs_of(Strength::Strong),
                moderate_pairs: pairs_of(Strength::Moderate),
                weak_pairs: pairs_of(Strength::Weak),
                grouped_pairs,
                wider: coupling_wider,
            },
            owners: OwnersBasis {
                active_days: ACTIVE_DAYS as u32,
                quiet_days: QUIET_DAYS as u32,
                departed_share: DEPARTED_SHARE,
                area_lines: AREA_LINES,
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
        let periods = periods_of(a);
        let code_hot: HashSet<FileId> = found
            .found
            .iter()
            .filter(|h| summary::is_code_file(index, h.file))
            .map(|h| h.file)
            .collect();
        let mut hotspots = rows_of(a, &cx, found.found, &periods, &lasts);
        ranked(&mut hotspots, rank);
        let group_rows = coupling::group_rows(a, &coupling, &groups);
        let islands = islands(index, &cx, &held_alone, &lasts, &lines);
        let code = summary::code_files(index);
        let touches = summary::touches(a, &code_hot);
        let changed: Vec<(u32, u32)> = code
            .iter()
            .map(|&(f, loc)| (a.churn_of(f), loc))
            .filter(|&(c, _)| c > 0)
            .collect();
        let default_pairs: Vec<&CoupledRow> = cross
            .iter()
            .chain(&near)
            .filter(|r| shown_by_default(&[&r.first_role, &r.second_role], Some(r.strength)))
            .collect();
        let default_groups: Vec<&CoupledGroup> =
            group_rows.iter().filter(|g| g.role == "code").collect();
        let hotspot_lines: u64 = hotspots
            .iter()
            .filter(|h| h.role == "code")
            .map(|h| u64::from(h.lines))
            .sum();
        let code_lines: u64 = code.iter().map(|&(_, l)| u64::from(l)).sum();
        let owners = summary::main_owners(&whole);
        let areas = areas::held_areas(index, &cx, &code, &owners, &lasts);
        let summary = RiskSummary {
            code_files: code.len() as u32,
            code_lines,
            changed_files: changed.len() as u32,
            changed_lines: changed.iter().map(|&(_, l)| u64::from(l)).sum(),
            commits: touches.commits,
            hotspots: code_hot.len() as u32,
            hotspot_lines,
            hotspot_lines_share: if code_lines == 0 {
                0.0
            } else {
                rounded(hotspot_lines as f64 / code_lines as f64)
            },
            hotspot_commits: touches.hotspot_commits,
            hotspot_commits_share: share(touches.hotspot_commits, touches.commits),
            fix_commits: touches.fix_commits,
            hotspot_fix_commits: touches.hotspot_fix_commits,
            hotspot_fix_share: share(touches.hotspot_fix_commits, touches.fix_commits),
            concentration: summary::concentration(
                &changed.iter().map(|&(c, _)| c).collect::<Vec<u32>>(),
            ),
            knowledge: summary::knowledge(&code, &owners, &lasts),
            islands: islands.len() as u32,
            island_lines: outermost_lines(&islands, |i| &i.folder, |i| i.lines),
            coupled_pairs: default_pairs.len() as u32,
            cross_folder_pairs: default_pairs.iter().filter(|r| r.cross_folder).count() as u32,
            same_folder_pairs: default_pairs.iter().filter(|r| !r.cross_folder).count() as u32,
            test_pairs: default_pairs
                .iter()
                .filter(|r| r.kind == CouplingKind::TestWithSource)
                .count() as u32,
            groups: default_groups.len() as u32,
            grouped_files: default_groups.iter().map(|g| g.file_count).sum(),
        };
        Risk {
            window: label.to_string(),
            rank,
            summary,
            periods,
            hotspots,
            coupling: cross,
            coupling_same_folder: near,
            coupled_files: coupling::coupled_files(index, &coupling, &groups),
            folder_coupling: components::folder_coupling(a),
            groups: group_rows,
            departed: departed(index, &cx, &all.ownership.directories, &lasts, &lines),
            quiet: quiet(index, &cx, &all.ownership.directories, &lasts, &lines),
            islands,
            folders,
            areas,
            basis,
            lists,
        }
    }

    /// The same Risk map with its Hotspots ranked by `rank`.
    pub fn ranked(mut self, rank: Rank) -> Risk {
        ranked(&mut self.hotspots, rank);
        self.rank = rank;
        self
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
    use crate::presence::Presence;

    fn risk_of(index: &Index, span: Span) -> Risk {
        let a = Analysis::new(index, span.window(ANCHOR), Options::default());
        Risk::of(&input(index, &[]), &Fresh, &a, span.label(), Rank::Lines)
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
        assert_eq!(r.coupling_same_folder.len(), 2);
        assert_eq!(r.coupling_same_folder[1].strength, Strength::Weak);
        assert_eq!(r.coupling_same_folder[1].degree, 0.161);
        assert_eq!(r.coupling_same_folder[0].strength, Strength::Strong);
        assert_eq!(r.basis.coupling.pairs, 2);
        assert_eq!(
            (r.basis.coupling.strong_pairs, r.basis.coupling.weak_pairs),
            (1, 1)
        );
        assert_eq!(r.basis.coupling.support, 5);
        let c = &r.coupling_same_folder[0];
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
            .coupling_same_folder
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
            assert_eq!(folders(&r.departed, |d| &d.folder), ["old/"], "{span:?}");
            let old = &r.departed[0];
            assert_eq!((old.lines, old.commits, old.departed_share), (50, 10, 1.0));
            assert_eq!(old.owners.len(), 1);
            assert_eq!(old.owners[0].person.name, "Ann");
            assert!(!old.owners[0].active);
            assert_eq!(old.owners[0].share, 1.0);
        }
    }

    #[test]
    fn a_departed_folder_inside_a_listed_area_is_never_listed_again() {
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
        assert_eq!(listed, ["keep/", "legacy/inner/"]);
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
    fn the_areas_are_sized_by_code_lines_and_open_the_folder_that_holds_most_of_them() {
        let index = Script::new()
            .commits(6, 90, ANN, &["src/core/a.rs"])
            .commits(4, 80, BOB, &["src/core/a.rs"])
            .commits(5, 70, BOB, &["src/ui/b.rs"])
            .commits(3, 60, CAT, &["lib/c.rs"])
            .commits(3, 50, CAT, &["docs/guide.md"])
            .lines("src/core/a.rs", 600)
            .lines("src/ui/b.rs", 300)
            .lines("lib/c.rs", 100)
            .lines("docs/guide.md", 5000)
            .index();
        let r = risk_of(&index, Span::All);
        let held: Vec<(&str, u64, Option<&str>, u64)> = r
            .areas
            .iter()
            .map(|a| {
                (
                    a.folder.as_str(),
                    a.lines,
                    a.owner.as_ref().map(|p| p.name.as_str()),
                    a.owner_lines,
                )
            })
            .collect();
        assert_eq!(
            held,
            [
                ("src/core/", 600, Some("Ann"), 600),
                ("src/ui/", 300, Some("Bob"), 300),
                ("lib/", 100, Some("Cat"), 100),
            ]
        );
        assert!(r.areas.iter().all(|a| a.state == Some(Presence::Active)));
    }

    #[test]
    fn an_island_names_the_person_with_the_next_largest_share_as_its_hand_over() {
        let index = Script::new()
            .commits(18, 40, CAT, &["mine/b.rs"])
            .commits(2, 30, BOB, &["mine/b.rs"])
            .commits(12, 20, ANN, &["solo/a.rs"])
            .index();
        let r = risk_of(&index, Span::All);
        let mine = r.islands.iter().find(|i| i.folder == "mine/");
        let next = mine.and_then(|i| i.next.as_ref());
        assert_eq!(
            next.map(|n| (n.person.name.as_str(), n.commits, n.share)),
            Some(("Bob", 2, 0.1))
        );
        let solo = r.islands.iter().find(|i| i.folder == "solo/");
        assert_eq!(solo.map(|i| i.next.is_none()), Some(true));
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
        assert_eq!((owners.active, owners.quiet, owners.gone), (1, 1, 1));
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

    fn with_rank(index: &Index, rank: Rank) -> Risk {
        let a = Analysis::new(index, Span::All.window(ANCHOR), Options::default());
        Risk::of(&input(index, &[]), &Fresh, &a, "all", rank)
    }

    fn hot_script() -> Index {
        let mut s = Script::new()
            .commits(4, 100, ANN, &["src/a.rs"])
            .commits(2, 90, BOB, &["src/a.rs"])
            .commits_saying(4, 80, CAT, &["src/b.rs"], "fix: b broke")
            .text("src/a.rs", &"x\n".repeat(10))
            .text("src/b.rs", &"\t\t\tx\n".repeat(10));
        for n in 1..=6 {
            s = s.commit(70 - n, BOB, &[&format!("src/c{n}.rs")]);
        }
        s.index()
    }

    #[test]
    fn complexity_is_the_files_indentation_and_ranks_hotspots_by_churn_times_it() {
        let index = hot_script();
        let r = with_rank(&index, Rank::Lines);
        assert_eq!(paths(&r.hotspots), ["src/a.rs", "src/b.rs"]);
        let (a, b) = (&r.hotspots[0], &r.hotspots[1]);
        assert_eq!((a.score, a.complexity, a.complexity_score), (60, 0, 0));
        assert_eq!((b.score, b.complexity, b.complexity_score), (40, 30, 120));
        assert_eq!(b.complexity_mean, 3.0);
        assert_eq!((a.authors, a.fixes, b.authors, b.fixes), (2, 0, 1, 4));
        let owner = a
            .owner
            .as_ref()
            .map(|o| (o.person.name.as_str(), o.share, o.state));
        assert_eq!(owner, Some(("Ann", 0.667, Presence::Active)));
        assert_eq!(b.owner.as_ref().map(|o| o.share), Some(1.0));
        assert_eq!(r.periods.step, "month");
        assert_eq!(r.periods.starts.len(), 5);
        assert_eq!(a.churn_by.len(), 5);
        assert_eq!(a.churn_by.iter().sum::<u32>(), 6);
        assert_eq!((a.lines_added, a.net_lines), (None, None));
        let c = with_rank(&index, Rank::Complexity);
        assert_eq!(c.rank, Rank::Complexity);
        assert_eq!(paths(&c.hotspots), ["src/b.rs", "src/a.rs"]);
        assert_eq!(
            paths(&r.clone().ranked(Rank::Complexity).hotspots),
            ["src/b.rs", "src/a.rs"]
        );
    }

    #[test]
    fn the_summary_says_what_share_of_code_and_commits_the_hotspots_hold() {
        let r = with_rank(&hot_script(), Rank::Lines);
        let s = &r.summary;
        assert_eq!(
            (s.code_files, s.code_lines, s.changed_files, s.changed_lines),
            (8, 26, 8, 26)
        );
        assert_eq!(
            (s.hotspots, s.hotspot_lines, s.hotspot_lines_share),
            (2, 20, 0.769)
        );
        assert_eq!(
            (s.commits, s.hotspot_commits, s.hotspot_commits_share),
            (16, 10, 0.625)
        );
        assert_eq!(
            (s.fix_commits, s.hotspot_fix_commits, s.hotspot_fix_share),
            (4, 4, 1.0)
        );
        let top = s
            .concentration
            .iter()
            .find(|c| c.busiest == 20)
            .map(|c| (c.files, c.changes, c.share));
        assert_eq!(top, Some((2, 10, 0.625)));
        assert_eq!(
            (s.knowledge.lines, s.knowledge.active, s.knowledge.gone),
            (26, 26, 0)
        );
    }

    fn coupled_script() -> Index {
        Script::new()
            .commits(6, 300, ANN, &["g/one.js", "g/two.js", "g/three.js"])
            .commits(6, 280, ANN, &["src/parser.rs", "tests/parser.rs"])
            .commits(2, 270, ANN, &["src/parser.rs"])
            .commits(6, 260, BOB, &["src/x.rs", "src/y.rs"])
            .commits(5, 250, BOB, &["src/x.rs", "lib/z.rs"])
            .index()
    }

    fn pairs(rows: &[CoupledRow]) -> Vec<(&str, &str, CouplingKind)> {
        rows.iter()
            .map(|c| (c.first.as_str(), c.second.as_str(), c.kind))
            .collect()
    }

    #[test]
    fn coupled_pairs_say_their_kind_and_files_that_all_change_together_fold_into_a_group() {
        let r = risk_of(&coupled_script(), Span::All);
        assert_eq!(r.groups.len(), 1);
        let g = &r.groups[0];
        assert_eq!(g.folder, "g/");
        assert_eq!(g.files, ["g/one.js", "g/three.js", "g/two.js"]);
        assert_eq!(
            (g.file_count, g.together, g.commits, g.degree),
            (3, 6, 6, 1.0)
        );
        assert_eq!(g.role, "code");
        assert_eq!(
            pairs(&r.coupling),
            [
                (
                    "src/parser.rs",
                    "tests/parser.rs",
                    CouplingKind::TestWithSource
                ),
                ("lib/z.rs", "src/x.rs", CouplingKind::Pair),
            ]
        );
        assert!(r.coupling.iter().all(|c| c.cross_folder));
        assert_eq!(
            pairs(&r.coupling_same_folder),
            [("src/x.rs", "src/y.rs", CouplingKind::Pair)]
        );
        assert!(!r.coupling_same_folder[0].cross_folder);
        let s = &r.summary;
        assert_eq!(
            (
                s.coupled_pairs,
                s.cross_folder_pairs,
                s.same_folder_pairs,
                s.test_pairs
            ),
            (3, 2, 1, 1)
        );
        assert_eq!((s.groups, s.grouped_files), (1, 3));
        assert_eq!(r.basis.coupling.grouped_pairs, 3);
        let top = &r.coupled_files[0];
        assert_eq!(
            (top.path.as_str(), top.partners, top.cross_folder),
            ("src/x.rs", 2, 1)
        );
        assert_eq!(
            (top.strongest.as_str(), top.strongest_degree),
            ("src/y.rs", 0.545)
        );
        let index = coupled_script();
        let a = Analysis::new(&index, Span::All.window(ANCHOR), Options::default());
        let input = input(&index, &[]);
        let file = api::File::of(&a, &input.context("all"), &coupled(&a), "g/one.js");
        let kinds: Vec<(String, CouplingKind)> = file
            .map(|f| f.coupled.into_iter().map(|c| (c.path, c.kind)).collect())
            .unwrap_or_default();
        assert_eq!(
            kinds,
            [
                ("g/three.js".to_string(), CouplingKind::SameGroup),
                ("g/two.js".to_string(), CouplingKind::SameGroup),
            ]
        );
    }

    #[test]
    fn a_busy_file_says_what_it_changes_with_from_its_own_commits() {
        let index = Script::new()
            .commits(10, 300, ANN, &["src/core.rs", "src/side.rs"])
            .commits(30, 280, ANN, &["src/core.rs"])
            .commits(30, 240, BOB, &["src/side.rs"])
            .index();
        let a = Analysis::new(&index, Span::All.window(ANCHOR), Options::default());
        let all = coupled(&a);
        assert_eq!(all.kept, 0);
        let input = input(&index, &[]);
        let file = api::File::of(&a, &input.context("all"), &all, "src/core.rs");
        let Some(file) = file else {
            unreachable!("src/core.rs is a file of the Index");
        };
        assert_eq!(file.coupled_commits, 40);
        assert_eq!(file.coupled.len(), 1);
        let side = &file.coupled[0];
        assert_eq!(side.path, "src/side.rs");
        assert_eq!(
            (side.together, side.share, side.partner_share, side.degree),
            (10, 0.25, 0.25, 0.143)
        );
        assert_eq!(
            (side.kind, side.strength),
            (CouplingKind::Pair, Strength::Weak)
        );
        let few = Script::new()
            .commits(4, 300, ANN, &["src/core.rs", "src/side.rs"])
            .index();
        let a = Analysis::new(&few, Span::All.window(ANCHOR), Options::default());
        let input = super::super::scripted::input(&few, &[]);
        let file = api::File::of(&a, &input.context("all"), &coupled(&a), "src/core.rs");
        assert_eq!(file.map(|f| f.coupled.len()), Some(0));
    }

    #[test]
    fn an_area_is_listed_once_by_the_deepest_folder_holding_most_of_its_lines() {
        let chain = || {
            Script::new()
                .commits(10, 900, ANN, &["area/pkg/lib/src/a.rs"])
                .commits(10, 880, ANN, &["area/b.rs"])
                .commits(30, 20, BOB, &["live/b.rs"])
                .lines("area/pkg/lib/src/a.rs", 100)
                .lines("area/b.rs", 5)
        };
        let r = risk_of(&chain().index(), Span::All);
        assert_eq!(folders(&r.departed, |d| &d.folder), ["area/pkg/lib/src/"]);
        assert_eq!(r.departed[0].lines, 100);
        let wide = chain()
            .commits(10, 860, ANN, &["area/side/x.rs"])
            .lines("area/side/x.rs", 50)
            .index();
        let r = risk_of(&wide, Span::All);
        assert_eq!(folders(&r.departed, |d| &d.folder), ["area/"]);
        assert_eq!(r.departed[0].lines, 155);
    }

    fn person_script() -> Index {
        Script::new()
            .commits(12, 50, ANN, &["solo/a.rs"])
            .commits(6, 30, ANN, &["mix/m.rs"])
            .commits(5, 25, BOB, &["mix/m.rs"])
            .commits(3, 10, BOB, &["mix/only.rs"])
            .commits(2, 500, CAT, &["old/o.rs"])
            .lines("solo/a.rs", 40)
            .lines("mix/only.rs", 10)
            .lines("old/o.rs", 20)
            .index()
    }

    #[test]
    fn if_a_person_left_their_areas_hotspots_files_and_lines_are_named() {
        use super::super::scripted::id_of;
        let index = person_script();
        let a = Analysis::new(&index, Span::All.window(ANCHOR), Options::default());
        let input = input(&index, &[]);
        let cx = input.context("all");
        let shared = api::Shared::of(&a);
        let base = person::Base::of(&a, ANCHOR);
        let ann = RiskPerson::of(&a, &cx, &shared, &base, id_of(&index, ANN));
        let Some(ann) = ann else {
            unreachable!("Ann is a person of the Index");
        };
        assert_eq!(ann.state, Presence::Active);
        assert_eq!(ann.commits, 18);
        assert_eq!(folders(&ann.folders, |f| &f.folder), ["solo/"]);
        assert!(ann.folders[0].alone);
        assert_eq!((ann.folders[0].lines, ann.folders[0].share), (40, 1.0));
        assert_eq!(folders(&ann.hotspots, |h| &h.path), ["solo/a.rs"]);
        assert_eq!(folders(&ann.files, |f| &f.path), ["solo/a.rs"]);
        let k = &ann.knowledge;
        assert_eq!((k.code_lines, k.owned_files, k.owned_lines), (71, 2, 41));
        assert_eq!((k.without_active_now, k.without_active_after), (20, 61));
        assert_eq!(k.without_active_after_share, 0.859);
        let bob = RiskPerson::of(&a, &cx, &shared, &base, id_of(&index, BOB));
        let bob = bob.map(|b| {
            (
                folders(&b.folders, |f| &f.folder).join(","),
                b.folders[0].alone,
                folders(&b.files, |f| &f.path).join(","),
            )
        });
        assert_eq!(
            bob,
            Some(("mix/".to_string(), false, "mix/only.rs".to_string()))
        );
        assert!(RiskPerson::of(&a, &cx, &shared, &base, AuthorId(9_999)).is_none());
        let asked = super::super::Asked::from([
            ("window".to_string(), "all".to_string()),
            ("id".to_string(), id_of(&index, ANN).0.to_string()),
        ]);
        let found = super::super::answer(&input, &Fresh, PERSON_PATH, &asked);
        assert_eq!(
            found
                .and_then(|v| v["hotspots"][0]["path"].as_str().map(String::from))
                .as_deref(),
            Some("solo/a.rs")
        );
        let key = format!("/api/risk/person?id={}&window=all", id_of(&index, ANN).0);
        let written = super::super::written(&input);
        assert!(written.iter().any(|(k, _)| *k == key), "{key}");
        assert!(written
            .iter()
            .any(|(k, _)| k == "/api/risk?rank=complexity&window=all"));
    }

    #[test]
    fn a_folder_a_person_holds_alone_is_named_even_inside_an_area_they_lead() {
        use super::super::scripted::id_of;
        let index = Script::new()
            .commits(12, 50, ANN, &["big/mine/a.rs"])
            .commits(6, 40, ANN, &["big/other/b.rs"])
            .commits(6, 30, BOB, &["big/other/b.rs"])
            .lines("big/mine/a.rs", 10)
            .lines("big/other/b.rs", 10)
            .index();
        let a = Analysis::new(&index, Span::All.window(ANCHOR), Options::default());
        let input = input(&index, &[]);
        let shared = api::Shared::of(&a);
        let base = person::Base::of(&a, ANCHOR);
        let ann = RiskPerson::of(
            &a,
            &input.context("all"),
            &shared,
            &base,
            id_of(&index, ANN),
        );
        let rows: Vec<(String, bool)> = ann
            .map(|p| p.folders.into_iter().map(|f| (f.folder, f.alone)).collect())
            .unwrap_or_default();
        assert_eq!(
            rows,
            [("big/".to_string(), false), ("big/mine/".to_string(), true)]
        );
    }

    #[test]
    fn folders_are_a_tree_with_parent_depth_and_lines() {
        let r = risk_of(&person_script(), Span::All);
        let rows: Vec<(&str, Option<&str>, u32, u64)> = r
            .folders
            .iter()
            .map(|f| (f.folder.as_str(), f.parent.as_deref(), f.depth, f.lines))
            .collect();
        assert_eq!(
            rows,
            [
                ("", None, 0, 71),
                ("mix/", Some(""), 1, 11),
                ("solo/", Some(""), 1, 40)
            ]
        );
    }

    #[test]
    fn a_long_history_draws_its_churn_by_quarter_and_a_year_by_month() {
        let index = Script::new()
            .commits(3, 3000, ANN, &["src/a.rs"])
            .commits(3, 10, ANN, &["src/a.rs"])
            .index();
        let all = risk_of(&index, Span::All);
        assert_eq!(all.periods.step, "quarter");
        assert!(all.periods.starts.len() < 60 && all.periods.starts.len() > 30);
        assert!(all.periods.starts.windows(2).all(|w| w[0] < w[1]));
        let year = risk_of(&index, Span::Year);
        assert_eq!(year.periods.step, "month");
        assert_eq!(year.periods.starts.len(), 13);
        assert_eq!(
            year.hotspots
                .first()
                .map(|h| h.churn_by.iter().sum::<u32>()),
            Some(3)
        );
    }
}
