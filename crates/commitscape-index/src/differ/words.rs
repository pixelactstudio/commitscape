use std::ops::Range;

use super::text::{common_prefix, last_newline, next_line, Text};
use super::view::{Spot, View};

const SMALLEST_TABLE: usize = 1024;

/// The different lines of a text, each by a number: the same line, the same number. A line is looked at when it is first asked about.
#[derive(Default)]
pub(super) struct Words {
    table: Vec<u32>,
    words: Vec<Word>,
    slots: Vec<u32>,
}

struct Word {
    hash: u64,
    at: u32,
    len: u32,
    slot: u32,
}

impl Word {
    fn text<'t>(&self, text: &'t Text) -> &'t [u8] {
        text.get(self.at as usize, self.at as usize + self.len as usize)
    }
}

impl Words {
    pub fn clear(&mut self) {
        self.table.truncate(SMALLEST_TABLE);
        self.table.fill(0);
        self.words.clear();
        self.slots.clear();
    }

    /// One more than the largest number there is.
    pub fn count(&self) -> usize {
        self.words.len() + 1
    }

    pub fn held(&self) -> usize {
        self.words.len() * std::mem::size_of::<Word>() + (self.slots.len() + self.table.len()) * 4
    }

    pub fn line<'t>(&self, text: &'t Text, number: u32) -> &'t [u8] {
        let word = number.checked_sub(1);
        let word = word.and_then(|w| self.words.get(w as usize));
        word.map(|w| w.text(text)).unwrap_or_default()
    }

    fn number(
        &mut self,
        text: &Text,
        hash: u64,
        at: usize,
        end: usize,
        slot: usize,
    ) -> (u32, bool) {
        if self.words.len() * 2 >= self.table.len() {
            self.grow();
        }
        let line = text.get(at, end);
        let mask = self.table.len() - 1;
        let mut place = (hash >> 32) as usize & mask;
        while let Some(&found) = self.table.get(place).filter(|&&t| t != 0) {
            let same = |w: &Word| w.hash == hash && w.text(text) == line;
            if self.words.get(found as usize - 1).is_some_and(same) {
                return (found, true);
            }
            place = (place + 1) & mask;
        }
        self.words.push(Word {
            hash,
            at: at as u32,
            len: line.len() as u32,
            slot: slot as u32,
        });
        let number = self.words.len() as u32;
        if let Some(held) = self.table.get_mut(place) {
            *held = number;
        }
        (number, false)
    }

    fn grow(&mut self) {
        let size = (self.table.len() * 4).max(SMALLEST_TABLE);
        self.table.clear();
        self.table.resize(size, 0);
        for (number, w) in (1u32..).zip(&self.words) {
            let mut at = (w.hash >> 32) as usize & (size - 1);
            while self.table.get(at).is_some_and(|&t| t != 0) {
                at = (at + 1) & (size - 1);
            }
            if let Some(place) = self.table.get_mut(at) {
                *place = number;
            }
        }
    }

    /// Adds the numbers of a version's lines to `out`.
    pub fn read(&mut self, view: &View<'_>, range: &Range<Spot>, out: &mut Vec<u32>) {
        let text = view.text;
        for i in range.start.piece..=range.end.piece {
            let Some(p) = view.piece(i) else {
                break;
            };
            let lines = |within: usize| text.lines_in(p.at(), p.at() + within);
            let (within, above) = match i == range.start.piece && range.start.within > 0 {
                true => (range.start.within, lines(range.start.within)),
                false => (0, 0),
            };
            let (end, upto) = if i == range.end.piece {
                match range.end.within {
                    0 => return,
                    within => (within, lines(within)),
                }
            } else {
                match view.piece(i + 1) {
                    Some(next) => (p.len(), next.line - p.line),
                    None => (p.len(), lines(p.len())),
                }
            };
            let slots = (p.slot + above) as usize..(p.slot + upto) as usize;
            self.learn(text, p.at() + within..p.at() + end, slots.clone());
            out.extend_from_slice(self.slots.get(slots).unwrap_or_default());
        }
        if range.end == view.bottom() && range.start != range.end && view.breaks_off() {
            let (start, len) = view.line_above(view.bottom());
            let at = view.piece(start.piece).map_or(0, |p| p.at()) + start.within;
            let (end, hash) = next_line(text.get(0, at + len), at);
            out.push(self.number(text, hash, at, end, 0).0);
        }
    }

    fn learn(&mut self, text: &Text, bytes: Range<usize>, slots: Range<usize>) {
        if self.slots.len() < slots.end {
            self.slots.resize(slots.end, 0);
        }
        let mut slot = slots.start + known(&self.slots, slots.start, slots.len());
        if slot == slots.end {
            return;
        }
        let mut at = text.past_newlines(bytes.start, (slot - slots.start) as u32);
        let mut there: Option<(usize, usize)> = None;
        while slot < slots.end {
            if let Some((from, first)) = there.take() {
                let same = common_prefix(text.get(from, text.bytes.len()), text.get(at, bytes.end));
                let whole = last_newline(text.get(at, at + same)).map_or(0, |i| i + 1);
                let lines = match whole {
                    0 => 0,
                    whole => text.lines_in(at, at + whole) as usize,
                };
                let count = known(&self.slots, first, lines);
                if count > 0 {
                    self.slots.copy_within(first..first + count, slot);
                    slot += count;
                    at = if count == lines {
                        at + whole
                    } else {
                        text.past_newlines(at, count as u32)
                    };
                    continue;
                }
            }
            if let Some(held) = self.slots.get(slot).filter(|&&n| n != 0) {
                let word = self.words.get(*held as usize - 1);
                at += word.map_or(0, |w| w.len as usize);
                slot += 1;
                continue;
            }
            let (end, hash) = next_line(text.get(0, bytes.end), at);
            let (number, seen) = self.number(text, hash, at, end, slot);
            if let Some(held) = self.slots.get_mut(slot) {
                *held = number;
            }
            if seen {
                let word = self.words.get(number as usize - 1);
                there = word.map(|w| ((w.at + w.len) as usize, w.slot as usize + 1));
            }
            at = end;
            slot += 1;
        }
    }
}

