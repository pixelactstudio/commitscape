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

const SHORTEST_LINE: usize = 28;

const LISTED_BYTES: usize = 1 << 20;

/// So many deltas between two versions and it takes less to compare them than to put together what each delta changed.
const FAR: usize = 6;

/// So many lines in a row are compared by the chunk before they are one by one.
const MANY_LINES: u32 = 4;

/// The part of the room one folder may take before it starts anew.
const LARGEST_SHARE: usize = 8;

/// The number of no line and of no version.
const NONE: u32 = u32::MAX;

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

/// A line of a folder: a mode, a name and an id.
#[derive(Clone, Copy)]
struct Line<'a> {
    name: &'a [u8],
    mode: EntryKind,
    id: &'a [u8; 20],
}

impl<'a> Line<'a> {
    fn of(text: &'a [u8]) -> Option<Line<'a>> {
        let (named, id) = text.split_last_chunk::<20>()?;
        let (mode, from) = mode_of(named)?;
        let name = named.get(from..named.len().checked_sub(1)?)?;
        Some(Line { name, mode, id })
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

/// How the names of two lines lie, one that is missing after every other. None when both are missing.
fn order_of(one: Option<&Line<'_>>, other: Option<&Line<'_>>) -> Option<Ordering> {
    match (one, other) {
        (None, None) => None,
        (Some(_), None) => Some(Ordering::Less),
        (None, Some(_)) => Some(Ordering::Greater),
        (Some(one), Some(other)) => Some(one.order(other)),
    }
}

/// What a line is of, and where its name starts.
fn mode_of(line: &[u8]) -> Option<(EntryKind, usize)> {
    match line {
        [b'1', b'0', b'0', b'6', b'4', b'4', b' ', ..] => Some((EntryKind::Blob, 7)),
        [b'4', b'0', b'0', b'0', b'0', b' ', ..] => Some((EntryKind::Tree, 6)),
        _ => {
            let space = line.iter().take(8).position(|&b| b == b' ')?;
            Some((EntryMode::from_bytes(line)?.kind(), space + 1))
        }
    }
}

/// Where the line that starts at a byte ends, None when it breaks off.
fn end_of(bytes: &[u8], at: usize) -> Option<usize> {
    let line = bytes.get(at..)?;
    let (_, from) = mode_of(line)?;
    let end = at + from + line.get(from..)?.find_byte(0)? + 21;
    (end <= bytes.len()).then_some(end)
}

/// Names under which two folders hold something else, and what the first and the last of them hold there.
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

    /// Notes the lines both hold under one name.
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

#[derive(Debug, Clone, Copy, Default)]
struct Span {
    from: u32,
    upto: u32,
}

impl Span {
    fn range(self) -> Range<usize> {
        self.from as usize..self.upto as usize
    }
}

/// Lines in a row: where the first of them starts in a version, and which of the lines kept they are.
#[derive(Debug, Clone, Copy)]
struct Piece {
    at: u32,
    from: u32,
    upto: u32,
}

/// The line one version holds under a name and the line another does, `NONE` for none.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Note {
    was: u32,
    now: u32,
}

/// A version of a folder: which other its delta is made against, how many deltas it is from the whole one, its pieces, how long it is, and what its delta changed.
#[derive(Debug, Clone, Copy)]
struct Version {
    at: At,
    base: u32,
    depth: u32,
    pieces: Span,
    len: u32,
    notes: Span,
}

/// The versions of one folder that deltas make of a whole one. A version is a list of pieces: a delta makes a few lines anew and leaves the others where they are kept, so each version that was made stays at hand for little. The lines of a version are in the order folders keep them, no two under one name.
#[derive(Default)]
struct Folder {
    bytes: Vec<u8>,
    starts: Vec<u32>,
    pieces: Vec<Piece>,
    notes: Vec<Note>,
    versions: Vec<Version>,
    gone: Vec<u32>,
    weight: usize,
    used: bool,
}

/// How far the making of a version is: the line of the old one that is next and where in that it starts, which piece it is in and which is the last, how long the new one is, which piece it starts with, and whether its last line was not yet seen to come before the next.
struct Making {
    line: u32,
    upto: u32,
    at: u32,
    piece: u32,
    end: u32,
    len: u32,
    first: u32,
    loose: bool,
}

impl Folder {
    /// A folder with its whole version. None when that breaks off or is not in order.
    fn of(at: At, bytes: Vec<u8>) -> Option<Folder> {
        let len = u32::try_from(bytes.len()).ok()?;
        let mut starts = Vec::with_capacity(bytes.len() / SHORTEST_LINE + 1);
        starts.push(0);
        let mut from = 0;
        let mut before: Option<Line<'_>> = None;
        while from < bytes.len() {
            let end = end_of(&bytes, from)?;
            let line = Line::of(bytes.get(from..end)?)?;
            if before.is_some_and(|b| b.order(&line).is_ge()) {
                return None;
            }
            starts.push(end as u32);
            before = Some(line);
            from = end;
        }
        let upto = starts.len() as u32 - 1;
        let whole = Piece {
            at: 0,
            from: 0,
            upto,
        };
        let pieces: Vec<Piece> = (len > 0).then_some(whole).into_iter().collect();
        let version = Version {
            at,
            base: NONE,
            depth: 0,
            pieces: Span {
                from: 0,
                upto: pieces.len() as u32,
            },
            len,
            notes: Span::default(),
        };
        Some(Folder {
            bytes,
            starts,
            pieces,
            versions: vec![version],
            ..Folder::default()
        })
    }

    fn weighs(&self) -> usize {
        self.bytes.capacity()
            + self.starts.capacity() * size_of::<u32>()
            + self.pieces.capacity() * size_of::<Piece>()
            + self.notes.capacity() * size_of::<Note>()
            + self.versions.capacity() * size_of::<(Version, At, u64)>()
            + size_of::<Folder>()
    }

    fn start(&self, line: u32) -> u32 {
        self.starts.get(line as usize).copied().unwrap_or_default()
    }

    fn text(&self, lines: Range<u32>) -> &[u8] {
        let range = self.start(lines.start) as usize..self.start(lines.end) as usize;
        self.bytes.get(range).unwrap_or_default()
    }

    /// The line of a number, None for `NONE`.
    fn line(&self, line: u32) -> Option<Line<'_>> {
        Line::of(self.text(line..line.checked_add(1)?))
    }

    fn held(&self, line: u32) -> Option<Held> {
        self.line(line).map(|line| line.held())
    }

    fn page(&self, version: u32) -> Option<Page<'_>> {
        let version = self.versions.get(version as usize)?;
        Some(Page {
            folder: self,
            pieces: self.pieces.get(version.pieces.range())?,
            len: version.len as usize,
        })
    }

