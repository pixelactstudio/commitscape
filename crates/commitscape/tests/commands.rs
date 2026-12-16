#![allow(clippy::expect_used)]
#![allow(clippy::indexing_slicing)]

use std::path::PathBuf;
use std::process::{Command, Stdio};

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

fn commitscape() -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_commitscape"));
    command
        .env("COMMITSCAPE_SITE", "http://127.0.0.1:9")
        .env("COMMITSCAPE_TELEMETRY", "0")
        .stdin(Stdio::null());
    command
}

#[test]
fn signatures_lists_each_address_after_the_mailmap_most_commits_first() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let out = dir.path().join("signatures.json");
    let run = commitscape()
        .args(["signatures", "--no-cache", "--out"])
        .arg(&out)
        .arg(fixture("ownership"))
        .output()
        .expect("running commitscape");
    assert!(
        run.status.success(),
        "{}",
        String::from_utf8_lossy(&run.stderr)
    );
    let list: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&out).expect("written")).expect("JSON");
    let rows: Vec<(&str, &str, u64)> = list
        .as_array()
        .expect("an array")
        .iter()
        .map(|r| {
            (
                r["email"].as_str().unwrap_or(""),
                r["name"].as_str().unwrap_or(""),
                r["commits"].as_u64().unwrap_or(0),
            )
        })
        .collect();
    assert_eq!(
        rows,
        vec![
            ("alice@example.com", "Alice Example", 10),
            ("bob@example.com", "Bob Example", 6),
            ("90210+carol@users.noreply.github.com", "Carol", 3),
            ("carol@users.noreply.github.com", "Carol", 2),
        ]
    );
    let newest = Command::new("git")
        .args(["log", "-1", "--format=%H", "--author=bob@example.com"])
        .current_dir(fixture("ownership"))
        .output()
        .expect("git");
    assert_eq!(
        list[1]["sha"].as_str(),
        Some(String::from_utf8_lossy(&newest.stdout).trim())
    );
}

#[test]
fn sharing_with_nobody_to_answer_needs_yes() {
    for args in [vec![], vec!["share"]] {
        let run = commitscape()
            .args(&args)
            .args(["--no-cache"])
            .arg(fixture("ownership"))
            .output()
            .expect("running commitscape");
        let said = String::from_utf8_lossy(&run.stderr);
        assert!(!run.status.success(), "{args:?}");
        assert!(said.contains("No email addresses"), "{said}");
        assert!(said.contains("pass --yes"), "{said}");
        assert!(run.stdout.is_empty());
    }
}

fn events(path: &std::path::Path) -> Vec<serde_json::Value> {
    std::fs::read_to_string(path)
        .expect("events were written")
        .lines()
        .map(|l| serde_json::from_str(l).expect("one JSON object per line"))
        .collect()
}

fn named<'a>(events: &'a [serde_json::Value], span: &str) -> &'a serde_json::Value {
    events
        .iter()
        .find(|e| e["span"] == span)
        .expect("the step was recorded")
}

#[test]
fn build_writes_one_timed_line_per_step_and_a_spent_budget_leaves_lines_for_later() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let cache = dir.path().join("cache");
    let export = |budget: &str, file: &str| {
        let written = dir.path().join(file);
        let run = commitscape()
            .args([
                "build",
                "--offline",
                "--lines-budget",
                budget,
                "--cache-dir",
            ])
            .arg(&cache)
            .arg("--events")
            .arg(&written)
            .arg("--out")
            .arg(dir.path().join("export"))
            .arg(fixture("lines"))
            .output()
            .expect("running commitscape");
        assert!(
            run.status.success(),
            "{}",
            String::from_utf8_lossy(&run.stderr)
        );
        (
            events(&written),
            String::from_utf8_lossy(&run.stderr).into_owned(),
        )
    };

    let (first, said) = export("0", "first.jsonl");
    for span in ["load", "head_pass", "line_pass", "export"] {
        let e = named(&first, span);
        let (start, end) = (e["start_ms"].as_u64(), e["end_ms"].as_u64());
        assert!(start.is_some_and(|s| end.is_some_and(|e| s <= e)), "{e}");
        assert!(e["fields"].is_object(), "{e}");
    }
    assert_eq!(named(&first, "line_pass")["fields"]["left"], 6);
    assert_eq!(named(&first, "line_pass")["fields"]["counted"], 0);
    assert!(said.contains("not counted yet for 6 commits"), "{said}");

    let (second, said) = export("600", "second.jsonl");
    let lines = &named(&second, "line_pass")["fields"];
    assert_eq!((&lines["counted"], &lines["left"]), (&6.into(), &0.into()));
    assert_eq!(named(&second, "mainline")["fields"]["reachable"], 7);
    assert_eq!(named(&second, "load")["fields"]["freshness"], "warm");
    assert!(!said.contains("not counted yet"), "{said}");
}

