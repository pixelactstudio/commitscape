#![allow(clippy::expect_used, clippy::indexing_slicing)]

#[path = "../../../crates/commitscape-metrics/tests/made_up/mod.rs"]
mod made_up;
#[path = "../../../crates/commitscape-metrics/tests/support/mod.rs"]
mod support;

use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use commitscape_core::{
    civil_from_unix, scope_of, AuthorId, CommitKind, CommitMeta, FileId, Index,
};
use commitscape_engine::answer;
use commitscape_engine::code::{self, CodeMoment, CodeStory};
use commitscape_engine::commits::{self, CommitQuery};
use commitscape_engine::git::{self, TreeOf};
use commitscape_engine::loaded::LoadedPack;
use commitscape_metrics::{compare_text, report_offset, Mainline, Span};
use commitscape_report::pack::{Pack, Reading};
use commitscape_report::report::Report;
use serde_json::{json, Value};

use made_up::Dice;

const DAY: i64 = 86_400;

fn loaded(seed: u64, commits: usize) -> LoadedPack {
    let made = made_up::history(seed, commits);
    let anchor = made.index.commits.last().map_or(support::EPOCH, |c| c.time);
    let mut pack = Pack::of(
        Report {
            name: "made/up".to_string(),
            index: made.index,
            anchor,
            span: Span::All,
            options: made.options,
            releases: Vec::new(),
            lines_counted: true,
            accounts: HashMap::new(),
            known: None,
            avatars: false,
            commit_link: None,
            emails: false,
            mainline: Default::default(),
            arrival: Default::default(),
            release_commits: Vec::new(),
            parents: Default::default(),
            extra: Default::default(),
        },
        Reading {
            lines_mainline: true,
            mainline: made.mainline,
            ..Reading::default()
        },
    );
    pack.logins = vec![(0, "Octo-One".to_string()), (3, "p7".to_string())];
    LoadedPack::of("made/up", pack)
}

fn packs() -> impl Iterator<Item = (u64, LoadedPack)> {
    (0..24u64).map(|seed| {
        let commits = match seed {
            0 => 0,
            1 => 1,
            2 => 9_000,
            n if n % 2 == 0 => 60,
            _ => 400,
        };
        (seed, loaded(seed, commits))
    })
}

struct Plain<'p> {
    pack: &'p Pack,
    index: &'p Index,
    mainline: Mainline<'p>,
}

