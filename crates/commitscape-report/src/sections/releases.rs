mod history;
mod landed;
#[cfg(test)]
mod plain;
mod shipped;
mod sizes;

use std::borrow::Cow;
use std::cell::RefCell;
use std::cmp::Ordering;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Arc, OnceLock};

use commitscape_core::{
    AuthorId, CommitFlags, CommitKind, CommitMeta, Index, KindBy, Oid, Reading,
};
use commitscape_metrics::facts::Store;
use commitscape_metrics::{report_offset, Mainline};
use rayon::prelude::*;
use serde::Serialize;

use super::{kept_in, Asked, Held, Input};
use crate::api::{Classified, KindCount, PersonCommits, PersonRef, ScopeCount, SCOPES_LISTED};
use crate::lists::{cuts_lists, reads_rows, shown, Cutter, Lists, Row};
use crate::presence::{Lasts, Presence};
use history::{History, Order};
use landed::Landed;
use shipped::Shipped;
use sizes::{wait_at, Areas, Size};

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

const NOBODY: u32 = u32::MAX;

const SPLIT: usize = 1 << 14;

const PLANNED: usize = 64;

const SAID: usize = if cfg!(test) { 5 } else { 1024 };

const SIEVE: usize = 1 << 13;

type Kinds = [u32; CommitKind::EVERY.len()];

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

    fn compare_numbers(&self, other: &Version) -> Ordering {
        let parts = self.numbers.len().max(other.numbers.len());
        (0..parts)
            .map(|i| self.part(i))
            .cmp((0..parts).map(|i| other.part(i)))
    }

    /// Whether this version's numbers come before `other`'s, so it can be the base of a release of `other` (`1.2` before `1.2.1`; a pre-release of the same numbers does not).
    pub fn below(&self, other: &Version) -> bool {
        self.compare_numbers(other).is_lt()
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

    fn with_pre(&self, numbers: Ordering, other: &Version) -> Ordering {
        numbers
            .then(self.pre.is_none().cmp(&other.pre.is_none()))
            .then_with(|| self.pre_parts().cmp(&other.pre_parts()))
    }

    fn compare(&self, other: &Version) -> Ordering {
        self.with_pre(self.compare_numbers(other), other)
    }

    fn compare_written(&self, other: &Version) -> Ordering {
        let written = |v: &Version| v.numbers.len().max(3);
        let numbers = (0..written(self))
            .map(|i| self.part(i))
            .cmp((0..written(other)).map(|i| other.part(i)));
        self.with_pre(numbers, other)
    }

    /// Whether this version comes before `other` counting pre-releases too: `1.2.0-rc.1` before `1.2.0-rc.2` before `1.2.0`.
    pub fn precedes(&self, other: &Version) -> bool {
        self.compare(other).is_lt()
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

struct Tag {
    n: usize,
    name: String,
    id: Option<Oid>,
    at: Option<usize>,
    arrival: Option<i64>,
    time: i64,
    family: Option<String>,
    version: bool,
    ver: Option<Version>,
}

impl Tag {
    fn on_mainline(&self) -> bool {
        self.arrival.is_some()
    }

    fn stable(&self) -> bool {
        self.ver.as_ref().is_some_and(Version::stable)
    }

    fn channel(&self) -> Option<Channel> {
        self.ver.as_ref().map(|v| {
            if v.stable() {
                Channel::Stable
            } else {
                Channel::PreRelease
            }
        })
    }
}

struct Plan<'t> {
    base: Option<&'t Tag>,
    by: RangeBy,
    diverged: bool,
}

struct Ranged<'t> {
    plan: Plan<'t>,
    commits: Vec<usize>,
    seen: Vec<bool>,
}

impl Ranged<'_> {
    fn is_new(&self, id: AuthorId) -> bool {
        !self.seen.get(id.idx()).copied().unwrap_or(false)
    }
}

struct Tags {
    list: Vec<Tag>,
    head: Option<Tag>,
    main_family: Option<String>,
}

struct Releasing<'i, 'a> {
    input: &'i Input<'a>,
    store: Option<&'i Store>,
    tags: Arc<Tags>,
    history: Option<History<'i>>,
    channel: BaseChannel,
}

