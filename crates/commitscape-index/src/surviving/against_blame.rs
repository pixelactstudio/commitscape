#![allow(clippy::panic, clippy::indexing_slicing)]

use std::path::Path;

use super::*;
use crate::blame::{blame_lines, line_count};
use crate::cache::LineStore;
use crate::gix_source::made::{git, history, Random};
use crate::scripted::blob_of;
use crate::source::RawChangeKind::{Added, Deleted, Modified};
use crate::source::{RawChangeKind, RepoSource};
use crate::{index_from_scratch, line_pass, parent_table, GixRepo, LinePlan, ScriptedRepo};

type Text = Vec<String>;
type Files = BTreeMap<&'static str, (Oid, Text)>;

const PATHS: [&str; 9] = [
    "a.rs",
    "b.rs",
    "lib/a.rs",
    "lib/b.rs",
    "src/a.rs",
    "src/b.rs",
    "src/deep/a.rs",
    "src/deep/run.py",
    "tools/run.py",
];

struct Writing {
    random: Random,
    repo: ScriptedRepo,
    texts: Vec<(Text, Oid)>,
}

impl Writing {
    fn line(&mut self) -> String {
        match self.random.below(4) {
            0 => "}\n".to_string(),
            1 => "\n".to_string(),
            _ => format!("    line {};\n", self.random.below(14)),
        }
    }

    fn fresh(&mut self) -> Text {
        let lines = self.random.below(24);
        (0..lines).map(|_| self.line()).collect()
    }

    fn whole(lines: &[String]) -> Text {
        let text = lines.concat();
        text.split_inclusive('\n').map(str::to_string).collect()
    }

    fn edited(&mut self, text: &Text) -> Text {
        let mut lines = text.clone();
        for _ in 0..1 + self.random.below(3) {
            let at = self.random.below(lines.len() + 1);
            let some = (at + 1 + self.random.below(5)).min(lines.len());
            match self.random.below(12) {
                0..=2 => {
                    let new = self.line();
                    lines.insert(at, new);
                }
                3 | 4 => {
                    lines.drain(at..some);
                }
                5 | 6 => {
                    for line in lines.iter_mut().take(some).skip(at) {
                        line.insert_str(0, ["  ", "\t"][self.random.below(2)]);
                    }
                }
                7 => {
                    let crlf = lines.iter().any(|l| l.ends_with("\r\n"));
                    for line in &mut lines {
                        *line = match crlf {
                            true => line.replace("\r\n", "\n"),
                            false => line.replace('\n', "\r\n"),
                        };
                    }
                }
                8 => {
                    if let Some(last) = lines.last_mut().filter(|l| l.ends_with('\n')) {
                        last.pop();
                    }
                }
                9 => {
                    let moved: Vec<String> = lines.drain(at..some).collect();
                    let to = self.random.below(lines.len() + 1);
                    drop(lines.splice(to..to, moved));
                }
                10 => {
                    let binary = lines.iter().any(|l| l.contains('\0'));
                    lines.retain(|l| !l.contains('\0'));
                    if !binary {
                        lines.insert(0, "\0\n".to_string());
                    }
                }
                _ => {
                    for line in &mut lines {
                        *line = line.replace("line 1", "line 2");
                    }
                }
            }
        }
        Writing::whole(&lines)
    }

    fn woven(&mut self, ours: &Text, theirs: &Text) -> Text {
        let (mut ours, mut theirs) = (ours.iter(), theirs.iter());
        let mut lines = Text::new();
        while ours.len() + theirs.len() > 0 {
            lines.extend(ours.by_ref().take(self.random.below(9)).cloned());
            lines.extend(theirs.by_ref().take(self.random.below(9)).cloned());
        }
        Writing::whole(&lines)
    }

