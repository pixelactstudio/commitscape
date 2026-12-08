#![allow(clippy::expect_used)]

use commitscape_report::sections::deps::{DepStatus, Dependencies, Dependency, DepsGitHub};

use super::{markdown, summary, table};

const NOW: i64 = 1_765_000_000;
const DAY: i64 = 86_400;

fn dep(name: &str, status: DepStatus) -> Dependency {
    Dependency {
        ecosystem: "npm".into(),
        name: name.into(),
        wanted: "^1.0.0".into(),
        resolved: Some("1.2.0".into()),
        dev: false,
        manifests: vec!["package.json".into()],
        latest: Some("1.3.0".into()),
        latest_at: Some(NOW - 30 * DAY),
        deprecated: false,
        repo: Some(format!("acme/{name}")),
        archived: Some(false),
        last_commit: Some(NOW - 5 * DAY),
        maintainers: Some(2),
        bus_factor: Some(2),
        sampled: false,
        status,
    }
}

fn reference() -> Dependencies {
    let retired = Dependency {
        deprecated: true,
        ..dep("left-pad", DepStatus::Retired)
    };
    let abandoned = Dependency {
        ecosystem: "cargo".into(),
        latest_at: Some(NOW - 800 * DAY),
        last_commit: None,
        maintainers: Some(0),
        bus_factor: Some(0),
        wanted: "0.1 || 0.2".into(),
        resolved: None,
        ..dep("old-crate", DepStatus::Abandoned)
    };
    let alone = Dependency {
        sampled: true,
        maintainers: Some(1),
        bus_factor: Some(1),
        ..dep("solo", DepStatus::OnePerson)
    };
    let unknown = Dependency {
        repo: None,
        archived: None,
        last_commit: None,
        maintainers: None,
        bus_factor: None,
        ..dep("elsewhere", DepStatus::Unknown)
    };
    Dependencies {
        read_at: NOW,
        github: DepsGitHub::Read,
        manifests: vec!["Cargo.toml".into(), "package.json".into()],
        packages: vec![
            dep("react", DepStatus::Healthy),
            unknown,
            alone,
            abandoned,
            retired,
            dep("quiet-one", DepStatus::Quiet),
        ],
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
    deps.packages.retain(|d| !d.status.flagged());
    deps.github = DepsGitHub::NotAsked;
    let drawn = markdown(&deps, NOW, true);
    assert!(
        drawn.starts_with("**Dependency watch.** No dependency is flagged among 3 direct dependencies. GitHub was not asked"),
        "{drawn}"
    );
    assert!(!drawn.contains("| Dependency |"), "{drawn}");
}

#[test]
fn the_summary_counts_each_flagged_status() {
    assert_eq!(
        summary(&reference()),
        "3 of 6 direct dependencies are flagged: 1 retired, 1 abandoned, 1 one person."
    );
}

#[test]
fn the_table_groups_by_status_and_ends_with_the_summary() {
    let drawn = table(&reference(), NOW, false);
    let names: Vec<&str> = drawn
        .lines()
        .skip(1)
        .take(6)
        .filter_map(|l| l.split_whitespace().nth(2))
        .collect();
    assert_eq!(
        names,
        [
            "left-pad",
            "old-crate",
            "solo",
            "quiet-one",
            "react",
            "elsewhere"
        ]
    );
    assert!(drawn.trim_end().ends_with("one person."), "{drawn}");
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
    let (deps, _) = crate::gather::dependencies(&files, None, Err("offline".into()), 1_765_000_000);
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