    /// Makes the version that edits make of another, and says which it is. None when that breaks off or is not in order; nothing of it is kept then.
    fn make(&mut self, at: At, base: u32, edits: &Edits) -> Option<u32> {
        let (bytes, starts) = (self.bytes.len(), self.starts.len());
        let (pieces, notes) = (self.pieces.len(), self.notes.len());
        match self.written(at, base, edits) {
            Some(version) => {
                self.versions.push(version);
                Some(self.versions.len() as u32 - 1)
            }
            None => {
                self.bytes.truncate(bytes);
                self.starts.truncate(starts);
                self.pieces.truncate(pieces);
                self.notes.truncate(notes);
                None
            }
        }
    }

    fn written(&mut self, at: At, base: u32, edits: &Edits) -> Option<Version> {
        let old = *self.versions.get(base as usize)?;
        let notes = self.notes.len() as u32;
        let mut making = Making {
            line: 0,
            upto: 0,
            at: 0,
            piece: old.pieces.from,
            end: old.pieces.upto,
            len: 0,
            first: self.pieces.len() as u32,
            loose: false,
        };
        self.enter(&mut making);
        let mut left = edits.list.iter().peekable();
        while let Some((range, _)) = left.peek() {
            self.take_over(&mut making, range.start as u32)?;
            self.rewrite(&mut making, edits, &mut left)?;
        }
        self.take_over(&mut making, old.len)?;
        Some(Version {
            at,
            base,
            depth: old.depth + 1,
            pieces: Span {
                from: making.first,
                upto: self.pieces.len() as u32,
            },
            len: making.len,
            notes: Span {
                from: notes,
                upto: self.notes.len() as u32,
            },
        })
    }