#[test]
fn signatures_records_its_steps_only_when_asked() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let out = dir.path().join("signatures.json");
    let written = dir.path().join("events.jsonl");
    let run = commitscape()
        .args(["signatures", "--no-cache", "--events"])
        .arg(&written)
        .arg("--out")
        .arg(&out)
        .arg(fixture("ownership"))
        .output()
        .expect("running commitscape");
    assert!(run.status.success());
    assert!(events(&written).iter().any(|e| e["span"] == "signatures"));
    let quiet = dir.path().join("quiet.json");
    let run = commitscape()
        .args(["signatures", "--no-cache", "--out"])
        .arg(&quiet)
        .arg(fixture("ownership"))
        .output()
        .expect("running commitscape");
    assert!(run.status.success());
    let files: Vec<_> = std::fs::read_dir(dir.path())
        .expect("listing")
        .filter_map(|e| e.ok().map(|e| e.file_name()))
        .collect();
    assert_eq!(files.len(), 3, "{files:?}");
}

#[test]
fn gather_with_no_token_writes_null_responses_and_asks_nobody() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let repo = dir.path().join("rocket");
    let git = |args: &[&std::ffi::OsStr]| {
        let done = Command::new("git").args(args).output().expect("git");
        assert!(
            done.status.success(),
            "{}",
            String::from_utf8_lossy(&done.stderr)
        );
    };
    git(&[
        "clone".as_ref(),
        "--quiet".as_ref(),
        fixture("tags").as_os_str(),
        repo.as_os_str(),
    ]);
    git(&[
        "-C".as_ref(),
        repo.as_os_str(),
        "remote".as_ref(),
        "set-url".as_ref(),
        "origin".as_ref(),
        "https://github.com/acme/rocket.git".as_ref(),
    ]);
    let no_gh = dir.path().join("bin");
    std::fs::create_dir_all(&no_gh).expect("an empty folder");
    let out = dir.path().join("gathered.json");
    let run = commitscape()
        .env_remove("GITHUB_TOKEN")
        .env_remove("GH_TOKEN")
        .env("PATH", &no_gh)
        .args(["gather", "--out"])
        .arg(&out)
        .arg(&repo)
        .output()
        .expect("running commitscape");
    let said = String::from_utf8_lossy(&run.stderr);
    assert!(run.status.success(), "{said}");
    assert!(said.contains("github: not_asked"), "{said}");
    let written: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&out).expect("written")).expect("JSON");
    assert_eq!(written["/api/responses?"], serde_json::Value::Null);
    let deps = &written["/api/deps?"];
    assert_eq!(deps["github"], "not_asked");
    assert_eq!(deps["packages"], serde_json::json!([]));
    assert_eq!(written["/api/codeowners/file?"], serde_json::Value::Null);
    let signals = &written["/api/signals?"];
    assert!(signals["scorecard"].is_null(), "{signals}");
    assert!(signals["community"].is_null(), "{signals}");
    assert!(signals["stars"].is_null(), "{signals}");
    assert_eq!(signals["dependents"], serde_json::json!([]));
    let parts: Vec<&str> = signals["unavailable"]
        .as_array()
        .map(|a| a.iter().filter_map(|u| u["part"].as_str()).collect())
        .unwrap_or_default();
    for part in ["scorecard", "community", "stars", "forks"] {
        assert!(parts.contains(&part), "{signals}");
    }
    assert_eq!(written.as_object().map(|o| o.len()), Some(4), "{written}");
}

#[test]
fn codeowners_check_fails_on_a_stale_file_and_passes_after_out() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let file = dir.path().join(".github").join("CODEOWNERS");
    let codeowners = |extra: &[&str]| {
        commitscape()
            .args([
                "codeowners",
                "--no-cache",
                "--window",
                "all",
                "--anchor",
                "1705798800",
                "--out",
            ])
            .arg(&file)
            .args(extra)
            .arg(fixture("ownership"))
            .output()
            .expect("running commitscape")
    };
    let missing = codeowners(&["--check"]);
    assert_eq!(missing.status.code(), Some(1));
    let wrote = codeowners(&[]);
    assert!(
        wrote.status.success(),
        "{}",
        String::from_utf8_lossy(&wrote.stderr)
    );
    let text = std::fs::read_to_string(&file).expect("written");
    assert!(text.contains("/alpha/ alice@example.com"), "{text}");
    assert!(text.contains("named by their email address"), "{text}");
    let fresh = codeowners(&["--check"]);
    assert_eq!(
        fresh.status.code(),
        Some(0),
        "{}",
        String::from_utf8_lossy(&fresh.stderr)
    );
    std::fs::write(&file, text.replace("/alpha/", "/gamma/")).expect("changed");
    let stale = codeowners(&["--check"]);
    assert_eq!(stale.status.code(), Some(1));
    assert!(String::from_utf8_lossy(&stale.stderr).contains("--window all --out"));
}

const ANN: (&str, &str) = ("Ann", "ann@example.com");
const BOB: (&str, &str) = ("Bob", "bob@example.com");
const CAT: (&str, &str) = ("Cat", "123+cat@users.noreply.github.com");
const DAN: (&str, &str) = ("Dan", "dan@example.com");