/// The family a Report's Releases are of by default: the tags named by their version alone (`v19.1.0`) when there are any, else the family with the most stable releases.
fn main_family_of(tags: &[Tag]) -> Option<String> {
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

fn leading(id: &Oid) -> u64 {
    let Oid([a, b, c, d, e, f, g, h, ..]) = *id;
    u64::from_be_bytes([a, b, c, d, e, f, g, h])
}

/// Where each of some commits is in the Index: found by its time, when that is given, in the Index's order, and every other one in a single reading of all commits.
fn places_of(index: &Index, wanted: &[(Option<Oid>, Option<i64>)]) -> Vec<Option<usize>> {
    let mut out: Vec<Option<usize>> = wanted
        .iter()
        .map(|&(id, time)| {
            let (id, time) = id.zip(time)?;
            let at = index
                .commits
                .partition_point(|c| (c.time, c.id) < (time, id));
            index.commits.get(at).filter(|c| c.id == id).map(|_| at)
        })
        .collect();
    let mut left: HashMap<Oid, usize> = HashMap::new();
    let mut near = vec![false; 1 << 16];
    let slot = |id: &Oid| (leading(id) >> 48) as usize;
    for (id, _) in wanted.iter().zip(&out).filter(|(_, at)| at.is_none()) {
        if let (Some(id), _) = *id {
            left.insert(id, usize::MAX);
            if let Some(n) = near.get_mut(slot(&id)) {
                *n = true;
            }
        }
    }
    if left.is_empty() {
        return out;
    }
    let found: Vec<(Oid, usize)> = index
        .commits
        .par_iter()
        .enumerate()
        .with_min_len(SPLIT)
        .filter(|(_, c)| near.get(slot(&c.id)) == Some(&true) && left.contains_key(&c.id))
        .map(|(i, c)| (c.id, i))
        .collect();
    left.extend(found);
    for ((id, _), at) in wanted.iter().zip(&mut out) {
        if at.is_none() {
            *at = id
                .and_then(|id| left.get(&id).copied())
                .filter(|&at| at != usize::MAX);
        }
    }
    out
}

impl Tags {
    fn read(input: &Input<'_>) -> Tags {
        let index = input.index;
        let times: HashMap<&str, i64> = input
            .releases
            .iter()
            .map(|(name, time)| (name.as_str(), *time))
            .collect();
        let wanted: Vec<(Option<Oid>, Option<i64>)> = input
            .release_commits
            .iter()
            .map(|(name, hex)| (Oid::from_hex(hex), times.get(name.as_str()).copied()))
            .collect();
        let tag = |n: usize, name: &str, id: Option<Oid>, at: Option<usize>| {
            let family = tag_family_of(name).key;
            Tag {
                n,
                name: name.to_string(),
                id,
                at,
                arrival: at.and_then(|i| arrival_of(input, i)),
                time: at.and_then(|i| index.commits.get(i)).map_or(0, |c| c.time),
                family: (family != OTHER_TAGS).then_some(family),
                version: commitscape_core::is_release(name),
                ver: version_of(name),
            }
        };
        let list: Vec<Tag> = input
            .release_commits
            .iter()
            .zip(&wanted)
            .zip(places_of(index, &wanted))
            .enumerate()
            .map(|(n, (((name, _), &(id, _)), at))| tag(n, name.as_str(), id, at))
            .collect();
        let head = index.head_commit.map(|id| {
            let at = index.commits.iter().rposition(|c| c.id == id);
            Tag {
                family: None,
                ver: None,
                ..tag(usize::MAX, HEAD, Some(id), at)
            }
        });
        Tags {
            main_family: main_family_of(&list),
            list,
            head,
        }
    }
}

impl<'i, 'a> Releasing<'i, 'a> {
    fn of(input: &'i Input<'a>, store: Option<&'i Store>) -> Releasing<'i, 'a> {
        let known = input.parents.known(input.index.commits.len());
        let order = || kept_in(store, OnceLock::<Order>::new);
        Releasing {
            input,
            store,
            tags: kept_in(store, || Tags::read(input)),
            history: known.then(|| History::of(input.parents, order())),
            channel: BaseChannel::Stable,
        }
    }

    fn with_bases_of(self, channel: BaseChannel) -> Releasing<'i, 'a> {
        Releasing { channel, ..self }
    }

    fn asked_base(&self, name: Option<&str>) -> Option<Option<&Tag>> {
        match name {
            Some(name) => Some(Some(self.tags.list.iter().find(|t| t.name == name)?)),
            None => Some(None),
        }
    }

    fn landed(&self) -> Arc<Landed> {
        kept_in(self.store, || Landed::read(self.input))
    }

    fn shipped(&self) -> Arc<Shipped> {
        kept_in(self.store, || Shipped::of(self))
    }

    fn named(&self, name: &str) -> Option<&Tag> {
        if name == HEAD {
            return self.tags.head.as_ref();
        }
        self.tags.list.iter().find(|t| t.name == name)
    }

    fn family_of<'t>(&'t self, tag: &'t Tag) -> Option<&'t str> {
        if tag.name == HEAD {
            self.tags.main_family.as_deref()
        } else {
            tag.family.as_deref()
        }
    }

    fn bases(&self, only: Option<&str>) -> HashMap<&str, Vec<&Tag>> {
        let mut families: HashMap<&str, Vec<&Tag>> = HashMap::new();
        for t in &self.tags.list {
            if let Some(family) = t.family.as_deref() {
                if only.is_none_or(|f| f == family) && self.channel.takes(t.ver.as_ref()) {
                    families.entry(family).or_default().push(t);
                }
            }
        }
        for tags in families.values_mut() {
            tags.sort_by(|x, y| {
                let versions = match (&x.ver, &y.ver) {
                    (Some(x), Some(y)) => y.compare_written(x),
                    _ => Ordering::Equal,
                };
                versions
                    .then(y.arrival.cmp(&x.arrival))
                    .then(y.time.cmp(&x.time))
                    .then_with(|| y.name.cmp(&x.name))
            });
        }
        families
    }

    fn default_base<'t>(
        &'t self,
        tag: &Tag,
        reached: impl Fn(usize) -> Option<bool>,
        bases: &HashMap<&str, Vec<&'t Tag>>,
    ) -> Option<&'t Tag> {
        let ranked = bases.get(self.family_of(tag)?)?;
        let head = tag.name == HEAD;
        let held = |t: &Tag| match tag.at.filter(|_| self.history.is_some()) {
            Some(at) => t.at.is_some_and(|a| a != at || head) && reached(t.n) == Some(true),
            None => t
                .arrival
                .zip(tag.arrival)
                .is_some_and(|(a, to)| a < to || head && a == to),
        };
        let below = |t: &Tag| match (&t.ver, &tag.ver) {
            (Some(b), Some(v)) if self.channel == BaseChannel::Stable => b.below(v),
            (Some(b), Some(v)) => b.precedes(v),
            _ => true,
        };
        let best = |lower: bool| {
            ranked
                .iter()
                .copied()
                .find(|&t| (!lower || below(t)) && held(t))
        };
        best(true).or_else(|| best(false))
    }

    /// How the Release range of each tag is read from its default base: what arrived on the Mainline after the base and up to the tag when both are on it in that order, else the commits the tag reaches that the base does not; or why there is none.
    fn plans<'t>(&'t self, asked: &[&'t Tag]) -> Vec<Result<Plan<'t>, String>> {
        let bases = self.bases(None);
        let reaches = self.history.as_ref().map(|h| {
            let from: Vec<Option<usize>> = asked.iter().map(|t| t.at).collect();
            let to: Vec<Option<usize>> = self.tags.list.iter().map(|t| t.at).collect();
            h.reaches(&from, &to)
        });
        asked
            .iter()
            .enumerate()
            .map(|(k, &tag)| {
                let reached = |n: usize| {
                    let known = reaches.as_ref().filter(|_| tag.at.is_some());
                    known.map(|r| r.holds(k, n))
                };
                self.plan(tag, None, reached, &bases)
            })
            .collect()
    }

    fn plan<'t>(
        &'t self,
        tag: &'t Tag,
        asked: Option<&'t Tag>,
        reached: impl Fn(usize) -> Option<bool>,
        bases: &HashMap<&str, Vec<&'t Tag>>,
    ) -> Result<Plan<'t>, String> {
        let base = asked.or_else(|| self.default_base(tag, &reached, bases));
        let unread = self.history.is_none() || tag.at.is_none();
        let in_order = base.map_or(unread, |b| {
            b.arrival
                .zip(tag.arrival)
                .is_some_and(|(from, to)| from <= to)
                && reached(b.n).unwrap_or(true)
        });
        let by = if tag.on_mainline() && (in_order || self.history.is_none()) {
            RangeBy::Mainline
        } else if self.history.is_none() {
            return Err(format!(
                "{} is not on the default branch, and this Report was made without the commit parents a Release range off it is followed by",
                tag.name
            ));
        } else if let Some(t) = [Some(tag), base]
            .into_iter()
            .flatten()
            .find(|t| t.at.is_none())
        {
            return Err(format!(
                "{} points at a commit the history does not hold",
                t.name
            ));
        } else {
            RangeBy::Ancestry
        };
        Ok(Plan {
            base,
            by,
            diverged: base.is_some_and(|b| b.at.is_some() && reached(b.n) == Some(false)),
        })
    }

    /// The Release range of `tag` from `asked`, or by default its default base, as `plans` reads it: its commits, and which people had a commit before it.
    fn ranged<'t>(&'t self, tag: &'t Tag, asked: Option<&'t Tag>) -> Option<Ranged<'t>> {
        let reach = self.history.as_ref().zip(tag.at);
        let reach = reach.map(|(h, at)| RefCell::new(h.reach(at)));
        let reached = |n: usize| {
            let mut reach = reach.as_ref()?.borrow_mut();
            let at = self.tags.list.get(n).and_then(|t| t.at);
            Some(at.is_some_and(|at| reach.holds(at)))
        };
        let bases = self.bases(self.family_of(tag));
        let plan = self.plan(tag, asked, reached, &bases).ok()?;
        let (commits, seen) = match plan.by {
            RangeBy::Mainline => {
                let from = plan.base.and_then(|b| b.arrival);
                let landed = self.landed();
                let to = tag.arrival;
                let commits = to.map(|to| landed.between(self.input, from, to));
                let seen = from.map(|from| landed.people_by(from));
                (commits.unwrap_or_default(), seen)
            }
            RangeBy::Ancestry => {
                let from = plan.base.and_then(|b| b.at).zip(self.history.as_ref());
                let reach = reach?.into_inner();
                let (all, before) =
                    rayon::join(|| reach.whole(), || from.map(|(at, h)| h.reach(at).whole()));
                let had = |i: usize| before.as_ref().and_then(|b| b.get(i)) == Some(&true);
                let commits = all
                    .iter()
                    .enumerate()
                    .filter(|&(i, all)| *all && !had(i))
                    .map(|(i, _)| i)
                    .collect();
                (commits, before.as_ref().map(|_| self.people_of(had)))
            }
        };
        Some(Ranged {
            plan,
            commits,
            seen: seen.unwrap_or_default(),
        })
    }

    fn who(&self) -> Vec<u32> {
        self.input
            .index
            .commits
            .par_iter()
            .with_min_len(SPLIT)
            .map(|c| {
                Some(c)
                    .filter(|c| !c.is_merge())
                    .and_then(|c| person_of(self.input, c))
                    .map_or(NOBODY, |id| id.0)
            })
            .collect()
    }

    fn people_of(&self, held: impl Fn(usize) -> bool + Sync) -> Vec<bool> {
        let index = self.input.index;
        let people = index.authors.len();
        let size = (index.commits.len() / rayon::current_num_threads() + 1).max(SPLIT);
        index
            .commits
            .par_chunks(size)
            .enumerate()
            .map(|(k, commits)| {
                let mut seen = vec![false; people];
                for (i, c) in commits.iter().enumerate() {
                    if c.is_merge() || !held(k * size + i) {
                        continue;
                    }
                    let who = person_of(self.input, c);
                    if let Some(s) = who.and_then(|id| seen.get_mut(id.idx())) {
                        *s = true;
                    }
                }
                seen
            })
            .reduce(
                || vec![false; people],
                |mut all, some| {
                    all.iter_mut().zip(some).for_each(|(a, s)| *a |= s);
                    all
                },
            )
    }

    fn commits(&self, range: &[usize]) -> Vec<(usize, &'i CommitMeta)> {
        range
            .iter()
            .filter_map(|&i| self.input.index.commits.get(i).map(|c| (i, c)))
            .collect()
    }

    fn newest(&self) -> Vec<&Tag> {
        let mut tags: Vec<&Tag> = self.tags.list.iter().collect();
        tags.sort_by(|x, y| newer(y, x));
        tags
    }

    fn listed(&self, t: &Tag) -> bool {
        t.stable() && t.family.is_some() && t.family == self.tags.main_family
    }

    fn in_year(&self, t: &Tag) -> bool {
        let anchor = self.input.anchor;
        self.listed(t) && t.at.is_some() && (anchor - 365 * DAY..=anchor).contains(&t.time)
    }

    fn unreleased(&self, head: &Size<'_>) -> Unreleased {
        let anchor = self.input.anchor;
        let days = |from: i64| u32::try_from((anchor - from).max(0) / DAY).ok();
        Unreleased {
            base: head.base.map(|b| b.name.to_string()),
            base_time: head.base.map(|b| b.time),
            commits: head.row.commits,
            people: head.row.people,
            first_time: head.row.first_time,
            oldest: head.oldest,
            days_waiting: head.oldest.and_then(days),
            days_since_base: head.base.and_then(|b| days(b.time)),
        }
    }

    fn summary(&self, sizes: &[Size<'_>]) -> ReleaseSummary {
        let anchor = self.input.anchor;
        let mut years: BTreeMap<i64, YearEvents> = BTreeMap::new();
        let year_of = |t: i64| commitscape_core::Month::of(t).0.div_euclid(12);
        let family = &self.tags.main_family;
        let main: Vec<&Tag> = self
            .tags
            .list
            .iter()
            .filter(|t| t.family.is_some() && t.family == *family && t.ver.is_some())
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
        let patches: Vec<&Size<'_>> = sizes
            .iter()
            .filter(|s| s.row.family.is_some() && s.row.family == *family)
            .filter(|s| s.row.channel == Some(Channel::Stable) && s.row.step == Some(Step::Patch))
            .collect();
        let quick = patches
            .iter()
            .filter(|s| {
                s.base
                    .is_some_and(|b| s.row.time - b.time <= QUICK_PATCH_DAYS * DAY)
            })
            .count();
        ReleaseSummary {
            family: family.clone(),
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
            wait: self.wait_in_year(sizes),
        }
    }

    fn wait_in_year(&self, sizes: &[Size<'_>]) -> Option<WaitSpread> {
        let mut made: Vec<&Size<'_>> = sizes
            .iter()
            .filter(|s| s.ranged && self.in_year(s.tag))
            .collect();
        made.sort_by_key(|s| s.tag.n);
        let mut waits: Vec<(i64, &[i64])> = Vec::new();
        let mut longest: Option<(i64, &str)> = None;
        for s in &made {
            let from = waits.len();
            waits.extend(s.times.iter().map(|t| (s.tag.time, t.as_slice())));
            let most = waits
                .iter()
                .skip(from)
                .filter_map(|(release, times)| Some((release - times.first()?).max(0)))
                .max();
            if let Some(wait) = most.filter(|wait| longest.is_none_or(|(w, _)| *wait > w)) {
                longest = Some((wait, &s.tag.name));
            }
        }
        let (most, tag) = longest?;
        Some(WaitSpread {
            releases: made.len() as u32,
            commits: waits.iter().map(|(_, times)| times.len() as u32).sum(),
            median: wait_at(&waits, 0.5)?,
            p90: wait_at(&waits, 0.9)?,
            longest: most,
            longest_tag: tag.to_string(),
        })
    }

    fn released(&self, commits: &[usize]) -> Vec<Released> {
        let index = self.input.index;
        let all = &self.tags.list;
        let mut order: Vec<&Tag> = all.iter().filter(|t| t.at.is_some()).collect();
        order.sort_by(|x, y| earlier(x, y));
        let arrivals: Vec<Option<i64>> =
            commits.iter().map(|&i| arrival_of(self.input, i)).collect();
        let all_landed = arrivals.iter().all(Option::is_some);
        let is_off = |t: &Tag| !all_landed || t.arrival.is_none();
        let off = self.history.as_ref();
        let off = off.filter(|_| order.iter().any(|t| is_off(t)));
        let reaches = off.map(|h| {
            let from = order.iter().map(|t| t.at.filter(|_| is_off(t)));
            let from: Vec<Option<usize>> = from.collect();
            let to: Vec<Option<usize>> = commits.iter().map(|&i| Some(i)).collect();
            h.reaches(&from, &to)
        });
        let holds = |t: usize, tag: &Tag, k: usize, arrival: Option<i64>| {
            arrival
                .zip(tag.arrival)
                .map(|(c, t)| c <= t)
                .or_else(|| reaches.as_ref().map(|r| r.holds(t, k)))
        };
        commits
            .iter()
            .zip(arrivals)
            .enumerate()
            .filter_map(|(k, (&i, arrival))| {
                let c = index.commits.get(i)?;
                let mut tags = 0;
                let mut any: Option<&Tag> = None;
                let mut stable: Option<&Tag> = None;
                let mut unknown = false;
                for (t, &tag) in order.iter().enumerate() {
                    match holds(t, tag, k, arrival) {
                        Some(true) => {
                            tags += 1;
                            any = any.or(Some(tag));
                            stable = stable.or(Some(tag).filter(|t| self.listed(t)));
                        }
                        Some(false) => {}
                        None => unknown = true,
                    }
                }
                let held = |tag: &Tag| HeldIn {
                    name: tag.name.to_string(),
                    time: tag.time,
                    family: tag.family.clone(),
                    channel: tag.channel(),
                    days: Some(in_days((tag.time - c.time).max(0))),
                };
                let why = match (any, unknown) {
                    (Some(_), _) => None,
                    (None, true) => Some(
                        "this Report was made without the commit parents needed to follow tags off the default branch",
                    ),
                    (None, false) if all.is_empty() => Some("the repository has no tags"),
                    (None, false) => Some("no tag holds this commit yet"),
                };
                Some(Released {
                    commit: c.id.to_hex(),
                    subject: index.subject_of(c).to_string(),
                    time: c.time,
                    mainline: arrival.is_some(),
                    stable: stable.map(held),
                    any: any.map(held),
                    tags,
                    why: why.map(str::to_string),
                })
            })
            .collect()
    }

    fn families(&self) -> Vec<FamilyCount> {
        let mut counts: BTreeMap<Option<&str>, (u32, u32, Option<&Tag>)> = BTreeMap::new();
        for t in &self.tags.list {
            let e = counts.entry(t.family.as_deref()).or_default();
            e.0 += 1;
            if t.stable() {
                e.1 += 1;
                if e.2.is_none_or(|n| newer(t, n).is_gt()) {
                    e.2 = Some(t);
                }
            }
        }
        let main = self.tags.main_family.as_deref();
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

fn listed_row(tag: &Tag) -> ReleaseRow {
    let ver = tag.ver.as_ref();
    ReleaseRow {
        name: tag.name.to_string(),
        time: tag.time,
        commit: tag.id.map(Oid::to_hex).unwrap_or_default(),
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
        channel: tag.channel(),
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
    }
}

fn why_empty(tag: &Tag, base: Option<&Tag>, by: RangeBy, commits: u32) -> Option<String> {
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

fn kind_counts(kinds: &Kinds) -> Vec<KindCount> {
    CommitKind::EVERY
        .iter()
        .filter_map(|&k| {
            let commits = kinds.get(k as usize).copied().filter(|&n| n > 0)?;
            Some(KindCount {
                kind: k.label().to_string(),
                commits,
            })
        })
        .collect()
}

fn rank_of(all: usize, q: f64) -> Option<usize> {
    (all > 0).then(|| ((q * all as f64).ceil() as usize).clamp(1, all))
}

fn in_days(seconds: i64) -> f64 {
    (seconds as f64 / DAY as f64 * 10.0).round() / 10.0
}

fn arrival_of(input: &Input<'_>, at: usize) -> Option<i64> {
    let bits = input.mainline.get(at).copied().unwrap_or(0);
    if bits & REACHABLE == 0 {
        return None;
    }
    input.arrival.at(at)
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

/// The folder a file counts under among a release's areas: the folder two levels deep (`src/parser/`), or the file's own folder when it is shallower, empty for the root.
pub fn area_of(path: &[u8]) -> String {
    String::from_utf8_lossy(area_in(path)).into_owned()
}

fn area_in(path: &[u8]) -> &[u8] {
    let end = path
        .iter()
        .enumerate()
        .filter(|(_, b)| **b == b'/')
        .take(AREA_DEPTH)
        .last()
        .map_or(0, |(at, _)| at + 1);
    path.get(..end).unwrap_or_default()
}

fn lowered(scope: &str) -> Cow<'_, str> {
    if scope
        .bytes()
        .all(|b| b.is_ascii() && !b.is_ascii_uppercase())
    {
        Cow::Borrowed(scope)
    } else {
        Cow::Owned(scope.to_lowercase())
    }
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

struct Said<'c> {
    c: &'c CommitMeta,
    subject: &'c str,
    read: Reading<'c>,
    breaking: bool,
    reverts: Option<&'c str>,
}

impl<'c> Said<'c> {
    fn plain(&self) -> &'c str {
        if self.read.by == KindBy::Prefix {
            self.read.rest
        } else {
            self.subject
        }
    }
}

fn said<'c>(index: &'c Index, commits: &[&'c CommitMeta]) -> Vec<Said<'c>> {
    commits
        .par_iter()
        .with_min_len(SAID)
        .map(|&c| {
            let subject = index.subject_of(c);
            Said {
                c,
                subject,
                read: commitscape_core::read_subject(subject),
                breaking: commitscape_core::is_breaking(subject),
                reverts: commitscape_core::reverted_subject(subject).map(str::trim),
            }
        })
        .collect()
}

/// How a release's notes group its commits: by Commit Kind when at least half of them have one, else by scope when at least half have one, else by area.
pub fn notes_by(index: &Index, commits: &[&CommitMeta]) -> NotesBy {
    grouped_by(&said(index, commits))
}

fn grouped_by(commits: &[Said<'_>]) -> NotesBy {
    let all = commits.len();
    let kinds = commits
        .iter()
        .filter(|s| s.c.kind != CommitKind::Other)
        .count();
    let scoped = commits.iter().filter(|s| s.read.scope.is_some()).count();
    if all == 0 || kinds * 2 >= all {
        NotesBy::Kind
    } else if scoped * 2 >= all {
        NotesBy::Scope
    } else {
        NotesBy::Area
    }
}

fn main_area<'c>(index: &'c Index, c: &CommitMeta) -> Option<Cow<'c, str>> {
    let mut areas: Vec<Cow<'c, str>> = index
        .changes_of(c)
        .iter()
        .map(|ch| String::from_utf8_lossy(area_in(index.paths.path(ch.file).unwrap_or_default())))
        .collect();
    areas.sort_unstable();
    let mut most: Option<(usize, &[Cow<'c, str>])> = None;
    for same in areas.chunk_by(|x, y| x == y) {
        if most.is_none_or(|(n, _)| same.len() > n) {
            most = Some((same.len(), same));
        }
    }
    most.and_then(|(_, same)| same.first().cloned())
}

type Line<'c> = (&'c CommitMeta, &'c str);

struct Group<'c> {
    title: String,
    lines: Vec<Line<'c>>,
    total: usize,
}

impl<'c> Group<'c> {
    fn new(title: &str) -> Group<'c> {
        Group {
            title: title.to_string(),
            lines: Vec::new(),
            total: 0,
        }
    }

    fn add(&mut self, c: &'c CommitMeta, text: &'c str) {
        self.total += 1;
        if self.lines.len() < NOTE_LINES {
            self.lines.push((c, text));
        }
    }
}

fn grouped<'s, 'c: 's>(
    index: &'c Index,
    commits: impl Iterator<Item = &'s Said<'c>>,
    by: NotesBy,
) -> Vec<Group<'c>> {
    if by == NotesBy::Kind {
        let mut groups: Vec<Group<'c>> = GROUPS.iter().map(|(t, _)| Group::new(t)).collect();
        for s in commits {
            let at = GROUPS
                .iter()
                .position(|(_, kinds)| kinds.contains(&s.c.kind));
            if let Some(group) = at.and_then(|at| groups.get_mut(at)) {
                group.add(s.c, s.plain());
            }
        }
        return groups;
    }
    let mut named: HashMap<Cow<'c, str>, Group<'c>> = HashMap::new();
    let mut rest = Group::new("Other changes");
    for s in commits {
        let (key, title, line) = match by {
            NotesBy::Scope => (s.read.scope.map(lowered), s.read.scope, s.read.rest),
            _ => (main_area(index, s.c), None, s.plain()),
        };
        let Some(key) = key else {
            rest.add(s.c, s.plain());
            continue;
        };
        named
            .entry(key)
            .or_insert_with_key(|key| {
                let title = match title {
                    Some(scope) => scope,
                    None if key.is_empty() => "Top level",
                    None => key,
                };
                Group::new(title)
            })
            .add(s.c, line);
    }
    let mut groups: Vec<Group<'c>> = named.into_values().collect();
    groups.sort_by(|x, y| y.total.cmp(&x.total).then_with(|| x.title.cmp(&y.title)));
    groups.push(rest);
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
    if !subject.as_bytes().contains(&b'#') {
        return out;
    }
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

struct Sieve(Vec<bool>);

impl Sieve {
    fn of<'s>(wanted: impl Iterator<Item = &'s str>) -> Sieve {
        let mut kept = vec![false; SIEVE];
        for text in wanted {
            if let Some(k) = kept.get_mut(Sieve::slot(text)) {
                *k = true;
            }
        }
        Sieve(kept)
    }

    fn slot(text: &str) -> usize {
        let bytes = text.as_bytes();
        let n = bytes.len();
        let at = |i: usize| bytes.get(i).copied().map_or(0, usize::from);
        (n * 17 + at(0) * 7 + at(n / 2) * 131 + at(n.wrapping_sub(1)) * 1031) % SIEVE
    }

    fn passes(&self, text: &str) -> bool {
        self.0.get(Sieve::slot(text)) == Some(&true)
    }
}

#[derive(Default)]
struct Reverts {
    pairs: Vec<(usize, usize)>,
    paired: Vec<bool>,
}

fn reverts_of(commits: &[Said<'_>]) -> Reverts {
    let targets: Vec<(usize, &str)> = commits
        .iter()
        .enumerate()
        .filter_map(|(k, s)| Some((k, s.reverts?)))
        .collect();
    if targets.is_empty() {
        return Reverts::default();
    }
    let sieve = Sieve::of(targets.iter().map(|(_, t)| *t));
    let named: Vec<(&str, usize)> = commits
        .par_iter()
        .enumerate()
        .with_min_len(SPLIT)
        .map(|(k, s)| (s.subject.trim(), k))
        .filter(|(subject, _)| sieve.passes(subject))
        .collect();
    let mut first: HashMap<&str, usize> = HashMap::new();
    for (subject, k) in named {
        first.entry(subject).or_insert(k);
    }
    let mut pairs = Vec::new();
    let mut paired = vec![false; commits.len()];
    for (k, target) in targets {
        let free = |at: usize| paired.get(at) == Some(&false);
        let undone = first.get(target).copied();
        if let Some(d) = undone.filter(|&d| d != k && free(d) && free(k)) {
            for at in [d, k] {
                if let Some(p) = paired.get_mut(at) {
                    *p = true;
                }
            }
            pairs.push((d, k));
        }
    }
    Reverts { pairs, paired }
}

fn reverted_before<'c>(
    index: &'c Index,
    reverts: &[(&'c CommitMeta, &'c str)],
) -> HashMap<Oid, &'c CommitMeta> {
    let Some(latest) = reverts.iter().map(|(c, _)| c.time).max() else {
        return HashMap::new();
    };
    let sieve = Sieve::of(reverts.iter().map(|(_, t)| *t));
    let wanted: HashSet<&str> = reverts.iter().map(|(_, t)| *t).collect();
    let named: Vec<(&str, &'c CommitMeta)> = index
        .commits
        .par_iter()
        .with_min_len(SPLIT)
        .filter(|c| c.time <= latest)
        .map(|c| (index.subject_of(c).trim(), c))
        .filter(|(subject, _)| sieve.passes(subject) && wanted.contains(subject))
        .collect();
    let mut found: HashMap<&str, Vec<&'c CommitMeta>> = HashMap::new();
    for (subject, c) in named {
        found.entry(subject).or_default().push(c);
    }
    reverts
        .iter()
        .filter_map(|(c, target)| {
            let before = found
                .get(target)?
                .iter()
                .filter(|d| d.id != c.id && d.time <= c.time)
                .max_by_key(|d| d.time)?;
            Some((c.id, *before))
        })
        .collect()
}

enum Ending {
    Plain,
    Earlier,
    Reverted,
}

/// A release's notes as `notes_of` writes them, with how many commit lines they list and how many they leave out past the 200th. Breaking changes come first; a revert of a commit in the same release is listed with it under "Reverted in this release", and a revert of an earlier commit names it; `(#123)` links to the pull request when `link` is known.
pub fn notes_counted(
    index: &Index,
    commits: &[&CommitMeta],
    link: Option<&str>,
    thanks: &str,
) -> (String, u32, u32) {
    let (notes, written, left) = notes_said(index, &said(index, commits), link);
    (thanked(notes, thanks), written, left)
}

fn thanked(mut notes: String, thanks: &str) -> String {
    if !thanks.is_empty() {
        notes.push_str(thanks);
        notes.push('\n');
    }
    notes
}

fn notes_said(index: &Index, commits: &[Said<'_>], link: Option<&str>) -> (String, u32, u32) {
    let pulls = link.and_then(pull_link_of);
    let pulls = pulls.as_deref();
    let reverts = reverts_of(commits);
    let paired = &reverts.paired;
    let kept = |breaking: bool| {
        let all = commits.iter().enumerate();
        all.filter(move |(k, s)| s.breaking == breaking && paired.get(*k) != Some(&true))
            .map(|(_, s)| s)
    };
    let mut breaking = Group::new("Breaking changes");
    for s in kept(true) {
        breaking.add(s.c, s.plain());
    }
    let mut reverted = Group::new("Reverted in this release");
    for s in reverts.pairs.iter().filter_map(|&(d, _)| commits.get(d)) {
        reverted.add(s.c, s.plain());
    }
    let mut sections = vec![(breaking, Ending::Plain)];
    for group in grouped(index, kept(false), grouped_by(commits)) {
        sections.push((group, Ending::Earlier));
    }
    sections.push((reverted, Ending::Reverted));
    let mut room = NOTE_LINES;
    for (group, _) in &mut sections {
        group.lines.truncate(room);
        room -= group.lines.len();
    }
    let undoing: Vec<Line<'_>> = sections
        .iter()
        .filter(|(_, ending)| matches!(ending, Ending::Earlier))
        .flat_map(|(group, _)| &group.lines)
        .filter_map(|&(c, _)| {
            let target = commitscape_core::reverted_subject(index.subject_of(c))?;
            Some((c, target.trim()))
        })
        .collect();
    let earlier = reverted_before(index, &undoing);
    let mut out = String::new();
    let mut left = 0;
    for (group, ending) in sections {
        left += group.total - group.lines.len();
        if group.lines.is_empty() {
            continue;
        }
        out.push_str(&format!("### {}\n\n", group.title));
        for (k, (c, text)) in group.lines.iter().enumerate() {
            let by = match ending {
                Ending::Plain => None,
                Ending::Earlier => earlier
                    .get(&c.id)
                    .map(|d| format!(", reverting {}", sha_of(d.id, link))),
                Ending::Reverted => reverts
                    .pairs
                    .get(k)
                    .and_then(|&(_, by)| commits.get(by))
                    .map(|s| format!(", reverted in {}", sha_of(s.c.id, link))),
            };
            out.push_str(&format!(
                "- {} ({}){}\n",
                linked_pulls(&escaped(text), pulls),
                sha_of(c.id, link),
                by.unwrap_or_default()
            ));
        }
        out.push('\n');
    }
    if left > 0 {
        out.push_str(&format!(
            "And {left} more, left out because these notes stop at {NOTE_LINES} lines.\n\n"
        ));
    }
    (out, (NOTE_LINES - room) as u32, left as u32)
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

fn version_order(x: Option<&Version>, y: Option<&Version>) -> Ordering {
    match (x, y) {
        (Some(x), Some(y)) => x.compare(y),
        (x, y) => x.is_some().cmp(&y.is_some()),
    }
}

fn day_order(x: (&str, i64), y: (&str, i64), versions: impl FnOnce() -> Ordering) -> Ordering {
    x.1.div_euclid(DAY)
        .cmp(&y.1.div_euclid(DAY))
        .then_with(versions)
        .then(x.1.cmp(&y.1))
        .then_with(|| x.0.cmp(y.0))
}

fn earlier(x: &Tag, y: &Tag) -> Ordering {
    let made = x.time.cmp(&y.time).then(x.arrival.cmp(&y.arrival));
    made.then_with(|| x.name.cmp(&y.name))
}

fn newer(x: &Tag, y: &Tag) -> Ordering {
    day_order((&x.name, x.time), (&y.name, y.time), || {
        version_order(x.ver.as_ref(), y.ver.as_ref())
    })
}

/// How two tags, each a name and when it was made, follow each other: by the UTC day they were made on, and on one day by version, since a project tags its release lines minutes apart in any order.
pub fn by_day_and_version(x: (&str, i64), y: (&str, i64)) -> Ordering {
    day_order(x, y, || {
        version_order(version_of(x.0).as_ref(), version_of(y.0).as_ref())
    })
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
pub(crate) fn commit_named(index: &Index, sha: &str) -> Option<usize> {
    let sha = sha.trim().to_ascii_lowercase();
    if sha.len() < SHORT_SHA || !sha.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let digits = sha.len().min(16);
    let start = u64::from_str_radix(sha.get(..digits)?, 16).ok()?;
    let found: Vec<usize> = index
        .commits
        .par_iter()
        .enumerate()
        .with_min_len(SPLIT)
        .filter(|(_, c)| leading(&c.id) >> (64 - 4 * digits) == start)
        .filter(|(_, c)| c.id.to_hex().starts_with(&sha))
        .map(|(i, _)| i)
        .collect();
    match found.as_slice() {
        [only] => Some(*only),
        _ => None,
    }
}

impl Released {
    /// Which release first holds the commit a sha names, by ancestry: the first stable release of the main family, and the first tag of any family or channel, each with the days the commit waited for it; how many tags hold it, or why none does. None for a sha the history does not hold.
    pub fn of(input: &Input<'_>, held: &impl Held, sha: &str) -> Option<Released> {
        let at = commit_named(input.index, sha)?;
        let r = Releasing::of(input, held.store());
        r.released(&[at]).into_iter().next()
    }
}

/// The release each commit first shipped in, by sha (the first stable release of the main family, else the first tag of any family or channel), in the order asked; None for a commit no tag holds yet or the history does not hold.
pub fn released_names(input: &Input<'_>, shas: &[&str]) -> Vec<Option<String>> {
    let wanted: Vec<(Option<Oid>, Option<i64>)> =
        shas.iter().map(|s| (Oid::from_hex(s), None)).collect();
    names_of(input, None, &wanted)
}

fn names_of(
    input: &Input<'_>,
    store: Option<&Store>,
    wanted: &[(Option<Oid>, Option<i64>)],
) -> Vec<Option<String>> {
    let mut out: Vec<Option<String>> = vec![None; wanted.len()];
    if input.release_commits.is_empty() {
        return out;
    }
    let (slots, at): (Vec<usize>, Vec<usize>) = places_of(input.index, wanted)
        .into_iter()
        .enumerate()
        .filter_map(|(k, at)| Some((k, at?)))
        .unzip();
    if at.is_empty() {
        return out;
    }
    let r = Releasing::of(input, store);
    let shipped = r.shipped();
    for (at, k) in at.into_iter().zip(slots) {
        let first = shipped.first(at, arrival_of(input, at));
        let tag = first.and_then(|n| r.tags.list.get(n));
        if let Some(slot) = out.get_mut(k) {
            *slot = tag.map(|t| t.name.clone());
        }
    }
    out
}

/// Works out what `fill_released` looks releases up in, which is kept with a pack: beside the File it is for, so that nothing waits for it after.
pub fn ready_released(input: &Input<'_>, held: &impl Held) {
    if !input.release_commits.is_empty() && held.store().is_some() {
        Releasing::of(input, held.store()).shipped();
    }
}

/// Fills in the release each of a File's commits first shipped in.
pub fn fill_released(input: &Input<'_>, held: &impl Held, commits: &mut [crate::api::CommitLine]) {
    let wanted: Vec<(Option<Oid>, Option<i64>)> = commits
        .iter()
        .map(|c| (Oid::from_hex(&c.id), Some(c.time)))
        .collect();
    let names = names_of(input, held.store(), &wanted);
    for (c, name) in commits.iter_mut().zip(names) {
        c.released = name;
    }
}

/// The answer to `/api/released?sha=`: None when no sha is asked or the history does not hold it.
pub fn released_answer(input: &Input<'_>, held: &impl Held, asked: &Asked) -> Option<Released> {
    Released::of(input, held, asked.get("sha")?)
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
    Releasing::of(input, None)
        .released(&commits)
        .into_iter()
        .map(|r| (Asked::from([("sha".to_string(), r.commit.clone())]), r))
        .collect()
}

impl Releases {
    /// Every tag, newest first, each with its family, version in parts, release line, channel, whether it is on the Mainline, its default base, its step from it and the commits, people and first-time contributors of its Release range; the families with their counts, the family listed by default, and the Unreleased work on HEAD since the newest stable tag on the Mainline.
    pub fn of(input: &Input<'_>, held: &impl Held) -> Releases {
        let r = Releasing::of(input, held.store());
        let mut asked = r.newest();
        let versioned = r.tags.list.iter().any(|t| t.version);
        asked.extend(r.tags.head.as_ref().filter(|_| versioned));
        let mut sizes = r.sizes(&asked);
        let head = sizes.pop_if(|s| s.tag.name == HEAD && s.tag.n == usize::MAX);
        Releases {
            summary: r.summary(&sizes),
            main_family: r.tags.main_family.clone(),
            families: r.families(),
            unreleased: head.filter(|h| h.ranged).map(|h| r.unreleased(&h)),
            lists: Lists::new(),
            tags: sizes.into_iter().map(|s| s.row).collect(),
        }
    }
}

/// The newest release the Releases list shows, with the base it counts from by default: the one a reader opens first.
pub fn newest_listed(input: &Input<'_>, held: &impl Held) -> Option<(String, Option<String>)> {
    let r = Releasing::of(input, held.store());
    let tag = r.newest().into_iter().find(|t| r.listed(t))?;
    let plan = r.plans(&[tag]).pop().and_then(Result::ok);
    let base = plan.and_then(|p| p.base).map(|t| t.name.clone());
    Some((tag.name.clone(), base))
}

/// The row a tag (or `HEAD`) has in the Releases list; None for a name the history does not know.
pub fn row_of(input: &Input<'_>, name: &str) -> Option<ReleaseRow> {
    let r = Releasing::of(input, None);
    let tag = r.named(name)?;
    let row = r.sizes(&[tag]).pop();
    row.map(|s| s.row)
}

/// Whether a name is a tag of the history, or `HEAD` when it has one.
pub fn is_named(input: &Input<'_>, name: &str) -> bool {
    if name == HEAD {
        return input.index.head_commit.is_some();
    }
    input.release_commits.iter().any(|(n, _)| n == name)
}

fn lines_note(uncounted: u32, off: u32) -> Option<String> {
    (uncounted > 0).then(|| {
        format!(
            "Lines Changed are not counted for {uncounted} of the {off} commits off the default branch in this release, so none are shown"
        )
    })
}

#[derive(Default, Clone, Copy)]
struct AreaCount {
    commits: u32,
    files: u32,
    lines: Lines,
    last: Option<usize>,
}

#[derive(Default)]
struct Part<'c> {
    kinds: Kinds,
    classified: Classified,
    days: Vec<(i64, Kinds)>,
    scopes: HashMap<Cow<'c, str>, u32>,
    people: Vec<(u32, u32, Lines)>,
    areas: Vec<(Cow<'c, str>, AreaCount)>,
    files: Vec<(u32, u32)>,
    lines: Lines,
    off: u32,
    uncounted: u32,
    breaking: u32,
    pulls: Vec<NotePull>,
}

struct PartScratch<'i> {
    areas: Areas<'i>,
    places: Vec<u32>,
    met: Vec<usize>,
    people: Vec<u32>,
}

impl<'i> PartScratch<'i> {
    fn new(index: &Index) -> PartScratch<'i> {
        PartScratch {
            areas: Areas::new(index.paths.len()),
            places: Vec::new(),
            met: vec![usize::MAX; index.paths.len()],
            people: vec![NOBODY; index.authors.len()],
        }
    }
}

impl<'c> Part<'c> {
    fn read(
        input: &Input<'c>,
        clock: i64,
        n: usize,
        commits: &[(usize, &'c CommitMeta)],
        made: &[Said<'c>],
        s: &mut PartScratch<'c>,
    ) -> Part<'c> {
        let index = input.index;
        let mut part = Part::default();
        s.places.fill(NOBODY);
        for (&(at, c), said) in commits.iter().zip(made) {
            let mut lines = Lines::default();
            for ch in index.changes_of(c) {
                let id = s.areas.of(index, ch.file) as usize;
                if s.places.len() <= id {
                    s.places.resize(id + 1, NOBODY);
                }
                let Some(place) = s.places.get_mut(id) else {
                    continue;
                };
                if *place == NOBODY {
                    *place = part.areas.len() as u32;
                    let name = s.areas.names().get(id).cloned().unwrap_or_default();
                    part.areas.push((name, AreaCount::default()));
                }
                let Some((_, area)) = part.areas.get_mut(*place as usize) else {
                    continue;
                };
                if let Some(met) = s.met.get_mut(ch.file.idx()).filter(|met| **met != n) {
                    *met = n;
                    part.files.push((ch.file.0, *place));
                }
                if let Some(d) = ch.lines() {
                    area.lines.add(Lines::of(d));
                    lines.add(Lines::of(d));
                }
                if area.last != Some(at) {
                    area.last = Some(at);
                    area.commits += 1;
                }
            }
            part.lines.add(lines);
            let who = index.author_of(c).map(|id| id.0);
            if let Some((id, place)) = who.and_then(|id| Some((id, s.people.get_mut(id as usize)?)))
            {
                if *place == NOBODY {
                    *place = part.people.len() as u32;
                    part.people.push((id, 0, Lines::default()));
                }
                if let Some((_, commits, all)) = part.people.get_mut(*place as usize) {
                    *commits += 1;
                    if !c.flags.contains(CommitFlags::BLAME_IGNORED) {
                        all.add(lines);
                    }
                }
            }
            let arrival = arrival_of(input, at);
            if arrival.is_none() {
                part.off += 1;
                if !lines.seen && c.changes_len > 0 && !input.options.is_bulk(c) {
                    part.uncounted += 1;
                }
            }
            let day = (arrival.unwrap_or(c.time) + clock).div_euclid(DAY) * DAY;
            if part.days.last().is_none_or(|(last, _)| *last != day) {
                part.days.push((day, Kinds::default()));
            }
            let today = part.days.last_mut().map(|(_, kinds)| kinds);
            for kinds in today.into_iter().chain([&mut part.kinds]) {
                if let Some(n) = kinds.get_mut(c.kind as usize) {
                    *n += 1;
                }
            }
            part.classified.commits += 1;
            match said.read.gave(c.kind) {
                KindBy::Prefix => part.classified.prefix += 1,
                KindBy::Word => part.classified.word += 1,
                KindBy::Files => part.classified.files += 1,
                KindBy::Unclassified => part.classified.unclassified += 1,
            }
            if let Some(scope) = said.read.scope {
                *part.scopes.entry(lowered(scope)).or_default() += 1;
            }
            part.breaking += u32::from(said.breaking);
            part.pulls
                .extend(pulls_of(said.subject).into_iter().map(|number| NotePull {
                    number,
                    commit: c.id.to_hex(),
                }));
        }
        for (id, _, _) in &part.people {
            if let Some(place) = s.people.get_mut(*id as usize) {
                *place = NOBODY;
            }
        }
        part
    }

    fn joined(input: &Input<'c>, parts: Vec<Part<'c>>) -> Part<'c> {
        let mut parts = parts.into_iter();
        let mut all = parts.next().unwrap_or_default();
        if parts.len() == 0 {
            for &(_, area) in &all.files {
                if let Some((_, area)) = all.areas.get_mut(area as usize) {
                    area.files += 1;
                }
            }
            return all;
        }
        let index = input.index;
        let mut met = vec![false; index.paths.len()];
        let mut people = vec![(0u32, Lines::default()); index.authors.len()];
        let mut places: HashMap<Cow<'c, str>, usize> = HashMap::new();
        let first = Part {
            people: std::mem::take(&mut all.people),
            areas: std::mem::take(&mut all.areas),
            files: std::mem::take(&mut all.files),
            ..Part::default()
        };
        for part in std::iter::once(first).chain(parts) {
            for (n, more) in all.kinds.iter_mut().zip(part.kinds) {
                *n += more;
            }
            let (n, more) = (&mut all.classified, part.classified);
            n.commits += more.commits;
            n.prefix += more.prefix;
            n.word += more.word;
            n.files += more.files;
            n.unclassified += more.unclassified;
            all.days.extend(part.days);
            for (scope, n) in part.scopes {
                *all.scopes.entry(scope).or_default() += n;
            }
            for (id, commits, lines) in part.people {
                if let Some(p) = people.get_mut(id as usize) {
                    p.0 += commits;
                    p.1.add(lines);
                }
            }
            let mut of: Vec<usize> = Vec::with_capacity(part.areas.len());
            for (name, area) in part.areas {
                let next = all.areas.len();
                let at = *places.entry(name.clone()).or_insert(next);
                if at == next {
                    all.areas.push((name, AreaCount::default()));
                }
                if let Some((_, all)) = all.areas.get_mut(at) {
                    all.commits += area.commits;
                    all.lines.add(area.lines);
                }
                of.push(at);
            }
            for (file, area) in part.files {
                let new = met.get_mut(file as usize).filter(|met| !**met);
                let area = of.get(area as usize).and_then(|&at| all.areas.get_mut(at));
                if let (Some(met), Some((_, area))) = (new, area) {
                    *met = true;
                    area.files += 1;
                }
            }
            all.lines.add(part.lines);
            all.off += part.off;
            all.uncounted += part.uncounted;
            all.breaking += part.breaking;
            all.pulls.extend(part.pulls);
        }
        all.people = people
            .into_iter()
            .enumerate()
            .filter(|(_, (commits, _))| *commits > 0)
            .map(|(id, (commits, lines))| (id as u32, commits, lines))
            .collect();
        all
    }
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
        let r = Releasing::of(input, None).with_bases_of(channel);
        ReleaseReport::read(&r, base, tag)
    }

    fn read(r: &Releasing<'_, '_>, base: Option<&str>, tag: &str) -> Option<ReleaseReport> {
        let (input, index) = (r.input, r.input.index);
        let tag = r.named(tag)?;
        let ranged = r.ranged(tag, r.asked_base(base)?)?;
        let Plan { base, by, diverged } = ranged.plan;
        let cx = input.context("all");
        let range = r.commits(&ranged.commits);
        let kept: Vec<(usize, &CommitMeta)> = range
            .iter()
            .filter(|(_, c)| !c.is_merge())
            .copied()
            .collect();
        let merges = (range.len() - kept.len()) as u32;
        let made: Vec<&CommitMeta> = kept.iter().map(|(_, c)| *c).collect();
        let made = said(index, &made);
        let lasts = Lasts::of(index, input.mainline, input.anchor);
        let offset = report_offset(index, Mainline::of(input.mainline));
        let clock = i64::from(offset.unwrap_or(0)) * 60;
        let size = (kept.len() / (rayon::current_num_threads() * 4)).max(SAID);
        let ((notes, notes_lines, notes_left), parts) = rayon::join(
            || notes_said(index, &made, input.commit_link),
            || {
                kept.par_chunks(size)
                    .zip(made.par_chunks(size))
                    .enumerate()
                    .map_init(
                        || PartScratch::new(index),
                        |s, (n, (commits, made))| Part::read(input, clock, n, commits, made, s),
                    )
                    .collect::<Vec<Part<'_>>>()
            },
        );
        let part = Part::joined(input, parts);
        let lines_note = input
            .lines_counted
            .then(|| lines_note(part.uncounted, part.off))
            .flatten();
        let counted = input.lines_counted && lines_note.is_none();

        let mut people: Vec<ReleasePerson> = Vec::new();
        let mut bots: Vec<PersonCommits> = Vec::new();
        for (id, commits, lines) in part.people {
            let id = AuthorId(id);
            let person = cx.person(index, id);
            if index.authors.is_bot(id) {
                bots.push(PersonCommits { person, commits });
                continue;
            }
            let (lines_added, lines_removed) = lines.known(counted);
            people.push(ReleasePerson {
                person,
                commits,
                lines_added,
                lines_removed,
                first_time: ranged.is_new(id),
                state: lasts.presence(id),
                last_commit: lasts.last(id),
            });
        }
        people.sort_by(|x, y| {
            y.commits
                .cmp(&x.commits)
                .then_with(|| x.person.name.cmp(&y.person.name))
                .then(x.person.id.cmp(&y.person.id))
        });
        bots.sort_by(|x, y| {
            y.commits
                .cmp(&x.commits)
                .then_with(|| x.person.name.cmp(&y.person.name))
                .then(x.person.id.cmp(&y.person.id))
        });
        let files = part.areas.iter().map(|(_, area)| area.files).sum();
        let mut areas: Vec<ReleaseArea> = part
            .areas
            .into_iter()
            .map(|(folder, area)| {
                let (lines_added, lines_removed) = area.lines.known(counted);
                ReleaseArea {
                    folder: folder.into_owned(),
                    commits: area.commits,
                    files: area.files,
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
        let scopes_total = part.scopes.len() as u32;
        let scoped_commits = part.scopes.values().sum();
        let mut scopes: Vec<ScopeCount> = part
            .scopes
            .into_iter()
            .map(|(scope, commits)| ScopeCount {
                scope: scope.into_owned(),
                commits,
            })
            .collect();
        scopes.sort_by(|x, y| {
            y.commits
                .cmp(&x.commits)
                .then_with(|| x.scope.cmp(&y.scope))
        });
        scopes.truncate(SCOPES_LISTED);
        let thanks = thanks_of(&people);
        let notes = thanked(notes, &thanks);
        let (lines_added, lines_removed) = part.lines.known(counted);
        let mut times: Vec<i64> = made.iter().map(|s| s.c.time).collect();
        if !times.is_sorted() {
            times.sort_unstable();
        }
        let waits = [(tag.time, times.as_slice())];
        let mut days: BTreeMap<i64, Kinds> = BTreeMap::new();
        for (day, kinds) in &part.days {
            let of = days.entry(*day).or_default();
            of.iter_mut().zip(kinds).for_each(|(n, more)| *n += more);
        }
        let build_up: Vec<BuildDay> = days
            .iter()
            .map(|(&day, kinds)| BuildDay {
                day,
                kinds: kind_counts(kinds),
            })
            .collect();
        let commits = made.len() as u32;
        Some(ReleaseReport {
            tag: tag.name.to_string(),
            base: base.map(|b| b.name.to_string()),
            tag_time: tag.time,
            base_time: base.map(|b| b.time),
            range: by,
            diverged,
            commits,
            merges,
            people,
            bots,
            areas,
            reverts: part
                .kinds
                .get(CommitKind::Revert as usize)
                .copied()
                .unwrap_or(0),
            kinds: kind_counts(&part.kinds),
            classified: part.classified,
            scopes,
            scopes_total,
            scoped_commits,
            files,
            lines_added,
            lines_removed,
            lines_note,
            thanks,
            notes_by: grouped_by(&made),
            why_empty: why_empty(tag, base, by, commits),
            notes,
            notes_lines,
            notes_left,
            days_since_base: base.and_then(|b| u32::try_from((tag.time - b.time) / DAY).ok()),
            wait_median_days: wait_at(&waits, 0.5).map(in_days),
            wait_p90_days: wait_at(&waits, 0.9).map(in_days),
            breaking: part.breaking,
            pulls: part.pulls,
            build_up,
            lists: Lists::new(),
        })
    }
}

reads_rows! {
    ReleasePerson: [], [];
    ReleaseArea: [folder], [];
}

cuts_lists!(ReleaseReport: people, areas);

fn asked_of<'i, 'a>(input: &'i Input<'a>, held: &'i impl Held, asked: &Asked) -> Releasing<'i, 'a> {
    let channel = asked.get("channel").and_then(|w| BaseChannel::of_word(w));
    Releasing::of(input, held.store()).with_bases_of(channel.unwrap_or_default())
}

/// The Release Section a Report is asked for, its default base from the `channel` asked (stable by default): None when no tag is asked or there is no such Release range.
pub fn answer(input: &Input<'_>, held: &impl Held, asked: &Asked) -> Option<ReleaseReport> {
    let tag = asked.get("tag")?;
    let base = asked.get("base").map(String::as_str);
    ReleaseReport::read(&asked_of(input, held, asked), base, tag)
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
        let r = Releasing::of(input, None).with_bases_of(channel);
        ReleaseCommits::read(&r, base, tag, None)
    }

    fn read(
        r: &Releasing<'_, '_>,
        base: Option<&str>,
        tag: &str,
        cutter: Option<&Cutter<'_>>,
    ) -> Option<ReleaseCommits> {
        let (input, index) = (r.input, r.input.index);
        let tag = r.named(tag)?;
        let ranged = r.ranged(tag, r.asked_base(base)?)?;
        let cx = input.context("all");
        let on = Mainline::of(input.mainline);
        let row = |&at: &usize| {
            let c = index.commits.get(at).filter(|c| !c.is_merge())?;
            Some(CommitRow {
                index,
                c,
                mainline: on.holds(at),
                lines: input.lines_counted,
            })
        };
        let mut rows: Vec<CommitRow<'_>> = ranged.commits.iter().filter_map(row).collect();
        rows.sort_by(|x, y| y.c.time.cmp(&x.c.time).then(y.c.id.cmp(&x.c.id)));
        let merges = (ranged.commits.len() - rows.len()) as u32;
        let mut met = vec![false; index.authors.len()];
        let mut people: Vec<PersonRef> = Vec::new();
        for id in rows.iter().filter_map(|row| index.author_of(row.c)) {
            if let Some(met) = met.get_mut(id.idx()).filter(|met| !**met) {
                *met = true;
                people.push(cx.person(index, id));
            }
        }
        let mut lists = Lists::new();
        let commits = shown(cutter, "commits", &rows, &mut lists)
            .into_iter()
            .filter_map(|n| rows.get(n).map(CommitRow::row))
            .collect();
        Some(ReleaseCommits {
            tag: tag.name.to_string(),
            base: ranged.plan.base.map(|b| b.name.to_string()),
            range: ranged.plan.by,
            merges,
            link: input.commit_link.map(str::to_string),
            lines: input.lines_counted,
            kinds: CommitKind::EVERY
                .iter()
                .map(|k| k.label().to_string())
                .collect(),
            people,
            commits,
            lists,
        })
    }
}

struct CommitRow<'r> {
    index: &'r Index,
    c: &'r CommitMeta,
    mainline: bool,
    lines: bool,
}

impl CommitRow<'_> {
    fn row(&self) -> ReleaseCommit {
        let (index, c) = (self.index, self.c);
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
            person: index.author_of(c).map_or(NOBODY, |id| id.0),
            subject: index.subject_of(c).to_string(),
            kind: CommitKind::EVERY
                .iter()
                .position(|k| *k == c.kind)
                .unwrap_or(0) as u8,
            scope: commitscape_core::scope_of(index.subject_of(c)),
            mainline: self.mainline,
            files: changes.len() as u32,
            added: (self.lines && counted).then_some(added),
            removed: (self.lines && counted).then_some(removed),
        }
    }
}

impl Row for CommitRow<'_> {
    fn json(&self) -> serde_json::Value {
        serde_json::to_value(self.row()).unwrap_or_default()
    }
}