    fn kept(&mut self, text: Text) -> (Oid, Text) {
        if let Some((_, id)) = self.texts.iter().find(|t| t.0 == text) {
            return (*id, text);
        }
        let id = blob_of(text.concat().as_bytes());
        self.repo = std::mem::take(&mut self.repo).blob(id, &text.concat());
        self.texts.push((text.clone(), id));
        (id, text)
    }

    fn change(&mut self, files: &mut Files) {
        let path = PATHS[self.random.below(PATHS.len())];
        let to = PATHS[self.random.below(PATHS.len())];
        let held = files.get(path).cloned();
        let text = match (&held, self.random.below(10)) {
            (None, _) => self.fresh(),
            (Some(_), 0) => {
                files.remove(path);
                return;
            }
            (Some(file), 1) => {
                files.remove(path);
                files.insert(to, file.clone());
                return;
            }
            (Some((_, text)), 2 | 3) => {
                let text = self.edited(text);
                files.remove(path);
                let file = self.kept(text);
                files.insert(to, file);
                return;
            }
            (Some((_, text)), 4) if text.len() < 60 => {
                let old = self.random.below(self.texts.len());
                let old = self.texts[old].0.clone();
                [text.as_slice(), old.as_slice()].concat()
            }
            (Some((_, text)), _) => self.edited(text),
        };
        let file = self.kept(Writing::whole(&text));
        files.insert(path, file);
    }
}

fn scripted(seed: u64, commits: usize) -> ScriptedRepo {
    let mut writing = Writing {
        random: Random::new(seed),
        repo: ScriptedRepo::new(),
        texts: Vec::new(),
    };
    let people = [
        ("Ada", "ada@example.com"),
        ("Bob", "bob@example.com"),
        ("Cy", "cy@example.com"),
    ];
    let a_merge_in = [1, 3][seed as usize % 2];
    let mut made: Vec<Files> = Vec::new();
    for n in 0..commits {
        let near = |random: &mut Random| n - 1 - random.below(n.min(5));
        let first = (n > 0).then(|| near(&mut writing.random));
        let second = first.map(|_| near(&mut writing.random));
        let second = second.filter(|&s| Some(s) != first && writing.random.below(a_merge_in) == 0);
        let before = first.map(|p| made[p].clone()).unwrap_or_default();
        let mut files = before.clone();
        if let Some(theirs) = second.map(|p| made[p].clone()) {
            for path in PATHS {
                let ours = files.get(path).map(|f| f.1.clone()).unwrap_or_default();
                match (theirs.get(path), writing.random.below(5)) {
                    (Some((_, theirs)), 0 | 1) if ours.len() + theirs.len() < 200 => {
                        let both = writing.woven(&ours, theirs);
                        let file = writing.kept(both);
                        files.insert(path, file);
                    }
                    (Some(file), 0..=3) => drop(files.insert(path, file.clone())),
                    (None, 0) => drop(files.remove(path)),
                    _ => {}
                }
            }
        }
        let changes = match (second, writing.random.below(8)) {
            (Some(_), 0..=5) => 0,
            (_, 0) => 7,
            _ => 1 + writing.random.below(3),
        };
        for _ in 0..changes {
            writing.change(&mut files);
        }

        let mut changes: Vec<(&[u8], RawChangeKind, Oid)> = Vec::new();
        for path in PATHS {
            let change = match (before.get(path), files.get(path)) {
                (None, Some((id, _))) => (Added, *id),
                (Some((id, _)), None) => (Deleted, *id),
                (Some((old, _)), Some((new, _))) if old != new => (Modified, *new),
                _ => continue,
            };
            changes.push((path.as_bytes(), change.0, change.1));
        }
        let person = people[writing.random.below(people.len())];
        let time = 1_600_000_000 + n as i64 * 90_000 - writing.random.below(300_000) as i64;
        let repo = std::mem::take(&mut writing.repo);
        writing.repo = match (first, second) {
            (Some(first), Some(second)) => {
                repo.at(first as u32 + 1)
                    .merge(time, person, second as u32 + 1, &changes)
            }
            (Some(first), None) => repo.at(first as u32 + 1).commit(time, person, &changes),
            _ => repo.commit(time, person, &changes),
        };
        made.push(files);
    }
    let last = made.pop().unwrap_or_default();
    last.iter().fold(writing.repo, |repo, (path, (_, text))| {
        repo.head_file(path.as_bytes(), &text.concat())
    })
}