struct Scripted {
    dir: std::path::PathBuf,
    clock: i64,
}

impl Scripted {
    fn git(&self, args: &[&str], who: (&str, &str)) {
        let date = format!("@{} +0000", self.clock);
        let out = Command::new("git")
            .current_dir(&self.dir)
            .args(args)
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_AUTHOR_NAME", who.0)
            .env("GIT_AUTHOR_EMAIL", who.1)
            .env("GIT_COMMITTER_NAME", who.0)
            .env("GIT_COMMITTER_EMAIL", who.1)
            .env("GIT_AUTHOR_DATE", &date)
            .env("GIT_COMMITTER_DATE", &date)
            .output()
            .expect("git");
        assert!(
            out.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
    }

    fn write(&self, path: &str, lines: &[String]) {
        let at = self.dir.join(path);
        std::fs::create_dir_all(at.parent().expect("a folder")).expect("a folder");
        std::fs::write(
            at,
            lines.iter().map(|l| format!("{l}\n")).collect::<String>(),
        )
        .expect("written");
    }

    fn commit(&mut self, who: (&str, &str), message: &str) {
        self.clock += 86_400;
        self.git(&["add", "-A"], who);
        self.git(&["commit", "-q", "-m", message], who);
    }
}

fn numbered(prefix: &str, n: usize) -> Vec<String> {
    (1..=n).map(|i| format!("{prefix}{i}")).collect()
}

fn pull_request(dir: &std::path::Path) -> std::path::PathBuf {
    let mut repo = Scripted {
        dir: dir.join("repo"),
        clock: 1_700_000_000,
    };
    std::fs::create_dir_all(&repo.dir).expect("a folder");
    repo.git(&["init", "-q", "-b", "main"], ANN);
    let mut engine = numbered("dan ", 5);
    repo.write("src/core/engine.rs", &engine);
    repo.commit(DAN, "engine");
    repo.clock += 300 * 86_400;
    let mut tests = Vec::new();
    let mut gone = Vec::new();
    for k in 1..=6 {
        engine.extend(numbered(&format!("ann {k}."), 4));
        tests.push(format!("test {k}"));
        gone.push(format!("gone {k}"));
        repo.write("src/core/engine.rs", &engine);
        repo.write("tests/engine_test.rs", &tests);
        repo.write("src/core/gone.rs", &gone);
        repo.commit(ANN, "engine and its test");
    }
    std::fs::remove_file(repo.dir.join("src/core/gone.rs")).expect("removed");
    repo.commit(ANN, "drop gone");
    let mut other = Vec::new();
    for k in 1..=5 {
        other.push(format!("bob {k}"));
        repo.write("src/core/other.rs", &other);
        repo.commit(BOB, "other");
    }
    engine.extend(numbered("cat ", 3));
    repo.write("src/core/engine.rs", &engine);
    repo.commit(CAT, "cat's lines");
    repo.git(&["checkout", "-q", "-b", "feature"], CAT);
    let changed: Vec<String> = engine
        .iter()
        .flat_map(|line| match line.as_str() {
            "dan 2" | "ann 2.1" | "ann 2.2" | "ann 2.3" | "ann 2.4" | "ann 3.1" | "ann 3.2"
            | "ann 3.3" | "ann 3.4" | "cat 1" => vec![format!("{line} changed")],
            "ann 5.4" => vec![line.clone(), "added".to_string()],
            _ => vec![line.clone()],
        })
        .collect();
    repo.write("src/core/engine.rs", &changed);
    repo.write("src/core/new.rs", &["new".to_string()]);
    repo.commit(CAT, "the pull request");
    repo.git(&["checkout", "-q", "main"], CAT);
    repo.dir
}

fn review(repo: &std::path::Path, extra: &[&str]) -> String {
    let run = commitscape()
        .args([
            "review",
            "--no-cache",
            "--offline",
            "--base",
            "main",
            "--head",
            "feature",
        ])
        .args(extra)
        .arg(repo)
        .env_remove("GITHUB_TOKEN")
        .env_remove("GH_TOKEN")
        .output()
        .expect("running commitscape");
    assert!(
        run.status.success(),
        "{}",
        String::from_utf8_lossy(&run.stderr)
    );
    String::from_utf8_lossy(&run.stdout).into_owned()
}

#[test]
fn review_suggests_who_wrote_the_lines_and_names_hotspots_and_left_out_partners() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let repo = pull_request(dir.path());
    let markdown = review(&repo, &["--author", "cat"]);
    let raw = review(&repo, &["--author", "@Cat", "--format", "json"]);
    assert_eq!(raw.matches("\"window\":").count(), 1, "{raw}");
    let json: serde_json::Value = serde_json::from_str(&raw).expect("JSON");
    let short = |key: &str| json[key].as_str().expect("a commit")[..7].to_string();
    let expected = format!(
        "### commitscape review\n\n\
         **Suggested reviewers**\n\n\
         - Ann: wrote 14 of the 16 lines this changes, and made 50% of the commits under `src/core/` in the last year\n\
         - Bob: made 36% of the commits under `src/core/` in the last year\n\n\
         **Hotspots touched**\n\n\
         Changed files that are large and changed often in the last year.\n\n\
         | File | Churn | Lines |\n|---|--:|--:|\n\
         | `src/core/engine.rs` | 8 | 32 |\n\n\
         **Usually changes with**\n\n\
         - `src/core/engine.rs` usually changes with `tests/engine_test.rs`, which this leaves alone: changed together in 6 of its 8 commits.\n\n\
         **Notes**\n\n\
         - Tests usually change with these files (6 of 8 commits, 75%), but none changed this time.\n\n\
         <sub>From the history up to `{}`, for the changes up to `{}`.</sub>\n",
        short("base"),
        short("head")
    );
    assert_eq!(markdown, expected);
    let table = review(&repo, &["--author", "cat", "--format", "table"]);
    assert!(table.starts_with("review of "), "{table}");
    assert!(table.contains("reviewers (2)"), "{table}");
    assert!(!table.contains("**Suggested reviewers**"), "{table}");

