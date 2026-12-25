use std::iter::Peekable;
use std::ops::Range;
use std::vec::IntoIter;

use super::words::Around;

const BLANK: u8 = u8::MAX;
const DEEPEST: u8 = 200;
const MOST_BLANKS: usize = 20;
const MOST_SLID: i64 = 100;

fn indent(line: &[u8]) -> u8 {
    let mut level = 0u8;
    for &c in line {
        match c {
            b' ' => level += 1,
            b'\t' => level += 8 - level % 8,
            b'\r' | b'\n' | 0x0c => {}
            _ => return level,
        }
        if level >= DEEPEST {
            return level;
        }
    }
    BLANK
}

#[derive(Clone, Copy)]
struct Score {
    indent: i32,
    penalty: i32,
}

impl Score {
    fn beats(self, best: Score) -> bool {
        let deeper = match best.indent.cmp(&self.indent) {
            std::cmp::Ordering::Less => 60,
            std::cmp::Ordering::Greater => -60,
            std::cmp::Ordering::Equal => 0,
        };
        deeper + self.penalty - best.penalty <= 0
    }
}

impl std::ops::Add for Score {
    type Output = Score;

    fn add(self, other: Score) -> Score {
        Score {
            indent: self.indent + other.indent,
            penalty: self.penalty + other.penalty,
        }
    }
}

type Ranges = Vec<Range<i64>>;

struct Slider<'s, 'a> {
    lines: &'s [u32],
    around: &'s mut Around<'a>,
    other: &'s [Range<i64>],
    top: i64,
    done: Ranges,
    own: Range<i64>,
    beside: Range<i64>,
}

/// Slides the changed lines of one side of a stretch `above` lines down, given those of the other side.
pub(super) fn slide(
    changed: &mut Ranges,
    lines: &[u32],
    other: &[Range<i64>],
    around: &mut Around<'_>,
    above: u32,
) {
    let top = -i64::from(above);
    let mut slider = Slider {
        lines,
        around,
        other,
        top,
        done: Vec::with_capacity(changed.len()),
        own: top..top,
        beside: top..top,
    };
    let mut left = std::mem::take(changed).into_iter().peekable();
    while let Some(own) = left.next() {
        slider.go_to(own);
        slider.settle(&mut left);
        slider.done.push(slider.own.clone());
    }
    *changed = slider.done;
}

impl Slider<'_, '_> {
    fn line(&mut self, at: i64) -> Option<u32> {
        match usize::try_from(at) {
            Ok(at) if at < self.lines.len() => self.lines.get(at).copied(),
            Ok(at) => self.around.below(at - self.lines.len()),
            Err(_) => self.around.above(usize::try_from(-1 - at).ok()?),
        }
    }

    fn starting(&self, at: i64) -> Range<i64> {
        let n = self.other.partition_point(|r| r.start < at);
        let found = self.other.get(n).filter(|r| r.start == at);
        found.cloned().unwrap_or(at..at)
    }

    fn ending(&self, at: i64) -> Range<i64> {
        let n = self.other.partition_point(|r| r.end < at);
        let found = self.other.get(n).filter(|r| r.end == at);
        found.cloned().unwrap_or(at..at)
    }

    fn go_to(&mut self, own: Range<i64>) {
        let mut left = own.start - self.done.last().map_or(self.top, |d| d.end);
        self.own = own;
        loop {
            let at = self.beside.end;
            let next = self.other.partition_point(|r| r.start < at);
            match self.other.get(next).filter(|r| r.start - at <= left) {
                Some(next) => {
                    left -= next.start - at;
                    self.beside = next.clone();
                }
                None => {
                    self.beside = at + left..at + left;
                    return;
                }
            }
            if left == 0 {
                return;
            }
        }
    }

