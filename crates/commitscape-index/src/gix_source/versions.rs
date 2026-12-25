use std::cmp::Reverse;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::Instant;

use commitscape_core::Oid;
use foldhash::{HashMap, HashMapExt};
use gix::objs::{Find, FindExt};

use super::objects::{At, Entry, Inflater, Kind, Objects, Packs, Scratch, Stored};
use super::walk::tree_of_commit;
use super::{with_delta_cache, GixError, GixRepo, OBJECT_CACHE_BYTES};
use crate::differ::{made_len, Differ, Version};
use crate::hunks::{Compared, How, Pair, Tag, Text};
use crate::lines::{is_binary, MAX_BYTES};
use crate::source::TextSink;
use crate::threads::{of_each, on_each, threads};

const NONE: u32 = u32::MAX;
const MOST_HELD: usize = if cfg!(test) { 1 << 23 } else { 1 << 28 };
const ROOM: usize = if cfg!(test) { 1 << 14 } else { 8 << 20 };
const MOST_LEFT: usize = if cfg!(test) { 1 << 15 } else { 32 << 20 };
const PEEKED: usize = 32;
const READ_AT_ONCE: usize = 8 << 20;

/// Compares the versions of each pair to count lines, reading each delta chain once for all the pairs of a run, and never writing a version out whole when git stored it as a delta of one it is compared with.
pub(super) fn compare(
    source: &GixRepo,
    runs: &[&[Pair]],
    until: Option<Instant>,
) -> Result<Vec<Option<Compared>>, GixError> {
    let mut longest: Vec<(usize, &[Pair])> = runs.iter().copied().enumerate().collect();
    longest.sort_by_key(|(_, pairs)| Reverse(pairs.len()));
    let mut out: Vec<Option<Compared>> = Vec::new();
    out.resize_with(runs.len(), || None);
    if runs.is_empty() {
        return Ok(out);
    }
    let packs = source.packs();
    let outside = source.outside()?;
    let sync = &source.sync;
    let next = AtomicUsize::new(0);
    let stop = AtomicBool::new(false);
    let late = || until.is_some_and(|t| Instant::now() >= t);
    let done = on_each(threads(runs.len()), |_| {
        let mut worker = Worker::new(packs, outside, sync.to_thread_local());
        let mut found = Vec::new();
        while !stop.load(Ordering::Relaxed) && !late() {
            let next = longest.get(next.fetch_add(1, Ordering::Relaxed));
            let Some(&(run, pairs)) = next else {
                break;
            };
            match worker.run(pairs, &late) {
                Ok(compared) => found.push((run, compared)),
                Err(e) => {
                    stop.store(true, Ordering::Relaxed);
                    return Err(e);
                }
            }
        }
        Ok(found)
    });
    for found in done {
        for (run, compared) in found? {
            if let Some(slot) = out.get_mut(run) {
                *slot = Some(compared);
            }
        }
    }
    Ok(out)
}

/// Compares two versions of a file by the commits that hold them and their paths there.
pub(super) fn compare_at(
    source: &GixRepo,
    before: Option<(Oid, &[u8])>,
    after: Option<(Oid, &[u8])>,
) -> Result<Compared, GixError> {
    let mut out = Compared::of(1);
    let mut texts = [Vec::new(), Vec::new()];
    for (side, slot) in [before, after].into_iter().zip(&mut texts) {
        let Some((commit, path)) = side else {
            continue;
        };
        let text = match blob_at(&source.repo, commit, path)? {
            Some(blob) => text_of(&source.repo, blob)?,
            None => None,
        };
        let Some(text) = text else {
            return Ok(out);
        };
        *slot = text;
    }
    compare_texts(&texts, 0, &mut out);
    Ok(out)
}

fn compare_texts(texts: &[Vec<u8>; 2], pair: usize, out: &mut Compared) {
    if texts.iter().any(|t| t.len() > MAX_BYTES || is_binary(t)) {
        out.uncounted(pair);
        return;
    }
    let mut differ = Differ::default();
    let [before, after] = texts.each_ref().map(|t| differ.take(t));
    out.hunks(pair, differ.compare(before, after, How::Whole));
}

/// Reads versions in the order they lie in the packs, so each delta chain is followed about once.
pub(super) fn read(source: &GixRepo, tags: &[Tag], sink: TextSink<'_>) -> Result<(), GixError> {
    let packs = source.packs();
    let partial = source.is_partial();
    let outside = source.outside()?;
    let found = tags
        .iter()
        .map(|&tag| find(packs, outside, tag).in_a_clone(partial));
    read_found(source, found, sink)
}

/// Reads blobs by their whole ids, in the order they lie in the packs.
pub(super) fn read_texts(
    source: &GixRepo,
    blobs: &[Oid],
    sink: TextSink<'_>,
) -> Result<(), GixError> {
    let packs = source.packs();
    let found = blobs.iter().map(|&id| Found::One(id, packs.find(&id)));
    read_found(source, found, sink)
}

