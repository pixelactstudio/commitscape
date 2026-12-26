use std::collections::VecDeque;
use std::io;
use std::ops::ControlFlow;
use std::path::Path;
use std::thread::JoinHandle;

use commitscape_core::{Index, Oid, PathId, PathTable};
use foldhash::{HashMap, HashMapExt, HashSet};
use xxhash_rust::xxh3::{xxh3_64, Xxh3};

use crate::build::Ids;
use crate::cache::{leb128, read_leb128, Blocks, Fresh, Log};
use crate::commit_at::CommitAt;
use crate::hash_index::HashIndex;
use crate::hunks::Tag;
use crate::source::{CommitSink, RawChange, RawChangeKind, RawCommit, RepoSource, Taken};
use crate::threads::{of_each, threads};

const FILE: &str = "trail";
const MAGIC: &[u8; 8] = b"CSTRAIL\x01";
const COMMITS_A_BLOCK: usize = if cfg!(test) { 50 } else { 1 << 16 };
const RECENT: usize = 4;
const WRITTEN: u8 = 0;
const AS_AFTER: u8 = RECENT as u8 + 1;
const UNKNOWN: u8 = RECENT as u8 + 2;
const PLACES: u8 = RECENT as u8 + 1;
const KINDS: u8 = 3;
const ID: usize = 8;

/// What a commit did to one path, with the versions of the file before and after it. A merge says only what the file became.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Step {
    pub path: PathId,
    before: [u8; 5],
    after: [u8; 5],
    held: u8,
}

const HAS_BEFORE: u8 = 1;
const HAS_AFTER: u8 = 2;
const SYMLINK: u8 = 4;
const KIND_SHIFT: u32 = 4;

impl Step {
    fn new(path: PathId, kind: RawChangeKind, symlink: bool, before: Tag, after: Tag) -> Step {
        let held = |present: bool, bit: u8| if present { bit } else { 0 };
        Step {
            path,
            before: before.start(),
            after: after.start(),
            held: held(!before.is_none(), HAS_BEFORE)
                | held(!after.is_none(), HAS_AFTER)
                | held(symlink, SYMLINK)
                | number_of(kind) << KIND_SHIFT,
        }
    }

    pub fn kind(&self) -> RawChangeKind {
        match self.held >> KIND_SHIFT {
            0 => RawChangeKind::Added,
            1 => RawChangeKind::Modified,
            _ => RawChangeKind::Deleted,
        }
    }

    pub fn symlink(&self) -> bool {
        self.held & SYMLINK != 0
    }

    pub fn before(&self) -> Tag {
        match self.held & HAS_BEFORE {
            0 => Tag::NONE,
            _ => Tag::starting(self.before),
        }
    }

    pub fn after(&self) -> Tag {
        match self.held & HAS_AFTER {
            0 => Tag::NONE,
            _ => Tag::starting(self.after),
        }
    }
}

fn number_of(kind: RawChangeKind) -> u8 {
    match kind {
        RawChangeKind::Added => 0,
        RawChangeKind::Modified => 1,
        RawChangeKind::Deleted => 2,
    }
}

/// What a commit holds differently from its first parent without having changed it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Side {
    pub place: Place,
    /// The parent it is held as in, counted from 0. The first one stands for none: a submodule came there, or went and left nothing.
    pub from: usize,
}

/// One file, or one of the `Steps::names`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Place {
    File(PathId),
    Named { part: usize, name: usize },
}

fn remember(recent: &mut [Tag; RECENT], tag: Tag) {
    recent.rotate_right(1);
    if let Some(first) = recent.first_mut() {
        *first = tag;
    }
}

/// The paths of an Index by name, for writing a Trail.
pub(crate) struct Names<'a> {
    pub table: &'a PathTable,
    pub ids: &'a HashIndex,
}

impl Names<'_> {
    fn id(&self, path: &[u8]) -> Option<PathId> {
        self.ids
            .get(xxh3_64(path), |id| {
                self.table.path_name(PathId(id)) == Some(path)
            })
            .map(PathId)
    }
}

/// Where the blocks of a Trail are written: beside the cache, or kept in memory where there is none.
pub(crate) enum Target {
    Fresh(Fresh),
    Memory(Vec<Vec<u8>>),
}

impl Target {
    fn push(&mut self, block: Vec<u8>) -> io::Result<()> {
        match self {
            Target::Fresh(fresh) => fresh.push(&block)?,
            Target::Memory(blocks) => blocks.push(block),
        }
        Ok(())
    }
}