    fn settle(&mut self, left: &mut Peekable<IntoIter<Range<i64>>>) {
        let mut earliest;
        let mut replaces;
        loop {
            while self.up() {}
            earliest = self.own.end;
            replaces = !self.beside.is_empty();
            let size = self.own.end - self.own.start;
            while self.down(left) {
                replaces |= !self.beside.is_empty();
            }
            if size == self.own.end - self.own.start {
                break;
            }
        }
        if self.own.end == earliest {
            return;
        }
        if replaces {
            while self.beside.is_empty() {
                if !self.up() {
                    break;
                }
            }
        } else {
            let best = self.best(earliest);
            while self.own.end > best {
                if !self.up() {
                    break;
                }
            }
        }
    }

    fn down(&mut self, left: &mut Peekable<IntoIter<Range<i64>>>) -> bool {
        let Range { start, end } = self.own.clone();
        let Some(next) = self.line(end) else {
            return false;
        };
        if self.line(start) != Some(next) {
            return false;
        }
        let joined = left.next_if(|r| r.start == end + 1);
        self.own = start + 1..joined.map_or(end + 1, |r| r.end);
        self.beside = self.starting(self.beside.end + 1);
        true
    }

    fn up(&mut self) -> bool {
        let Range { start, end } = self.own.clone();
        if start == self.top || self.line(start - 1) != self.line(end - 1) {
            return false;
        }
        let joined = self.done.pop_if(|d| d.end == start - 1);
        self.own = joined.map_or(start - 1, |d| d.start)..end - 1;
        self.beside = self.ending(self.beside.start - 1);
        true
    }

    fn best(&mut self, earliest: i64) -> i64 {
        let Range { start, end } = self.own.clone();
        let mut at = earliest.max(start - 1).max(end - MOST_SLID);
        let size = end - start;
        let mut best = self.score(at - size) + self.score(at);
        for to in at + 1..=end {
            let score = self.score(to - size) + self.score(to);
            if score.beats(best) {
                best = score;
                at = to;
            }
        }
        at
    }

    fn depth(&mut self, at: i64) -> Option<u8> {
        let line = self.line(at)?;
        Some(indent(self.around.text(line)))
    }

    fn beyond(&mut self, mut at: i64, step: i64) -> Option<(usize, u8)> {
        for blanks in 0..MOST_BLANKS {
            match self.depth(at)? {
                BLANK => at += step,
                level => return Some((blanks, level)),
            }
        }
        self.line(at).map(|_| (MOST_BLANKS, 0))
    }

    fn score(&mut self, at: i64) -> Score {
        let none = ((at - self.top) as usize, BLANK);
        let (blanks_above, above) = self.beyond(at - 1, -1).unwrap_or(none);
        let here = self.depth(at);
        let (blanks_below, below) = match here {
            None => (0, BLANK),
            Some(_) => self.beyond(at + 1, 1).unwrap_or(none),
        };
        scored(
            here.unwrap_or(BLANK),
            (above, i32::from(blanks_above as u8)),
            (below, i32::from(blanks_below as u8)),
        )
    }
}

fn scored(here: u8, (above, blanks_above): (u8, i32), (below, blanks_below): (u8, i32)) -> Score {
    let mut penalty = 0;
    if above == BLANK && blanks_above == 0 {
        penalty += 1;
    }
    if below == BLANK && blanks_below == 0 {
        penalty += 21;
    }
    let blank_here = if here == BLANK { blanks_below + 1 } else { 0 };
    let blanks = blank_here + blanks_above;
    penalty += -30 * blanks + blank_here * 6;
    let level = if here == BLANK { below } else { here };
    if level != BLANK && above != BLANK {
        let apart = blanks != 0;
        penalty += match level.cmp(&above) {
            std::cmp::Ordering::Equal => 0,
            std::cmp::Ordering::Less if apart => 17,
            std::cmp::Ordering::Less if below <= level => 23,
            std::cmp::Ordering::Less => 24,
            std::cmp::Ordering::Greater if apart => 10,
            std::cmp::Ordering::Greater => -4,
        };
    }
    Score {
        indent: if level == BLANK { -1 } else { i32::from(level) },
        penalty,
    }
}
