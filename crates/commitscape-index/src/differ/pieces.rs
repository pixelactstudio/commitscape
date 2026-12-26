use std::ops::Range;

use super::text::{first_newline, last_newline, word_at};
use super::{Differ, Version};

pub(super) const SHORT: usize = 256;
const NEW: u32 = 1 << 31;
const LARGEST: usize = 1 << 30;
const PLACE_BITS: u32 = 8;
const MANY: usize = 16;
const TINY: usize = if cfg!(test) { 24 } else { 256 };
const WIDE: usize = 32;
const SPARE: usize = 320;

/// Some lines of a version: where they are in the text and which lines of the text they are, and the same in the version.
#[derive(Debug, Clone, Copy)]
pub(super) struct Piece {
    pub at: u32,
    pub len: u32,
    pub slot: u32,
    pub start: u32,
    pub line: u32,
}

impl Piece {
    pub fn at(&self) -> usize {
        self.at as usize
    }

    pub fn len(&self) -> usize {
        self.len as usize
    }

    pub fn end(&self) -> usize {
        self.at() + self.len()
    }

    fn start(&self) -> usize {
        self.start as usize
    }

    fn stop(&self) -> usize {
        self.start() + self.len()
    }

    fn holds(&self, offset: usize) -> bool {
        (self.start()..self.stop()).contains(&offset)
    }
}

/// What a delta puts one after another: a stretch of its base, or of its own bytes when `from` has `NEW` in it.
#[derive(Debug, Clone, Copy)]
pub(super) struct Part {
    from: u32,
    len: u32,
}

struct Making {
    first: usize,
    len: usize,
    lines: u32,
    run: Option<usize>,
}

/// How long the version a delta makes is.
pub(crate) fn made_len(delta: &[u8]) -> Option<usize> {
    let (_, at) = size_in(delta, 0)?;
    Some(size_in(delta, at)?.0)
}

fn size_in(delta: &[u8], mut at: usize) -> Option<(usize, usize)> {
    let (mut size, mut shift) = (0usize, 0u32);
    loop {
        let byte = *delta.get(at)?;
        at += 1;
        size |= usize::from(byte & 0x7f).checked_shl(shift)?;
        shift += 7;
        if byte & 0x80 == 0 {
            return Some((size, at));
        }
    }
}

fn number_in(mut word: u64, flags: u8) -> (usize, u32) {
    let used = flags.count_ones();
    if flags & (flags + 1) == 0 {
        return ((word & ((1 << (8 * used)) - 1)) as usize, used);
    }
    let mut value = 0;
    for bit in 0..4 {
        if flags >> bit & 1 != 0 {
            value |= (word & 0xff) << (8 * bit);
            word >>= 8;
        }
    }
    (value as usize, used)
}

fn last_word(bytes: &[u8], at: usize) -> u64 {
    let rest = bytes.get(at..).unwrap_or_default().iter().take(8);
    rest.zip(0u32..)
        .fold(0, |word, (&b, i)| word | u64::from(b) << (8 * i))
}

fn parts_in(delta: &[u8], mut at: usize, base: usize, out: &mut Vec<Part>) -> Option<usize> {
    out.clear();
    let mut made = 0;
    while let Some(&op) = delta.get(at) {
        at += 1;
        if op & 0x80 == 0 {
            let len = usize::from(op);
            if len == 0 || at + len > delta.len() {
                return None;
            }
            out.push(Part {
                from: NEW | at as u32,
                len: u32::from(op),
            });
            at += len;
            made += len;
            continue;
        }
        let word = word_at(delta, at).unwrap_or_else(|| last_word(delta, at));
        let (start, used) = number_in(word, op & 15);
        let (len, more) = number_in(word >> (8 * used), op >> 4 & 7);
        let len = if len == 0 { 0x10000 } else { len };
        at += (used + more) as usize;
        if at > delta.len() || start + len > base {
            return None;
        }
        made += len;
        match out.last_mut() {
            Some(last)
                if last.from & NEW == 0 && last.from as usize + last.len as usize == start =>
            {
                last.len += len as u32;
            }
            _ => out.push(Part {
                from: start as u32,
                len: len as u32,
            }),
        }
    }
    Some(made)
}

