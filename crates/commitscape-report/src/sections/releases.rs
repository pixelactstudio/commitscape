use std::cmp::Ordering;
use std::collections::{BTreeMap, HashMap, HashSet};

use commitscape_core::{AuthorId, CommitFlags, CommitKind, CommitMeta, FileId, Oid, ParentTable};
use commitscape_metrics::{report_offset, Mainline};
use serde::Serialize;

use super::{Asked, Input};
use crate::api::{kinds_read, Classified, KindCount, PersonCommits, PersonRef, ScopeCount};
use crate::lists::Lists;
use crate::presence::{Lasts, Presence};

pub const LIST_PATH: &str = "/api/releases";

pub const PATH: &str = "/api/release";

pub const HEAD: &str = "HEAD";

pub const WRITTEN: usize = 20;

pub const WRITTEN_OTHERS: usize = 10;

pub const AREA_DEPTH: usize = 2;

pub const NOTE_LINES: usize = 200;

pub const ROW_AREAS: usize = 3;

pub const ROW_SCOPES: usize = 3;

pub const QUICK_PATCH_DAYS: i64 = 7;

pub const RELEASED_PATH: &str = "/api/released";

pub const COMMITS_PATH: &str = "/api/release/commits";

pub const RELEASED_WRITTEN: usize = 100;

pub const SHORT_SHA: usize = 7;

pub const OTHER_TAGS: &str = "\u{0}other";

const TAG_SEPARATORS: &[u8] = b"-_/@.";

const REACHABLE: u8 = 8;

const DAY: i64 = 86_400;