#[derive(Default)]
struct Gathered {
    names: usize,
    named: u64,
    ids: Vec<[u8; ID]>,
    ends: Vec<u32>,
    steps: Vec<Step>,
    taken: Vec<(u32, u32, u32)>,
    taken_names: Vec<(Vec<u8>, Option<PathId>)>,
}

impl Gathered {
    fn pack(self) -> Vec<u8> {
        let room = self.ids.len() * (ID + 1) + self.steps.len() * 8 + self.taken.len() * 4 + 64;
        let mut block = Vec::with_capacity(room);
        leb128(&mut block, self.names as u64);
        block.extend_from_slice(&self.named.to_le_bytes());
        leb128(&mut block, self.ids.len() as u64);
        leb128(&mut block, self.steps.len() as u64);
        block.extend_from_slice(self.ids.as_flattened());

        let unknown = |name: &&(Vec<u8>, Option<PathId>)| name.1.is_none();
        leb128(
            &mut block,
            self.taken_names.iter().filter(unknown).count() as u64,
        );
        let mut named = 0;
        let mut targets = Vec::with_capacity(self.taken_names.len());
        for (name, id) in &self.taken_names {
            targets.push(match id {
                Some(id) => u64::from(id.0) << 1,
                None => {
                    leb128(&mut block, name.len() as u64);
                    block.extend_from_slice(name);
                    named += 1;
                    (named - 1) << 1 | 1
                }
            });
        }
        leb128(&mut block, self.taken.len() as u64);
        let mut last = 0;
        for (commit, from, name) in self.taken {
            leb128(&mut block, u64::from(commit - last));
            last = commit;
            leb128(&mut block, u64::from(from));
            let target = targets.get(name as usize).copied();
            leb128(&mut block, target.unwrap_or_default());
        }

        let mut recent: HashMap<u32, [Tag; RECENT]> = HashMap::new();
        let (mut from, mut path) = (0, 0);
        for end in self.ends {
            let steps = self.steps.get(from..end as usize).unwrap_or_default();
            from = end as usize;
            leb128(&mut block, steps.len() as u64);
            for step in steps {
                let recent = recent.entry(step.path.0).or_insert([Tag::NONE; RECENT]);
                step.pack(path, recent, &mut block);
                path = step.path.0;
            }
        }
        block
    }
}

impl Step {
    fn of(path: PathId, c: &RawChange<'_>, merge: bool) -> Step {
        let blob = Tag::of(&c.blob);
        let (before, after) = match c.kind {
            RawChangeKind::Deleted if merge => (Tag::NONE, Tag::NONE),
            RawChangeKind::Deleted => (blob, Tag::NONE),
            RawChangeKind::Modified if !merge => (c.before.unwrap_or(Tag::NONE), blob),
            _ => (Tag::NONE, blob),
        };
        Step::new(path, c.kind, c.symlink, before, after)
    }

    fn pack(&self, last: u32, recent: &mut [Tag; RECENT], out: &mut Vec<u8>) {
        let (before, after) = (self.before(), self.after());
        let place = |t: Tag| {
            recent
                .iter()
                .position(|&r| r == t)
                .filter(|_| !t.is_none())
                .map_or(WRITTEN, |i| i as u8 + 1)
        };
        let after_at = place(after);
        let before_at = if before.is_none() {
            UNKNOWN
        } else if before == after {
            AS_AFTER
        } else {
            place(before)
        };
        let away = i64::from(self.path.0) - i64::from(last);
        leb128(out, ((away << 1) ^ (away >> 63)) as u64);
        out.push(
            ((before_at * PLACES + after_at) * 2 + u8::from(self.symlink())) * KINDS
                + number_of(self.kind()),
        );
        if after_at == WRITTEN && !after.is_none() {
            after.write(out);
        }
        if before_at == WRITTEN {
            before.write(out);
            remember(recent, before);
        }
    }
}

/// Writes a Trail as a walk hands over its commits, packing it on other threads.
pub(crate) struct Scribe {
    target: Target,
    open: Gathered,
    packing: VecDeque<JoinHandle<Vec<u8>>>,
    most: usize,
    paths: Ids,
    taken: Ids,
    taken_names: HashMap<Vec<u8>, u32>,
    named: Xxh3,
    names: usize,
    failed: Option<io::Error>,
}