impl<'p> Plain<'p> {
    fn of(held: &'p LoadedPack) -> Plain<'p> {
        Plain {
            pack: &held.pack,
            index: &held.pack.index,
            mainline: Mainline::of(&held.pack.mainline),
        }
    }

    fn path(&self, file: FileId) -> String {
        self.index.paths.path_lossy(file)
    }

    fn on_mainline(&self) -> impl Iterator<Item = &'p CommitMeta> + '_ {
        let commits = self.index.commits.iter().enumerate();
        commits
            .filter(move |(at, c)| !c.is_merge() && self.mainline.holds(*at))
            .map(|(_, c)| c)
    }

    fn head(&self) -> Vec<(String, FileId)> {
        let mut out: Vec<(String, FileId)> = self
            .index
            .head
            .iter()
            .map(|h| (self.path(h.file), h.file))
            .collect();
        out.sort_by(|a, b| compare_text(a.0.as_bytes(), b.0.as_bytes()));
        out
    }

    fn counted_changes(&self) -> impl Iterator<Item = (&'p CommitMeta, Vec<FileId>)> + '_ {
        self.on_mainline()
            .filter(move |c| !self.pack.options.is_bulk(c))
            .map(move |c| {
                let changes = self.index.changes_of(c);
                (c, changes.iter().map(|ch| ch.file).collect())
            })
    }

    fn who(&self, c: &CommitMeta) -> i64 {
        self.index.author_of(c).map_or(-1, |p| i64::from(p.0))
    }

    fn kind(&self, c: &CommitMeta) -> f64 {
        let place = CommitKind::EVERY.iter().position(|k| *k == c.kind);
        place.unwrap_or(0) as f64
    }

    fn matches(&self, at: usize, c: &CommitMeta, q: &CommitQuery, said: bool) -> bool {
        let offset = report_offset(self.index, self.mainline).unwrap_or(0);
        let written = c.time + i64::from(c.author_delta);
        let local = written + i64::from(c.offset_minutes) * 60;
        let landed = (c.time + i64::from(offset) * 60).div_euclid(DAY) as f64;
        let person = self.index.author_of(c).map_or(-1.0, |p| f64::from(p.0));
        let subject = self.index.subject_of(c);
        let text = self.index.subjects.get(c.subject()).expect("a subject");
        let text = String::from_utf8_lossy(text).to_lowercase();
        let author = match self.index.author_of(c) {
            Some(id) => {
                let name = self.index.authors.get(id).expect("an author").name;
                let logins = &self.pack.logins;
                let login = logins.iter().find(|l| l.0 == id.0);
                format!("{name} {}", login.map_or("", |l| &l.1))
            }
            None => "someone unknown ".to_string(),
        };
        let words = q.q.clone().unwrap_or_default().to_lowercase();
        q.person.is_none_or(|p| p == person)
            && q.kind.is_none_or(|k| k == self.kind(c))
            && q.from.is_none_or(|f| written as f64 >= f)
            && q.to.is_none_or(|t| written as f64 <= t)
            && q.since.is_none_or(|s| landed >= s)
            && q.until.is_none_or(|u| landed <= u)
            && q.weekday
                .is_none_or(|w| ((local.div_euclid(DAY) + 3) % 7) as f64 == w)
            && q.hour
                .is_none_or(|h| (local.rem_euclid(DAY) / 3_600) as f64 == h)
            && q.merges.is_none_or(|m| m != 0.0 || !c.is_merge())
            && q.mainline
                .is_none_or(|m| (m != 0.0) == self.mainline.holds(at))
            && q.scope
                .as_ref()
                .is_none_or(|s| scope_of(subject) == Some(s.to_lowercase()))
            && (said
                || words.split_whitespace().take(12).all(|w| {
                    text.contains(w)
                        || author.to_lowercase().contains(w)
                        || (commits::is_hash_start(w) && c.id.to_hex().starts_with(w))
                }))
    }
}

fn some<T: Clone>(dice: &mut Dice, one_in: usize, of: &[T]) -> Option<T> {
    dice.one_in(one_in).then(|| dice.pick(of).clone())
}

fn query(dice: &mut Dice, index: &Index) -> CommitQuery {
    let at = dice.below(index.commits.len().max(1));
    let commit = index.commits.get(at);
    let time = commit.map_or(0, |c| c.time);
    let near = [time as f64, (time - 9 * DAY) as f64, (time + DAY) as f64];
    let days = near.map(|t| (t / DAY as f64).floor());
    let sha = commit.map_or(String::new(), |c| c.id.to_hex());
    let start = sha.get(..7 + dice.below(34)).unwrap_or("").to_string();
    let words = [
        "fix",
        "Tweak things",
        "a",
        "p1",
        "P7 fix",
        "octo",
        "someone",
        "remove \u{c9}tude",
        "[wip]",
        "x.org the",
        "robot",
        "nothing like it",
        &start,
        "",
    ];
    let people = [0.0, 1.0, 2.0, 5.0, 11.0, 40.0, -1.0, 1.5];
    CommitQuery {
        person: some(dice, 4, &people),
        kind: some(dice, 5, &[0.0, 1.0, 2.0, 10.0, 0.5, 40.0]),
        from: some(dice, 6, &near),
        to: some(dice, 6, &near),
        since: some(dice, 6, &days),
        until: some(dice, 6, &days),
        weekday: some(dice, 7, &[0.0, 3.0, 6.0]),
        hour: some(dice, 7, &[0.0, 9.0, 23.0]),
        limit: some(dice, 2, &[1.0, 7.0, 200.0]),
        merges: some(dice, 4, &[0.0, 1.0]),
        mainline: some(dice, 4, &[0.0, 1.0]),
        q: some(dice, 2, &words).map(str::to_string),
        scope: some(dice, 6, &["parser", "Mm", "net", "none", "\u{e9}"]).map(str::to_string),
    }
}

#[test]
fn a_search_finds_what_a_look_at_every_commit_finds() {
    for (seed, held) in packs() {
        let dice = &mut Dice::new(seed ^ 0x5eac);
        let plain = Plain::of(&held);
        let head: HashSet<FileId> = plain.head().iter().map(|h| h.1).collect();
        let many = if seed == 2 { 12 } else { 60 };
        for _ in 0..many {
            let q = query(dice, plain.index);
            let folder = some(dice, 2, &["", "src/", "a/", "src/x.rs", "nope/"]);
            let every = plain.index.commits.iter().enumerate();
            let named: Vec<String> = every
                .clone()
                .filter(|_| dice.one_in(3))
                .map(|(_, c)| c.id.to_hex())
                .collect();
            let named = (folder.is_some() && dice.one_in(3)).then_some(named);
            let is_under = |c: &CommitMeta| {
                folder.is_none_or(|folder| {
                    !c.is_merge()
                        && plain.index.changes_of(c).iter().any(|ch| {
                            let path = plain.path(ch.file);
                            head.contains(&ch.file)
                                && if folder.is_empty() || folder.ends_with('/') {
                                    path.starts_with(folder)
                                } else {
                                    path == folder
                                }
                        })
                })
            };
            let want: Vec<String> = every
                .rev()
                .filter(|(_, c)| is_under(c))
                .filter(|&(at, c)| plain.matches(at, c, &q, named.is_some()))
                .map(|(_, c)| c.id.to_hex())
                .filter(|sha| named.as_ref().is_none_or(|n| n.contains(sha)))
                .collect();
            let mut found = Vec::new();
            let mut cursor: Option<String> = None;
            loop {
                let at = cursor.as_deref();
                let page = match folder {
                    Some(path) => commits::under(&held, path, &q, at, named.as_deref()),
                    None => commits::search(&held, &q, at),
                };
                assert_eq!(page.total, want.len(), "seed {seed}, {folder:?}, {q:?}");
                found.extend(page.shas);
                cursor = page.next;
                if cursor.is_none() || found.len() > want.len() {
                    break;
                }
            }
            assert_eq!(found, want, "seed {seed}, {folder:?}, {q:?}");
        }
    }
}

fn above(path: &str) -> Vec<&str> {
    let ends = path.match_indices('/').map(|(at, _)| at + 1);
    std::iter::once(0)
        .chain(ends)
        .map(|end| &path[..end])
        .collect()
}

type Makers = BTreeMap<i64, u32>;

fn told_of(tree: &Value, owners: &Value) -> Vec<(String, u64)> {
    let numbers: Vec<u64> = owners
        .as_array()
        .expect("owners")
        .iter()
        .filter_map(Value::as_u64)
        .collect();
    let named = |n: u64| tree["people"][n as usize]["name"].as_str();
    numbers
        .chunks(2)
        .map(|o| (named(o[0]).expect("a name").to_string(), o[1]))
        .collect()
}

fn most(plain: &Plain<'_>, makers: &Makers) -> Vec<(String, u64)> {
    let mut all: Vec<(i64, u32)> = makers.iter().map(|(&who, &n)| (who, n)).collect();
    all.sort_by_key(|&(who, n)| (Reverse(n), who));
    all.truncate(3);
    let name = |who: i64| {
        let id = u32::try_from(who).ok().map(AuthorId);
        let author = id.and_then(|id| plain.index.authors.get(id));
        author.map_or("someone unknown".to_string(), |a| a.name.to_string())
    };
    all.into_iter()
        .map(|(who, n)| (name(who), u64::from(n)))
        .collect()
}

#[test]
fn the_tree_counts_what_a_plain_pass_counts_in_every_file_and_folder() {
    for (seed, held) in packs() {
        let plain = Plain::of(&held);
        let of = TreeOf {
            built_at: json!(1),
            head: "abc".to_string(),
            branch: "main".to_string(),
            raw: None,
            file_bytes: None,
        };
        let tree = git::tree(&held, &BTreeMap::new(), &of).expect("a tree");
        let tree: Value = serde_json::from_slice(&tree).expect("JSON");
        let head = plain.head();
        let mut files: HashMap<FileId, Makers> = HashMap::new();
        let mut folders: BTreeMap<String, (u32, i64, Makers)> = BTreeMap::new();
        for (c, changed) in plain.counted_changes() {
            let mut touched: BTreeSet<String> = BTreeSet::new();
            for file in changed {
                let Some((path, _)) = head.iter().find(|h| h.1 == file) else {
                    continue;
                };
                let by = files.entry(file).or_default();
                *by.entry(plain.who(c)).or_default() += 1;
                touched.extend(above(path).into_iter().map(str::to_string));
            }
            for folder in touched {
                let own = folders.entry(folder).or_default();
                own.0 += 1;
                own.1 = own.1.max(c.time);
                *own.2.entry(plain.who(c)).or_default() += 1;
            }
        }
        assert_eq!(tree["logged"], json!(plain.on_mainline().count()));
        assert_eq!(tree["paths"].as_array().map(Vec::len), Some(head.len()));
        for (n, (path, file)) in head.iter().enumerate() {
            let by = files.get(file).cloned().unwrap_or_default();
            assert_eq!(tree["paths"][n], json!(path));
            assert_eq!(tree["churn"][n], json!(by.values().sum::<u32>()));
            let owners = told_of(&tree, &tree["owners"][n]);
            assert_eq!(owners, most(&plain, &by), "seed {seed}, {path}");
        }
        let every: BTreeSet<&str> = head.iter().flat_map(|(p, _)| above(p)).collect();
        let mut listed: Vec<&str> = every.into_iter().collect();
        listed.sort_by(|a, b| compare_text(a.as_bytes(), b.as_bytes()));
        let dirs = tree["dirs"].as_array().expect("folders");
        assert_eq!(dirs.len(), listed.len());
        for (dir, path) in dirs.iter().zip(listed) {
            let (commits, last, by) = folders.get(path).cloned().unwrap_or_default();
            let inside = head.iter().filter(|(p, _)| p.starts_with(path)).count();
            assert_eq!(dir["path"], json!(path));
            assert_eq!(dir["files"], json!(inside));
            assert_eq!(dir["commits"], json!(commits), "seed {seed}, {path}");
            assert_eq!(dir["last"], json!(last), "seed {seed}, {path}");
            let owners = told_of(&tree, &dir["owners"]);
            assert_eq!(owners, most(&plain, &by), "seed {seed}, {path}");
        }
    }
}

fn plain_coupling(plain: &Plain<'_>, room: usize) -> BTreeMap<usize, Vec<u64>> {
    let place: HashMap<FileId, usize> = plain
        .head()
        .into_iter()
        .enumerate()
        .map(|(n, (_, file))| (file, n))
        .collect();
    let mut churn: HashMap<usize, u64> = HashMap::new();
    let mut pairs: HashMap<(usize, usize), u64> = HashMap::new();
    for (_, changed) in plain.counted_changes() {
        let touched: BTreeSet<usize> = changed
            .iter()
            .filter_map(|f| place.get(f).copied())
            .collect();
        for &n in &touched {
            *churn.entry(n).or_default() += 1;
        }
        if !(2..=30).contains(&touched.len()) {
            continue;
        }
        for &a in &touched {
            for &b in touched.range(a + 1..) {
                if pairs.len() < room || pairs.contains_key(&(a, b)) {
                    *pairs.entry((a, b)).or_default() += 1;
                }
            }
        }
    }
    let mut near: BTreeMap<usize, Vec<[u64; 3]>> = BTreeMap::new();
    for ((a, b), together) in pairs {
        if together < 3 {
            continue;
        }
        let union = churn[&a] + churn[&b] - together;
        let degree = (together as f64 * 1000.0 / union as f64 + 0.5).floor() as u64;
        near.entry(a)
            .or_default()
            .push([b as u64, together, degree]);
        near.entry(b)
            .or_default()
            .push([a as u64, together, degree]);
    }
    near.into_iter()
        .map(|(n, mut rows)| {
            rows.sort_by_key(|r| (Reverse(r[2]), Reverse(r[1]), r[0]));
            rows.truncate(6);
            (n, rows.concat())
        })
        .collect()
}

#[test]
fn files_change_together_as_a_plain_pass_finds_them_however_many_pairs_are_kept() {
    for (seed, held) in packs() {
        let plain = Plain::of(&held);
        let rooms: &[usize] = if seed == 2 {
            &[1, 300, 900, 2_500]
        } else {
            &[0, 1, 2, 7, 40, 200, 100_000]
        };
        for &room in rooms {
            let found = git::coupling_within(&held, room).expect("couplings");
            let found: Value = serde_json::from_slice(&found).expect("JSON");
            let want = plain_coupling(&plain, room);
            assert_eq!(found["of"], json!(want), "seed {seed}, room for {room}");
        }
    }
}

#[test]
fn the_log_replays_every_commit_with_its_files() {
    for (seed, held) in packs() {
        let plain = Plain::of(&held);
        let log = git::log(&held).expect("a log");
        let log: Value = serde_json::from_slice(&log).expect("JSON");
        let list = |name: &str| log[name].as_array().expect("a list").clone();
        let number = |v: &Value| v.as_i64().expect("a number");
        let (names, folder) = (list("names"), list("folder"));
        let path = |n: i64| {
            let around = &log["folders"][number(&folder[n as usize]) as usize];
            let (around, name) = (around.as_str(), names[n as usize].as_str());
            format!("{}{}", around.expect("a folder"), name.expect("a name"))
        };
        let (gaps, who, kept) = (list("gaps"), list("who"), list("kept"));
        let (sizes, files) = (list("sizes"), list("files"));
        let mut rest = files.iter().map(|n| path(number(n)));
        let mut time = 0;
        let mut found = Vec::new();
        for (n, gap) in gaps.iter().enumerate() {
            time += number(gap);
            let person = usize::try_from(number(&who[n])).ok();
            let person = person.map_or(-1, |p| number(&log["people"][p]["id"]));
            let changed: Vec<String> = rest.by_ref().take(number(&sizes[n]) as usize).collect();
            found.push((time, person, number(&kept[n]) == 1, changed));
        }
        assert_eq!(rest.next(), None);
        let commits = plain.index.commits.iter().filter(|c| !c.is_merge());
        let want: Vec<(i64, i64, bool, Vec<String>)> = commits
            .map(|c| {
                let changes = plain.index.changes_of(c).iter();
                let paths = changes.map(|ch| plain.path(ch.file)).collect();
                let counts = !plain.pack.options.is_bulk(c);
                (c.time, plain.who(c), counts, paths)
            })
            .collect();
        assert_eq!(found, want, "seed {seed}");
        let head: Vec<String> = plain
            .index
            .head
            .iter()
            .map(|h| plain.path(h.file))
            .collect();
        let told: Vec<String> = (0..head.len() as i64).map(path).collect();
        assert_eq!(told, head);
        let alive = list("alive").iter().filter(|a| number(a) == 1).count();
        assert_eq!(alive, head.len());
        let numbered: BTreeSet<i64> = files.iter().map(number).collect();
        let gone: Vec<i64> = numbered.range(head.len() as i64..).copied().collect();
        let met: Vec<i64> = (head.len() as i64..names.len() as i64).collect();
        assert_eq!(gone, met, "seed {seed}");
        let mut newest = head.len() as i64 - 1;
        for n in files.iter().map(number) {
            assert!(n <= newest + 1, "seed {seed}: numbered as they are met");
            newest = newest.max(n);
        }
    }
}

#[test]
fn a_folder_names_the_newest_commit_of_each_thing_in_it() {
    for (seed, held) in packs() {
        let plain = Plain::of(&held);
        for folder in ["", "src/", "src/ui/", "nope/"] {
            let mut want: Vec<(String, bool, String)> = Vec::new();
            let newest: Vec<&CommitMeta> = plain.on_mainline().collect();
            for c in newest.into_iter().rev() {
                for ch in plain.index.changes_of(c) {
                    let at_head = plain.index.head.iter().any(|h| h.file == ch.file);
                    let path = plain.path(ch.file);
                    let Some(inside) = path.strip_prefix(folder).filter(|_| at_head) else {
                        continue;
                    };
                    let (name, dir) = match inside.split_once('/') {
                        Some((name, _)) => (name.to_string(), true),
                        None => (inside.to_string(), false),
                    };
                    if !want.iter().any(|w| w.0 == name && w.1 == dir) {
                        want.push((name, dir, c.id.to_hex()));
                    }
                }
            }
            let found = git::folder_last(&held, folder).entries.into_iter();
            let found: Vec<(String, bool, String)> =
                found.map(|e| (e.name, e.dir, e.sha)).collect();
            assert_eq!(found, want, "seed {seed}, {folder}");
        }
    }
}

fn people_of<'c>(
    plain: &Plain<'_>,
    commits: impl Iterator<Item = &'c CommitMeta>,
) -> Vec<(u32, u32)> {
    let mut all: BTreeMap<u32, u32> = BTreeMap::new();
    for who in commits.filter_map(|c| u32::try_from(plain.who(c)).ok()) {
        if !plain.index.authors.is_bot(AuthorId(who)) {
            *all.entry(who).or_default() += 1;
        }
    }
    let mut all: Vec<(u32, u32)> = all.into_iter().collect();
    all.sort_by_key(|&(who, n)| (Reverse(n), who));
    all
}

struct Asked<'a> {
    path: &'a str,
    is_folder: bool,
    files: HashSet<FileId>,
    commits: Vec<&'a CommitMeta>,
}