    assert_eq!(json["window"], "1y");
    assert_eq!(
        (json["files"].as_u64(), json["lines"].as_u64()),
        (Some(2), Some(16))
    );
    let reviewers = json["reviewers"].as_array().expect("reviewers");
    let names: Vec<&str> = reviewers
        .iter()
        .map(|r| r["person"]["name"].as_str().unwrap_or(""))
        .collect();
    assert_eq!(names, ["Ann", "Bob"]);
    let ann = &reviewers[0];
    assert_eq!(ann["person"]["login"], serde_json::Value::Null);
    assert_eq!(
        (ann["lines"].as_u64(), ann["commits"].as_u64()),
        (Some(14), Some(7))
    );
    assert_eq!(ann["share"], 0.688);
    assert_eq!(
        (ann["folder"].as_str(), ann["folder_share"].as_f64()),
        (Some("src/core/"), Some(0.5))
    );
    let hotspots: Vec<&str> = json["hotspots"]
        .as_array()
        .expect("hotspots")
        .iter()
        .map(|h| h["path"].as_str().unwrap_or(""))
        .collect();
    assert_eq!(hotspots, ["src/core/engine.rs"]);
    assert_eq!(json["hotspots"][0]["churn"], 8);
    assert_eq!(json["holders"][0]["path"], "src/core/engine.rs");
    let holders: Vec<&str> = json["holders"][0]["people"]
        .as_array()
        .expect("holders")
        .iter()
        .map(|p| p["name"].as_str().unwrap_or(""))
        .collect();
    assert_eq!(holders, ["Ann"]);
    assert_eq!(
        json["missing"],
        serde_json::json!([{
            "changed": "src/core/engine.rs",
            "partner": "tests/engine_test.rs",
            "together": 6,
            "commits": 8,
            "probability": 0.75
        }])
    );
    assert_eq!(
        (
            json["tests"]["commits"].as_u64(),
            json["tests"]["with_tests"].as_u64(),
            json["tests"]["usual"].as_bool(),
            json["tests"]["changed_tests"].as_bool()
        ),
        (Some(8), Some(6), Some(true), Some(false))
    );
    assert_eq!(json["gone_files"], 0);
    assert_eq!(json["islands"], serde_json::json!([]));

    let with_cat = review(&repo, &["--reviewers", "5"]);
    assert!(
        with_cat.contains("- @cat: wrote 1 of the 16 lines"),
        "{with_cat}"
    );
    assert!(!with_cat.contains("Dan"), "{with_cat}");
    assert!(!with_cat.contains("gone.rs"), "{with_cat}");
}

#[test]
fn review_leaves_the_pull_requests_own_commits_out_of_the_history() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let path = pull_request(dir.path());
    let mut repo = Scripted {
        dir: path.clone(),
        clock: 1_700_000_000 + 320 * 86_400,
    };
    repo.write("docs/notes.md", &["later".to_string()]);
    repo.commit(BOB, "main moves on after the pull request's commit");
    let json: serde_json::Value =
        serde_json::from_str(&review(&path, &["--author", "cat", "--format", "json"]))
            .expect("JSON");
    assert_eq!(json["hotspots"][0]["churn"], 8);
    assert_eq!(json["missing"][0]["commits"], 8);
    assert_eq!(json["missing"][0]["probability"], 0.75);
}

fn release_notes(extra: &[&str]) -> std::process::Output {
    commitscape()
        .args(["release-notes", "--no-cache"])
        .args(extra)
        .arg(fixture("tags"))
        .output()
        .expect("running commitscape")
}

