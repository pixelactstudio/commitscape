#![allow(clippy::expect_used)]
#![allow(clippy::indexing_slicing)]

use std::path::{Path, PathBuf};
use std::process::Command;

fn fixture(name: &str) -> PathBuf {
    let repo = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../fixtures")
        .join(name);
    assert!(
        repo.exists(),
        "fixture {name} is missing: run `cargo xtask fixtures --force`"
    );
    repo
}

fn commitscape(args: &[&str], repo: &Path) -> String {
    let run = Command::new(env!("CARGO_BIN_EXE_commitscape"))
        .env("COMMITSCAPE_TELEMETRY", "0")
        .args(args)
        .arg(repo)
        .output()
        .expect("running commitscape");
    assert!(
        run.status.success(),
        "{}",
        String::from_utf8_lossy(&run.stderr)
    );
    String::from_utf8_lossy(&run.stdout).into_owned()
}

struct Built {
    _dir: tempfile::TempDir,
    out: PathBuf,
}

impl Built {
    fn text(&self, file: &str) -> String {
        std::fs::read_to_string(self.out.join(file)).expect("written")
    }

    fn meta(&self) -> serde_json::Value {
        serde_json::from_str(&self.text("meta.json")).expect("JSON")
    }

    fn commits(&self) -> Vec<Vec<String>> {
        self.text("commits.tsv")
            .lines()
            .map(|l| l.split('\t').map(str::to_string).collect())
            .collect()
    }
}

fn built(name: &str, args: &[&str]) -> Built {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let out = dir.path().join("out");
    let at = out.to_str().expect("UTF-8").to_string();
    let mut all = vec!["build", "--no-cache", "--offline", "--out", at.as_str()];
    all.extend_from_slice(args);
    commitscape(&all, &fixture(name));
    Built { _dir: dir, out }
}

fn got(name: &str, answer: &str, args: &[&str]) -> serde_json::Value {
    let mut all = vec!["get", answer, "--no-cache", "--offline"];
    all.extend_from_slice(args);
    serde_json::from_str(&commitscape(&all, &fixture(name))).expect("JSON")
}

fn people(meta: &serde_json::Value) -> Vec<(String, Option<String>, u64)> {
    meta["people"]
        .as_array()
        .expect("people")
        .iter()
        .map(|p| {
            (
                p["name"].as_str().unwrap_or("").to_string(),
                p["login"].as_str().map(str::to_string),
                p["commits"].as_u64().unwrap_or(0),
            )
        })
        .collect()
}

#[test]
fn a_build_names_people_but_holds_no_address() {
    let b = built("ownership", &[]);
    let text = format!("{}{}", b.text("meta.json"), b.text("sections.json"));
    assert!(text.contains("Alice Example"), "people are named");
    for address in [
        "@example.com",
        "@Example.COM",
        "@work.example.org",
        "noreply",
    ] {
        assert!(!text.contains(address), "{address} leaked");
    }
}

#[test]
fn the_vitals_answer_holds_two_years_of_months() {
    let vitals = got("ownership", "/api/vitals", &["--anchor", "1706745600"]);
    assert!(vitals["status"].is_string(), "{vitals}");
    assert_eq!(vitals["months"].as_array().map(Vec::len), Some(24));
    assert_eq!(vitals["anchor"], 1_706_745_600);
}

#[test]
fn affiliation_says_who_does_the_work_without_an_address() {
    let affiliation = got("ownership", "/api/affiliation", &["--anchor", "1706745600"]);
    assert!(
        affiliation["commits"].as_u64().is_some_and(|n| n > 0),
        "{affiliation}"
    );
    assert!(
        affiliation["personal_commits"]
            .as_u64()
            .is_some_and(|n| n > 0),
        "{affiliation}"
    );
    assert!(!affiliation.to_string().contains('@'), "{affiliation}");
}

#[test]
fn without_lines_the_build_says_they_were_not_counted() {
    assert_eq!(built("ownership", &[]).meta()["meta"]["lines"], "counted");
    let left_out = built("ownership", &["--no-lines"]);
    assert_eq!(left_out.meta()["meta"]["lines"], "off");
    assert!(left_out
        .commits()
        .iter()
        .all(|c| c[11] == "\\N" && c[12] == "\\N"));
}