const MARKDOWN_SPECIAL: &[char] = &['\\', '*', '_', '<', '[', ']', '~'];

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Releases {
    pub tags: Vec<ReleaseRow>,
    pub main_family: Option<String>,
    pub families: Vec<FamilyCount>,
    pub unreleased: Option<Unreleased>,
    pub summary: ReleaseSummary,
    pub lists: Lists,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ReleaseSummary {
    pub family: Option<String>,
    pub years: Vec<YearEvents>,
    pub events: u32,
    pub in_year: u32,
    pub typical_gap_days: Option<i64>,
    pub typical_gap_days_all: Option<i64>,
    pub since_last_days: Option<i64>,
    pub patches: u32,
    pub quick_patches: u32,
    pub event_hours: u32,
    pub quick_days: u32,
    pub wait: Option<WaitSpread>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct WaitSpread {
    pub releases: u32,
    pub commits: u32,
    pub median: i64,
    pub p90: i64,
    pub longest: i64,
    pub longest_tag: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct BuildDay {
    pub day: i64,
    pub kinds: Vec<KindCount>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct YearEvents {
    pub year: i64,
    pub stable: u32,
    pub pre_release: u32,
    pub stable_tags: u32,
    pub pre_release_tags: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RowArea {
    pub folder: String,
    pub commits: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FamilyCount {
    pub family: Option<String>,
    pub tags: u32,
    pub stable: u32,
    pub newest: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "kebab-case")]
pub enum Channel {
    Stable,
    PreRelease,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum Step {
    Major,
    Minor,
    Patch,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum BaseChannel {
    #[default]
    Stable,
    PreRelease,
    Any,
}

impl BaseChannel {
    /// The channel a `channel` word names for the base of a release: `stable`, `pre-release` or `all` (any tag of the family).
    pub fn of_word(word: &str) -> Option<BaseChannel> {
        match word.trim().to_ascii_lowercase().as_str() {
            "stable" => Some(BaseChannel::Stable),
            "pre-release" | "prerelease" | "pre" => Some(BaseChannel::PreRelease),
            "all" | "any" => Some(BaseChannel::Any),
            _ => None,
        }
    }

    fn takes(self, version: Option<&Version>) -> bool {
        match (self, version) {
            (_, None) => false,
            (BaseChannel::Stable, Some(v)) => v.stable(),
            (BaseChannel::PreRelease, Some(v)) => !v.stable(),
            (BaseChannel::Any, Some(_)) => true,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum RangeBy {
    Mainline,
    Ancestry,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ReleaseRow {
    pub name: String,
    pub time: i64,
    pub commit: String,
    pub version: bool,
    pub mainline: bool,
    pub base: Option<String>,
    pub commits: u32,
    pub people: u32,
    pub first_time: u32,
    pub why_empty: Option<String>,
    pub family: Option<String>,
    pub major: Option<u64>,
    pub minor: Option<u64>,
    pub patch: Option<u64>,
    pub pre: Option<String>,
    pub line: Option<String>,
    pub channel: Option<Channel>,
    pub step: Option<Step>,
    pub range: Option<RangeBy>,
    pub merges: u32,
    pub files: u32,
    pub lines_added: Option<u64>,
    pub lines_removed: Option<u64>,
    pub lines_note: Option<String>,
    pub kinds: Vec<KindCount>,
    pub scopes: Vec<ScopeCount>,
    pub days_since_base: Option<u32>,
    pub wait_median_days: Option<f64>,
    pub wait_p90_days: Option<f64>,
    pub breaking: u32,
    pub reverts: u32,
    pub areas: Vec<RowArea>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub detail: Option<bool>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Unreleased {
    pub base: Option<String>,
    pub base_time: Option<i64>,
    pub commits: u32,
    pub people: u32,
    pub first_time: u32,
    pub oldest: Option<i64>,
    pub days_waiting: Option<u32>,
    pub days_since_base: Option<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ReleaseReport {
    pub tag: String,
    pub base: Option<String>,
    pub tag_time: i64,
    pub base_time: Option<i64>,
    pub range: RangeBy,
    pub diverged: bool,
    pub commits: u32,
    pub merges: u32,
    pub people: Vec<ReleasePerson>,
    pub bots: Vec<PersonCommits>,
    pub areas: Vec<ReleaseArea>,
    pub kinds: Vec<KindCount>,
    pub classified: Classified,
    pub scopes: Vec<ScopeCount>,
    pub scopes_total: u32,
    pub scoped_commits: u32,
    pub files: u32,
    pub lines_added: Option<u64>,
    pub lines_removed: Option<u64>,
    pub lines_note: Option<String>,
    pub thanks: String,
    pub notes: String,
    pub notes_lines: u32,
    pub notes_left: u32,
    pub notes_by: NotesBy,
    pub why_empty: Option<String>,
    pub days_since_base: Option<u32>,
    pub wait_median_days: Option<f64>,
    pub wait_p90_days: Option<f64>,
    pub breaking: u32,
    pub reverts: u32,
    pub pulls: Vec<NotePull>,
    pub build_up: Vec<BuildDay>,
    pub lists: Lists,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct NotePull {
    pub number: u32,
    pub commit: String,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum NotesBy {
    Kind,
    Scope,
    Area,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ReleasePerson {
    pub person: PersonRef,
    pub commits: u32,
    pub lines_added: Option<u64>,
    pub lines_removed: Option<u64>,
    pub first_time: bool,
    pub state: Presence,
    pub last_commit: Option<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ReleaseArea {
    pub folder: String,
    pub commits: u32,
    pub files: u32,
    pub lines_added: Option<u64>,
    pub lines_removed: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TagFamily {
    pub key: String,
    pub sep: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Version {
    pub numbers: Vec<u64>,
    pub pre: Option<String>,
}

impl Version {
    /// Whether the version is a stable release: no pre-release part and not all zeros (`0.0.0-…` builds are pre-releases).
    pub fn stable(&self) -> bool {
        self.pre.is_none() && self.numbers.iter().any(|&n| n != 0)
    }

    fn part(&self, i: usize) -> u64 {
        self.numbers.get(i).copied().unwrap_or(0)
    }

    fn padded(&self, other: &[u64]) -> Vec<u64> {
        (0..self.numbers.len().max(other.len()).max(3))
            .map(|i| self.part(i))
            .collect()
    }

    /// Whether this version's numbers come before `other`'s, so it can be the base of a release of `other` (`1.2` before `1.2.1`; a pre-release of the same numbers does not).
    pub fn below(&self, other: &Version) -> bool {
        self.padded(&other.numbers) < other.padded(&self.numbers)
    }

    fn pre_parts(&self) -> Vec<(u64, String)> {
        self.pre
            .iter()
            .flat_map(|p| p.split(['.', '-']))
            .map(|part| match part.parse::<u64>() {
                Ok(n) => (n, String::new()),
                Err(_) => (u64::MAX, part.to_ascii_lowercase()),
            })
            .collect()
    }

    fn order(&self, other: &[u64]) -> (Vec<u64>, bool, Vec<(u64, String)>) {
        (self.padded(other), self.pre.is_none(), self.pre_parts())
    }

    /// Whether this version comes before `other` counting pre-releases too: `1.2.0-rc.1` before `1.2.0-rc.2` before `1.2.0`.
    pub fn precedes(&self, other: &Version) -> bool {
        self.order(&other.numbers) < other.order(&self.numbers)
    }

    /// The release line the version is on: its major and minor number (`19.1`), or its major number alone when it has no minor one.
    pub fn line(&self) -> String {
        match self.numbers.as_slice() {
            [major] => major.to_string(),
            _ => format!("{}.{}", self.part(0), self.part(1)),
        }
    }

    /// Whether going from `base` to this version is a major, minor or patch step; None when the numbers are the same.
    pub fn step_from(&self, base: &Version) -> Option<Step> {
        if self.part(0) != base.part(0) {
            Some(Step::Major)
        } else if self.part(1) != base.part(1) {
            Some(Step::Minor)
        } else if self.part(2) != base.part(2) {
            Some(Step::Patch)
        } else {
            None
        }
    }
}

/// The family a tag belongs to, as `tagFamilyOf` in `packages/data` names it: the name before its version (`ignore-0.4.33` is of `ignore`, `v19.1.0` of the empty family, `status` of `OTHER_TAGS`), and the separator that followed it.
pub fn tag_family_of(name: &str) -> TagFamily {
    let b = name.as_bytes();
    let n = b.len();
    let mut run_end = vec![n; n + 1];
    for i in (0..n).rev() {
        let digit = b.get(i).is_some_and(u8::is_ascii_digit);
        let next = run_end.get(i + 1).copied().unwrap_or(n);
        if let Some(slot) = run_end.get_mut(i) {
            *slot = if digit { next } else { i };
        }
    }
    let digit_at = |i: usize| b.get(i).is_some_and(u8::is_ascii_digit);
    let version_at = |i: usize| {
        let j = if b.get(i) == Some(&b'v') { i + 1 } else { i };
        if !digit_at(j) {
            return false;
        }
        let end = run_end.get(j).copied().unwrap_or(n);
        b.get(end) == Some(&b'.') && digit_at(end + 1)
    };
    let before = |k: usize| name.get(..k).unwrap_or_default().to_string();
    for k in 0..n {
        let at = b.get(k).copied().unwrap_or_default();
        if TAG_SEPARATORS.contains(&at) && version_at(k + 1) {
            return TagFamily {
                key: before(k),
                sep: char::from(at).to_string(),
            };
        }
        if version_at(k) {
            return TagFamily {
                key: before(k),
                sep: String::new(),
            };
        }
    }
    TagFamily {
        key: OTHER_TAGS.to_string(),
        sep: String::new(),
    }
}

/// A tag's version in parts: the numbers after its family's name and an optional `v`, and what follows them as its pre-release part (`rc.1` of `v16.0.0-rc.1`; build metadata after `+` is not one). None for a tag with no version, such as `status`.
pub fn version_of(name: &str) -> Option<Version> {
    let family = tag_family_of(name);
    if family.key == OTHER_TAGS {
        return None;
    }
    let rest = name.get(family.key.len() + family.sep.len()..)?;
    let rest = rest.strip_prefix(['v', 'V']).unwrap_or(rest);
    let mut numbers = Vec::new();
    let mut tail = rest;
    loop {
        let digits = tail.len() - tail.trim_start_matches(|c: char| c.is_ascii_digit()).len();
        if digits == 0 {
            break;
        }
        numbers.push(tail.get(..digits)?.parse::<u64>().unwrap_or(u64::MAX));
        tail = tail.get(digits..)?;
        match tail.strip_prefix('.') {
            Some(next) if next.starts_with(|c: char| c.is_ascii_digit()) => tail = next,
            _ => break,
        }
    }
    if numbers.is_empty() {
        return None;
    }
    let pre = if tail.starts_with('+') {
        None
    } else {
        Some(tail.trim_start_matches(['-', '.', '_']).to_string()).filter(|p| !p.is_empty())
    };
    Some(Version { numbers, pre })
}

struct Tag<'a> {
    name: &'a str,
    commit: String,
    at: Option<usize>,
    arrival: Option<i64>,
    time: i64,
    family: Option<String>,
    version: bool,
    ver: Option<Version>,
}

impl Tag<'_> {
    fn on_mainline(&self) -> bool {
        self.arrival.is_some()
    }

    fn stable(&self) -> bool {
        self.ver.as_ref().is_some_and(Version::stable)
    }
}

struct Ranged<'t, 'i> {
    base: Option<&'t Tag<'i>>,
    commits: Vec<usize>,
    by: RangeBy,
    seen: Option<HashSet<AuthorId>>,
}

struct Releasing<'i, 'a> {
    input: &'i Input<'a>,
    tags: Vec<Tag<'i>>,
    head: Option<Tag<'i>>,
    order: Vec<(i64, usize)>,
    first: HashMap<AuthorId, i64>,
    parents: Option<&'i ParentTable>,
    main_family: Option<String>,
    channel: BaseChannel,
}

/// The family a Report's Releases are of by default: the tags named by their version alone (`v19.1.0`) when there are any, else the family with the most stable releases.
fn main_family_of(tags: &[Tag<'_>]) -> Option<String> {
    main_family_by(tags.iter().map(|t| (t.family.as_deref(), t.stable())))
}

fn main_family_by<'n>(tags: impl Iterator<Item = (Option<&'n str>, bool)>) -> Option<String> {
    let tags: Vec<(Option<&str>, bool)> = tags.collect();
    if tags.iter().any(|(f, _)| *f == Some("")) {
        return Some(String::new());
    }
    let mut counts: BTreeMap<&str, (u32, u32)> = BTreeMap::new();
    for (family, stable) in tags {
        if let Some(f) = family {
            let e = counts.entry(f).or_default();
            e.0 += u32::from(stable);
            e.1 += 1;
        }
    }
    counts
        .into_iter()
        .max_by(|(xn, x), (yn, y)| x.cmp(y).then_with(|| yn.cmp(xn)))
        .map(|(f, _)| f.to_string())
}

impl<'i, 'a> Releasing<'i, 'a> {
    fn of(input: &'i Input<'a>) -> Releasing<'i, 'a> {
        let index = input.index;
        let wanted: Vec<(&'i str, Option<Oid>)> = input
            .release_commits
            .iter()
            .map(|(name, hex)| (name.as_str(), Oid::from_hex(hex)))
            .collect();
        let mut places: HashMap<Oid, usize> = wanted
            .iter()
            .filter_map(|(_, id)| *id)
            .chain(index.head_commit)
            .map(|id| (id, usize::MAX))
            .collect();
        let mut order = Vec::new();
        for (i, c) in index.commits.iter().enumerate() {
            if let Some(slot) = places.get_mut(&c.id) {
                *slot = i;
            }
            if let Some(arrival) = arrival_of(input, i) {
                order.push((arrival, i));
            }
        }
        order.sort_unstable();
        let tag = |name: &'i str, id: Option<Oid>| {
            let at = id
                .and_then(|id| places.get(&id).copied())
                .filter(|&i| i != usize::MAX);
            let family = tag_family_of(name).key;
            Tag {
                name,
                commit: id.map(Oid::to_hex).unwrap_or_default(),
                at,
                arrival: at.and_then(|i| arrival_of(input, i)),
                time: at.and_then(|i| index.commits.get(i)).map_or(0, |c| c.time),
                family: (family != OTHER_TAGS).then_some(family),
                version: commitscape_core::is_release(name),
                ver: version_of(name),
            }
        };
        let tags: Vec<Tag<'i>> = wanted.iter().map(|&(name, id)| tag(name, id)).collect();
        let mut head = index.head_commit.map(|id| tag(HEAD, Some(id)));
        if let Some(h) = head.as_mut() {
            h.family = None;
            h.ver = None;
        }
        let mut first: HashMap<AuthorId, i64> = HashMap::new();
        for &(arrival, i) in &order {
            let Some(c) = index.commits.get(i) else {
                continue;
            };
            if c.is_merge() {
                continue;
            }
            if let Some(id) = person_of(input, c) {
                first.entry(id).or_insert(arrival);
            }
        }
        let main_family = main_family_of(&tags);
        Releasing {
            input,
            tags,
            head,
            order,
            first,
            parents: Some(input.parents).filter(|p| p.known(index.commits.len())),
            main_family,
            channel: BaseChannel::Stable,
        }
    }

    fn named(&self, name: &str) -> Option<&Tag<'i>> {
        if name == HEAD {
            return self.head.as_ref();
        }
        self.tags.iter().find(|t| t.name == name)
    }

    fn family_of<'t>(&'t self, tag: &'t Tag<'_>) -> Option<&'t str> {
        if tag.name == HEAD {
            self.main_family.as_deref()
        } else {
            tag.family.as_deref()
        }
    }

    fn default_base(&self, tag: &Tag<'_>, reach: Option<&[bool]>) -> Option<&Tag<'i>> {
        let family = self.family_of(tag)?;
        let head = tag.name == HEAD;
        let channel = self.channel;
        let eligible =
            |t: &&Tag<'i>| channel.takes(t.ver.as_ref()) && t.family.as_deref() == Some(family);
        let candidates: Vec<&Tag<'i>> = match (reach, tag.at) {
            (Some(reach), Some(at)) => self
                .tags
                .iter()
                .filter(eligible)
                .filter(|t| {
                    t.at.is_some_and(|a| (a != at || head) && reach.get(a) == Some(&true))
                })
                .collect(),
            _ => {
                let arrival = tag.arrival?;
                self.tags
                    .iter()
                    .filter(eligible)
                    .filter(|t| {
                        t.arrival
                            .is_some_and(|a| a < arrival || head && a == arrival)
                    })
                    .collect()
            }
        };
        let below = |t: &&&Tag<'i>| match (&t.ver, &tag.ver) {
            (Some(b), Some(v)) if channel == BaseChannel::Stable => b.below(v),
            (Some(b), Some(v)) => b.precedes(v),
            _ => true,
        };
        let lower: Vec<&Tag<'i>> = candidates.iter().filter(below).copied().collect();
        let pool = if lower.is_empty() { candidates } else { lower };
        pool.into_iter().max_by(|x, y| {
            let numbers = |t: &Tag<'_>| t.ver.as_ref().map(|v| v.order(&[]));
            numbers(x)
                .cmp(&numbers(y))
                .then(x.arrival.cmp(&y.arrival))
                .then(x.time.cmp(&y.time))
                .then(x.name.cmp(y.name))
        })
    }

    fn arrived(&self, base: Option<&Tag<'_>>, tag: &Tag<'_>) -> Vec<usize> {
        let Some(to) = tag.arrival else {
            return Vec::new();
        };
        let from = base.and_then(|b| b.arrival);
        let start = from.map_or(0, |f| self.order.partition_point(|&(a, _)| a <= f));
        let end = self.order.partition_point(|&(a, _)| a <= to);
        self.order
            .get(start..end.max(start))
            .unwrap_or(&[])
            .iter()
            .map(|&(_, i)| i)
            .collect()
    }

    /// The Release range of `tag` from `asked` (by default its default base): what arrived on the Mainline after the base and up to the tag when both are on it in that order, else the commits the tag reaches that the base does not; or why there is none.
    fn ranged<'t>(
        &'t self,
        tag: &'t Tag<'i>,
        asked: Option<&'t Tag<'i>>,
    ) -> Result<Ranged<'t, 'i>, String> {
        let missing =
            |t: &Tag<'_>| format!("{} points at a commit the history does not hold", t.name);
        let reach = match (self.parents, tag.at) {
            (Some(parents), Some(at)) => Some(parents.reached(&[at], None)),
            _ => None,
        };
        let base = match asked {
            Some(b) => Some(b),
            None => self.default_base(tag, reach.as_deref()),
        };
        let in_order = base.map_or(reach.is_none(), |b| {
            b.on_mainline()
                && b.arrival
                    .zip(tag.arrival)
                    .is_some_and(|(from, to)| from <= to)
                && match (&reach, b.at) {
                    (Some(reach), Some(a)) => reach.get(a) == Some(&true),
                    _ => true,
                }
        });
        if tag.on_mainline() && (in_order || self.parents.is_none()) {
            return Ok(Ranged {
                base,
                commits: self.arrived(base, tag),
                by: RangeBy::Mainline,
                seen: None,
            });
        }
        let parents = self.parents.ok_or_else(|| {
            format!(
                "{} is not on the default branch, and this Report was made without the commit parents a Release range off it is followed by",
                tag.name
            )
        })?;
        let reach = reach.ok_or_else(|| missing(tag))?;
        let held = match base {
            Some(b) => parents.reached(&[b.at.ok_or_else(|| missing(b))?], None),
            None => vec![false; reach.len()],
        };
        let commits = reach
            .iter()
            .zip(&held)
            .enumerate()
            .filter(|(_, (r, h))| **r && !**h)
            .map(|(i, _)| i)
            .collect();
        let index = self.input.index;
        let seen = held
            .iter()
            .enumerate()
            .filter(|(_, h)| **h)
            .filter_map(|(i, _)| index.commits.get(i))
            .filter(|c| !c.is_merge())
            .filter_map(|c| person_of(self.input, c))
            .collect();
        Ok(Ranged {
            base,
            commits,
            by: RangeBy::Ancestry,
            seen: Some(seen),
        })
    }

    fn commits(&self, range: &[usize]) -> Vec<(usize, &'i CommitMeta)> {
        range
            .iter()
            .filter_map(|&i| self.input.index.commits.get(i).map(|c| (i, c)))
            .collect()
    }

    fn is_new(&self, r: &Ranged<'_, '_>, id: &AuthorId, tag: &Tag<'_>) -> bool {
        match &r.seen {
            Some(seen) => !seen.contains(id),
            None => self.is_first(id, r.base, tag),
        }
    }

    fn counted(&self, r: &Ranged<'_, '_>, tag: &Tag<'_>) -> (u32, HashSet<AuthorId>, u32) {
        let mut commits = 0;
        let mut people: HashSet<AuthorId> = HashSet::new();
        for (_, c) in self.commits(&r.commits) {
            if c.is_merge() {
                continue;
            }
            commits += 1;
            if let Some(id) = person_of(self.input, c) {
                people.insert(id);
            }
        }
        let first_time = people.iter().filter(|id| self.is_new(r, id, tag)).count() as u32;
        (commits, people, first_time)
    }

    fn row(&self, tag: &Tag<'i>) -> ReleaseRow {
        let ranged = self.ranged(tag, None);
        let ver = tag.ver.as_ref();
        let mut row = ReleaseRow {
            name: tag.name.to_string(),
            time: tag.time,
            commit: tag.commit.clone(),
            version: tag.version,
            mainline: tag.on_mainline(),
            base: None,
            commits: 0,
            people: 0,
            first_time: 0,
            why_empty: None,
            family: tag.family.clone(),
            major: ver.and_then(|v| v.numbers.first().copied()),
            minor: ver.and_then(|v| v.numbers.get(1).copied()),
            patch: ver.and_then(|v| v.numbers.get(2).copied()),
            pre: ver.and_then(|v| v.pre.clone()),
            line: ver.map(Version::line),
            channel: ver.map(|v| {
                if v.stable() {
                    Channel::Stable
                } else {
                    Channel::PreRelease
                }
            }),
            step: None,
            range: None,
            merges: 0,
            files: 0,
            lines_added: None,
            lines_removed: None,
            lines_note: None,
            kinds: Vec::new(),
            scopes: Vec::new(),
            days_since_base: None,
            wait_median_days: None,
            wait_p90_days: None,
            breaking: 0,
            reverts: 0,
            areas: Vec::new(),
            detail: None,
        };
        match ranged {
            Ok(r) => {
                self.tallied(&mut row, &r, tag);
                let (commits, people, first_time) = self.counted(&r, tag);
                row.base = r.base.map(|b| b.name.to_string());
                row.step = ver
                    .zip(r.base.and_then(|b| b.ver.as_ref()))
                    .and_then(|(v, b)| v.step_from(b));
                row.commits = commits;
                row.people = people.len() as u32;
                row.first_time = first_time;
                row.why_empty = why_empty(tag, r.base, r.by, commits);
                row.range = Some(r.by);
            }
            Err(why) => row.why_empty = Some(why),
        }
        row
    }

    fn tallied(&self, row: &mut ReleaseRow, r: &Ranged<'_, '_>, tag: &Tag<'_>) {
        let index = self.input.index;
        let range = self.commits(&r.commits);
        let kept: Vec<(usize, &CommitMeta)> = range
            .iter()
            .filter(|(_, c)| !c.is_merge())
            .copied()
            .collect();
        let note = self
            .input
            .lines_counted
            .then(|| lines_note(self.input, &kept))
            .flatten();
        let counted = self.input.lines_counted && note.is_none();
        let mut files: HashSet<FileId> = HashSet::new();
        let mut total = Lines::default();
        let mut kinds: BTreeMap<CommitKind, u32> = BTreeMap::new();
        let mut areas: HashMap<String, u32> = HashMap::new();
        let mut waits: Vec<i64> = Vec::with_capacity(kept.len());
        for &(_, c) in &kept {
            total.add(lines_of(index, c));
            *kinds.entry(c.kind).or_default() += 1;
            let mut touched: HashSet<String> = HashSet::new();
            for ch in index.changes_of(c) {
                files.insert(ch.file);
                touched.insert(area_of(index.paths.path(ch.file).unwrap_or_default()));
            }
            for folder in touched {
                *areas.entry(folder).or_default() += 1;
            }
            waits.push((tag.time - c.time).max(0));
            let subject = index.subject_of(c);
            row.breaking += u32::from(commitscape_core::is_breaking(subject));
            row.reverts += u32::from(c.kind == CommitKind::Revert);
        }
        waits.sort_unstable();
        let (added, removed) = total.known(counted);
        let mut areas: Vec<RowArea> = areas
            .into_iter()
            .map(|(folder, commits)| RowArea { folder, commits })
            .collect();
        areas.sort_by(|x, y| {
            y.commits
                .cmp(&x.commits)
                .then_with(|| x.folder.cmp(&y.folder))
        });
        areas.truncate(ROW_AREAS);
        let mut scopes = kinds_read(index, kept.iter().map(|(_, c)| *c)).scopes;
        scopes.truncate(ROW_SCOPES);
        row.merges = (range.len() - kept.len()) as u32;
        row.files = files.len() as u32;
        row.lines_added = added;
        row.lines_removed = removed;
        row.lines_note = note;
        row.kinds = kind_counts(&kinds);
        row.scopes = scopes;
        row.areas = areas;
        row.days_since_base = r
            .base
            .and_then(|b| u32::try_from((tag.time - b.time) / DAY).ok());
        row.wait_median_days = quantile(&waits, 0.5).map(in_days);
        row.wait_p90_days = quantile(&waits, 0.9).map(in_days);
    }

    fn is_first(&self, id: &AuthorId, base: Option<&Tag<'_>>, tag: &Tag<'_>) -> bool {
        let Some(&first) = self.first.get(id) else {
            return false;
        };
        let after = base.and_then(|b| b.arrival).is_none_or(|f| first > f);
        after && tag.arrival.is_some_and(|t| first <= t)
    }

    fn newest(&self) -> Vec<&Tag<'i>> {
        let mut tags: Vec<&Tag<'i>> = self.tags.iter().collect();
        tags.sort_by(|x, y| by_day_and_version((y.name, y.time), (x.name, x.time)));
        tags
    }

    fn listed(&self, t: &Tag<'_>) -> bool {
        t.stable() && t.family.is_some() && t.family == self.main_family
    }

    fn unreleased(&self) -> Option<Unreleased> {
        if !self.tags.iter().any(|t| t.version) {
            return None;
        }
        let head = self.head.as_ref()?;
        let r = self.ranged(head, None).ok()?;
        let (commits, people, first_time) = self.counted(&r, head);
        let oldest = r
            .commits
            .iter()
            .filter(|&&i| {
                self.input
                    .index
                    .commits
                    .get(i)
                    .is_some_and(|c| !c.is_merge())
            })
            .filter_map(|&i| arrival_of(self.input, i))
            .min();
        let anchor = self.input.anchor;
        let days = |from: i64| u32::try_from((anchor - from).max(0) / DAY).ok();
        Some(Unreleased {
            base: r.base.map(|b| b.name.to_string()),
            base_time: r.base.map(|b| b.time),
            commits,
            people: people.len() as u32,
            first_time,
            oldest,
            days_waiting: oldest.and_then(days),
            days_since_base: r.base.and_then(|b| days(b.time)),
        })
    }

    fn summary(&self, rows: &[ReleaseRow]) -> ReleaseSummary {
        let anchor = self.input.anchor;
        let mut years: BTreeMap<i64, YearEvents> = BTreeMap::new();
        let year_of = |t: i64| commitscape_core::Month::of(t).0.div_euclid(12);
        let main: Vec<&Tag<'i>> = self
            .tags
            .iter()
            .filter(|t| t.family.is_some() && t.family == self.main_family && t.ver.is_some())
            .filter(|t| t.at.is_some() && t.time <= anchor)
            .collect();
        for stable in [true, false] {
            let times: Vec<i64> = main
                .iter()
                .filter(|t| t.stable() == stable)
                .map(|t| t.time)
                .collect();
            for &t in &times {
                let y = years.entry(year_of(t)).or_insert_with(|| YearEvents {
                    year: year_of(t),
                    stable: 0,
                    pre_release: 0,
                    stable_tags: 0,
                    pre_release_tags: 0,
                });
                if stable {
                    y.stable_tags += 1;
                } else {
                    y.pre_release_tags += 1;
                }
            }
            for t in commitscape_metrics::release_events(&times) {
                if let Some(y) = years.get_mut(&year_of(t)) {
                    if stable {
                        y.stable += 1;
                    } else {
                        y.pre_release += 1;
                    }
                }
            }
        }
        let rhythm = rhythm_of(self.input.releases, anchor);
        let patches: Vec<&ReleaseRow> = rows
            .iter()
            .filter(|r| r.family.is_some() && r.family == self.main_family)
            .filter(|r| r.channel == Some(Channel::Stable) && r.step == Some(Step::Patch))
            .collect();
        let quick = patches
            .iter()
            .filter(|r| {
                r.base
                    .as_deref()
                    .and_then(|b| self.named(b))
                    .is_some_and(|b| r.time - b.time <= QUICK_PATCH_DAYS * DAY)
            })
            .count();
        ReleaseSummary {
            family: self.main_family.clone(),
            years: years.into_values().collect(),
            events: rhythm.events,
            in_year: rhythm.in_year,
            typical_gap_days: rhythm.typical_gap_days,
            typical_gap_days_all: rhythm.typical_gap_days_all,
            since_last_days: rhythm.since_last_days,
            patches: patches.len() as u32,
            quick_patches: quick as u32,
            event_hours: (commitscape_metrics::EVENT_SECONDS / 3600) as u32,
            quick_days: QUICK_PATCH_DAYS as u32,
            wait: self.wait_in_year(),
        }
    }

    fn wait_in_year(&self) -> Option<WaitSpread> {
        let anchor = self.input.anchor;
        let mut waits: Vec<i64> = Vec::new();
        let mut releases = 0;
        let mut longest: Option<(i64, &str)> = None;
        for tag in self
            .tags
            .iter()
            .filter(|t| self.listed(t) && t.at.is_some())
        {
            if tag.time > anchor || tag.time < anchor - 365 * DAY {
                continue;
            }
            let Ok(r) = self.ranged(tag, None) else {
                continue;
            };
            releases += 1;
            for (_, c) in self.commits(&r.commits) {
                if c.is_merge() {
                    continue;
                }
                let wait = (tag.time - c.time).max(0);
                waits.push(wait);
                if longest.is_none_or(|(w, _)| wait > w) {
                    longest = Some((wait, tag.name));
                }
            }
        }
        waits.sort_unstable();
        let (most, tag) = longest?;
        Some(WaitSpread {
            releases,
            commits: waits.len() as u32,
            median: quantile(&waits, 0.5)?,
            p90: quantile(&waits, 0.9)?,
            longest: most,
            longest_tag: tag.to_string(),
        })
    }

    fn holds(
        &self,
        tag: &Tag<'_>,
        at: usize,
        reach: &mut HashMap<usize, Vec<bool>>,
    ) -> Option<bool> {
        let tag_at = tag.at?;
        if let (Some(c), Some(t)) = (arrival_of(self.input, at), tag.arrival) {
            return Some(c <= t);
        }
        let parents = self.parents?;
        let reached = reach
            .entry(tag_at)
            .or_insert_with(|| parents.reached(&[tag_at], None));
        Some(reached.get(at) == Some(&true))
    }

    fn released(&self, commits: &[usize]) -> Vec<Released> {
        let index = self.input.index;
        let mut order: Vec<&Tag<'i>> = self.tags.iter().filter(|t| t.at.is_some()).collect();
        order.sort_by(|x, y| {
            x.time
                .cmp(&y.time)
                .then(x.arrival.cmp(&y.arrival))
                .then(x.name.cmp(y.name))
        });
        let mut out: Vec<Released> = commits
            .iter()
            .filter_map(|&i| {
                let c = index.commits.get(i)?;
                Some(Released {
                    commit: c.id.to_hex(),
                    subject: index.subject_of(c).to_string(),
                    time: c.time,
                    mainline: arrival_of(self.input, i).is_some(),
                    stable: None,
                    any: None,
                    tags: 0,
                    why: None,
                })
            })
            .collect();
        let mut unknown = vec![false; out.len()];
        let mut reach: HashMap<usize, Vec<bool>> = HashMap::new();
        for tag in order {
            for (k, &at) in commits.iter().enumerate() {
                let Some(r) = out.get_mut(k) else {
                    continue;
                };
                match self.holds(tag, at, &mut reach) {
                    Some(true) => {
                        r.tags += 1;
                        let held = || HeldIn {
                            name: tag.name.to_string(),
                            time: tag.time,
                            family: tag.family.clone(),
                            channel: tag.ver.as_ref().map(|v| {
                                if v.stable() {
                                    Channel::Stable
                                } else {
                                    Channel::PreRelease
                                }
                            }),
                            days: Some(in_days((tag.time - r.time).max(0))),
                        };
                        if r.any.is_none() {
                            r.any = Some(held());
                        }
                        if r.stable.is_none()
                            && tag.stable()
                            && tag.family.is_some()
                            && tag.family == self.main_family
                        {
                            r.stable = Some(held());
                        }
                    }
                    Some(false) => {}
                    None => {
                        if let Some(u) = unknown.get_mut(k) {
                            *u = true;
                        }
                    }
                }
            }
            reach.clear();
        }
        for (r, unknown) in out.iter_mut().zip(unknown) {
            r.why = match (&r.any, unknown) {
                (None, true) => Some(
                    "this Report was made without the commit parents needed to follow tags off the default branch".to_string(),
                ),
                (None, false) if self.tags.is_empty() => Some("the repository has no tags".to_string()),
                (None, false) => Some("no tag holds this commit yet".to_string()),
                _ => None,
            };
        }
        out
    }

    fn families(&self) -> Vec<FamilyCount> {
        let mut counts: BTreeMap<Option<&str>, (u32, u32, Option<&Tag<'i>>)> = BTreeMap::new();
        for t in &self.tags {
            let e = counts.entry(t.family.as_deref()).or_default();
            e.0 += 1;
            if t.stable() {
                e.1 += 1;
                if e.2
                    .is_none_or(|n| by_day_and_version((t.name, t.time), (n.name, n.time)).is_gt())
                {
                    e.2 = Some(t);
                }
            }
        }
        let main = self.main_family.as_deref();
        let mut out: Vec<FamilyCount> = counts
            .into_iter()
            .map(|(family, (tags, stable, newest))| FamilyCount {
                family: family.map(str::to_string),
                tags,
                stable,
                newest: newest.map(|t| t.name.to_string()),
            })
            .collect();
        out.sort_by(|x, y| {
            let rank = |f: &FamilyCount| (f.family.as_deref() != main, f.family.is_none());
            rank(x)
                .cmp(&rank(y))
                .then(y.tags.cmp(&x.tags))
                .then_with(|| x.family.cmp(&y.family))
        });
        out
    }
}

fn why_empty(tag: &Tag<'_>, base: Option<&Tag<'_>>, by: RangeBy, commits: u32) -> Option<String> {
    (commits == 0).then(|| match (by, base) {
        (RangeBy::Mainline, Some(b)) => format!(
            "no commit reached the default branch between {} and {}",
            b.name, tag.name
        ),
        (RangeBy::Mainline, None) => {
            format!("no commit reached the default branch up to {}", tag.name)
        }
        (RangeBy::Ancestry, Some(b)) => {
            format!("{} holds no commit that {} does not", tag.name, b.name)
        }
        (RangeBy::Ancestry, None) => format!("no commit leads up to {}", tag.name),
    })
}

fn kind_counts(kinds: &BTreeMap<CommitKind, u32>) -> Vec<KindCount> {
    CommitKind::EVERY
        .iter()
        .filter_map(|k| {
            kinds.get(k).map(|&commits| KindCount {
                kind: k.label().to_string(),
                commits,
            })
        })
        .collect()
}

fn quantile(sorted: &[i64], q: f64) -> Option<i64> {
    if sorted.is_empty() {
        return None;
    }
    let rank = ((q * sorted.len() as f64).ceil() as usize).clamp(1, sorted.len());
    sorted.get(rank - 1).copied()
}

fn in_days(seconds: i64) -> f64 {
    (seconds as f64 / DAY as f64 * 10.0).round() / 10.0
}

fn arrival_of(input: &Input<'_>, at: usize) -> Option<i64> {
    let bits = input.mainline.get(at).copied().unwrap_or(0);
    if bits & REACHABLE == 0 {
        return None;
    }
    input.arrival.get(at).copied().flatten()
}

fn person_of(input: &Input<'_>, c: &CommitMeta) -> Option<AuthorId> {
    input
        .index
        .author_of(c)
        .filter(|&id| !input.index.authors.is_bot(id))
}

#[derive(Default, Clone, Copy)]
struct Lines {
    added: u64,
    removed: u64,
    seen: bool,
}

impl Lines {
    fn add(&mut self, other: Lines) {
        self.added += other.added;
        self.removed += other.removed;
        self.seen |= other.seen;
    }

    fn of(delta: commitscape_core::LineDelta) -> Lines {
        Lines {
            added: u64::from(delta.added),
            removed: u64::from(delta.removed),
            seen: true,
        }
    }

    fn known(self, counted: bool) -> (Option<u64>, Option<u64>) {
        if counted && self.seen {
            (Some(self.added), Some(self.removed))
        } else {
            (None, None)
        }
    }
}

fn lines_of(index: &commitscape_core::Index, c: &CommitMeta) -> Lines {
    let mut out = Lines::default();
    for ch in index.changes_of(c) {
        if let Some(d) = ch.lines() {
            out.add(Lines::of(d));
        }
    }
    out
}

/// The folder a file counts under among a release's areas: the folder two levels deep (`src/parser/`), or the file's own folder when it is shallower, empty for the root.
pub fn area_of(path: &[u8]) -> String {
    let parts: Vec<&[u8]> = path.split(|&b| b == b'/').collect();
    let depth = parts.len().saturating_sub(1).min(AREA_DEPTH);
    let mut out = String::new();
    for part in parts.iter().take(depth) {
        out.push_str(&String::from_utf8_lossy(part));
        out.push('/');
    }
    out
}

/// Names joined as a sentence lists them: `a`, `a and b`, `a, b and c`.
fn listed(names: &[String]) -> String {
    match names {
        [] => String::new(),
        [one] => one.clone(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}

fn called(person: &PersonRef) -> String {
    match &person.login {
        Some(login) => format!("@{login}"),
        None => escaped(&person.name),
    }
}

fn escape_into(out: &mut String, text: &str) {
    for ch in text.chars() {
        if MARKDOWN_SPECIAL.contains(&ch) {
            out.push('\\');
        }
        out.push(ch);
    }
}

fn closing_ticks(text: &str, ticks: usize) -> Option<usize> {
    let mut at = 0;
    while let Some(found) = text.get(at..)?.find('`') {
        let start = at + found;
        let run = text.get(start..)?.len() - text.get(start..)?.trim_start_matches('`').len();
        if run == ticks {
            return Some(start);
        }
        at = start + run;
    }
    None
}

/// Text as Markdown shows it literally, so a commit subject or a name cannot add HTML, links or emphasis to release notes; code spans are kept as they are.
pub fn escaped(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find('`') {
        let (plain, tail) = rest.split_at(at);
        escape_into(&mut out, plain);
        let ticks = tail.len() - tail.trim_start_matches('`').len();
        let after = tail.get(ticks..).unwrap_or_default();
        match closing_ticks(after, ticks) {
            Some(end) => {
                let span = ticks + end + ticks;
                out.push_str(tail.get(..span).unwrap_or_default());
                rest = tail.get(span..).unwrap_or_default();
            }
            None => {
                out.push_str(tail.get(..ticks).unwrap_or_default());
                rest = after;
            }
        }
    }
    escape_into(&mut out, rest);
    out
}

/// The thank-you sentence for a release's people, most commits first, welcoming those contributing for the first time (all of them at once when every one is).
pub fn thanks_of(people: &[ReleasePerson]) -> String {
    if people.is_empty() {
        return String::new();
    }
    let all: Vec<String> = people.iter().map(|p| called(&p.person)).collect();
    let new: Vec<String> = people
        .iter()
        .filter(|p| p.first_time)
        .map(|p| called(&p.person))
        .collect();
    if new.is_empty() {
        format!("Thanks to {} for this release!", listed(&all))
    } else if new.len() == all.len() {
        format!(
            "Welcome to {}, contributing for the first time, and thanks for this release!",
            listed(&all)
        )
    } else {
        format!(
            "Thanks to {} for this release, and welcome to {}, contributing for the first time!",
            listed(&all),
            listed(&new)
        )
    }
}

const GROUPS: [(&str, &[CommitKind]); 6] = [
    ("Features", &[CommitKind::Feature]),
    ("Fixes", &[CommitKind::Fix]),
    ("Performance", &[CommitKind::Performance]),
    ("Refactors", &[CommitKind::Refactor]),
    ("Documentation", &[CommitKind::Docs]),
    (
        "Other changes",
        &[
            CommitKind::Test,
            CommitKind::Style,
            CommitKind::Build,
            CommitKind::Chore,
            CommitKind::Revert,
            CommitKind::Other,
        ],
    ),
];

/// A commit's subject without its conventional prefix (`feat(parser)!: ` and the like), as release notes list it.
pub fn plain_subject(subject: &str) -> &str {
    let read = commitscape_core::read_subject(subject);
    if read.by == commitscape_core::KindBy::Prefix {
        read.rest
    } else {
        subject
    }
}

fn sha_of(id: Oid, link: Option<&str>) -> String {
    let hex = id.to_hex();
    let short: String = hex.chars().take(SHORT_SHA).collect();
    match link {
        Some(link) => format!("[{short}]({link}{hex})"),
        None => short,
    }
}

/// How a release's notes group its commits: by Commit Kind when at least half of them have one, else by scope when at least half have one, else by area.
pub fn notes_by(index: &commitscape_core::Index, commits: &[&CommitMeta]) -> NotesBy {
    let all = commits.len();
    let kinds = commits
        .iter()
        .filter(|c| c.kind != CommitKind::Other)
        .count();
    let scoped = commits
        .iter()
        .filter(|c| {
            commitscape_core::read_subject(index.subject_of(c))
                .scope
                .is_some()
        })
        .count();
    if all == 0 || kinds * 2 >= all {
        NotesBy::Kind
    } else if scoped * 2 >= all {
        NotesBy::Scope
    } else {
        NotesBy::Area
    }
}

fn main_area(index: &commitscape_core::Index, c: &CommitMeta) -> Option<String> {
    let mut counts: BTreeMap<String, u32> = BTreeMap::new();
    for ch in index.changes_of(c) {
        *counts
            .entry(area_of(index.paths.path(ch.file).unwrap_or_default()))
            .or_default() += 1;
    }
    let most = counts.values().copied().max()?;
    counts.into_iter().find(|(_, n)| *n == most).map(|(a, _)| a)
}

type Group<'c> = (String, Vec<(&'c CommitMeta, String)>);

fn grouped<'c>(
    index: &commitscape_core::Index,
    commits: &[&'c CommitMeta],
    by: NotesBy,
) -> Vec<Group<'c>> {
    if by == NotesBy::Kind {
        return GROUPS
            .iter()
            .map(|(title, kinds)| {
                let items = commits
                    .iter()
                    .filter(|c| kinds.contains(&c.kind))
                    .map(|c| (*c, plain_subject(index.subject_of(c)).to_string()))
                    .collect();
                ((*title).to_string(), items)
            })
            .collect();
    }
    let mut named: HashMap<String, Group<'c>> = HashMap::new();
    let mut rest: Vec<(&CommitMeta, String)> = Vec::new();
    for &c in commits {
        let subject = index.subject_of(c);
        let read = commitscape_core::read_subject(subject);
        let key = match by {
            NotesBy::Scope => read
                .scope
                .map(|s| (s.to_lowercase(), s.to_string(), read.rest.to_string())),
            _ => main_area(index, c).map(|a| {
                let title = if a.is_empty() {
                    "Top level".to_string()
                } else {
                    a.clone()
                };
                (a, title, plain_subject(subject).to_string())
            }),
        };
        match key {
            Some((key, title, line)) => named
                .entry(key)
                .or_insert_with(|| (title, Vec::new()))
                .1
                .push((c, line)),
            None => rest.push((c, plain_subject(subject).to_string())),
        }
    }
    let mut groups: Vec<Group<'c>> = named.into_values().collect();
    groups.sort_by(|x, y| y.1.len().cmp(&x.1.len()).then_with(|| x.0.cmp(&y.0)));
    groups.push(("Other changes".to_string(), rest));
    groups
}

/// A release's notes as Markdown: its commits grouped by Commit Kind (features, fixes, performance, refactors, documentation, then the rest) when at least half have a kind, else by scope, else by area (`notes_by`), each a subject without its conventional prefix and a short sha, linked when `link` is known; at most 200 lines, then how many more; the thank-you sentence last.
pub fn notes_of(
    index: &commitscape_core::Index,
    commits: &[&CommitMeta],
    link: Option<&str>,
    thanks: &str,
) -> String {
    notes_counted(index, commits, link, thanks).0
}

/// The address of a repository's pull requests from the address its commits are linked to (`https://github.com/o/r/commit/` gives `https://github.com/o/r/pull/`).
pub fn pull_link_of(commit_link: &str) -> Option<String> {
    commit_link
        .strip_suffix("commit/")
        .map(|base| format!("{base}pull/"))
}

/// The pull request numbers a commit subject names the way GitHub's squash merges write them: `(#123)`, in order, each once.
pub fn pulls_of(subject: &str) -> Vec<u32> {
    let mut out = Vec::new();
    let mut rest = subject;
    while let Some(at) = rest.find("(#") {
        let after = rest.get(at + 2..).unwrap_or_default();
        let digits = after.len() - after.trim_start_matches(|c: char| c.is_ascii_digit()).len();
        if digits > 0 && after.get(digits..).is_some_and(|t| t.starts_with(')')) {
            if let Some(n) = after.get(..digits).and_then(|d| d.parse::<u32>().ok()) {
                if !out.contains(&n) {
                    out.push(n);
                }
            }
        }
        rest = after;
    }
    out
}

/// Markdown text with each `(#123)` turned into a link to that pull request, when the repository's pull request address is known.
pub fn linked_pulls(text: &str, pull_link: Option<&str>) -> String {
    let Some(link) = pull_link else {
        return text.to_string();
    };
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find("(#") {
        let (before, tail) = rest.split_at(at);
        out.push_str(before);
        let after = tail.get(2..).unwrap_or_default();
        let digits = after.len() - after.trim_start_matches(|c: char| c.is_ascii_digit()).len();
        let number = after.get(..digits).unwrap_or_default();
        if digits > 0 && after.get(digits..).is_some_and(|t| t.starts_with(')')) {
            out.push_str(&format!("([#{number}]({link}{number}))"));
            rest = after.get(digits + 1..).unwrap_or_default();
        } else {
            out.push_str("(#");
            rest = after;
        }
    }
    out.push_str(rest);
    out
}

struct Reverts<'c> {
    pairs: Vec<(&'c CommitMeta, &'c CommitMeta)>,
    earlier: HashMap<Oid, &'c CommitMeta>,
}

fn reverts_of<'c>(index: &'c commitscape_core::Index, commits: &[&'c CommitMeta]) -> Reverts<'c> {
    let mut by_subject: HashMap<&str, &'c CommitMeta> = HashMap::new();
    for &c in commits {
        by_subject.entry(index.subject_of(c).trim()).or_insert(c);
    }
    let mut pairs = Vec::new();
    let mut paired: HashSet<Oid> = HashSet::new();
    let mut unpaired: Vec<(&'c CommitMeta, &str)> = Vec::new();
    for &c in commits {
        let Some(target) = commitscape_core::reverted_subject(index.subject_of(c)) else {
            continue;
        };
        match by_subject.get(target.trim()) {
            Some(&d) if d.id != c.id && !paired.contains(&d.id) && !paired.contains(&c.id) => {
                paired.insert(d.id);
                paired.insert(c.id);
                pairs.push((d, c));
            }
            _ => unpaired.push((c, target.trim())),
        }
    }
    let mut earlier = HashMap::new();
    if !unpaired.is_empty() {
        let wanted: HashSet<&str> = unpaired.iter().map(|(_, t)| *t).collect();
        let mut found: HashMap<&str, Vec<&'c CommitMeta>> = HashMap::new();
        for c in &index.commits {
            let subject = index.subject_of(c).trim();
            if wanted.contains(subject) {
                found.entry(subject).or_default().push(c);
            }
        }
        for (c, target) in unpaired {
            let before = found
                .get(target)
                .into_iter()
                .flatten()
                .filter(|d| d.id != c.id && d.time <= c.time)
                .max_by_key(|d| d.time);
            if let Some(&d) = before {
                earlier.insert(c.id, d);
            }
        }
    }
    Reverts { pairs, earlier }
}

/// A release's notes as `notes_of` writes them, with how many commit lines they list and how many they leave out past the 200th. Breaking changes come first; a revert of a commit in the same release is listed with it under "Reverted in this release", and a revert of an earlier commit names it; `(#123)` links to the pull request when `link` is known.
pub fn notes_counted(
    index: &commitscape_core::Index,
    commits: &[&CommitMeta],
    link: Option<&str>,
    thanks: &str,
) -> (String, u32, u32) {
    let pulls = link.and_then(pull_link_of);
    let pulls = pulls.as_deref();
    let line = |c: &CommitMeta, text: &str| {
        format!(
            "{} ({})",
            linked_pulls(&escaped(text), pulls),
            sha_of(c.id, link)
        )
    };
    let reverts = reverts_of(index, commits);
    let paired: HashSet<Oid> = reverts
        .pairs
        .iter()
        .flat_map(|(d, c)| [d.id, c.id])
        .collect();
    let breaking: Vec<&CommitMeta> = commits
        .iter()
        .copied()
        .filter(|c| !paired.contains(&c.id))
        .filter(|c| commitscape_core::is_breaking(index.subject_of(c)))
        .collect();
    let rest: Vec<&CommitMeta> = commits
        .iter()
        .copied()
        .filter(|c| !paired.contains(&c.id))
        .filter(|c| !commitscape_core::is_breaking(index.subject_of(c)))
        .collect();
    let mut sections: Vec<(String, Vec<String>)> = vec![(
        "Breaking changes".to_string(),
        breaking
            .iter()
            .map(|c| line(c, plain_subject(index.subject_of(c))))
            .collect(),
    )];
    for (title, items) in grouped(index, &rest, notes_by(index, commits)) {
        let lines = items
            .into_iter()
            .map(|(c, text)| {
                let mut l = line(c, &text);
                if let Some(d) = reverts.earlier.get(&c.id) {
                    l.push_str(&format!(", reverting {}", sha_of(d.id, link)));
                }
                l
            })
            .collect();
        sections.push((title, lines));
    }
    sections.push((
        "Reverted in this release".to_string(),
        reverts
            .pairs
            .iter()
            .map(|(d, c)| {
                format!(
                    "{}, reverted in {}",
                    line(d, plain_subject(index.subject_of(d))),
                    sha_of(c.id, link)
                )
            })
            .collect(),
    ));
    let mut out = String::new();
    let mut written = 0;
    let mut left = 0;
    for (title, items) in sections {
        if items.is_empty() {
            continue;
        }
        if written >= NOTE_LINES {
            left += items.len();
            continue;
        }
        out.push_str(&format!("### {title}\n\n"));
        for item in items {
            if written >= NOTE_LINES {
                left += 1;
                continue;
            }
            out.push_str(&format!("- {item}\n"));
            written += 1;
        }
        out.push('\n');
    }
    if left > 0 {
        out.push_str(&format!(
            "And {left} more, left out because these notes stop at {NOTE_LINES} lines.\n\n"
        ));
    }
    if !thanks.is_empty() {
        out.push_str(thanks);
        out.push('\n');
    }
    (out, written as u32, left as u32)
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Released {
    pub commit: String,
    pub subject: String,
    pub time: i64,
    pub mainline: bool,
    pub stable: Option<HeldIn>,
    pub any: Option<HeldIn>,
    pub tags: u32,
    pub why: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct HeldIn {
    pub name: String,
    pub time: i64,
    pub family: Option<String>,
    pub channel: Option<Channel>,
    pub days: Option<f64>,
}

pub struct Rhythm {
    pub events: u32,
    pub in_year: u32,
    pub typical_gap_days: Option<i64>,
    pub typical_gap_days_all: Option<i64>,
    pub since_last_days: Option<i64>,
}

/// How two tags, each a name and when it was made, follow each other: by the UTC day they were made on, and on one day by version, since a project tags its release lines minutes apart in any order.
pub fn by_day_and_version(x: (&str, i64), y: (&str, i64)) -> Ordering {
    x.1.div_euclid(DAY)
        .cmp(&y.1.div_euclid(DAY))
        .then_with(|| match (version_of(x.0), version_of(y.0)) {
            (Some(a), Some(b)) => a.order(&b.numbers).cmp(&b.order(&a.numbers)),
            (a, b) => a.is_some().cmp(&b.is_some()),
        })
        .then(x.1.cmp(&y.1))
        .then_with(|| x.0.cmp(y.0))
}

/// The tags a release rhythm counts: the stable version tags of the main family (`v19.1.0`, not `v19.1.0-rc.1`, `0.0.0-experimental-…` or another package's tags).
pub fn rhythm_tags(releases: &[(String, i64)]) -> Vec<(String, i64)> {
    let read: Vec<(Option<String>, bool)> = releases
        .iter()
        .map(|(name, _)| {
            let family = tag_family_of(name).key;
            (
                (family != OTHER_TAGS).then_some(family),
                version_of(name).is_some_and(|v| v.stable()),
            )
        })
        .collect();
    let main = main_family_by(read.iter().map(|(f, s)| (f.as_deref(), *s)));
    releases
        .iter()
        .zip(&read)
        .filter(|(_, (family, stable))| *stable && family.is_some() && *family == main)
        .map(|(r, _)| r.clone())
        .collect()
}

/// The release rhythm at `end`: release events (`rhythm_tags`, tags less than 24 hours apart counted once), those in the 365 days up to `end`, the median gap between events in that year and over the whole history, and the days since the last tag.
pub fn rhythm_of(releases: &[(String, i64)], end: i64) -> Rhythm {
    let times: Vec<i64> = rhythm_tags(releases)
        .into_iter()
        .map(|(_, t)| t)
        .filter(|&t| t <= end)
        .collect();
    let events = commitscape_metrics::release_events(&times);
    let year: Vec<i64> = events
        .iter()
        .copied()
        .filter(|&t| t > end - 365 * DAY)
        .collect();
    Rhythm {
        events: events.len() as u32,
        in_year: year.len() as u32,
        typical_gap_days: commitscape_metrics::typical_gap_days(&year),
        typical_gap_days_all: commitscape_metrics::typical_gap_days(&events),
        since_last_days: times.iter().max().map(|t| (end - t) / DAY),
    }
}

/// The commit a sha names: the whole sha, or a prefix of at least 7 characters that only one commit has.
pub(crate) fn commit_named(index: &commitscape_core::Index, sha: &str) -> Option<usize> {
    let sha = sha.trim().to_ascii_lowercase();
    if sha.len() < SHORT_SHA || !sha.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let mut found = None;
    for (i, c) in index.commits.iter().enumerate() {
        if c.id.to_hex().starts_with(&sha) {
            if found.is_some() {
                return None;
            }
            found = Some(i);
        }
    }
    found
}

impl Released {
    /// Which release first holds the commit a sha names, by ancestry: the first stable release of the main family, and the first tag of any family or channel, each with the days the commit waited for it; how many tags hold it, or why none does. None for a sha the history does not hold.
    pub fn of(input: &Input<'_>, sha: &str) -> Option<Released> {
        let at = commit_named(input.index, sha)?;
        Releasing::of(input).released(&[at]).into_iter().next()
    }
}

/// The release each commit first shipped in, by sha (the first stable release of the main family, else the first tag of any family or channel), in the order asked; None for a commit no tag holds yet or the history does not hold.
pub fn released_names(input: &Input<'_>, shas: &[&str]) -> Vec<Option<String>> {
    let mut wanted: HashMap<Oid, Vec<usize>> = HashMap::new();
    for (k, s) in shas.iter().enumerate() {
        if let Some(o) = Oid::from_hex(s) {
            wanted.entry(o).or_default().push(k);
        }
    }
    let mut out: Vec<Option<String>> = vec![None; shas.len()];
    if wanted.is_empty() || input.release_commits.is_empty() {
        return out;
    }
    let mut at: Vec<usize> = Vec::new();
    let mut slots: Vec<&Vec<usize>> = Vec::new();
    for (i, c) in input.index.commits.iter().enumerate() {
        if let Some(k) = wanted.get(&c.id) {
            at.push(i);
            slots.push(k);
        }
    }
    for (r, ks) in Releasing::of(input).released(&at).into_iter().zip(slots) {
        let name = r.stable.or(r.any).map(|h| h.name);
        for &k in ks {
            if let Some(slot) = out.get_mut(k) {
                slot.clone_from(&name);
            }
        }
    }
    out
}

/// Fills in the release each of a File's commits first shipped in.
pub fn fill_released(input: &Input<'_>, commits: &mut [crate::api::CommitLine]) {
    let shas: Vec<String> = commits.iter().map(|c| c.id.clone()).collect();
    let refs: Vec<&str> = shas.iter().map(String::as_str).collect();
    for (c, name) in commits.iter_mut().zip(released_names(input, &refs)) {
        c.released = name;
    }
}

/// The answer to `/api/released?sha=`: None when no sha is asked or the history does not hold it.
pub fn released_answer(input: &Input<'_>, asked: &Asked) -> Option<Released> {
    Released::of(input, asked.get("sha")?)
}

/// The `/api/released` answers a Shared Report holds: those of the newest 100 non-merge commits on the Mainline, each asked by its whole sha.
pub fn released_written(input: &Input<'_>) -> Vec<(Asked, Released)> {
    let mut newest: Vec<(i64, usize)> = input
        .index
        .commits
        .iter()
        .enumerate()
        .filter(|(_, c)| !c.is_merge())
        .filter_map(|(i, _)| arrival_of(input, i).map(|a| (a, i)))
        .collect();
    newest.sort_unstable_by(|x, y| y.cmp(x));
    let commits: Vec<usize> = newest
        .into_iter()
        .take(RELEASED_WRITTEN)
        .map(|(_, i)| i)
        .collect();
    if commits.is_empty() {
        return Vec::new();
    }
    Releasing::of(input)
        .released(&commits)
        .into_iter()
        .map(|r| (Asked::from([("sha".to_string(), r.commit.clone())]), r))
        .collect()
}

impl Releases {
    /// Every tag, newest first, each with its family, version in parts, release line, channel, whether it is on the Mainline, its default base, its step from it and the commits, people and first-time contributors of its Release range; the families with their counts, the family listed by default, and the Unreleased work on HEAD since the newest stable tag on the Mainline.
    pub fn of(input: &Input<'_>) -> Releases {
        let r = Releasing::of(input);
        let tags: Vec<ReleaseRow> = r.newest().into_iter().map(|t| r.row(t)).collect();
        Releases {
            summary: r.summary(&tags),
            tags,
            main_family: r.main_family.clone(),
            families: r.families(),
            unreleased: r.unreleased(),
            lists: Lists::new(),
        }
    }
}

/// The row a tag (or `HEAD`) has in the Releases list; None for a name the history does not know.
pub fn row_of(input: &Input<'_>, name: &str) -> Option<ReleaseRow> {
    let r = Releasing::of(input);
    r.named(name).map(|t| r.row(t))
}

fn lines_note(input: &Input<'_>, made: &[(usize, &CommitMeta)]) -> Option<String> {
    let off: Vec<&CommitMeta> = made
        .iter()
        .filter(|(i, _)| arrival_of(input, *i).is_none())
        .map(|(_, c)| *c)
        .collect();
    let uncounted = off
        .iter()
        .filter(|c| !input.options.is_bulk(c) && c.changes_len > 0)
        .filter(|c| {
            input
                .index
                .changes_of(c)
                .iter()
                .all(|ch| ch.lines().is_none())
        })
        .count();
    (uncounted > 0).then(|| {
        format!(
            "Lines Changed are not counted for {uncounted} of the {} commits off the default branch in this release, so none are shown",
            off.len()
        )
    })
}

impl ReleaseReport {
    /// The Release range from `base` (by default the newest earlier stable tag of the tag's family that is on the Mainline before it, or, for a tag off the Mainline, that it reaches) to `tag` (`HEAD` names the head): its people, Bots, areas, Commit Kinds, Lines Changed, thank-you sentence and notes. A base the tag does not reach is still answered, as the commits the tag reaches that the base does not, and says the two diverged. None when either name is unknown or no range can be followed.
    pub fn of(input: &Input<'_>, base: Option<&str>, tag: &str) -> Option<ReleaseReport> {
        ReleaseReport::of_channel(input, base, tag, BaseChannel::Stable)
    }

    /// The Release range as `of` answers it, its default base taken from the tags of `channel`: the newest earlier stable tag, pre-release, or tag of either kind of the tag's family.
    pub fn of_channel(
        input: &Input<'_>,
        base: Option<&str>,
        tag: &str,
        channel: BaseChannel,
    ) -> Option<ReleaseReport> {
        let mut r = Releasing::of(input);
        r.channel = channel;
        let tag = r.named(tag)?;
        let asked = match base {
            Some(name) => Some(r.tags.iter().find(|t| t.name == name)?),
            None => None,
        };
        let ranged = r.ranged(tag, asked).ok()?;
        let base = ranged.base;
        let index = input.index;
        let cx = input.context("all");
        let range = r.commits(&ranged.commits);
        let merges = range.iter().filter(|(_, c)| c.is_merge()).count() as u32;
        let kept: Vec<(usize, &CommitMeta)> = range
            .iter()
            .filter(|(_, c)| !c.is_merge())
            .copied()
            .collect();
        let lines_note = input
            .lines_counted
            .then(|| lines_note(input, &kept))
            .flatten();
        let counted = input.lines_counted && lines_note.is_none();
        let made: Vec<&CommitMeta> = kept.iter().map(|(_, c)| *c).collect();
        let diverged = match (r.parents, base.and_then(|b| b.at), tag.at) {
            (Some(p), Some(b), Some(t)) => p.reached(&[t], None).get(b) != Some(&true),
            _ => false,
        };
        let mut people: HashMap<AuthorId, (u32, Lines)> = HashMap::new();
        let mut bots: HashMap<AuthorId, u32> = HashMap::new();
        let mut areas: BTreeMap<String, (u32, HashSet<FileId>, Lines)> = BTreeMap::new();
        let mut kinds: BTreeMap<CommitKind, u32> = BTreeMap::new();
        let mut files: HashSet<FileId> = HashSet::new();
        let mut total = Lines::default();
        for &c in &made {
            let lines = lines_of(index, c);
            total.add(lines);
            *kinds.entry(c.kind).or_default() += 1;
            match index.author_of(c) {
                Some(id) if index.authors.is_bot(id) => *bots.entry(id).or_default() += 1,
                Some(id) => {
                    let e = people.entry(id).or_default();
                    e.0 += 1;
                    if !c.flags.contains(CommitFlags::BLAME_IGNORED) {
                        e.1.add(lines);
                    }
                }
                None => {}
            }
            let mut touched: HashSet<String> = HashSet::new();
            for ch in index.changes_of(c) {
                files.insert(ch.file);
                let folder = area_of(index.paths.path(ch.file).unwrap_or_default());
                let e = areas.entry(folder.clone()).or_default();
                e.1.insert(ch.file);
                if let Some(d) = ch.lines() {
                    e.2.add(Lines::of(d));
                }
                if touched.insert(folder) {
                    e.0 += 1;
                }
            }
        }
        let lasts = Lasts::of(index, input.mainline, input.anchor);
        let mut people: Vec<ReleasePerson> = people
            .into_iter()
            .map(|(id, (commits, lines))| {
                let (lines_added, lines_removed) = lines.known(counted);
                ReleasePerson {
                    person: cx.person(index, id),
                    commits,
                    lines_added,
                    lines_removed,
                    first_time: r.is_new(&ranged, &id, tag),
                    state: lasts.presence(id),
                    last_commit: lasts.last(id),
                }
            })
            .collect();
        people.sort_by(|x, y| {
            y.commits
                .cmp(&x.commits)
                .then_with(|| x.person.name.cmp(&y.person.name))
                .then(x.person.id.cmp(&y.person.id))
        });
        let mut bots: Vec<PersonCommits> = bots
            .into_iter()
            .map(|(id, commits)| PersonCommits {
                person: cx.person(index, id),
                commits,
            })
            .collect();
        bots.sort_by(|x, y| {
            y.commits
                .cmp(&x.commits)
                .then_with(|| x.person.name.cmp(&y.person.name))
        });
        let mut areas: Vec<ReleaseArea> = areas
            .into_iter()
            .map(|(folder, (commits, files, lines))| {
                let (lines_added, lines_removed) = lines.known(counted);
                ReleaseArea {
                    folder,
                    commits,
                    files: files.len() as u32,
                    lines_added,
                    lines_removed,
                }
            })
            .collect();
        areas.sort_by(|x, y| {
            y.commits
                .cmp(&x.commits)
                .then_with(|| x.folder.cmp(&y.folder))
        });
        let thanks = thanks_of(&people);
        let (notes, notes_lines, notes_left) =
            notes_counted(index, &made, input.commit_link, &thanks);
        let read = kinds_read(index, made.iter().copied());
        let (lines_added, lines_removed) = total.known(counted);
        let mut waits: Vec<i64> = made.iter().map(|c| (tag.time - c.time).max(0)).collect();
        waits.sort_unstable();
        let offset = report_offset(index, Mainline::of(input.mainline));
        let clock = i64::from(offset.unwrap_or(0)) * 60;
        let mut days: BTreeMap<i64, BTreeMap<CommitKind, u32>> = BTreeMap::new();
        for &(i, c) in &kept {
            let at = arrival_of(input, i).unwrap_or(c.time);
            *days
                .entry((at + clock).div_euclid(DAY) * DAY)
                .or_default()
                .entry(c.kind)
                .or_default() += 1;
        }
        let build_up: Vec<BuildDay> = days
            .iter()
            .map(|(&day, kinds)| BuildDay {
                day,
                kinds: kind_counts(kinds),
            })
            .collect();
        let pulls: Vec<NotePull> = made
            .iter()
            .flat_map(|c| {
                pulls_of(index.subject_of(c))
                    .into_iter()
                    .map(|number| NotePull {
                        number,
                        commit: c.id.to_hex(),
                    })
            })
            .collect();
        Some(ReleaseReport {
            tag: tag.name.to_string(),
            base: base.map(|b| b.name.to_string()),
            tag_time: tag.time,
            base_time: base.map(|b| b.time),
            range: ranged.by,
            diverged,
            commits: made.len() as u32,
            merges,
            people,
            bots,
            areas,
            kinds: kind_counts(&kinds),
            classified: read.classified,
            scopes: read.scopes,
            scopes_total: read.scopes_total,
            scoped_commits: read.scoped_commits,
            files: files.len() as u32,
            lines_added,
            lines_removed,
            lines_note,
            thanks,
            notes_by: notes_by(index, &made),
            why_empty: why_empty(tag, base, ranged.by, made.len() as u32),
            notes,
            notes_lines,
            notes_left,
            days_since_base: base.and_then(|b| u32::try_from((tag.time - b.time) / DAY).ok()),
            wait_median_days: quantile(&waits, 0.5).map(in_days),
            wait_p90_days: quantile(&waits, 0.9).map(in_days),
            breaking: made
                .iter()
                .filter(|c| commitscape_core::is_breaking(index.subject_of(c)))
                .count() as u32,
            reverts: made.iter().filter(|c| c.kind == CommitKind::Revert).count() as u32,
            pulls,
            build_up,
            lists: Lists::new(),
        })
    }
}

/// The Release Section a Report is asked for, its default base from the `channel` asked (stable by default): None when no tag is asked or there is no such Release range.
pub fn answer(input: &Input<'_>, asked: &Asked) -> Option<ReleaseReport> {
    let tag = asked.get("tag")?;
    let channel = asked
        .get("channel")
        .and_then(|w| BaseChannel::of_word(w))
        .unwrap_or_default();
    ReleaseReport::of_channel(input, asked.get("base").map(String::as_str), tag, channel)
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ReleaseCommits {
    pub tag: String,
    pub base: Option<String>,
    pub range: RangeBy,
    pub merges: u32,
    pub link: Option<String>,
    pub lines: bool,
    pub kinds: Vec<String>,
    pub people: Vec<PersonRef>,
    pub commits: Vec<ReleaseCommit>,
    pub lists: Lists,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ReleaseCommit {
    pub sha: String,
    pub at: i64,
    pub landed: i64,
    pub offset: i16,
    pub person: u32,
    pub subject: String,
    pub kind: u8,
    pub scope: Option<String>,
    pub mainline: bool,
    pub files: u32,
    pub added: Option<u32>,
    pub removed: Option<u32>,
}

impl ReleaseCommits {
    /// The commits of a release's Release range (`base` or its default base, picked from `channel`'s tags), Merge Commits left out and counted apart, newest first by when they landed, each with its author as an id into `people` (`u32::MAX` for none) and its Commit Kind as an index into `kinds`.
    pub fn of(
        input: &Input<'_>,
        base: Option<&str>,
        tag: &str,
        channel: BaseChannel,
    ) -> Option<ReleaseCommits> {
        let mut r = Releasing::of(input);
        r.channel = channel;
        let tag = r.named(tag)?;
        let asked = match base {
            Some(name) => Some(r.tags.iter().find(|t| t.name == name)?),
            None => None,
        };
        let ranged = r.ranged(tag, asked).ok()?;
        let index = input.index;
        let cx = input.context("all");
        let on = commitscape_metrics::Mainline::of(input.mainline);
        let range = r.commits(&ranged.commits);
        let mut kept: Vec<(usize, &CommitMeta)> = range
            .iter()
            .filter(|(_, c)| !c.is_merge())
            .copied()
            .collect();
        kept.sort_by(|(_, x), (_, y)| y.time.cmp(&x.time).then(y.id.cmp(&x.id)));
        let mut people: Vec<PersonRef> = Vec::new();
        let commits = kept
            .iter()
            .map(|&(at, c)| {
                let person = index.author_of(c).map(|id| cx.person(index, id));
                let id = person.as_ref().map_or(u32::MAX, |p| p.id);
                if let Some(p) = person.filter(|p| !people.iter().any(|x| x.id == p.id)) {
                    people.push(p);
                }
                let changes = index.changes_of(c);
                let counted = changes.is_empty() || changes.iter().any(|ch| ch.lines().is_some());
                let (added, removed) = changes
                    .iter()
                    .filter_map(|ch| ch.lines())
                    .fold((0u32, 0u32), |(a, d), l| {
                        (a.saturating_add(l.added), d.saturating_add(l.removed))
                    });
                ReleaseCommit {
                    sha: c.id.to_string(),
                    at: c.time + i64::from(c.author_delta),
                    landed: c.time,
                    offset: c.offset_minutes,
                    person: id,
                    subject: index.subject_of(c).to_string(),
                    kind: CommitKind::EVERY
                        .iter()
                        .position(|k| *k == c.kind)
                        .unwrap_or(0) as u8,
                    scope: commitscape_core::scope_of(index.subject_of(c)),
                    mainline: on.holds(at),
                    files: changes.len() as u32,
                    added: (input.lines_counted && counted).then_some(added),
                    removed: (input.lines_counted && counted).then_some(removed),
                }
            })
            .collect();
        Some(ReleaseCommits {
            tag: tag.name.to_string(),
            base: ranged.base.map(|b| b.name.to_string()),
            range: ranged.by,
            merges: (range.len() - kept.len()) as u32,
            link: input.commit_link.map(str::to_string),
            lines: input.lines_counted,
            kinds: CommitKind::EVERY
                .iter()
                .map(|k| k.label().to_string())
                .collect(),
            people,
            commits,
            lists: Lists::new(),
        })
    }
}

/// The commits of the release `asked` names (`tag`, and `base` and `channel` as for `/api/release`).
pub fn commits_answer(input: &Input<'_>, asked: &Asked) -> Option<ReleaseCommits> {
    let channel = asked
        .get("channel")
        .and_then(|w| BaseChannel::of_word(w))
        .unwrap_or_default();
    ReleaseCommits::of(
        input,
        asked.get("base").map(String::as_str),
        asked.get("tag")?,
        channel,
    )
}

/// The Release params a Shared Report holds, each with its default base: HEAD's Unreleased work, the newest 20 tags the Releases list shows by default (stable tags of the main family), and the newest 10 others.
pub fn written(input: &Input<'_>) -> Vec<Asked> {
    let r = Releasing::of(input);
    let pair = |t: &Tag<'_>| {
        let base = r.ranged(r.named(t.name)?, None).ok()?.base?;
        Some(Asked::from([
            ("base".to_string(), base.name.to_string()),
            ("tag".to_string(), t.name.to_string()),
        ]))
    };
    let newest = r.newest();
    r.head
        .iter()
        .filter_map(pair)
        .chain(
            newest
                .iter()
                .filter(|t| r.listed(t))
                .filter_map(|t| pair(t))
                .take(WRITTEN),
        )
        .chain(
            newest
                .iter()
                .filter(|t| !r.listed(t))
                .filter_map(|t| pair(t))
                .take(WRITTEN_OTHERS),
        )
        .collect()
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use std::borrow::Cow;
    use std::collections::HashMap;

    use commitscape_core::{Index, LineDelta};
    use commitscape_index::source::RawChangeKind::{Added, Modified};
    use commitscape_index::{index_from_scratch, mainline, parent_table, Mainline, ScriptedRepo};
    use commitscape_metrics::Options;

    use super::*;

    const DAY0: i64 = 1_704_067_200;
    const DAY: i64 = 86_400;
    const ANN: (&str, &str) = ("Ann", "ann@example.com");
    const BOB: (&str, &str) = ("Bob", "bob@example.com");
    const CAT: (&str, &str) = ("Cat", "cat@example.com");
    const DAN: (&str, &str) = ("Dan", "dan@example.com");
    const BOT: (&str, &str) = ("dependabot[bot]", "bot@example.com");

    fn blob(n: u8) -> Oid {
        Oid([n; 20])
    }

    struct Repo {
        index: Index,
        line: Mainline,
        parents: ParentTable,
        tags: Vec<(String, String)>,
        logins: HashMap<AuthorId, String>,
    }

    fn repo() -> Repo {
        let scripted = ScriptedRepo::new()
            .commit(DAY0 + DAY, ANN, &[(b"src/core/a.rs", Added, blob(1))])
            .said("feat: start")
            .commit(
                DAY0 + 2 * DAY,
                ANN,
                &[(b"src/core/a.rs", Modified, blob(2))],
            )
            .said("fix(core): a bug")
            .commit(
                DAY0 + 3 * DAY,
                BOB,
                &[(b"src/parser/deep/p.rs", Added, blob(3))],
            )
            .said("feat(parser)!: a parser")
            .commit(DAY0 + 4 * DAY, CAT, &[(b"README.md", Added, blob(4))])
            .said("docs: a readme")
            .at(3)
            .commit(
                DAY0 + 5 * DAY,
                ANN,
                &[(b"src/core/a.rs", Modified, blob(5))],
            )
            .said("perf: faster")
            .merge(DAY0 + 6 * DAY, ANN, 4, &[])
            .said("Merge branch 'side'")
            .commit(DAY0 + 7 * DAY, BOT, &[(b"Cargo.lock", Added, blob(7))])
            .said("chore(deps): bump things")
            .at(2)
            .commit(
                DAY0 + 8 * DAY,
                DAN,
                &[(b"src/core/a.rs", Modified, blob(8))],
            )
            .said("fix: on a branch")
            .at(7)
            .head_file(b"src/core/a.rs", "a\n");
        let index = match index_from_scratch(&scripted) {
            Ok(i) => i,
            Err(never) => match never {},
        };
        let line = match mainline(&scripted, &index) {
            Ok(m) => m,
            Err(never) => match never {},
        };
        let parents = match parent_table(&scripted, &index) {
            Ok(p) => p,
            Err(never) => match never {},
        };
        let hex_of = |subject: &str| {
            index
                .commits
                .iter()
                .find(|c| index.subject_of(c) == subject)
                .map(|c| c.id.to_hex())
                .unwrap_or_default()
        };
        let tags = vec![
            ("v1.0.0".to_string(), hex_of("fix(core): a bug")),
            ("tools-0.1.0".to_string(), hex_of("feat(parser)!: a parser")),
            ("v1.1.0".to_string(), hex_of("chore(deps): bump things")),
            ("v1.0.1".to_string(), hex_of("fix: on a branch")),
        ];
        let logins = index
            .authors
            .iter()
            .filter(|(_, a)| a.name == "Bob")
            .map(|(id, _)| (id, "bob".to_string()))
            .collect();
        Repo {
            index,
            line,
            parents,
            tags,
            logins,
        }
    }

    fn input<'a>(r: &'a Repo, lines: bool, link: Option<&'a str>) -> Input<'a> {
        Input {
            index: &r.index,
            anchor: DAY0 + 10 * DAY,
            options: Options::default(),
            releases: &[],
            release_commits: &r.tags,
            mainline: &r.line.bits,
            arrival: &r.line.arrival,
            parents: &r.parents,
            lines_counted: lines,
            commit_link: link,
            colours: Cow::Owned(HashMap::new()),
            login_of: Cow::Owned(r.logins.clone()),
        }
    }

    fn names(people: &[ReleasePerson]) -> Vec<(&str, u32, bool)> {
        people
            .iter()
            .map(|p| (p.person.name.as_str(), p.commits, p.first_time))
            .collect()
    }

    #[test]
    fn a_tags_family_is_the_name_before_its_version() {
        let family = |name: &str| tag_family_of(name);
        let named = |key: &str, sep: &str| TagFamily {
            key: key.to_string(),
            sep: sep.to_string(),
        };
        assert_eq!(family("ignore-0.4.3"), named("ignore", "-"));
        assert_eq!(family("ignore-0.4.33"), named("ignore", "-"));
        assert_eq!(family("15.2.0"), named("", ""));
        assert_eq!(family("14.1.1"), named("", ""));
        assert_eq!(family("grep-0.3"), named("grep", "-"));
        assert_eq!(family("nightly"), named(OTHER_TAGS, ""));
        assert_eq!(family("status"), named(OTHER_TAGS, ""));
        assert_eq!(family("v19.1.10"), named("", ""));
        assert_eq!(family("v0.3-rc1"), named("", ""));
        assert_eq!(family("v2.0-rc.1"), named("", ""));
        assert_eq!(family("a-1.0"), named("a", "-"));
        assert_eq!(family("b-1.0"), named("b", "-"));
        assert_eq!(family("@scope/pkg@1.2.3"), named("@scope/pkg", "@"));
        assert_eq!(family("release/v2.1.0"), named("release", "/"));
        assert_eq!(family("v1"), named(OTHER_TAGS, ""));
        assert_eq!(family(""), named(OTHER_TAGS, ""));
    }

    #[test]
    fn a_release_range_is_what_arrived_on_the_mainline_after_its_base() {
        let r = repo();
        let report = ReleaseReport::of(&input(&r, false, None), None, "v1.1.0");
        let Some(report) = report else {
            panic!("v1.1.0 is on the Mainline");
        };
        assert_eq!(report.base.as_deref(), Some("v1.0.0"));
        assert_eq!(report.base_time, Some(DAY0 + 2 * DAY));
        assert_eq!(report.tag_time, DAY0 + 7 * DAY);
        assert_eq!((report.commits, report.merges), (4, 1));
        assert_eq!(
            names(&report.people),
            vec![("Ann", 1, false), ("Bob", 1, true), ("Cat", 1, true)]
        );
        assert_eq!(report.bots.len(), 1);
        assert_eq!(report.bots[0].person.name, "dependabot[bot]");
        assert_eq!(
            report
                .kinds
                .iter()
                .map(|k| (k.kind.as_str(), k.commits))
                .collect::<Vec<_>>(),
            vec![
                ("features", 1),
                ("docs", 1),
                ("performance", 1),
                ("chores", 1)
            ]
        );
        assert_eq!(
            report
                .areas
                .iter()
                .map(|a| (a.folder.as_str(), a.commits, a.files))
                .collect::<Vec<_>>(),
            vec![("", 2, 2), ("src/core/", 1, 1), ("src/parser/", 1, 1)]
        );
        assert_eq!(report.files, 4);
        assert_eq!(report.why_empty, None);
        assert!(report.people.iter().all(|p| p.last_commit.is_some()));
        assert_eq!((report.lines_added, report.lines_removed), (None, None));
        assert!(report.areas.iter().all(|a| a.lines_added.is_none()));
        assert_eq!(
            report.thanks,
            "Thanks to Ann, @bob and Cat for this release, and welcome to @bob and Cat, contributing for the first time!"
        );
    }

    #[test]
    fn any_base_on_the_mainline_can_be_asked_for() {
        let r = repo();
        let i = input(&r, false, None);
        let Some(from_tools) = ReleaseReport::of(&i, Some("tools-0.1.0"), "v1.1.0") else {
            panic!("both are on the Mainline");
        };
        assert_eq!(from_tools.base.as_deref(), Some("tools-0.1.0"));
        assert_eq!(from_tools.commits, 3);
        assert_eq!(
            names(&from_tools.people),
            vec![("Ann", 1, false), ("Cat", 1, true)]
        );
        let Some(first) = ReleaseReport::of(&i, None, "v1.0.0") else {
            panic!("v1.0.0 is on the Mainline");
        };
        assert_eq!((first.base, first.commits), (None, 2));
        assert_eq!(names(&first.people), vec![("Ann", 2, true)]);
        assert_eq!(
            first.thanks,
            "Welcome to Ann, contributing for the first time, and thanks for this release!"
        );
    }

    #[test]
    fn a_tag_off_the_mainline_has_the_release_range_of_what_it_reaches_past_its_base() {
        let r = repo();
        let i = input(&r, false, None);
        let Some(off) = ReleaseReport::of(&i, None, "v1.0.1") else {
            panic!("v1.0.1 reaches v1.0.0");
        };
        assert_eq!(off.base.as_deref(), Some("v1.0.0"));
        assert_eq!(
            (off.range, off.diverged, off.commits),
            (RangeBy::Ancestry, false, 1)
        );
        assert_eq!(names(&off.people), vec![("Dan", 1, true)]);
        let Some(across) = ReleaseReport::of(&i, Some("v1.0.1"), "v1.1.0") else {
            panic!("any base is answered");
        };
        assert!(across.diverged);
        assert_eq!((across.range, across.commits), (RangeBy::Ancestry, 4));
        assert_eq!(ReleaseReport::of(&i, None, "v9.9.9"), None);
        assert_eq!(ReleaseReport::of(&i, Some("v9.9.9"), "v1.1.0"), None);
        assert_eq!(answer(&i, &Asked::new()), None);
        let rows = Releases::of(&i).tags;
        let row = |name: &str| rows.iter().find(|t| t.name == name).cloned();
        let Some(v101) = row("v1.0.1") else {
            panic!("listed");
        };
        assert!(!v101.mainline);
        assert_eq!(
            (
                v101.base.as_deref(),
                v101.commits,
                v101.people,
                v101.first_time
            ),
            (Some("v1.0.0"), 1, 1, 1)
        );
        assert_eq!(
            (v101.step, v101.range, v101.why_empty),
            (Some(Step::Patch), Some(RangeBy::Ancestry), None)
        );
        let mut old = repo();
        old.parents = ParentTable::default();
        let i = input(&old, false, None);
        assert_eq!(ReleaseReport::of(&i, None, "v1.0.1"), None);
        let rows = Releases::of(&i).tags;
        let off = rows.iter().find(|t| t.name == "v1.0.1");
        assert!(off
            .and_then(|t| t.why_empty.clone())
            .is_some_and(|w| w.starts_with("v1.0.1 is not on the default branch")));
    }

    #[test]
    fn tags_are_sorted_into_families_lines_and_channels() {
        let v = |name: &str| version_of(name).map(|v| (v.numbers, v.pre));
        assert_eq!(v("v19.1.10"), Some((vec![19, 1, 10], None)));
        assert_eq!(
            v("16.0.0-beta.1"),
            Some((vec![16, 0, 0], Some("beta.1".to_string())))
        );
        assert_eq!(
            v("v0.9.0-rc1"),
            Some((vec![0, 9, 0], Some("rc1".to_string())))
        );
        assert_eq!(
            v("eslint-plugin-react-hooks@7.1.1"),
            Some((vec![7, 1, 1], None))
        );
        assert_eq!(v("cli-v1.2.3+build.5"), Some((vec![1, 2, 3], None)));
        assert_eq!(v("status"), None);
        let stable = |name: &str| version_of(name).is_some_and(|v| v.stable());
        assert!(stable("v19.1.0") && stable("1.2"));
        assert!(
            !stable("v0.0.0-experimental-8b155d261")
                && !stable("v19.0.0-canary.1")
                && !stable("v0.0.0")
        );
        assert_eq!(
            version_of("v19.1.10").map(|v| v.line()),
            Some("19.1".to_string())
        );
        assert_eq!(version_of("v3").map(|v| v.line()), None);
        let step = |a: &str, b: &str| {
            version_of(a)
                .zip(version_of(b))
                .and_then(|(a, b)| a.step_from(&b))
        };
        assert_eq!(step("v2.0.0", "v1.9.3"), Some(Step::Major));
        assert_eq!(step("v1.10.0", "v1.9.3"), Some(Step::Minor));
        assert_eq!(step("v1.9.4", "v1.9.3"), Some(Step::Patch));
        assert_eq!(step("v1.9.3", "v1.9.3-rc.1"), None);
    }

    #[test]
    fn the_list_says_its_families_and_shows_the_stable_tags_of_the_main_one_by_default() {
        let r = repo();
        let i = input(&r, false, None);
        let releases = Releases::of(&i);
        assert_eq!(releases.main_family.as_deref(), Some(""));
        assert_eq!(
            releases
                .families
                .iter()
                .map(|f| (f.family.as_deref(), f.tags, f.stable, f.newest.as_deref()))
                .collect::<Vec<_>>(),
            vec![
                (Some(""), 3, 3, Some("v1.0.1")),
                (Some("tools"), 1, 1, Some("tools-0.1.0"))
            ]
        );
        let mut v = serde_json::to_value(&releases).unwrap_or_default();
        crate::lists::cut(LIST_PATH, &mut v, &crate::lists::Ask::default(), false);
        let shown: Vec<&str> = v["tags"]
            .as_array()
            .map(|a| a.iter().filter_map(|t| t["name"].as_str()).collect())
            .unwrap_or_default();
        assert_eq!(shown, ["v1.0.1", "v1.1.0", "v1.0.0"]);
        let mut all = serde_json::to_value(&releases).unwrap_or_default();
        let ask = crate::lists::Ask {
            facets: BTreeMap::from([("family".to_string(), "all".to_string())]),
            ..crate::lists::Ask::default()
        };
        crate::lists::cut(LIST_PATH, &mut all, &ask, false);
        assert_eq!(all["lists"]["tags"]["total"], 4);
        let Some(waiting) = releases.unreleased else {
            panic!("HEAD has a base");
        };
        assert_eq!(waiting.base.as_deref(), Some("v1.1.0"));
        assert_eq!((waiting.commits, waiting.days_since_base), (0, Some(3)));
    }

    #[test]
    fn tags_of_one_day_follow_each_other_by_version() {
        let mut tags = [
            ("v19.1.10", 5 * DAY + 900),
            ("v19.3.1", 5 * DAY + 60),
            ("nightly", 5 * DAY + 1000),
            ("v19.3.1-rc.1", 5 * DAY + 70),
            ("v20.0.0", 4 * DAY),
            ("v19.0.2", 6 * DAY),
        ];
        tags.sort_by(|&x, &y| by_day_and_version(y, x));
        assert_eq!(
            tags.map(|t| t.0),
            [
                "v19.0.2",
                "v19.3.1",
                "v19.3.1-rc.1",
                "v19.1.10",
                "nightly",
                "v20.0.0"
            ]
        );
    }

    #[test]
    fn the_default_base_is_the_newest_earlier_tag_of_the_family_and_head_names_the_head() {
        let r = repo();
        let i = input(&r, false, None);
        let rows = Releases::of(&i).tags;
        let row = |name: &str| rows.iter().find(|t| t.name == name).cloned();
        assert_eq!(
            rows.iter().map(|t| t.name.as_str()).collect::<Vec<_>>(),
            vec!["v1.0.1", "v1.1.0", "tools-0.1.0", "v1.0.0"]
        );
        let Some(v110) = row("v1.1.0") else {
            panic!("listed");
        };
        assert_eq!(v110.base.as_deref(), Some("v1.0.0"));
        assert_eq!((v110.commits, v110.people, v110.first_time), (4, 3, 2));
        assert!(v110.mainline);
        assert_eq!(row("tools-0.1.0").and_then(|t| t.base), None);
        assert_eq!(row("v1.0.0").map(|t| (t.base, t.commits)), Some((None, 2)));
        let Some(off) = row("v1.0.1") else {
            panic!("listed");
        };
        assert!(!off.mainline);
        assert_eq!((off.base.as_deref(), off.commits), (Some("v1.0.0"), 1));
        let pair = |base: &str, tag: &str| {
            Asked::from([
                ("base".to_string(), base.to_string()),
                ("tag".to_string(), tag.to_string()),
            ])
        };
        assert_eq!(
            written(&i),
            vec![
                pair("v1.1.0", HEAD),
                pair("v1.0.0", "v1.0.1"),
                pair("v1.0.0", "v1.1.0")
            ]
        );
        let Some(head) = ReleaseReport::of(&i, None, HEAD) else {
            panic!("HEAD has a release");
        };
        assert_eq!(head.tag, HEAD);
        assert_eq!((head.base.as_deref(), head.commits), (Some("v1.1.0"), 0));
        let Some(next) = ReleaseReport::of(&i, Some("v1.0.0"), HEAD) else {
            panic!("HEAD has a release");
        };
        let tagged = ReleaseReport::of(&i, None, "v1.1.0");
        assert_eq!(
            Some((next.base, next.commits, next.notes)),
            tagged.map(|t| (t.base, t.commits, t.notes))
        );
    }

    #[test]
    fn a_shared_report_holds_every_section_and_says_which_releases_it_holds() {
        let r = repo();
        let i = input(&r, false, None);
        let shared = super::super::written(&i);
        let paths: Vec<&str> = shared
            .iter()
            .map(|(k, _)| k.split_once('?').map_or(k.as_str(), |(p, _)| p))
            .collect();
        for path in super::super::WINDOWED
            .iter()
            .chain(super::super::UNWINDOWED)
            .chain(&[super::super::risk::PERSON_PATH])
        {
            assert!(paths.contains(path), "{path} is not written");
        }
        let Some((_, list)) = shared.iter().find(|(k, _)| k == "/api/releases?") else {
            panic!("the Releases list is written");
        };
        let detail: Vec<(&str, bool)> = list["tags"]
            .as_array()
            .map(|tags| {
                tags.iter()
                    .map(|t| {
                        (
                            t["name"].as_str().unwrap_or_default(),
                            t["detail"].as_bool().unwrap_or_default(),
                        )
                    })
                    .collect()
            })
            .unwrap_or_default();
        assert_eq!(
            detail,
            vec![
                ("v1.0.1", true),
                ("v1.1.0", true),
                ("tools-0.1.0", false),
                ("v1.0.0", false)
            ]
        );
        let releases = Releases::of(&i);
        assert!(releases.tags.iter().all(|t| t.detail.is_none()));
    }

    #[test]
    fn lines_changed_are_summed_only_when_counted() {
        let mut r = repo();
        for (n, ch) in r.index.changes.vec_mut().iter_mut().enumerate() {
            ch.set_lines(Some(LineDelta {
                added: 10 + n as u32,
                removed: 1,
            }));
        }
        let Some(report) = ReleaseReport::of(&input(&r, true, None), None, "v1.1.0") else {
            panic!("on the Mainline");
        };
        let added: u64 = report.areas.iter().filter_map(|a| a.lines_added).sum();
        assert_eq!(report.lines_added, Some(added));
        assert_eq!(report.lines_removed, Some(4));
        assert!(report.people.iter().all(|p| p.lines_added.is_some()));
    }

    #[test]
    fn an_area_or_person_with_no_counted_change_has_no_lines_changed() {
        let mut r = repo();
        let at_root: Vec<bool> = (0..r.index.paths.len())
            .map(|i| {
                r.index
                    .paths
                    .path(commitscape_core::FileId(i as u32))
                    .is_some_and(|p| !p.contains(&b'/'))
            })
            .collect();
        for ch in r.index.changes.vec_mut().iter_mut() {
            let counted = !at_root.get(ch.file.idx()).copied().unwrap_or(false);
            ch.set_lines(counted.then_some(LineDelta {
                added: 3,
                removed: 1,
            }));
        }
        let Some(report) = ReleaseReport::of(&input(&r, true, None), None, "v1.1.0") else {
            panic!("on the Mainline");
        };
        let root = report.areas.iter().find(|a| a.folder.is_empty());
        assert_eq!(root.map(|a| (a.files, a.lines_added)), Some((2, None)));
        assert_eq!(
            (report.lines_added, report.lines_removed),
            (Some(6), Some(2))
        );
        let cat = report.people.iter().find(|p| p.person.name == "Cat");
        assert_eq!(cat.map(|p| p.lines_added), Some(None));
    }

    #[test]
    fn the_notes_list_breaking_changes_first_then_group_by_kind_and_thank_people_last() {
        let r = repo();
        let link = "https://github.com/acme/rocket/commit/";
        let Some(report) = ReleaseReport::of(&input(&r, false, Some(link)), None, "v1.1.0") else {
            panic!("on the Mainline");
        };
        let sha = |subject: &str| {
            let id = r
                .index
                .commits
                .iter()
                .find(|c| r.index.subject_of(c) == subject)
                .map(|c| c.id.to_hex())
                .unwrap_or_default();
            format!("[{}]({link}{id})", &id[..7])
        };
        let want = format!(
            "### Breaking changes\n\n- a parser ({})\n\n### Performance\n\n- faster ({})\n\n### Documentation\n\n- a readme ({})\n\n### Other changes\n\n- bump things ({})\n\n{}\n",
            sha("feat(parser)!: a parser"),
            sha("perf: faster"),
            sha("docs: a readme"),
            sha("chore(deps): bump things"),
            report.thanks
        );
        assert_eq!(report.notes, want);
    }

    #[test]
    fn the_notes_stop_at_two_hundred_lines() {
        let mut scripted = ScriptedRepo::new();
        for n in 0..205u32 {
            scripted = scripted
                .commit(
                    DAY0 + i64::from(n) * 60,
                    ANN,
                    &[(
                        b"a.txt",
                        if n == 0 { Added } else { Modified },
                        blob(n as u8),
                    )],
                )
                .said(&format!("fix: number {n}"));
        }
        let index = match index_from_scratch(&scripted) {
            Ok(i) => i,
            Err(never) => match never {},
        };
        let made: Vec<&CommitMeta> = index.commits.iter().collect();
        let notes = notes_of(&index, &made, None, "Thanks!");
        assert_eq!(notes.lines().filter(|l| l.starts_with("- ")).count(), 200);
        assert!(
            notes.ends_with(
                "And 5 more, left out because these notes stop at 200 lines.\n\nThanks!\n"
            ),
            "{notes}"
        );
        assert!(notes.starts_with("### Fixes\n\n- number 0 ("));
    }

    fn notes_for(said: &[(&str, &[u8])]) -> (NotesBy, String) {
        let mut scripted = ScriptedRepo::new();
        for (n, (subject, path)) in said.iter().enumerate() {
            scripted = scripted
                .commit(DAY0 + n as i64 * 60, ANN, &[(path, Added, blob(n as u8))])
                .said(subject);
        }
        let index = match index_from_scratch(&scripted) {
            Ok(i) => i,
            Err(never) => match never {},
        };
        let made: Vec<&CommitMeta> = index.commits.iter().collect();
        (notes_by(&index, &made), notes_of(&index, &made, None, ""))
    }

    #[test]
    fn notes_group_by_scope_when_few_commits_have_a_kind_and_else_by_area() {
        let (by, notes) = notes_for(&[
            ("[DevTools] Tweak the tree", b"src/a.rs"),
            ("[DevTools] Polish the panel", b"src/b.rs"),
            ("[Fizz] Outline a boundary", b"src/c.rs"),
            ("Tweak the build", b"src/d.rs"),
            ("Fix the walk", b"src/e.rs"),
        ]);
        assert_eq!(by, NotesBy::Scope);
        let titles: Vec<&str> = notes.lines().filter(|l| l.starts_with("### ")).collect();
        assert_eq!(titles, ["### DevTools", "### Fizz", "### Other changes"]);
        assert!(notes.contains("- Tweak the tree ("), "{notes}");
        let (by, notes) = notes_for(&[
            ("Tweak one", b"lib/x/a.rs"),
            ("Tweak two", b"lib/x/b.rs"),
            ("Tweak three", b"top.rs"),
        ]);
        assert_eq!(by, NotesBy::Area);
        let titles: Vec<&str> = notes.lines().filter(|l| l.starts_with("### ")).collect();
        assert_eq!(titles, ["### lib/x/", "### Top level"]);
        let (by, _) = notes_for(&[("Fix one", b"a.rs"), ("Tweak two", b"b.rs")]);
        assert_eq!(by, NotesBy::Kind);
    }

    #[test]
    fn a_revert_is_listed_with_what_it_reverted_and_pull_requests_are_linked() {
        let mut scripted = ScriptedRepo::new();
        let said: [&str; 5] = [
            "fix: an old bug (#7)",
            "feat: a cache (#12)",
            "docs: a guide",
            "Revert \"feat: a cache (#12)\" (#13)",
            "Revert \"fix: an old bug (#7)\"",
        ];
        for (n, subject) in said.iter().enumerate() {
            scripted = scripted
                .commit(
                    DAY0 + n as i64 * 60,
                    ANN,
                    &[(
                        b"a.rs",
                        if n == 0 { Added } else { Modified },
                        blob(n as u8 + 1),
                    )],
                )
                .said(subject);
        }
        let index = match index_from_scratch(&scripted) {
            Ok(i) => i,
            Err(never) => match never {},
        };
        let made: Vec<&CommitMeta> = index.commits.iter().skip(1).collect();
        let link = "https://github.com/acme/rocket/commit/";
        let notes = notes_of(&index, &made, Some(link), "");
        let short = |n: usize| {
            let id = index.commits[n].id.to_hex();
            format!("[{}]({link}{id})", &id[..7])
        };
        assert_eq!(
            notes,
            format!(
                "### Documentation\n\n- a guide ({})\n\n### Other changes\n\n- Revert \"fix: an old bug ([#7](https://github.com/acme/rocket/pull/7))\" ({}), reverting {}\n\n### Reverted in this release\n\n- a cache ([#12](https://github.com/acme/rocket/pull/12)) ({}), reverted in {}\n\n",
                short(2),
                short(4),
                short(0),
                short(1),
                short(3)
            )
        );
        assert_eq!(
            pulls_of("Revert \"x (#12)\" (#13) (#13) (#x)"),
            vec![12, 13]
        );
        assert_eq!(linked_pulls("a (#1) (#) b", None), "a (#1) (#) b");
        assert_eq!(
            pull_link_of(link).as_deref(),
            Some("https://github.com/acme/rocket/pull/")
        );
    }

    #[test]
    fn each_row_says_its_size_kinds_waits_and_biggest_areas() {
        let r = repo();
        let rows = Releases::of(&input(&r, true, None)).tags;
        let Some(row) = rows.iter().find(|t| t.name == "v1.1.0") else {
            panic!("listed");
        };
        assert_eq!((row.commits, row.merges, row.files), (4, 1, 4));
        assert_eq!((row.breaking, row.reverts), (1, 0));
        assert_eq!(row.days_since_base, Some(5));
        assert_eq!(
            (row.wait_median_days, row.wait_p90_days),
            (Some(2.0), Some(4.0))
        );
        let kinds: Vec<(&str, u32)> = row
            .kinds
            .iter()
            .map(|k| (k.kind.as_str(), k.commits))
            .collect();
        assert_eq!(kinds.len(), 4);
        assert_eq!(kinds.iter().map(|k| k.1).sum::<u32>(), 4);
        let areas: Vec<(&str, u32)> = row
            .areas
            .iter()
            .map(|a| (a.folder.as_str(), a.commits))
            .collect();
        assert_eq!(areas, vec![("", 2), ("src/core/", 1), ("src/parser/", 1)]);
        assert_eq!(
            row.scopes
                .iter()
                .map(|s| s.scope.as_str())
                .collect::<Vec<_>>(),
            vec!["deps", "parser"]
        );
        let Some(off) = rows.iter().find(|t| t.name == "v1.0.1") else {
            panic!("listed");
        };
        assert_eq!((off.commits, off.merges, off.files), (1, 0, 1));
        assert_eq!(off.lines_added, None);
        assert!(off.lines_note.is_some() || off.lines_added.is_none());
        let none = Releases::of(&input(&r, false, None)).tags;
        assert!(none
            .iter()
            .all(|t| t.lines_added.is_none() && t.lines_note.is_none()));
    }

    #[test]
    fn the_base_can_be_taken_from_the_pre_releases() {
        let mut r = repo();
        let hex = |subject: &str| {
            r.index
                .commits
                .iter()
                .find(|c| r.index.subject_of(c) == subject)
                .map(|c| c.id.to_hex())
                .unwrap_or_default()
        };
        let rc1 = ("v1.1.0-rc.1".to_string(), hex("docs: a readme"));
        let rc2 = ("v1.1.0-rc.2".to_string(), hex("perf: faster"));
        r.tags.extend([rc1, rc2]);
        let i = input(&r, false, None);
        let base = |channel: BaseChannel| {
            ReleaseReport::of_channel(&i, None, "v1.1.0", channel).and_then(|x| x.base)
        };
        assert_eq!(base(BaseChannel::Stable).as_deref(), Some("v1.0.0"));
        assert_eq!(
            base(BaseChannel::PreRelease).as_deref(),
            Some("v1.1.0-rc.2")
        );
        assert_eq!(base(BaseChannel::Any).as_deref(), Some("v1.1.0-rc.2"));
        let asked = Asked::from([
            ("tag".to_string(), "v1.1.0".to_string()),
            ("channel".to_string(), "pre-release".to_string()),
        ]);
        assert_eq!(
            answer(&i, &asked).and_then(|x| x.base).as_deref(),
            Some("v1.1.0-rc.2")
        );
        let v = |n: &str| {
            version_of(n).unwrap_or(Version {
                numbers: vec![],
                pre: None,
            })
        };
        assert!(v("1.2.0-rc.1").precedes(&v("1.2.0-rc.2")));
        assert!(v("1.2.0-rc.2").precedes(&v("1.2.0-rc.10")));
        assert!(v("1.2.0-rc.10").precedes(&v("1.2.0")));
        assert!(v("1.1.9").precedes(&v("1.2.0-alpha")));
        assert!(!v("1.2.0").precedes(&v("1.2.0-rc.1")));
        assert_eq!(BaseChannel::of_word("All"), Some(BaseChannel::Any));
        assert_eq!(BaseChannel::of_word("nightly"), None);
    }

    #[test]
    fn the_summary_counts_release_events_by_year_and_quick_patches() {
        let r = repo();
        let mut i = input(&r, false, None);
        let releases = vec![
            ("v1.0.0".to_string(), DAY0 + 2 * DAY),
            ("v1.1.0".to_string(), DAY0 + 7 * DAY),
            ("v1.0.1".to_string(), DAY0 + 7 * DAY + 3600),
        ];
        i.releases = &releases;
        let s = Releases::of(&i).summary;
        assert_eq!(s.family.as_deref(), Some(""));
        assert_eq!(
            s.years,
            vec![YearEvents {
                year: 2024,
                stable: 3,
                pre_release: 0,
                stable_tags: 3,
                pre_release_tags: 0
            }]
        );
        assert_eq!((s.events, s.in_year), (2, 2));
        assert_eq!(
            (s.typical_gap_days, s.typical_gap_days_all),
            (Some(5), Some(5))
        );
        assert_eq!((s.patches, s.quick_patches), (1, 1));
        assert_eq!((s.event_hours, s.quick_days), (24, 7));
    }

    #[test]
    fn a_release_builds_up_a_day_at_a_time_and_the_year_says_how_long_work_waited() {
        let r = repo();
        let i = input(&r, false, None);
        let Some(one) = ReleaseReport::of(&i, None, "v1.1.0") else {
            panic!("v1.1.0 has a range");
        };
        let built: u32 = one
            .build_up
            .iter()
            .flat_map(|d| d.kinds.iter().map(|k| k.commits))
            .sum();
        assert_eq!(built, one.commits);
        assert!(one.build_up.windows(2).all(|w| w[0].day < w[1].day));
        assert!(one.build_up.iter().all(|d| d.day % DAY == 0));
        let Some(wait) = Releases::of(&i).summary.wait else {
            panic!("releases in the year");
        };
        assert!(wait.releases >= 1 && wait.commits >= 1);
        assert!(wait.median <= wait.p90 && wait.p90 <= wait.longest);
        assert!(!wait.longest_tag.is_empty());
    }

    #[test]
    fn the_first_release_holding_a_commit_is_found_by_ancestry() {
        let r = repo();
        let i = input(&r, false, None);
        let hex = |subject: &str| {
            r.index
                .commits
                .iter()
                .find(|c| r.index.subject_of(c) == subject)
                .map(|c| c.id.to_hex())
                .unwrap_or_default()
        };
        let held = |subject: &str| {
            let found = Released::of(&i, &hex(subject));
            found.map(|f| {
                (
                    f.stable.map(|h| h.name),
                    f.any.map(|h| h.name),
                    f.tags,
                    f.why,
                )
            })
        };
        assert_eq!(
            held("fix: on a branch"),
            Some((Some("v1.0.1".into()), Some("v1.0.1".into()), 1, None))
        );
        assert_eq!(
            held("feat(parser)!: a parser"),
            Some((Some("v1.1.0".into()), Some("tools-0.1.0".into()), 2, None))
        );
        assert_eq!(
            held("feat: start"),
            Some((Some("v1.0.0".into()), Some("v1.0.0".into()), 4, None))
        );
        let Some(days) = Released::of(&i, &hex("docs: a readme"))
            .and_then(|f| f.stable)
            .and_then(|h| h.days)
        else {
            panic!("held by v1.1.0");
        };
        assert_eq!(days, 3.0);
        assert_eq!(Released::of(&i, "0000000"), None);
        assert_eq!(Released::of(&i, "zz"), None);
        let asked = Asked::from([("sha".to_string(), hex("feat: start"))]);
        assert!(released_answer(&i, &asked).is_some());
        assert_eq!(released_answer(&i, &Asked::new()), None);
        let written = released_written(&i);
        assert!(!written.is_empty());
        assert!(written.iter().all(|(a, r)| a.get("sha") == Some(&r.commit)));
        let mut old = repo();
        old.parents = ParentTable::default();
        let i = input(&old, false, None);
        let Some(off) = Released::of(&i, &hex("fix: on a branch")) else {
            panic!("the commit is known");
        };
        assert!(off.any.is_none());
        assert!(off.why.is_some_and(|w| w.contains("parents")));
    }

    #[test]
    fn subjects_lose_only_a_conventional_prefix() {
        assert_eq!(plain_subject("feat(ui)!: dark mode"), "dark mode");
        assert_eq!(plain_subject("fix: x: y"), "x: y");
        assert_eq!(plain_subject("note: kept"), "note: kept");
        assert_eq!(plain_subject("[DevTools] Fix x"), "[DevTools] Fix x");
        assert_eq!(plain_subject("Revert \"feat: x\""), "Revert \"feat: x\"");
        assert_eq!(
            escaped("<!-- hide --> *all* of [this](x) ~~now~~ a\\b"),
            "\\<!-- hide --> \\*all\\* of \\[this\\](x) \\~\\~now\\~\\~ a\\\\b"
        );
        assert_eq!(
            escaped("keep `a_b*<c>` and ``x ` y`` but not_this"),
            "keep `a_b*<c>` and ``x ` y`` but not\\_this"
        );
        assert_eq!(escaped("a lone ` tick_"), "a lone ` tick\\_");
        assert_eq!(area_of(b"README.md"), "");
        assert_eq!(area_of(b"src/a.rs"), "src/");
        assert_eq!(area_of(b"src/parser/deep/p.rs"), "src/parser/");
    }
}
