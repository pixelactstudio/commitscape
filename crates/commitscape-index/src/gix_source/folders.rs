use std::cmp::Ordering;
use std::ops::Range;

use commitscape_core::Oid;
use foldhash::HashMap;
use gix::bstr::ByteSlice;
use gix::objs::tree::{name_order, EntryKind, EntryMode};
use xxhash_rust::xxh3::xxh3_64;

use super::objects::{At, Delta, Entry, Inflater, Kind, Objects, Packs, Scratch, Step, Stored};
use crate::hash_index::HashIndex;
use crate::source::{HeadChange, HeadEntry, RawChangeKind};

const LONGEST_CHAIN: usize = 1 << 16;

const LOOKED_UP_TOGETHER: usize = 32;

const LISTED_BYTES: usize = 1 << 20;

const COMPARED_BYTES: usize = 1 << 24;

const BLOCK_BYTES: usize = 2048;

const LONGEST_FOLDER: usize = 1 << 30;

const BYTES_A_WORD: usize = u64::BITS as usize;

const ID_BYTES: usize = 20;

const EMPTY: Oid = Oid([
    0x4b, 0x82, 0x5d, 0xc6, 0x42, 0xcb, 0x6e, 0xb9, 0xa0, 0x60, 0xe5, 0x4b, 0xf8, 0xd6, 0x92, 0x88,
    0xfb, 0xee, 0x49, 0x04,
]);

/// What a commit did to a file, or took for a file or a folder from another parent than its first one. From none says that a submodule came there, or went and left nothing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Did {
    Changed {
        kind: RawChangeKind,
        blob: Oid,
        before: Option<Oid>,
        symlink: bool,
    },
    Took {
        folder: bool,
        from: Option<u32>,
    },
}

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

fn submodule(held: &Option<Held>) -> bool {
    held.is_some_and(|h| h.mode == EntryKind::Commit)
}

#[derive(Clone, Copy)]
struct Line<'a> {
    name: &'a [u8],
    mode: EntryKind,
    id: &'a [u8; 20],
    len: u32,
}

impl<'a> Line<'a> {
    fn first_of(text: &'a [u8]) -> Option<Line<'a>> {
        let (mode, from) = mode_of(text)?;
        let named = text.get(from..)?;
        let (name, rest) = named.split_at_checked(named.find_byte(0)?)?;
        Some(Line {
            name,
            mode,
            id: rest.get(1..)?.first_chunk()?,
            len: (from + name.len() + 1 + ID_BYTES) as u32,
        })
    }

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

fn mode_of(line: &[u8]) -> Option<(EntryKind, usize)> {
    const FILE: u64 = u64::from_be_bytes(*b"100644 \0") >> 8;
    const FOLDER: u64 = u64::from_be_bytes(*b"40000 \0\0") >> 16;
    let start = line.first_chunk().map_or(0, |b| u64::from_be_bytes(*b));
    if start >> 8 == FILE {
        return Some((EntryKind::Blob, 7));
    }
    if start >> 16 == FOLDER {
        return Some((EntryKind::Tree, 6));
    }
    let space = line.iter().take(8).position(|&b| b == b' ')?;
    Some((EntryMode::from_bytes(line)?.kind(), space + 1))
}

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

    fn name(&self, seen: &Seen) -> &[u8] {
        self.names.get(seen.name.clone()).unwrap_or_default()
    }

    fn note(&mut self, first: Option<&Line<'_>>, last: Option<&Line<'_>>) {
        if let Some(line) = first.or(last) {
            let from = self.names.len();
            self.names.extend_from_slice(line.name);
            self.seen.push(Seen {
                name: from..self.names.len(),
                folder: line.is_folder(),
                first: first.map(Line::held),
                last: last.map(Line::held),
            });
        }
    }
}

#[derive(Default)]
struct Begins(Vec<u64>);

impl Begins {
    fn word(&self, word: usize) -> u64 {
        self.0.get(word).copied().unwrap_or(u64::MAX)
    }

    fn note(&mut self, byte: usize) {
        if self.0.len() <= byte / BYTES_A_WORD {
            self.0.resize(byte / BYTES_A_WORD + 1, 0);
        }
        if let Some(bits) = self.0.get_mut(byte / BYTES_A_WORD) {
            *bits |= 1u64 << (byte % BYTES_A_WORD);
        }
    }

    fn upto(&self, byte: u32) -> u32 {
        let (mut word, bit) = (byte as usize / BYTES_A_WORD, byte as usize % BYTES_A_WORD);
        let mut bits = self.word(word) & (u64::MAX >> (BYTES_A_WORD - 1 - bit));
        while bits == 0 && word > 0 {
            word -= 1;
            bits = self.word(word);
        }
        (word * BYTES_A_WORD + BYTES_A_WORD - 1) as u32
            - bits.leading_zeros().min(BYTES_A_WORD as u32 - 1)
    }