#[test]
fn addresses_given_one_login_are_one_person_shown_with_it() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let accounts = dir.path().join("accounts.json");
    std::fs::write(&accounts, r#"{"Bob@Example.com": "carol"}"#).expect("written");
    let before = built("ownership", &[]);
    let after = built(
        "ownership",
        &["--accounts", accounts.to_str().expect("UTF-8")],
    );
    assert_eq!(people(&before.meta()).len(), 3);
    let joined = people(&after.meta());
    assert_eq!(joined.len(), 2);
    assert!(joined.contains(&("Bob Example".to_string(), Some("carol".to_string()), 11)));
    assert!(!after.text("meta.json").contains("@example.com"));
}

#[test]
fn an_address_whose_local_part_is_a_login_from_the_accounts_file_joins_that_person() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let accounts = dir.path().join("accounts.json");
    std::fs::write(&accounts, r#"{"alice@example.com": "bob"}"#).expect("written");
    let after = built(
        "ownership",
        &["--accounts", accounts.to_str().expect("UTF-8")],
    );
    let joined = people(&after.meta());
    assert_eq!(joined.len(), 2);
    let bob = joined
        .iter()
        .find(|p| p.1.as_deref() == Some("bob"))
        .expect("the person with the login");
    assert_eq!(bob.2, 16);
}

fn summed(cell: &str) -> Option<u64> {
    let found: Vec<u64> = cell
        .trim_matches(|ch| ch == '{' || ch == '}')
        .split(',')
        .filter_map(|n| n.parse::<u64>().ok())
        .collect();
    (!found.is_empty()).then(|| found.iter().sum())
}

#[test]
fn a_commit_with_no_counted_change_has_no_lines() {
    let b = built("lines", &[]);
    let commits = b.commits();
    let row = |subject: &str| {
        let c = commits
            .iter()
            .find(|c| c[8] == subject)
            .expect("the commit is listed");
        (summed(&c[11]), summed(&c[12]))
    };
    assert_eq!(row("add the app"), (Some(10), Some(0)));
    assert_eq!(row("trim and bump"), (Some(0), Some(2)));
    assert_eq!(row("add sixty files"), (None, None));
}

#[test]
fn answers_count_the_branch_checked_out_and_say_what_they_left_out() {
    let anchor = ["--anchor", "1704499200"];
    let stats = got("stray", "/api/stats", &anchor);
    assert_eq!(stats["commits"], 4);
    assert_eq!(stats["people"], 2);
    let overview = got("stray", "/api/overview?window=all", &anchor);
    let totals = &overview["totals"];
    assert_eq!(totals["commits"], 4);
    assert_eq!(totals["merges"], 0);
    assert_eq!(totals["people"], 2);
    assert_eq!(totals["off_mainline_commits"], 2);
    assert_eq!(totals["off_mainline_people"], 1);
    let listed = got("stray", "/api/people?window=all", &anchor);
    let people: Vec<(&str, u64)> = listed["people"]
        .as_array()
        .expect("people")
        .iter()
        .map(|p| {
            (
                p["person"]["name"].as_str().unwrap_or(""),
                p["commits"].as_u64().unwrap_or(0),
            )
        })
        .collect();
    assert_eq!(people, vec![("Alice Example", 3), ("Bob Example", 1)]);
    let b = built("stray", &[]);
    let mut on: Vec<(String, bool)> = b
        .commits()
        .iter()
        .map(|c| (c[8].clone(), c[6].parse::<u8>().unwrap_or(0) & 8 != 0))
        .collect();
    on.sort();
    assert_eq!(
        on,
        vec![
            ("main 0".to_string(), true),
            ("main 1".to_string(), true),
            ("main 4".to_string(), true),
            ("notes 3".to_string(), false),
            ("notes 3".to_string(), true),
            ("wip 2".to_string(), false),
        ]
    );
}
