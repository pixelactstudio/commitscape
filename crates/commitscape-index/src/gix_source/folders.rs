use std::cmp::Ordering;
use std::ops::Range;

use commitscape_core::Oid;
use foldhash::HashMap;
use gix::bstr::ByteSlice;
use gix::objs::tree::{name_order, EntryKind, EntryMode};

use super::objects::{At, Delta, Entry, Inflater, Kind, Objects, Packs, Scratch, Step, Stored};
use crate::source::{HeadEntry, RawChangeKind};

const LONGEST_CHAIN: usize = 1 << 16;

const FINDS: usize = 1 << 15;

const LISTED_BYTES: usize = 1 << 20;

const EMPTY: Oid = Oid([
    0x4b, 0x82, 0x5d, 0xc6, 0x42, 0xcb, 0x6e, 0xb9, 0xa0, 0x60, 0xe5, 0x4b, 0xf8, 0xd6, 0x92, 0x88,
    0xfb, 0xee, 0x49, 0x04,
]);

/// What a folder holds under a name.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Held {
    mode: EntryKind,
    id: Oid,
}

impl Held {
    fn is_file(&self) -> bool {
        matches!(
            self.mode,
            EntryKind::Blob | EntryKind::BlobExecutable | EntryKind::Link
        )
    }
}

#[derive(Clone, Copy)]
struct Line<'a> {
    name: &'a [u8],
    mode: EntryKind,
    id: &'a [u8; 20],
    end: usize,
}

impl Line<'_> {
    fn is_folder(&self) -> bool {
        self.mode == EntryKind::Tree
    }

    fn held(&self) -> Held {
        Held {
            mode: self.mode,
            id: Oid(*self.id),
        }
    }

    fn order(&self, other: &Line<'_>) -> Ordering {
        name_order(self.name, self.is_folder(), other.name, other.is_folder())
    }
}

fn line_at(bytes: &[u8], at: usize) -> Option<Line<'_>> {
    let rest = bytes.get(at..)?;
    let (mode, named) = match rest {
        [b'1', b'0', b'0', b'6', b'4', b'4', b' ', ..] => (EntryKind::Blob, 7),
        [b'4', b'0', b'0', b'0', b'0', b' ', ..] => (EntryKind::Tree, 6),
        _ => {
            let space = rest.iter().take(8).position(|&b| b == b' ')?;
            (EntryMode::from_bytes(rest)?.kind(), space + 1)
        }
    };
    let after = rest.get(named..)?;
    let len = after.find_byte(0)?;
    Some(Line {
        name: after.get(..len)?,
        mode,
        id: after.get(len + 1..)?.first_chunk::<20>()?,
        end: at + named + len + 21,
    })
}

/// The names two versions of a folder were seen to differ in, with what the first and the last of them hold under each.
#[derive(Default)]
struct Log {
    names: Vec<u8>,
    seen: Vec<Seen>,
}

struct Seen {
    name: Range<usize>,
    folder: bool,
    first: Option<Held>,
    last: Option<Held>,
}

impl Log {
    fn clear(&mut self) {
        self.names.clear();
        self.seen.clear();
    }

    fn note(&mut self, line: &Line<'_>, first: Option<Held>, last: Option<Held>) {
        let from = self.names.len();
        self.names.extend_from_slice(line.name);
        self.seen.push(Seen {
            name: from..self.names.len(),
            folder: line.is_folder(),
            first,
            last,
        });
    }

    fn name(&self, seen: &Seen) -> &[u8] {
        self.names.get(seen.name.clone()).unwrap_or_default()
    }

    /// Notes what differs between a few lines and those put in their place, both in order.
    fn compare<'a>(
        &mut self,
        mut first: impl Iterator<Item = Line<'a>>,
        mut last: impl Iterator<Item = Line<'a>>,
    ) {
        let (mut a, mut b) = (first.next(), last.next());
        loop {
            let order = match (&a, &b) {
                (None, None) => return,
                (Some(_), None) => Ordering::Less,
                (None, Some(_)) => Ordering::Greater,
                (Some(x), Some(y)) => x.order(y),
            };
            match order {
                Ordering::Less => {
                    if let Some(x) = &a {
                        self.note(x, Some(x.held()), None);
                    }
                    a = first.next();
                }
                Ordering::Greater => {
                    if let Some(y) = &b {
                        self.note(y, None, Some(y.held()));
                    }
                    b = last.next();
                }
                Ordering::Equal => {
                    if let (Some(x), Some(y)) = (&a, &b) {
                        if x.id != y.id || x.mode != y.mode {
                            self.note(x, Some(x.held()), Some(y.held()));
                        }
                    }
                    (a, b) = (first.next(), last.next());
                }
            }
        }
    }

    /// Puts what was noted in the order folders keep their names, one difference a name, and leaves out the names under which the last holds what the first held.
    fn settle(&mut self) {
        let Log { names, seen } = self;
        let name = |s: &Seen| names.get(s.name.clone()).unwrap_or_default();
        seen.sort_by(|a, b| name_order(name(a), a.folder, name(b), b.folder));
        seen.dedup_by(|next, kept| {
            let one = next.folder == kept.folder && name(next) == name(kept);
            if one {
                kept.last = next.last;
            }
            one
        });
        seen.retain(|s| s.first != s.last);
    }
}

