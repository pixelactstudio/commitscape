#![cfg(unix)]
#![allow(clippy::expect_used)]
#![allow(clippy::indexing_slicing)]

use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Output, Stdio};
use std::time::{Duration, Instant};

const ANCHOR: &str = "1700600000";

const ANSWERS: [&str; 11] = [
    "stats",
    "overview?window=all",
    "people?window=all",
    "map?window=all",
    "risk?window=all",
    "releases",
    "vitals",
    "affiliation",
    "codeowners?window=all",
    "ages",
    "crowd?window=all",
];

type Change<'a> = (&'static str, Box<dyn Fn() + 'a>);

fn git(repo: &Path, when: u64, who: &str, args: &[&str]) {
    let date = format!("@{when} +0000");
    let out = Command::new("git")
        .current_dir(repo)
        .args(args)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_AUTHOR_NAME", who)
        .env("GIT_AUTHOR_EMAIL", format!("{who}@example.com"))
        .env("GIT_COMMITTER_NAME", who)
        .env("GIT_COMMITTER_EMAIL", format!("{who}@example.com"))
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

fn commit(repo: &Path, when: u64, who: &str, path: &str, text: &str) {
    if let Some(dir) = repo.join(path).parent() {
        std::fs::create_dir_all(dir).expect("a folder");
    }
    std::fs::write(repo.join(path), text).expect("a file");
    git(repo, when, who, &["add", "-A"]);
    git(repo, when, who, &["commit", "-q", "-m", "fix: a change"]);
}

fn repository(dir: &Path) -> PathBuf {
    let repo = dir.join("repo");
    std::fs::create_dir_all(&repo).expect("a folder");
    git(&repo, 0, "ada", &["init", "-q", "-b", "main"]);
    commit(&repo, 1_700_000_000, "ada", "src/a.rs", "1\n2\n3\n");
    commit(&repo, 1_700_086_400, "bob", "src/b.rs", "x\n");
    git(&repo, 1_700_086_400, "bob", &["tag", "v1.0.0"]);
    commit(&repo, 1_700_172_800, "ada", "src/a.rs", "1\ntwo\n3\n4\n");
    repo
}

fn run(args: &[&str], paths: &[&Path]) -> String {
    let done = Command::new(env!("CARGO_BIN_EXE_commitscape"))
        .env("COMMITSCAPE_SITE", "http://127.0.0.1:9")
        .stdin(Stdio::null())
        .arg(args[0])
        .args(["--offline", "--anchor", ANCHOR])
        .args(&args[1..])
        .args(paths)
        .output()
        .expect("running commitscape");
    assert!(
        done.status.success(),
        "{args:?}: {}",
        String::from_utf8_lossy(&done.stderr)
    );
    String::from_utf8_lossy(&done.stdout).into_owned()
}

fn get(answer: &str, repo: &Path, cache: &Path) -> String {
    run(&["get", answer], &[Path::new("--cache-dir"), cache, repo])
}

fn afresh(answer: &str, repo: &Path) -> String {
    run(&["get", answer, "--no-cache"], &[repo])
}

fn folder(cache: &Path) -> PathBuf {
    std::fs::read_dir(cache)
        .expect("a cache")
        .flatten()
        .map(|e| e.path())
        .find(|p| p.is_dir())
        .expect("the repository's folder")
}

fn report(cache: &Path) -> PathBuf {
    folder(cache).join("kept").join("report")
}

fn file_of(path: &Path) -> (u64, i64, i64) {
    let meta = std::fs::metadata(path).expect("a kept file");
    (meta.ino(), meta.mtime(), meta.mtime_nsec())
}

#[test]
fn every_answer_from_the_kept_report_is_the_one_worked_out_afresh() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let repo = repository(dir.path());
    let cache = dir.path().join("cache");
    get("stats", &repo, &cache);
    let kept = file_of(&report(&cache));
    for answer in ANSWERS {
        assert_eq!(
            get(answer, &repo, &cache),
            afresh(answer, &repo),
            "{answer}"
        );
    }
    for command in [
        &["health", "--json"][..],
        &["risk", "--json", "--window", "all"],
        &["codeowners", "--window", "all"],
        &["release-notes", "--json"],
        &["codeowners", "--compare", "--window", "all"],
    ] {
        let with = [command, &["--cache-dir"][..]].concat();
        let without = [command, &["--no-cache"][..]].concat();
        assert_eq!(
            run(&with, &[&cache, &repo]),
            run(&without, &[&repo]),
            "{command:?}"
        );
    }
    assert_eq!(file_of(&report(&cache)), kept, "written once, read after");
}