fn owners(survival: &Survival<'_>, ownership: &Ownership) -> Vec<(Vec<u8>, Vec<Oid>)> {
    let files = survival.head_files().into_iter();
    files
        .map(|(h, path)| (path.to_vec(), ownership.lines(path, h.blob).unwrap()))
        .collect()
}

fn by_blame<S: BlameSource>(source: &S, survival: &Survival<'_>) -> Vec<(Vec<u8>, Vec<Oid>)> {
    let files = survival.head_files();
    let (mut asked, mut lines) = (Vec::new(), Vec::new());
    for (h, path) in &files {
        for line in 0..h.loc {
            asked.push(BlameFile {
                path: path.to_vec(),
                blob: h.blob,
            });
            lines.push(vec![(line, 1)]);
        }
    }
    let mut owners = vec![None; asked.len()];
    let walked = blame_lines(
        source,
        survival.head,
        &asked,
        &lines,
        survival.pass_through(),
        &|_, _| true,
        &mut |i, blamed| owners[i] = blamed.first().map(|b| b.0),
    );
    assert_eq!(walked.unwrap(), Walked::Finished);
    let mut owners = owners.into_iter().map(Option::unwrap);
    let of_file = |(h, path): (&HeadFile, &[u8])| {
        let owners = owners.by_ref().take(h.loc as usize).collect();
        (path.to_vec(), owners)
    };
    files.into_iter().map(of_file).collect()
}

fn assert_same(ours: &[(Vec<u8>, Vec<Oid>)], blame: &[(Vec<u8>, Vec<Oid>)], say: &str) {
    assert_eq!(ours.len(), blame.len(), "{say}");
    for ((path, ours), (_, blame)) in ours.iter().zip(blame) {
        let lines = ours.iter().zip(blame).enumerate();
        let unlike: Vec<_> = lines.filter(|(_, (ours, blame))| ours != blame).collect();
        let path = String::from_utf8_lossy(path);
        assert!(
            unlike.is_empty() && ours.len() == blame.len(),
            "{say}, {path}: {} lines, {} by blame, and these of ours and blame's: {unlike:?}",
            ours.len(),
            blame.len()
        );
    }
}

fn everyone<S: RepoSource>(
    survival: &Survival<'_>,
    source: &S,
    previous: Option<Ownership>,
) -> Ownership {
    let dir = survival.dir.as_deref();
    let trail = Trail::of(source, dir, survival.index).unwrap();
    let parents = parent_table(source, survival.index).unwrap();
    let past = Past {
        trail: &trail,
        parents: &parents,
    };
    let counted = survival.everyone(source, past, previous, None, &mut |_| None);
    let (ownership, everyone) = counted.unwrap();
    let lacks: Vec<String> = survival
        .head_files()
        .into_iter()
        .filter(|(_, path)| ownership.get(path).is_none())
        .map(|(_, path)| String::from_utf8_lossy(path).into_owned())
        .collect();
    assert!(lacks.is_empty(), "{lacks:?} of {}", ownership.len());
    assert!(ownership.complete);
    assert!(everyone.is_some());
    ownership
}

type Written = BTreeMap<(Vec<u8>, bool, i64), u64>;

fn folder_of(path: &[u8]) -> Vec<u8> {
    let end = path.iter().rposition(|&b| b == b'/').unwrap_or(0);
    path[..end].to_vec()
}

