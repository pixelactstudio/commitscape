#![allow(clippy::expect_used, clippy::indexing_slicing)]

use std::path::{Path, PathBuf};
use std::time::Duration;

use commitscape_core::Index;
use commitscape_index::{
    index_from_scratch, load, parent_table, repo_dir, CacheOptions, GixRepo, Past, RepoSource,
    Survival, Survived, Trail,
};

const BULK: u32 = 50;
const BUDGET: Duration = Duration::from_secs(3600);

fn fixture(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../fixtures")
        .join(name)
}

fn compare(repo: &GixRepo, index: &Index, options: &CacheOptions) -> (usize, u64) {
    let ignored = repo.blame_ignore_revs().expect("ignored revisions");
    let threads = repo.threads();
    let survival = Survival::new(index, &ignored, BULK, options).expect("a head");
    let dir = repo_dir(options, &index.repo);
    let past = Past {
        trail: &Trail::of(repo, dir.as_deref(), index).expect("a trail"),
        parents: &parent_table(repo, index).expect("the parents"),
    };
    let (ownership, everyone) = survival
        .everyone(repo, past, None, None, &mut |_| None)
        .expect("everyone's lines");
    assert!(ownership.complete);
    let everyone = everyone.expect("a complete ownership");
    let mut oracle =
        Survival::new(index, &ignored, BULK, &CacheOptions::default()).expect("a head");
    let mut lines = 0;
    for e in &everyone {
        let want = oracle
            .person(&threads, e.person, BUDGET)
            .expect("blame for one person");
        assert_eq!(want, e.survived, "{:?}", e.person);
        if let Survived::Counted { lines: n, .. } = &e.survived {
            lines += n;
        }
    }
    (everyone.len(), lines)
}

#[test]
fn everyones_surviving_lines_from_the_ownership_match_blame_person_by_person_on_every_fixture() {
    let mut people = 0;
    let mut lines = 0;
    for name in [
        "linear",
        "coupling",
        "ownership",
        "renames",
        "bulk",
        "merges",
        "conflict",
        "rhythm",
        "lines",
        "survival",
        "detached",
        "tags",
        "crafted",
        "bare.git",
    ] {
        let repo = GixRepo::open(&fixture(name)).expect("opening fixture");
        let index = index_from_scratch(&repo).expect("indexing fixture");
        let (p, l) = compare(&repo, &index, &CacheOptions::default());
        people += p;
        lines += l;
    }
    assert!(people > 10, "{people}");
    assert!(lines > 50, "{lines}");
}

#[test]
#[ignore = "set COMMITSCAPE_ORACLE_REPO to a clone, and COMMITSCAPE_ORACLE_CACHE to its cache folder"]
fn everyones_surviving_lines_match_blame_person_by_person_on_a_real_repository() {
    let path = std::env::var("COMMITSCAPE_ORACLE_REPO").expect("COMMITSCAPE_ORACLE_REPO");
    let repo = GixRepo::open(Path::new(&path)).expect("opening the repository");
    let options = CacheOptions {
        root: std::env::var("COMMITSCAPE_ORACLE_CACHE")
            .ok()
            .map(PathBuf::from),
        key: std::env::var("COMMITSCAPE_ORACLE_KEY").ok(),
    };
    let index = load(&repo, &options, &mut |_| {})
        .expect("loading the Index")
        .index;
    let (people, lines) = compare(&repo, &index, &options);
    eprintln!("{people} people, {lines} surviving lines, the same as blame person by person");
}