#[test]
fn release_notes_list_what_arrived_since_the_previous_version_and_thank_its_people() {
    let out = release_notes(&["--tag", "v1.1.0"]);
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    assert_eq!(
        String::from_utf8_lossy(&out.stdout),
        "### Documentation\n\n\
         - main 5 (a670c27)\n\
         - side 2 (f059e53)\n\
         - side 3 (dfc19ce)\n\n\
         Thanks to Bob Example and Alice Example for this release, and welcome to Bob Example, contributing for the first time!\n"
    );
    let thanks = release_notes(&["--tag", "v1.1.0", "--thanks-only"]);
    assert_eq!(
        String::from_utf8_lossy(&thanks.stdout),
        "Thanks to Bob Example and Alice Example for this release, and welcome to Bob Example, contributing for the first time!\n"
    );
    let json = release_notes(&["--tag", "v1.0.0", "--format", "json"]);
    let first: serde_json::Value = serde_json::from_slice(&json.stdout).expect("JSON");
    assert_eq!(first["base"], serde_json::Value::Null);
    assert_eq!(
        (first["commits"].clone(), first["merges"].clone()),
        (3.into(), 0.into())
    );
    let head = release_notes(&["--format", "json", "--base", "v1.0.0"]);
    let head: serde_json::Value = serde_json::from_slice(&head.stdout).expect("JSON");
    assert_eq!(head["tag"], "HEAD");
    assert_eq!(head["people"][0]["first_time"], true);
    assert_eq!(head["lines_added"], 3);
}

#[test]
fn release_notes_for_an_unknown_tag_exit_2_and_say_which_tags_there_are() {
    let out = release_notes(&["--tag", "v9.9.9"]);
    assert_eq!(out.status.code(), Some(2));
    let said = String::from_utf8_lossy(&out.stderr);
    assert!(said.contains("v9.9.9 is not a version tag"), "{said}");
    assert!(said.contains("v1.1.0, v1.0.0"), "{said}");
    assert!(out.stdout.is_empty());
}

#[test]
fn compare_offline_prints_the_four_answers_of_each_repository_as_json() {
    let run = commitscape()
        .env_remove("GITHUB_TOKEN")
        .env_remove("GH_TOKEN")
        .args([
            "compare",
            "--json",
            "--offline",
            "--no-cache",
            "--anchor",
            "1764547200",
        ])
        .arg(fixture("tags"))
        .arg(fixture("ownership"))
        .output()
        .expect("running commitscape");
    assert!(
        run.status.success(),
        "{}",
        String::from_utf8_lossy(&run.stderr)
    );
    let bundle: serde_json::Value = serde_json::from_slice(&run.stdout).expect("JSON");
    assert_eq!(bundle["kind"], "compare");
    let reports = bundle["reports"].as_array().expect("reports");
    let names: Vec<&str> = reports
        .iter()
        .map(|r| r["meta"]["name"].as_str().unwrap_or(""))
        .collect();
    assert_eq!(names, ["tags", "ownership"]);
    for report in reports {
        let keys: Vec<&String> = report["data"].as_object().expect("data").keys().collect();
        assert_eq!(
            keys,
            [
                "/api/affiliation?",
                "/api/responses?",
                "/api/stats?",
                "/api/vitals?"
            ]
        );
        assert!(report["data"]["/api/responses?"].is_null());
        assert_eq!(report["data"]["/api/vitals?"]["anchor"], 1764547200);
    }
    assert!(!String::from_utf8_lossy(&run.stdout).contains('@'));
}

#[test]
fn compare_with_one_or_five_repositories_exits_2_and_says_how_many_it_takes() {
    for count in [1, 5] {
        let run = commitscape()
            .args(["compare", "--offline", "--no-cache"])
            .args(std::iter::repeat_n(fixture("tags"), count))
            .output()
            .expect("running commitscape");
        assert_eq!(run.status.code(), Some(2));
        let said = String::from_utf8_lossy(&run.stderr);
        assert!(said.contains("compare takes 2 to 4 repositories"), "{said}");
    }
}