fn same_times(survival: &Survival<'_>, ownership: &Ownership, blame: &[(Vec<u8>, Vec<Oid>)]) {
    let index = survival.index;
    let apart: Vec<bool> = (0..index.paths.len()).map(|file| file % 3 == 0).collect();
    let times: HashMap<Oid, i64> = index.commits.iter().map(|c| (c.id, c.time)).collect();
    let mut expected = Written::new();
    for ((h, path), (_, owners)) in survival.head_files().into_iter().zip(blame) {
        for owner in owners {
            let key = (folder_of(path), apart[h.file.idx()], times[owner]);
            *expected.entry(key).or_default() += 1;
        }
    }
    let standing = survival.standing(ownership, Vec::new(), &apart);
    let paths: HashMap<_, _> = index.head.iter().map(|h| (h.file, h.path)).collect();
    let mut written = Written::new();
    for &(file, time, lines) in &standing.written {
        let folder = folder_of(index.paths.path_name(paths[&file]).unwrap());
        let before = written.insert((folder, apart[file.idx()], time), lines);
        assert_eq!(before, None);
    }
    assert_eq!(written, expected);
}

fn cached(dir: &Path) -> CacheOptions {
    CacheOptions {
        root: Some(dir.to_path_buf()),
        key: Some("acme/made".to_string()),
    }
}

fn same_as_blame<S: RepoSource + BlameSource>(source: &S, most: u32, say: &str) -> usize {
    let index = index_from_scratch(source).unwrap();
    let ignored: Vec<Oid> = index.commits.iter().step_by(7).map(|c| c.id).collect();
    let survival = Survival::new(&index, &ignored, most, &CacheOptions::default()).unwrap();
    let expected = by_blame(source, &survival);
    let ownership = everyone(&survival, source, None);
    let say = format!("{say}, at most {most}");
    assert_same(&owners(&survival, &ownership), &expected, &say);
    same_times(&survival, &ownership, &expected);

    let dir = tempfile::tempdir().unwrap();
    let options = cached(dir.path());
    let survival = Survival::new(&index, &ignored, most, &options).unwrap();
    let store = LineStore::for_repo(&options, &index.repo).unwrap();
    let plan = LinePlan {
        skip_commits: index.commits.iter().map(|c| c.changes_len > most).collect(),
        ..LinePlan::default()
    };
    line_pass(source, &index, &plan, Some(&store), &mut |_, _| {}).unwrap();
    for _ in 0..2 {
        assert!(survival.previous().is_none());
        let ownership = everyone(&survival, source, None);
        let say = format!("{say}, kept hunks");
        assert_same(&owners(&survival, &ownership), &expected, &say);
        std::fs::remove_file(survival.kept().unwrap()).unwrap();
    }
    expected.iter().map(|f| f.1.len()).sum()
}

#[test]
fn every_line_of_a_made_up_history_belongs_to_the_commit_blame_says() {
    let mut lines = 0;
    for seed in 1..=40 {
        let repo = scripted(seed, 45);
        for most in [1, 3, 50] {
            lines += same_as_blame(&repo, most, &format!("seed {seed}"));
        }
    }
    assert!(lines > 5000, "{lines}");
}

#[test]
fn every_line_of_a_made_up_repository_belongs_to_the_commit_blame_says() {
    let mut lines = 0;
    for seed in 71..=78 {
        let made = history(seed, 120);
        let repo = GixRepo::open(made.path()).unwrap();
        for most in [2, 50] {
            lines += same_as_blame(&repo, most, &format!("seed {seed}"));
        }
    }
    assert!(lines > 1000, "{lines}");
}