    fn after(&self, byte: u32, end: u32) -> u32 {
        let (mut word, bit) = (
            (byte as usize + 1) / BYTES_A_WORD,
            (byte as usize + 1) % BYTES_A_WORD,
        );
        let mut bits = self.word(word) & (u64::MAX << bit);
        while bits == 0 {
            word += 1;
            bits = self.word(word);
        }
        ((word * BYTES_A_WORD) as u32 + bits.trailing_zeros()).min(end)
    }
}

#[derive(Debug, Clone, Copy)]
struct Span {
    from: u32,
    upto: u32,
}

impl Span {
    fn range(self) -> Range<usize> {
        self.from as usize..self.upto as usize
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Block {
    from: u32,
    len: u32,
}

impl Block {
    fn end(self) -> u32 {
        self.from + self.len
    }

    fn words(self) -> Range<usize> {
        self.from as usize / BYTES_A_WORD..(self.end() as usize).div_ceil(BYTES_A_WORD)
    }

    fn bytes(self) -> Range<usize> {
        self.from as usize..(self.end() as usize).next_multiple_of(BYTES_A_WORD)
    }
}

#[derive(Debug, Clone, Copy)]
struct Version {
    blocks: Span,
    len: u32,
}

struct Store {
    bytes: Vec<u8>,
    begins: Begins,
    blocks: Vec<Block>,
    versions: Vec<Version>,
    loose: Vec<u8>,
    most: usize,
}

enum Open {
    Nothing,
    Like { copy: Block, told: u32 },
    Loose,
}

struct Making {
    old: Span,
    at: u32,
    at_byte: u32,
    first: u32,
    open: Open,
    past: Option<u32>,
    breaks_off: bool,
}

impl Store {
    fn new(most: usize) -> Store {
        Store {
            bytes: Vec::new(),
            begins: Begins::default(),
            blocks: Vec::new(),
            versions: Vec::new(),
            loose: Vec::new(),
            most,
        }
    }

    fn roomy(room: usize) -> Store {
        let mut bytes = Vec::with_capacity(room);
        commitscape_map::in_large_pages(&mut bytes);
        Store {
            bytes,
            ..Store::new(BLOCK_BYTES)
        }
    }

    fn clear(&mut self) {
        self.bytes.clear();
        self.begins.0.clear();
        self.blocks.clear();
        self.versions.clear();
    }

    fn size(&self) -> usize {
        self.bytes.len()
            + self.bytes.len() / 8
            + self.blocks.len() * size_of::<Block>()
            + self.versions.len() * size_of::<(Version, At, Place)>()
    }

    fn text(&self, range: Range<u32>) -> &[u8] {
        self.bytes
            .get(range.start as usize..range.end as usize)
            .unwrap_or_default()
    }

    fn line(&self, from: u32) -> Option<Line<'_>> {
        Line::first_of(self.bytes.get(from as usize..)?)
    }

    fn page(&self, version: Option<u32>) -> Option<Page<'_>> {
        let version = match version {
            Some(version) => *self.versions.get(version as usize)?,
            None => Version {
                blocks: Span { from: 0, upto: 0 },
                len: 0,
            },
        };
        Some(Page {
            store: self,
            blocks: self.blocks.get(version.blocks.range())?,
            len: version.len,
        })
    }

    fn added(&mut self, len: usize, make: impl FnOnce(&mut Store) -> Option<()>) -> Option<u32> {
        let (bytes, blocks) = (self.bytes.len(), self.blocks.len());
        if len > LONGEST_FOLDER || bytes > LONGEST_FOLDER {
            return None;
        }
        if make(&mut *self).is_none() {
            self.cut(bytes);
            self.blocks.truncate(blocks);
            return None;
        }
        self.versions.push(Version {
            blocks: Span {
                from: blocks as u32,
                upto: self.blocks.len() as u32,
            },
            len: len as u32,
        });
        Some(self.versions.len() as u32 - 1)
    }

    fn cut(&mut self, from: usize) {
        self.bytes.truncate(from);
        self.begins.0.truncate(from / BYTES_A_WORD);
    }

    fn add(&mut self, text: &[u8]) -> Option<u32> {
        self.added(text.len(), |store| store.lay(text, None))
    }

    fn take(&mut self, other: &Store, version: u32) -> Option<u32> {
        let page = other.page(Some(version))?;
        self.added(page.len as usize, |store| {
            for block in page.blocks {
                let from = store.bytes.len() as u32;
                store
                    .bytes
                    .extend_from_slice(other.bytes.get(block.bytes())?);
                store
                    .begins
                    .0
                    .extend_from_slice(other.begins.0.get(block.words())?);
                store.blocks.push(Block { from, ..*block });
            }
            Some(())
        })
    }

    fn lay(&mut self, text: &[u8], last: Option<Block>) -> Option<()> {
        let blocks = text.len().div_ceil(self.most).max(1);
        let enough = text.len().div_ceil(blocks);
        let mut left = text;
        if let (Some(last), Some(first)) = (last, Line::first_of(left)) {
            if !self.comes_before(last, &first) {
                return None;
            }
        }
        let mut before: Option<Line<'_>> = None;
        while !left.is_empty() {
            let from = self.bytes.len();
            let mut len = 0;
            while len < enough && len < left.len() {
                let line = Line::first_of(left.get(len..)?)?;
                if before.is_some_and(|before| before.order(&line).is_ge()) {
                    return None;
                }
                self.begins.note(from + len);
                len += line.len as usize;
                before = Some(line);
            }
            let (block, rest) = left.split_at_checked(len)?;
            self.bytes.extend_from_slice(block);
            let padded = self.bytes.len().next_multiple_of(BYTES_A_WORD);
            self.bytes.resize(padded, 0);
            self.begins.0.resize(padded / BYTES_A_WORD, 0);
            self.blocks.push(Block {
                from: from as u32,
                len: len as u32,
            });
            left = rest;
        }
        Some(())
    }

    fn comes_before(&self, block: Block, line: &Line<'_>) -> bool {
        let last = self.line(self.begins.upto(block.end() - 1));
        last.is_some_and(|last| last.order(line).is_lt())
    }

    fn make(&mut self, base: u32, mut delta: Delta<'_>) -> Option<u32> {
        let old = *self.versions.get(base as usize)?;
        if old.len as usize != delta.from {
            return None;
        }
        self.added(delta.to, |store| {
            let mut making = Making {
                old: old.blocks,
                at: old.blocks.from,
                at_byte: 0,
                first: store.blocks.len() as u32,
                open: Open::Nothing,
                past: None,
                breaks_off: false,
            };
            let mut told = 0;
            while !delta.is_done() {
                let step = delta.step()?;
                told += step.len();
                if told > delta.to {
                    return None;
                }
                match step {
                    Step::Copy(range) => store.copy(&mut making, range)?,
                    Step::Insert(text) => store.insert(&mut making, text)?,
                }
            }
            (store.settle(&mut making) && told == delta.to).then_some(())
        })
    }