#[test]
fn deps_offline_lists_every_manifests_dependencies_and_asks_nobody() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let repo = dir.path().join("shop");
    std::fs::create_dir_all(repo.join("web")).expect("a folder");
    std::fs::write(
        repo.join("web/package.json"),
        r#"{"dependencies":{"react":"^19.0.0"},"devDependencies":{"vitest":"^3.2.0"}}"#,
    )
    .expect("written");
    std::fs::write(
        repo.join("Cargo.toml"),
        "[package]\nname = \"shop\"\nversion = \"0.1.0\"\n\n[dependencies]\nserde = \"1.0\"\n",
    )
    .expect("written");
    std::fs::write(
        repo.join("Cargo.lock"),
        "version = 4\n\n[[package]]\nname = \"serde\"\nversion = \"1.0.228\"\nsource = \"registry+https://github.com/rust-lang/crates.io-index\"\n\n[[package]]\nname = \"shop\"\nversion = \"0.1.0\"\n",
    )
    .expect("written");
    let git = |args: &[&str]| {
        let done = Command::new("git")
            .arg("-C")
            .arg(&repo)
            .args(args)
            .env("GIT_AUTHOR_NAME", "Ann")
            .env("GIT_AUTHOR_EMAIL", "ann@example.com")
            .env("GIT_COMMITTER_NAME", "Ann")
            .env("GIT_COMMITTER_EMAIL", "ann@example.com")
            .output()
            .expect("git");
        assert!(
            done.status.success(),
            "{}",
            String::from_utf8_lossy(&done.stderr)
        );
    };
    git(&["init", "-q", "-b", "main"]);
    git(&["add", "."]);
    git(&["commit", "-q", "-m", "shop"]);
    let no_gh = dir.path().join("bin");
    std::fs::create_dir_all(&no_gh).expect("an empty folder");
    #[cfg(unix)]
    {
        let found = std::env::var_os("PATH")
            .map(|p| {
                std::env::split_paths(&p)
                    .map(|d| d.join("git"))
                    .find(|g| g.is_file())
            })
            .unwrap_or_default()
            .expect("git on the PATH");
        std::os::unix::fs::symlink(found, no_gh.join("git")).expect("git linked");
    }
    let run = commitscape()
        .env("PATH", &no_gh)
        .args([
            "deps",
            "--offline",
            "--format",
            "json",
            "--anchor",
            "1765000000",
            "--json-file",
        ])
        .arg(dir.path().join("deps.json"))
        .arg(&repo)
        .output()
        .expect("running commitscape");
    let said = String::from_utf8_lossy(&run.stderr);
    assert!(run.status.success(), "{said}");
    assert!(said.contains("--offline"), "{said}");
    let deps: serde_json::Value = serde_json::from_slice(&run.stdout).expect("JSON");
    let written: serde_json::Value =
        serde_json::from_slice(&std::fs::read(dir.path().join("deps.json")).expect("written"))
            .expect("JSON");
    assert_eq!(written, deps);
    assert_eq!(deps["github"], "not_asked");
    assert_eq!(deps["osv"], "not_asked");
    assert_eq!(deps["read_at"], 1_765_000_000);
    assert_eq!(deps["summary"]["total"], 3);
    if cfg!(unix) {
        assert_eq!(deps["history"]["read"], true, "{}", deps["history"]["why"]);
        assert_eq!(deps["history"]["added"], 3);
        assert_eq!(deps["packages"][0]["git"]["added_by"], "Ann");
    }
    assert_eq!(
        deps["manifests"],
        serde_json::json!(["Cargo.toml", "web/package.json"])
    );
    let listed: Vec<(String, String, bool, String)> = deps["packages"]
        .as_array()
        .expect("packages")
        .iter()
        .map(|p| {
            (
                format!(
                    "{}:{}",
                    p["ecosystem"].as_str().unwrap_or(""),
                    p["name"].as_str().unwrap_or("")
                ),
                p["resolved"].as_str().unwrap_or("-").to_string(),
                p["dev"].as_bool().unwrap_or(false),
                p["status"].as_str().unwrap_or("").to_string(),
            )
        })
        .collect();
    let row = |name: &str, resolved: &str, dev: bool| {
        (
            name.to_string(),
            resolved.to_string(),
            dev,
            "unknown".to_string(),
        )
    };
    assert_eq!(
        listed,
        [
            row("cargo:serde", "1.0.228", false),
            row("npm:react", "-", false),
            row("npm:vitest", "-", true),
        ]
    );
}

#[test]
fn org_offline_reads_a_folder_of_repositories_with_no_token_and_no_gh() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    for name in ["tags", "ownership"] {
        let done = Command::new("git")
            .args(["clone", "--quiet"])
            .arg(fixture(name))
            .arg(dir.path().join(name))
            .status()
            .expect("git");
        assert!(done.success());
    }
    let empty = tempfile::tempdir().expect("a temporary directory");
    let run = commitscape()
        .env_remove("GITHUB_TOKEN")
        .env_remove("GH_TOKEN")
        .env("PATH", empty.path())
        .args([
            "org",
            "--json",
            "--offline",
            "--no-cache",
            "--anchor",
            "1764547200",
        ])
        .arg(dir.path())
        .output()
        .expect("running commitscape");
    assert!(
        run.status.success(),
        "{}",
        String::from_utf8_lossy(&run.stderr)
    );
    let bundle: serde_json::Value = serde_json::from_slice(&run.stdout).expect("JSON");
    assert_eq!(bundle["kind"], "org");
    let rows = bundle["org"]["rows"].as_array().expect("rows");
    let names: Vec<&str> = rows
        .iter()
        .map(|r| r["name"].as_str().unwrap_or(""))
        .collect();
    assert_eq!(names, ["ownership", "tags"]);
    assert!(rows
        .iter()
        .all(|r| r["built"] == true && r["archived"].is_null()));
}

#[test]
fn org_owner_offline_is_refused_since_it_asks_github_for_the_list() {
    let run = commitscape()
        .args(["org", "--owner", "acme", "--offline", "--no-cache"])
        .output()
        .expect("running commitscape");
    assert!(!run.status.success());
    let said = String::from_utf8_lossy(&run.stderr);
    assert!(said.contains("--offline asks GitHub nothing"), "{said}");
}