fn read_found(
    source: &GixRepo,
    found: impl ExactSizeIterator<Item = Found>,
    sink: TextSink<'_>,
) -> Result<(), GixError> {
    let packs = source.packs();
    let mut places: Vec<(At, Oid, usize)> = Vec::with_capacity(found.len());
    let mut others: Vec<(Oid, usize)> = Vec::new();
    for (n, found) in found.enumerate() {
        match found {
            Found::Nothing => sink(n, Text::Missing),
            Found::Several => sink(n, Text::Unclear),
            Found::One(id, Some(at)) => places.push((at, id, n)),
            Found::One(id, None) => others.push((id, n)),
        }
    }
    places.sort_unstable();
    let share = places.len().div_ceil(4 * threads(places.len())).max(1);
    let sync = &source.sync;
    let unread = of_each(places.chunks(share).collect(), |places| {
        let mut objects = Objects::new(packs, READ_AT_ONCE);
        let mut unread: Vec<(Oid, usize)> = Vec::new();
        for &(at, id, n) in places {
            match objects.read(at) {
                Some((Kind::Blob, text)) => sink(n, Text::Held(text)),
                _ => unread.push((id, n)),
            }
        }
        unread
    });
    others.extend(unread.into_iter().flatten());
    let share = others.len().div_ceil(4 * threads(others.len())).max(1);
    let done = of_each(others.chunks(share).collect(), |others| {
        let repo = sync.to_thread_local();
        for &(id, n) in others {
            match text_of(&repo, id)? {
                Some(text) => sink(n, Text::Held(&text)),
                None => sink(n, Text::Missing),
            }
        }
        Ok(())
    });
    done.into_iter().collect()
}

/// How many bytes each version has, None where it is not held or more than one blob begins with its tag.
pub(super) fn sizes(source: &GixRepo, tags: &[Tag]) -> Result<Vec<Option<u64>>, GixError> {
    let packs = source.packs();
    let outside = source.outside()?;
    let partial = source.is_partial();
    sizes_found(source, tags, |&tag| {
        find(packs, outside, tag).in_a_clone(partial)
    })
}

/// How many bytes each blob has, by its whole id, None where the repository does not hold it.
pub(super) fn blob_sizes(source: &GixRepo, blobs: &[Oid]) -> Result<Vec<Option<u64>>, GixError> {
    let packs = source.packs();
    sizes_found(source, blobs, |&id| Found::One(id, packs.find(&id)))
}

fn sizes_found<T: Sync>(
    source: &GixRepo,
    of: &[T],
    look: impl Fn(&T) -> Found + Sync,
) -> Result<Vec<Option<u64>>, GixError> {
    let packs = source.packs();
    let sync = &source.sync;
    let share = of.len().div_ceil(4 * threads(of.len())).max(1);
    let found = of_each(of.chunks(share).collect(), |of| {
        let mut inflater = Inflater::default();
        let mut start = [0; PEEKED];
        let mut repo: Option<gix::Repository> = None;
        let size = |item: &T| -> Result<Option<u64>, GixError> {
            let Found::One(id, at) = look(item) else {
                return Ok(None);
            };
            let entry = at.and_then(|at| packs.entry(at));
            let size = entry.and_then(|entry| match entry.stored {
                Stored::Whole(kind) => (kind == Kind::Blob).then_some(entry.size),
                Stored::Delta(_) => inflater.start(&entry, &mut start).and_then(made_len),
            });
            if let Some(size) = size {
                return Ok(Some(size as u64));
            }
            let Some(id) = GixRepo::to_gix(id) else {
                return Ok(None);
            };
            let repo = repo.get_or_insert_with(|| sync.to_thread_local());
            let header = git_ctx!(repo.try_find_header(id), "asking for the size of a file")?;
            Ok(header.map(|h| h.size()))
        };
        of.iter().map(size).collect::<Result<Vec<_>, _>>()
    });
    let mut out = Vec::with_capacity(of.len());
    for sizes in found {
        out.extend(sizes?);
    }
    Ok(out)
}

/// The blob each commit holds at its path, looked up on several threads at once, those of one commit together.
pub(super) fn blobs_at(
    source: &GixRepo,
    wanted: &[(Oid, &[u8])],
) -> Result<Vec<Option<Oid>>, GixError> {
    let mut order: Vec<usize> = (0..wanted.len()).collect();
    order.sort_unstable_by_key(|&n| wanted.get(n).copied());
    let share = order.len().div_ceil(4 * threads(order.len())).max(1);
    let sync = &source.sync;
    let found = of_each(order.chunks(share).collect(), |order| {
        let mut repo = sync.to_thread_local();
        repo.object_cache_size_if_unset(OBJECT_CACHE_BYTES);
        with_delta_cache(&mut repo);
        let one = |&n: &usize| -> Result<(usize, Option<Oid>), GixError> {
            let blob = match wanted.get(n) {
                Some(&(commit, path)) => blob_at(&repo, commit, path)?,
                None => None,
            };
            Ok((n, blob))
        };
        order.iter().map(one).collect::<Result<Vec<_>, _>>()
    });
    let mut out = vec![None; wanted.len()];
    for some in found {
        for (n, blob) in some? {
            if let Some(slot) = out.get_mut(n) {
                *slot = blob;
            }
        }
    }
    Ok(out)
}