#[test]
fn whatever_a_kept_report_depends_on_makes_it_unused_when_it_changes() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let repo = repository(dir.path());
    let cache = dir.path().join("cache");
    let write = |name: &str, text: &str| std::fs::write(repo.join(name), text).expect("a file");
    let first = String::from_utf8(
        Command::new("git")
            .current_dir(&repo)
            .args(["rev-parse", "HEAD~2"])
            .output()
            .expect("git")
            .stdout,
    )
    .expect("a commit id");
    get("stats", &repo, &cache);
    let changes: Vec<Change<'_>> = vec![
        (
            "a commit",
            Box::new(|| commit(&repo, 1_700_259_200, "bob", "src/c.rs", "c\n")),
        ),
        (
            "a tag",
            Box::new(|| git(&repo, 0, "ada", &["tag", "v1.1.0"])),
        ),
        (
            "a tag moved",
            Box::new(|| git(&repo, 0, "ada", &["tag", "-f", "v1.1.0", "HEAD~1"])),
        ),
        (
            "another branch",
            Box::new(|| git(&repo, 0, "ada", &["branch", "side", "HEAD~1"])),
        ),
        (
            "refs packed",
            Box::new(|| git(&repo, 0, "ada", &["pack-refs", "--all"])),
        ),
        (
            "HEAD on another branch",
            Box::new(|| git(&repo, 0, "ada", &["checkout", "-q", "side"])),
        ),
        (
            "a mailmap",
            Box::new(|| {
                write(
                    ".mailmap",
                    "Ada Lovelace <ada@example.com> <bob@example.com>\n",
                )
            }),
        ),
        (
            "another mailmap",
            Box::new(|| write(".mailmap", "Bob B <bob@example.com>\n")),
        ),
        (
            "a commit blame passes through",
            Box::new(|| write(".git-blame-ignore-revs", &first)),
        ),
        (
            "an address's account",
            Box::new(|| {
                std::fs::write(folder(&cache).join("accounts"), "ada@example.com\t7\tada\n")
                    .expect("accounts");
            }),
        ),
    ];
    for (what, change) in changes {
        let before = file_of(&report(&cache));
        get("stats", &repo, &cache);
        assert_eq!(file_of(&report(&cache)), before, "nothing changed: {what}");
        change();
        let stats = get("stats", &repo, &cache);
        let written = file_of(&report(&cache));
        assert_ne!(written.0, before.0, "after {what}");
        if !what.contains("account") {
            assert_eq!(stats, afresh("stats", &repo), "after {what}");
        }
        let asked = ["people?window=all", "releases", "overview?window=all"];
        let opened = asked.map(|answer| get(answer, &repo, &cache));
        assert_eq!(file_of(&report(&cache)), written, "read after {what}");
        for (answer, opened) in asked.into_iter().zip(opened) {
            std::fs::remove_file(report(&cache)).expect("removed");
            assert_eq!(opened, get(answer, &repo, &cache), "after {what}: {answer}");
        }
    }
    assert!(get("people?window=all", &repo, &cache).contains("\"login\": \"ada\""));
}

