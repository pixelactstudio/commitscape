#![allow(clippy::indexing_slicing, clippy::expect_used)]

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use commitscape_forge::manifests;
use commitscape_index::{CacheOptions, GixRepo};
use commitscape_report::sections::deps::{is_bot, ManifestChange, Named};

use super::{
    by_index, by_index_in, by_log, changes, changes_of, read_log, versions_in, Commit, Versions,
};

fn named(eco: &str, name: &str) -> (String, String) {
    (eco.to_string(), name.to_string())
}

fn changes_from(
    commits: &[Commit],
    blobs: &HashMap<String, Vec<u8>>,
    own: &BTreeSet<Named>,
) -> Vec<ManifestChange> {
    let mut versions = Versions::default();
    for (format, blob, path) in versions_in(commits) {
        if let Some(bytes) = blobs.get(&blob) {
            versions.keep(format, blob, manifests::parse(&path, bytes));
        }
    }
    let quick = changes_of(commits, &versions, own);
    assert_eq!(quick, slow_changes_of(commits, blobs, own));
    quick
}

fn slow_declared(
    path: &str,
    bytes: Option<&Vec<u8>>,
    own: &BTreeSet<Named>,
) -> BTreeMap<Named, String> {
    let Some(bytes) = bytes else {
        return BTreeMap::new();
    };
    let mut out = BTreeMap::new();
    for d in manifests::parse(path, bytes) {
        let key = (d.ecosystem.word().to_string(), d.name);
        if own.contains(&key) {
            continue;
        }
        let entry: &mut String = out.entry(key).or_default();
        if entry.is_empty() {
            *entry = d.wanted;
        }
    }
    out
}

fn slow_changes_of(
    commits: &[Commit],
    blobs: &HashMap<String, Vec<u8>>,
    own: &BTreeSet<Named>,
) -> Vec<ManifestChange> {
    let mut holders: HashMap<Named, BTreeSet<String>> = HashMap::new();
    let mut out = Vec::new();
    for c in commits.iter().rev() {
        let mut touched: BTreeSet<Named> = BTreeSet::new();
        let mut held_before: BTreeSet<Named> = BTreeSet::new();
        let mut bumped: BTreeSet<Named> = BTreeSet::new();
        let mut read_files = Vec::new();
        for (path, before, after) in &c.files {
            let read = |oid: &Option<String>| oid.as_ref().and_then(|o| blobs.get(o));
            if (before.is_some() && read(before).is_none())
                || (after.is_some() && read(after).is_none())
            {
                continue;
            }
            read_files.push((
                path,
                slow_declared(path, read(before), own),
                slow_declared(path, read(after), own),
            ));
        }
        let paths: BTreeSet<&String> = read_files.iter().map(|(path, _, _)| *path).collect();
        for (_, was, now) in &read_files {
            for (name, wanted) in now {
                if let Some(old) = was.get(name) {
                    if !old.is_empty() && !wanted.is_empty() && old != wanted {
                        bumped.insert(name.clone());
                    }
                }
            }
            for name in was.keys().chain(now.keys()) {
                let elsewhere = holders
                    .get(name)
                    .is_some_and(|h| h.iter().any(|p| !paths.contains(p)));
                if was.contains_key(name) || elsewhere {
                    held_before.insert(name.clone());
                }
                touched.insert(name.clone());
            }
        }
        for (path, was, now) in &read_files {
            for name in was.keys().chain(now.keys()) {
                let held = holders.entry(name.clone()).or_default();
                if now.contains_key(name) {
                    held.insert((*path).clone());
                } else {
                    held.remove(*path);
                }
            }
        }
        let holds = |name: &Named| holders.get(name).is_some_and(|h| !h.is_empty());
        let before = |name: &Named| held_before.contains(name);
        let added: Vec<Named> = touched
            .iter()
            .filter(|n| !before(n) && holds(n))
            .cloned()
            .collect();
        let removed: Vec<Named> = touched
            .iter()
            .filter(|n| before(n) && !holds(n))
            .cloned()
            .collect();
        if added.is_empty() && removed.is_empty() && bumped.is_empty() {
            continue;
        }
        out.push(ManifestChange {
            at: c.at,
            bot: is_bot(&c.email) || is_bot(&c.name),
            author: c.name.clone(),
            added,
            removed,
            bumped: bumped.into_iter().collect(),
        });
    }
    out
}

struct Dice(u64);