    fn copy(&mut self, making: &mut Making, range: Range<usize>) -> Option<()> {
        let (mut from, upto) = (range.start as u32, range.end as u32);
        while from < upto {
            let block = self.go_to(making, from)?;
            let within = from - making.at_byte;
            let stop = upto.min(making.at_byte + block.len);
            let told = stop - making.at_byte;
            if let Open::Like { copy, told: so_far } = making.open {
                if so_far == within && making.past == Some(making.at) {
                    making.open = Open::Like { copy, told };
                    self.close(making);
                    from = stop;
                    continue;
                }
            }
            let is_whole = stop - from == block.len;
            if is_whole && !making.breaks_off && self.settle(making) {
                from = self.take_over(making, upto)?;
                continue;
            }
            let is_next = within == 0 && matches!(making.open, Open::Nothing);
            if is_next && self.follows(making, block) {
                let copy = self.copied(block);
                making.open = Open::Like { copy, told };
                making.past = Some(making.at);
            } else {
                self.loosen(making);
                let part = (block.from + within) as usize..(block.from + told) as usize;
                self.loose.extend_from_slice(self.bytes.get(part)?);
            }
            from = stop;
        }
        Some(())
    }

    fn insert(&mut self, making: &mut Making, text: &[u8]) -> Option<()> {
        if let Open::Like { copy, told } = making.open {
            if self.put_ids(copy, told, text)? {
                let told = told + text.len() as u32;
                making.open = Open::Like { copy, told };
                self.close(making);
                return Some(());
            }
        }
        self.loosen(making);
        self.loose.extend_from_slice(text);
        Some(())
    }

    fn go_to(&self, making: &mut Making, byte: u32) -> Option<Block> {
        if byte < making.at_byte {
            (making.at, making.at_byte) = (making.old.from, 0);
        }
        while making.at < making.old.upto {
            let block = *self.blocks.get(making.at as usize)?;
            if byte - making.at_byte < block.len {
                return Some(block);
            }
            making.at += 1;
            making.at_byte += block.len;
        }
        None
    }

    fn take_over(&mut self, making: &mut Making, upto: u32) -> Option<u32> {
        let ahead = making.at as usize..making.old.upto as usize;
        let (mut end, mut end_byte) = (ahead.start, making.at_byte);
        let blocks = self.blocks.get(ahead.clone())?;
        if !self.follows(making, *blocks.first()?) {
            return None;
        }
        for block in blocks {
            if end_byte + block.len > upto {
                break;
            }
            end += 1;
            end_byte += block.len;
        }
        self.blocks.extend_from_within(ahead.start..end);
        making.past = Some(end as u32 - 1);
        (making.at, making.at_byte) = (end as u32, end_byte);
        Some(end_byte)
    }

    fn follows(&self, making: &Making, block: Block) -> bool {
        if making.past.is_some_and(|past| past < making.at) {
            return true;
        }
        match (self.last(making), self.line(block.from)) {
            (Some(last), Some(line)) => self.comes_before(last, &line),
            (last, _) => last.is_none(),
        }
    }

    fn last(&self, making: &Making) -> Option<Block> {
        self.blocks.get(making.first as usize..)?.last().copied()
    }

    fn copied(&mut self, block: Block) -> Block {
        let from = self.bytes.len() as u32;
        self.bytes.extend_from_within(block.bytes());
        self.begins.0.extend_from_within(block.words());
        Block { from, ..block }
    }

    fn put_ids(&mut self, block: Block, at: u32, text: &[u8]) -> Option<bool> {
        let (from, upto) = (block.from + at, block.from + at + text.len() as u32);
        if upto > block.end() {
            return Some(false);
        }
        let range = from as usize..upto as usize;
        let held = self.bytes.get(range.clone())?;
        let mut line = from;
        while line < upto {
            let end = self.begins.after(line, block.end());
            let id = (end - ID_BYTES as u32).clamp(line, upto.max(line));
            let name = (line - from) as usize..(id - from) as usize;
            if held.get(name.clone())? != text.get(name)? {
                return Some(false);
            }
            line = end;
        }
        self.bytes.get_mut(range)?.copy_from_slice(text);
        Some(true)
    }

    fn close(&mut self, making: &mut Making) {
        if let Open::Like { copy, told } = making.open {
            if told == copy.len {
                self.blocks.push(copy);
                making.open = Open::Nothing;
            }
        }
    }

    fn loosen(&mut self, making: &mut Making) {
        match making.open {
            Open::Loose => return,
            Open::Nothing => self.loose.clear(),
            Open::Like { copy, told } => {
                let told = copy.from as usize..(copy.from + told) as usize;
                self.loose.clear();
                self.loose
                    .extend_from_slice(self.bytes.get(told).unwrap_or_default());
                self.cut(copy.from as usize);
            }
        }
        making.open = Open::Loose;
        making.past = None;
    }

    fn settle(&mut self, making: &mut Making) -> bool {
        if matches!(making.open, Open::Nothing) {
            return true;
        }
        self.loosen(making);
        let (bytes, blocks) = (self.bytes.len(), self.blocks.len());
        let loose = std::mem::take(&mut self.loose);
        let is_laid = self.lay(&loose, self.last(making)).is_some();
        if is_laid {
            making.open = Open::Nothing;
        } else {
            self.cut(bytes);
            self.blocks.truncate(blocks);
            making.breaks_off = true;
        }
        self.loose = loose;
        is_laid
    }
}

#[derive(Clone, Copy)]
struct Page<'s> {
    store: &'s Store,
    blocks: &'s [Block],
    len: u32,
}