#[test]
fn a_later_head_takes_over_what_is_known_of_an_earlier_one() {
    for seed in 81..=83 {
        let made = history(seed, 120);
        let line = git(made.path(), &["rev-list", "--topo-order", "HEAD"]);
        let line: Vec<&str> = line.lines().collect();
        let dir = tempfile::tempdir().unwrap();
        let options = cached(dir.path());
        for back in [30, 12, 5, 9, 1, 0, 0] {
            let head = line[back.min(line.len() - 1)];
            git(made.path(), &["update-ref", "refs/heads/main", head]);
            let repo = GixRepo::open(made.path()).unwrap();
            let index = crate::load(&repo, &options, &mut |_| {}).unwrap().index;
            let survival = Survival::new(&index, &[], 4, &options).unwrap();
            let previous = survival.previous();
            assert_eq!(previous.is_none(), back == 30);
            let ownership = everyone(&survival, &repo, previous);
            let listed = git(made.path(), &["ls-tree", "-r", "-z", "HEAD"]);
            let there = |file: &(Vec<u8>, Vec<Oid>)| {
                let mut listed = listed.split('\0').filter_map(|l| l.split_once('\t'));
                listed.any(|(is, path)| path.as_bytes() == file.0 && is.contains(" blob "))
            };
            let mut ours = owners(&survival, &ownership);
            let mut blame = by_blame(&repo, &survival);
            ours.retain(there);
            blame.retain(there);
            assert!(!ours.is_empty());
            assert_same(&ours, &blame, &format!("seed {seed}, {back} back"));
        }
    }
}

#[test]
fn a_later_head_of_a_made_up_history_takes_over_what_is_known_of_an_earlier_one() {
    let options = CacheOptions::default();
    let mut lines = 0;
    for seed in 1..=40 {
        let later = scripted(seed, 45);
        let index = index_from_scratch(&later).unwrap();
        let ignored: Vec<Oid> = index.commits.iter().step_by(7).map(|c| c.id).collect();
        let survival = Survival::new(&index, &ignored, 50, &options).unwrap();
        let blame = by_blame(&later, &survival);
        let head = later.commit_id(45);
        let reached = |&n: &u32| {
            let earlier = later.commit_id(n);
            later.all_reachable(&[earlier], &[head]).unwrap()
        };
        for commits in (5..45).filter(reached).step_by(5) {
            let earlier = scripted(seed, commits as usize);
            let before = index_from_scratch(&earlier).unwrap();
            let known = Survival::new(&before, &ignored, 50, &options).unwrap();
            let known = everyone(&known, &earlier, None);
            let ownership = everyone(&survival, &later, Some(known));
            let say = format!("seed {seed}, known after {commits} commits");
            assert_same(&owners(&survival, &ownership), &blame, &say);
            lines += blame.iter().map(|f| f.1.len()).sum::<usize>();
        }
    }
    assert!(lines > 50_000, "{lines}");
}

fn fetching(
    survival: &Survival<'_>,
    repo: &ScriptedRepo,
    previous: Option<&Ownership>,
) -> (Ownership, Vec<usize>) {
    let past = Past {
        trail: &Trail::of(repo, None, survival.index).unwrap(),
        parents: &parent_table(repo, survival.index).unwrap(),
    };
    let lean = repo.clone().lean();
    let mut later = lean.clone();
    let mut fetched = Vec::new();
    let mut fetch = |lacks: &[Oid]| {
        assert!(lacks.iter().all(|&blob| later.fetch(blob)));
        fetched.push(lacks.len());
        Some(later.clone())
    };
    let counted = survival.everyone(&lean, past, previous.cloned(), None, &mut fetch);
    (counted.unwrap().0, fetched)
}