#[test]
fn the_ref_head_names_is_seen_to_move_wherever_it_lies() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let repo = repository(dir.path());
    let cache = dir.path().join("cache");
    let tell = |args: &[&str]| git(&repo, 0, "ada", args);
    tell(&["update-ref", "refs/odd/main", "HEAD"]);
    tell(&["symbolic-ref", "refs/odd/head", "refs/odd/main"]);
    tell(&["symbolic-ref", "HEAD", "refs/odd/head"]);
    get("stats", &repo, &cache);
    let before = file_of(&report(&cache));
    get("stats", &repo, &cache);
    assert_eq!(file_of(&report(&cache)), before);
    tell(&["update-ref", "refs/odd/main", "HEAD~1"]);
    get("stats", &repo, &cache);
    assert_ne!(file_of(&report(&cache)).0, before.0);
}

#[test]
fn another_bulk_commit_size_counts_the_lines_again() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let repo = repository(dir.path());
    for i in 0..4 {
        std::fs::write(repo.join(format!("many{i}.rs")), "1\n").expect("a file");
    }
    commit(&repo, 1_700_259_200, "bob", "many.rs", "1\n");
    let cache = dir.path().join("cache");
    let asked = |bulk: &str, how: &str| {
        run(
            &[
                "get",
                "people?window=all",
                "--max-changeset-size",
                bulk,
                how,
            ],
            &[&cache, &repo],
        )
    };
    let afresh = |bulk: &str| {
        run(
            &[
                "get",
                "people?window=all",
                "--max-changeset-size",
                bulk,
                "--no-cache",
            ],
            &[&repo],
        )
    };
    for bulk in ["100", "3", "3", "100"] {
        assert_eq!(asked(bulk, "--cache-dir"), afresh(bulk), "{bulk} files");
    }
    assert_ne!(afresh("100"), afresh("3"));
}

#[test]
fn a_kept_file_cut_short_damaged_or_gone_is_ignored_and_written_again() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let repo = repository(dir.path());
    let cache = dir.path().join("cache");
    let want = get("people?window=all", &repo, &cache);
    let kept = folder(&cache).join("kept");
    let columns = std::fs::read_dir(folder(&cache))
        .expect("a folder")
        .flatten()
        .map(|e| e.path())
        .find(|p| p.extension().is_some_and(|e| e == "cols"))
        .expect("columns");
    for path in [kept.join("report"), kept.join("people"), columns] {
        let whole = std::fs::read(&path).expect("read");
        let mut damaged = whole.clone();
        let middle = damaged.len() / 2;
        damaged[middle] ^= 0xff;
        for bytes in [&whole[..whole.len() / 2], &damaged, &[]] {
            std::fs::write(&path, bytes).expect("damaged");
            if path.extension().is_none() || bytes.len() < whole.len() {
                assert_eq!(
                    get("people?window=all", &repo, &cache),
                    want,
                    "{} of {} bytes of {}",
                    bytes.len(),
                    whole.len(),
                    path.display()
                );
            } else {
                std::fs::write(&path, &whole).expect("whole again");
            }
        }
        if path.starts_with(&kept) {
            std::fs::remove_file(&path).expect("removed");
            assert_eq!(get("people?window=all", &repo, &cache), want);
        }
    }
    let before = file_of(&report(&cache));
    assert_eq!(get("people?window=all", &repo, &cache), want);
    assert_eq!(file_of(&report(&cache)), before);
}

#[test]
fn runs_at_once_all_give_the_answer_and_leave_one_whole_file() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let repo = repository(dir.path());
    let cache = dir.path().join("cache");
    for round in 0..4u64 {
        commit(
            &repo,
            1_700_259_200 + round * 3600,
            "bob",
            "src/c.rs",
            &format!("{round}\n"),
        );
        let want = afresh("people?window=all", &repo);
        let found: Vec<String> = std::thread::scope(|s| {
            let runs: Vec<_> = (0..6)
                .map(|_| s.spawn(|| get("people?window=all", &repo, &cache)))
                .collect();
            runs.into_iter().map(|r| r.join().expect("a run")).collect()
        });
        assert!(found.iter().all(|f| f == &want), "round {round}");
        let mut names: Vec<String> = std::fs::read_dir(folder(&cache).join("kept"))
            .expect("a folder")
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        assert_eq!(names, ["people", "report"], "round {round}");
    }
}