impl Page<'_> {
    fn held(self, name: &[u8], is_folder: bool) -> Option<Held> {
        let order = |line: Line<'_>| name_order(line.name, line.is_folder(), name, is_folder);
        let is_upto = |block: &Block| {
            let line = self.store.line(block.from);
            line.is_none_or(|line| order(line).is_le())
        };
        let after = self.blocks.partition_point(is_upto);
        let block = self.blocks.get(after.checked_sub(1)?)?;
        let (mut low, mut high) = (block.from, block.end());
        while low < high {
            let from = self.store.begins.upto(low + (high - low) / 2);
            let line = self.store.line(from)?;
            match order(line) {
                Ordering::Less => low = from + line.len,
                Ordering::Greater => high = from,
                Ordering::Equal => return Some(line.held()),
            }
        }
        None
    }
}

struct Lines<'s> {
    store: &'s Store,
    blocks: &'s [Block],
    from: u32,
    left: u32,
}

impl<'s> Lines<'s> {
    fn of(page: Page<'s>) -> Lines<'s> {
        let mut lines = Lines {
            store: page.store,
            blocks: page.blocks,
            from: 0,
            left: 0,
        };
        lines.pass(0);
        lines
    }

    fn peek(&self) -> Option<Line<'s>> {
        let store: &'s Store = self.store;
        (self.left > 0).then(|| store.line(self.from)).flatten()
    }

    fn pass(&mut self, len: u32) {
        self.from += len;
        self.left -= len;
        if self.left == 0 {
            if let Some((block, rest)) = self.blocks.split_first() {
                (self.from, self.left, self.blocks) = (block.from, block.len, rest);
            }
        }
    }

    fn pass_shared(&mut self, other: &mut Lines<'s>) {
        loop {
            let left = self.left.min(other.left);
            let alike = match std::ptr::eq(self.store, other.store) && self.from == other.from {
                true => left,
                false => {
                    let text = |of: &Lines<'s>| {
                        let store: &'s Store = of.store;
                        store.text(of.from..of.from + left)
                    };
                    match shared(text(self), text(other)) as u32 {
                        same if same == left => left,
                        same => self.store.begins.upto(self.from + same) - self.from,
                    }
                }
            };
            if alike == 0 {
                return;
            }
            self.pass(alike);
            other.pass(alike);
        }
    }
}

fn shared(a: &[u8], b: &[u8]) -> usize {
    const CHUNK: usize = 32;
    let chunks = a
        .as_chunks::<CHUNK>()
        .0
        .iter()
        .zip(b.as_chunks::<CHUNK>().0);
    let whole = chunks.take_while(|(a, b)| a == b).count() * CHUNK;
    let rest = a.iter().skip(whole).zip(b.iter().skip(whole));
    whole + rest.take_while(|(a, b)| a == b).count()
}

fn without_shared_ends<'b>(one: &'b [Block], other: &'b [Block]) -> [&'b [Block]; 2] {
    let from = one.iter().zip(other).take_while(|(a, b)| a == b).count();
    let [one, other] = [one, other].map(|blocks| blocks.get(from..).unwrap_or_default());
    let backwards = one.iter().rev().zip(other.iter().rev());
    let after = backwards.take_while(|(a, b)| a == b).count();
    [one, other].map(|blocks| blocks.get(..blocks.len() - after).unwrap_or_default())
}

fn compare<'s>(mut first: Page<'s>, mut last: Page<'s>, log: &mut Log) {
    if std::ptr::eq(first.store, last.store) {
        [first.blocks, last.blocks] = without_shared_ends(first.blocks, last.blocks);
    }
    let (mut one, mut other) = (Lines::of(first), Lines::of(last));
    loop {
        one.pass_shared(&mut other);
        let (a, b) = (one.peek(), other.peek());
        let order = match (&a, &b) {
            (None, None) => return,
            (Some(_), None) => Ordering::Less,
            (None, Some(_)) => Ordering::Greater,
            (Some(a), Some(b)) => a.order(b),
        };
        let a = a.filter(|_| order.is_le());
        let b = b.filter(|_| order.is_ge());
        if a.as_ref().map(Line::held) != b.as_ref().map(Line::held) {
            log.note(a.as_ref(), b.as_ref());
        }
        one.pass(a.map_or(0, |a| a.len));
        other.pass(b.map_or(0, |b| b.len));
    }
}

#[derive(Clone, Copy)]
struct Task {
    commit: u32,
    others: u32,
    first: Option<Oid>,
    last: Option<Oid>,
}

/// A folder, by its path with a slash at the end, and of which commits it is to be told what they changed in it.
#[derive(Default)]
pub(super) struct Folder {
    path: Vec<u8>,
    tasks: Vec<Task>,
    others: Vec<Option<Oid>>,
}

impl Folder {
    /// Adds a commit by its number, with what it and each of its parents hold there.
    pub fn add(
        &mut self,
        commit: u32,
        held: Option<Oid>,
        mut by_parents: impl Iterator<Item = Option<Oid>>,
    ) {
        let (others, last) = (self.others.len() as u32, by_parents.next().flatten());
        self.others.extend(by_parents);
        self.tasks.push(Task {
            commit,
            others,
            first: held,
            last,
        });
    }

    fn held(&self, n: usize) -> impl Iterator<Item = Option<Oid>> + '_ {
        let task = self.tasks.get(n);
        let first = task.into_iter().flat_map(|task| [task.first, task.last]);
        first.chain(self.others(n).iter().copied())
    }

    fn others(&self, n: usize) -> &[Option<Oid>] {
        let start = |n: usize| self.tasks.get(n).map(|task| task.others as usize);
        let upto = start(n + 1).unwrap_or(self.others.len());
        start(n)
            .and_then(|from| self.others.get(from..upto))
            .unwrap_or_default()
    }
}