fn risk(format: &str) -> String {
    let run = commitscape()
        .args([
            "risk",
            "--window",
            "all",
            "--offline",
            "--no-cache",
            "--anchor",
            "1764547200",
            "--top",
            "3",
            "--format",
            format,
        ])
        .arg(fixture("crafted"))
        .output()
        .expect("running commitscape");
    assert!(
        run.status.success(),
        "{}",
        String::from_utf8_lossy(&run.stderr)
    );
    String::from_utf8(run.stdout).expect("UTF-8")
}

#[test]
fn risk_prints_the_summary_top_hotspots_pairs_across_folders_owners_left_and_islands() {
    let answer: serde_json::Value = serde_json::from_str(&risk("json")).expect("JSON");
    assert_eq!(answer["window"], "all");
    assert_eq!(answer["summary"]["hotspots"], 5);
    assert_eq!(answer["lists"]["hotspots"]["total"], 5);
    assert_eq!(answer["hotspots"].as_array().map(Vec::len), Some(3));
    assert_eq!(answer["hotspots"][0]["path"], "src/app.ts");
    assert_eq!(answer["coupling"][0]["first"], "lib/util.ts");
    assert_eq!(answer["coupling"][0]["cross_folder"], true);
    let departed: Vec<&str> = answer["departed"]
        .as_array()
        .expect("departed")
        .iter()
        .map(|d| d["folder"].as_str().unwrap_or(""))
        .collect();
    assert_eq!(departed, ["src/", "lib/"]);

    let markdown = risk("markdown");
    assert!(
        markdown.starts_with("## Risk map of crafted, the whole history\n"),
        "{markdown}"
    );
    assert!(
        markdown.contains("- Hotspots: 5 code files hold 71% of the code lines"),
        "{markdown}"
    );
    assert!(
        markdown.contains("### Hotspots in code (top 3 of 5, by Churn times lines)"),
        "{markdown}"
    );
    assert!(markdown.contains("| src/app.ts | 29 | 80 |"), "{markdown}");
    assert!(
        markdown.contains("| lib/util.ts | src/app.ts | 15 | 0.48 | moderate | pair |"),
        "{markdown}"
    );
    assert!(
        markdown.contains("### Knowledge Islands (0)\n\nNo Knowledge Island in this Window."),
        "{markdown}"
    );

    let table = risk("table");
    assert!(
        table.starts_with("crafted: Risk over the whole history\n"),
        "{table}"
    );
    assert!(table.contains("  FILE             CHURN"), "{table}");
    assert!(
        table.contains("Code whose owners left, over the whole history (2)"),
        "{table}"
    );
}

fn releases(extra: &[&str]) -> (String, String) {
    let run = commitscape()
        .args(["releases", "--no-cache"])
        .args(extra)
        .arg(fixture("tags"))
        .output()
        .expect("running commitscape");
    assert!(
        run.status.success(),
        "{}",
        String::from_utf8_lossy(&run.stderr)
    );
    (
        String::from_utf8(run.stdout).expect("UTF-8"),
        String::from_utf8_lossy(&run.stderr).into_owned(),
    )
}

#[test]
fn releases_is_get_api_releases_under_its_old_name_and_says_so() {
    let (json, said) = releases(&["--format", "json"]);
    assert!(said.contains("commitscape get /api/releases"), "{said}");
    let answer: serde_json::Value = serde_json::from_str(&json).expect("JSON");
    let names: Vec<&str> = answer["tags"]
        .as_array()
        .expect("tags")
        .iter()
        .map(|t| t["name"].as_str().unwrap_or(""))
        .collect();
    assert_eq!(names, ["v1.1.0", "v1.0.0"]);
    assert_eq!(answer["tags"][0]["base"], "v1.0.0");
    assert_eq!(answer["tags"][0]["commits"], 3);
    assert_eq!(answer["lists"]["tags"]["facets"]["channel"], "stable");
    assert_eq!(answer["summary"]["events"], 2);
    let (table, _) = releases(&[]);
    assert!(table.contains("v1.1.0"), "{table}");
    let (markdown, _) = releases(&["--format", "markdown", "--top", "1"]);
    assert!(markdown.starts_with("## tags: releases\n"), "{markdown}");
    assert!(markdown.contains("\n| v1.1.0 |"), "{markdown}");
    assert!(!markdown.contains("\n| v1.0.0 |"), "{markdown}");
}

fn get(extra: &[&str]) -> std::process::Output {
    commitscape()
        .args(["get"])
        .args(extra)
        .args(["--no-cache", "--offline", "--anchor", "1764547200"])
        .output()
        .expect("running commitscape")
}

fn got(extra: &[&str]) -> serde_json::Value {
    let run = get(extra);
    assert!(
        run.status.success(),
        "{}",
        String::from_utf8_lossy(&run.stderr)
    );
    serde_json::from_slice(&run.stdout).expect("JSON")
}