fn started(args: &[&str], paths: &[&Path], out: Stdio) -> Child {
    Command::new(env!("CARGO_BIN_EXE_commitscape"))
        .env("COMMITSCAPE_SITE", "http://127.0.0.1:9")
        .args([args[0], "--offline", "--anchor", ANCHOR])
        .args(&args[1..])
        .args(paths)
        .stdin(Stdio::null())
        .stdout(out)
        .stderr(Stdio::piped())
        .spawn()
        .expect("running commitscape")
}

fn ended(mut child: Child, what: &str) -> Output {
    let start = Instant::now();
    while child.try_wait().expect("its state").is_none() {
        let late = start.elapsed() > Duration::from_secs(60);
        if late {
            child.kill().expect("killed");
        }
        assert!(!late, "{what} never ended");
        std::thread::sleep(Duration::from_millis(20));
    }
    child.wait_with_output().expect("its output")
}

#[test]
fn a_command_that_reads_the_cache_again_does_not_wait_for_itself() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let repo = repository(dir.path());
    let cache = dir.path().join("cache");
    commit(
        &repo,
        1_700_259_200,
        "ada",
        "package.json",
        "{\"dependencies\":{\"react\":\"^19.0.0\"}}",
    );
    get("stats", &repo, &cache);
    let kept = file_of(&report(&cache));
    let manifests = folder(&cache).join("manifests");
    assert!(!manifests.exists());
    let done = ended(
        started(
            &["share", "--yes", "--cache-dir"],
            &[&cache, &repo],
            Stdio::piped(),
        ),
        "share",
    );
    let said = String::from_utf8_lossy(&done.stderr).into_owned();
    assert!(said.contains("could not be reached"), "{said}");
    assert!(manifests.exists());
    assert_eq!(file_of(&report(&cache)), kept);
}

#[cfg(target_os = "linux")]
#[test]
fn a_command_still_writing_its_answer_keeps_no_other_waiting() {
    use std::io::{Read, Write};

    const PIPE: usize = 1 << 16;

    let dir = tempfile::tempdir().expect("a temporary directory");
    let repo = repository(dir.path());
    let cache = dir.path().join("cache");
    let args = ["get", "stats", "--cache-dir"];
    let want = get("stats", &repo, &cache);
    let (mut reader, mut writer) = std::io::pipe().expect("a pipe");
    writer.write_all(&[b' '; PIPE]).expect("a full pipe");
    let slow = started(&args, &[&cache, &repo], writer.into());
    let maps = format!("/proc/{}/maps", slow.id());
    let start = Instant::now();
    while !std::fs::read_to_string(&maps).is_ok_and(|m| m.contains(".cols")) {
        assert!(
            start.elapsed() < Duration::from_secs(60),
            "nothing was read"
        );
        std::thread::sleep(Duration::from_millis(5));
    }
    commit(&repo, 1_700_259_200, "bob", "src/c.rs", "c\n");
    let next = ended(
        started(&args, &[&cache, &repo], Stdio::piped()),
        "a command after a new commit",
    );
    assert_eq!(
        String::from_utf8_lossy(&next.stdout),
        afresh("stats", &repo)
    );
    let mut said = String::new();
    reader.read_to_string(&mut said).expect("the first answer");
    assert_eq!(said.trim_start(), want);
    assert!(ended(slow, "the first command").status.success());
}

#[test]
fn without_a_cache_nothing_kept_is_read_or_written() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let repo = repository(dir.path());
    let cache = dir.path().join("cache");
    let none = |cache: &Path| {
        run(
            &["get", "people?window=all", "--no-cache", "--cache-dir"],
            &[cache, &repo],
        )
    };
    let want = none(&cache);
    assert!(!cache.exists());
    assert_eq!(get("people?window=all", &repo, &cache), want);
    let before = file_of(&report(&cache));
    let path = folder(&cache).join("kept").join("people");
    std::fs::remove_file(&path).expect("removed");
    assert_eq!(none(&cache), want);
    assert_eq!(file_of(&report(&cache)), before);
    assert!(!path.exists());
}