impl Scribe {
    pub fn into(target: Target) -> Scribe {
        Scribe {
            target,
            open: Gathered::default(),
            packing: VecDeque::new(),
            most: threads(usize::MAX) - 1,
            paths: Ids::default(),
            taken: Ids::default(),
            taken_names: HashMap::new(),
            named: Xxh3::new(),
            names: 0,
            failed: None,
        }
    }

    pub fn commit(&mut self, commit: &RawCommit<'_>, changes: &[RawChange<'_>], names: &Names<'_>) {
        if self.failed.is_some() {
            return;
        }
        let place = self.open.ids.len() as u32;
        self.open
            .ids
            .push(commit.id.0.first_chunk().copied().unwrap_or_default());
        let merge = commit.parent_count > 1;
        for (i, c) in changes.iter().enumerate() {
            let number = commit
                .numbers
                .and_then(|n| Some((n.told_by, *n.paths.get(i)?)));
            let known = number.and_then(|n| self.paths.get(n));
            let Some(path) = known.or_else(|| names.id(c.path).map(|p| p.0)) else {
                self.failed = Some(io::Error::other("a changed path is not in the Index"));
                return;
            };
            if let (None, Some(number)) = (known, number) {
                self.paths.set(number, path);
            }
            self.open.steps.push(Step::of(PathId(path), c, merge));
        }
        self.open.ends.push(self.open.steps.len() as u32);
        for (i, t) in commit.taken.iter().enumerate() {
            let number = commit
                .numbers
                .and_then(|n| Some((n.told_by * 2 + u32::from(t.folder), *n.taken.get(i)?)));
            let name = number
                .and_then(|n| self.taken.get(n))
                .unwrap_or_else(|| self.taken_name(t, number));
            let from = t.from.map_or(0, |k| k as u32);
            self.open.taken.push((place, from, name));
        }
        if self.open.ids.len() >= COMMITS_A_BLOCK {
            self.close(names);
        }
    }

    fn taken_name(&mut self, taken: &Taken<'_>, number: Option<(u32, u32)>) -> u32 {
        let mut name = taken.path.to_vec();
        if taken.folder && !name.is_empty() {
            name.push(b'/');
        }
        let next = self.taken_names.len() as u32;
        let name = *self.taken_names.entry(name).or_insert(next);
        if let Some(number) = number {
            self.taken.set(number, name);
        }
        name
    }

    fn close(&mut self, names: &Names<'_>) {
        while let Some(name) = names.table.path_name(PathId(self.names as u32)) {
            self.named.update(name);
            self.named.update(&[0]);
            self.names += 1;
        }
        let mut taken: Vec<(Vec<u8>, u32)> = self.taken_names.drain().collect();
        taken.sort_unstable_by_key(|t| t.1);
        self.taken = Ids::default();
        let gathered = Gathered {
            names: self.names,
            named: self.named.digest(),
            taken_names: taken
                .into_iter()
                .map(|(name, _)| {
                    let id = names.id(&name);
                    (name, id)
                })
                .collect(),
            ..std::mem::take(&mut self.open)
        };
        if self.most == 0 {
            self.keep(Ok(gathered.pack()));
            return;
        }
        while self.packing.len() >= self.most {
            self.next_packed();
        }
        self.packing
            .push_back(std::thread::spawn(move || gathered.pack()));
    }

    fn next_packed(&mut self) {
        if let Some(packed) = self.packing.pop_front() {
            self.keep(
                packed
                    .join()
                    .map_err(|_| io::Error::other("a block of the trail was not packed")),
            );
        }
    }

    fn keep(&mut self, block: io::Result<Vec<u8>>) {
        if self.failed.is_none() {
            self.failed = block.and_then(|b| self.target.push(b)).err();
        }
    }

    /// Writes what is left once the walk is over.
    pub fn end(&mut self, names: &Names<'_>) {
        if self.packing.is_empty() {
            self.most = 0;
        }
        if !self.open.ids.is_empty() && self.failed.is_none() {
            self.close(names);
        }
        while !self.packing.is_empty() {
            self.next_packed();
        }
    }

    fn finish(self) -> io::Result<Target> {
        match self.failed {
            Some(e) => Err(e),
            None => Ok(self.target),
        }
    }
}

struct Part {
    names: usize,
    hash: u64,
    commits: usize,
    steps: usize,
    ids: usize,
    rest: usize,
}