#[test]
fn get_prints_any_answer_as_the_site_gives_it() {
    let tags = fixture("tags");
    let tags = tags.to_str().expect("a path");
    let stats = got(&["/api/stats", tags]);
    let counted = Command::new("git")
        .args(["rev-list", "--count", "--no-merges", "HEAD"])
        .current_dir(fixture("tags"))
        .output()
        .expect("git");
    assert_eq!(
        stats["commits"].as_u64().map(|n| n.to_string()),
        Some(String::from_utf8_lossy(&counted.stdout).trim().to_string())
    );
    let releases = got(&["releases", tags]);
    assert_eq!(releases["tags"][0]["name"], "v1.1.0");
    assert_eq!(releases["lists"]["tags"]["facets"]["channel"], "stable");
    let release = got(&["release?tag=v1.1.0", tags]);
    assert_eq!(release["base"], "v1.0.0");
    let range = got(&["release/commits?tag=v1.1.0", tags]);
    let between = Command::new("git")
        .args(["rev-list", "--count", "--no-merges", "v1.0.0..v1.1.0"])
        .current_dir(fixture("tags"))
        .output()
        .expect("git");
    let between: u64 = String::from_utf8_lossy(&between.stdout)
        .trim()
        .parse()
        .expect("a count");
    assert!(between > 0);
    assert_eq!(range["base"], "v1.0.0");
    assert_eq!(range["lists"]["commits"]["total"].as_u64(), Some(between));
    assert_eq!(
        range["commits"].as_array().map(|c| c.len() as u64),
        Some(between)
    );
    assert_eq!(release["commits"].as_u64(), Some(between));
    let risk = got(&["/api/risk?top=1&roles=all", "--window", "all", tags]);
    assert_eq!(risk["window"], "all");
    assert!(risk["hotspots"].as_array().expect("hotspots").len() <= 1);
    assert!(risk["lists"]["hotspots"]["total"].as_u64().is_some());
    let trend = got(&["risk/trend", "--json", tags]);
    assert!(trend["points"].as_array().is_some_and(|p| !p.is_empty()));

    let table = get(&["overview", "--format", "table", tags]);
    assert!(table.status.success());
    let table = String::from_utf8_lossy(&table.stdout);
    assert!(table.starts_with("tags: overview\n"), "{table}");
    assert!(table.contains("totals.commits:"), "{table}");
    let markdown = get(&["overview", "--format", "markdown", tags]);
    assert!(String::from_utf8_lossy(&markdown.stdout).starts_with("## tags: overview\n"));

    let nothing = get(&["/api/nothing", tags]);
    assert!(!nothing.status.success());
    assert!(String::from_utf8_lossy(&nothing.stderr).contains("/api/releases"));
    let listed = get(&["list"]);
    let listed = String::from_utf8_lossy(&listed.stdout);
    for a in commitscape_report::catalog::ANSWERS {
        assert!(listed.contains(a.path), "{} in {listed}", a.path);
    }
    assert!(listed
        .lines()
        .any(|l| l.contains("/api/deps ") && l.contains("Site only")));
    assert!(listed
        .lines()
        .any(|l| l.contains("/api/codeowners/compare") && l.contains("local")));

    let deps = get(&["/api/deps", tags]);
    assert!(!deps.status.success());
    assert!(String::from_utf8_lossy(&deps.stderr).contains("commitscape deps"));
    let compared = got(&["/api/codeowners/compare", "--window", "all", tags]);
    assert_eq!(compared["window"], "all");
    let file = got(&["/api/codeowners/file", tags]);
    assert!(file.is_null(), "{file}");

    let csv = get(&["/api/files?top=5", "--format", "csv", tags]);
    assert!(csv.status.success());
    let csv = String::from_utf8_lossy(&csv.stdout);
    let rows: Vec<&str> = csv.split("\r\n").collect();
    assert!(rows[0].starts_with("path,"), "{csv}");
    assert!(rows.len() > 2 && rows.len() <= 7, "{csv}");
    assert_eq!(rows.last(), Some(&""), "{csv}");
    let wrong = get(&["/api/stats", "--format", "csv", tags]);
    assert!(!wrong.status.success());
    assert!(String::from_utf8_lossy(&wrong.stderr).contains("no list"));
}

#[test]
fn health_reads_a_local_repository_and_json_is_short_for_format_json() {
    let run = commitscape()
        .args(["health", "--offline", "--no-cache", "--json"])
        .arg(fixture("tags"))
        .output()
        .expect("running commitscape");
    assert!(
        run.status.success(),
        "{}",
        String::from_utf8_lossy(&run.stderr)
    );
    let health: serde_json::Value = serde_json::from_slice(&run.stdout).expect("JSON");
    assert!(health.get("bus_factor").is_some(), "{health}");
    assert!(health.get("elephant").is_some(), "{health}");
    assert!(health["elephant_left_out"].is_number(), "{health}");
    assert_eq!(health["archived"], false, "{health}");
    let markdown = commitscape()
        .args(["health", "--offline", "--no-cache", "--format", "markdown"])
        .arg(fixture("tags"))
        .output()
        .expect("running commitscape");
    let text = String::from_utf8_lossy(&markdown.stdout);
    assert!(text.starts_with("## tags: "), "{text}");
    assert!(text.contains("- **Maintainers:**"), "{text}");
    assert!(text.contains("- **Elephant:**"), "{text}");
}