    fn enter(&self, making: &mut Making) {
        if making.piece < making.end {
            if let Some(piece) = self.pieces.get(making.piece as usize) {
                (making.line, making.upto) = (piece.from, piece.upto);
            }
        }
    }

    /// Goes on by so many lines of the old version, none of them past its piece.
    fn go_on(&self, making: &mut Making, lines: u32) {
        making.at += self.start(making.line + lines) - self.start(making.line);
        making.line += lines;
        if making.line == making.upto {
            making.piece += 1;
            self.enter(making);
        }
    }

    /// Where the line that is next ends in the old version, or where that one ends.
    fn end_of_next(&self, making: &Making) -> u32 {
        if making.piece == making.end {
            return making.at;
        }
        making.at + (self.start(making.line + 1) - self.start(making.line))
    }

    /// Whether an edit begins in the line that is next.
    fn is_next(&self, making: &Making, (range, _): &Edit) -> bool {
        making.piece == making.end || (range.start as u32) < self.end_of_next(making)
    }

    /// Takes the lines from the next one on over, up to the one that holds a byte of the old version.
    fn take_over(&mut self, making: &mut Making, byte: u32) -> Option<()> {
        while making.piece < making.end {
            let start = self.start(making.line);
            let ahead = start.checked_add(byte.checked_sub(making.at)?)?;
            let after = self
                .starts
                .get(making.line as usize + 1..=making.upto as usize)?;
            let lines = match after.last() {
                Some(&end) if end <= ahead => after.len(),
                _ => after.partition_point(|&s| s <= ahead),
            } as u32;
            if lines > 0 {
                self.put(making, making.line..making.line + lines)?;
            }
            let is_there = lines < making.upto - making.line;
            self.go_on(making, lines);
            if is_there {
                break;
            }
        }
        Some(())
    }

    /// Puts lines after those the new version has. None when they do not come after them.
    fn put(&mut self, making: &mut Making, lines: Range<u32>) -> Option<()> {
        let own = self.pieces.get(making.first as usize..)?;
        if let Some(last) = own.last().filter(|_| making.loose) {
            if self.line(last.upto - 1)?.order(&self.line(lines.start)?).is_ge() {
                return None;
            }
        }
        self.pieces.push(Piece {
            at: making.len,
            from: lines.start,
            upto: lines.end,
        });
        making.len += self.start(lines.end) - self.start(lines.start);
        making.loose = false;
        Some(())
    }

    /// Passes over the lines from the next one on, up to the one that holds a byte of the old version: they are gone.
    fn pass(&mut self, making: &mut Making, byte: u32) {
        while making.piece < making.end && byte >= self.end_of_next(making) {
            self.gone.push(making.line);
            self.go_on(making, 1);
        }
    }

    /// Copies a part of the line that is next.
    fn copy(&mut self, making: &Making, from: u32, upto: u32) -> Option<()> {
        if from < upto {
            let start = self.start(making.line);
            let of = |byte: u32| Some((start + byte.checked_sub(making.at)?) as usize);
            let range = of(from)?..of(upto)?;
            self.bytes.get(range.clone())?;
            self.bytes.extend_from_within(range);
        }
        Some(())
    }