/// The commits of the release `asked` names (`tag`, and `base` and `channel` as for `/api/release`), cut to the page a cutter shows.
pub fn commits_answer(
    input: &Input<'_>,
    held: &impl Held,
    asked: &Asked,
    cutter: Option<&Cutter<'_>>,
) -> Option<ReleaseCommits> {
    let tag = asked.get("tag")?;
    let base = asked.get("base").map(String::as_str);
    ReleaseCommits::read(&asked_of(input, held, asked), base, tag, cutter)
}

/// The Release params a Shared Report holds, each with its default base: HEAD's Unreleased work, the newest 20 tags the Releases list shows by default (stable tags of the main family), and the newest 10 others.
pub fn written(input: &Input<'_>) -> Vec<Asked> {
    let r = Releasing::of(input, None);
    let based = |tags: Vec<&Tag>, most: usize| -> Vec<Asked> {
        tags.chunks(PLANNED)
            .flat_map(|some| {
                let asked: Vec<&Tag> = some.iter().filter_map(|t| r.named(&t.name)).collect();
                let plans = r.plans(&asked);
                asked.into_iter().zip(plans).filter_map(|(tag, plan)| {
                    Some(Asked::from([
                        ("base".to_string(), plan.ok()?.base?.name.to_string()),
                        ("tag".to_string(), tag.name.to_string()),
                    ]))
                })
            })
            .take(most)
            .collect()
    };
    let (listed, others): (Vec<&Tag>, Vec<&Tag>) =
        r.newest().into_iter().partition(|t| r.listed(t));
    let mut out = based(r.tags.head.iter().collect(), 1);
    out.extend(based(listed, WRITTEN));
    out.extend(based(others, WRITTEN_OTHERS));
    out
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use std::borrow::Cow;
    use std::collections::HashMap;

    use commitscape_core::{Index, LineDelta, ParentTable};
    use commitscape_index::source::RawChangeKind::{Added, Modified};
    use commitscape_index::{index_from_scratch, mainline, parent_table, Mainline, ScriptedRepo};
    use commitscape_metrics::Options;

    use super::super::Fresh;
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
            arrival: (&r.line.arrival).into(),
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
    fn the_newest_listed_release_is_the_lists_first_stable_row_of_the_main_family() {
        let r = repo();
        let input = input(&r, false, None);
        let list = Releases::of(&input, &Fresh);
        let first = list
            .tags
            .iter()
            .find(|t| t.channel == Some(Channel::Stable) && t.family == list.main_family);
        let newest = newest_listed(&input, &Fresh);
        assert!(first.is_some());
        assert_eq!(
            newest,
            first.map(|t| (t.name.clone(), t.base.clone()))
        );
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
        assert_eq!(answer(&i, &Fresh, &Asked::new()), None);
        let rows = Releases::of(&i, &Fresh).tags;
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
        let rows = Releases::of(&i, &Fresh).tags;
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
        let releases = Releases::of(&i, &Fresh);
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
        let rows = Releases::of(&i, &Fresh).tags;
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
        let releases = Releases::of(&i, &Fresh);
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
        let rows = Releases::of(&input(&r, true, None), &Fresh).tags;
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
        let none = Releases::of(&input(&r, false, None), &Fresh).tags;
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
            answer(&i, &Fresh, &asked).and_then(|x| x.base).as_deref(),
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
        let s = Releases::of(&i, &Fresh).summary;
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
        let Some(wait) = Releases::of(&i, &Fresh).summary.wait else {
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
            let found = Released::of(&i, &Fresh, &hex(subject));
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
        let Some(days) = Released::of(&i, &Fresh, &hex("docs: a readme"))
            .and_then(|f| f.stable)
            .and_then(|h| h.days)
        else {
            panic!("held by v1.1.0");
        };
        assert_eq!(days, 3.0);
        assert_eq!(Released::of(&i, &Fresh, "0000000"), None);
        assert_eq!(Released::of(&i, &Fresh, "zz"), None);
        let asked = Asked::from([("sha".to_string(), hex("feat: start"))]);
        assert!(released_answer(&i, &Fresh, &asked).is_some());
        assert_eq!(released_answer(&i, &Fresh, &Asked::new()), None);
        let written = released_written(&i);
        assert!(!written.is_empty());
        assert!(written.iter().all(|(a, r)| a.get("sha") == Some(&r.commit)));
        let mut old = repo();
        old.parents = ParentTable::default();
        let i = input(&old, false, None);
        let Some(off) = Released::of(&i, &Fresh, &hex("fix: on a branch")) else {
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