#[inline]
fn copy_to(out: &mut [u8], made: usize, from: &[u8], at: usize, len: usize) {
    if len <= WIDE {
        let wide = from.get(at..).and_then(|f| f.first_chunk::<WIDE>());
        let room = out
            .get_mut(made..)
            .and_then(|o| o.first_chunk_mut::<WIDE>());
        if let (Some(wide), Some(room)) = (wide, room) {
            *room = *wide;
            return;
        }
    }
    if let (Some(from), Some(out)) = (from.get(at..at + len), out.get_mut(made..made + len)) {
        out.copy_from_slice(from);
    }
}

impl Differ {
    /// Takes in a version whole.
    pub fn take(&mut self, bytes: &[u8]) -> Version {
        let mut making = self.making();
        self.open(&mut making);
        self.text.bytes.extend_from_slice(bytes);
        self.made(making)
    }

    /// Takes in a version of `len` bytes that `fill` writes, into room for some more. None when it could not.
    pub fn whole(&mut self, len: usize, fill: impl FnOnce(&mut [u8]) -> bool) -> Option<Version> {
        let mut making = self.making();
        self.open(&mut making);
        let at = self.text.bytes.len();
        self.text.bytes.resize(at + len + SPARE, 0);
        let is_filled = fill(self.text.bytes.get_mut(at..).unwrap_or_default());
        self.text.bytes.truncate(at + len);
        is_filled.then(|| self.made(making))
    }

    /// Takes in the version git's `delta` makes of `base`. None when the delta is broken.
    pub fn delta(&mut self, base: Version, delta: &[u8]) -> Option<Version> {
        let (from, at) = size_in(delta, 0)?;
        let (len, at) = size_in(delta, at)?;
        if from != base.len || [from, len, delta.len()].iter().any(|&n| n > LARGEST) {
            return None;
        }
        let mut parts = std::mem::take(&mut self.parts);
        let made = match parts_in(delta, at, from, &mut parts) {
            Some(made) if made != len => None,
            Some(_) if len < parts.len() * TINY => Some(self.lay_flat(base, &parts, delta, len)),
            Some(_) => self.join(base, &parts, delta),
            None => None,
        };
        self.parts = parts;
        made
    }

    fn lay_flat(&mut self, base: Version, parts: &[Part], delta: &[u8], len: usize) -> Version {
        let mut whole = std::mem::take(&mut self.whole);
        whole.clear();
        let one = match self.pieces_of(base) {
            [one] => Some(one.at()..one.end()),
            _ => {
                self.write(base, &mut whole);
                None
            }
        };
        let mut making = self.making();
        self.open(&mut making);
        let first = self.text.bytes.len();
        self.text.bytes.resize(first + len, 0);
        let (held, out) = self.text.bytes.split_at_mut(first);
        let from = one.and_then(|one| held.get(one)).unwrap_or(&whole);
        let mut made = 0;
        for part in parts {
            let (at, len) = ((part.from & !NEW) as usize, part.len as usize);
            let source = if part.from & NEW == 0 { from } else { delta };
            copy_to(out, made, source, at, len);
            made += len;
        }
        self.whole = whole;
        self.made(making)
    }

    fn join(&mut self, base: Version, parts: &[Part], delta: &[u8]) -> Option<Version> {
        let mut making = self.making();
        let pieces = base.end - base.first;
        let placed = parts.len() >= MANY && pieces > 2 && parts.len() * 8 >= pieces;
        if placed {
            self.place(base);
        }
        let mut near = base.first;
        for part in parts {
            let (from, len) = ((part.from & !NEW) as usize, part.len as usize);
            if part.from & NEW != 0 {
                self.open(&mut making);
                self.text
                    .bytes
                    .extend_from_slice(delta.get(from..from + len)?);
                continue;
            }
            let mut piece = *self.pieces.get(near)?;
            if !piece.holds(from) {
                near = self.piece_at(base, from, placed)?;
                piece = *self.pieces.get(near)?;
            }
            if len < SHORT && making.run.is_some() && from + len <= piece.stop() {
                let at = piece.at() + from - piece.start();
                self.text.bytes.extend_from_within(at..at + len);
            } else {
                near = self.copy(&mut making, base, near, from..from + len)?;
            }
        }
        Some(self.made(making))
    }