impl Part {
    fn of(block: &[u8]) -> Option<Part> {
        let (names, rest) = read_leb128(block)?;
        let (hash, rest) = rest.split_first_chunk::<8>()?;
        let (commits, rest) = read_leb128(rest)?;
        let (steps, rest) = read_leb128(rest)?;
        let ids = block.len() - rest.len();
        let commits = usize::try_from(commits).ok()?;
        let after = ids.checked_add(commits.checked_mul(ID)?)?;
        (after <= block.len()).then_some(Part {
            names: usize::try_from(names).ok()?,
            hash: u64::from_le_bytes(*hash),
            commits,
            steps: usize::try_from(steps).ok()?,
            ids,
            rest: after,
        })
    }
}

fn number(rest: &mut &[u8]) -> Option<u64> {
    let (n, after) = read_leb128(rest)?;
    *rest = after;
    Some(n)
}

fn first_bytes(id: &Oid) -> u64 {
    id.0.first_chunk::<ID>()
        .map_or(0, |b| u64::from_le_bytes(*b))
}

#[derive(Default)]
struct Decoded {
    ends: Vec<u32>,
    steps: Vec<Step>,
    names: Vec<Vec<u8>>,
    side_ends: Vec<u32>,
    sides: Vec<(u32, u32)>,
}

impl Decoded {
    fn span(ends: &[u32], commit: u32) -> Option<std::ops::Range<usize>> {
        let commit = commit as usize;
        let start = match commit.checked_sub(1) {
            Some(before) => *ends.get(before)?,
            None => 0,
        };
        Some(start as usize..*ends.get(commit)? as usize)
    }
}

fn decode(part: &Part, block: &[u8]) -> Option<Decoded> {
    let small = |n: u64| u32::try_from(n).ok();
    let mut rest = block.get(part.rest..)?;
    let mut out = Decoded::default();
    for _ in 0..number(&mut rest)? {
        let len = usize::try_from(number(&mut rest)?).ok()?;
        let (name, after) = rest.split_at_checked(len)?;
        out.names.push(name.to_vec());
        rest = after;
    }
    let mut commit = 0;
    out.side_ends.reserve(part.commits);
    for _ in 0..number(&mut rest)? {
        commit += small(number(&mut rest)?)? as usize;
        if commit >= part.commits {
            return None;
        }
        out.side_ends.resize(commit, out.sides.len() as u32);
        out.sides
            .push((small(number(&mut rest)?)?, small(number(&mut rest)?)?));
    }
    out.side_ends.resize(part.commits, out.sides.len() as u32);

    out.ends.reserve(part.commits);
    out.steps.reserve(part.steps.min(block.len()));
    let mut recent: HashMap<u32, [Tag; RECENT]> = HashMap::new();
    let mut path = 0i64;
    for _ in 0..part.commits {
        for _ in 0..number(&mut rest)? {
            let away = number(&mut rest)?;
            path += (away >> 1) as i64 ^ -((away & 1) as i64);
            let id = u32::try_from(path).ok()?;
            let (&code, after) = rest.split_first()?;
            rest = after;
            let kind = match code % KINDS {
                0 => RawChangeKind::Added,
                1 => RawChangeKind::Modified,
                _ => RawChangeKind::Deleted,
            };
            let code = code / KINDS;
            let symlink = code % 2 == 1;
            let (before_at, after_at) = (code / 2 / PLACES, code / 2 % PLACES);
            let recent = recent.entry(id).or_insert([Tag::NONE; RECENT]);
            let mut tag = |at: u8| -> Option<Tag> {
                if at == WRITTEN {
                    let (tag, after) = Tag::read(rest)?;
                    rest = after;
                    Some(tag)
                } else {
                    recent.get(usize::from(at) - 1).copied()
                }
            };
            let after = match kind {
                RawChangeKind::Deleted => Tag::NONE,
                _ => tag(after_at)?,
            };
            let before = match before_at {
                UNKNOWN => Tag::NONE,
                AS_AFTER => after,
                at => tag(at)?,
            };
            if before_at == WRITTEN {
                remember(recent, before);
            }
            out.steps
                .push(Step::new(PathId(id), kind, symlink, before, after));
        }
        out.ends.push(small(out.steps.len() as u64)?);
    }
    (rest.is_empty() && out.steps.len() == part.steps).then_some(out)
}

enum Held {
    Log(Blocks),
    Memory(Vec<Vec<u8>>),
}

impl Held {
    fn blocks(&self) -> Vec<&[u8]> {
        match self {
            Held::Log(blocks) => blocks.iter().collect(),
            Held::Memory(blocks) => blocks.iter().map(Vec::as_slice).collect(),
        }
    }
}