#[test]
fn a_clone_that_lacks_versions_tells_the_same_from_those_it_asks_for() {
    let options = CacheOptions::default();
    let (mut afresh, mut later) = (0, 0);
    for seed in 1..=40 {
        let repo = scripted(seed, 45);
        let index = index_from_scratch(&repo).unwrap();
        let survival = || Survival::new(&index, &[], 50, &options).unwrap();
        let expected = owners(&survival(), &everyone(&survival(), &repo, None));

        let reached = |&n: &u32| {
            let (earlier, head) = (repo.commit_id(n), repo.commit_id(45));
            repo.all_reachable(&[earlier], &[head]).unwrap()
        };
        let commits = (1..42).rev().find(reached).unwrap();
        let earlier = scripted(seed, commits as usize);
        let before = index_from_scratch(&earlier).unwrap();
        let at_before = Survival::new(&before, &[], 50, &options).unwrap();
        let known = everyone(&at_before, &earlier, None);

        let (ownership, fetched) = fetching(&survival(), &repo, None);
        let say = format!("seed {seed}");
        assert_same(&owners(&survival(), &ownership), &expected, &say);
        afresh += fetched.iter().sum::<usize>();
        let (ownership, fetched) = fetching(&survival(), &repo, Some(&known));
        let say = format!("{say}, known after {commits} commits");
        assert_same(&owners(&survival(), &ownership), &expected, &say);
        later += fetched.iter().sum::<usize>();
    }
    assert!(later < afresh, "{later} of {afresh}");
}

#[test]
fn a_merge_asks_for_few_versions_from_before_its_branches_parted() {
    const ADA: (&str, &str) = ("Ada", "ada@example.com");
    const BOB: (&str, &str) = ("Bob", "bob@example.com");
    let text = |lines: usize, others: &[usize]| -> String {
        let line = |n: usize| match others.contains(&n) {
            true => format!("theirs {n}\n"),
            false if n < lines => format!("ours {n}\n"),
            false => format!("line {n}\n"),
        };
        (0..60).map(line).collect()
    };
    let commit = |repo: ScriptedRepo, time: u32, other: Option<u32>, text: &str| {
        let id = blob_of(text.as_bytes());
        let (kind, person) = match time {
            1 => (Added, ADA),
            31.. => (Modified, BOB),
            _ => (Modified, ADA),
        };
        let (repo, change) = (repo.blob(id, text), [(&b"a.rs"[..], kind, id)]);
        match other {
            Some(other) => repo.merge(i64::from(time) * 100, person, other, &change),
            None => repo.commit(i64::from(time) * 100, person, &change),
        }
    };
    let main = (1..=30).fold(ScriptedRepo::new(), |repo, n| {
        commit(repo, n, None, &text(n as usize, &[]))
    });
    let options = CacheOptions::default();
    let earlier = main.clone().head_file(b"a.rs", &text(30, &[]));
    let before = index_from_scratch(&earlier).unwrap();
    let at_before = Survival::new(&before, &[], 50, &options).unwrap();
    let known = everyone(&at_before, &earlier, None);
    let fetched = |repo: ScriptedRepo, text: &str| {
        let repo = repo.head_file(b"a.rs", text);
        let index = index_from_scratch(&repo).unwrap();
        let survival = Survival::new(&index, &[], 50, &options).unwrap();
        let (ownership, fetched) = fetching(&survival, &repo, Some(&known));
        let expected = by_blame(&repo, &survival);
        assert_same(&owners(&survival, &ownership), &expected, "a merge");
        fetched
    };

    let theirs = commit(main.clone().at(25), 31, None, &text(25, &[50]));
    let merged = text(30, &[50]);
    let merge = commit(theirs.at(30), 32, Some(31), &merged);
    assert_eq!(fetched(merge, &merged), [3, 8]);

    let others = [50, 51, 52];
    let merges = (0..3).fold(main, |repo, n| {
        let (ours, first) = (30 + n, 31 + 3 * n as u32);
        let (before, after) = (&others[..n], &others[..=n]);
        let repo = commit(repo.at(first - 1), first, None, &text(ours + 1, before));
        let repo = commit(repo.at(first - 1), first + 1, None, &text(ours, after));
        let both = text(ours + 1, after);
        commit(repo.at(first), first + 2, Some(first + 1), &both)
    });
    assert_eq!(fetched(merges, &text(33, &others)), [10]);
}

