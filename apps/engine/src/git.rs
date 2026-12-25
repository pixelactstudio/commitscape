use std::borrow::Cow;
use std::collections::{BTreeMap, HashSet};
use std::ops::Range;

use commitscape_core::{AuthorId, CommitMeta, FileClass, FileId, Index, Oid};
use commitscape_metrics::facts::{folder_part, Folders, Postings, Tally, Track, NONE};
use commitscape_metrics::quick::{QuickMap, Seeded};
use commitscape_metrics::spread::spans;
use commitscape_report::api::PersonRef;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::json::{write, Object};
use crate::languages::{is_binary_path, language_of};
use crate::loaded::LoadedPack;
use crate::view::{path_of, Marked};

pub const GIT_FORMAT: u8 = 1;

pub const FILE_BINARY: u8 = 1;
pub const FILE_STORED: u8 = 2;
pub const FILE_BIG: u8 = 4;
pub const FILE_LINK: u8 = 8;
pub const FILE_BYTES_MAX: u64 = 256 * 1024;

const OWNERS_KEPT: usize = 3;
const COUPLED_KEPT: usize = 6;
const COUPLED_MIN: u32 = 3;
const COUPLED_FILES: usize = 30;
const PAIRS_MAX: usize = 1_500_000;
const PATH_RECENT: usize = 12;
const FOLDER_MAX: usize = 1000;