impl std::fmt::Debug for Trail {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let commits: usize = self.parts.iter().map(|p| p.commits).sum();
        f.debug_struct("Trail").field("commits", &commits).finish()
    }
}

/// Which version of each file every commit of an Index replaced and which it made, and what each merge took from which parent: what history is walked for, in a few bytes a change.
pub struct Trail {
    held: Held,
    parts: Vec<Part>,
}

/// The steps of some commits.
pub(crate) struct Steps {
    parts: Vec<Option<Decoded>>,
    at: Vec<(u32, u32)>,
}

const NOWHERE: (u32, u32) = (u32::MAX, 0);

impl Steps {
    /// What the `n`th of the commits asked for did, in the order git lists it. None when the Trail does not hold the commit.
    pub fn of(&self, n: usize) -> Option<&[Step]> {
        let &(part, commit) = self.at.get(n)?;
        let part = self.parts.get(part as usize)?.as_ref()?;
        part.steps.get(Decoded::span(&part.ends, commit)?)
    }

    /// Every step read out, some of them of commits that lie next to those asked for, in the parts they lie in.
    pub fn parts(&self) -> impl Iterator<Item = &[Step]> {
        self.parts.iter().flatten().map(|p| p.steps.as_slice())
    }

    /// What the `n`th of the commits asked for holds differently from its first parent without having changed it.
    pub fn sides(&self, n: usize) -> impl Iterator<Item = Side> + '_ {
        let (part, commit) = self.at.get(n).copied().unwrap_or(NOWHERE);
        let part = part as usize;
        let held = self.parts.get(part).and_then(Option::as_ref);
        let sides = held.and_then(|p| p.sides.get(Decoded::span(&p.side_ends, commit)?));
        let sides = sides.unwrap_or_default();
        sides.iter().map(move |&(from, target)| Side {
            place: if target & 1 == 0 {
                Place::File(PathId(target >> 1))
            } else {
                Place::Named {
                    part,
                    name: target as usize >> 1,
                }
            },
            from: from as usize,
        })
    }

    /// The names sides are said by, part by part: a file, or everything in a folder when the name ends in a slash or is empty.
    pub fn names(&self) -> impl Iterator<Item = &[Vec<u8>]> {
        self.parts
            .iter()
            .map(|p| p.as_ref().map_or(&[][..], |p| p.names.as_slice()))
    }
}

impl Trail {
    fn of_blocks(held: Held, paths: &PathTable) -> Trail {
        let parts: Option<Vec<Part>> = held.blocks().into_iter().map(Part::of).collect();
        let fits = |parts: &Vec<Part>| {
            let (mut named, mut names) = (Xxh3::new(), 0);
            parts.iter().all(|part| {
                while names < part.names {
                    let Some(name) = paths.path_name(PathId(names as u32)) else {
                        return false;
                    };
                    named.update(name);
                    named.update(&[0]);
                    names += 1;
                }
                names == part.names && named.digest() == part.hash
            })
        };
        match parts.filter(fits) {
            Some(parts) => Trail { held, parts },
            None => Trail {
                held: Held::Memory(Vec::new()),
                parts: Vec::new(),
            },
        }
    }

    /// The Trail a walk without a cache left in memory.
    pub(crate) fn in_memory(scribe: Scribe, paths: &PathTable) -> Trail {
        match scribe.finish() {
            Ok(Target::Memory(blocks)) => Trail::of_blocks(Held::Memory(blocks), paths),
            _ => Trail::empty(),
        }
    }