impl Dice {
    fn roll(&mut self, sides: usize) -> usize {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut x = self.0;
        x = (x ^ (x >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        x = (x ^ (x >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        ((x ^ (x >> 31)) % sides as u64) as usize
    }
}

const PATHS: [&str; 18] = [
    "package.json",
    "Cargo.toml",
    "README.md",
    "a/package.json",
    "a/b/Cargo.toml",
    "a-b/Cargo.toml",
    "a.b/go.mod",
    "src/main.rs",
    "node_modules/x/package.json",
    "vendor/y/go.mod",
    "examples/e/Cargo.toml",
    "requirements.txt",
    "requirements/dev.txt",
    ".github/workflows/ci.yml",
    "we\"ird/package.json",
    "Gemfile",
    "Gemfile/inner/package.json",
    "net/App.csproj",
];

type Tree = BTreeMap<&'static str, (&'static str, String)>;

fn content(path: &str, dice: &mut Dice) -> String {
    let version = dice.roll(3) + 1;
    let name = ["left", "right", "up"][dice.roll(3)];
    match path.rsplit('/').next().unwrap_or(path) {
        "package.json" => format!("{{\"dependencies\":{{\"{name}\":\"^{version}.0.0\"}}}}"),
        "Cargo.toml" => format!("[dependencies]\n{name} = \"{version}\"\n"),
        "go.mod" => format!("module m\nrequire example.com/{name} v1.{version}.0\n"),
        "ci.yml" => format!("jobs:\n  a:\n    steps:\n      - uses: act/{name}@v{version}\n"),
        "Gemfile" => format!("gem '{name}', '{version}.0'\n"),
        _ => format!("{name}=={version}.0\n"),
    }
}

fn put(tree: &mut Tree, path: &'static str, file: (&'static str, String)) {
    let inside = |outer: &str, inner: &str| {
        inner
            .strip_prefix(outer)
            .is_some_and(|rest| rest.starts_with('/'))
    };
    tree.retain(|held, _| !inside(held, path) && !inside(path, held));
    tree.insert(path, file);
}

fn stirred(tree: &mut Tree, dice: &mut Dice) {
    for _ in 0..=dice.roll(3) {
        let path = PATHS[dice.roll(PATHS.len())];
        let to = PATHS[dice.roll(PATHS.len())];
        match dice.roll(8) {
            0 => {
                tree.remove(path);
            }
            1 | 2 => {
                if let Some(file) = tree.remove(path) {
                    put(tree, to, file);
                }
            }
            3 => {
                if let Some(file) = tree.get_mut(path) {
                    file.0 = if file.0 == "100644" {
                        "100755"
                    } else {
                        "100644"
                    };
                }
            }
            4 => put(tree, path, ("120000", "a/package.json".to_string())),
            _ => {
                let text = content(path, dice);
                put(tree, path, ("100644", text));
            }
        }
    }
}

fn git_in(dir: &Path, args: &[&str], input: &str) {
    use std::io::Write as _;
    let mut child = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .expect("git");
    child
        .stdin
        .take()
        .expect("stdin")
        .write_all(input.as_bytes())
        .expect("written");
    assert!(child.wait().expect("git ended").success(), "git {args:?}");
}

fn made_up(dir: &Path, seed: u64, commits: usize) {
    let mut dice = Dice(seed);
    let mut stream = String::new();
    let mut trees: Vec<Tree> = Vec::new();
    for i in 0..commits {
        let count = match dice.roll(20) {
            0 => 0,
            1..=13 => 1,
            14..=18 => 2,
            _ => 3,
        };
        let mut parents: Vec<usize> = Vec::new();
        for _ in 0..count.min(i) {
            let p = i - 1 - dice.roll(i.min(7));
            if !parents.contains(&p) {
                parents.push(p);
            }
        }
        if i + 1 == commits && parents.is_empty() {
            parents.push(i - 1);
        }
        let mut tree = Tree::new();
        for &path in &PATHS {
            let held: Vec<_> = parents.iter().map(|&p| trees[p].get(path)).collect();
            if held.is_empty() {
                continue;
            }
            if let Some(file) = held[dice.roll(held.len())] {
                put(&mut tree, path, file.clone());
            }
        }
        if parents.len() < 2 || dice.roll(4) == 0 {
            stirred(&mut tree, &mut dice);
        }
        let at = 1_700_000_000 + (i / 3 + dice.roll(4)) * 3600;
        let by = ["Ann Example", "Zo\u{eb} Example", "helper[bot]"][dice.roll(3)];
        let _ = write!(
            stream,
            "commit refs/made/{i}\nmark :{}\nauthor {by} <who@example.com> {at} +0000\ncommitter {by} <who@example.com> {at} +0000\ndata 2\nc\n",
            i + 1
        );
        for (n, p) in parents.iter().enumerate() {
            let word = if n == 0 { "from" } else { "merge" };
            let _ = writeln!(stream, "{word} :{}", p + 1);
        }
        stream.push_str("deleteall\n");
        for (path, (mode, text)) in &tree {
            let path = path.replace('"', "\\\"");
            let _ = write!(
                stream,
                "M {mode} inline \"{path}\"\ndata {}\n{text}\n",
                text.len()
            );
        }
        stream.push('\n');
        trees.push(tree);
    }
    let _ = write!(
        stream,
        "reset refs/heads/main\nfrom :{commits}\n\nreset refs/heads/side\nfrom :{}\n\n",
        commits / 2 + 1
    );
    git_in(dir, &["init", "-q", "-b", "main"], "");
    let import = [
        "-c",
        "core.protectNTFS=false",
        "fast-import",
        "--quiet",
        "--force",
    ];
    git_in(dir, &import, &stream);
}

fn blobs_of(repo: &GixRepo, commits: &[Commit]) -> HashMap<String, Vec<u8>> {
    versions_in(commits)
        .into_iter()
        .filter_map(|(_, blob, _)| {
            let bytes = repo.blob(commitscape_core::Oid::from_hex(&blob)?)?;
            Some((blob, bytes))
        })
        .collect()
}

#[test]
fn the_index_gives_the_commits_git_log_gives_whatever_was_merged_renamed_or_deleted() {
    let mut listed = 0;
    for seed in 0..60 {
        let dir = tempfile::tempdir().expect("a folder");
        made_up(dir.path(), seed, 20 + seed as usize);
        let repo = GixRepo::open(dir.path()).expect("a repository");
        let slow = by_log(dir.path()).expect("git log");
        let quick = by_index(&repo, &CacheOptions::default()).expect("an Index");
        assert_eq!(quick, slow, "seed {seed}");
        for rounds in [0, 1] {
            let sure = by_index_in(&repo, &CacheOptions::default(), rounds).expect("an Index");
            assert_eq!(sure, slow, "seed {seed}, {rounds} rounds");
        }
        listed += slow.len();
    }
    assert!(listed > 300, "{listed}");
}

#[test]
fn a_history_kept_in_the_cache_is_the_history_read_afresh_as_the_repository_grows() {
    let none = BTreeSet::new();
    for seed in 100..106 {
        let dir = tempfile::tempdir().expect("a folder");
        let cache = tempfile::tempdir().expect("a folder");
        let kept = CacheOptions {
            root: Some(cache.path().to_path_buf()),
            key: Some("made/up".into()),
        };
        for commits in [30, 70] {
            made_up(dir.path(), seed, commits);
            let repo = GixRepo::open(dir.path()).expect("a repository");
            let commits = by_log(dir.path()).expect("git log");
            let slow = slow_changes_of(&commits, &blobs_of(&repo, &commits), &none);
            for _ in 0..2 {
                assert_eq!(changes(&repo, &none, true, &kept), Ok(slow.clone()));
            }
            assert_eq!(
                changes(&repo, &none, true, &CacheOptions::default()),
                Ok(slow)
            );
        }
    }
}

#[test]
fn a_shallow_clone_and_a_repository_without_commits_say_why_nothing_was_read() {
    let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../fixtures");
    let why = |path: &Path| {
        let repo = GixRepo::open(path).expect("a repository");
        changes(&repo, &BTreeSet::new(), true, &CacheOptions::default()).err()
    };
    assert!(why(&fixtures.join("shallow")).is_some_and(|w| w.contains("only its newest commits")));
    assert!(why(&fixtures.join("empty")).is_some_and(|w| w.contains("could not read")));
}

#[test]
fn the_log_keeps_manifest_changes_with_their_blobs_newest_first() {
    let log = "\u{1}c3\u{1f}300\u{1f}dependabot[bot]\u{1f}49699333+dependabot[bot]@users.noreply.github.com\n\n:100644 100644 b2 b3 M\tweb/package.json\n\u{1}c2\u{1f}200\u{1f}Ann\u{1f}ann@example.com\n\n:100644 100644 aa bb M\tREADME.md\n\u{1}c1\u{1f}100\u{1f}Ann\u{1f}ann@example.com\n\n:000000 100644 0000000000000000000000000000000000000000 b1 A\tweb/package.json\n:000000 100644 0000000000000000000000000000000000000000 n1 A\tnode_modules/x/package.json\n";
    let commits = read_log(log);
    assert_eq!(commits.len(), 2);
    assert_eq!(
        (commits[0].at, commits[0].name.as_str()),
        (300, "dependabot[bot]")
    );
    assert_eq!(
        commits[1].files,
        vec![("web/package.json".to_string(), None, Some("b1".to_string()))]
    );
}

#[test]
fn changes_count_additions_removals_and_bumps_once_across_manifests() {
    let log = "\u{1}c4\u{1f}400\u{1f}Bob\u{1f}bob@example.com\n\n:100644 000000 a2 0000000000000000000000000000000000000000 D\ta/package.json\n\u{1}c3\u{1f}300\u{1f}dependabot[bot]\u{1f}bot@example.com\n\n:100644 100644 a1 a2 M\ta/package.json\n\u{1}c2\u{1f}200\u{1f}Ann\u{1f}ann@example.com\n\n:000000 100644 0000000000000000000000000000000000000000 b1 A\tb/package.json\n\u{1}c1\u{1f}100\u{1f}Ann\u{1f}ann@example.com\n\n:000000 100644 0000000000000000000000000000000000000000 a1 A\ta/package.json\n";
    let blobs: HashMap<String, Vec<u8>> = [
        (
            "a1",
            r#"{"name":"a","dependencies":{"react":"^18.0.0","b":"1.0.0"}}"#,
        ),
        (
            "a2",
            r#"{"name":"a","dependencies":{"react":"^19.0.0","b":"1.0.0"}}"#,
        ),
        (
            "b1",
            r#"{"name":"b","dependencies":{"react":"^18.0.0","lodash":"^4"}}"#,
        ),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_string(), v.as_bytes().to_vec()))
    .collect();
    let own: BTreeSet<(String, String)> = [named("npm", "a"), named("npm", "b")].into();
    let changes = changes_from(&read_log(log), &blobs, &own);
    let shape: Vec<(i64, usize, usize, usize, bool)> = changes
        .iter()
        .map(|c| (c.at, c.added.len(), c.removed.len(), c.bumped.len(), c.bot))
        .collect();
    assert_eq!(
        shape,
        vec![
            (100, 1, 0, 0, false),
            (200, 1, 0, 0, false),
            (300, 0, 0, 1, true),
        ]
    );
    assert_eq!(changes[0].added, vec![named("npm", "react")]);
    assert_eq!(changes[1].added, vec![named("npm", "lodash")]);
}

#[test]
fn a_bump_on_one_branch_after_a_removal_on_another_is_not_an_addition() {
    let log = "\u{1}c3\u{1f}300\u{1f}Bob\u{1f}bob@example.com\n\n:100644 100644 a1 a3 M\ta/package.json\n\u{1}c2\u{1f}200\u{1f}Ann\u{1f}ann@example.com\n\n:100644 100644 a1 a2 M\ta/package.json\n\u{1}c1\u{1f}100\u{1f}Ann\u{1f}ann@example.com\n\n:000000 100644 0000000000000000000000000000000000000000 a1 A\ta/package.json\n";
    let blobs: HashMap<String, Vec<u8>> = [
        (
            "a1",
            r#"{"name":"a","dependencies":{"x":"1.0.0","y":"1.0.0"}}"#,
        ),
        ("a2", r#"{"name":"a","dependencies":{"y":"1.0.0"}}"#),
        (
            "a3",
            r#"{"name":"a","dependencies":{"x":"2.0.0","y":"1.0.0"}}"#,
        ),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_string(), v.as_bytes().to_vec()))
    .collect();
    let own: BTreeSet<(String, String)> = [named("npm", "a")].into();
    let changes = changes_from(&read_log(log), &blobs, &own);
    let shape: Vec<(i64, usize, usize, usize)> = changes
        .iter()
        .map(|c| (c.at, c.added.len(), c.removed.len(), c.bumped.len()))
        .collect();
    assert_eq!(shape, vec![(100, 2, 0, 0), (200, 0, 1, 0), (300, 0, 0, 1)]);
    assert_eq!(changes[2].bumped, vec![named("npm", "x")]);
}