fn build(repo: &Path, cache: &Path, out: &Path, anchor: &str) {
    let done = Command::new(env!("CARGO_BIN_EXE_commitscape"))
        .args(["build", "--offline", "--anchor", anchor, "--cache-dir"])
        .arg(cache)
        .arg("--out")
        .args([out, repo])
        .output()
        .expect("running commitscape");
    assert!(
        done.status.success(),
        "{}",
        String::from_utf8_lossy(&done.stderr)
    );
}

fn written(out: &Path) -> Vec<(String, Vec<u8>)> {
    let mut files: Vec<(String, Vec<u8>)> = std::fs::read_dir(out)
        .expect("a folder")
        .flatten()
        .map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            (name, std::fs::read(e.path()).expect("an output"))
        })
        .collect();
    files.sort();
    files
}

#[test]
fn a_build_with_nothing_new_gives_the_last_ones_files_again_with_its_own_anchor() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let repo = repository(dir.path());
    let cache = dir.path().join("cache");
    let (first, second) = (dir.path().join("first"), dir.path().join("second"));
    build(&repo, &cache, &first, "1700600000");
    let commits = file_of(&first.join("commits.tsv"));
    build(&repo, &cache, &second, "1700700000");
    if cfg!(target_os = "linux") {
        assert_eq!(file_of(&second.join("commits.tsv")), commits);
    }
    let again = written(&second);

    std::fs::remove_dir_all(folder(&cache).join("kept")).expect("forgotten");
    let clean = dir.path().join("clean");
    build(&repo, &cache, &clean, "1700700000");
    assert_ne!(file_of(&clean.join("commits.tsv")).0, commits.0);
    for ((name, a), (other, b)) in again.iter().zip(&written(&clean)) {
        assert_eq!(name, other);
        assert!(a == b, "{name} differs");
    }

    std::fs::write(clean.join("commits.tsv"), "not these\n").expect("written into");
    let after = dir.path().join("after");
    build(&repo, &cache, &after, "1700700000");
    assert!(written(&after) == again);

    build(&repo, &cache, &after, "1700000500");
    let manifest = std::fs::read_to_string(after.join("manifest.json")).expect("a manifest");
    assert!(manifest.contains("1700000500"));
    assert_ne!(
        file_of(&after.join("commits.tsv")).0,
        file_of(&second.join("commits.tsv")).0
    );
}

fn loose(repo: &Path, name: &str) -> PathBuf {
    let out = Command::new("git")
        .current_dir(repo)
        .args(["rev-parse", name])
        .output()
        .expect("git");
    let id = String::from_utf8_lossy(&out.stdout).trim().to_string();
    repo.join(".git/objects").join(&id[..2]).join(&id[2..])
}

#[test]
fn a_file_kept_again_is_counted_once_its_versions_are_in_the_clone_and_not_before() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let repo = dir.path().join("repo");
    std::fs::create_dir_all(&repo).expect("a folder");
    git(&repo, 0, "ada", &["init", "-q", "-b", "main"]);
    let marker = "// Code generated by hand. DO NOT EDIT.\n";
    commit(&repo, 1_700_000_000, "ada", "src/a.rs", "1\n");
    commit(
        &repo,
        1_700_086_400,
        "ada",
        "gen.rs",
        &format!("{marker}1\n2\n"),
    );
    let first = loose(&repo, "HEAD:gen.rs");
    commit(
        &repo,
        1_700_172_800,
        "ada",
        "gen.rs",
        &format!("{marker}1\n2\n3\n4\n"),
    );
    let cache = dir.path().join("cache");
    get("people?window=all", &repo, &cache);
    commit(&repo, 1_700_259_200, "ada", "gen.rs", "1\n2\n3\n4\n5\n");
    let aside = dir.path().join("aside");
    std::fs::rename(&first, &aside).expect("a version gone");
    get("people?window=all", &repo, &cache);
    std::fs::rename(&aside, &first).expect("the version back");
    assert_eq!(
        get("people?window=all", &repo, &cache),
        afresh("people?window=all", &repo)
    );
}
