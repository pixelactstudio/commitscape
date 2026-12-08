#![allow(clippy::expect_used)]
#![allow(clippy::indexing_slicing)]

use std::io::Read;
use std::path::PathBuf;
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

fn gunzip(path: &std::path::Path) -> serde_json::Value {
    let bytes = std::fs::read(path).expect("the file was written");
    let mut json = String::new();
    flate2::read::GzDecoder::new(bytes.as_slice())
        .read_to_string(&mut json)
        .expect("gzipped");
    serde_json::from_str(&json).expect("JSON")
}

fn report_data(args: &[&str]) -> serde_json::Value {
    report_of("ownership", args)
}

fn report_of(name: &str, args: &[&str]) -> serde_json::Value {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let out = dir.path().join("report.json.gz");
    let run = Command::new(env!("CARGO_BIN_EXE_commitscape"))
        .env("COMMITSCAPE_TELEMETRY", "0")
        .args(["report", "--no-cache", "--offline", "--window", "all"])
        .args(args)
        .arg("--out")
        .arg(&out)
        .arg(fixture(name))
        .output()
        .expect("running commitscape");
    assert!(
        run.status.success(),
        "{}",
        String::from_utf8_lossy(&run.stderr)
    );
    gunzip(&out)
}

#[test]
fn a_report_for_the_site_names_people_but_holds_no_address() {
    let local = report_data(&[]);
    assert!(local.to_string().contains("alice@example.com"));
    let hosted = report_data(&["--no-emails"]);
    let text = hosted.to_string();
    assert!(text.contains("Alice Example"), "people are named");
    for address in [
        "@example.com",
        "@Example.COM",
        "@work.example.org",
        "noreply",
    ] {
        assert!(!text.contains(address), "{address} leaked");
    }
    assert!(hosted["data"]["/api/commits?"]["people"][0]["emails"]
        .as_array()
        .is_some_and(Vec::is_empty));
}

#[test]
fn a_report_holds_its_vitals() {
    let report = report_data(&["--no-emails"]);
    let vitals = &report["data"]["/api/vitals?"];
    assert!(vitals["status"].is_string(), "{vitals}");
    assert_eq!(vitals["months"].as_array().map(Vec::len), Some(24));
    assert_eq!(vitals["anchor"], report["meta"]["anchor"]);
}

#[test]
fn a_report_says_who_does_the_work_without_an_address() {
    let report = report_data(&["--no-emails", "--anchor", "1706745600"]);
    let affiliation = &report["data"]["/api/affiliation?"];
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
fn without_lines_the_report_says_they_were_not_counted() {
    let counted = report_data(&[]);
    assert_eq!(counted["meta"]["lines"], "counted");
    let left_out = report_data(&["--no-lines"]);
    assert_eq!(left_out["meta"]["lines"], "off");
    assert_eq!(
        left_out["data"]["/api/commits?"]["added"][0],
        serde_json::Value::Null
    );
}

#[test]
fn the_commit_list_can_go_to_its_own_file() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let commits = dir.path().join("commits.json.gz");
    let apart = report_data(&[
        "--no-emails",
        "--commits-out",
        commits.to_str().expect("UTF-8"),
    ]);
    assert!(apart["data"].get("/api/commits?").is_none());
    let list = gunzip(&commits);
    let inside = report_data(&["--no-emails"]);
    assert_eq!(list, inside["data"]["/api/commits?"]);
    assert!(inside.get("cards").is_none());
}

#[test]
fn addresses_given_one_login_are_one_person_shown_with_it() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let accounts = dir.path().join("accounts.json");
    std::fs::write(&accounts, r#"{"Bob@Example.com": "carol"}"#).expect("written");
    let before = report_data(&["--no-emails"]);
    let after = report_data(&[
        "--no-emails",
        "--accounts",
        accounts.to_str().expect("UTF-8"),
    ]);
    let people = |r: &serde_json::Value| -> Vec<(String, Option<String>, u64)> {
        r["data"]["/api/people?window=all"]["people"]
            .as_array()
            .expect("people")
            .iter()
            .map(|p| {
                (
                    p["person"]["name"].as_str().unwrap_or("").to_string(),
                    p["person"]["login"].as_str().map(str::to_string),
                    p["commits"].as_u64().unwrap_or(0),
                )
            })
            .collect()
    };
    assert_eq!(people(&before).len(), 3);
    let joined = people(&after);
    assert_eq!(joined.len(), 2);
    assert!(joined.contains(&("Bob Example".to_string(), Some("carol".to_string()), 11)));
    assert!(!after.to_string().contains("@example.com"));
}