/// One version of a folder: its bytes as git keeps them, and where each of its lines starts. Its lines are in the order folders keep them, no two under one name.
#[derive(Default)]
struct Page {
    bytes: Vec<u8>,
    starts: Vec<u32>,
}

#[derive(Default)]
struct Work {
    before: Vec<u8>,
    starts: Vec<u32>,
}

impl Page {
    fn of(bytes: Vec<u8>) -> Option<Page> {
        u32::try_from(bytes.len()).ok()?;
        let mut starts = Vec::with_capacity(bytes.len() / 32);
        let mut at = 0;
        let mut before: Option<Line<'_>> = None;
        while at < bytes.len() {
            let line = line_at(&bytes, at)?;
            if before.is_some_and(|b| b.order(&line) != Ordering::Less) {
                return None;
            }
            starts.push(at as u32);
            at = line.end;
            before = Some(line);
        }
        Some(Page { bytes, starts })
    }

    fn line(&self, n: usize) -> Option<Line<'_>> {
        line_at(&self.bytes, *self.starts.get(n)? as usize)
    }

    fn rest(&self, n: usize) -> &[u8] {
        let from = self.starts.get(n).map_or(self.bytes.len(), |&s| s as usize);
        self.bytes.get(from..).unwrap_or_default()
    }

    fn lines(&self) -> impl Iterator<Item = Line<'_>> {
        self.starts
            .iter()
            .filter_map(|&s| line_at(&self.bytes, s as usize))
    }

    fn find(&self, name: &[u8], folder: bool) -> Option<Held> {
        let (mut low, mut high) = (0, self.starts.len());
        while low < high {
            let middle = low + (high - low) / 2;
            let line = self.line(middle)?;
            match name_order(line.name, line.is_folder(), name, folder) {
                Ordering::Less => low = middle + 1,
                Ordering::Greater => high = middle,
                Ordering::Equal => return Some(line.held()),
            }
        }
        None
    }

    /// Puts `fresh` where the bytes of `range` are, and notes the lines this changed. None when what comes out is no folder with its lines in order, and the page is then of no more use.
    fn splice(
        &mut self,
        range: Range<usize>,
        fresh: &[u8],
        work: &mut Work,
        log: Option<&mut Log>,
    ) -> Option<()> {
        let len = self.bytes.len();
        if range.start > range.end || range.end > len {
            return None;
        }
        u32::try_from(len - range.len() + fresh.len()).ok()?;
        let first = self
            .starts
            .partition_point(|&s| s as usize <= range.start)
            .saturating_sub(1);
        let mut last = self
            .starts
            .partition_point(|&s| (s as usize) < range.end)
            .max(first);
        let start_of =
            |starts: &[u32], n: usize| -> usize { starts.get(n).map_or(len, |&s| s as usize) };
        let from = start_of(&self.starts, first);
        let mut upto = start_of(&self.starts, last);
        work.before.clear();
        work.before
            .extend_from_slice(self.bytes.get(from..upto.max(from))?);
        let moved = |old: usize| old - range.len() + fresh.len();

        replace(&mut self.bytes, range.clone(), fresh)?;

        work.starts.clear();
        let mut at = from;
        while at != moved(upto) {
            if at < moved(upto) {
                work.starts.push(at as u32);
                at = line_at(&self.bytes, at)?.end;
                continue;
            }
            if last >= self.starts.len() {
                return None;
            }
            last += 1;
            let next = start_of(&self.starts, last);
            work.before
                .extend_from_slice(self.bytes.get(moved(upto)..moved(next))?);
            upto = next;
        }

        let old_starts = self.starts.get(first..last)?;
        let kept_name = match (old_starts, work.starts.as_slice()) {
            ([_], [_]) => {
                let (was, now) = (line_at(&work.before, 0)?, line_at(&self.bytes, from)?);
                was.name == now.name && was.is_folder() == now.is_folder()
            }
            _ => false,
        };
        if let Some(log) = log {
            let was = old_starts
                .iter()
                .filter_map(|&s| line_at(&work.before, s as usize - from));
            let now = work
                .starts
                .iter()
                .filter_map(|&s| line_at(&self.bytes, s as usize));
            log.compare(was, now);
        }

        if range.len() != fresh.len() {
            for start in self.starts.get_mut(last..)? {
                *start = moved(*start as usize) as u32;
            }
        }
        if work.starts.len() == last - first {
            self.starts
                .get_mut(first..last)?
                .copy_from_slice(&work.starts);
        } else {
            drop(
                self.starts
                    .splice(first..last, work.starts.iter().copied()),
            );
        }
        if kept_name {
            return Some(());
        }
        let around = first.saturating_sub(1)..(first + work.starts.len() + 1).min(self.starts.len());
        let mut before: Option<Line<'_>> = None;
        for n in around {
            let line = self.line(n)?;
            if before.is_some_and(|b| b.order(&line) != Ordering::Less) {
                return None;
            }
            before = Some(line);
        }
        Some(())
    }
}

