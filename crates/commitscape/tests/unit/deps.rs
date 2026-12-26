#![allow(clippy::expect_used)]

use commitscape_report::sections::deps::{
    history_of, priority_of, summary_of, Behind, BehindLevel, DepPriority, DepStatus, Dependencies,
    Dependency, DepsGitHub, Severity, Vuln,
};

use super::{at_or_above, behind, markdown, summary, table};

const NOW: i64 = 1_765_000_000;
const DAY: i64 = 86_400;

fn current() -> Behind {
    Behind {
        level: BehindLevel::Current,
        exact: true,
        majors: 0,
        minors: 0,
        patches: 0,
        releases: Some(0),
        days: Some(0),
    }
}

fn dep(name: &str, status: DepStatus) -> Dependency {
    let mut d = Dependency {
        ecosystem: "npm".into(),
        name: name.into(),
        wanted: "^1.0.0".into(),
        resolved: Some("1.2.0".into()),
        used_at: None,
        dev: false,
        manifests: vec!["package.json".into()],
        latest: Some("1.3.0".into()),
        latest_at: Some(NOW - 30 * DAY),
        behind: current(),
        licence: Some("MIT".into()),
        downloads: None,
        downloads_days: None,
        deprecated: false,
        deprecation: None,
        pinned: None,
        vulns: Vec::new(),
        repo: Some(format!("acme/{name}")),
        archived: Some(false),
        last_commit: Some(NOW - 5 * DAY),
        maintainers: Some(2),
        bus_factor: Some(2),
        sampled: false,
        status,
        priority: DepPriority::Unknown,
        reasons: Vec::new(),
        git: None,
    };
    let (priority, reasons) = priority_of(&d);
    d.priority = priority;
    d.reasons = reasons;
    d
}

fn with_priority(mut d: Dependency) -> Dependency {
    let (priority, reasons) = priority_of(&d);
    d.priority = priority;
    d.reasons = reasons;
    d
}

fn reference() -> Dependencies {
    let retired = with_priority(Dependency {
        deprecated: true,
        deprecation: Some("use String.prototype.padStart()".into()),
        ..dep("left-pad", DepStatus::Retired)
    });
    let abandoned = with_priority(Dependency {
        ecosystem: "cargo".into(),
        latest_at: Some(NOW - 800 * DAY),
        last_commit: None,
        maintainers: Some(0),
        bus_factor: Some(0),
        wanted: "0.1 || 0.2".into(),
        resolved: None,
        ..dep("old-crate", DepStatus::Abandoned)
    });
    let alone = with_priority(Dependency {
        sampled: true,
        maintainers: Some(1),
        bus_factor: Some(1),
        ..dep("solo", DepStatus::OnePerson)
    });
    let unknown = with_priority(Dependency {
        repo: None,
        archived: None,
        last_commit: None,
        maintainers: None,
        bus_factor: None,
        behind: Behind {
            level: BehindLevel::Unknown,
            ..current()
        },
        ..dep("elsewhere", DepStatus::Unknown)
    });
    let vulnerable = with_priority(Dependency {
        dev: true,
        vulns: vec![Vuln {
            id: "GHSA-xxxx-yyyy-zzzz".into(),
            aliases: vec!["CVE-2024-1".into()],
            summary: Some("Prototype pollution".into()),
            severity: Severity::High,
            score: Some(7.5),
            fixed: Some("1.2.4".into()),
            published: None,
        }],
        behind: Behind {
            level: BehindLevel::Major,
            majors: 2,
            minors: 0,
            patches: 0,
            releases: Some(9),
            days: Some(400),
            exact: true,
        },
        ..dep("minimist", DepStatus::Healthy)
    });
    let packages = vec![
        dep("react", DepStatus::Healthy),
        unknown,
        alone,
        abandoned,
        retired,
        vulnerable,
        dep("quiet-one", DepStatus::Quiet),
    ];
    let manifests: Vec<String> = vec!["Cargo.toml".into(), "package.json".into()];
    Dependencies {
        read_at: NOW,
        github: DepsGitHub::Read,
        osv: DepsGitHub::Read,
        summary: summary_of(&packages, &manifests, 0),
        history: history_of(&Ok(Vec::new()), NOW),
        manifests,
        packages,
        lists: Default::default(),
    }
}

const SNAPSHOT: &str = include_str!("deps-markdown.md");