    /// Makes the lines that the next edits touch anew, as far as they lie side by side, and notes what changes under their names. The line after them stays as it is: a name is then never gone in one run of edits and back in the next.
    fn rewrite<'e>(
        &mut self,
        making: &mut Making,
        edits: &'e Edits,
        left: &mut std::iter::Peekable<std::slice::Iter<'e, Edit>>,
    ) -> Option<()> {
        self.gone.clear();
        let first = self.starts.len() as u32 - 1;
        let (mut read, mut told, mut one_more) = (self.bytes.len(), making.at, false);
        loop {
            while let Some((range, fresh)) = left.next_if(|edit| self.is_next(making, edit)) {
                self.copy(making, told, range.start as u32)?;
                self.bytes
                    .extend_from_slice(edits.fresh.get(fresh.clone())?);
                told = range.end as u32;
                self.pass(making, told);
            }
            if told > making.at || one_more {
                let end = self.end_of_next(making);
                self.copy(making, told, end)?;
                told = end;
                self.pass(making, told);
            }
            u32::try_from(self.bytes.len()).ok()?;
            while let Some(end) = end_of(&self.bytes, read) {
                self.starts.push(end as u32);
                read = end;
            }
            let goes_on = left.peek().is_some_and(|edit| self.is_next(making, edit));
            one_more = read < self.bytes.len() && !goes_on;
            if one_more && making.piece == making.end {
                return None;
            }
            if !one_more && !goes_on {
                break;
            }
        }
        let upto = self.starts.len() as u32 - 1;
        let same_names = self.note(first..upto)?;
        if upto > first {
            making.loose |= !same_names;
            self.put(making, first..upto)?;
            making.loose = !same_names;
        }
        Some(())
    }

    /// Notes what new lines change in those that are gone, and says whether they are under the same names. None when they are not in order.
    fn note(&mut self, new: Range<u32>) -> Option<bool> {
        let mut same_names = true;
        let (mut n, mut now) = (0, new.start);
        loop {
            let was = self.gone.get(n).copied().unwrap_or(NONE);
            let new_one = if now < new.end { now } else { NONE };
            let (a, b) = (self.line(was), self.line(new_one));
            let Some(order) = order_of(a.as_ref(), b.as_ref()) else {
                return Some(same_names);
            };
            if order.is_ge() && now > new.start && self.line(now - 1)?.order(&b?).is_ge() {
                return None;
            }
            let changed = order.is_ne() || a?.held() != b?.held();
            if changed {
                self.notes.push(Note {
                    was: if order.is_le() { was } else { NONE },
                    now: if order.is_ge() { now } else { NONE },
                });
            }
            same_names &= order.is_eq();
            n += usize::from(order.is_le());
            now += u32::from(order.is_ge());
        }
    }

    /// Puts together what the deltas between two versions change on the way from one to the other, in the order of the names. None when so many lie between them that comparing the two takes less.
    fn way(&self, from: u32, to: u32, way: &mut Way) -> Option<()> {
        way.notes.clear();
        way.down.clear();
        let (mut one, mut other, mut deltas) = (from, to, 0);
        while one != other {
            deltas += 1;
            if deltas > FAR {
                return None;
            }
            let a = self.versions.get(one as usize)?;
            let b = self.versions.get(other as usize)?;
            if a.depth >= b.depth {
                self.join(way, a.notes, true);
                one = a.base;
            } else {
                way.down.push(b.notes);
                other = b.base;
            }
        }
        while let Some(notes) = way.down.pop() {
            self.join(way, notes, false);
        }
        Some(())
    }

    /// Joins what one more delta changes, or takes back, to what those before it do.
    fn join(&self, way: &mut Way, notes: Span, back: bool) {
        let notes = self.notes.get(notes.range()).unwrap_or_default();
        let turned = |note: &Note| match back {
            true => Note {
                was: note.now,
                now: note.was,
            },
            false => *note,
        };
        if way.notes.is_empty() {
            way.notes.extend(notes.iter().map(turned));
            return;
        }
        let name_of = |note: &Note| self.line(note.was).or_else(|| self.line(note.now));
        way.joined.clear();
        let mut before = way.notes.iter().copied().peekable();
        let mut more = notes.iter().map(turned).peekable();
        loop {
            let (a, b) = (before.peek().copied(), more.peek().copied());
            let names = (a.as_ref().and_then(name_of), b.as_ref().and_then(name_of));
            let Some(order) = order_of(names.0.as_ref(), names.1.as_ref()) else {
                break;
            };
            let a = before.next_if(|_| order.is_le());
            let b = more.next_if(|_| order.is_ge());
            match (a, b) {
                (Some(a), Some(b)) => {
                    let note = Note {
                        was: a.was,
                        now: b.now,
                    };
                    if self.held(note.was) != self.held(note.now) {
                        way.joined.push(note);
                    }
                }
                (one, other) => way.joined.extend(one.or(other)),
            }
        }
        std::mem::swap(&mut way.notes, &mut way.joined);
    }
}