fn replace(bytes: &mut Vec<u8>, range: Range<usize>, fresh: &[u8]) -> Option<()> {
    let len = bytes.len();
    if fresh.len() > range.len() {
        let more = fresh.len() - range.len();
        bytes.resize(len + more, 0);
        bytes.copy_within(range.end..len, range.end + more);
    } else if fresh.len() < range.len() {
        let less = range.len() - fresh.len();
        bytes.copy_within(range.end..len, range.end - less);
        bytes.truncate(len - less);
    }
    bytes
        .get_mut(range.start..range.start + fresh.len())?
        .copy_from_slice(fresh);
    Some(())
}

/// What a delta changes in the folder it is made against: which bytes it replaces, in order, and by what.
#[derive(Default)]
struct Edits {
    list: Vec<(Range<usize>, Range<usize>)>,
    fresh: Vec<u8>,
}

impl Edits {
    fn read(&mut self, mut delta: Delta<'_>, base: &[u8]) -> Option<()> {
        if delta.from != base.len() {
            return None;
        }
        self.list.clear();
        self.fresh.clear();
        let (mut upto, mut from, mut made) = (0, 0, 0);
        while !delta.is_done() {
            match delta.step()? {
                Step::Insert(text) => {
                    made += text.len();
                    self.fresh.extend_from_slice(text);
                }
                Step::Copy(range) => {
                    made += range.len();
                    if range.start < upto || is_from_elsewhere(&range, delta) {
                        self.fresh.extend_from_slice(base.get(range)?);
                    } else {
                        self.replaced(upto..range.start, from);
                        from = self.fresh.len();
                        upto = range.end;
                    }
                }
            }
        }
        self.replaced(upto..base.len(), from);
        (made == delta.to).then_some(())
    }

    fn replaced(&mut self, range: Range<usize>, fresh_from: usize) {
        if !range.is_empty() || self.fresh.len() > fresh_from {
            self.list.push((range, fresh_from..self.fresh.len()));
        }
    }
}

/// Whether a copy is of bytes that are not where they were, as the longer copy after it goes back before its end.
fn is_from_elsewhere(range: &Range<usize>, mut after: Delta<'_>) -> bool {
    while !after.is_done() {
        match after.step() {
            Some(Step::Copy(next)) => {
                return next.start < range.end && next.len() > range.len();
            }
            Some(Step::Insert(_)) => {}
            None => return false,
        }
    }
    false
}

struct Version {
    at: At,
    splices: usize,
}

struct Splice {
    at: usize,
    len: usize,
    was: usize,
}

/// One folder of a delta family: the version it is at, the versions its deltas went through from the whole one to it, and the bytes each of them replaced, so it goes back without reading anything.
#[derive(Default)]
struct Folder {
    page: Page,
    versions: Vec<Version>,
    splices: Vec<Splice>,
    replaced: Vec<u8>,
    weight: usize,
    used: bool,
}

impl Folder {
    fn weighs(&self) -> usize {
        self.page.bytes.capacity()
            + self.page.starts.capacity() * size_of::<u32>()
            + self.versions.capacity() * size_of::<(Version, At, u64)>()
            + self.splices.capacity() * size_of::<Splice>()
            + self.replaced.capacity()
            + size_of::<Folder>()
    }
}

#[derive(Default)]
struct Level {
    log: Log,
    others: Vec<Option<Held>>,
}

/// Tells what each commit of a history changed, from the packs its folders are in. A pack keeps most versions of a folder as a delta of another one, and a commit compares two versions that are near in that: so of each family of versions one is held, moved from version to version by the deltas between them, and what those replace says what changed. Folders are neither made whole nor read through for each commit.
pub(super) struct Folders<'p> {
    packs: &'p Packs,
    inflater: Inflater,
    inflated: Scratch,
    chain: Vec<(At, Entry<'p>)>,
    folders: Vec<Folder>,
    free: Vec<usize>,
    place: HashMap<At, (u32, u32)>,
    hand: usize,
    held: usize,
    room: usize,
    edits: Edits,
    work: Work,
    log: Log,
    finds: Vec<(Oid, Option<At>)>,
    levels: Vec<Level>,
    prefix: Vec<u8>,
}

