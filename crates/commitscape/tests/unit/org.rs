#![allow(clippy::expect_used)]
#![allow(clippy::indexing_slicing)]

use std::io::Read;
use std::process::Command;

use super::*;
use crate::Local;

const ANCHOR: i64 = 1_706_745_600;

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn offline() -> Common {
    Common {
        max_changeset_size: None,
        coupling_support: None,
        local: Local {
            cache_dir: None,
            cache_key: None,
            no_cache: true,
            offline: true,
            anchor: Some(ANCHOR),
        },
    }
}

fn two_clones() -> tempfile::TempDir {
    let dir = tempfile::tempdir().expect("a temporary directory");
    for name in ["tags", "ownership"] {
        let fixture = root().join("fixtures").join(name);
        assert!(
            fixture.exists(),
            "fixture {name} is missing: run `cargo xtask fixtures --force`"
        );
        let done = Command::new("git")
            .args(["clone", "--quiet"])
            .arg(&fixture)
            .arg(dir.path().join(name))
            .status()
            .expect("git");
        assert!(done.success());
    }
    std::fs::create_dir(dir.path().join("notes")).expect("a folder");
    std::fs::write(dir.path().join("README"), "not a repository").expect("a file");
    dir
}

fn overview(dir: &Path) -> Org {
    let common = offline();
    Org {
        owner: "fixtures".to_string(),
        read_at: common.anchor(),
        rows: in_folder(dir)
            .expect("listed")
            .iter()
            .map(|t| row(t, &common))
            .collect(),
    }
}

#[test]
fn a_folder_counts_each_subfolder_that_is_a_repository_and_reads_each_from_its_history() {
    let dir = two_clones();
    let org = overview(dir.path());
    let names: Vec<&str> = org.rows.iter().map(|r| r.name.as_str()).collect();
    assert_eq!(names, ["ownership", "tags"]);
    for row in &org.rows {
        assert!(row.built, "{}", row.name);
        let vitals = row.vitals.as_ref().expect("vitals");
        assert_eq!(vitals.anchor, ANCHOR);
        assert_eq!(vitals.months.len(), 24);
        assert_eq!(
            (row.private, row.archived, row.pushed_at),
            (None, None, None)
        );
        assert!(!row.people.is_empty(), "{}", row.name);
        assert!(row.people.len() <= org::PEOPLE_MAX);
    }
    let text = serde_json::to_string(&org).expect("JSON");
    assert!(!text.contains('@'), "no email address: {text}");
}

#[test]
fn the_json_is_the_org_bundle() {
    let dir = two_clones();
    let drawn = serde_json::to_string_pretty(&bundle(&overview(dir.path()))).expect("JSON") + "\n";
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/unit/org.json");
    if std::env::var_os("COMMITSCAPE_UPDATE_SNAPSHOTS").is_some() {
        std::fs::write(path, &drawn).expect("written");
        return;
    }
    let held = std::fs::read_to_string(path).expect("the snapshot");
    assert_eq!(drawn, held, "\n{drawn}");
}

#[test]
fn a_shared_org_opens_with_its_key_as_the_site_reads_it() {
    let dir = two_clones();
    let plain = crate::gzip(bundle(&overview(dir.path())).to_string().as_bytes()).expect("gzipped");
    let locked = share::lock(&[3; 32], &[5; 12], &plain).expect("locked");
    let opened = share::unlock(&[3; 32], &locked).expect("unlocked");
    let mut json = String::new();
    flate2::read::GzDecoder::new(&opened[..])
        .read_to_string(&mut json)
        .expect("gunzipped");
    let back: Value = serde_json::from_str(&json).expect("JSON");
    assert_eq!(back["kind"], "org");
    assert_eq!(back["org"]["owner"], "fixtures");
    assert_eq!(back["org"]["read_at"], ANCHOR);
    let rows = back["org"]["rows"].as_array().expect("rows");
    assert_eq!(rows.len(), 2);
    let mut keys: Vec<&String> = rows[0].as_object().expect("a row").keys().collect();
    keys.sort_unstable();
    assert_eq!(
        keys,
        [
            "archived",
            "built",
            "elephant",
            "name",
            "people",
            "private",
            "pushed_at",
            "remote",
            "vitals"
        ]
    );
    assert_eq!(rows[0]["vitals"]["anchor"], ANCHOR);
    assert!(rows.iter().all(|r| r["built"] == true));
}

#[test]
fn a_list_is_read_from_commas_or_a_file_once_each() {
    let names = |ts: Vec<Target>| -> Vec<String> {
        ts.iter()
            .filter_map(|t| t.remote.as_ref().map(|r| format!("{}/{}", r.owner, r.name)))
            .collect()
    };
    let given = listed("acme/rockets, https://github.com/acme/fuel,acme/rockets").expect("listed");
    assert_eq!(names(given), ["acme/rockets", "acme/fuel"]);
    let dir = tempfile::tempdir().expect("a temporary directory");
    let file = dir.path().join("repos.txt");
    std::fs::write(&file, "# ours\nacme/rockets\n\nacme/engines\n").expect("written");
    let from_file = listed(file.to_str().expect("a path")).expect("listed");
    assert_eq!(names(from_file), ["acme/rockets", "acme/engines"]);
    assert!(listed("not a repo").is_err());
    let targets = listed("acme/a,acme/b").expect("listed");
    assert_eq!(owner_of(&targets, None), "acme");
    let mixed = listed("acme/a,other/b").expect("listed");
    assert_eq!(owner_of(&mixed, None), "repositories");
}

#[test]
fn a_remote_offline_is_left_unread_with_github_facts_kept() {
    let remote = Remote::parse("https://github.com/acme/rockets").expect("a remote");
    let state = RepoState {
        remote: remote.clone(),
        private: true,
        archived: true,
        pushed_at: Some(ANCHOR - 3 * DAY),
    };
    let r = row(&of_remote(remote, Some(state)), &offline());
    assert!(!r.built);
    assert_eq!(r.vitals, None);
    assert_eq!(r.remote.as_deref(), Some("acme/rockets"));
    assert_eq!((r.private, r.archived), (Some(true), Some(true)));
    let org = Org {
        owner: "acme".into(),
        read_at: ANCHOR,
        rows: vec![r],
    };
    let drawn = table(&org);
    assert!(drawn.contains("acme/rockets (private)"), "{drawn}");
    assert!(drawn.contains("Archived"), "{drawn}");
    assert!(drawn.contains("pushed 3 days ago"), "{drawn}");
    assert!(drawn.contains("1 repository was not read"), "{drawn}");
}

#[test]
fn the_table_has_a_row_per_repository_under_its_columns() {
    let dir = two_clones();
    let drawn = table(&overview(dir.path()));
    let lines: Vec<&str> = drawn.lines().collect();
    assert!(lines[0].starts_with("Repository"), "{drawn}");
    for column in [
        "Status",
        "Maintainers",
        "Bus Factor",
        "Busiest 20%",
        "Owner gone",
        "Commits, 90 days",
        "Last commit",
    ] {
        assert!(lines[0].contains(column), "{column}: {drawn}");
    }
    assert!(lines[2].starts_with("ownership"), "{drawn}");
    assert!(lines[3].starts_with("tags"), "{drawn}");
    assert_eq!(lines.len(), 4, "{drawn}");
}
