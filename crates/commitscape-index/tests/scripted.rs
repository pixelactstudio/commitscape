#![allow(clippy::expect_used)]

use std::collections::{HashMap, HashSet};

use commitscape_core::{FileId, Index, Oid};
use commitscape_index::source::RawChangeKind::{Added, Deleted, Modified};
use commitscape_index::{
    index_from_scratch, index_incremental, reresolve_authors, IdentityRules, Mailmap, ScriptedRepo,
};

const ALICE: (&str, &str) = ("Alice Example", "alice@example.com");
const ALICE_WORK: (&str, &str) = ("A. Example", "alice@work.example.org");
const BOB: (&str, &str) = ("Bob Example", "bob@example.com");

fn blob(n: u8) -> Oid {
    let mut b = [0u8; 20];
    b[0] = n;
    Oid(b)
}

fn index(repo: &ScriptedRepo) -> Index {
    match index_from_scratch(repo) {
        Ok(i) => i,
        Err(never) => match never {},
    }
}

fn churn(idx: &Index) -> HashMap<String, u32> {
    let mut counts: HashMap<FileId, u32> = HashMap::new();
    for c in idx.commits.iter() {
        for ch in idx.changes_of(c) {
            *counts.entry(ch.file).or_default() += 1;
        }
    }
    counts
        .into_iter()
        .map(|(f, n)| (idx.paths.path_lossy(f), n))
        .collect()
}

#[test]
fn a_new_file_created_where_a_file_was_renamed_away_from_is_a_different_file() {
    let repo = ScriptedRepo::new()
        .commit(0, ALICE, &[(b"lib.rs", Added, blob(1))])
        .commit(1, ALICE, &[(b"lib.rs", Modified, blob(2))])
        .commit(
            2,
            ALICE,
            &[
                (b"lib.rs", Deleted, blob(2)),
                (b"lib_old.rs", Added, blob(2)),
            ],
        )
        .commit(3, ALICE, &[(b"lib.rs", Added, blob(3))])
        .commit(
            4,
            ALICE,
            &[
                (b"lib.rs", Modified, blob(4)),
                (b"lib_old.rs", Modified, blob(5)),
            ],
        );
    let idx = index(&repo);

    let old = idx.paths.get(b"lib_old.rs").expect("the moved file");
    let fresh = idx.paths.get(b"lib.rs").expect("the new file");
    assert_ne!(old, fresh);

    let churn = churn(&idx);
    assert_eq!(
        churn.get("lib_old.rs"),
        Some(&4),
        "created, edited, moved, edited"
    );
    assert_eq!(churn.get("lib.rs"), Some(&2), "created, edited");
}

#[test]
fn identity_follows_time_even_when_the_walk_does_not() {
    let repo = ScriptedRepo::new()
        .commit(10, ALICE, &[(b"a.txt", Added, blob(1))])
        .commit(
            20,
            ALICE,
            &[(b"a.txt", Deleted, blob(1)), (b"b.txt", Added, blob(1))],
        )
        .commit(30, ALICE, &[(b"b.txt", Modified, blob(2))]);
    let idx = index(&repo);
    assert_eq!(idx.paths.len(), 1, "one file, three commits");
    assert_eq!(churn(&idx).get("b.txt"), Some(&3));
}

fn branched() -> ScriptedRepo {
    ScriptedRepo::new()
        .commit(0, ALICE, &[(b"main.txt", Added, blob(1))])
        .commit(1, ALICE, &[(b"main.txt", Modified, blob(2))])
        .commit(2, BOB, &[(b"side.txt", Added, blob(3))])
        .commit(3, BOB, &[(b"side.txt", Modified, blob(4))])
        .at(2)
        .commit(4, ALICE, &[(b"main.txt", Modified, blob(5))])
        .commit(5, ALICE, &[(b"main.txt", Modified, blob(6))])
        .merge(6, ALICE, 4, &[])
}

#[test]
fn resuming_walks_only_what_is_not_indexed() {
    let repo = branched();
    let indexed: HashSet<Oid> = [1, 2, 5, 6].map(|n| repo.commit_id(n)).into();
    let resumed = match index_incremental(&repo, &indexed) {
        Ok(i) => i,
        Err(never) => match never {},
    };
    let mut times: Vec<i64> = resumed.commits.iter().map(|c| c.time).collect();
    times.sort_unstable();
    assert_eq!(
        times,
        vec![2, 3, 6],
        "the side commits are older than the frontier tip and must still be found"
    );
}