#[test]
fn an_address_whose_local_part_is_a_login_from_the_accounts_file_joins_that_person() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let accounts = dir.path().join("accounts.json");
    std::fs::write(&accounts, r#"{"alice@example.com": "bob"}"#).expect("written");
    let after = report_data(&["--accounts", accounts.to_str().expect("UTF-8")]);
    let people = after["data"]["/api/people?window=all"]["people"]
        .as_array()
        .expect("people")
        .clone();
    assert_eq!(people.len(), 2);
    let joined = people
        .iter()
        .find(|p| p["person"]["login"] == "bob")
        .expect("the person with the login");
    assert_eq!(joined["commits"], 16);
    let id = joined["person"]["id"].as_u64().expect("an id");
    let person = &after["data"][format!("/api/person?id={id}&window=all").as_str()];
    let traits = person["traits"].as_array().expect("traits");
    assert!(traits.iter().any(|t| t == "same_login"), "{traits:?}");
}

#[test]
fn the_commit_list_says_a_commit_with_no_counted_change_was_not_counted() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let out = dir.path().join("lines.json.gz");
    let run = Command::new(env!("CARGO_BIN_EXE_commitscape"))
        .env("COMMITSCAPE_TELEMETRY", "0")
        .args([
            "report",
            "--no-cache",
            "--offline",
            "--window",
            "all",
            "--out",
        ])
        .arg(&out)
        .arg(fixture("lines"))
        .output()
        .expect("running commitscape");
    assert!(
        run.status.success(),
        "{}",
        String::from_utf8_lossy(&run.stderr)
    );
    let report = gunzip(&out);
    let list = &report["data"]["/api/commits?"];
    let row = |subject: &str| {
        let at = list["subjects"]
            .as_array()
            .expect("subjects")
            .iter()
            .position(|s| s == subject)
            .expect("the commit is listed");
        (list["added"][at].clone(), list["removed"][at].clone())
    };
    assert_eq!(row("add the app"), (10.into(), 0.into()));
    assert_eq!(row("trim and bump"), (0.into(), 2.into()));
    assert_eq!(
        row("add sixty files"),
        (serde_json::Value::Null, serde_json::Value::Null)
    );
}

#[test]
fn a_report_counts_the_branch_checked_out_and_says_what_it_left_out() {
    let report = report_of("stray", &["--no-emails", "--anchor", "1704499200"]);
    assert_eq!(report["stats"]["commits"], 4);
    assert_eq!(report["stats"]["people"], 2);
    let overview = &report["data"]["/api/overview?window=all"];
    let totals = &overview["totals"];
    assert_eq!(totals["commits"], 4);
    assert_eq!(totals["merges"], 0);
    assert_eq!(totals["people"], 2);
    assert_eq!(totals["off_mainline_commits"], 2);
    assert_eq!(totals["off_mainline_people"], 1);
    let people: Vec<(&str, u64)> = report["data"]["/api/people?window=all"]["people"]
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
    let list = &report["data"]["/api/commits?"];
    let on: Vec<(&str, bool)> = list["subjects"]
        .as_array()
        .expect("subjects")
        .iter()
        .zip(list["mainline"].as_array().expect("mainline"))
        .map(|(s, m)| (s.as_str().unwrap_or(""), m.as_bool().unwrap_or(false)))
        .collect();
    assert_eq!(
        on,
        vec![
            ("notes 3", true),
            ("main 4", true),
            ("notes 3", false),
            ("wip 2", false),
            ("main 1", true),
            ("main 0", true),
        ]
    );
}
