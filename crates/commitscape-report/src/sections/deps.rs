use std::collections::{BTreeMap, BTreeSet, HashMap};

use std::cmp::Ordering;

use commitscape_core::{
    compare_versions, is_bot_name, is_prerelease, version_core, Month, AUTOMATION,
};
use serde::{Deserialize, Serialize};

pub const PATH: &str = "/api/deps";

pub const KEY: &str = "/api/deps?";

pub const YEAR: i64 = 365 * 86_400;

pub const MAINTAINER_DAYS: i64 = 90;

pub const MAINTAINER_COMMITS: usize = 3;

const BUS_FACTOR_LINE: f64 = 0.8;

const DAY: i64 = 86_400;

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum DepsGitHub {
    Read,
    NotAsked,
    Failed,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum DepStatus {
    Retired,
    Abandoned,
    OnePerson,
    Quiet,
    Healthy,
    Unknown,
}

impl DepStatus {
    pub const EVERY: [DepStatus; 6] = [
        DepStatus::Retired,
        DepStatus::Abandoned,
        DepStatus::OnePerson,
        DepStatus::Quiet,
        DepStatus::Healthy,
        DepStatus::Unknown,
    ];

    /// Whether the status needs a look: retired, abandoned or one person.
    pub fn flagged(self) -> bool {
        matches!(
            self,
            DepStatus::Retired | DepStatus::Abandoned | DepStatus::OnePerson
        )
    }

    /// The status as the Report writes it, such as `one_person`.
    pub fn word(self) -> &'static str {
        match self {
            DepStatus::Retired => "retired",
            DepStatus::Abandoned => "abandoned",
            DepStatus::OnePerson => "one_person",
            DepStatus::Quiet => "quiet",
            DepStatus::Healthy => "healthy",
            DepStatus::Unknown => "unknown",
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum DepPriority {
    Act,
    Plan,
    Watch,
    Fine,
    Unknown,
}

impl DepPriority {
    pub const EVERY: [DepPriority; 5] = [
        DepPriority::Act,
        DepPriority::Plan,
        DepPriority::Watch,
        DepPriority::Fine,
        DepPriority::Unknown,
    ];

    /// The priority as the Report writes it, such as `act`.
    pub fn word(self) -> &'static str {
        match self {
            DepPriority::Act => "act",
            DepPriority::Plan => "plan",
            DepPriority::Watch => "watch",
            DepPriority::Fine => "fine",
            DepPriority::Unknown => "unknown",
        }
    }

    /// Whether the CLI and the Action flag it: act or plan.
    pub fn flagged(self) -> bool {
        matches!(self, DepPriority::Act | DepPriority::Plan)
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum DepReason {
    Vulnerable,
    Deprecated,
    Archived,
    Abandoned,
    MajorsBehind,
    MajorBehind,
    OnePerson,
    Quiet,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum BehindLevel {
    Major,
    Minor,
    Patch,
    Current,
    Ahead,
    Unknown,
}

impl BehindLevel {
    pub const EVERY: [BehindLevel; 6] = [
        BehindLevel::Major,
        BehindLevel::Minor,
        BehindLevel::Patch,
        BehindLevel::Current,
        BehindLevel::Ahead,
        BehindLevel::Unknown,
    ];

    /// The level as the Report writes it, such as `major`.
    pub fn word(self) -> &'static str {
        match self {
            BehindLevel::Major => "major",
            BehindLevel::Minor => "minor",
            BehindLevel::Patch => "patch",
            BehindLevel::Current => "current",
            BehindLevel::Ahead => "ahead",
            BehindLevel::Unknown => "unknown",
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum Severity {
    Critical,
    High,
    Medium,
    Low,
    Unknown,
}

impl Severity {
    pub const EVERY: [Severity; 5] = [
        Severity::Critical,
        Severity::High,
        Severity::Medium,
        Severity::Low,
        Severity::Unknown,
    ];

    /// The severity a word names: `critical`, `high`, `medium` (or `moderate`) or `low`; unknown for any other.
    pub fn of_word(word: Option<&str>) -> Severity {
        match word.map(str::to_ascii_lowercase).as_deref() {
            Some("critical") => Severity::Critical,
            Some("high") => Severity::High,
            Some("medium" | "moderate") => Severity::Medium,
            Some("low") => Severity::Low,
            _ => Severity::Unknown,
        }
    }

    /// The severity as the Report writes it, such as `high`.
    pub fn word(self) -> &'static str {
        match self {
            Severity::Critical => "critical",
            Severity::High => "high",
            Severity::Medium => "medium",
            Severity::Low => "low",
            Severity::Unknown => "unknown",
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Dependencies {
    pub read_at: i64,
    pub github: DepsGitHub,
    pub osv: DepsGitHub,
    pub manifests: Vec<String>,
    pub summary: DepsSummary,
    pub history: DepsHistory,
    pub packages: Vec<Dependency>,
    pub lists: crate::lists::Lists,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Dependency {
    pub ecosystem: String,
    pub name: String,
    pub wanted: String,
    pub resolved: Option<String>,
    pub used_at: Option<i64>,
    pub dev: bool,
    pub manifests: Vec<String>,
    pub latest: Option<String>,
    pub latest_at: Option<i64>,
    pub behind: Behind,
    pub licence: Option<String>,
    pub downloads: Option<u64>,
    pub downloads_days: Option<u32>,
    pub deprecated: bool,
    pub deprecation: Option<String>,
    pub pinned: Option<bool>,
    pub vulns: Vec<Vuln>,
    pub repo: Option<String>,
    pub archived: Option<bool>,
    pub last_commit: Option<i64>,
    pub maintainers: Option<u32>,
    pub bus_factor: Option<u32>,
    pub sampled: bool,
    pub status: DepStatus,
    pub priority: DepPriority,
    pub reasons: Vec<DepReason>,
    pub git: Option<DepGit>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Behind {
    pub level: BehindLevel,
    pub exact: bool,
    pub majors: u32,
    pub minors: u32,
    pub patches: u32,
    pub releases: Option<u32>,
    pub days: Option<i64>,
}

impl Behind {
    fn unknown() -> Behind {
        Behind {
            level: BehindLevel::Unknown,
            exact: false,
            majors: 0,
            minors: 0,
            patches: 0,
            releases: None,
            days: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Vuln {
    pub id: String,
    pub aliases: Vec<String>,
    pub summary: Option<String>,
    pub severity: Severity,
    pub score: Option<f64>,
    pub fixed: Option<String>,
    pub published: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct DepGit {
    pub added_at: Option<i64>,
    pub added_by: Option<String>,
    pub bumps: u32,
    pub bot_bumps: u32,
    pub last_bump_at: Option<i64>,
    pub last_bump_by: Option<String>,
    pub last_bump_bot: bool,
    pub bumpers: Vec<Bumper>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Bumper {
    pub name: String,
    pub bumps: u32,
    pub bot: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct DepCount {
    pub key: String,
    pub count: u32,
}

#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct DepTally {
    pub key: String,
    pub ecosystem: Option<String>,
    pub total: u32,
    pub runtime: u32,
    pub dev: u32,
    pub act: u32,
    pub plan: u32,
    pub watch: u32,
    pub fine: u32,
    pub unknown: u32,
    pub vulnerable: u32,
    pub major_behind: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct AgeBucket {
    pub key: String,
    pub from_days: i64,
    pub to_days: Option<i64>,
    pub count: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct DepsSummary {
    pub total: u32,
    pub runtime: u32,
    pub dev: u32,
    pub unanswered: u32,
    pub by_priority: Vec<DepCount>,
    pub by_status: Vec<DepCount>,
    pub by_behind: Vec<DepCount>,
    pub by_ecosystem: Vec<DepTally>,
    pub by_manifest: Vec<DepTally>,
    pub licences: Vec<DepCount>,
    pub vulnerable: u32,
    pub advisories: u32,
    pub by_severity: Vec<DepCount>,
    pub fixable: u32,
    pub days_behind: i64,
    pub ages: Vec<AgeBucket>,
    pub actions: u32,
    pub actions_pinned: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct DepsHistory {
    pub read: bool,
    pub why: Option<String>,
    pub commits: u32,
    pub first_at: Option<i64>,
    pub added: u32,
    pub removed: u32,
    pub bumps: u32,
    pub bot_bumps: u32,
    pub bot_share: Option<f64>,
    pub bumps_year: u32,
    pub bot_bumps_year: u32,
    pub quarters: Vec<DepQuarter>,
    pub months: Vec<DepMonth>,
    pub bumpers: Vec<Bumper>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct DepQuarter {
    pub quarter: String,
    pub start: i64,
    pub added: u32,
    pub removed: u32,
    pub bumps: u32,
    pub bot_bumps: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct DepMonth {
    pub month: String,
    pub start: i64,
    pub bumps: u32,
    pub bot_bumps: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Declaration {
    pub ecosystem: String,
    pub name: String,
    pub wanted: String,
    pub dev: bool,
    pub manifest: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Registered {
    pub latest: Option<String>,
    pub latest_at: Option<i64>,
    pub deprecated: bool,
    pub deprecation: Option<String>,
    pub licence: Option<String>,
    pub downloads: Option<u64>,
    pub downloads_days: Option<u32>,
    pub versions: Vec<(String, Option<i64>)>,
    pub repo: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct History {
    pub archived: bool,
    pub latest_release: Option<i64>,
    pub latest_tag: Option<String>,
    pub commits: Vec<(i64, Option<String>)>,
    pub sampled: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ManifestChange {
    pub at: i64,
    pub author: String,
    pub bot: bool,
    pub added: Vec<Named>,
    pub removed: Vec<Named>,
    pub bumped: Vec<Named>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Facts {
    pub resolved: BTreeMap<Named, String>,
    pub registry: BTreeMap<Named, Registered>,
    pub unanswered: BTreeSet<Named>,
    pub github: DepsGitHub,
    pub repos: BTreeMap<String, History>,
    pub unread: BTreeSet<String>,
    pub osv: DepsGitHub,
    pub vulns: BTreeMap<Named, Vec<Vuln>>,
    pub changes: Result<Vec<ManifestChange>, String>,
    pub before: BTreeMap<Named, Dependency>,
}

impl Default for Facts {
    fn default() -> Facts {
        Facts {
            resolved: BTreeMap::new(),
            registry: BTreeMap::new(),
            unanswered: BTreeSet::new(),
            github: DepsGitHub::NotAsked,
            repos: BTreeMap::new(),
            unread: BTreeSet::new(),
            osv: DepsGitHub::NotAsked,
            vulns: BTreeMap::new(),
            changes: Err("the history was not read".to_string()),
            before: BTreeMap::new(),
        }
    }
}

impl Dependency {
    /// What the registry had said of it, for a gather in which the registry gives no answer; None when it had said nothing.
    pub fn registered(&self) -> Option<Registered> {
        let answered = self.latest.is_some() && self.ecosystem != "actions";
        answered.then(|| Registered {
            latest: self.latest.clone(),
            latest_at: self.latest_at,
            deprecated: self.deprecated,
            deprecation: self.deprecation.clone(),
            licence: self.licence.clone(),
            downloads: self.downloads,
            downloads_days: self.downloads_days,
            versions: Vec::new(),
            repo: self.repo.clone(),
        })
    }

    /// Takes from what an earlier gather said of it what this one got no answer about: how far behind it is when it uses the same version and the newest is the same, its repository's year when GitHub did not give it (`unread`), and its advisories when OSV did not answer (`unchecked`).
    fn remember(&mut self, old: &Dependency, unread: bool, unchecked: bool) {
        let same = old.resolved == self.resolved && old.wanted == self.wanted;
        if same && old.latest == self.latest && self.behind.releases.is_none() {
            self.behind = old.behind.clone();
            self.used_at = old.used_at;
        }
        if same && unchecked {
            self.vulns.clone_from(&old.vulns);
        }
        if unread {
            self.archived = old.archived;
            self.last_commit = old.last_commit;
            self.maintainers = old.maintainers;
            self.bus_factor = old.bus_factor;
            self.sampled = old.sampled;
            if self.status != DepStatus::Retired {
                self.status = old.status;
            }
        }
    }
}

pub type Named = (String, String);

/// The Bus Factor of commit counts: the fewest people who together made more than 80% of them; 0 with none.
pub fn bus_factor(counts: &[usize]) -> u32 {
    let mut sorted = counts.to_vec();
    sorted.sort_unstable_by(|a, b| b.cmp(a));
    let total: usize = sorted.iter().sum();
    let mut held = 0usize;
    for (i, n) in sorted.iter().enumerate() {
        held += n;
        if held as f64 > BUS_FACTOR_LINE * total as f64 {
            return u32::try_from(i + 1).unwrap_or(u32::MAX);
        }
    }
    u32::try_from(sorted.len()).unwrap_or(u32::MAX)
}

/// Whether a commit's person, a GitHub login or an email, is a bot or release automation, such as `dependabot[bot]`, `facebook-github-bot` or `awstools@amazon.com`.
pub fn is_bot(who: &str) -> bool {
    let who = who.trim().to_ascii_lowercase();
    let local = who.split_once('@').map_or(who.as_str(), |(local, _)| local);
    is_bot_name(&who)
        || is_bot_name(local)
        || AUTOMATION.contains(&who.as_str())
        || local.contains("[bot]")
}

struct People {
    last_commit: Option<i64>,
    maintainers: u32,
    bus_factor: u32,
}

fn people_of(history: &History, anchor: i64) -> People {
    let mut all: HashMap<&str, usize> = HashMap::new();
    let mut recent: HashMap<&str, usize> = HashMap::new();
    let since = anchor - MAINTAINER_DAYS * DAY;
    for (at, who) in &history.commits {
        let Some(who) = who.as_deref().filter(|w| !is_bot(w)) else {
            continue;
        };
        *all.entry(who).or_default() += 1;
        if *at >= since {
            *recent.entry(who).or_default() += 1;
        }
    }
    let counts: Vec<usize> = all.into_values().collect();
    People {
        last_commit: history
            .commits
            .iter()
            .filter(|(_, who)| !who.as_deref().is_some_and(is_bot))
            .map(|(at, _)| *at)
            .max(),
        maintainers: u32::try_from(
            recent
                .values()
                .filter(|n| **n >= MAINTAINER_COMMITS)
                .count(),
        )
        .unwrap_or(u32::MAX),
        bus_factor: bus_factor(&counts),
    }
}

/// A dependency's status, the first that fits: retired (deprecated or archived), abandoned (no commit and no release in 365 days), one person (Bus Factor 1), quiet (no Maintainer), healthy; unknown when its repository was not read and the registry shows a recent release, or nothing is known.
pub fn status_of(
    registered: Option<&Registered>,
    history: Option<&History>,
    anchor: i64,
) -> DepStatus {
    let deprecated = registered.is_some_and(|r| r.deprecated);
    if deprecated || history.is_some_and(|h| h.archived) {
        return DepStatus::Retired;
    }
    let year_ago = anchor - YEAR;
    let released = [
        registered.and_then(|r| r.latest_at),
        history.and_then(|h| h.latest_release),
    ];
    let released_lately = released.iter().flatten().any(|at| *at >= year_ago);
    let known = history.is_some() || released.iter().any(Option::is_some);
    let Some(history) = history else {
        return if known && !released_lately {
            DepStatus::Abandoned
        } else {
            DepStatus::Unknown
        };
    };
    let people = people_of(history, anchor);
    let committed_lately = people.last_commit.is_some_and(|at| at >= year_ago);
    if !committed_lately && !released_lately {
        DepStatus::Abandoned
    } else if people.bus_factor == 1 {
        DepStatus::OnePerson
    } else if people.maintainers == 0 {
        DepStatus::Quiet
    } else {
        DepStatus::Healthy
    }
}

const RANGE_MARKS: [char; 9] = ['^', '~', '<', '>', '*', '|', ',', ' ', '!'];

/// The version a dependency uses: the resolved one, else the wanted one when it names one version rather than a range.
pub fn used_version<'a>(
    ecosystem: &str,
    wanted: &'a str,
    resolved: Option<&'a str>,
) -> Option<&'a str> {
    resolved.or_else(|| exact_version(ecosystem, wanted))
}

fn exact_version<'a>(ecosystem: &str, wanted: &'a str) -> Option<&'a str> {
    let pinned = wanted.trim().starts_with('=');
    let bare = wanted.trim().trim_start_matches('=');
    let exact = !bare.is_empty()
        && bare
            .trim_start_matches(['v', 'V'])
            .starts_with(|c: char| c.is_ascii_digit())
        && !bare.contains(RANGE_MARKS)
        && !bare.contains(".x")
        && (pinned || ecosystem != "cargo")
        && !is_commit(bare)
        && (!matches!(ecosystem, "npm" | "actions") || bare.split('.').count() >= 3);
    exact.then_some(bare)
}

fn breaking(core: &[u64]) -> (u64, u64, u64) {
    let at = |i: usize| core.get(i).copied().unwrap_or(0);
    (at(0), at(1), at(2))
}

fn distance(used: &[u64], latest: &[u64]) -> (u32, u32, u32) {
    let (u, l) = (breaking(used), breaking(latest));
    let gap = |a: u64, b: u64| u32::try_from(b.saturating_sub(a)).unwrap_or(u32::MAX);
    if u.0 == 0 && l.0 == 0 {
        let majors = gap(u.1, l.1);
        let minors = if majors == 0 { gap(u.2, l.2) } else { 0 };
        return (majors, minors, 0);
    }
    let majors = gap(u.0, l.0);
    let minors = if majors == 0 { gap(u.1, l.1) } else { 0 };
    let patches = if majors == 0 && minors == 0 {
        gap(u.2, l.2)
    } else {
        0
    };
    (majors, minors, patches)
}

fn same_version(a: &str, b: &str) -> bool {
    a.trim_start_matches(['v', 'V']) == b.trim_start_matches(['v', 'V'])
}

/// How far the version in use is behind the latest stable one: by major, minor and patch (a leading 0 counts the next number as the major), how many stable releases came between, and how many days the latest came after it. From the resolved version, else an exact wanted one; a range only says whether it allows the latest major. A pre-release ahead of the latest is ahead, not behind.
pub fn behind_of(
    ecosystem: &str,
    wanted: &str,
    resolved: Option<&str>,
    latest: Option<&str>,
    latest_at: Option<i64>,
    versions: &[(String, Option<i64>)],
) -> (Behind, Option<i64>) {
    let Some(latest) = latest else {
        return (Behind::unknown(), None);
    };
    let latest_core = version_core(latest);
    let used = resolved.or_else(|| exact_version(ecosystem, wanted));
    let Some(used) = used else {
        let wanted = wanted.trim();
        let open = (wanted.starts_with('>') && !wanted.contains('<') && !wanted.contains(','))
            || wanted == "*"
            || wanted.eq_ignore_ascii_case("latest");
        let numbers = commitscape_core::version_parts(wanted);
        if numbers.is_empty() || open || is_commit(wanted) {
            let level = if open {
                BehindLevel::Current
            } else {
                BehindLevel::Unknown
            };
            return (
                Behind {
                    level,
                    ..Behind::unknown()
                },
                None,
            );
        }
        let (majors, _, _) = distance(&numbers, &latest_core);
        let level = if majors > 0 {
            BehindLevel::Major
        } else {
            BehindLevel::Current
        };
        return (
            Behind {
                level,
                majors,
                ..Behind::unknown()
            },
            None,
        );
    };
    let used_at = versions
        .iter()
        .find(|(v, _)| same_version(v, used))
        .and_then(|(_, at)| *at);
    let order = compare_versions(used, latest);
    if order != Ordering::Less {
        let level = if order == Ordering::Greater {
            BehindLevel::Ahead
        } else {
            BehindLevel::Current
        };
        return (
            Behind {
                level,
                exact: true,
                releases: Some(0),
                days: Some(0),
                ..Behind::unknown()
            },
            used_at,
        );
    }
    let (majors, minors, patches) = distance(&version_core(used), &latest_core);
    let level = if majors > 0 {
        BehindLevel::Major
    } else if minors > 0 {
        BehindLevel::Minor
    } else {
        BehindLevel::Patch
    };
    let releases = (!versions.is_empty()).then(|| {
        let between = versions
            .iter()
            .filter(|(v, _)| !is_prerelease(v))
            .filter(|(v, _)| compare_versions(v, used) == Ordering::Greater)
            .filter(|(v, _)| compare_versions(v, latest) != Ordering::Greater)
            .count();
        u32::try_from(between).unwrap_or(u32::MAX)
    });
    let days = match (used_at, latest_at) {
        (Some(from), Some(to)) => Some(((to - from) / DAY).max(0)),
        _ => None,
    };
    (
        Behind {
            level,
            exact: true,
            majors,
            minors,
            patches,
            releases,
            days,
        },
        used_at,
    )
}

/// A dependency's priority and every reason for it: act for a known vulnerability, or deprecated or archived at run time; plan for deprecated or archived in development only, abandoned at run time, or two or more majors behind at run time; watch for one person, quiet, abandoned in development, or behind by a major; else fine, or unknown when neither its upstream nor its versions are known.
pub fn priority_of(dep: &Dependency) -> (DepPriority, Vec<DepReason>) {
    let run = !dep.dev;
    let at_run = |run_time: DepPriority, dev: DepPriority| if run { run_time } else { dev };
    let mut found: Vec<(DepPriority, DepReason)> = Vec::new();
    if !dep.vulns.is_empty() {
        found.push((DepPriority::Act, DepReason::Vulnerable));
    }
    if dep.deprecated {
        found.push((
            at_run(DepPriority::Act, DepPriority::Plan),
            DepReason::Deprecated,
        ));
    }
    if dep.archived == Some(true) {
        found.push((
            at_run(DepPriority::Act, DepPriority::Plan),
            DepReason::Archived,
        ));
    }
    if dep.status == DepStatus::Abandoned {
        found.push((
            at_run(DepPriority::Plan, DepPriority::Watch),
            DepReason::Abandoned,
        ));
    }
    if dep.behind.majors >= 2 {
        found.push((
            at_run(DepPriority::Plan, DepPriority::Watch),
            DepReason::MajorsBehind,
        ));
    } else if dep.behind.majors == 1 {
        found.push((DepPriority::Watch, DepReason::MajorBehind));
    }
    if dep.status == DepStatus::OnePerson {
        found.push((DepPriority::Watch, DepReason::OnePerson));
    }
    if dep.status == DepStatus::Quiet {
        found.push((DepPriority::Watch, DepReason::Quiet));
    }
    let priority = found.iter().map(|(p, _)| *p).min().unwrap_or(
        if dep.status == DepStatus::Unknown && dep.behind.level == BehindLevel::Unknown {
            DepPriority::Unknown
        } else {
            DepPriority::Fine
        },
    );
    (priority, found.into_iter().map(|(_, r)| r).collect())
}

fn count(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

fn counted<'a>(keys: impl Iterator<Item = &'a str>, order: &[&str]) -> Vec<DepCount> {
    let mut counts: BTreeMap<&str, u32> = BTreeMap::new();
    for key in keys {
        *counts.entry(key).or_default() += 1;
    }
    order
        .iter()
        .map(|key| DepCount {
            key: key.to_string(),
            count: counts.get(key).copied().unwrap_or(0),
        })
        .collect()
}

const AGES: [(&str, i64, Option<i64>); 6] = [
    ("under_30_days", 1, Some(30)),
    ("30_to_90_days", 30, Some(90)),
    ("90_to_180_days", 90, Some(180)),
    ("180_days_to_1_year", 180, Some(365)),
    ("1_to_2_years", 365, Some(730)),
    ("over_2_years", 730, None),
];

fn tally(key: String, ecosystem: Option<String>, deps: &[&Dependency]) -> DepTally {
    let with = |p: DepPriority| count(deps.iter().filter(|d| d.priority == p).count());
    DepTally {
        key,
        ecosystem,
        total: count(deps.len()),
        runtime: count(deps.iter().filter(|d| !d.dev).count()),
        dev: count(deps.iter().filter(|d| d.dev).count()),
        act: with(DepPriority::Act),
        plan: with(DepPriority::Plan),
        watch: with(DepPriority::Watch),
        fine: with(DepPriority::Fine),
        unknown: with(DepPriority::Unknown),
        vulnerable: count(deps.iter().filter(|d| !d.vulns.is_empty()).count()),
        major_behind: count(
            deps.iter()
                .filter(|d| d.behind.level == BehindLevel::Major)
                .count(),
        ),
    }
}

fn tallies(groups: BTreeMap<String, Vec<&Dependency>>) -> Vec<DepTally> {
    let mut out: Vec<DepTally> = groups
        .into_iter()
        .map(|(key, deps)| {
            let ecosystem = deps.first().map(|d| d.ecosystem.clone());
            tally(key, ecosystem, &deps)
        })
        .collect();
    out.sort_by(|a, b| b.total.cmp(&a.total).then_with(|| a.key.cmp(&b.key)));
    out
}

/// The dependencies in numbers: by priority, status, how far behind, ecosystem and manifest; the licences in use; the advisories by severity and how many have a fix; the days the versions in use are behind in all and by age; and how many GitHub Actions are pinned to a commit. `unanswered` is how many of them their registry or GitHub was asked about and gave no answer for.
pub fn summary_of(packages: &[Dependency], manifests: &[String], unanswered: usize) -> DepsSummary {
    let mut by_ecosystem: BTreeMap<String, Vec<&Dependency>> = BTreeMap::new();
    let mut by_manifest: BTreeMap<String, Vec<&Dependency>> =
        manifests.iter().map(|m| (m.clone(), Vec::new())).collect();
    for d in packages {
        by_ecosystem.entry(d.ecosystem.clone()).or_default().push(d);
        for m in &d.manifests {
            by_manifest.entry(m.clone()).or_default().push(d);
        }
    }
    let mut licences: BTreeMap<String, u32> = BTreeMap::new();
    for d in packages {
        let key = d.licence.clone().unwrap_or_else(|| "unknown".to_string());
        *licences.entry(key).or_default() += 1;
    }
    let mut licences: Vec<DepCount> = licences
        .into_iter()
        .map(|(key, count)| DepCount { key, count })
        .collect();
    licences.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.key.cmp(&b.key)));
    let mut advisories: BTreeMap<&str, Severity> = BTreeMap::new();
    for v in packages.iter().flat_map(|d| &d.vulns) {
        advisories.insert(v.id.as_str(), v.severity);
    }
    let behind_days: Vec<i64> = packages.iter().filter_map(|d| d.behind.days).collect();
    let ages = AGES
        .iter()
        .map(|(key, from, to)| AgeBucket {
            key: key.to_string(),
            from_days: *from,
            to_days: *to,
            count: count(
                behind_days
                    .iter()
                    .filter(|d| **d >= *from && to.is_none_or(|t| **d < t))
                    .count(),
            ),
        })
        .collect();
    let actions: Vec<&Dependency> = packages.iter().filter(|d| d.pinned.is_some()).collect();
    DepsSummary {
        total: count(packages.len()),
        runtime: count(packages.iter().filter(|d| !d.dev).count()),
        dev: count(packages.iter().filter(|d| d.dev).count()),
        unanswered: count(unanswered),
        by_priority: counted(
            packages.iter().map(|d| d.priority.word()),
            &DepPriority::EVERY.map(DepPriority::word),
        ),
        by_status: counted(
            packages.iter().map(|d| d.status.word()),
            &DepStatus::EVERY.map(DepStatus::word),
        ),
        by_behind: counted(
            packages.iter().map(|d| d.behind.level.word()),
            &BehindLevel::EVERY.map(BehindLevel::word),
        ),
        by_ecosystem: tallies(by_ecosystem),
        by_manifest: tallies(by_manifest),
        licences,
        vulnerable: count(packages.iter().filter(|d| !d.vulns.is_empty()).count()),
        advisories: count(advisories.len()),
        by_severity: counted(
            advisories.values().map(|s| s.word()),
            &Severity::EVERY.map(Severity::word),
        ),
        fixable: count(
            packages
                .iter()
                .filter(|d| d.vulns.iter().any(|v| v.fixed.is_some()))
                .count(),
        ),
        days_behind: behind_days.iter().sum(),
        ages,
        actions: count(actions.len()),
        actions_pinned: count(actions.iter().filter(|d| d.pinned == Some(true)).count()),
    }
}

fn quarter_label(q: i64) -> String {
    format!("{} Q{}", q.div_euclid(4), q.rem_euclid(4) + 1)
}

fn top_bumpers(counts: HashMap<(&str, bool), u32>, most: usize) -> Vec<Bumper> {
    let mut out: Vec<Bumper> = counts
        .into_iter()
        .map(|((name, bot), bumps)| Bumper {
            name: name.to_string(),
            bumps,
            bot,
        })
        .collect();
    out.sort_by(|a, b| b.bumps.cmp(&a.bumps).then_with(|| a.name.cmp(&b.name)));
    out.truncate(most);
    out
}

/// The manifests' history for the repository: commits that changed its direct dependencies, dependencies added, removed and bumped in all and per calendar quarter, bumps per month with a Bot's share, and who bumps most; empty with why when the history was not read.
pub fn history_of(changes: &Result<Vec<ManifestChange>, String>, anchor: i64) -> DepsHistory {
    let empty = |why: Option<String>| DepsHistory {
        read: why.is_none(),
        why,
        commits: 0,
        first_at: None,
        added: 0,
        removed: 0,
        bumps: 0,
        bot_bumps: 0,
        bot_share: None,
        bumps_year: 0,
        bot_bumps_year: 0,
        quarters: Vec::new(),
        months: Vec::new(),
        bumpers: Vec::new(),
    };
    let changes = match changes {
        Err(why) => return empty(Some(why.clone())),
        Ok(c) if c.is_empty() => return empty(None),
        Ok(c) => c,
    };
    let first_at = changes.iter().map(|c| c.at).min().unwrap_or(anchor);
    let quarter_of = |t: i64| Month::of(t).0.div_euclid(3);
    let (first_q, last_q) = (quarter_of(first_at), quarter_of(anchor.max(first_at)));
    let mut quarters: Vec<DepQuarter> = (first_q..=last_q)
        .map(|q| DepQuarter {
            quarter: quarter_label(q),
            start: Month(q * 3).start(),
            added: 0,
            removed: 0,
            bumps: 0,
            bot_bumps: 0,
        })
        .collect();
    let (first_m, last_m) = (Month::of(first_at).0, Month::of(anchor.max(first_at)).0);
    let mut months: Vec<DepMonth> = (first_m..=last_m)
        .map(|m| DepMonth {
            month: format!("{}-{:02}", Month(m).year(), Month(m).number()),
            start: Month(m).start(),
            bumps: 0,
            bot_bumps: 0,
        })
        .collect();
    let mut bumpers: HashMap<(&str, bool), u32> = HashMap::new();
    let mut h = empty(None);
    h.first_at = Some(first_at);
    for c in changes {
        let bumps = count(c.bumped.len());
        h.commits += 1;
        h.added += count(c.added.len());
        h.removed += count(c.removed.len());
        h.bumps += bumps;
        if c.bot {
            h.bot_bumps += bumps;
        }
        if c.at > anchor - YEAR && c.at <= anchor {
            h.bumps_year += bumps;
            if c.bot {
                h.bot_bumps_year += bumps;
            }
        }
        if bumps > 0 {
            *bumpers.entry((c.author.as_str(), c.bot)).or_default() += bumps;
        }
        let qi = usize::try_from(quarter_of(c.at) - first_q).unwrap_or(usize::MAX);
        if let Some(q) = quarters.get_mut(qi) {
            q.added += count(c.added.len());
            q.removed += count(c.removed.len());
            q.bumps += bumps;
            if c.bot {
                q.bot_bumps += bumps;
            }
        }
        let mi = usize::try_from(Month::of(c.at).0 - first_m).unwrap_or(usize::MAX);
        if let Some(m) = months.get_mut(mi) {
            m.bumps += bumps;
            if c.bot {
                m.bot_bumps += bumps;
            }
        }
    }
    h.bot_share = (h.bumps > 0).then(|| f64::from(h.bot_bumps) / f64::from(h.bumps));
    h.quarters = quarters;
    h.months = months;
    h.bumpers = top_bumpers(bumpers, 10);
    h
}

/// What git knows about one dependency from the manifests' history: when it was first added and by whom, how often its wanted version was changed, the last change and whether a Bot made it, and who changes it most.
pub fn git_of(changes: &[ManifestChange], named: &Named) -> Option<DepGit> {
    let added = changes
        .iter()
        .filter(|c| c.added.contains(named))
        .min_by_key(|c| c.at);
    let bumps: Vec<&ManifestChange> = changes
        .iter()
        .filter(|c| c.bumped.contains(named))
        .collect();
    if added.is_none() && bumps.is_empty() {
        return None;
    }
    let last = bumps.iter().max_by_key(|c| c.at);
    let mut bumpers: HashMap<(&str, bool), u32> = HashMap::new();
    for c in &bumps {
        *bumpers.entry((c.author.as_str(), c.bot)).or_default() += 1;
    }
    Some(DepGit {
        added_at: added.map(|c| c.at),
        added_by: added.map(|c| c.author.clone()),
        bumps: count(bumps.len()),
        bot_bumps: count(bumps.iter().filter(|c| c.bot).count()),
        last_bump_at: last.map(|c| c.at),
        last_bump_by: last.map(|c| c.author.clone()),
        last_bump_bot: last.is_some_and(|c| c.bot),
        bumpers: top_bumpers(bumpers, 3),
    })
}

impl Dependencies {
    /// The Gathered Section `/api/deps?`: every direct dependency, once per ecosystem and name with every manifest declaring it, with its registry facts, how far behind it is, its known vulnerabilities, its repository's last year on GitHub (keyed by `owner/name` in lower case), its status and priority at `anchor`, and what the manifests' history says of it; with the summary and the repository's manifest history. What its registry, GitHub or OSV gave no answer about is what an earlier gather said of it (`before`), when it did; one nothing answered for is never called abandoned or fine for want of that answer.
    pub fn of(declared: &[Declaration], facts: &Facts, anchor: i64) -> Dependencies {
        let mut merged: BTreeMap<Named, (String, bool, BTreeSet<String>)> = BTreeMap::new();
        for d in declared {
            let entry = merged
                .entry((d.ecosystem.clone(), d.name.clone()))
                .or_insert_with(|| (String::new(), true, BTreeSet::new()));
            if entry.0.is_empty() {
                entry.0.clone_from(&d.wanted);
            }
            entry.1 &= d.dev;
            entry.2.insert(d.manifest.clone());
        }
        let no_changes: Vec<ManifestChange> = Vec::new();
        let changes = facts.changes.as_ref().unwrap_or(&no_changes);
        let mut unanswered = 0;
        let packages: Vec<Dependency> = merged
            .into_iter()
            .map(|(named, (wanted, dev, manifests))| {
                let registered = facts.registry.get(&named);
                let actions = named.0 == "actions";
                let repo = registered
                    .and_then(|r| r.repo.clone())
                    .or_else(|| actions.then(|| named.1.clone()));
                let history = repo
                    .as_ref()
                    .and_then(|r| facts.repos.get(&r.to_ascii_lowercase()));
                let old = facts.before.get(&named);
                let unread = repo
                    .as_ref()
                    .is_some_and(|r| facts.unread.contains(&r.to_ascii_lowercase()));
                let remembered =
                    unread && old.is_some_and(|o| o.archived.is_some() && o.repo == repo);
                let silent = facts.unanswered.contains(&named) || (unread && !remembered);
                unanswered += usize::from(silent);
                let people = history.map(|h| people_of(h, anchor));
                let resolved = facts.resolved.get(&named).cloned();
                let latest = registered
                    .and_then(|r| r.latest.clone())
                    .or_else(|| history.and_then(|h| h.latest_tag.clone()));
                let latest_at = registered
                    .and_then(|r| r.latest_at)
                    .or_else(|| history.and_then(|h| h.latest_release));
                let no_versions = Vec::new();
                let (behind, used_at) = behind_of(
                    &named.0,
                    &wanted,
                    resolved.as_deref(),
                    latest.as_deref(),
                    latest_at,
                    registered.map_or(&no_versions, |r| &r.versions),
                );
                let mut dep = Dependency {
                    git: git_of(changes, &named),
                    vulns: facts.vulns.get(&named).cloned().unwrap_or_default(),
                    pinned: actions.then(|| is_commit(&wanted)),
                    ecosystem: named.0,
                    name: named.1,
                    wanted,
                    resolved,
                    used_at,
                    dev,
                    manifests: manifests.into_iter().collect(),
                    latest,
                    latest_at,
                    behind,
                    licence: registered.and_then(|r| r.licence.clone()),
                    downloads: registered.and_then(|r| r.downloads),
                    downloads_days: registered.and_then(|r| r.downloads_days),
                    deprecated: registered.is_some_and(|r| r.deprecated),
                    deprecation: registered.and_then(|r| r.deprecation.clone()),
                    repo,
                    archived: history.map(|h| h.archived),
                    last_commit: people.as_ref().and_then(|p| p.last_commit),
                    maintainers: people.as_ref().map(|p| p.maintainers),
                    bus_factor: people.as_ref().map(|p| p.bus_factor),
                    sampled: history.is_some_and(|h| h.sampled),
                    status: status_of(registered, history, anchor),
                    priority: DepPriority::Unknown,
                    reasons: Vec::new(),
                };
                if let Some(old) = old {
                    dep.remember(old, remembered, facts.osv == DepsGitHub::Failed);
                }
                if silent && dep.status == DepStatus::Abandoned {
                    dep.status = DepStatus::Unknown;
                }
                let (priority, reasons) = priority_of(&dep);
                dep.priority = if silent && priority == DepPriority::Fine {
                    DepPriority::Unknown
                } else {
                    priority
                };
                dep.reasons = reasons;
                dep
            })
            .collect();
        let manifests: Vec<String> = declared
            .iter()
            .map(|d| d.manifest.clone())
            .collect::<BTreeSet<String>>()
            .into_iter()
            .collect();
        Dependencies {
            read_at: anchor,
            github: facts.github,
            osv: facts.osv,
            summary: summary_of(&packages, &manifests, unanswered),
            history: history_of(&facts.changes, anchor),
            manifests,
            packages,
            lists: crate::lists::Lists::new(),
        }
    }
}

fn is_commit(reference: &str) -> bool {
    reference.len() == 40 && reference.bytes().all(|b| b.is_ascii_hexdigit())
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use super::*;

    const NOW: i64 = 1_765_000_000;

    fn commits(people: &[(&str, usize, i64)]) -> Vec<(i64, Option<String>)> {
        people
            .iter()
            .flat_map(|(who, n, days_ago)| {
                (0..*n).map(move |i| (NOW - days_ago * DAY - i as i64, Some(who.to_string())))
            })
            .collect()
    }

    fn history(people: &[(&str, usize, i64)]) -> History {
        History {
            commits: commits(people),
            ..History::default()
        }
    }

    fn recent_release() -> Registered {
        Registered {
            latest_at: Some(NOW - 30 * DAY),
            ..Registered::default()
        }
    }

    #[test]
    fn status_rules_take_the_first_that_fits() {
        let deprecated = Registered {
            deprecated: true,
            ..recent_release()
        };
        let old_release = Registered {
            latest_at: Some(NOW - YEAR - DAY),
            ..Registered::default()
        };
        let archived = History {
            archived: true,
            ..history(&[("ann", 5, 1), ("bob", 5, 1)])
        };
        let busy = history(&[("ann", 5, 1), ("bob", 5, 1)]);
        let alone = history(&[("ann", 9, 1)]);
        let nobody_lately = history(&[("ann", 5, 200), ("bob", 5, 200)]);
        let stale = history(&[("ann", 5, 400)]);
        let only_bots = history(&[("dependabot[bot]", 30, 1), ("renovate", 4, 2)]);
        let released_on_github = History {
            latest_release: Some(NOW - 10 * DAY),
            ..History::default()
        };
        let cases: &[(&str, Option<&Registered>, Option<&History>, DepStatus)] = &[
            (
                "deprecated",
                Some(&deprecated),
                Some(&busy),
                DepStatus::Retired,
            ),
            (
                "archived",
                Some(&recent_release()),
                Some(&archived),
                DepStatus::Retired,
            ),
            (
                "no commit, old release",
                Some(&old_release),
                Some(&stale),
                DepStatus::Abandoned,
            ),
            (
                "no commit, no release",
                None,
                Some(&History::default()),
                DepStatus::Abandoned,
            ),
            (
                "only bot commits, old release",
                Some(&old_release),
                Some(&only_bots),
                DepStatus::Abandoned,
            ),
            (
                "no repo, old release",
                Some(&old_release),
                None,
                DepStatus::Abandoned,
            ),
            (
                "one person",
                Some(&old_release),
                Some(&alone),
                DepStatus::OnePerson,
            ),
            (
                "release keeps it",
                Some(&recent_release()),
                Some(&stale),
                DepStatus::OnePerson,
            ),
            (
                "github release",
                None,
                Some(&released_on_github),
                DepStatus::Quiet,
            ),
            (
                "no maintainer",
                None,
                Some(&nobody_lately),
                DepStatus::Quiet,
            ),
            (
                "healthy",
                Some(&recent_release()),
                Some(&busy),
                DepStatus::Healthy,
            ),
            (
                "no repo, recent release",
                Some(&recent_release()),
                None,
                DepStatus::Unknown,
            ),
            ("nothing known", None, None, DepStatus::Unknown),
            (
                "registry without dates",
                Some(&Registered::default()),
                None,
                DepStatus::Unknown,
            ),
        ];
        for (what, registered, history, expected) in cases {
            assert_eq!(status_of(*registered, *history, NOW), *expected, "{what}");
        }
    }

    #[test]
    fn flagged_is_retired_abandoned_or_one_person() {
        let flagged: Vec<&str> = [
            DepStatus::Retired,
            DepStatus::Abandoned,
            DepStatus::OnePerson,
            DepStatus::Quiet,
            DepStatus::Healthy,
            DepStatus::Unknown,
        ]
        .into_iter()
        .filter(|s| s.flagged())
        .map(DepStatus::word)
        .collect();
        assert_eq!(flagged, ["retired", "abandoned", "one_person"]);
    }

    #[test]
    fn maintainers_need_three_commits_in_90_days_and_bus_factor_counts_the_year() {
        let h = history(&[
            ("ann", 3, 10),
            ("bob", 2, 10),
            ("cat", 6, 200),
            ("dan", 1, 300),
        ]);
        let p = people_of(&h, NOW);
        assert_eq!(p.maintainers, 1);
        assert_eq!(p.bus_factor, 3);
        assert_eq!(p.last_commit, Some(NOW - 10 * DAY));
        assert_eq!(bus_factor(&[9, 1]), 1);
        assert_eq!(bus_factor(&[6, 3, 1]), 2);
        assert_eq!(bus_factor(&[]), 0);
    }

    #[test]
    fn people_are_who_github_names_and_bots_and_commits_without_anyone_are_left_out() {
        let mut h = history(&[("ann", 4, 1)]);
        h.commits
            .extend([(NOW, None), (NOW, None), (NOW, None), (NOW, None)]);
        for bot in [
            "dependabot[bot]",
            "facebook-github-bot",
            "renovate",
            "awstools@amazon.com",
            "41898282+github-actions[bot]@users.noreply.github.com",
        ] {
            h.commits
                .extend((0..9).map(|_| (NOW, Some(bot.to_string()))));
        }
        assert!(!is_bot("talbot@example.com"));
        let p = people_of(&h, NOW);
        assert_eq!((p.maintainers, p.bus_factor), (1, 1));
    }

    #[test]
    fn dependencies_merge_by_ecosystem_and_name_and_join_their_facts() {
        let declare =
            |eco: &str, name: &str, wanted: &str, dev: bool, manifest: &str| Declaration {
                ecosystem: eco.into(),
                name: name.into(),
                wanted: wanted.into(),
                dev,
                manifest: manifest.into(),
            };
        let declared = [
            declare("cargo", "serde", "", false, "crates/a/Cargo.toml"),
            declare("cargo", "serde", "1.0", true, "Cargo.toml"),
            declare("npm", "react", "^19", true, "package.json"),
        ];
        let named = |eco: &str, name: &str| (eco.to_string(), name.to_string());
        let resolved = BTreeMap::from([(named("cargo", "serde"), "1.0.228".to_string())]);
        let registry = BTreeMap::from([(
            named("cargo", "serde"),
            Registered {
                latest: Some("1.0.229".into()),
                latest_at: Some(NOW - DAY),
                repo: Some("Serde-RS/serde".into()),
                licence: Some("MIT OR Apache-2.0".into()),
                versions: vec![
                    ("1.0.228".into(), Some(NOW - 31 * DAY)),
                    ("1.0.229".into(), Some(NOW - DAY)),
                ],
                ..Registered::default()
            },
        )]);
        let repos = BTreeMap::from([(
            "serde-rs/serde".to_string(),
            History {
                sampled: true,
                ..history(&[("dtolnay", 50, 1)])
            },
        )]);
        let facts = Facts {
            resolved,
            registry,
            github: DepsGitHub::Read,
            repos,
            changes: Ok(vec![change(
                NOW - 400 * DAY,
                "Ann",
                false,
                &[("cargo", "serde")],
                &[],
                &[],
            )]),
            ..Facts::default()
        };
        let deps = Dependencies::of(&declared, &facts, NOW);
        assert_eq!(
            deps.manifests,
            ["Cargo.toml", "crates/a/Cargo.toml", "package.json"]
        );
        let serde = &deps.packages[0];
        assert_eq!(serde.name, "serde");
        assert_eq!(serde.wanted, "1.0");
        assert!(!serde.dev);
        assert_eq!(serde.manifests, ["Cargo.toml", "crates/a/Cargo.toml"]);
        assert_eq!(serde.resolved.as_deref(), Some("1.0.228"));
        assert_eq!(serde.repo.as_deref(), Some("Serde-RS/serde"));
        assert_eq!((serde.maintainers, serde.bus_factor), (Some(1), Some(1)));
        assert!(serde.sampled);
        assert_eq!(serde.status, DepStatus::OnePerson);
        assert_eq!(serde.priority, DepPriority::Watch);
        assert_eq!(serde.reasons, [DepReason::OnePerson]);
        assert_eq!(serde.behind.level, BehindLevel::Patch);
        assert_eq!(
            (
                serde.behind.patches,
                serde.behind.releases,
                serde.behind.days
            ),
            (1, Some(1), Some(30))
        );
        assert_eq!(serde.used_at, Some(NOW - 31 * DAY));
        assert_eq!(
            serde.git.as_ref().and_then(|g| g.added_by.as_deref()),
            Some("Ann")
        );
        assert_eq!(deps.summary.licences[0].key, "MIT OR Apache-2.0");
        assert_eq!(deps.history.added, 1);
        let react = &deps.packages[1];
        assert!(react.dev);
        assert_eq!(react.archived, None);
        assert_eq!(react.status, DepStatus::Unknown);
        assert_eq!(react.priority, DepPriority::Unknown);
        let json = serde_json::to_value(&deps).unwrap_or_default();
        assert_eq!(json["github"], "read");
        assert_eq!(json["packages"][0]["status"], "one_person");
        assert_eq!(json["packages"][0]["priority"], "watch");
    }

    #[test]
    fn no_answer_is_neither_abandoned_nor_fine() {
        let named = |name: &str| ("npm".to_string(), name.to_string());
        let names = ["archived", "deprecated", "fresh", "old", "plain", "silent"];
        let declared = names.map(|name| Declaration {
            ecosystem: "npm".into(),
            name: name.into(),
            wanted: "1.0.0".into(),
            dev: false,
            manifest: "package.json".into(),
        });
        let on_registry = |name: &str, days: i64, repo: bool| {
            (
                named(name),
                Registered {
                    latest: Some("1.0.0".into()),
                    latest_at: Some(NOW - days * DAY),
                    deprecated: name == "deprecated",
                    repo: repo.then(|| format!("acme/{name}")),
                    ..Registered::default()
                },
            )
        };
        let mut facts = Facts {
            registry: BTreeMap::from([
                on_registry("archived", 400, true),
                on_registry("deprecated", 400, true),
                on_registry("fresh", 10, true),
                on_registry("old", 400, true),
                on_registry("plain", 400, false),
            ]),
            unanswered: BTreeSet::from([named("silent")]),
            github: DepsGitHub::Failed,
            unread: ["archived", "deprecated", "fresh", "old"]
                .map(|name| format!("acme/{name}"))
                .into(),
            ..Facts::default()
        };
        let of = |facts: &Facts| {
            let deps = Dependencies::of(&declared, facts, NOW);
            let priorities: Vec<&str> = deps.packages.iter().map(|d| d.priority.word()).collect();
            (priorities.join(" "), deps.summary.unanswered)
        };
        assert_eq!(
            of(&facts),
            ("unknown act unknown unknown plan unknown".to_string(), 5)
        );
        let archived = History {
            archived: true,
            ..History::default()
        };
        let kept = history(&[("ann", 5, 1), ("bob", 5, 1)]);
        facts.github = DepsGitHub::Read;
        facts.unread = BTreeSet::new();
        facts.repos = BTreeMap::from([
            ("acme/archived".to_string(), archived),
            ("acme/deprecated".to_string(), kept.clone()),
            ("acme/fresh".to_string(), kept.clone()),
            ("acme/old".to_string(), kept),
        ]);
        assert_eq!(
            of(&facts),
            ("act act fine fine plan unknown".to_string(), 1)
        );
    }

    #[test]
    fn what_nothing_answers_about_is_what_was_known_before() {
        let named = ("npm".to_string(), "react".to_string());
        let declared = [Declaration {
            ecosystem: "npm".into(),
            name: "react".into(),
            wanted: "18.0.0".into(),
            dev: false,
            manifest: "package.json".into(),
        }];
        let vuln = Vuln {
            id: "GHSA-1".into(),
            aliases: Vec::new(),
            summary: None,
            severity: Severity::High,
            score: None,
            fixed: None,
            published: None,
        };
        let day = |ago: i64| Some(NOW - ago * DAY);
        let answered = Facts {
            registry: BTreeMap::from([(
                named.clone(),
                Registered {
                    latest: Some("19.1.0".into()),
                    latest_at: day(10),
                    repo: Some("acme/react".into()),
                    versions: vec![
                        ("18.0.0".into(), day(400)),
                        ("19.0.0".into(), day(100)),
                        ("19.1.0".into(), day(10)),
                    ],
                    ..Registered::default()
                },
            )]),
            github: DepsGitHub::Read,
            repos: BTreeMap::from([(
                "acme/react".to_string(),
                history(&[("ann", 5, 1), ("bob", 5, 1)]),
            )]),
            osv: DepsGitHub::Read,
            vulns: BTreeMap::from([(named.clone(), vec![vuln])]),
            ..Facts::default()
        };
        let known = Dependencies::of(&declared, &answered, NOW).packages[0].clone();
        assert_eq!(known.behind.releases, Some(2));
        let written = serde_json::to_value(&known).unwrap_or_default();
        let old: Dependency = serde_json::from_value(written).unwrap();
        let silent = Facts {
            registry: BTreeMap::from([(named.clone(), old.registered().unwrap())]),
            github: DepsGitHub::Failed,
            unread: BTreeSet::from(["acme/react".to_string()]),
            osv: DepsGitHub::Failed,
            before: BTreeMap::from([(named, old)]),
            ..Facts::default()
        };
        let again = Dependencies::of(&declared, &silent, NOW);
        assert_eq!(again.packages[0], known);
        assert_eq!(again.summary.unanswered, 0);
    }

    fn change(
        at: i64,
        author: &str,
        bot: bool,
        added: &[(&str, &str)],
        removed: &[(&str, &str)],
        bumped: &[(&str, &str)],
    ) -> ManifestChange {
        let names = |list: &[(&str, &str)]| -> Vec<Named> {
            list.iter()
                .map(|(e, n)| (e.to_string(), n.to_string()))
                .collect()
        };
        ManifestChange {
            at,
            author: author.into(),
            bot,
            added: names(added),
            removed: names(removed),
            bumped: names(bumped),
        }
    }

    fn versions(list: &[(&str, i64)]) -> Vec<(String, Option<i64>)> {
        list.iter()
            .map(|(v, days)| (v.to_string(), Some(NOW - days * DAY)))
            .collect()
    }

    #[test]
    fn behind_counts_majors_minors_patches_releases_and_days() {
        let listed = versions(&[
            ("1.2.0", 900),
            ("1.3.0", 800),
            ("2.0.0", 500),
            ("3.0.0", 100),
            ("3.1.0-rc.1", 10),
        ]);
        let (b, used_at) = behind_of(
            "npm",
            "^1.2.0",
            Some("1.2.0"),
            Some("3.0.0"),
            Some(NOW - 100 * DAY),
            &listed,
        );
        assert_eq!(
            (b.level, b.majors, b.releases, b.days, b.exact),
            (BehindLevel::Major, 2, Some(3), Some(800), true)
        );
        assert_eq!(used_at, Some(NOW - 900 * DAY));
        let (b, _) = behind_of("npm", "^1.2.0", Some("1.3.0"), Some("1.3.0"), None, &listed);
        assert_eq!(b.level, BehindLevel::Current);
        let (b, _) = behind_of("npm", "4.8.0-rc.2", None, Some("4.7.0"), None, &[]);
        assert_eq!(b.level, BehindLevel::Ahead);
        let (b, _) = behind_of("cargo", "0.3", Some("0.3.9"), Some("0.5.1"), None, &[]);
        assert_eq!((b.level, b.majors), (BehindLevel::Major, 2));
        let (b, _) = behind_of("cargo", "0.3", Some("0.3.1"), Some("0.3.9"), None, &[]);
        assert_eq!((b.level, b.minors), (BehindLevel::Minor, 8));
        let (b, _) = behind_of("python", ">=2.0", None, Some("3.1.0"), None, &[]);
        assert_eq!(b.level, BehindLevel::Current);
        let (b, _) = behind_of("npm", "^1.2.0", None, Some("3.1.0"), None, &[]);
        assert_eq!((b.level, b.majors, b.exact), (BehindLevel::Major, 2, false));
        let (b, _) = behind_of("actions", "v3", None, Some("v4.2.1"), None, &[]);
        assert_eq!((b.level, b.majors), (BehindLevel::Major, 1));
        let (b, _) = behind_of(
            "actions",
            "11d5960a326750d5838078e36cf38b85af677262",
            None,
            Some("v4.2.1"),
            None,
            &[],
        );
        assert_eq!(b.level, BehindLevel::Unknown);
        let (b, _) = behind_of("maven", "4.12", None, Some("4.13.2"), None, &[]);
        assert_eq!((b.level, b.minors), (BehindLevel::Minor, 1));
        let (b, _) = behind_of("npm", "^1", None, None, None, &[]);
        assert_eq!(b.level, BehindLevel::Unknown);
    }

    fn dep(dev: bool) -> Dependency {
        Dependency {
            ecosystem: "npm".into(),
            name: "x".into(),
            wanted: "^1".into(),
            resolved: None,
            used_at: None,
            dev,
            manifests: vec!["package.json".into()],
            latest: None,
            latest_at: None,
            behind: Behind::unknown(),
            licence: None,
            downloads: None,
            downloads_days: None,
            deprecated: false,
            deprecation: None,
            pinned: None,
            vulns: Vec::new(),
            repo: None,
            archived: None,
            last_commit: None,
            maintainers: None,
            bus_factor: None,
            sampled: false,
            status: DepStatus::Healthy,
            priority: DepPriority::Unknown,
            reasons: Vec::new(),
            git: None,
        }
    }

    fn vuln(severity: Severity, fixed: Option<&str>) -> Vuln {
        Vuln {
            id: "GHSA-1".into(),
            aliases: Vec::new(),
            summary: None,
            severity,
            score: None,
            fixed: fixed.map(str::to_string),
            published: None,
        }
    }

    #[test]
    fn priority_follows_the_rules_and_keeps_every_reason() {
        let run = dep(false);
        let dev = dep(true);
        let behind = |majors: u32| Behind {
            level: BehindLevel::Major,
            majors,
            ..Behind::unknown()
        };
        let cases: Vec<(&str, Dependency, DepPriority, Vec<DepReason>)> = vec![
            (
                "healthy, current",
                Dependency {
                    behind: Behind {
                        level: BehindLevel::Current,
                        ..Behind::unknown()
                    },
                    ..run.clone()
                },
                DepPriority::Fine,
                vec![],
            ),
            (
                "vulnerable dev",
                Dependency {
                    vulns: vec![vuln(Severity::Low, None)],
                    ..dev.clone()
                },
                DepPriority::Act,
                vec![DepReason::Vulnerable],
            ),
            (
                "deprecated at run time",
                Dependency {
                    deprecated: true,
                    status: DepStatus::Retired,
                    ..run.clone()
                },
                DepPriority::Act,
                vec![DepReason::Deprecated],
            ),
            (
                "archived dev",
                Dependency {
                    archived: Some(true),
                    status: DepStatus::Retired,
                    ..dev.clone()
                },
                DepPriority::Plan,
                vec![DepReason::Archived],
            ),
            (
                "abandoned at run time",
                Dependency {
                    status: DepStatus::Abandoned,
                    ..run.clone()
                },
                DepPriority::Plan,
                vec![DepReason::Abandoned],
            ),
            (
                "abandoned dev",
                Dependency {
                    status: DepStatus::Abandoned,
                    ..dev.clone()
                },
                DepPriority::Watch,
                vec![DepReason::Abandoned],
            ),
            (
                "two majors at run time",
                Dependency {
                    behind: behind(2),
                    ..run.clone()
                },
                DepPriority::Plan,
                vec![DepReason::MajorsBehind],
            ),
            (
                "two majors dev",
                Dependency {
                    behind: behind(3),
                    ..dev.clone()
                },
                DepPriority::Watch,
                vec![DepReason::MajorsBehind],
            ),
            (
                "one major",
                Dependency {
                    behind: behind(1),
                    ..run.clone()
                },
                DepPriority::Watch,
                vec![DepReason::MajorBehind],
            ),
            (
                "one person, widely used",
                Dependency {
                    status: DepStatus::OnePerson,
                    downloads: Some(90_000_000),
                    ..run.clone()
                },
                DepPriority::Watch,
                vec![DepReason::OnePerson],
            ),
            (
                "quiet and a major behind",
                Dependency {
                    status: DepStatus::Quiet,
                    behind: behind(1),
                    ..run.clone()
                },
                DepPriority::Watch,
                vec![DepReason::MajorBehind, DepReason::Quiet],
            ),
            (
                "unknown",
                Dependency {
                    status: DepStatus::Unknown,
                    ..run.clone()
                },
                DepPriority::Unknown,
                vec![],
            ),
        ];
        for (what, d, priority, reasons) in cases {
            assert_eq!(priority_of(&d), (priority, reasons), "{what}");
        }
    }

    #[test]
    fn the_summary_counts_priorities_licences_advisories_and_ages() {
        let mut a = dep(false);
        a.priority = DepPriority::Act;
        a.vulns = vec![vuln(Severity::High, Some("1.2.4"))];
        a.licence = Some("MIT".into());
        a.behind = Behind {
            level: BehindLevel::Patch,
            days: Some(40),
            ..Behind::unknown()
        };
        let mut b = dep(true);
        b.name = "y".into();
        b.ecosystem = "actions".into();
        b.pinned = Some(true);
        b.manifests = vec![".github/workflows/ci.yml".into()];
        b.behind = Behind {
            level: BehindLevel::Major,
            majors: 1,
            days: Some(800),
            ..Behind::unknown()
        };
        let s = summary_of(
            &[a, b],
            &["package.json".into(), ".github/workflows/ci.yml".into()],
            0,
        );
        assert_eq!((s.total, s.runtime, s.dev), (2, 1, 1));
        assert_eq!(
            s.by_priority[0],
            DepCount {
                key: "act".into(),
                count: 1
            }
        );
        assert_eq!(
            s.by_behind[0],
            DepCount {
                key: "major".into(),
                count: 1
            }
        );
        assert_eq!((s.vulnerable, s.advisories, s.fixable), (1, 1, 1));
        assert_eq!(
            s.by_severity[1],
            DepCount {
                key: "high".into(),
                count: 1
            }
        );
        assert_eq!(
            s.licences,
            [
                DepCount {
                    key: "MIT".into(),
                    count: 1
                },
                DepCount {
                    key: "unknown".into(),
                    count: 1
                }
            ]
        );
        assert_eq!(s.days_behind, 840);
        let ages: Vec<u32> = s.ages.iter().map(|a| a.count).collect();
        assert_eq!(ages, [0, 1, 0, 0, 0, 1]);
        assert_eq!((s.actions, s.actions_pinned), (1, 1));
        assert_eq!(s.by_manifest.len(), 2);
        assert_eq!(
            s.by_ecosystem
                .iter()
                .map(|t| t.key.as_str())
                .collect::<Vec<_>>(),
            ["actions", "npm"]
        );
    }

    #[test]
    fn the_history_counts_changes_by_quarter_and_month_and_a_bots_share() {
        let q = 92 * DAY;
        let changes = vec![
            change(
                NOW - 3 * q,
                "Ann",
                false,
                &[("npm", "a"), ("npm", "b")],
                &[],
                &[],
            ),
            change(
                NOW - 2 * q,
                "dependabot[bot]",
                true,
                &[],
                &[],
                &[("npm", "a")],
            ),
            change(NOW - q, "Bob", false, &[], &[("npm", "b")], &[("npm", "a")]),
            change(
                NOW - DAY,
                "dependabot[bot]",
                true,
                &[],
                &[],
                &[("npm", "a")],
            ),
        ];
        let h = history_of(&Ok(changes.clone()), NOW);
        assert!(h.read);
        assert_eq!(
            (h.commits, h.added, h.removed, h.bumps, h.bot_bumps),
            (4, 2, 1, 3, 2)
        );
        assert_eq!(h.bumps_year, 3);
        assert!(h.quarters.len() >= 4);
        assert_eq!(h.quarters.iter().map(|q| q.added).sum::<u32>(), 2);
        assert_eq!(h.months.iter().map(|m| m.bumps).sum::<u32>(), 3);
        assert_eq!(
            h.bumpers[0],
            Bumper {
                name: "dependabot[bot]".into(),
                bumps: 2,
                bot: true
            }
        );
        let g = git_of(&changes, &("npm".into(), "a".into())).unwrap_or_else(|| unreachable!());
        assert_eq!((g.bumps, g.bot_bumps, g.last_bump_bot), (3, 2, true));
        assert_eq!(g.added_by.as_deref(), Some("Ann"));
        assert!(git_of(&changes, &("npm".into(), "c".into())).is_none());
        let not_read = history_of(&Err("the clone holds only its newest commit".into()), NOW);
        assert!(!not_read.read);
        assert_eq!(
            not_read.why.as_deref(),
            Some("the clone holds only its newest commit")
        );
    }
}