impl<'p> Folders<'p> {
    /// Holds folders up to about `room` bytes, those it used last.
    pub fn new(packs: &'p Packs, room: usize) -> Folders<'p> {
        Folders {
            packs,
            inflater: Inflater::default(),
            inflated: Scratch::default(),
            chain: Vec::new(),
            folders: Vec::new(),
            free: Vec::new(),
            place: HashMap::default(),
            hand: 0,
            held: 0,
            room,
            edits: Edits::default(),
            work: Work::default(),
            log: Log::default(),
            finds: vec![(Oid::ZERO, None); FINDS],
            levels: Vec::new(),
            prefix: Vec::new(),
        }
    }

    /// Hands over each file a commit changed: the files its tree holds otherwise than every one of its parents' trees does, a parent that is missing holding none. At each folder the files come first and then what is in its folders, both in the order git keeps them. None when a tree is not in the packs or not as git writes them; what was handed over is then not all.
    pub fn changed(
        &mut self,
        tree: Oid,
        parents: &[Option<Oid>],
        found: &mut impl FnMut(&[u8], RawChangeKind, Oid),
    ) -> Option<()> {
        if parents.contains(&Some(tree)) {
            return Some(());
        }
        self.prefix.clear();
        self.level(0, Some(tree), parents, found)
    }

    fn level(
        &mut self,
        depth: usize,
        tree: Option<Oid>,
        parents: &[Option<Oid>],
        found: &mut impl FnMut(&[u8], RawChangeKind, Oid),
    ) -> Option<()> {
        if self.levels.len() <= depth {
            self.levels.resize_with(depth + 1, Level::default);
        }
        let mut level = self.levels.get_mut(depth).map(std::mem::take)?;
        self.differences(tree, parents.first().copied().flatten())?;
        std::mem::swap(&mut level.log, &mut self.log);
        self.leave_out_shared(&mut level, parents.get(1..).unwrap_or_default())?;

        let Level { log, others } = &level;
        let count = log.seen.len();
        let of_others = |n: usize| others.iter().skip(n).step_by(count.max(1)).flatten();
        for (n, seen) in log.seen.iter().enumerate() {
            if seen.folder || seen.first == seen.last {
                continue;
            }
            let change = match &seen.first {
                Some(this) if this.is_file() => {
                    let known = seen.last.iter().chain(of_others(n)).any(Held::is_file);
                    let kind = if known {
                        RawChangeKind::Modified
                    } else {
                        RawChangeKind::Added
                    };
                    Some((kind, this.id))
                }
                Some(_) => None,
                None => seen
                    .last
                    .iter()
                    .chain(of_others(n))
                    .find(|h| h.is_file())
                    .map(|h| (RawChangeKind::Deleted, h.id)),
            };
            if let Some((kind, id)) = change {
                let len = self.prefix.len();
                self.prefix.extend_from_slice(log.name(seen));
                found(&self.prefix, kind, id);
                self.prefix.truncate(len);
            }
        }
        let mut below: Vec<Option<Oid>> = Vec::with_capacity(parents.len());
        for (n, seen) in log.seen.iter().enumerate() {
            if !seen.folder || seen.first == seen.last {
                continue;
            }
            below.clear();
            if !parents.is_empty() {
                below.push(seen.last.map(|h| h.id));
            }
            below.extend(
                others
                    .iter()
                    .skip(n)
                    .step_by(count.max(1))
                    .map(|h| h.map(|h| h.id)),
            );
            let len = self.prefix.len();
            self.prefix.extend_from_slice(log.name(seen));
            self.prefix.push(b'/');
            self.level(depth + 1, seen.first.map(|h| h.id), &below, found)?;
            self.prefix.truncate(len);
        }
        if let Some(slot) = self.levels.get_mut(depth) {
            *slot = level;
        }
        Some(())
    }

    /// Looks up what the parents after the first hold under each name that differs from the first, and settles the names under which one of them holds what the commit does.
    fn leave_out_shared(&mut self, level: &mut Level, parents: &[Option<Oid>]) -> Option<()> {
        level.others.clear();
        for parent in parents {
            if level.log.seen.iter().all(|s| s.first == s.last) {
                level.log.seen.clear();
                return Some(());
            }
            let slot = match self.find(*parent)? {
                Some(at) => Some(self.reach(at, None)?),
                None => None,
            };
            let page = slot.and_then(|s| self.folders.get(s)).map(|f| &f.page);
            let Log { names, seen } = &mut level.log;
            for s in seen.iter_mut() {
                let name = names.get(s.name.clone()).unwrap_or_default();
                let there = page.and_then(|p| p.find(name, s.folder));
                level.others.push(there);
                if there == s.first {
                    s.last = s.first;
                }
            }
        }
        Some(())
    }

    /// Fills the log with what differs between two folders: what the first holds, and what the second does.
    fn differences(&mut self, first: Option<Oid>, last: Option<Oid>) -> Option<()> {
        self.log.clear();
        let (first, last) = (self.find(first)?, self.find(last)?);
        match (first, last) {
            (None, None) => return Some(()),
            (Some(one), None) | (None, Some(one)) => {
                let slot = self.reach(one, None)?;
                let page = &self.folders.get(slot)?.page;
                for line in page.lines() {
                    let held = Some(line.held());
                    if last.is_none() {
                        self.log.note(&line, held, None);
                    } else {
                        self.log.note(&line, None, held);
                    }
                }
                return Some(());
            }
            (Some(first), Some(last)) if first == last => return Some(()),
            (Some(first), Some(last)) => {
                let beside = self.reach(first, None)?;
                let slot = self.reach(last, Some(beside))?;
                if slot != beside {
                    let (a, b) = (self.folders.get(beside)?, self.folders.get(slot)?);
                    compare(&a.page, &b.page, &mut self.log);
                }
            }
        }
        self.log.settle();
        Some(())
    }

    /// Where a folder lies: nowhere for none and for the empty one, and None when it is not in the packs.
    fn find(&mut self, id: Option<Oid>) -> Option<Option<At>> {
        let Some(id) = id.filter(|id| *id != EMPTY) else {
            return Some(None);
        };
        let head = id
            .0
            .first_chunk::<8>()
            .map_or(0, |b| u64::from_be_bytes(*b));
        let slot = self.finds.get_mut(head as usize % FINDS)?;
        if slot.0 != id || slot.1.is_none() {
            *slot = (id, Some(self.packs.find(&id)?));
        }
        Some(slot.1)
    }

    /// Moves a folder to a version, taking the nearest version held or the family's whole one from the pack, and says where that folder is held. What changes on the way is noted when that is the folder `beside`.
    fn reach(&mut self, at: At, beside: Option<usize>) -> Option<usize> {
        let mut slot = None;
        let reached = self.reach_from(at, beside, &mut slot);
        match (reached, slot) {
            (Some(()), Some(slot)) => {
                let folder = self.folders.get_mut(slot)?;
                folder.used = true;
                let weight = folder.weighs();
                self.held = self.held + weight - std::mem::replace(&mut folder.weight, weight);
                Some(slot)
            }
            (_, slot) => {
                if let Some(slot) = slot {
                    self.let_go(slot);
                }
                None
            }
        }
    }

    fn reach_from(
        &mut self,
        at: At,
        beside: Option<usize>,
        reached: &mut Option<usize>,
    ) -> Option<()> {
        self.chain.clear();
        let mut next = at;
        let slot = loop {
            if let Some(&(slot, depth)) = self.place.get(&next) {
                let slot = slot as usize;
                *reached = Some(slot);
                self.back_to(slot, depth as usize, beside == Some(slot))?;
                break slot;
            }
            let entry = self.packs.entry(next)?;
            match entry.stored {
                Stored::Whole(Kind::Tree) => {
                    let slot = self.open(next, &entry, beside)?;
                    *reached = Some(slot);
                    break slot;
                }
                Stored::Whole(_) => return None,
                Stored::Delta(base) => {
                    if self.chain.len() >= LONGEST_CHAIN {
                        return None;
                    }
                    self.chain.push((next, entry));
                    next = base;
                }
            }
        };
        while let Some((at, entry)) = self.chain.pop() {
            self.forward(slot, at, &entry, beside == Some(slot))?;
        }
        Some(())
    }

    fn open(&mut self, at: At, entry: &Entry<'_>, beside: Option<usize>) -> Option<usize> {
        while self.held > self.room && self.folders.len() > self.free.len() + 2 {
            self.hand = (self.hand + 1) % self.folders.len().max(1);
            let Some(folder) = self.folders.get_mut(self.hand) else {
                break;
            };
            if folder.versions.is_empty()
                || Some(self.hand) == beside
                || std::mem::take(&mut folder.used)
            {
                continue;
            }
            self.let_go(self.hand);
        }
        let mut bytes = vec![0u8; entry.size];
        self.inflater.inflate(entry, &mut bytes)?;
        let folder = Folder {
            page: Page::of(bytes)?,
            versions: vec![Version { at, splices: 0 }],
            ..Folder::default()
        };
        let slot = match self.free.pop() {
            Some(slot) => {
                *self.folders.get_mut(slot)? = folder;
                slot
            }
            None => {
                self.folders.push(folder);
                self.folders.len() - 1
            }
        };
        self.place.insert(at, (slot as u32, 0));
        Some(slot)
    }

    fn let_go(&mut self, slot: usize) {
        if let Some(folder) = self.folders.get_mut(slot) {
            let gone = std::mem::take(folder);
            self.held -= gone.weight;
            for version in &gone.versions {
                self.place.remove(&version.at);
            }
            self.free.push(slot);
        }
    }

    fn back_to(&mut self, slot: usize, depth: usize, noting: bool) -> Option<()> {
        let folder = self.folders.get_mut(slot)?;
        while folder.versions.len() > depth + 1 {
            let version = folder.versions.pop()?;
            self.place.remove(&version.at);
            while folder.splices.len() > version.splices {
                let splice = folder.splices.pop()?;
                let from = folder.replaced.len().checked_sub(splice.was)?;
                folder.page.splice(
                    splice.at..splice.at + splice.len,
                    folder.replaced.get(from..)?,
                    &mut self.work,
                    noting.then_some(&mut self.log),
                )?;
                folder.replaced.truncate(from);
            }
        }
        Some(())
    }

    fn forward(&mut self, slot: usize, at: At, entry: &Entry<'_>, noting: bool) -> Option<()> {
        self.inflater
            .inflate(entry, self.inflated.room(entry.size))?;
        let folder = self.folders.get_mut(slot)?;
        self.edits
            .read(Delta::of(self.inflated.held())?, &folder.page.bytes)?;
        let depth = folder.versions.len();
        folder.versions.push(Version {
            at,
            splices: folder.splices.len(),
        });
        self.place.insert(at, (slot as u32, depth as u32));
        for (range, fresh) in self.edits.list.iter().rev() {
            let fresh = self.edits.fresh.get(fresh.clone())?;
            folder
                .replaced
                .extend_from_slice(folder.page.bytes.get(range.clone())?);
            folder.splices.push(Splice {
                at: range.start,
                len: fresh.len(),
                was: range.len(),
            });
            folder.page.splice(
                range.clone(),
                fresh,
                &mut self.work,
                noting.then_some(&mut self.log),
            )?;
        }
        Some(())
    }
}

/// Every file in a tree and in its folders, or None when one of them is not in the packs or not as git writes them.
pub(super) fn files_of(packs: &Packs, tree: Oid) -> Option<Vec<HeadEntry>> {
    let mut objects = Objects::new(packs, LISTED_BYTES);
    let mut files = Vec::new();
    let mut folders = vec![(Vec::new(), tree)];
    while let Some((prefix, id)) = folders.pop() {
        if id == EMPTY {
            continue;
        }
        let (Kind::Tree, bytes) = objects.read(packs.find(&id)?)? else {
            return None;
        };
        let mut at = 0;
        while at < bytes.len() {
            let line = line_at(bytes, at)?;
            at = line.end;
            let mut path = Vec::with_capacity(prefix.len() + line.name.len() + 1);
            path.extend_from_slice(&prefix);
            path.extend_from_slice(line.name);
            let Held { mode, id } = line.held();
            match mode {
                EntryKind::Tree => {
                    path.push(b'/');
                    folders.push((path, id));
                }
                EntryKind::Commit => {}
                _ => files.push(HeadEntry {
                    path,
                    blob: id,
                    symlink: mode == EntryKind::Link,
                }),
            }
        }
    }
    Some(files)
}

/// Notes what differs between two folders, passing over the lines they share without reading them.
fn compare(first: &Page, last: &Page, log: &mut Log) {
    let (mut a, mut b) = (0, 0);
    loop {
        let (rest, other) = (first.rest(a), last.rest(b));
        let same = shared(rest, other);
        if same > 0 {
            let from = first.bytes.len() - rest.len();
            let passed = first
                .starts
                .get(a..)
                .unwrap_or_default()
                .partition_point(|&s| s as usize <= from + same)
                .saturating_sub(1);
            a += passed;
            b += passed;
        }
        let (x, y) = (first.line(a), last.line(b));
        let order = match (&x, &y) {
            (None, None) => return,
            (Some(_), None) => Ordering::Less,
            (None, Some(_)) => Ordering::Greater,
            (Some(x), Some(y)) => x.order(y),
        };
        match (order, &x, &y) {
            (Ordering::Less, Some(x), _) => log.note(x, Some(x.held()), None),
            (Ordering::Greater, _, Some(y)) => log.note(y, None, Some(y.held())),
            (_, Some(x), Some(y)) if x.id != y.id || x.mode != y.mode => {
                log.note(x, Some(x.held()), Some(y.held()));
            }
            _ => {}
        }
        a += usize::from(order != Ordering::Greater);
        b += usize::from(order != Ordering::Less);
    }
}

/// How many bytes, in whole chunks, two folders start with alike.
fn shared(a: &[u8], b: &[u8]) -> usize {
    const CHUNK: usize = 32;
    let (a, b) = (a.as_chunks::<CHUNK>().0, b.as_chunks::<CHUNK>().0);
    a.iter().zip(b).take_while(|(a, b)| a == b).count() * CHUNK
}

#[cfg(test)]
mod tests {
    #![allow(clippy::expect_used, clippy::panic, clippy::indexing_slicing)]