pub(super) fn blob_at(
    repo: &gix::Repository,
    commit: Oid,
    path: &[u8],
) -> Result<Option<Oid>, GixError> {
    let tree = match GixRepo::to_gix(commit) {
        Some(commit) => tree_of_commit(repo, commit)?,
        None => None,
    };
    let Some(mut tree) = tree else {
        return Ok(None);
    };
    let mut buf = Vec::new();
    let mut names = path.split(|&b| b == b'/').peekable();
    while let Some(name) = names.next() {
        let last = names.peek().is_none();
        let mut entries = git_ctx!(
            repo.objects.find_tree_iter(&tree, &mut buf),
            "looking for a version of a file"
        )?;
        let found = entries.find_map(|e| {
            let e = e.ok()?;
            let held: &[u8] = e.filename.as_ref();
            let fits = if last {
                e.mode.is_blob_or_symlink()
            } else {
                e.mode.is_tree()
            };
            (held == name && fits).then(|| e.oid.to_owned())
        });
        match found {
            Some(id) if last => return GixRepo::to_oid(id.as_ref()).map(Some),
            Some(id) => tree = id,
            None => return Ok(None),
        }
    }
    Ok(None)
}

pub(super) fn text_of(repo: &gix::Repository, blob: Oid) -> Result<Option<Vec<u8>>, GixError> {
    let Some(blob) = GixRepo::to_gix(blob) else {
        return Ok(None);
    };
    let mut held = Vec::new();
    let found = git_ctx!(
        repo.objects.try_find(&blob, &mut held),
        "reading a version of a file"
    )?;
    Ok(found
        .filter(|f| f.kind == gix::objs::Kind::Blob)
        .map(|f| f.data.to_vec()))
}

/// The ids of the objects that lie in no pack.
pub(super) fn outside(repo: &gix::Repository, packs: &Packs) -> Result<Vec<Oid>, GixError> {
    let store = repo.objects.store_ref();
    let mut ids: Vec<Oid> = Vec::new();
    if packs.objects() == 0 {
        let every = git_ctx!(store.iter(), "listing the objects of the repository")?;
        ids.extend(
            every
                .flatten()
                .filter_map(|id| Oid::from_bytes(id.as_bytes())),
        );
    } else {
        let borrowed = git_ctx!(
            store.alternate_db_paths(),
            "finding the repositories this one borrows from"
        )?;
        for folder in std::iter::once(store.path().to_path_buf()).chain(borrowed) {
            let loose = gix::odb::loose::Store::at(folder, repo.object_hash());
            ids.extend(
                loose
                    .iter()
                    .flatten()
                    .filter_map(|id| Oid::from_bytes(id.as_bytes())),
            );
        }
    }
    ids.sort_unstable();
    ids.dedup();
    Ok(ids)
}

pub(super) enum Found {
    Nothing,
    Several,
    One(Oid, Option<At>),
}

impl Found {
    /// What is certain of what was found: a clone that is `partial` may lack the object meant and hold another whose id begins the same.
    pub(super) fn in_a_clone(self, partial: bool) -> Found {
        match self {
            Found::One(..) if partial => Found::Several,
            found => found,
        }
    }
}

/// The objects whose ids begin as a tag does, and where the one there is lies when that is in a pack.
pub(super) fn find(packs: &Packs, outside: &[Oid], tag: Tag) -> Found {
    let start = tag.start();
    let from = outside.partition_point(|id| id.0.as_slice() < start.as_slice());
    let outside = outside
        .get(from..)
        .unwrap_or_default()
        .iter()
        .take_while(|id| id.0.starts_with(&start))
        .map(|id| (*id, None));
    let mut found = Found::Nothing;
    for (id, at) in packs
        .starting_with(&start)
        .map(|(id, at)| (id, Some(at)))
        .chain(outside)
    {
        match found {
            Found::Nothing => found = Found::One(id, at),
            Found::One(held, _) if held == id => {}
            _ => return Found::Several,
        }
    }
    found
}

#[derive(Debug, Clone, Copy)]
enum Side {
    Empty,
    Missing,
    Unclear,
    At(u32),
}

struct Node<'p> {
    entry: Option<Entry<'p>>,
    id: Option<Oid>,
    base: u32,
    child: u32,
    next: u32,
    size: u32,
    place: u32,
    last: u32,
    len: usize,
    needed: bool,
    version: Option<Version>,
}

struct Job {
    at: u32,
    pair: usize,
    before: Side,
    after: Side,
}

impl Job {
    fn nodes(&self) -> impl Iterator<Item = u32> {
        let sides = [self.before, self.after].into_iter();
        sides.filter_map(|side| match side {
            Side::At(n) => Some(n),
            _ => None,
        })
    }
}

enum Read {
    Missing,
    Unclear,
    Uncounted,
    NoRoom,
    Version(Version),
}

struct Worker<'p> {
    packs: &'p Packs,
    outside: &'p [Oid],
    repo: gix::Repository,
    inflater: Inflater,
    delta: Scratch,
    differ: Differ,
    nodes: Vec<Node<'p>>,
    roots: Vec<u32>,
    places: HashMap<At, u32>,
    sides: HashMap<Tag, Side>,
    order: Vec<u32>,
    built: Vec<u32>,
    last: u32,
    room: usize,
}