/// Takes in what is found out of many commits, one folder after the other.
pub(super) trait Finds {
    /// What comes next is in this folder, given by its path with a slash at the end.
    fn enter(&mut self, folder: &[u8]);

    fn did(&mut self, commit: u32, name: &[u8], did: Did);

    /// A tree of the commit is not in the packs or not as git writes them: what was found of it is not all.
    fn lost(&mut self, commit: u32);
}

#[derive(Debug, Clone, Copy)]
struct Place {
    turn: u32,
    version: u32,
}

#[derive(Clone, Copy)]
enum Lies {
    Nowhere,
    In(At),
    Elsewhere,
}

/// Tells what the commits of a history changed, from the packs their folders are in: of one folder for many commits before the next.
pub(super) struct Folders<'p> {
    packs: &'p Packs,
    inflater: Inflater,
    inflated: Scratch,
    chain: Vec<(At, Entry<'p>)>,
    store: Store,
    earlier: Store,
    turn: u32,
    room: usize,
    place: HashMap<At, Place>,
    ids: Vec<Oid>,
    found: Vec<Option<At>>,
    log: Log,
    others: Vec<Option<Held>>,
    inner: HashIndex,
    made: u64,
}

impl<'p> Folders<'p> {
    /// Holds folders up to about `room` bytes, those it made last.
    pub fn new(packs: &'p Packs, room: usize) -> Folders<'p> {
        Self::with(packs, room / 2, || Store::new(BLOCK_BYTES))
    }

    /// Takes all its room at once, for a history that is long enough to fill it.
    pub fn roomy(packs: &'p Packs, room: usize) -> Folders<'p> {
        Self::with(packs, room / 2, || Store::roomy(room / 2))
    }

    fn with(packs: &'p Packs, room: usize, store: impl Fn() -> Store) -> Folders<'p> {
        Folders {
            packs,
            inflater: Inflater::default(),
            inflated: Scratch::default(),
            chain: Vec::new(),
            store: store(),
            earlier: store(),
            turn: 0,
            room,
            place: HashMap::default(),
            ids: Vec::new(),
            found: Vec::new(),
            log: Log::default(),
            others: Vec::new(),
            inner: HashIndex::default(),
            made: 0,
        }
    }

    /// Lets go of every folder and of the room they took.
    pub fn let_go(&mut self) {
        self.store = Store::new(BLOCK_BYTES);
        self.earlier = Store::new(BLOCK_BYTES);
        self.place = HashMap::default();
    }

    /// How many versions it has put at hand, those among them that it had to put there again.
    pub fn made(&self) -> u64 {
        self.made
    }

    /// Hands over each file the commits changed: the files a commit's tree holds otherwise than every one of its parents' trees does, a parent that is missing holding none. Of each commit the files of a folder come first and then what is in its folders, both in the order git keeps them. What a commit holds otherwise than its first parent and did not change is handed over among them.
    pub fn tell(&mut self, root: Folder, found: &mut impl Finds) {
        let mut left = vec![root];
        while let Some(folder) = left.pop() {
            let mut inner = self.tell_one(&folder, found);
            inner.sort_unstable_by(|a, b| b.path.cmp(&a.path));
            left.append(&mut inner);
        }
    }

    fn tell_one(&mut self, folder: &Folder, found: &mut impl Finds) -> Vec<Folder> {
        found.enter(&folder.path);
        self.inner.clear();
        let mut inner: Vec<Folder> = Vec::new();
        let mut looked_up = Vec::new().into_iter();
        for (n, task) in folder.tasks.iter().enumerate() {
            if n % LOOKED_UP_TOGETHER == 0 {
                let next = (n..folder.tasks.len()).take(LOOKED_UP_TOGETHER);
                looked_up = self.look_up(next.flat_map(|n| folder.held(n))).into_iter();
            }
            let (Some(this), Some(parent)) = (looked_up.next(), looked_up.next()) else {
                break;
            };
            let others = looked_up.by_ref().take(folder.others(n).len());
            let others: Vec<Lies> = others.collect();
            let told = self
                .differences(this, parent)
                .and_then(|()| self.leave_out_shared(task.commit, &others, found));
            if told.is_none() {
                found.lost(task.commit);
                continue;
            }
            let count = self.log.seen.len();
            for (n, seen) in self.log.seen.iter().enumerate() {
                if seen.first == seen.last {
                    continue;
                }
                let name = self.log.name(seen);
                let by_others = self.others.iter().skip(n).step_by(count).copied();
                let by_parents = std::iter::once(seen.last).chain(by_others);
                if seen.folder {
                    let id = |held: Option<Held>| held.map(|held| held.id);
                    let within = within(&mut self.inner, &mut inner, &folder.path, name);
                    if let Some(within) = within {
                        within.add(task.commit, id(seen.first), by_parents.map(id));
                    }
                    continue;
                }
                let before = by_parents.flatten().find(Held::is_file);
                let did = match (seen.first, before) {
                    (Some(this), before) if this.is_file() => Did::Changed {
                        kind: match before {
                            Some(_) => RawChangeKind::Modified,
                            None => RawChangeKind::Added,
                        },
                        blob: this.id,
                        before: before.filter(|_| others.is_empty()).map(|held| held.id),
                        symlink: this.mode == EntryKind::Link,
                    },
                    (None, Some(before)) => Did::Changed {
                        kind: RawChangeKind::Deleted,
                        blob: before.id,
                        before: None,
                        symlink: false,
                    },
                    _ if submodule(&seen.first) != submodule(&seen.last) => Did::Took {
                        folder: false,
                        from: None,
                    },
                    _ => continue,
                };
                found.did(task.commit, name, did);
            }
        }
        inner
    }

    fn leave_out_shared(
        &mut self,
        commit: u32,
        parents: &[Lies],
        found: &mut impl Finds,
    ) -> Option<()> {
        self.others.clear();
        for (from, parent) in (1..).zip(parents) {
            if self.log.seen.iter().all(|s| s.first == s.last) {
                self.log.clear();
                return Some(());
            }
            self.make_room();
            let version = self.reach(*parent)?;
            let page = self.store.page(version)?;
            let Log { names, seen } = &mut self.log;
            for s in seen.iter_mut() {
                let name = names.get(s.name.clone()).unwrap_or_default();
                let asked = (s.first != s.last).then_some(page);
                let there = asked.and_then(|page| page.held(name, s.folder));
                self.others.push(there);
                if there != s.first {
                    continue;
                }
                if s.first != s.last && !(submodule(&s.first) && submodule(&s.last)) {
                    let (folder, from) = (s.folder, Some(from));
                    found.did(commit, name, Did::Took { folder, from });
                }
                s.last = s.first;
            }
        }
        Some(())
    }

    fn differences(&mut self, first: Lies, last: Lies) -> Option<()> {
        self.log.clear();
        self.make_room();
        let (one, other) = (self.reach(first)?, self.reach(last)?);
        let (one, other) = (self.store.page(one)?, self.store.page(other)?);
        compare(one, other, &mut self.log);
        Some(())
    }

    fn make_room(&mut self) {
        if self.store.size() <= self.room {
            return;
        }
        std::mem::swap(&mut self.store, &mut self.earlier);
        self.store.clear();
        let turn = self.turn;
        self.place.retain(|_, place| place.turn == turn);
        self.turn += 1;
    }

    fn look_up(&mut self, ids: impl Iterator<Item = Option<Oid>>) -> Vec<Lies> {
        self.ids.clear();
        self.ids.extend(ids.map(|id| id.unwrap_or(EMPTY)));
        self.found.clear();
        self.packs.find_all(&self.ids, &mut self.found);
        self.packs.ask_for(self.found.iter().flatten().copied());
        let lies = self.ids.iter().zip(&self.found).map(|(id, at)| match at {
            _ if *id == EMPTY => Lies::Nowhere,
            Some(at) => Lies::In(*at),
            None => Lies::Elsewhere,
        });
        lies.collect()
    }

    fn reach(&mut self, folder: Lies) -> Option<Option<u32>> {
        match folder {
            Lies::Nowhere => Some(None),
            Lies::In(at) => self.version(at).map(Some),
            Lies::Elsewhere => None,
        }
    }

    fn version(&mut self, at: At) -> Option<u32> {
        self.chain.clear();
        let mut next = at;
        let mut version = loop {
            if let Some(&Place { turn, version }) = self.place.get(&next) {
                if turn == self.turn {
                    break version;
                }
                let version = self.store.take(&self.earlier, version)?;
                break self.put_down(next, version);
            }
            let entry = self.packs.entry(next)?;
            match entry.stored {
                Stored::Whole(Kind::Tree) => {
                    self.inflate(&entry)?;
                    let version = self.store.add(self.inflated.held())?;
                    break self.put_down(next, version);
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
            self.inflate(&entry)?;
            let delta = Delta::of(self.inflated.held())?;
            version = self.store.make(version, delta)?;
            version = self.put_down(at, version);
        }
        Some(version)
    }

    fn inflate(&mut self, entry: &Entry<'_>) -> Option<usize> {
        let room = self.inflated.room(entry.size);
        self.inflater.inflate(entry, room)
    }

    fn put_down(&mut self, at: At, version: u32) -> u32 {
        let turn = self.turn;
        self.place.insert(at, Place { turn, version });
        self.made += 1;
        version
    }
}

fn within<'f>(
    known: &mut HashIndex,
    inner: &'f mut Vec<Folder>,
    path: &[u8],
    name: &[u8],
) -> Option<&'f mut Folder> {
    let hash = xxh3_64(name);
    let at = known.get(hash, |n| {
        let found = inner.get(n as usize).and_then(|f| f.path.get(path.len()..));
        found.and_then(|own| own.strip_suffix(b"/")) == Some(name)
    });
    let at = at.unwrap_or_else(|| {
        let at = inner.len() as u32;
        inner.push(Folder {
            path: [path, name, b"/"].concat(),
            ..Folder::default()
        });
        known.insert(hash, at);
        at
    });
    inner.get_mut(at as usize)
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
        let mut left = bytes;
        while !left.is_empty() {
            let line = Line::first_of(left)?;
            left = left.get(line.len as usize..)?;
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

#[derive(Default)]
struct Compared {
    folder: Vec<u8>,
    changes: Vec<HeadChange>,
    is_lost: bool,
}

impl Finds for Compared {
    fn enter(&mut self, folder: &[u8]) {
        self.folder = folder.to_vec();
    }

    fn did(&mut self, _: u32, name: &[u8], did: Did) {
        let Did::Changed {
            kind,
            blob,
            symlink,
            ..
        } = did
        else {
            return;
        };
        let path = [&self.folder, name].concat();
        self.changes.push(HeadChange {
            entry: HeadEntry {
                path,
                blob,
                symlink,
            },
            kind,
        });
    }

    fn lost(&mut self, _: u32) {
        self.is_lost = true;
    }
}

/// Every file that changed from one tree to another, or None when a folder of theirs is not in the packs or not as git writes them.
pub(super) fn changes_between(packs: &Packs, from: Oid, to: Oid) -> Option<Vec<HeadChange>> {
    let mut root = Folder::default();
    root.add(0, Some(to), std::iter::once(Some(from)));
    let mut found = Compared::default();
    Folders::new(packs, COMPARED_BYTES).tell(root, &mut found);
    (!found.is_lost).then_some(found.changes)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::expect_used, clippy::panic, clippy::indexing_slicing)]

    use std::path::Path;

    use super::super::made::{git, history, Random};
    use super::super::tree_diff::TreeDiffer;
    use super::super::GixRepo;
    use super::*;

    type Told = Vec<(Vec<u8>, Did)>;

    type Took = Vec<(Vec<u8>, bool, Option<u32>)>;

    fn oid(id: gix::ObjectId) -> Oid {
        Oid::from_bytes(id.as_bytes()).expect("an id")
    }

    struct Kept {
        folder: Vec<u8>,
        told: Vec<(Told, Took)>,
    }

    impl Finds for Kept {
        fn enter(&mut self, folder: &[u8]) {
            self.folder = folder.to_vec();
        }

        fn did(&mut self, commit: u32, name: &[u8], did: Did) {
            let path = [&self.folder, name].concat();
            let (told, took) = &mut self.told[commit as usize];
            match did {
                Did::Took { folder, from } => took.push((path, folder, from)),
                did => told.push((path, did)),
            }
        }

        fn lost(&mut self, commit: u32) {
            panic!("a folder of commit {commit} is not as git writes them");
        }
    }

    fn as_gix_tells_it(dir: &Path, room: usize) -> usize {
        let repo = gix::open(dir).expect("a repository");
        let sync = repo.clone().into_sync();
        let packs = Packs::open(&sync.objects);
        let mut differ = TreeDiffer::new(repo.object_hash());
        let mut commits: Vec<(Oid, Vec<Option<Oid>>, Told, Took)> = Vec::new();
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
            let expected = changed
                .into_iter()
                .map(|c| {
                    let did = Did::Changed {
                        kind: c.kind,
                        blob: oid(c.blob),
                        before: c.before.map(oid),
                        symlink: c.symlink,
                    };
                    (c.path, did)
                })
                .collect();
            let mut taken: Took = std::mem::take(&mut differ.taken)
                .into_iter()
                .map(|t| (t.path, t.folder, t.from.map(|n| n as u32)))
                .collect();
            taken.sort();
            let tree = oid(tree_of(&commit));
            let parents: Vec<Option<Oid>> = parents.into_iter().map(|p| p.map(oid)).collect();
            if !parents.contains(&Some(tree)) {
                commits.push((tree, parents, expected, taken));
            }
        }
        for batch in [1, 9, commits.len()] {
            let mut folders = Folders::new(&packs, room);
            for commits in commits.chunks(batch) {
                let mut root = Folder::default();
                for (n, (tree, parents, ..)) in (0..).zip(commits) {
                    root.add(n, Some(*tree), parents.iter().copied());
                }
                let mut kept = Kept {
                    folder: Vec::new(),
                    told: vec![Default::default(); commits.len()],
                };
                folders.tell(root, &mut kept);
                for ((told, mut took), (tree, _, expected, taken)) in
                    kept.told.into_iter().zip(commits)
                {
                    took.sort();
                    assert_eq!(&told, expected, "{tree:?}");
                    assert_eq!(&took, taken, "{tree:?}");
                }
            }
        }
        commits.iter().map(|(_, _, changed, _)| changed.len()).sum()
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

    type Between = Vec<(Vec<u8>, RawChangeKind, Oid, bool)>;

    #[test]
    fn what_changed_between_two_trees_is_what_gix_finds() {
        let made = history(12, 80);
        let source = GixRepo::open(made.path()).expect("a repository");
        let trees: Vec<gix::ObjectId> = (0..80)
            .map(|n| {
                let name = format!("refs/made/{n}^{{tree}}");
                let id = git(made.path(), &["rev-parse", &name]);
                gix::ObjectId::from_hex(id.trim().as_bytes()).expect("an id")
            })
            .collect();
        let mut differ = TreeDiffer::new(source.repo.object_hash());
        let mut count = 0;
        for n in 0..80 {
            for (from, to) in [(trees[n / 2], trees[n]), (trees[n], trees[79 - n])] {
                let mut changed = Vec::new();
                differ
                    .diff(&source.repo.objects, to, &[Some(from)], &mut changed)
                    .expect("what changed");
                let expected: Between = changed
                    .into_iter()
                    .map(|c| (c.path, c.kind, oid(c.blob), c.symlink))
                    .collect();
                let found = changes_between(source.packs(), oid(from), oid(to));
                let found: Between = found
                    .expect("trees as git writes them")
                    .into_iter()
                    .map(|c| (c.entry.path, c.kind, c.entry.blob, c.entry.symlink))
                    .collect();
                assert_eq!(found, expected);
                count += found.len();
            }
        }
        assert!(count > 500, "{count}");
    }

    type Named = (Vec<u8>, bool, Held);

    fn made_up(random: &mut Random) -> Vec<Named> {
        const NAMES: &[&str] = &[
            "a",
            "a-",
            "a.",
            "a0",
            "a00",
            "ab",
            "abc",
            "b",
            "b 100644 c",
            "b.c",
            "ba",
            "c",
            "ca",
            "caa",
            "caaa",
            "d",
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

    fn told_as_a_delta(from: &[u8], to: &[u8], random: &mut Random) -> Vec<u8> {
        let sized = |mut n: usize| {
            let mut out = Vec::new();
            while n > 0x7f {
                out.push(n as u8 | 0x80);
                n >>= 7;
            }
            out.push(n as u8);
            out
        };
        let mut delta = [sized(from.len()), sized(to.len())].concat();
        let mut at = 0;
        let mut fresh: Vec<u8> = Vec::new();
        let told = |fresh: &mut Vec<u8>, delta: &mut Vec<u8>| {
            for part in fresh.chunks(100) {
                delta.push(part.len() as u8);
                delta.extend_from_slice(part);
            }
            fresh.clear();
        };
        while at < to.len() {
            let alike = |s: usize| {
                let pairs = from[s..].iter().zip(&to[at..]);
                pairs.take_while(|(a, b)| a == b).count().min(0xffff)
            };
            let least = 3 + random.below(6);
            let copied = (0..from.len()).map(|s| (alike(s), s)).max();
            match copied.filter(|(len, _)| *len >= least) {
                Some((len, start)) => {
                    told(&mut fresh, &mut delta);
                    delta.extend([0x80 | 0x0f | 0x30]);
                    delta.extend((start as u32).to_le_bytes());
                    delta.extend((len as u16).to_le_bytes());
                    at += len;
                }
                None => {
                    fresh.push(to[at]);
                    at += 1;
                }
            }
        }
        told(&mut fresh, &mut delta);
        delta
    }

    fn read(page: Page<'_>) -> Vec<Named> {
        let mut lines = Lines::of(page);
        std::iter::from_fn(|| {
            let line = lines.peek()?;
            lines.pass(line.len);
            Some((line.name.to_vec(), line.is_folder(), line.held()))
        })
        .collect()
    }

    fn compared(one: Page<'_>, other: Page<'_>) -> Differences {
        let mut log = Log::default();
        compare(one, other, &mut log);
        noted(&log)
    }

    fn changed_a_bit(lines: &[Named], random: &mut Random) -> Vec<Named> {
        let mut out = lines.to_vec();
        for line in made_up(random) {
            let place = out.binary_search_by(|l| name_order(&l.0, l.1, &line.0, line.1));
            match (random.below(9), place) {
                (0, Ok(at)) => out[at] = line,
                (1, Ok(at)) => drop(out.remove(at)),
                (0..=2, Err(at)) => out.insert(at, line),
                _ => {}
            }
        }
        out
    }

    #[test]
    fn a_folder_has_every_version_that_deltas_make_of_it_at_hand() {
        let mut random = Random::new(21);
        let mut shared = 0;
        for most in [1, 60, 150, 400, BLOCK_BYTES].repeat(12) {
            let mut versions = vec![made_up(&mut random)];
            let mut store = Store::new(most);
            assert_eq!(store.add(&written(&versions[0])), Some(0));
            for n in 1..50 {
                let base = match random.below(3) {
                    0 => random.below(n),
                    _ => n - 1 - random.below(n.min(3)),
                };
                let was = &versions[base];
                let now = match random.below(12) {
                    0 => made_up(&mut random),
                    1 => Vec::new(),
                    _ => changed_a_bit(was, &mut random),
                };
                let (from, to) = (written(was), written(&now));
                let delta = told_as_a_delta(&from, &to, &mut random);
                let delta = Delta::of(&delta).expect("a delta");
                assert_eq!(delta.apply(&from).as_deref(), Some(to.as_slice()));
                assert_eq!(store.make(base as u32, delta), Some(n as u32));
                let blocks_of = |n: usize| &store.blocks[store.versions[n].blocks.range()];
                let is_old = |block: &&Block| blocks_of(base).contains(block);
                shared += blocks_of(n).iter().filter(is_old).count();
                versions.push(now);

                let page = |n: usize| store.page(Some(n as u32)).expect("a version");
                let (one, other) = (random.below(n + 1), random.below(n + 1));
                for number in [one, n] {
                    assert_eq!(read(page(number)), versions[number]);
                    assert_eq!(page(number).len as usize, written(&versions[number]).len());
                    for (name, is_folder, _) in made_up(&mut random) {
                        let held = versions[number]
                            .iter()
                            .find(|l| l.0 == name && l.1 == is_folder)
                            .map(|l| l.2);
                        assert_eq!(page(number).held(&name, is_folder), held);
                    }
                }
                let mut anew = Store::new(most);
                anew.add(&written(&versions[n])).expect("a folder in order");
                assert_eq!(anew.take(&store, other as u32), Some(1));
                let taken = anew.page(Some(1)).expect("a version");
                assert_eq!(read(taken), versions[other]);
                let expected = differing(&versions[one], &versions[other]);
                assert_eq!(compared(page(one), page(other)), expected);
                assert_eq!(compared(page(one), taken), expected);
                let none = store.page(None).expect("a folder with nothing in it");
                assert_eq!(compared(none, page(n)), differing(&[], &versions[n]));
            }
        }
        assert!(shared > 3000, "{shared}");
    }

    #[test]
    fn a_folder_that_breaks_off_or_is_not_in_order_is_none() {
        let mut random = Random::new(22);
        let lines = made_up(&mut random);
        let whole = written(&lines);
        let ends: Vec<usize> = (0..=lines.len())
            .map(|n| written(&lines[..n]).len())
            .collect();
        let mut turned = lines.clone();
        turned.swap(3, 4);
        let mut twice = lines.clone();
        twice.insert(3, lines[3].clone());
        let cut = (0..whole.len()).map(|n| (whole[..n].to_vec(), ends.contains(&n)));
        let others = [&turned, &twice].map(|lines| (written(lines), false));
        for (n, (to, is_folder)) in cut.chain(others).enumerate() {
            let mut store = Store::new([1, 100, BLOCK_BYTES][n % 3]);
            store.add(&whole).expect("a folder in order");
            let kept = |s: &Store| (s.bytes.len(), s.begins.0.clone(), s.blocks.len());
            let before = kept(&store);
            assert_eq!(store.add(&to).is_some(), is_folder);
            if !is_folder {
                assert_eq!(kept(&store), before);
            }
            let delta = told_as_a_delta(&whole, &to, &mut random);
            let delta = Delta::of(&delta).expect("a delta");
            let before = kept(&store);
            assert_eq!(store.make(0, delta).is_some(), is_folder);
            if !is_folder {
                assert_eq!(kept(&store), before);
            }
            assert_eq!(read(store.page(Some(0)).expect("a version")), lines);
        }
    }
}