    use std::path::Path;

    use super::super::made::{git, history, Random};
    use super::super::tree_diff::TreeDiffer;
    use super::super::GixRepo;
    use super::*;

    type Told = Vec<(Vec<u8>, RawChangeKind, Oid)>;

    fn oid(id: gix::ObjectId) -> Oid {
        Oid::from_bytes(id.as_bytes()).expect("an id")
    }

    fn as_gix_tells_it(dir: &Path, room: usize) -> usize {
        let repo = gix::open(dir).expect("a repository");
        let sync = repo.clone().into_sync();
        let packs = Packs::open(&sync.objects);
        let mut folders = Folders::new(&packs, room);
        let mut differ = TreeDiffer::new(repo.object_hash());
        let mut told = 0;
        for id in git(dir, &["rev-list", "--all", "--topo-order"]).lines() {
            let of = |id: gix::ObjectId| repo.find_commit(id).expect("a commit");
            let tree_of = |c: &gix::Commit<'_>| c.tree_id().expect("a tree").detach();
            let commit = of(gix::ObjectId::from_hex(id.as_bytes()).expect("an id"));
            let parents: Vec<Option<gix::ObjectId>> = commit
                .parent_ids()
                .map(|p| Some(tree_of(&of(p.detach()))))
                .collect();
            let mut changed = Vec::new();
            differ
                .diff(&repo.objects, tree_of(&commit), &parents, &mut changed)
                .expect("what changed");
            let expected: Told = changed
                .into_iter()
                .map(|c| (c.path, c.kind, oid(c.blob)))
                .collect();
            let parents: Vec<Option<Oid>> = parents.into_iter().map(|p| p.map(oid)).collect();
            let mut found: Told = Vec::new();
            let mut keep = |path: &[u8], kind: RawChangeKind, id: Oid| {
                found.push((path.to_vec(), kind, id));
            };
            folders
                .changed(oid(tree_of(&commit)), &parents, &mut keep)
                .expect("folders as git writes them");
            assert_eq!(found, expected, "{id}");
            told += found.len();
        }
        told
    }