    /// The Trail of an Index, from the folder its cache is in. Commits it does not hold, because the cache is older than it or a run was cut short, are walked again and added to it.
    pub fn of<S: RepoSource>(
        source: &S,
        dir: Option<&Path>,
        index: &Index,
    ) -> Result<Trail, S::Error> {
        let log = dir.map(|d| Log::at(d.join(FILE), MAGIC));
        let held = log.as_ref().map(Log::read).unwrap_or_default();
        let kept = Trail::of_blocks(Held::Log(held), &index.paths);
        let left = kept.left_out(index);
        if left == 0 {
            return Ok(kept);
        }
        let _span = tracing::info_span!("trail", walked = left).entered();
        let kept = if kept.parts.is_empty() {
            kept
        } else {
            let more = kept.walked(source, index, None)?;
            let Held::Log(held) = &kept.held else {
                return Ok(kept);
            };
            let added = match (&more, &log) {
                (Some(Target::Memory(blocks)), Some(log)) => log
                    .append(held.end(), blocks.iter().map(Vec::as_slice))
                    .map(|_| Trail::of_blocks(Held::Log(log.read()), &index.paths)),
                _ => Ok(Trail::empty()),
            };
            match added {
                Ok(all) if all.left_out(index) == 0 => return Ok(all),
                _ => Trail::empty(),
            }
        };
        let fresh = log.as_ref().and_then(|l| l.fresh().ok());
        Ok(match (kept.walked(source, index, fresh)?, &log) {
            (Some(Target::Memory(blocks)), _) => {
                Trail::of_blocks(Held::Memory(blocks), &index.paths)
            }
            (Some(Target::Fresh(fresh)), Some(log)) => match fresh.keep() {
                Ok(_) => Trail::of_blocks(Held::Log(log.read()), &index.paths),
                Err(_) => Trail::empty(),
            },
            _ => Trail::empty(),
        })
    }

    fn empty() -> Trail {
        Trail {
            held: Held::Memory(Vec::new()),
            parts: Vec::new(),
        }
    }

    fn left_out(&self, index: &Index) -> usize {
        let sum = |ids: &mut dyn Iterator<Item = u64>| {
            ids.fold((0usize, 0u64), |(n, sum), id| (n + 1, sum.wrapping_add(id)))
        };
        if sum(&mut self.each_id().map(|(id, _)| id))
            == sum(&mut index.commits.iter().map(|c| first_bytes(&c.id)))
        {
            return 0;
        }
        let ids = self.ids();
        index
            .commits
            .iter()
            .filter(|c| !ids.contains(&first_bytes(&c.id)))
            .count()
    }

    /// Where a walk writes the Trail of a new Index: in the folder of its cache, or in memory.
    pub(crate) fn begun(dir: Option<&Path>) -> Scribe {
        let fresh = dir.and_then(|d| Log::at(d.join(FILE), MAGIC).fresh().ok());
        Scribe::into(match fresh {
            Some(fresh) => Target::Fresh(fresh),
            None => Target::Memory(Vec::new()),
        })
    }

    /// Keeps what a walk wrote once the Index it belongs to is kept: in place of the Trail there was when it is `whole`, or after it.
    pub(crate) fn keep(dir: &Path, scribe: Scribe, whole: bool) {
        let log = Log::at(dir.join(FILE), MAGIC);
        let kept = scribe.finish().and_then(|target| match target {
            Target::Fresh(fresh) => fresh.keep(),
            Target::Memory(blocks) => {
                let end = if whole { 0 } else { log.read().end() };
                if end == 0 && !whole {
                    return Ok(0);
                }
                log.append(end, blocks.iter().map(Vec::as_slice))
            }
        });
        if let Err(e) = kept {
            tracing::warn!("the trail was not kept: {e}");
        }
    }

    fn ids(&self) -> HashSet<u64> {
        self.each_id().map(|(id, _)| id).collect()
    }

    fn each_id(&self) -> impl Iterator<Item = (u64, (u32, u32))> + '_ {
        let blocks = self.held.blocks();
        self.parts
            .iter()
            .zip(blocks)
            .zip(0u32..)
            .flat_map(|((part, block), n)| {
                let ids = block.get(part.ids..part.rest).unwrap_or_default();
                let (ids, _) = ids.as_chunks::<ID>();
                ids.iter()
                    .zip(0u32..)
                    .map(move |(id, i)| (u64::from_le_bytes(*id), (n, i)))
            })
    }

    fn walked<S: RepoSource>(
        &self,
        source: &S,
        index: &Index,
        fresh: Option<Fresh>,
    ) -> Result<Option<Target>, S::Error> {
        let mut ids = HashIndex::default();
        for (id, name) in index.paths.path_names() {
            ids.insert(xxh3_64(name), id.0);
        }
        let names = Names {
            table: &index.paths,
            ids: &ids,
        };
        let mut sink = Walking {
            at: CommitAt::of(index),
            index,
            names,
            scribe: Scribe::into(match fresh {
                Some(fresh) => Target::Fresh(fresh),
                None => Target::Memory(Vec::new()),
            }),
        };
        source.walk_history(&Covered(self.ids()), &mut sink)?;
        let Walking {
            mut scribe, names, ..
        } = sink;
        scribe.end(&names);
        Ok(scribe
            .finish()
            .map_err(|e| tracing::warn!("the trail was not written: {e}"))
            .ok())
    }

    /// Reads out what the given commits of the Index did.
    pub(crate) fn steps(&self, index: &Index, commits: &[u32]) -> Steps {
        let mut wanted: HashMap<u64, u32> = HashMap::with_capacity(commits.len());
        for (n, &c) in (0u32..).zip(commits) {
            if let Some(c) = index.commits.get(c as usize) {
                wanted.insert(first_bytes(&c.id), n);
            }
        }
        let mut at = vec![NOWHERE; commits.len()];
        let mut asked = vec![false; self.parts.len()];
        for (id, place) in self.each_id() {
            if let Some(slot) = wanted.get(&id).and_then(|&n| at.get_mut(n as usize)) {
                *slot = place;
                if let Some(asked) = asked.get_mut(place.0 as usize) {
                    *asked = true;
                }
            }
        }
        let parts: Vec<_> = self
            .parts
            .iter()
            .zip(self.held.blocks())
            .zip(asked)
            .collect();
        Steps {
            parts: of_each(parts, |((part, block), asked)| {
                asked.then(|| decode(part, block)).flatten()
            }),
            at,
        }
    }
}