#[test]
fn every_line_of_a_clone_cut_short_belongs_to_the_commit_blame_says() {
    let (mut cut, mut lines) = (0, 0);
    for seed in 71..=78 {
        let made = history(seed, 120);
        let url = format!("file://{}", made.path().display());
        let clones = tempfile::tempdir().unwrap();
        for depth in ["1", "3", "6", "10"] {
            let clone = clones.path().join(depth);
            let to = clone.to_str().unwrap();
            git(
                made.path(),
                &["clone", "-q", "--bare", "--depth", depth, &url, to],
            );
            let repo = GixRepo::open(&clone).unwrap();
            let index = index_from_scratch(&repo).unwrap();
            if !index.history_truncated {
                continue;
            }
            cut += 1;
            let options = CacheOptions::default();
            let mut survival = Survival::new(&index, &[], 50, &options).unwrap();
            survival.blame_all(&repo.threads(), None).unwrap();
            let mut ours = owners(&survival, &everyone(&survival, &repo, None));
            let mut blame = by_blame(&repo, &survival);
            for (_, owners) in ours.iter_mut().chain(&mut blame) {
                owners.sort_unstable();
            }
            assert_same(&ours, &blame, &format!("seed {seed}, {depth} deep"));
            lines += blame.iter().map(|f| f.1.len()).sum::<usize>();

            let past = Past {
                trail: &Trail::of(&repo, None, &index).unwrap(),
                parents: &parent_table(&repo, &index).unwrap(),
            };
            let wrote = who_wrote(&repo, &index, &options, past, survival.head, &[]);
            assert_eq!(wrote.unwrap(), None);
        }
    }
    assert!(cut > 20 && lines > 1000, "{cut} clones, {lines} lines");
}

#[test]
fn some_lines_of_files_at_any_commit_belong_to_the_commits_blame_says() {
    let mut random = Random::new(5);
    let mut told = 0;
    for seed in 101..=106 {
        let made = history(seed, 150);
        let repo = GixRepo::open(made.path()).unwrap();
        let index = index_from_scratch(&repo).unwrap();
        let trail = Trail::of(&repo, None, &index).unwrap();
        let past = Past {
            trail: &trail,
            parents: &parent_table(&repo, &index).unwrap(),
        };
        let dir = tempfile::tempdir().unwrap();
        let options = cached(dir.path());
        for _ in 0..25 {
            let at = index.commits[random.below(index.commits.len())].id;
            let listed = git(made.path(), &["ls-tree", "-r", "-z", &at.to_hex()]);
            let blobs = listed.split('\0').filter_map(|entry| {
                let (is, path) = entry.split_once('\t')?;
                let blob = is.split_once(" blob ")?.1;
                Some((path.as_bytes().to_vec(), Oid::from_hex(blob)?))
            });
            let blobs = blobs.filter(|_| random.below(4) == 0);
            let files: Vec<BlameFile> =
                blobs.map(|(path, blob)| BlameFile { path, blob }).collect();
            let some: Vec<SomeLines> = files
                .iter()
                .map(|file| {
                    let lines = line_count(&repo.blame_blob(file.blob).unwrap());
                    let run =
                        |random: &mut Random| (random.below(70) as u32, random.below(9) as u32);
                    SomeLines {
                        path: file.path.clone(),
                        lines,
                        runs: (0..random.below(4)).map(|_| run(&mut random)).collect(),
                    }
                })
                .collect();
            let ours = who_wrote(&repo, &index, &options, past, at, &some).unwrap();
            let runs: Vec<Vec<(u32, u32)>> = some.iter().map(|s| s.runs.clone()).collect();
            let mut blame: HashMap<Oid, u32> = HashMap::new();
            blame_lines(
                &repo,
                at,
                &files,
                &runs,
                &HashSet::new(),
                &|_, _| true,
                &mut |_, blamed| {
                    for (commit, lines) in blamed {
                        *blame.entry(commit).or_default() += lines;
                    }
                },
            )
            .unwrap();
            told += blame.values().sum::<u32>();
            assert_eq!(ours, Some(blame), "seed {seed}, at {at}");
        }
    }
    assert!(told > 1000, "{told}");
}