    #[test]
    fn what_a_commit_changed_is_told_as_gix_tells_it() {
        for seed in 1..=6 {
            let made = history(seed, 150);
            let dir = made.path();
            assert!(as_gix_tells_it(dir, 0) > 100);
            for ids in ["true", "false"] {
                git(
                    dir,
                    &[
                        "-c",
                        &format!("repack.useDeltaBaseOffset={ids}"),
                        "repack",
                        "-q",
                        "-a",
                        "-d",
                        "-f",
                        "--window=40",
                        "--depth=200",
                    ],
                );
                for room in [0, 20_000, 100_000_000] {
                    assert!(as_gix_tells_it(dir, room) > 100);
                }
            }
        }
    }

    #[test]
    fn a_tree_lists_the_files_gix_lists() {
        let made = history(9, 60);
        let source = GixRepo::open(made.path()).expect("a repository");
        let mut listed = 0;
        for n in 0..60 {
            let name = format!("refs/made/{n}^{{tree}}");
            let id = git(made.path(), &["rev-parse", &name]);
            let tree = gix::ObjectId::from_hex(id.trim().as_bytes()).expect("an id");
            let mut expected = source.files_through_gix(tree).expect("its files");
            let mut found = files_of(source.packs(), oid(tree)).expect("its files");
            expected.sort_by(|a, b| a.path.cmp(&b.path));
            found.sort_by(|a, b| a.path.cmp(&b.path));
            assert_eq!(found, expected);
            listed += found.len();
        }
        assert!(listed > 300, "{listed}");
    }