pub const MONTH: i64 = 2_630_016;

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
pub struct BlobFacts {
    #[serde(default)]
    pub binary: bool,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct TreeOf {
    #[serde(rename = "builtAt")]
    pub built_at: Value,
    pub head: String,
    pub branch: String,
    #[serde(default)]
    pub raw: Option<String>,
    #[serde(rename = "fileBytes", default)]
    pub file_bytes: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct GitPerson {
    pub name: String,
    pub login: Option<String>,
}

#[derive(Serialize)]
struct GitDir<'t> {
    path: &'t str,
    files: u32,
    size: u64,
    commits: usize,
    last: i64,
    owners: &'t [u32],
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct GitCoupling {
    pub v: u8,
    pub of: BTreeMap<usize, Vec<u64>>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct GitLogPerson {
    pub id: u32,
    pub name: String,
    pub login: Option<String>,
    pub colour: Option<u8>,
    pub bot: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PathCommit {
    pub sha: String,
    pub at: i64,
    pub offset: i16,
    pub subject: String,
    pub merge: bool,
    pub person: Option<PersonRef>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Months {
    pub from: i64,
    pub step: i64,
    pub counts: Vec<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PathHistory {
    pub path: String,
    pub total: usize,
    pub commits: Vec<PathCommit>,
    pub logged: u32,
    pub complete: bool,
    pub months: Option<Months>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct FolderEntryLast {
    pub name: String,
    pub dir: bool,
    pub sha: String,
    pub subject: String,
    pub at: i64,
    pub person: Option<PersonRef>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct FolderLast {
    pub path: String,
    pub entries: Vec<FolderEntryLast>,
}

const UNKNOWN: u32 = 0;

/// Who made a commit as the tree's owners are counted: the author's number, Bots included, from 1, and `UNKNOWN`.
fn maker(who: u32) -> u32 {
    Track::author(who).map_or(UNKNOWN, |a| a.0 + 1)
}

/// The three people with the most of some commits, given by their positions, a commit given twice counting twice; the lower number first among equals.
fn top_makers(track: &Track, positions: &[u32], tally: &mut Tally) -> Vec<(u32, u32)> {
    tally.clear();
    for &p in positions {
        if track.is_counted(p as usize) {
            tally.add(AuthorId(maker(
                track.who.get(p as usize).copied().unwrap_or(NONE),
            )));
        }
    }
    let mut out: Vec<(u32, u32)> = Vec::with_capacity(OWNERS_KEPT + 1);
    for owner in tally.iter() {
        let own = (owner.author.0, owner.commits);
        let at = out.partition_point(|o| (own.1, o.0) < (o.1, own.0));
        if at < OWNERS_KEPT {
            out.insert(at, own);
            out.truncate(OWNERS_KEPT);
        }
    }
    out
}

struct People<'a> {
    held: &'a LoadedPack,
    list: Vec<GitPerson>,
    at: Vec<u32>,
}

impl People<'_> {
    fn of(held: &LoadedPack) -> People<'_> {
        People {
            held,
            list: Vec::new(),
            at: vec![NONE; held.pack.index.authors.len() + 1],
        }
    }

    /// Owners as the answer lists them: each one's place among its people, given the first time they own something, then their commits.
    fn told(&mut self, owners: &[(u32, u32)]) -> Vec<u32> {
        let mut out = Vec::with_capacity(owners.len() * 2);
        for &(who, commits) in owners {
            let next = self.list.len() as u32;
            let Some(at) = self.at.get_mut(who as usize) else {
                continue;
            };
            if *at == NONE {
                *at = next;
                self.list.push(git_person(self.held, who));
            }
            out.extend([*at, commits]);
        }
        out
    }
}

fn git_person(held: &LoadedPack, who: u32) -> GitPerson {
    match who.checked_sub(1).map(AuthorId) {
        Some(id) => {
            let p = held.person(id);
            GitPerson {
                name: p.name,
                login: p.login,
            }
        }
        None => GitPerson {
            name: "someone unknown".to_string(),
            login: None,
        },
    }
}

/// The folders of HEAD's files, numbered as they are first met in the order of the files' paths: the folder of each file by FileId, the one around each, and where each one's path ends in that of a file.
struct HeadFolders {
    of: Vec<u32>,
    around: Vec<u32>,
    named: Vec<(FileId, usize)>,
}

impl HeadFolders {
    fn of(held: &LoadedPack) -> HeadFolders {
        let index = &held.pack.index;
        let mut out = HeadFolders {
            of: vec![NONE; index.paths.len()],
            around: vec![NONE],
            named: vec![(FileId(NONE), 0)],
        };
        let mut folders = Folders::default();
        for h in ordered(held) {
            let folder = folder_part(index.paths.path(h.file).unwrap_or_default());
            let own = folders.number(folder, |around, name| {
                out.around.push(around);
                out.named.push((h.file, name.end));
                out.around.len() as u32 - 1
            });
            if let Some(slot) = out.of.get_mut(h.file.idx()) {
                *slot = own;
            }
        }
        out
    }

    fn len(&self) -> usize {
        self.around.len()
    }

    fn path<'i>(&self, index: &'i Index, folder: usize) -> &'i [u8] {
        let named = self.named.get(folder);
        named
            .and_then(|&(file, end)| index.paths.path(file)?.get(..end))
            .unwrap_or_default()
    }

    fn up(&self, folder: u32) -> impl Iterator<Item = u32> + '_ {
        let around = move |&f: &u32| self.around.get(f as usize).copied();
        std::iter::successors(Some(folder), around).take_while(|&f| f != NONE)
    }

    /// The counted commits that touched a file at HEAD in each folder, at any depth.
    fn touched(&self, held: &LoadedPack) -> Postings {
        let index = &held.pack.index;
        let track = held.facts().track(index);
        Postings::gather(
            self.len(),
            spans(track.len(), 6_000),
            || vec![NONE; self.len()],
            |seen, at, out| {
                if !track.is_counted(at) {
                    return;
                }
                for change in track.changes(index, at) {
                    let own = self.of.get(change.file.idx()).copied().unwrap_or(NONE);
                    for folder in self.up(own) {
                        match seen.get_mut(folder as usize) {
                            Some(last) if *last != at as u32 => *last = at as u32,
                            _ => break,
                        }
                        out.push(folder);
                    }
                }
            },
        )
    }
}

fn ordered(held: &LoadedPack) -> impl Iterator<Item = &commitscape_core::HeadFile> {
    let head = &held.pack.index.head;
    let rows = held.view().order().iter();
    rows.filter_map(move |&row| head.get(row as usize))
}

struct Leaf {
    language: &'static str,
    flags: u8,
    churn: u32,
    owners: Vec<(u32, u32)>,
}

/// The Code window's tree as `gitTree` built it from a Stored Index: every file at HEAD with its size, language and Churn, and the same for every folder.
pub fn tree(
    held: &LoadedPack,
    blobs: &BTreeMap<String, BlobFacts>,
    of: &TreeOf,
) -> serde_json::Result<Vec<u8>> {
    let index = &held.pack.index;
    let facts = held.facts();
    let (track, by_file) = (facts.track(index), facts.by_file(index));
    let files: Vec<&commitscape_core::HeadFile> = ordered(held).collect();
    let n = files.len();
    let file_bytes = of.file_bytes.unwrap_or(FILE_BYTES_MAX as f64);
    let people = index.authors.len() + 1;
    let leaves: Vec<Leaf> = files
        .par_iter()
        .with_min_len(128)
        .map_init(
            || Tally::new(people),
            |tally, head| {
                let path = path_of(index, head.file);
                let is_binary = head.class == FileClass::Binary
                    || is_binary_path(&path)
                    || (!blobs.is_empty()
                        && blobs.get(&head.blob.to_hex()).is_some_and(|b| b.binary));
                let link = if head.class == FileClass::Symlink {
                    FILE_LINK
                } else {
                    0
                };
                let kept = if is_binary {
                    FILE_BINARY
                } else if head.bytes as f64 > file_bytes {
                    FILE_BIG
                } else {
                    FILE_STORED
                };
                let owners = top_makers(track, by_file.of(head.file.idx()), tally);
                Leaf {
                    language: language_of(&path),
                    flags: link | kept,
                    churn: tally.total(),
                    owners,
                }
            },
        )
        .collect();

    let mut people = People::of(held);
    let owners: Vec<Vec<u32>> = leaves.iter().map(|l| people.told(&l.owners)).collect();
    let mut langs: Vec<&'static str> = Vec::new();
    let mut lang_at: QuickMap<&'static str, u32> = QuickMap::default();
    let lang: Vec<u32> = leaves
        .iter()
        .map(|leaf| {
            *lang_at.entry(leaf.language).or_insert_with(|| {
                langs.push(leaf.language);
                langs.len() as u32 - 1
            })
        })
        .collect();
    let mut stored: HashSet<Oid, Seeded> = HashSet::default();
    for (leaf, head) in leaves.iter().zip(&files) {
        if leaf.flags & FILE_STORED != 0 {
            stored.insert(head.blob);
        }
    }
    let skipped = leaves.iter().filter(|l| l.flags & FILE_BIG != 0).count();

    let folders = HeadFolders::of(held);
    let mut held_in = vec![(0u32, 0u64); folders.len()];
    for head in &files {
        let own = folders.of.get(head.file.idx()).copied().unwrap_or(NONE);
        for folder in folders.up(own) {
            if let Some((files, size)) = held_in.get_mut(folder as usize) {
                *files += 1;
                *size += head.bytes;
            }
        }
    }
    let touched = folders.touched(held);
    let authors = index.authors.len() + 1;
    let makers: Vec<Vec<(u32, u32)>> = (0..folders.len())
        .into_par_iter()
        .with_min_len(16)
        .map_init(
            || Tally::new(authors),
            |tally, folder| top_makers(track, touched.of(folder), tally),
        )
        .collect();
    let folder_owners: Vec<Vec<u32>> = if files.is_empty() {
        Vec::new()
    } else {
        makers.iter().map(|m| people.told(m)).collect()
    };
    let mut by_path: Vec<usize> = (0..folder_owners.len()).collect();
    by_path.sort_by(|&a, &b| {
        commitscape_metrics::compare_text(folders.path(index, a), folders.path(index, b))
    });

    let file = |at: usize| files.get(at).copied();
    let leaf = |at: usize| leaves.get(at);
    let history = |at: usize| file(at).and_then(|h| index.history_of(h.file));
    let mut out = Object::default();
    out.put("v", &GIT_FORMAT)?;
    out.put("builtAt", &of.built_at)?;
    out.put("head", &of.head)?;
    out.put("branch", &of.branch)?;
    out.put("logged", &track.len())?;
    out.put("complete", &true)?;
    out.put("people", &people.list)?;
    out.put("langs", &langs)?;
    out.list("paths", n, |at, out| {
        write(out, &file(at).map(|h| path_of(index, h.file)))
    })?;
    out.list("size", n, |at, out| write(out, &file(at).map(|h| h.bytes)))?;
    out.list("sha", n, |at, out| {
        write(out, &file(at).map(|h| h.blob.to_hex()))
    })?;
    out.put("lang", &lang)?;
    out.list("flags", n, |at, out| write(out, &leaf(at).map(|l| l.flags)))?;
    out.list("lines", n, |at, out| {
        let text = leaf(at).filter(|l| l.flags & FILE_BINARY == 0);
        write(out, &text.and(file(at)).map(|h| h.loc))
    })?;
    out.list("churn", n, |at, out| write(out, &leaf(at).map(|l| l.churn)))?;
    out.list("first", n, |at, out| {
        write(out, &history(at).map_or(0, |h| h.first_seen))
    })?;
    out.list("last", n, |at, out| {
        write(out, &history(at).map_or(0, |h| h.last_touched))
    })?;
    out.list("owners", n, |at, out| write(out, &owners.get(at)))?;
    out.list("dirs", by_path.len(), |at, out| {
        let folder = by_path.get(at).copied().unwrap_or(0);
        let commits = touched.of(folder);
        let newest = commits.last().and_then(|&p| track.time.get(p as usize));
        let (files, size) = held_in.get(folder).copied().unwrap_or_default();
        write(
            out,
            &GitDir {
                path: &String::from_utf8_lossy(folders.path(index, folder)),
                files,
                size,
                commits: commits.len(),
                last: newest.copied().unwrap_or(0),
                owners: folder_owners.get(folder).map_or(&[], Vec::as_slice),
            },
        )
    })?;
    out.put("stored", &stored.len())?;
    out.put("skipped", &skipped)?;
    out.put("raw", &of.raw)?;
    Ok(out.done())
}

fn js_round(x: f64) -> f64 {
    let floor = x.floor();
    if x - floor >= 0.5 {
        floor + 1.0
    } else {
        floor
    }
}

/// The files at HEAD each counted commit touched, each once, by their places in the tree, and the commits that touched each.
struct Touches {
    files: Postings,
    commits: Postings,
}

impl Touches {
    fn of(held: &LoadedPack, n: usize) -> Touches {
        let index = &held.pack.index;
        let track = held.facts().track(index);
        let mut place = vec![NONE; index.paths.len()];
        for (at, h) in (0u32..).zip(ordered(held)) {
            if let Some(slot) = place.get_mut(h.file.idx()) {
                *slot = at;
            }
        }
        let files = Postings::listed(
            spans(track.len(), 6_000),
            Vec::new,
            |here: &mut Vec<u32>, at, out| {
                if !track.is_counted(at) {
                    return;
                }
                let changed = track.changes(index, at).iter();
                here.clear();
                here.extend(
                    changed
                        .filter_map(|ch| place.get(ch.file.idx()).copied())
                        .filter(|&p| p != NONE),
                );
                here.sort_unstable();
                here.dedup();
                out.extend_from_slice(here);
            },
        );
        let commits = Postings::gather(
            n,
            spans(track.len(), 6_000),
            || (),
            |(), at, out| out.extend_from_slice(files.of(at)),
        );
        Touches { files, commits }
    }

    /// The files of a commit when it touched few enough of them to pair.
    fn paired(&self, commit: u32) -> &[u32] {
        let here = self.files.of(commit as usize);
        if (2..=COUPLED_FILES).contains(&here.len()) {
            here
        } else {
            &[]
        }
    }

    fn churn(&self, file: u32) -> u64 {
        self.commits.of(file as usize).len() as u64
    }
}

#[derive(Clone, Copy, Default)]
struct Met {
    times: u32,
    first: u32,
}

/// The files met beside one in some commits: how often, and in which commit first.
struct Beside {
    met: Vec<Met>,
    seen: Vec<u32>,
}

impl Beside {
    fn new(files: usize) -> Beside {
        Beside {
            met: vec![Met::default(); files],
            seen: Vec::new(),
        }
    }

    fn add(&mut self, files: &[u32], commit: u32) {
        for &f in files {
            if let Some(met) = self.met.get_mut(f as usize) {
                if met.times == 0 {
                    met.first = commit;
                    self.seen.push(f);
                }
                met.times += 1;
            }
        }
    }

    fn drain(&mut self) -> impl Iterator<Item = (u32, Met)> + '_ {
        let met = &mut self.met;
        self.seen.drain(..).map(move |f| {
            let own = met.get_mut(f as usize).map(std::mem::take);
            (f, own.unwrap_or_default())
        })
    }
}

/// The last pair kept when there are more than `room`: the commit it is first met in and its two files, pairs being taken commit by commit and in the order of their files in each. None when every pair is kept.
fn last_kept(touches: &Touches, commits: usize, n: usize, room: usize) -> Option<(u32, u32, u32)> {
    let choose = |k: usize| k * k.saturating_sub(1) / 2;
    let most: usize = (0..commits as u32)
        .map(|p| choose(touches.paired(p).len()))
        .sum();
    if most <= room {
        return None;
    }
    let files: Vec<u32> = (0..n as u32).collect();
    let mut fresh = files
        .par_chunks(files.len().div_ceil(rayon::current_num_threads()).max(1))
        .map(|files| {
            let mut fresh = vec![0u32; commits];
            let mut beside = Beside::new(n);
            for &a in files {
                for &p in touches.commits.of(a as usize) {
                    let here = touches.paired(p);
                    let after = here.partition_point(|&b| b <= a);
                    beside.add(here.get(after..).unwrap_or_default(), p);
                }
                for (_, met) in beside.drain() {
                    if let Some(n) = fresh.get_mut(met.first as usize) {
                        *n += 1;
                    }
                }
            }
            fresh
        })
        .collect::<Vec<Vec<u32>>>()
        .into_iter();
    let mut all = fresh.next().unwrap_or_default();
    for part in fresh {
        for (n, own) in all.iter_mut().zip(part) {
            *n += own;
        }
    }
    let mut before = 0usize;
    let (last, left) = (0u32..).zip(all).find_map(|(p, here)| {
        let left = room - before;
        before += here as usize;
        (before > room).then_some((p, left))
    })?;
    let here = touches.paired(last);
    let is_new = |a: u32, b: u32| {
        let earlier = touches.commits.of(a as usize).iter();
        !earlier
            .take_while(|&&p| p < last)
            .any(|&p| touches.paired(p).binary_search(&b).is_ok())
    };
    let pairs = here
        .iter()
        .enumerate()
        .flat_map(|(i, &a)| here.iter().skip(i + 1).map(move |&b| (a, b)));
    let mut new = pairs.filter(|&(a, b)| is_new(a, b));
    let cut = match left.checked_sub(1) {
        Some(before) => new.nth(before).unwrap_or((NONE, NONE)),
        None => (0, 0),
    };
    Some((last, cut.0, cut.1))
}

/// The files each file at HEAD changes with, as `gitCoupling` found them: its tree position, how often together and a Jaccard degree in thousandths, from commits of a few files that count.
pub fn coupling(held: &LoadedPack) -> GitCoupling {
    coupling_within(held, PAIRS_MAX)
}

/// The same from the first `room` pairs only, pairs being met commit by commit and in the order of their files in each.
pub fn coupling_within(held: &LoadedPack, room: usize) -> GitCoupling {
    let n = held.pack.index.head.len();
    let commits = held.facts().track(&held.pack.index).len();
    let touches = Touches::of(held, n);
    let last = last_kept(&touches, commits, n, room);
    let files: Vec<u32> = (0..n as u32).collect();
    let near: Vec<Vec<(usize, Vec<u64>)>> = files
        .par_chunks(256)
        .map_init(
            || Beside::new(n),
            |beside, files| {
                let mut out = Vec::new();
                for &a in files {
                    for &p in touches.commits.of(a as usize) {
                        beside.add(touches.paired(p), p);
                    }
                    let mut rows: Vec<[u64; 3]> = beside
                        .drain()
                        .filter(|&(b, met)| {
                            let place = (met.first, a.min(b), a.max(b));
                            b != a && last.is_none_or(|last| place <= last)
                        })
                        .filter(|(_, met)| met.times >= COUPLED_MIN)
                        .filter_map(|(b, met)| {
                            let together = u64::from(met.times);
                            let either = touches.churn(a) + touches.churn(b);
                            let union = either.saturating_sub(together);
                            let degree = f64::from(met.times) * 1000.0 / union as f64;
                            (union != 0).then(|| [u64::from(b), together, js_round(degree) as u64])
                        })
                        .collect();
                    if rows.is_empty() {
                        continue;
                    }
                    rows.sort_unstable_by_key(|&[b, together, degree]| {
                        (std::cmp::Reverse((degree, together)), b)
                    });
                    rows.truncate(COUPLED_KEPT);
                    out.push((a as usize, rows.into_iter().flatten().collect()));
                }
                out
            },
        )
        .collect();
    GitCoupling {
        v: GIT_FORMAT,
        of: near.into_iter().flatten().collect(),
    }
}

/// The files of the whole history as the log numbers them: those at HEAD first, then every other one as its commits first need it.
struct Numbered {
    files: Vec<FileId>,
    number: Vec<u32>,
}

fn logged<'i>(index: &'i Index, span: &Range<usize>) -> impl Iterator<Item = &'i CommitMeta> {
    let commits = index.commits.get(span.clone()).unwrap_or_default();
    commits.iter().filter(|c| !c.is_merge())
}