    fn place(&mut self, base: Version) {
        self.places.clear();
        let pieces = self.pieces.get(base.first..base.end).unwrap_or_default();
        for (i, piece) in (0u32..).zip(pieces) {
            let upto = piece.stop().div_ceil(1 << PLACE_BITS);
            self.places.resize(upto.max(self.places.len()), i);
        }
    }

    fn piece_at(&self, base: Version, offset: usize, placed: bool) -> Option<usize> {
        let pieces = self.pieces.get(base.first..base.end)?;
        let mut i = if placed {
            *self.places.get(offset >> PLACE_BITS)? as usize
        } else {
            let after = pieces.partition_point(|p| p.start() <= offset);
            after.checked_sub(1)?
        };
        while pieces.get(i + 1).is_some_and(|p| p.start() <= offset) {
            i += 1;
        }
        Some(base.first + i)
    }

    fn making(&self) -> Making {
        Making {
            first: self.pieces.len(),
            len: 0,
            lines: 0,
            run: None,
        }
    }

    fn made(&mut self, mut making: Making) -> Version {
        self.close(&mut making);
        let mut version = Version {
            first: making.first,
            end: self.pieces.len(),
            len: making.len,
            lines: making.lines,
        };
        version.lines += u32::from(self.view(version).breaks_off());
        version
    }

    fn copy(
        &mut self,
        making: &mut Making,
        base: Version,
        mut i: usize,
        stretch: Range<usize>,
    ) -> Option<usize> {
        let last = base.end.checked_sub(1)?;
        let mut from = stretch.start;
        loop {
            let p = *self.pieces.get(i).filter(|_| i <= last)?;
            let within = from.checked_sub(p.start())?;
            let take = (stretch.end - from).min(p.len() - within);
            if take == p.len() && i < last && !self.breaks_off(making) {
                let more = self.pieces.get(i + 1..last).unwrap_or_default();
                let more = more.partition_point(|p| p.stop() <= stretch.end);
                let upto = i + 1 + more;
                self.share_all(making, i..upto);
                from = self.pieces.get(upto)?.start();
                i = upto;
            } else {
                self.part(making, p.at() + within, take);
                from += take;
                i += usize::from(from == p.stop());
            }
            if from >= stretch.end {
                return Some(i.min(last));
            }
        }
    }

    fn breaks_off(&self, making: &Making) -> bool {
        making.run.is_some_and(|at| self.text.bytes.len() > at)
            && self.text.bytes.last() != Some(&b'\n')
    }

    fn last_of(&self, making: &Making) -> Option<Piece> {
        self.pieces.get(making.first..)?.last().copied()
    }

    fn joins(&self, making: &Making, len: usize) -> bool {
        len < SHORT
            && (making.run.is_some() || self.last_of(making).is_some_and(|l| l.len() < SHORT))
    }

    fn part(&mut self, making: &mut Making, mut at: usize, len: usize) {
        if len < SHORT && making.run.is_some() {
            self.add(making, at, len);
            return;
        }
        let end = at + len;
        let starts = at == 0 || self.text.bytes.get(at - 1) == Some(&b'\n');
        if self.breaks_off(making) || !starts {
            let line = first_newline(self.text.get(at, end)).map_or(len, |i| i + 1);
            self.add(making, at, line);
            at += line;
        }
        let whole = last_newline(self.text.get(at, end)).map_or(0, |i| i + 1);
        if whole > 0 {
            if self.joins(making, whole) {
                self.add(making, at, whole);
            } else {
                let slot = self.text.lines_before(at);
                let part = Piece {
                    at: at as u32,
                    len: whole as u32,
                    slot,
                    start: 0,
                    line: 0,
                };
                self.share(making, part, self.text.lines_before(at + whole) - slot);
            }
            at += whole;
        }
        if at < end {
            self.add(making, at, end - at);
        }
    }