#[test]
fn markdown_lists_the_flagged_dependencies_with_why() {
    let drawn = markdown(&reference(), NOW, true);
    if std::env::var_os("COMMITSCAPE_UPDATE_SNAPSHOTS").is_some() {
        std::fs::write(
            concat!(env!("CARGO_MANIFEST_DIR"), "/tests/unit/deps-markdown.md"),
            &drawn,
        )
        .expect("written");
        return;
    }
    assert_eq!(drawn, SNAPSHOT, "\n{drawn}");
}

#[test]
fn with_nothing_flagged_markdown_says_so_and_has_no_table() {
    let mut deps = reference();
    deps.packages.retain(|d| !d.priority.flagged());
    deps.github = DepsGitHub::NotAsked;
    let drawn = markdown(&deps, NOW, true);
    assert!(
        drawn.starts_with("**Dependency watch.** No dependency needs action among 4 direct dependencies: 2 watch, 1 fine, 1 unknown. GitHub was not asked"),
        "{drawn}"
    );
    assert!(!drawn.contains("| Dependency |"), "{drawn}");
}

#[test]
fn the_summary_counts_each_priority_and_the_vulnerable() {
    assert_eq!(
        summary(&reference()),
        "3 of 7 direct dependencies are flagged: 2 act, 1 plan, 2 watch, 1 fine, 1 unknown. 1 dependency has a known vulnerability."
    );
}

#[test]
fn no_answer_is_said_and_never_reads_as_nothing_to_do() {
    let mut deps = reference();
    deps.packages.retain(|d| !d.priority.flagged());
    deps.summary.unanswered = 1;
    assert_eq!(
        summary(&deps),
        "No dependency is known to need action among 4 direct dependencies: 2 watch, 1 fine, 1 unknown. 1 dependency got no answer from its registry or GitHub, so what those would say is missing here."
    );
    deps.summary.unanswered = 0;
    deps.osv = DepsGitHub::Failed;
    assert!(
        summary(&deps).starts_with("No dependency is known to need action"),
        "{}",
        summary(&deps)
    );
}

#[test]
fn the_table_sorts_by_priority_and_ends_with_the_summary() {
    let drawn = table(&reference(), NOW, false);
    let names: Vec<&str> = drawn
        .lines()
        .skip(1)
        .take(7)
        .filter_map(|l| l.split_whitespace().nth(2))
        .collect();
    assert_eq!(
        names,
        [
            "minimist",
            "left-pad",
            "old-crate",
            "quiet-one",
            "solo",
            "react",
            "elsewhere"
        ]
    );
    assert!(
        drawn.trim_end().ends_with("known vulnerability."),
        "{drawn}"
    );
}

#[test]
fn behind_says_how_far_and_how_long_and_fail_on_counts_from_the_top() {
    let deps = reference();
    let minimist = deps
        .packages
        .iter()
        .find(|d| d.name == "minimist")
        .expect("minimist");
    assert_eq!(behind(minimist), "2 majors, 13 months");
    assert_eq!(at_or_above(&deps, DepPriority::Act), 2);
    assert_eq!(at_or_above(&deps, DepPriority::Plan), 3);
}

#[test]
fn gathering_keeps_catalog_packages_and_drops_crates_a_workspace_takes_from_git() {
    let files: Vec<(String, Vec<u8>)> = [
        (
            "Cargo.toml",
            "[workspace]\nmembers = ['app']\n[workspace.dependencies]\nserde = '1'\nlocal-fork = { git = 'https://example.com/fork' }\n",
        ),
        (
            "app/Cargo.toml",
            "[package]\nname = 'app'\n[dependencies]\nserde = { workspace = true }\nlocal-fork = { workspace = true }\n",
        ),
        ("web/package.json", r#"{"dependencies":{"react":"catalog:"}}"#),
        (
            "pnpm-lock.yaml",
            "---\nlockfileVersion: '9.0'\nimporters:\n  .:\n    configDependencies: {}\n---\nlockfileVersion: '9.0'\nimporters:\n  web:\n    dependencies:\n      react:\n        specifier: 'catalog:'\n        version: 19.3.0\n",
        ),
    ]
    .into_iter()
    .map(|(path, text)| (path.to_string(), text.as_bytes().to_vec()))
    .collect();
    let (deps, _) = crate::gather::dependencies(
        &files,
        || Err("not read".into()),
        None,
        Err("offline".into()),
        1_765_000_000,
        None,
    );
    let listed: Vec<(&str, &str, Option<&str>)> = deps
        .packages
        .iter()
        .map(|d| (d.name.as_str(), d.wanted.as_str(), d.resolved.as_deref()))
        .collect();
    assert_eq!(
        listed,
        vec![("serde", "1", None), ("react", "catalog:", Some("19.3.0"))]
    );
}