#[test]
fn a_fully_indexed_history_leaves_nothing_to_walk() {
    let repo = branched();
    let indexed: HashSet<Oid> = (1..=7).map(|n| repo.commit_id(n)).collect();
    let resumed = match index_incremental(&repo, &indexed) {
        Ok(i) => i,
        Err(never) => match never {},
    };
    assert!(resumed.commits.is_empty());
}

#[test]
fn a_mailmap_can_be_applied_to_an_existing_index_without_rewalking() {
    let repo = ScriptedRepo::new()
        .commit(0, ALICE, &[(b"a.txt", Added, blob(1))])
        .commit(1, ALICE_WORK, &[(b"a.txt", Modified, blob(2))])
        .commit(2, BOB, &[(b"a.txt", Modified, blob(3))]);
    let mut idx = index(&repo);
    assert_eq!(idx.authors.len(), 3, "no mailmap: three people");

    let mailmap = Mailmap::parse(b"Alice Example <alice@example.com> <alice@work.example.org>\n");
    reresolve_authors(&mut idx, &IdentityRules::from_mailmap(mailmap));
    assert_eq!(idx.authors.len(), 2, "the mailmap joins Alice's two forms");

    let first = idx.commits.first().and_then(|c| idx.author_of(c));
    let second = idx.commits.get(1).and_then(|c| idx.author_of(c));
    assert!(first.is_some() && first == second);
}

const JAN_1_2024: i64 = 1_704_067_200;
const DAY: i64 = 86_400;

#[test]
fn a_commit_keeps_its_authors_own_clock() {
    let written = JAN_1_2024 + DAY + 18 * 3600 + 10 * 60;
    let repo = ScriptedRepo::new()
        .commit(written + 2 * DAY, ALICE, &[(b"a.rs", Added, blob(1))])
        .authored(written, 330);
    let idx = index(&repo);
    let commit = idx.commits.first().expect("one commit");
    assert_eq!(commit.offset_minutes, 330);
    assert_eq!(
        commitscape_core::civil_from_unix(commit.author_clock()),
        (2024, 1, 2)
    );
    assert_eq!(
        commit.author_clock().rem_euclid(DAY),
        23 * 3600 + 40 * 60,
        "23:40 where the author was"
    );
}

#[test]
fn a_commit_message_gives_its_kind() {
    use commitscape_core::CommitKind::*;
    let cases: &[(&str, commitscape_core::CommitKind)] = &[
        ("feat: add the parser", Feature),
        ("feat(ui)!: redesign the header", Feature),
        ("fix: stop at EOF", Fix),
        ("docs(readme): explain the flags", Docs),
        ("refactor: split the walk", Refactor),
        ("test: cover renames", Test),
        ("perf: cache the tree", Performance),
        ("style: format", Style),
        ("ci: run on macOS", Build),
        ("build(deps): bump gix", Build),
        ("chore: release 0.2", Chore),
        ("Revert \"feat: add the parser\"", Revert),
        ("Merge branch 'main' into topic", Other),
        ("Fix the thing", Fix),
        ("[DevTools] Add a toggle", Feature),
        ("mm/slab: fix the leak", Fix),
        ("Tweak the walk", Other),
        (
            "fix: pair\n\nCo-authored-by: Bob Example <bob@example.com>",
            Fix,
        ),
    ];
    let mut repo = ScriptedRepo::new();
    for (n, (message, _)) in cases.iter().enumerate() {
        repo = repo
            .commit(n as i64, ALICE, &[(b"a.rs", Modified, blob(n as u8))])
            .said(message);
    }
    let idx = index(&repo);
    for (commit, (message, kind)) in idx.commits.iter().zip(cases) {
        assert_eq!(commit.kind, *kind, "{message:?}");
    }
}

#[test]
fn a_commit_whose_subject_says_nothing_takes_its_kind_from_its_files() {
    use commitscape_core::CommitKind::*;
    let cases: &[(&[u8], commitscape_core::CommitKind)] = &[
        (b"tests/a.rs", Test),
        (b"docs/guide.md", Docs),
        (b"Cargo.lock", Build),
        (b".github/workflows/ci.yml", Build),
        (b"src/a.rs", Other),
    ];
    let mut repo = ScriptedRepo::new();
    for (n, (path, _)) in cases.iter().enumerate() {
        repo = repo
            .commit(n as i64, ALICE, &[(path, Modified, blob(n as u8))])
            .said("Tweak things");
    }
    let idx = index(&repo);
    for (commit, (path, kind)) in idx.commits.iter().zip(cases) {
        assert_eq!(commit.kind, *kind, "{}", String::from_utf8_lossy(path));
    }
}