fn assert_story(plain: &Plain<'_>, asked: &Asked<'_>, story: &CodeStory, at: &str) {
    let (index, commits) = (plain.index, &asked.commits);
    let kind = match (asked.files.is_empty(), asked.is_folder) {
        (true, _) => "missing",
        (false, true) => "folder",
        (false, false) => "file",
    };
    assert_eq!(story.kind, kind, "{at}");
    let rows = || index.head.iter().filter(|h| asked.files.contains(&h.file));
    assert_eq!(story.files, rows().count(), "{at}");
    assert_eq!(story.bytes, rows().map(|h| h.bytes).sum::<u64>(), "{at}");
    let counts = |c: &&CommitMeta| !plain.pack.options.is_bulk(c);
    let counted = || commits.iter().copied().filter(counts);
    assert_eq!(story.commits, commits.len(), "{at}");
    assert_eq!(story.counted as usize, counted().count(), "{at}");
    let everyone = people_of(plain, commits.iter().copied());
    assert_eq!(story.people, everyone.len(), "{at}");
    let moment = |m: &Option<CodeMoment>| m.as_ref().map(|m| (m.at, m.sha.clone()));
    let told = |c: Option<&&CommitMeta>| c.map(|c| (c.time, c.id.to_hex()));
    assert_eq!(moment(&story.last), told(commits.first()), "{at}");
    assert_eq!(moment(&story.born), told(commits.last()), "{at}");
    let owners = people_of(plain, counted());
    let holders = story.holders.iter().map(|h| (h.person.id, h.commits));
    let first: Vec<(u32, u32)> = owners.iter().copied().take(5).collect();
    assert_eq!(holders.collect::<Vec<_>>(), first, "{at}");
    let mut held = 0;
    let enough = owners.iter().position(|o| {
        held += o.1;
        f64::from(held) > 0.8 * counted().count() as f64
    });
    let factor = enough.map_or(owners.len(), |n| n + 1);
    let has_one = kind == "folder" && counted().count() > 0;
    assert_eq!(story.bus_factor, has_one.then_some(factor), "{at}");
    let kinds = |is: fn(CommitKind) -> bool| counted().filter(|c| is(c.kind)).count();
    assert_eq!(
        story.fixes as usize,
        kinds(|k| k == CommitKind::Fix),
        "{at}"
    );
    let classified = kinds(|k| k != CommitKind::Other);
    assert_eq!(story.classified as usize, classified, "{at}");
    let year = |c: &CommitMeta| civil_from_unix(c.time).0;
    let years: BTreeSet<i64> = commits.iter().map(|c| year(c)).collect();
    let found: Vec<i64> = story.years.iter().map(|y| y.year).collect();
    assert_eq!(found, years.into_iter().collect::<Vec<_>>(), "{at}");
    for y in &story.years {
        let here = || commits.iter().copied().filter(|c| year(c) == y.year);
        assert_eq!(y.commits as usize, here().count(), "{at}");
        let mut top = people_of(plain, here().filter(counts));
        top.truncate(3);
        let owners = y.owners.iter().map(|o| (o.person.id, o.commits));
        assert_eq!(owners.collect::<Vec<_>>(), top, "{at}");
        let shown: u32 = top.iter().map(|o| o.1).sum();
        let others = here().filter(counts).count() as u32 - shown;
        assert_eq!(y.others, others, "{at}");
        let changes = here().flat_map(|c| index.changes_of(c));
        let lines: Vec<(u64, u64)> = changes
            .filter(|ch| asked.files.contains(&ch.file))
            .filter_map(|ch| ch.lines())
            .map(|l| (u64::from(l.added), u64::from(l.removed)))
            .collect();
        let sum = |of: fn(&(u64, u64)) -> u64| {
            (!lines.is_empty()).then(|| lines.iter().map(of).sum::<u64>())
        };
        assert_eq!((y.added, y.removed), (sum(|l| l.0), sum(|l| l.1)), "{at}");
    }
    let earlier = index.paths.departures().filter(|(f, _)| {
        let is_file = kind == "file";
        is_file && asked.files.contains(f)
    });
    let earlier: BTreeSet<String> = earlier
        .map(|(_, p)| String::from_utf8_lossy(p).into_owned())
        .filter(|p| p != asked.path)
        .collect();
    let mut earlier: Vec<String> = earlier.into_iter().collect();
    earlier.sort_by(|a, b| compare_text(a.as_bytes(), b.as_bytes()));
    assert_eq!(story.paths, earlier, "{at}");
}