    type Named = (Vec<u8>, bool, Held);

    fn made_up(random: &mut Random) -> Vec<Named> {
        const NAMES: &[&str] = &[
            "a", "a-", "a.", "a0", "a00", "ab", "abc", "b", "b 100644 c", "b.c", "ba", "c", "ca",
            "caa", "caaa", "d",
        ];
        let mut lines = Vec::new();
        for name in NAMES {
            for folder in [false, true] {
                if random.below(3) == 0 {
                    continue;
                }
                let mode = match (folder, random.below(9)) {
                    (true, _) => EntryKind::Tree,
                    (_, 0) => EntryKind::BlobExecutable,
                    (_, 1) => EntryKind::Link,
                    (_, 2) => EntryKind::Commit,
                    _ => EntryKind::Blob,
                };
                let id = Oid([random.below(3) as u8 * 49; 20]);
                lines.push((name.as_bytes().to_vec(), folder, Held { mode, id }));
            }
        }
        lines.sort_by(|a, b| name_order(&a.0, a.1, &b.0, b.1));
        lines
    }

    fn written(lines: &[Named]) -> Vec<u8> {
        let mut out = Vec::new();
        for (name, _, held) in lines {
            out.extend_from_slice(held.mode.as_octal_str());
            out.push(b' ');
            out.extend_from_slice(name);
            out.push(0);
            out.extend_from_slice(&held.id.0);
        }
        out
    }