/// What changes on the way from one version to another, and room to put it together in.
#[derive(Default)]
struct Way {
    notes: Vec<Note>,
    joined: Vec<Note>,
    down: Vec<Span>,
}

/// One version of a folder, to read.
#[derive(Clone, Copy)]
struct Page<'f> {
    folder: &'f Folder,
    pieces: &'f [Piece],
    len: usize,
}

impl<'f> Page<'f> {
    fn held(self, name: &[u8], is_folder: bool) -> Option<Held> {
        let order = |line: u32| {
            self.folder.line(line).map_or(Ordering::Less, |line| {
                name_order(line.name, line.is_folder(), name, is_folder)
            })
        };
        let after = self.pieces.partition_point(|p| order(p.from).is_le());
        let piece = self.pieces.get(after.checked_sub(1)?)?;
        let (mut low, mut high) = (piece.from, piece.upto);
        while low < high {
            let middle = low + (high - low) / 2;
            match order(middle) {
                Ordering::Less => low = middle + 1,
                Ordering::Greater => high = middle,
                Ordering::Equal => return self.folder.held(middle),
            }
        }
        None
    }

    /// Hands over the text of a range, one part after the other. None when it goes past the end.
    fn text(self, range: Range<usize>, mut found: impl FnMut(&'f [u8])) -> Option<()> {
        let after = self.pieces.partition_point(|p| p.at as usize <= range.start);
        let mut at = range.start;
        for piece in self.pieces.get(after.saturating_sub(1)..)? {
            if at >= range.end {
                break;
            }
            let text = self.folder.text(piece.from..piece.upto);
            let text = text.get(at.checked_sub(piece.at as usize)?..)?;
            let part = text.get(..range.end - at).unwrap_or(text);
            found(part);
            at += part.len();
        }
        (at >= range.end).then_some(())
    }
}

/// The lines of a version from one on.
struct Lines<'f> {
    folder: &'f Folder,
    pieces: &'f [Piece],
    line: u32,
    upto: u32,
}

impl<'f> Lines<'f> {
    fn of(page: Page<'f>) -> Lines<'f> {
        let mut lines = Lines {
            folder: page.folder,
            pieces: page.pieces,
            line: 0,
            upto: 0,
        };
        lines.pass(0);
        lines
    }

    fn peek(&self) -> Option<Line<'f>> {
        let folder: &'f Folder = self.folder;
        folder.line(self.line).filter(|_| self.line < self.upto)
    }

    /// Passes over so many lines, none of them past the piece it is in.
    fn pass(&mut self, lines: u32) {
        self.line += lines;
        while self.line == self.upto {
            let Some((piece, rest)) = self.pieces.split_first() else {
                return;
            };
            (self.line, self.upto, self.pieces) = (piece.from, piece.upto, rest);
        }
    }

    /// Passes over the lines that both go on with alike.
    fn pass_shared(&mut self, other: &mut Lines<'f>) {
        loop {
            let left = (self.upto - self.line).min(other.upto - other.line);
            let alike = match std::ptr::eq(self.folder, other.folder) && self.line == other.line {
                true => left,
                false => self.alike(other, left),
            };
            if alike == 0 {
                return;
            }
            self.pass(alike);
            other.pass(alike);
        }
    }