#[test]
fn a_story_and_a_log_tell_what_a_plain_pass_finds() {
    for (seed, held) in packs() {
        let plain = Plain::of(&held);
        let index = plain.index;
        let head = plain.head();
        let every = (0..index.paths.len() as u32).map(FileId);
        let newest: HashMap<String, FileId> = every.map(|f| (plain.path(f), f)).collect();
        let mut paths = BTreeSet::from(["", "nope/", "nope"].map(str::to_string));
        for (path, _) in head.iter().step_by(1 + head.len() / 12) {
            paths.insert(path.clone());
            paths.extend(above(path).into_iter().map(str::to_string));
        }
        for path in &paths {
            let is_folder = path.is_empty() || path.ends_with('/');
            let is_asked = |(p, f): &&(String, FileId)| {
                if is_folder {
                    p.starts_with(path.as_str())
                } else {
                    p == path && newest.get(p) == Some(f)
                }
            };
            let files: HashSet<FileId> = head.iter().filter(is_asked).map(|h| h.1).collect();
            let touches = |c: &&CommitMeta| {
                let mut changes = index.changes_of(c).iter();
                changes.any(|ch| files.contains(&ch.file))
            };
            let mut commits: Vec<&CommitMeta> = plain.on_mainline().filter(touches).collect();
            commits.reverse();
            let at = format!("seed {seed}, {path:?}");
            for page in [1, 2, 9] {
                let log = code::code_log(&held, path, page);
                let pages = commits.len().div_ceil(50).max(1);
                assert_eq!((log.total, log.pages), (commits.len(), pages), "{at}");
                let found: Vec<&str> = log.commits.iter().map(|c| c.sha.as_str()).collect();
                let here = commits.iter().skip((page as usize - 1) * 50).take(50);
                let want: Vec<String> = here.map(|c| c.id.to_hex()).collect();
                assert_eq!(found, want, "{at}, page {page}");
            }
            let asked = Asked {
                path,
                is_folder,
                files,
                commits,
            };
            assert_story(&plain, &asked, &code::story(&held, path), &at);
        }
    }
}

#[test]
fn parts_made_ahead_change_no_answer() {
    for ((seed, ahead), (_, asked)) in packs().zip(packs()).take(6) {
        for step in 0..=LoadedPack::STEPS {
            ahead.prepare(step);
        }
        assert!(ahead.facts().heap_bytes() > asked.facts().heap_bytes() || seed == 0);
        for path in ["/api/overview", "/api/people", "/api/map", "/api/risk"] {
            let told = |held: &LoadedPack| {
                answer::whole(held, path, &Default::default())
                    .map(|bytes| serde_json::from_slice::<Value>(&bytes).expect("JSON"))
            };
            assert_eq!(told(&ahead), told(&asked), "seed {seed}: {path}");
        }
        let log =
            |held: &LoadedPack| serde_json::to_value(code::code_log(held, "", 1)).expect("JSON");
        assert_eq!(log(&ahead), log(&asked), "seed {seed}: the history");
    }
}