    fn share_all(&mut self, making: &mut Making, mut of: Range<usize>) {
        while !of.is_empty() {
            let (Some(piece), Some(next), Some(after)) = (
                self.pieces.get(of.start).copied(),
                self.pieces.get(of.start + 1).copied(),
                self.pieces.get(of.end).copied(),
            ) else {
                return;
            };
            let follows = self.last_of(making).is_some_and(|l| l.end() == piece.at());
            if making.run.is_some() || follows || self.joins(making, piece.len()) {
                self.share(making, piece, next.line - piece.line);
                of.start += 1;
                continue;
            }
            let from = self.pieces.len();
            let start = (making.len as u32).wrapping_sub(piece.start);
            let line = making.lines.wrapping_sub(piece.line);
            self.pieces.extend_from_within(of);
            for piece in self.pieces.get_mut(from..).unwrap_or_default() {
                piece.start = piece.start.wrapping_add(start);
                piece.line = piece.line.wrapping_add(line);
            }
            making.len += (after.start - piece.start) as usize;
            making.lines += after.line - piece.line;
            return;
        }
    }

    fn share(&mut self, making: &mut Making, piece: Piece, lines: u32) {
        let open = making.run.is_some();
        let follows = !open && self.last_of(making).is_some_and(|l| l.end() == piece.at());
        if !follows && self.joins(making, piece.len()) {
            self.add(making, piece.at(), piece.len());
            return;
        }
        self.close(making);
        match self.pieces.last_mut() {
            Some(last) if follows => last.len += piece.len,
            _ => self.pieces.push(Piece {
                start: making.len as u32,
                line: making.lines,
                ..piece
            }),
        }
        making.len += piece.len();
        making.lines += lines;
    }

    fn add(&mut self, making: &mut Making, at: usize, len: usize) {
        self.open(making);
        self.text.bytes.extend_from_within(at..at + len);
    }

    fn open(&mut self, making: &mut Making) {
        if making.run.is_some() {
            return;
        }
        let last = self.last_of(making).filter(|p| p.len() < SHORT);
        let Some(last) = last else {
            making.run = Some(self.text.on_new_line());
            return;
        };
        self.pieces.pop();
        making.len = last.start();
        making.lines = last.line;
        if last.end() == self.text.bytes.len() {
            making.run = Some(last.at());
        } else {
            making.run = Some(self.text.on_new_line());
            self.text.bytes.extend_from_within(last.at()..last.end());
        }
    }

    fn close(&mut self, making: &mut Making) {
        let Some(at) = making.run.take() else {
            return;
        };
        let end = self.text.bytes.len();
        if at == end {
            return;
        }
        self.text.mark();
        let slot = self.text.lines_before(at);
        self.pieces.push(Piece {
            at: at as u32,
            len: (end - at) as u32,
            slot,
            start: making.len as u32,
            line: making.lines,
        });
        making.len += end - at;
        making.lines += self.text.lines_before(end) - slot;
    }

    /// Forgets every version but these, which are held elsewhere from now on.
    pub fn keep<'v>(&mut self, versions: impl Iterator<Item = &'v mut Version>) {
        let versions: Vec<&mut Version> = versions.collect();
        let mut stretches: Vec<(u32, u32)> = Vec::new();
        for version in &versions {
            let pieces = self.pieces_of(**version).iter();
            stretches.extend(pieces.map(|p| (p.at, p.at + p.len)));
        }
        stretches.sort_unstable();
        stretches.dedup_by(|next, held| {
            let joined = next.0 <= held.1;
            if joined {
                held.1 = held.1.max(next.1);
            }
            joined
        });
        let slots = stretches
            .iter()
            .map(|s| self.text.lines_before(s.0 as usize));
        let slots: Vec<u32> = slots.collect();
        let places = self.text.keep(&stretches);
        let moved: Vec<(u32, u32)> = places
            .iter()
            .map(|&at| (at, self.text.lines_before(at as usize)))
            .collect();

        let old = std::mem::take(&mut self.pieces);
        for version in versions {
            let first = self.pieces.len();
            for piece in old.get(version.first..version.end).unwrap_or_default() {
                let n = stretches.partition_point(|s| s.0 <= piece.at).max(1) - 1;
                let (Some(from), Some(slot), Some(&(at, to))) =
                    (stretches.get(n), slots.get(n), moved.get(n))
                else {
                    continue;
                };
                self.pieces.push(Piece {
                    at: at + (piece.at - from.0),
                    slot: to + (piece.slot - slot),
                    ..*piece
                });
            }
            version.first = first;
            version.end = self.pieces.len();
        }
        self.words.clear();
    }

    pub(super) fn pieces_of(&self, version: Version) -> &[Piece] {
        self.pieces
            .get(version.first..version.end)
            .unwrap_or_default()
    }
}