impl Numbered {
    fn of(index: &Index, pieces: &[Range<usize>]) -> Numbered {
        let mut number = vec![NONE; index.paths.len()];
        let mut files: Vec<FileId> = Vec::with_capacity(number.len());
        let mut add = |file: FileId, number: &mut [u32]| {
            if let Some(slot) = number.get_mut(file.idx()).filter(|n| **n == NONE) {
                *slot = files.len() as u32;
                files.push(file);
            }
        };
        for h in &index.head {
            add(h.file, &mut number);
        }
        let met: Vec<Vec<FileId>> = pieces
            .par_iter()
            .map(|span| {
                let mut is_met: Vec<bool> = number.iter().map(|&n| n != NONE).collect();
                let mut out = Vec::new();
                for c in logged(index, span) {
                    for ch in index.changes_of(c) {
                        if let Some(met) = is_met.get_mut(ch.file.idx()).filter(|m| !**m) {
                            *met = true;
                            out.push(ch.file);
                        }
                    }
                }
                out
            })
            .collect();
        for file in met.into_iter().flatten() {
            add(file, &mut number);
        }
        Numbered { files, number }
    }
}

/// What the log says of some commits, each list with a comma before every item.
#[derive(Default)]
struct Said {
    gaps: Vec<u8>,
    who: Vec<u8>,
    kept: Vec<u8>,
    sizes: Vec<u8>,
    files: Vec<u8>,
}