    /// How many of the next `left` lines are surely the same as the other's: none only when the first is not.
    fn alike(&self, other: &Lines<'f>, left: u32) -> u32 {
        let text = |lines: &Lines<'f>, count: u32| {
            let folder: &'f Folder = lines.folder;
            folder.text(lines.line..lines.line + count)
        };
        if left == 0 || text(self, 1) != text(other, 1) {
            return 0;
        }
        if left < MANY_LINES {
            return 1;
        }
        let same = shared(text(self, left), text(other, left)) as u32;
        let upto = self.folder.start(self.line) + same;
        let ends = self.line as usize + 1..=(self.line + left) as usize;
        let ends = self.folder.starts.get(ends).unwrap_or_default();
        (ends.partition_point(|&end| end <= upto) as u32).max(1)
    }
}

/// How many bytes, in whole chunks, two texts start with alike.
fn shared(a: &[u8], b: &[u8]) -> usize {
    const CHUNK: usize = 32;
    let (a, b) = (a.as_chunks::<CHUNK>().0, b.as_chunks::<CHUNK>().0);
    a.iter().zip(b).take_while(|(a, b)| a == b).count() * CHUNK
}

/// Notes what differs between two versions, of one folder or of two, in the order of the names.
fn compare(first: Page<'_>, last: Page<'_>, log: &mut Log) {
    let (mut one, mut other) = (Lines::of(first), Lines::of(last));
    loop {
        one.pass_shared(&mut other);
        let (a, b) = (one.peek(), other.peek());
        let Some(order) = order_of(a.as_ref(), b.as_ref()) else {
            return;
        };
        let a = a.filter(|_| order.is_le());
        let b = b.filter(|_| order.is_ge());
        if a.as_ref().map(Line::held) != b.as_ref().map(Line::held) {
            log.note(a.as_ref(), b.as_ref());
        }
        one.pass(u32::from(order.is_le()));
        other.pass(u32::from(order.is_ge()));
    }
}

/// Which bytes of a version are replaced, and which of the fresh ones take their place.
type Edit = (Range<usize>, Range<usize>);

/// What a delta changes in the version it is made against, in order.
#[derive(Default)]
struct Edits {
    list: Vec<Edit>,
    fresh: Vec<u8>,
}

impl Edits {
    fn read(&mut self, mut delta: Delta<'_>, base: Page<'_>) -> Option<()> {
        if delta.from != base.len || u32::try_from(delta.to).is_err() {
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
                        base.text(range, |part| self.fresh.extend_from_slice(part))?;
                    } else {
                        self.replaced(upto..range.start, from);
                        from = self.fresh.len();
                        upto = range.end;
                    }
                }
            }
        }
        self.replaced(upto..base.len, from);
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

#[derive(Default)]
struct Level {
    log: Log,
    others: Vec<Option<Held>>,
}

