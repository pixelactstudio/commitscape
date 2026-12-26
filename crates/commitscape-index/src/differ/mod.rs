use std::ops::Range;

use imara_diff::{Algorithm, Diff, InternedInput};

use self::changed::Changes;
use self::pieces::{Part, Piece};
use self::slide::slide;
use self::text::{holds_nul, Text};
use self::view::{Stretch, View};
use self::words::{Around, Words};
use crate::hunks::How;

mod changed;
mod myers;
mod pieces;
mod slide;
#[cfg(test)]
pub(crate) mod tests;
mod text;
mod view;
mod words;

pub(crate) use self::pieces::made_len;

const SNIFFED: usize = 8000;

/// One place two versions of a file differ in, in lines: how many are the same since the place before it, how many are gone and how many are new.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Hunk {
    pub same: u32,
    pub removed: u32,
    pub added: u32,
}

/// A version of a file a `Differ` holds, the empty one by default.
#[derive(Debug, Clone, Copy, Default)]
pub struct Version {
    first: usize,
    end: usize,
    len: usize,
    lines: u32,
}

/// Holds versions of files as pieces of one text, so a version git stored as a delta costs its few changes and not its length, and compares them line by line. A piece holds whole lines, only the last one of a version may break off without a newline, and of two pieces in a row one is long.
#[derive(Default)]
pub struct Differ {
    text: Text,
    pieces: Vec<Piece>,
    parts: Vec<Part>,
    places: Vec<u32>,
    whole: Vec<u8>,
    words: Words,
    changes: Changes,
    hunks: Vec<Hunk>,
}

impl Differ {
    /// Forgets every version.
    pub fn clear(&mut self) {
        self.text.clear();
        self.pieces.clear();
        self.words.clear();
    }

    /// Forgets every version, and gives back the room they took when that was much.
    pub fn clear_to(&mut self, most: usize) {
        if self.text.bytes.capacity() > most {
            *self = Differ::default();
        } else {
            self.clear();
        }
    }

    /// How many bytes it holds, so its owner can stop before it holds too much.
    pub fn held(&self) -> usize {
        self.text.bytes.len() + self.pieces.len() * std::mem::size_of::<Piece>() + self.words.held()
    }

