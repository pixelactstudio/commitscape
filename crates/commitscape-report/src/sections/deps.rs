use std::collections::{BTreeMap, BTreeSet, HashMap};

use commitscape_core::{is_bot_name, AUTOMATION};
use serde::Serialize;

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

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq, PartialOrd, Ord)]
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

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Dependencies {
    pub read_at: i64,
    pub github: DepsGitHub,
    pub manifests: Vec<String>,
    pub packages: Vec<Dependency>,
    pub lists: crate::lists::Lists,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Dependency {
    pub ecosystem: String,
    pub name: String,
    pub wanted: String,
    pub resolved: Option<String>,
    pub dev: bool,
    pub manifests: Vec<String>,
    pub latest: Option<String>,
    pub latest_at: Option<i64>,
    pub deprecated: bool,
    pub repo: Option<String>,
    pub archived: Option<bool>,
    pub last_commit: Option<i64>,
    pub maintainers: Option<u32>,
    pub bus_factor: Option<u32>,
    pub sampled: bool,
    pub status: DepStatus,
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
    pub repo: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct History {
    pub archived: bool,
    pub latest_release: Option<i64>,
    pub commits: Vec<(i64, Option<String>)>,
    pub sampled: bool,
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

impl Dependencies {
    /// The Gathered Section `/api/deps?`: every direct dependency, once per ecosystem and name with every manifest declaring it, with its registry facts, its repository's last year on GitHub (keyed by `owner/name` in lower case) and its status at `anchor`.
    pub fn of(
        declared: &[Declaration],
        resolved: &BTreeMap<Named, String>,
        registry: &BTreeMap<Named, Registered>,
        github: DepsGitHub,
        repos: &BTreeMap<String, History>,
        anchor: i64,
    ) -> Dependencies {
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
        let packages = merged
            .into_iter()
            .map(|(named, (wanted, dev, manifests))| {
                let registered = registry.get(&named);
                let repo = registered.and_then(|r| r.repo.clone());
                let history = repo
                    .as_ref()
                    .and_then(|r| repos.get(&r.to_ascii_lowercase()));
                let people = history.map(|h| people_of(h, anchor));
                Dependency {
                    resolved: resolved.get(&named).cloned(),
                    ecosystem: named.0,
                    name: named.1,
                    wanted,
                    dev,
                    manifests: manifests.into_iter().collect(),
                    latest: registered.and_then(|r| r.latest.clone()),
                    latest_at: registered.and_then(|r| r.latest_at),
                    deprecated: registered.is_some_and(|r| r.deprecated),
                    repo,
                    archived: history.map(|h| h.archived),
                    last_commit: people.as_ref().and_then(|p| p.last_commit),
                    maintainers: people.as_ref().map(|p| p.maintainers),
                    bus_factor: people.as_ref().map(|p| p.bus_factor),
                    sampled: history.is_some_and(|h| h.sampled),
                    status: status_of(registered, history, anchor),
                }
            })
            .collect();
        let manifests: BTreeSet<String> = declared.iter().map(|d| d.manifest.clone()).collect();
        Dependencies {
            read_at: anchor,
            github,
            manifests: manifests.into_iter().collect(),
            packages,
            lists: crate::lists::Lists::new(),
        }
    }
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
                deprecated: false,
                repo: Some("Serde-RS/serde".into()),
            },
        )]);
        let repos = BTreeMap::from([(
            "serde-rs/serde".to_string(),
            History {
                sampled: true,
                ..history(&[("dtolnay", 50, 1)])
            },
        )]);
        let deps = Dependencies::of(
            &declared,
            &resolved,
            &registry,
            DepsGitHub::Read,
            &repos,
            NOW,
        );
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
        let react = &deps.packages[1];
        assert!(react.dev);
        assert_eq!(react.archived, None);
        assert_eq!(react.status, DepStatus::Unknown);
        let json = serde_json::to_value(&deps).unwrap_or_default();
        assert_eq!(json["github"], "read");
        assert_eq!(json["packages"][0]["status"], "one_person");
    }
}