/// Tells what each commit of a history changed, from the packs its folders are in. A pack keeps most versions of a folder as a delta of another one, and a commit compares two versions that are near in that. So the versions of one family are made of one another by those deltas, and what a delta replaces says what changed. Folders are neither made whole nor read through for each commit.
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
    way: Way,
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
            way: Way::default(),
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
            let place = match self.find(*parent)? {
                Some(at) => Some(self.reach(at)?),
                None => None,
            };
            let page = place.and_then(|(slot, version)| self.folders.get(slot)?.page(version));
            let Log { names, seen } = &mut level.log;
            for s in seen.iter_mut() {
                let name = names.get(s.name.clone()).unwrap_or_default();
                let there = page.and_then(|p| p.held(name, s.folder));
                level.others.push(there);
                if there == s.first {
                    s.last = s.first;
                }
            }
        }
        Some(())
    }

    /// Fills the log with what differs between two folders: what the first holds, and what the last does.
    fn differences(&mut self, first: Option<Oid>, last: Option<Oid>) -> Option<()> {
        self.log.clear();
        let (first, last) = match (self.find(first)?, self.find(last)?) {
            (None, None) => return Some(()),
            (Some(first), Some(last)) => (first, last),
            (one, other) => {
                let (slot, version) = self.reach(one.or(other)?)?;
                let mut lines = Lines::of(self.folders.get(slot)?.page(version)?);
                while let Some(line) = lines.peek() {
                    let of = |at: Option<At>| at.map(|_| &line);
                    self.log.note(of(one), of(other));
                    lines.pass(1);
                }
                return Some(());
            }
        };
        if first == last {
            return Some(());
        }
        let (slot, one) = self.reach(first)?;
        let (beside, met) = self.nearest(last, Some(slot))?;
        let other = self.go_on(beside, met)?;
        let folder = self.folders.get(slot)?;
        if slot == beside && folder.way(one, other, &mut self.way).is_some() {
            for note in &self.way.notes {
                let (was, now) = (folder.line(note.was), folder.line(note.now));
                self.log.note(was.as_ref(), now.as_ref());
            }
        } else {
            let last = self.folders.get(beside)?.page(other)?;
            compare(folder.page(one)?, last, &mut self.log);
        }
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

    /// Brings a version at hand, and says which folder it is of and which number it has there.
    fn reach(&mut self, at: At) -> Option<(usize, u32)> {
        let (slot, met) = self.nearest(at, None)?;
        Some((slot, self.go_on(slot, met)?))
    }

    /// Finds the version at hand that is nearest to one, opening the whole one its family starts from when none is, and leaves the deltas from there on in the chain. The folder `beside` stays.
    fn nearest(&mut self, at: At, beside: Option<usize>) -> Option<(usize, u32)> {
        self.chain.clear();
        let mut next = at;
        loop {
            if let Some(&(slot, version)) = self.place.get(&next) {
                let slot = slot as usize;
                let weight = self.folders.get(slot).map_or(0, |f| f.weight);
                let is_large = weight > self.room / LARGEST_SHARE;
                if self.chain.is_empty() || !is_large || beside == Some(slot) {
                    return Some((slot, version));
                }
                self.let_go(slot);
            }
            let entry = self.packs.entry(next)?;
            match entry.stored {
                Stored::Whole(Kind::Tree) => {
                    return self.open(next, &entry, beside).map(|slot| (slot, 0));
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
        }
    }

    /// Goes on from a version through the deltas in the chain, and says which the last one is.
    fn go_on(&mut self, slot: usize, mut version: u32) -> Option<u32> {
        let folder = self.folders.get_mut(slot)?;
        folder.used = true;
        while let Some((at, entry)) = self.chain.pop() {
            self.inflater
                .inflate(&entry, self.inflated.room(entry.size))?;
            let delta = Delta::of(self.inflated.held())?;
            self.edits.read(delta, folder.page(version)?)?;
            version = folder.make(at, version, &self.edits)?;
            self.place.insert(at, (slot as u32, version));
        }
        let weight = folder.weighs();
        self.held = self.held + weight - std::mem::replace(&mut folder.weight, weight);
        Some(version)
    }

    fn open(&mut self, at: At, entry: &Entry<'_>, beside: Option<usize>) -> Option<usize> {
        while self.held > self.room && self.folders.len() > self.free.len() + 2 {
            self.hand = (self.hand + 1) % self.folders.len();
            let folder = self.folders.get_mut(self.hand)?;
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
        let mut folder = Folder::of(at, bytes)?;
        folder.weight = folder.weighs();
        self.held += folder.weight;
        let slot = self.free.pop().unwrap_or(self.folders.len());
        match self.folders.get_mut(slot) {
            Some(free) => *free = folder,
            None => self.folders.push(folder),
        }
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
            let end = end_of(bytes, at)?;
            let line = Line::of(bytes.get(at..end)?)?;
            at = end;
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

    fn somewhere() -> At {
        At::new(0, 12).expect("a place")
    }

    fn read(page: Page<'_>) -> Vec<Named> {
        let mut lines = Lines::of(page);
        std::iter::from_fn(|| {
            let line = lines.peek()?;
            lines.pass(1);
            Some((line.name.to_vec(), line.is_folder(), line.held()))
        })
        .collect()
    }

    fn compared(one: Page<'_>, other: Page<'_>) -> Differences {
        let mut log = Log::default();
        compare(one, other, &mut log);
        noted(&log)
    }

    fn told(folder: &Folder, notes: &[Note]) -> Differences {
        let mut log = Log::default();
        for note in notes {
            log.note(folder.line(note.was).as_ref(), folder.line(note.now).as_ref());
        }
        noted(&log)
    }

    fn deltas_between(folder: &Folder, mut one: u32, mut other: u32) -> usize {
        let mut deltas = 0;
        while one != other {
            let version = |n: u32| folder.versions[n as usize];
            if version(one).depth >= version(other).depth {
                one = version(one).base;
            } else {
                other = version(other).base;
            }
            deltas += 1;
        }
        deltas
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
        let mut edits = Edits::default();
        let mut way = Way::default();
        let (mut several, mut near) = (0, 0);
        for _ in 0..60 {
            let mut versions = vec![made_up(&mut random)];
            let mut folder =
                Folder::of(somewhere(), written(&versions[0])).expect("a folder in order");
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
                let page = folder.page(base as u32).expect("a version");
                edits.read(delta, page).expect("its edits");
                several += usize::from(edits.list.len() > 1);
                let made = folder.make(somewhere(), base as u32, &edits);
                assert_eq!(made, Some(n as u32));
                let notes = &folder.notes[folder.versions[n].notes.range()];
                assert_eq!(told(&folder, notes), differing(was, &now));
                versions.push(now);

                let (one, other) = (random.below(n + 1), random.below(n + 1));
                for number in [one, n] {
                    let page = folder.page(number as u32).expect("a version");
                    assert_eq!(read(page), versions[number]);
                    let text = written(&versions[number]);
                    assert_eq!(page.len, text.len());
                    let from = random.below(text.len() + 1);
                    let upto = from + random.below(text.len() - from + 1);
                    let mut part = Vec::new();
                    page.text(from..upto, |more| part.extend_from_slice(more))
                        .expect("text it has");
                    assert_eq!(part, text[from..upto]);
                    for (name, is_folder, _) in made_up(&mut random) {
                        let held = versions[number]
                            .iter()
                            .find(|l| l.0 == name && l.1 == is_folder)
                            .map(|l| l.2);
                        assert_eq!(page.held(&name, is_folder), held);
                    }
                }
                let expected = differing(&versions[one], &versions[other]);
                let anew =
                    Folder::of(somewhere(), written(&versions[other])).expect("a folder in order");
                let (one, other) = (one as u32, other as u32);
                let page = |n: u32| folder.page(n).expect("a version");
                assert_eq!(compared(page(one), page(other)), expected);
                let apart = compared(page(one), anew.page(0).expect("a version"));
                assert_eq!(apart, expected);
                let found = folder.way(one, other, &mut way);
                assert_eq!(found.is_some(), deltas_between(&folder, one, other) <= FAR);
                if found.is_some() {
                    assert_eq!(told(&folder, &way.notes), expected);
                    near += 1;
                }
            }
        }
        assert!(several > 500 && near > 500, "{several} {near}");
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
        let mut folder = Folder::of(somewhere(), whole.clone()).expect("a folder in order");
        let mut edits = Edits::default();
        let cut = (0..whole.len()).map(|n| (whole[..n].to_vec(), ends.contains(&n)));
        let others = [&turned, &twice].map(|lines| (written(lines), false));
        for (to, is_folder) in cut.chain(others) {
            assert_eq!(Folder::of(somewhere(), to.clone()).is_some(), is_folder);
            let delta = told_as_a_delta(&whole, &to, &mut random);
            let delta = Delta::of(&delta).expect("a delta");
            let page = folder.page(0).expect("a version");
            edits.read(delta, page).expect("its edits");
            let kept = |f: &Folder| (f.bytes.len(), f.starts.len(), f.pieces.len(), f.notes.len());
            let before = kept(&folder);
            assert_eq!(folder.make(somewhere(), 0, &edits).is_some(), is_folder);
            if !is_folder {
                assert_eq!(kept(&folder), before);
            }
            assert_eq!(read(folder.page(0).expect("a version")), lines);
        }
    }
}