fn said<T: Serialize>(out: &mut Vec<u8>, item: T) -> serde_json::Result<()> {
    out.push(b',');
    write(out, &item)
}

/// The whole history as columns for the Universe to replay, as `gitLog` wrote it: Merge Commits left out, every path the history had, and whether each commit counts.
pub fn log(held: &LoadedPack) -> serde_json::Result<Vec<u8>> {
    let pack = &held.pack;
    let index = &pack.index;
    let view = held.view();
    let used = index.authors.used();
    let mut persons: Vec<(u32, AuthorId)> = index
        .authors
        .iter()
        .map(|(id, a)| {
            let commits = a
                .signatures
                .iter()
                .map(|s| used.get(s.idx()).copied().unwrap_or(0))
                .sum();
            (commits, id)
        })
        .collect();
    persons.sort_unstable_by_key(|&(commits, id)| (std::cmp::Reverse(commits), id));
    let mut person_at = vec![-1i64; index.authors.len()];
    for (at, (_, id)) in (0i64..).zip(&persons) {
        if let Some(slot) = person_at.get_mut(id.idx()) {
            *slot = at;
        }
    }

    let pieces = spans(index.commits.len(), 2_000);
    let numbered = Numbered::of(index, &pieces);
    let names: Vec<(Cow<'_, str>, usize)> = numbered
        .files
        .par_iter()
        .with_min_len(1_024)
        .map(|&f| {
            let path = path_of(index, f);
            let cut = path.rfind('/').map_or(0, |at| at + 1);
            (path, cut)
        })
        .collect();
    let mut folders: Vec<&str> = Vec::new();
    let mut folder_at: QuickMap<&str, u32> = QuickMap::default();
    let mut last = ("", NONE);
    let mut folder: Vec<u32> = Vec::with_capacity(names.len());
    for (path, cut) in &names {
        let own = path.get(..*cut).unwrap_or("");
        if last.1 == NONE || last.0 != own {
            let number = *folder_at.entry(own).or_insert_with(|| {
                folders.push(own);
                folders.len() as u32 - 1
            });
            last = (own, number);
        }
        folder.push(last.1);
    }

    let said_of = |span: &Range<usize>| -> serde_json::Result<Said> {
        let earlier = index.commits.get(..span.start).unwrap_or_default();
        let mut before = earlier
            .iter()
            .rev()
            .find(|c| !c.is_merge())
            .map_or(0, |c| c.time);
        let mut out = Said::default();
        for c in logged(index, span) {
            said(&mut out.gaps, c.time - before)?;
            before = c.time;
            let who = index.author_of(c).and_then(|a| person_at.get(a.idx()));
            said(&mut out.who, who.copied().unwrap_or(-1))?;
            said(&mut out.kept, u8::from(!pack.options.is_bulk(c)))?;
            said(&mut out.sizes, c.changes_len)?;
            for ch in index.changes_of(c) {
                let number = numbered.number.get(ch.file.idx()).copied();
                said(&mut out.files, number.unwrap_or(0))?;
            }
        }
        Ok(out)
    };
    let all: Vec<Said> = pieces
        .par_iter()
        .map(said_of)
        .collect::<serde_json::Result<Vec<Said>>>()?;

    let head = |at: usize| {
        let file = numbered.files.get(at)?;
        view.head(index, *file)
    };
    let n = names.len();
    let mut out = Object::default();
    out.put("v", &GIT_FORMAT)?;
    out.put("anchor", &pack.anchor)?;
    out.list("people", persons.len(), |at, out| {
        let person = persons.get(at).map(|&(_, id)| {
            let p = held.person(id);
            GitLogPerson {
                id: id.0,
                name: p.name,
                login: p.login,
                colour: p.colour,
                bot: index.authors.is_bot(id),
            }
        });
        write(out, &person)
    })?;
    out.put("folders", &folders)?;
    out.list("folder", n, |at, out| write(out, &folder.get(at)))?;
    out.list("names", n, |at, out| {
        let named = names.get(at).and_then(|(path, cut)| path.get(*cut..));
        write(out, named.unwrap_or(""))
    })?;
    out.list("lines", n, |at, out| {
        write(out, &head(at).map_or(0, |h| h.loc))
    })?;
    out.list("alive", n, |at, out| {
        write(out, &u8::from(head(at).is_some()))
    })?;
    let (mut gaps, mut who, mut kept) = (Vec::new(), Vec::new(), Vec::new());
    let (mut sizes, mut files) = (Vec::new(), Vec::new());
    for said in all {
        gaps.push(said.gaps);
        who.push(said.who);
        kept.push(said.kept);
        sizes.push(said.sizes);
        files.push(said.files);
    }
    out.pieces("gaps", gaps)?;
    out.pieces("who", who)?;
    out.pieces("kept", kept)?;
    out.pieces("sizes", sizes)?;
    out.pieces("files", files)?;
    Ok(out.done())
}

/// How many of some commits fell in each month, from the first of them up to `until`, oldest month first.
fn months_of(index: &Index, commits: &Marked, until: i64) -> Option<Months> {
    let times = || {
        let places = commits.newest(0);
        places.filter_map(move |c| index.commits.get(c as usize).map(|m| m.time))
    };
    let first = times().min()?;
    let span = until.max(first) - first;
    let months = ((span + MONTH - 1) / MONTH).max(1);
    let mut counts = vec![0u32; months as usize];
    for t in times() {
        let m = ((t - first).div_euclid(MONTH)).clamp(0, months - 1);
        if let Some(n) = counts.get_mut(m as usize) {
            *n += 1;
        }
    }
    Some(Months {
        from: first,
        step: MONTH,
        counts,
    })
}

/// How often and how recently a file or folder changed, as `pathHistory` answered: its commits by month, and its newest commits with their subjects and who made them.
pub fn path_history(held: &LoadedPack, path: &str) -> PathHistory {
    let pack = &held.pack;
    let index = &pack.index;
    let under = held.under(path);
    let commits = &under.on_mainline;
    let list = commits
        .newest(0)
        .take(PATH_RECENT)
        .filter_map(|c| index.commits.get(c as usize))
        .map(|c| PathCommit {
            sha: c.id.to_hex(),
            at: c.time,
            offset: c.offset_minutes,
            subject: index.subject_of(c).to_string(),
            merge: false,
            person: index.author_of(c).map(|p| held.person(p)),
        })
        .collect();
    let until = pack.anchor.max(index.commits.last().map_or(0, |c| c.time));
    PathHistory {
        path: path.to_string(),
        total: commits.len(),
        commits: list,
        logged: held.facts().track(index).len() as u32,
        complete: true,
        months: months_of(index, commits, until),
    }
}

/// For each file and folder right inside a folder at HEAD, the newest commit that touched it, Merge Commits left out, newest found first.
fn last_in_folder(held: &LoadedPack, path: &str) -> Vec<(String, u32)> {
    let index = &held.pack.index;
    let view = held.view();
    let mut names: Vec<String> = Vec::new();
    let mut inside: QuickMap<u32, usize> = QuickMap::default();
    for &row in view
        .order()
        .get(view.range(index, path))
        .unwrap_or_default()
    {
        let Some(h) = index.head.get(row as usize) else {
            continue;
        };
        let whole = path_of(index, h.file);
        let Some(rest) = whole.strip_prefix(path) else {
            continue;
        };
        let name = match rest.find('/') {
            Some(cut) => rest.get(..cut + 1).unwrap_or(rest),
            None => rest,
        };
        if names.last().is_none_or(|last| last != name) {
            names.push(name.to_string());
        }
        inside.insert(h.file.0, names.len() - 1);
    }
    let track = held.facts().track(index);
    let mut found: Vec<(String, u32)> = Vec::new();
    let mut seen: HashSet<&str> = HashSet::new();
    let many = names.iter().collect::<HashSet<_>>().len();
    for p in (0..track.len()).rev() {
        if seen.len() >= many {
            break;
        }
        for ch in track.changes(index, p) {
            let Some(name) = inside.get(&ch.file.0).and_then(|&n| names.get(n)) else {
                continue;
            };
            if seen.insert(name) {
                let at = track.at.get(p).copied().unwrap_or(0);
                found.push((name.clone(), at));
            }
        }
    }
    found
}

/// For each file and folder right inside a folder, the newest commit that touched it with its subject and who made it, as `folderLast` answered.
pub fn folder_last(held: &LoadedPack, path: &str) -> FolderLast {
    let index = &held.pack.index;
    let entries = last_in_folder(held, path)
        .into_iter()
        .take(FOLDER_MAX)
        .filter_map(|(entry, at)| {
            let c = index.commits.get(at as usize)?;
            let dir = entry.ends_with('/');
            let name = entry.strip_suffix('/').unwrap_or(&entry).to_string();
            Some(FolderEntryLast {
                name,
                dir,
                sha: c.id.to_hex(),
                subject: index.subject_of(c).to_string(),
                at: c.time,
                person: index.author_of(c).map(|p| held.person(p)),
            })
        })
        .collect();
    FolderLast {
        path: path.to_string(),
        entries,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounding_is_javascripts() {
        assert_eq!(js_round(2.5), 3.0);
        assert_eq!(js_round(2.4999), 2.0);
        assert_eq!(js_round(0.5), 1.0);
        assert_eq!(js_round(333.3333), 333.0);
    }
}