struct Covered(HashSet<u64>);

impl crate::source::Indexed for Covered {
    fn contains(&self, id: &Oid) -> bool {
        self.0.contains(&first_bytes(id))
    }

    fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

struct Walking<'a> {
    index: &'a Index,
    at: CommitAt,
    names: Names<'a>,
    scribe: Scribe,
}

impl CommitSink for Walking<'_> {
    fn on_commit(&mut self, commit: &RawCommit<'_>, changes: &[RawChange<'_>]) -> ControlFlow<()> {
        if self.at.get(self.index, &commit.id).is_some() {
            self.scribe.commit(commit, changes, &self.names);
        }
        ControlFlow::Continue(())
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use std::collections::BTreeMap;

    use super::*;
    use crate::gix_source::made::{git, history};
    use crate::source::RawChangeKind::{Added, Deleted, Modified};
    use crate::{index_from_scratch, GixRepo, ScriptedRepo};

    type Did = (Vec<u8>, RawChangeKind, bool, Tag, Tag);
    type Took = (Vec<u8>, usize);

    #[derive(Default)]
    struct Walked(BTreeMap<Oid, (Vec<Did>, Vec<Took>)>);

    impl CommitSink for Walked {
        fn on_commit(
            &mut self,
            commit: &RawCommit<'_>,
            changes: &[RawChange<'_>],
        ) -> ControlFlow<()> {
            let merge = commit.parent_count > 1;
            let did = changes
                .iter()
                .map(|c| {
                    let blob = Tag::of(&c.blob);
                    let (before, after) = match c.kind {
                        Added => (Tag::NONE, blob),
                        Modified => (c.before.unwrap_or(Tag::NONE), blob),
                        Deleted if merge => (Tag::NONE, Tag::NONE),
                        Deleted => (blob, Tag::NONE),
                    };
                    (c.path.to_vec(), c.kind, c.symlink, before, after)
                })
                .collect();
            let mut took: Vec<Took> = commit
                .taken
                .iter()
                .map(|t| {
                    let end: &[u8] = if t.folder && !t.path.is_empty() {
                        b"/"
                    } else {
                        b""
                    };
                    ([t.path, end].concat(), t.from.unwrap_or(0))
                })
                .collect();
            took.sort();
            self.0.insert(commit.id, (did, took));
            ControlFlow::Continue(())
        }
    }

    fn check<S: RepoSource>(source: &S, index: &Index, trail: &Trail) {
        let mut walked = Walked::default();
        source
            .walk_history(&std::collections::HashSet::new(), &mut walked)
            .unwrap();
        assert_eq!(walked.0.len(), index.commits.len());
        let all: Vec<u32> = (0..index.commits.len() as u32).rev().collect();
        for commits in [&all[..], &all[..1], &[]] {
            let steps = trail.steps(index, commits);
            assert!(steps.of(commits.len()).is_none());
            for (n, &c) in commits.iter().enumerate() {
                let (did, took) = &walked.0[&index.commits[c as usize].id];
                let name = |p: PathId| index.paths.path_name(p).unwrap().to_vec();
                let held: Vec<Did> = steps
                    .of(n)
                    .unwrap()
                    .iter()
                    .map(|s| (name(s.path), s.kind(), s.symlink(), s.before(), s.after()))
                    .collect();
                assert_eq!(&held, did);
                let names: Vec<_> = steps.names().collect();
                let mut sides: Vec<Took> = steps
                    .sides(n)
                    .map(|s| match s.place {
                        Place::File(p) => (name(p), s.from),
                        Place::Named { part, name } => (names[part][name].clone(), s.from),
                    })
                    .collect();
                sides.sort();
                assert_eq!(&sides, took);
            }
        }
    }

    #[test]
    fn a_trail_says_of_every_commit_what_the_walk_said() {
        for seed in [41, 42, 43] {
            let made = history(seed, 400);
            let repo = GixRepo::open(made.path()).unwrap();
            let index = index_from_scratch(&repo).unwrap();
            check(&repo, &index, &Trail::of(&repo, None, &index).unwrap());

            let dir = tempfile::tempdir().unwrap();
            let kept = Trail::of(&repo, Some(dir.path()), &index).unwrap();
            assert!(kept.parts.len() > 1);
            check(&repo, &index, &kept);
            let file = dir.path().join(FILE);
            let whole = std::fs::read(&file).unwrap();
            for cut in [0, 7, whole.len() / 3, whole.len() - 1] {
                std::fs::write(&file, &whole[..cut]).unwrap();
                check(
                    &repo,
                    &index,
                    &Trail::of(&repo, Some(dir.path()), &index).unwrap(),
                );
                let read = Trail::of(&repo, Some(dir.path()), &index).unwrap();
                assert!(matches!(read.held, Held::Log(_)));
                assert_eq!(read.left_out(&index), 0);
            }
        }
    }

    #[test]
    fn a_trail_grows_with_its_cache_and_is_written_again_with_it() {
        let made = history(44, 120);
        let root = tempfile::tempdir().unwrap();
        let options = crate::CacheOptions {
            root: Some(root.path().to_path_buf()),
            key: None,
        };
        let line = git(made.path(), &["rev-list", "--first-parent", "HEAD"]);
        let head = line.lines().next().unwrap().to_string();
        let earlier = line.lines().take(9).last().unwrap().to_string();
        assert_ne!(head, earlier);
        let to = |id: &str| {
            for name in git(made.path(), &["for-each-ref", "--format=%(refname)"]).lines() {
                git(made.path(), &["update-ref", "-d", name]);
            }
            git(made.path(), &["update-ref", "refs/heads/main", id.trim()]);
        };
        let load = || {
            let repo = GixRepo::open(made.path()).unwrap();
            let loaded = crate::load(&repo, &options, &mut |_| {}).unwrap();
            let dir = crate::repo_dir(&options, &loaded.index.repo).unwrap();
            let kept = Log::at(dir.join(FILE), MAGIC).read();
            let kept = Trail::of_blocks(Held::Log(kept), &loaded.index.paths);
            assert_eq!(kept.left_out(&loaded.index), 0, "kept by the load itself");
            check(&repo, &loaded.index, &kept);
            loaded.index.commits.len()
        };
        to(&earlier);
        let before = load();
        to(&head);
        assert!(load() > before);
        to(&earlier);
        assert_eq!(load(), before);
    }

    #[test]
    fn a_trail_of_a_scripted_history_knows_the_version_before_each_change() {
        let blob = |n: u8| Oid([n; 20]);
        let ada = ("Ada", "ada@example.com");
        let repo = ScriptedRepo::new()
            .commit(1, ada, &[(b"a", Added, blob(1)), (b"b", Added, blob(2))])
            .commit(2, ada, &[(b"a", Modified, blob(3))])
            .at(1)
            .commit(
                3,
                ada,
                &[(b"a", Modified, blob(4)), (b"b", Deleted, blob(2))],
            )
            .merge(4, ada, 2, &[(b"a", Modified, blob(5))]);
        let index = index_from_scratch(&repo).unwrap();
        let trail = Trail::of(&repo, None, &index).unwrap();
        check(&repo, &index, &trail);
        let steps = trail.steps(&index, &[1, 2, 3]);
        let first = |n: usize| steps.of(n).unwrap()[0];
        assert_eq!(first(0).before(), Tag::of(&blob(1)));
        assert_eq!(first(1).before(), Tag::of(&blob(1)));
        assert_eq!(first(2).before(), Tag::NONE);
        assert_eq!(first(2).after(), Tag::of(&blob(5)));
    }
}