    fn view(&self, version: Version) -> View<'_> {
        View {
            text: &self.text,
            pieces: &self.pieces,
            version,
        }
    }

    /// Writes a version out whole.
    pub fn write(&self, version: Version, out: &mut Vec<u8>) {
        out.reserve(version.len);
        for p in self.pieces_of(version) {
            out.extend_from_slice(self.text.get(p.at(), p.end()));
        }
    }

    /// How many lines a version has, the last one counted without its newline too.
    pub fn lines(&self, version: Version) -> u32 {
        version.lines
    }

    /// Whether git calls a version binary: a NUL near its start.
    pub fn is_binary(&self, version: Version) -> bool {
        if !self.text.nul {
            return false;
        }
        let mut left = SNIFFED;
        for p in self.pieces_of(version) {
            let near = p.len().min(left);
            if holds_nul(self.text.get(p.at(), p.at() + near)) {
                return true;
            }
            left -= near;
        }
        false
    }

    /// Where `after` differs from `before`, line by line: git's Myers diff, with each hunk that could sit in several places put where git puts it by indentation.
    pub fn compare(&mut self, before: Version, after: Version, how: How) -> &[Hunk] {
        self.hunks.clear();
        let stretch = self.view(before).differing(&self.view(after));
        if let Some(stretch) = stretch {
            self.lay(before, after, &stretch);
        }
        if how == How::Squeezed && self.hunks.iter().any(|h| h.removed > 0 && h.added > 0) {
            self.squeeze(before, after);
        }
        &self.hunks
    }

    fn lay(&mut self, before: Version, after: Version, stretch: &Stretch) {
        let Differ {
            text,
            pieces,
            words,
            changes,
            hunks,
            ..
        } = self;
        let (text, pieces) = (&*text, pieces.as_slice());
        let view = |version| View {
            text,
            pieces,
            version,
        };
        let (before, after) = (view(before), view(after));
        let above = (stretch.above > 0).then(|| after.bytes(after.line_above(stretch.after.start)));
        for (old, view, range) in [
            (true, &before, &stretch.before),
            (false, &after, &stretch.after),
        ] {
            let other = if old { &stretch.after } else { &stretch.before };
            if other.start != other.end {
                continue;
            }
            let last = view.bytes(view.line_above(range.end));
            if above != Some(last) {
                let lines = view.lines(range);
                hunks.push(Hunk {
                    same: stretch.above,
                    removed: if old { lines } else { 0 },
                    added: if old { 0 } else { lines },
                });
                return;
            }
        }

        changes.old.lines.clear();
        changes.new.lines.clear();
        words.read(&before, &stretch.before, &mut changes.old.lines);
        words.read(&after, &stretch.after, &mut changes.new.lines);
        changes.find(words.count());

        let (old, new) = (&mut changes.old, &mut changes.new);
        let below = after.line_end(stretch.after.end);
        let below = (below.1 > 0).then(|| after.bytes((stretch.after.end, below.1)));
        let line = |number: u32| words.line(text, number);
        let slides = [
            old.may_slide(above, below, &line),
            new.may_slide(above, below, &line),
        ];
        if slides.contains(&true) {
            let mut around = Around::of(words, after, &stretch.after);
            if slides[1] {
                slide(
                    &mut new.changed,
                    &new.lines,
                    &old.changed,
                    &mut around,
                    stretch.above,
                );
            }
            if slides[0] {
                slide(
                    &mut old.changed,
                    &old.lines,
                    &new.changed,
                    &mut around,
                    stretch.above,
                );
            }
        }
        lay_out(&old.changed, &new.changed, stretch.above, hunks);
    }

    fn squeeze(&mut self, before: Version, after: Version) {
        let hunks = std::mem::take(&mut self.hunks);
        let (old, new) = (self.view(before), self.view(after));
        let (mut a, mut b, mut same) = (0, 0, 0);
        let mut out = Vec::with_capacity(hunks.len());
        for h in hunks {
            let (from, to) = (a + h.same, b + h.same);
            a = from + h.removed;
            b = to + h.added;
            same += h.same;
            if h.removed == 0 || h.added == 0 {
                out.push(Hunk { same, ..h });
                same = 0;
                continue;
            }
            let mut input: InternedInput<Vec<u8>> = InternedInput::default();
            input.update_before(squeezed(&old, from..a).into_iter());
            input.update_after(squeezed(&new, to..b).into_iter());
            let mut end = 0;
            for inner in Diff::compute(Algorithm::Myers, &input).hunks() {
                out.push(Hunk {
                    same: same + inner.before.start - end,
                    removed: inner.before.end - inner.before.start,
                    added: inner.after.end - inner.after.start,
                });
                same = 0;
                end = inner.before.end;
            }
            same += h.removed - end;
        }
        self.hunks = out;
    }
}

fn squeezed(view: &View<'_>, lines: Range<u32>) -> Vec<Vec<u8>> {
    let mut text = Vec::new();
    view.write(
        &(view.spot_of(lines.start)..view.spot_of(lines.end)),
        &mut text,
    );
    text.split_inclusive(|&b| b == b'\n')
        .map(|line| {
            let kept = line.iter().filter(|b| !b.is_ascii_whitespace());
            kept.copied().collect()
        })
        .collect()
}

fn lay_out(gone: &[Range<i64>], new: &[Range<i64>], above: u32, hunks: &mut Vec<Hunk>) {
    let (mut gone, mut new) = (gone.iter().peekable(), new.iter().peekable());
    let top = -i64::from(above);
    let (mut a, mut b) = (top, top);
    loop {
        let next = (
            gone.peek().map(|r| r.start - a),
            new.peek().map(|r| r.start - b),
        );
        let same = match next {
            (Some(x), Some(y)) => x.min(y),
            (Some(x), None) | (None, Some(x)) => x,
            (None, None) => return,
        };
        a += same;
        b += same;
        let removed = gone
            .next_if(|r| r.start == a)
            .map_or(0, |r| r.end - r.start);
        let added = new.next_if(|r| r.start == b).map_or(0, |r| r.end - r.start);
        a += removed;
        b += added;
        hunks.push(Hunk {
            same: same as u32,
            removed: removed as u32,
            added: added as u32,
        });
    }
}