    type Differences = Vec<(Vec<u8>, bool, Option<Held>, Option<Held>)>;

    fn differing(a: &[Named], b: &[Named]) -> Differences {
        let of = |lines: &[Named], name: &[u8], folder: bool| {
            lines
                .iter()
                .find(|l| l.0 == name && l.1 == folder)
                .map(|l| l.2)
        };
        let mut names: Vec<(Vec<u8>, bool)> =
            a.iter().chain(b).map(|l| (l.0.clone(), l.1)).collect();
        names.sort_by(|a, b| name_order(&a.0, a.1, &b.0, b.1));
        names.dedup();
        names
            .into_iter()
            .map(|(n, f)| {
                let (was, now) = (of(a, &n, f), of(b, &n, f));
                (n, f, was, now)
            })
            .filter(|(_, _, was, now)| was != now)
            .collect()
    }

    fn noted(log: &Log) -> Differences {
        log.seen
            .iter()
            .map(|s| (log.name(s).to_vec(), s.folder, s.first, s.last))
            .collect()
    }

    #[test]
    fn a_page_changed_in_place_is_the_page_read_anew_and_notes_what_changed() {
        let mut random = Random::new(21);
        let mut work = Work::default();
        for _ in 0..4000 {
            let (a, b) = (made_up(&mut random), made_up(&mut random));
            let (from, to) = (written(&a), written(&b));
            let mut page = Page::of(from.clone()).expect("a folder in order");
            assert_eq!(page.lines().count(), a.len());
            for (name, folder, held) in &a {
                assert_eq!(page.find(name, *folder), Some(*held));
            }
            assert_eq!(page.find(b"a1", false), None);

            let start = from.iter().zip(&to).take_while(|(x, y)| x == y).count();
            let most = from.len().min(to.len()) - start;
            let end = from
                .iter()
                .rev()
                .zip(to.iter().rev())
                .take(most)
                .take_while(|(x, y)| x == y)
                .count();
            let start = start - random.below(start.min(30) + 1);
            let end = end - random.below(end.min(30) + 1);
            let mut log = Log::default();
            page.splice(
                start..from.len() - end,
                &to[start..to.len() - end],
                &mut work,
                Some(&mut log),
            )
            .expect("a folder in order");
            log.settle();
            let anew = Page::of(to.clone()).expect("a folder in order");
            assert_eq!(page.bytes, to);
            assert_eq!(page.starts, anew.starts);
            assert_eq!(noted(&log), differing(&a, &b));

            let mut log = Log::default();
            compare(
                &Page::of(from.clone()).expect("a folder in order"),
                &anew,
                &mut log,
            );
            assert_eq!(noted(&log), differing(&a, &b));

            page.splice(
                start..to.len() - end,
                &from[start..from.len() - end],
                &mut work,
                None,
            )
            .expect("a folder in order");
            assert_eq!(page.bytes, from);
        }
    }

    #[test]
    fn a_folder_out_of_order_or_broken_off_is_no_page() {
        let mut random = Random::new(22);
        let lines = made_up(&mut random);
        let whole = written(&lines);
        let whole_lines: Vec<usize> = Page::of(whole.clone())
            .expect("a folder in order")
            .starts
            .iter()
            .map(|&s| s as usize)
            .collect();
        for cut in 0..whole.len() {
            let page = Page::of(whole[..cut].to_vec());
            assert_eq!(page.is_some(), whole_lines.contains(&cut), "{cut}");
        }
        let mut turned = lines.clone();
        turned.swap(3, 4);
        assert!(Page::of(written(&turned)).is_none());
        let mut twice = lines.clone();
        twice.insert(3, lines[3].clone());
        assert!(Page::of(written(&twice)).is_none());
    }
}