fn known(slots: &[u32], from: usize, count: usize) -> usize {
    let held = slots.get(from..).unwrap_or_default();
    let held = held.get(..count).unwrap_or(held);
    let (blocks, _) = held.as_chunks::<32>();
    let full = |b: &&[u32; 32]| b.iter().fold(true, |all, &n| all & (n != 0));
    let whole = blocks.iter().take_while(full).count() * 32;
    whole + held.iter().skip(whole).take_while(|&&n| n != 0).count()
}

/// The lines around the stretch two versions differ in, the same in both, read as far as they are asked for.
pub(super) struct Around<'a> {
    pub words: &'a mut Words,
    view: View<'a>,
    start: Spot,
    end: Spot,
    above: Vec<u32>,
    below: Vec<u32>,
    fresh: Vec<u32>,
}

const MORE: usize = 24;

impl<'a> Around<'a> {
    pub fn of(words: &'a mut Words, view: View<'a>, stretch: &Range<Spot>) -> Around<'a> {
        Around {
            words,
            view,
            start: stretch.start,
            end: stretch.end,
            above: Vec::new(),
            below: Vec::new(),
            fresh: Vec::new(),
        }
    }

    /// The number of the `n`th line above the stretch, counted up from 0. None above the top.
    pub fn above(&mut self, n: usize) -> Option<u32> {
        while self.above.len() <= n && self.start != self.view.top() {
            let end = self.start;
            for _ in 0..MORE {
                if self.start == self.view.top() {
                    break;
                }
                self.start = self.view.line_above(self.start).0;
            }
            self.fresh.clear();
            self.words
                .read(&self.view, &(self.start..end), &mut self.fresh);
            self.above.extend(self.fresh.iter().rev());
        }
        self.above.get(n).copied()
    }

    /// The number of the `n`th line below the stretch, counted from 0. None below the bottom.
    pub fn below(&mut self, n: usize) -> Option<u32> {
        while self.below.len() <= n && self.end != self.view.bottom() {
            let start = self.end;
            for _ in 0..MORE {
                if self.end == self.view.bottom() {
                    break;
                }
                self.end = self.view.line_end(self.end).0;
            }
            self.words
                .read(&self.view, &(start..self.end), &mut self.below);
        }
        self.below.get(n).copied()
    }

    pub fn text(&self, number: u32) -> &'a [u8] {
        self.words.line(self.view.text, number)
    }
}