impl<'p> Worker<'p> {
    fn new(packs: &'p Packs, outside: &'p [Oid], repo: gix::Repository) -> Worker<'p> {
        Worker {
            packs,
            outside,
            repo,
            inflater: Inflater::default(),
            delta: Scratch::default(),
            differ: Differ::default(),
            nodes: Vec::new(),
            roots: Vec::new(),
            places: HashMap::new(),
            sides: HashMap::new(),
            order: Vec::new(),
            built: Vec::new(),
            last: 0,
            room: ROOM,
        }
    }

    fn run(&mut self, pairs: &[Pair], late: &dyn Fn() -> bool) -> Result<Compared, GixError> {
        self.nodes.clear();
        self.roots.clear();
        self.places.clear();
        self.sides.clear();
        self.built.clear();
        self.differ.clear_to(MOST_LEFT);
        (self.last, self.room) = (0, ROOM);
        let mut out = Compared::of(pairs.len());
        let mut jobs: Vec<Job> = Vec::with_capacity(pairs.len());
        for (pair, p) in pairs.iter().enumerate() {
            jobs.push(Job {
                at: 0,
                pair,
                before: self.side(p.before),
                after: self.side(p.after),
            });
        }
        self.lay_order();
        self.lay_jobs(&mut jobs);
        let mut jobs = jobs.iter().peekable();
        for at in 0..self.order.len().max(1) as u32 {
            if late() {
                break;
            }
            self.make_room(at);
            if self.differ.held() <= MOST_HELD {
                self.build(at);
            }
            while let Some(job) = jobs.next_if(|j| j.at <= at) {
                self.answer(job, &mut out)?;
            }
        }
        Ok(out.done())
    }

    fn side(&mut self, tag: Tag) -> Side {
        if tag.is_none() {
            return Side::Empty;
        }
        if let Some(&side) = self.sides.get(&tag) {
            return side;
        }
        let side = match find(self.packs, self.outside, tag) {
            Found::Nothing => Side::Missing,
            Found::Several => Side::Unclear,
            Found::One(id, at) => {
                let node = match at {
                    Some(at) => self.chain(at),
                    None => self.root(None),
                };
                if let Some(n) = self.nodes.get_mut(node as usize) {
                    n.id = Some(id);
                }
                Side::At(node)
            }
        };
        self.sides.insert(tag, side);
        side
    }

    fn node(&mut self, entry: Option<Entry<'p>>) -> u32 {
        self.nodes.push(Node {
            entry,
            id: None,
            base: NONE,
            child: NONE,
            next: NONE,
            size: 0,
            place: 0,
            last: 0,
            len: 0,
            needed: true,
            version: None,
        });
        self.nodes.len() as u32 - 1
    }

    fn root(&mut self, entry: Option<Entry<'p>>) -> u32 {
        let node = self.node(entry);
        self.roots.push(node);
        node
    }

    fn chain(&mut self, at: At) -> u32 {
        if let Some(&known) = self.places.get(&at) {
            return known;
        }
        let first = self.nodes.len() as u32;
        let mut next = at;
        loop {
            let entry = self.packs.entry(next);
            let node = match entry.map(|e| e.stored) {
                Some(Stored::Delta(_)) => self.node(entry),
                Some(Stored::Whole(Kind::Blob)) => self.root(entry),
                _ => self.root(None),
            };
            self.places.insert(next, node);
            if node > first {
                self.hang(node - 1, node);
            }
            let Some(Stored::Delta(base)) = entry.map(|e| e.stored) else {
                return first;
            };
            next = base;
            if let Some(&known) = self.places.get(&next) {
                self.hang(node, known);
                return first;
            }
        }
    }

    fn hang(&mut self, node: u32, base: u32) {
        let Some(sibling) = self.nodes.get(base as usize).map(|b| b.child) else {
            return;
        };
        if let Some(n) = self.nodes.get_mut(node as usize) {
            n.base = base;
            n.next = sibling;
            if let Some(b) = self.nodes.get_mut(base as usize) {
                b.child = node;
            }
        }
    }

    fn lay_order(&mut self) {
        self.order.clear();
        self.order.extend_from_slice(&self.roots);
        let mut at = 0;
        while let Some(&n) = self.order.get(at) {
            at += 1;
            let mut child = self.nodes.get(n as usize).map_or(NONE, |n| n.child);
            while let Some(c) = self.nodes.get(child as usize) {
                self.order.push(child);
                child = c.next;
            }
        }
        for &n in self.order.iter().rev() {
            let Some(node) = self.nodes.get_mut(n as usize) else {
                continue;
            };
            node.size += 1;
            let (base, size) = (node.base, node.size);
            if let Some(base) = self.nodes.get_mut(base as usize) {
                base.size += size;
            }
        }
        self.order.clear();
        let mut stack: Vec<u32> = self.roots.iter().rev().copied().collect();
        while let Some(n) = stack.pop() {
            self.order.push(n);
            let from = stack.len();
            let mut child = self.nodes.get(n as usize).map_or(NONE, |n| n.child);
            while let Some(c) = self.nodes.get(child as usize) {
                stack.push(child);
                child = c.next;
            }
            let size = |n: u32| self.nodes.get(n as usize).map_or(0, |n| n.size);
            let hanging = stack.iter().enumerate().skip(from);
            if let Some((largest, _)) = hanging.max_by_key(|(_, &n)| size(n)) {
                stack.swap(from, largest);
            }
        }
    }

    fn lay_jobs(&mut self, jobs: &mut [Job]) {
        for (at, &n) in (0u32..).zip(&self.order) {
            let Some(node) = self.nodes.get_mut(n as usize) else {
                continue;
            };
            (node.place, node.last) = (at, at);
            let base = node.base;
            if let Some(base) = self.nodes.get_mut(base as usize) {
                base.last = at;
            }
        }
        for job in jobs.iter_mut() {
            let nodes = job.nodes().filter_map(|n| self.nodes.get(n as usize));
            job.at = nodes.map(|n| n.place).max().unwrap_or(0);
            for n in job.nodes() {
                if let Some(node) = self.nodes.get_mut(n as usize) {
                    node.last = node.last.max(job.at);
                }
            }
        }
        jobs.sort_by_key(|j| j.at);
    }

    fn make_room(&mut self, at: u32) {
        let node = self.order.get(at as usize);
        let node = node.and_then(|&n| self.nodes.get(n as usize));
        if self.last < at && node.is_some_and(|n| n.base == NONE) {
            self.differ.clear();
            self.built.clear();
            self.room = ROOM;
            return;
        }
        if self.differ.held() <= self.room {
            return;
        }
        let nodes = &mut self.nodes;
        self.built.retain(|&n| match nodes.get_mut(n as usize) {
            Some(node) if node.last < at => {
                node.version = None;
                false
            }
            _ => true,
        });
        let built = self.built.iter();
        let built = built.filter_map(|&n| nodes.get(n as usize)?.version);
        let mut versions: Vec<Version> = built.collect();
        self.differ.keep(versions.iter_mut());
        for (&n, version) in self.built.iter().zip(versions) {
            if let Some(node) = nodes.get_mut(n as usize) {
                node.version = Some(version);
            }
        }
        let held = self.differ.held();
        self.room = held + ROOM.max(held / 2);
    }

    fn measure(&mut self, tree: std::ops::Range<usize>) {
        let tree = self.order.get(tree).unwrap_or_default();
        let mut start = [0; PEEKED];
        for &n in tree {
            let Some(node) = self.nodes.get_mut(n as usize) else {
                continue;
            };
            if node.base != NONE {
                let start = node.entry.and_then(|e| self.inflater.start(&e, &mut start));
                node.len = start.and_then(made_len).unwrap_or(0);
            }
            node.needed = false;
        }
        for &n in tree.iter().rev() {
            let Some(node) = self.nodes.get_mut(n as usize) else {
                continue;
            };
            node.needed |= node.id.is_some() && node.len <= MAX_BYTES;
            let base = node.base;
            if node.needed {
                if let Some(base) = self.nodes.get_mut(base as usize) {
                    base.needed = true;
                }
            }
        }
    }

    fn build(&mut self, at: u32) {
        let Some(&n) = self.order.get(at as usize) else {
            return;
        };
        if let Some(node) = self.nodes.get_mut(n as usize).filter(|n| n.base == NONE) {
            node.len = node.entry.map_or(0, |e| e.size);
            if node.len > MAX_BYTES / 2 {
                let tree = at as usize..at as usize + node.size as usize;
                self.measure(tree);
            }
        }
        let Some(node) = self.nodes.get(n as usize).filter(|n| n.needed) else {
            return;
        };
        let Some(entry) = node.entry.filter(|e| e.size <= MOST_HELD) else {
            return;
        };
        let base = self.nodes.get(node.base as usize).map(|b| b.version);
        let (mut len, mut version) = (entry.size, None);
        match base {
            None => {
                let inflater = &mut self.inflater;
                version = self
                    .differ
                    .whole(entry.size, |out| inflater.inflate(&entry, out).is_some());
            }
            Some(None) => return,
            Some(Some(base)) => {
                let room = self.delta.room(entry.size);
                if self.inflater.inflate(&entry, room).is_some() {
                    let delta = self.delta.held();
                    len = made_len(delta).unwrap_or(0);
                    version = self.differ.delta(base, delta);
                }
            }
        }
        if let Some(node) = self.nodes.get_mut(n as usize) {
            node.len = len;
        }
        if let Some(version) = version {
            self.hold(n, version);
        }
    }

    fn hold(&mut self, n: u32, version: Version) {
        if let Some(node) = self.nodes.get_mut(n as usize) {
            node.version = Some(version);
            self.last = self.last.max(node.last);
            self.built.push(n);
        }
    }

    fn fetch(&self, node: u32) -> Result<Option<Vec<u8>>, GixError> {
        match self.nodes.get(node as usize).and_then(|n| n.id) {
            Some(id) => text_of(&self.repo, id),
            None => Ok(None),
        }
    }

    fn read(&mut self, side: Side) -> Result<Read, GixError> {
        let n = match side {
            Side::Empty => return Ok(Read::Version(Version::default())),
            Side::Missing => return Ok(Read::Missing),
            Side::Unclear => return Ok(Read::Unclear),
            Side::At(n) => n,
        };
        let Some(node) = self.nodes.get(n as usize) else {
            return Ok(Read::Missing);
        };
        if node.len > MAX_BYTES {
            return Ok(Read::Uncounted);
        }
        let version = match node.version {
            Some(version) => version,
            None if self.differ.held() > MOST_HELD => return Ok(Read::NoRoom),
            None => {
                let Some(text) = self.fetch(n)? else {
                    return Ok(Read::Missing);
                };
                if let Some(node) = self.nodes.get_mut(n as usize) {
                    node.len = text.len();
                }
                if text.len() > MAX_BYTES {
                    return Ok(Read::Uncounted);
                }
                let version = self.differ.take(&text);
                self.hold(n, version);
                version
            }
        };
        if self.differ.is_binary(version) {
            return Ok(Read::Uncounted);
        }
        Ok(Read::Version(version))
    }

    fn answer(&mut self, job: &Job, out: &mut Compared) -> Result<(), GixError> {
        let mut versions = [Version::default(); 2];
        for (side, slot) in [job.before, job.after].into_iter().zip(&mut versions) {
            match self.read(side)? {
                Read::Missing => return Ok(()),
                Read::Unclear => {
                    out.unclear(job.pair);
                    return Ok(());
                }
                Read::Uncounted => {
                    out.uncounted(job.pair);
                    return Ok(());
                }
                Read::NoRoom => return self.answer_apart(job, out),
                Read::Version(version) => *slot = version,
            }
        }
        let [before, after] = versions;
        let hunks = self.differ.compare(before, after, How::Whole);
        out.hunks(job.pair, hunks);
        Ok(())
    }

    fn answer_apart(&mut self, job: &Job, out: &mut Compared) -> Result<(), GixError> {
        let mut texts = [Vec::new(), Vec::new()];
        for (side, slot) in [job.before, job.after].into_iter().zip(&mut texts) {
            let n = match side {
                Side::Empty => continue,
                Side::Missing => return Ok(()),
                Side::Unclear => {
                    out.unclear(job.pair);
                    return Ok(());
                }
                Side::At(n) => n,
            };
            let version = self.nodes.get(n as usize).and_then(|n| n.version);
            if let Some(version) = version {
                self.differ.write(version, slot);
            } else if let Some(text) = self.fetch(n)? {
                *slot = text;
            } else {
                return Ok(());
            }
        }
        compare_texts(&texts, job.pair, out);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::panic, clippy::indexing_slicing)]

    use std::path::Path;

    use super::super::made::{git, history, Random};
    use super::*;
    use crate::differ::tests::whole_files;
    use crate::hunks::Answer;
    use crate::source::{Between, HeldAt, RepoSource};

    fn commit(dir: &Path, round: usize) {
        let body = |lines: usize, changed: usize, end: &str| {
            (0..lines)
                .map(|i| {
                    if i % 97 == changed % 97 {
                        format!("changed {i} in {changed}{end}")
                    } else {
                        format!("line {i} of a file{end}")
                    }
                })
                .collect::<String>()
        };
        let small = body(40 + round, round, "\n");
        let windows = body(30, round * 7, "\r\n");
        let large = body(70_000, round, "\n");
        assert!(large.len() > MAX_BYTES);
        let around = body(60_000 + round * 1_500, round, "\n");
        let mut binary = vec![0u8; 64];
        binary.extend_from_slice(small.as_bytes());
        for (name, bytes) in [
            ("small.rs", small.as_bytes()),
            ("open.rs", small.trim_end().as_bytes()),
            ("windows.txt", windows.as_bytes()),
            ("large.txt", large.as_bytes()),
            ("around.txt", around.as_bytes()),
            ("binary.bin", &binary),
            ("empty", b""),
        ] {
            std::fs::write(dir.join(name), bytes).unwrap();
        }
        git(dir, &["-c", "core.autocrlf=false", "add", "-A"]);
        git(
            dir,
            &[
                "-c",
                "user.name=Ada",
                "-c",
                "user.email=ada@example.com",
                "commit",
                "-q",
                "-m",
                "next",
            ],
        );
    }

    fn blobs(dir: &Path) -> Vec<(Oid, Vec<u8>)> {
        let listed = git(
            dir,
            &[
                "cat-file",
                "--batch-all-objects",
                "--batch-check=%(objecttype) %(objectname)",
            ],
        );
        let repo = GixRepo::open(dir).unwrap();
        listed
            .lines()
            .filter_map(|l| l.strip_prefix("blob "))
            .map(|id| {
                let id = Oid::from_hex(id).unwrap();
                (id, repo.blob(id).unwrap())
            })
            .collect()
    }

    type Side<'a> = (Tag, &'a [u8]);

    fn sides(blobs: &[(Oid, Vec<u8>)]) -> Vec<Side<'_>> {
        let mut sides: Vec<Side<'_>> = blobs.iter().map(|(id, b)| (Tag::of(id), &b[..])).collect();
        sides.push((Tag::NONE, b""));
        sides
    }

    fn check(dir: &Path, all: &[(Side<'_>, Side<'_>)]) {
        let repo = GixRepo::open(dir).unwrap();
        let pairs: Vec<Pair> = all
            .iter()
            .map(|(a, b)| Pair {
                before: a.0,
                after: b.0,
            })
            .collect();
        let runs: Vec<&[Pair]> = pairs.chunks(1000).collect();
        let found = compare(&repo, &runs, None).unwrap();
        let counted = |t: &[u8]| t.len() <= MAX_BYTES && !is_binary(t);
        for (i, ((_, a), (_, b))) in all.iter().enumerate() {
            let answer = found[i / 1000].as_ref().unwrap().get(i % 1000);
            if counted(a) && counted(b) {
                let Answer::Hunks(hunks) = answer else {
                    panic!("{answer:?}");
                };
                assert_eq!(hunks.collect::<Vec<_>>(), whole_files(a, b));
            } else {
                assert_eq!(answer, Answer::Uncounted);
            }
        }

        let held = |pair: &&(Side<'_>, Side<'_>)| !pair.0 .0.is_none() && !pair.1 .0.is_none();
        let both: Vec<_> = all.iter().filter(held).collect();
        let parts: Vec<_> = both.chunks(50).collect();
        repo.with_versions(parts.len(), &|part, versions| {
            for &&((a, before), (b, after)) in parts[part] {
                let found = versions.compare(like(a), like(b), How::Whole)?;
                assert_eq!(found, Between::Hunks(&whole_files(before, after)));
            }
            Ok(())
        })
        .unwrap();
    }

    fn like(tag: Tag) -> HeldAt<'static> {
        HeldAt {
            tag,
            commit: Oid([0; 20]),
            path: b"",
        }
    }

    fn near<'a>(sides: &[Side<'a>]) -> Vec<(Side<'a>, Side<'a>)> {
        sides
            .iter()
            .flat_map(|&a| sides.iter().map(move |&b| (a, b)))
            .filter(|(a, b)| {
                let (a, b) = (a.1.len(), b.1.len());
                a.max(b) < 100_000 || a.abs_diff(b) < 20_000
            })
            .collect()
    }

    #[test]
    fn versions_read_from_packs_loose_objects_and_borrowed_ones_compare_as_their_whole_texts_do() {
        let dir = tempfile::tempdir().unwrap();
        let repo = dir.path().join("repo");
        std::fs::create_dir(&repo).unwrap();
        git(&repo, &["init", "-q"]);
        commit(&repo, 0);
        let first = blobs(&repo);
        check(&repo, &near(&sides(&first)));
        for round in 1..5 {
            commit(&repo, round);
        }
        git(
            &repo,
            &[
                "repack",
                "-a",
                "-d",
                "-f",
                "-q",
                "--window=20",
                "--depth=50",
            ],
        );
        commit(&repo, 5);
        git(&repo, &["repack", "-d", "-q"]);
        commit(&repo, 6);
        let held = blobs(&repo);
        assert!(held.len() > 35);
        let pairs = near(&sides(&held));
        check(&repo, &pairs);

        git(dir.path(), &["clone", "-q", "--shared", "repo", "borrowed"]);
        check(&dir.path().join("borrowed"), &pairs);
        let head = git(&repo, &["rev-parse", "HEAD"]);
        let before = git(&repo, &["rev-parse", "HEAD^"]);
        git(&repo, &["replace", head.trim(), before.trim()]);
        check(&repo, &pairs);
    }

    #[test]
    fn versions_are_read_as_git_holds_them_wherever_they_lie() {
        let made = history(32, 120);
        git(made.path(), &["repack", "-a", "-d", "-f", "-q"]);
        commit(made.path(), 3);
        let held = blobs(made.path());
        let mut tags: Vec<Tag> = held.iter().map(|(id, _)| Tag::of(id)).collect();
        tags.push(Tag::of(&Oid([7; 20])));
        let repo = GixRepo::open(made.path()).unwrap();
        let read_out = std::sync::Mutex::new(vec![None; tags.len()]);
        read(&repo, &tags, &|n, text| {
            let text = match text {
                Text::Held(text) => Some(text.to_vec()),
                _ => None,
            };
            assert!(read_out.lock().unwrap()[n].replace(text).is_none());
        })
        .unwrap();
        let mut read_out = read_out.into_inner().unwrap();
        assert_eq!(read_out.pop(), Some(Some(None)));
        for ((_, expected), read) in held.iter().zip(read_out) {
            assert_eq!(read, Some(Some(expected.clone())));
        }
    }

    #[test]
    fn versions_of_a_made_up_history_compare_as_their_whole_texts_do() {
        let made = history(31, 200);
        git(
            made.path(),
            &["repack", "-a", "-d", "-f", "-q", "--depth=100"],
        );
        let held = blobs(made.path());
        let sides = sides(&held);
        let mut random = Random::new(5);
        let pairs: Vec<_> = (0..6_000)
            .map(|_| {
                (
                    sides[random.below(sides.len())],
                    sides[random.below(sides.len())],
                )
            })
            .collect();
        check(made.path(), &pairs);
    }

    #[test]
    fn versions_named_by_commit_and_path_compare_as_the_ones_git_shows() {
        let dir = tempfile::tempdir().unwrap();
        git(dir.path(), &["init", "-q"]);
        std::fs::create_dir(dir.path().join("in")).unwrap();
        std::fs::write(dir.path().join("in/a"), "one\n").unwrap();
        commit(dir.path(), 0);
        std::fs::write(dir.path().join("in/a"), "one\ntwo\n").unwrap();
        commit(dir.path(), 1);
        let repo = GixRepo::open(dir.path()).unwrap();
        let id = |name: &str| Oid::from_hex(git(dir.path(), &["rev-parse", name]).trim()).unwrap();
        let (old, new) = (id("HEAD^"), id("HEAD"));
        let compared = |before: Option<(Oid, &str)>, after: Option<(Oid, &str)>| {
            compare_at(
                &repo,
                before.map(|(c, p)| (c, p.as_bytes())),
                after.map(|(c, p)| (c, p.as_bytes())),
            )
            .unwrap()
        };
        let delta = |c: &Compared| match c.get(0) {
            Answer::Hunks(hunks) => Some((hunks.delta().added, hunks.delta().removed)),
            _ => None,
        };
        let changed = compared(Some((old, "in/a")), Some((new, "in/a")));
        assert_eq!(delta(&changed), Some((1, 0)));
        let gone = compared(Some((new, "in/a")), None);
        assert_eq!(delta(&gone), Some((0, 2)));
        for path in ["in", "in/b"] {
            assert_eq!(compared(Some((new, path)), None).get(0), Answer::Missing);
        }
        let large = compared(Some((old, "large.txt")), Some((new, "large.txt")));
        assert_eq!(large.get(0), Answer::Uncounted);
    }

    #[test]
    fn blobs_looked_up_many_at_once_are_those_looked_up_one_by_one() {
        let made = history(33, 80);
        git(made.path(), &["repack", "-a", "-d", "-f", "-q"]);
        let commits = git(made.path(), &["rev-list", "--all"]);
        let mut wanted: Vec<(Oid, Vec<u8>)> = Vec::new();
        for commit in commits.lines() {
            let listed = git(made.path(), &["ls-tree", "-r", "--name-only", commit]);
            let id = Oid::from_hex(commit).unwrap();
            wanted.extend(listed.lines().map(|path| (id, path.as_bytes().to_vec())));
            wanted.push((id, b"nowhere".to_vec()));
        }
        wanted.push((Oid([7; 20]), b"nowhere".to_vec()));
        let asked: Vec<(Oid, &[u8])> = wanted.iter().map(|w| (w.0, &w.1[..])).collect();
        let repo = GixRepo::open(made.path()).unwrap();
        let found = repo.blobs_at(&asked).unwrap();
        assert_eq!(found.len(), asked.len());
        for (&(commit, path), &blob) in asked.iter().zip(&found) {
            assert_eq!(blob, repo.blob_at(commit, path).unwrap());
        }

        let mut blobs: Vec<Oid> = found.into_iter().flatten().collect();
        assert!(blobs.len() > 100);
        blobs.push(Oid([9; 20]));
        let texts = std::sync::Mutex::new(vec![None; blobs.len()]);
        repo.read_texts(&blobs, &|n, text| {
            let text = match text {
                Text::Held(text) => Some(text.to_vec()),
                _ => None,
            };
            assert!(texts.lock().unwrap()[n].replace(text).is_none());
        })
        .unwrap();
        let sizes = repo.blob_sizes(&blobs).unwrap();
        let texts = texts.into_inner().unwrap();
        for ((&blob, text), size) in blobs.iter().zip(texts).zip(sizes) {
            let expected = repo.text_of(blob).unwrap();
            assert_eq!(size, expected.as_ref().map(|t| t.len() as u64));
            assert_eq!(text, Some(expected));
        }
    }

    #[test]
    fn a_version_that_is_not_there_is_missing_and_no_time_answers_nothing() {
        let dir = tempfile::tempdir().unwrap();
        git(dir.path(), &["init", "-q"]);
        std::fs::write(dir.path().join("a"), "one\n").unwrap();
        git(dir.path(), &["add", "-A"]);
        let held = blobs(dir.path());
        let repo = GixRepo::open(dir.path()).unwrap();
        let here = Tag::of(&held[0].0);
        let gone = Tag::of(&Oid([9; 20]));
        let pairs = [(gone, here), (here, gone), (Tag::NONE, here)]
            .map(|(before, after)| Pair { before, after });
        let found = compare(&repo, &[&pairs], None).unwrap();
        let found = found[0].as_ref().unwrap();
        assert_eq!(found.get(0), Answer::Missing);
        assert_eq!(found.get(1), Answer::Missing);
        let Answer::Hunks(hunks) = found.get(2) else {
            panic!("one line was added");
        };
        assert_eq!(hunks.delta().added, 1);
        let late = compare(&repo, &[&pairs], Some(Instant::now())).unwrap();
        assert!(late[0].is_none());
        assert!(compare(&repo, &[], None).unwrap().is_empty());
        repo.with_versions(2, &|_, versions| {
            for (a, b) in [(gone, here), (here, gone)] {
                let found = versions.compare(like(a), like(b), How::Whole)?;
                assert_eq!(found, Between::Missing);
            }
            Ok(())
        })
        .unwrap();
    }
}
