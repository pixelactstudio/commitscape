use std::ops::Range;

use super::pieces::Piece;
use super::text::{common_prefix, common_suffix, first_newline, last_newline, Text};
use super::Version;

/// A place in a version: in which of its pieces, and how far in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Spot {
    pub piece: usize,
    pub within: usize,
}

/// A version to be read.
#[derive(Clone, Copy)]
pub(super) struct View<'a> {
    pub text: &'a Text,
    pub pieces: &'a [Piece],
    pub version: Version,
}

/// The lines from the first in which two versions differ to the last, and how many are above them.
pub(super) struct Stretch {
    pub above: u32,
    pub before: Range<Spot>,
    pub after: Range<Spot>,
}

impl<'a> View<'a> {
    pub fn piece(&self, i: usize) -> Option<Piece> {
        if (self.version.first..self.version.end).contains(&i) {
            self.pieces.get(i).copied()
        } else {
            None
        }
    }

    fn all(&self) -> &'a [Piece] {
        self.pieces
            .get(self.version.first..self.version.end)
            .unwrap_or_default()
    }

    fn last(&self) -> Option<Piece> {
        self.piece(self.version.end.checked_sub(1)?)
    }

    pub fn top(&self) -> Spot {
        Spot {
            piece: self.version.first,
            within: 0,
        }
    }

    pub fn bottom(&self) -> Spot {
        Spot {
            piece: self.version.end,
            within: 0,
        }
    }

    fn length(&self, i: usize) -> usize {
        self.piece(i).map_or(0, |p| p.len())
    }

    fn settled(&self, spot: Spot) -> Spot {
        if spot.within > 0 && spot.within == self.length(spot.piece) {
            Spot {
                piece: spot.piece + 1,
                within: 0,
            }
        } else {
            spot
        }
    }

    fn back(&self, mut spot: Spot, mut by: usize) -> Spot {
        while by > spot.within {
            if spot.piece <= self.version.first {
                return self.top();
            }
            by -= spot.within;
            spot = Spot {
                piece: spot.piece - 1,
                within: self.length(spot.piece - 1),
            };
        }
        spot.within -= by;
        spot
    }

    fn on(&self, mut spot: Spot, by: usize) -> Spot {
        spot.within += by;
        while let Some(p) = self.piece(spot.piece) {
            if spot.within < p.len() {
                break;
            }
            spot = Spot {
                piece: spot.piece + 1,
                within: spot.within - p.len(),
            };
        }
        spot
    }

    pub fn breaks_off(&self) -> bool {
        self.last()
            .is_some_and(|p| self.text.bytes.get(p.end() - 1) != Some(&b'\n'))
    }

    fn line_start(&self, spot: Spot) -> (Spot, usize) {
        let from = match spot.within {
            0 if spot != self.bottom() || !self.breaks_off() => return (spot, 0),
            0 => Spot {
                piece: spot.piece - 1,
                within: self.length(spot.piece - 1),
            },
            _ => spot,
        };
        let at = self.piece(from.piece).map_or(0, |p| p.at());
        let start = last_newline(self.text.get(at, at + from.within)).map_or(0, |i| i + 1);
        let start = Spot {
            piece: from.piece,
            within: start,
        };
        (self.settled(start), from.within - start.within)
    }

    /// Where the line that begins at a spot ends, and how long it is.
    pub fn line_end(&self, from: Spot) -> (Spot, usize) {
        let Some(p) = self.piece(from.piece) else {
            return (from, 0);
        };
        let rest = self.text.get(p.at() + from.within, p.end());
        let moved = first_newline(rest).map_or(rest.len(), |i| i + 1);
        let end = Spot {
            piece: from.piece,
            within: from.within + moved,
        };
        (self.settled(end), moved)
    }

    /// Where the line above the one that begins at a spot begins, and how long it is.
    pub fn line_above(&self, spot: Spot) -> (Spot, usize) {
        let (start, moved) = self.line_start(self.back(spot, 1));
        (start, moved + 1)
    }

    /// The bytes of a line, by where it begins and how long it is.
    pub fn bytes(&self, (start, len): (Spot, usize)) -> &'a [u8] {
        let at = self.piece(start.piece).map_or(0, |p| p.at()) + start.within;
        self.text.get(at, at + len)
    }

    fn starts_line(&self, spot: Spot) -> bool {
        match spot.within.checked_sub(1) {
            Some(i) => self
                .piece(spot.piece)
                .is_none_or(|p| self.text.bytes.get(p.at() + i) == Some(&b'\n')),
            None => spot != self.bottom() || !self.breaks_off(),
        }
    }

    fn line_of(&self, spot: Spot) -> u32 {
        self.piece(spot.piece).map_or(self.version.lines, |p| {
            if spot.within == 0 {
                p.line
            } else {
                p.line + self.text.lines_in(p.at(), p.at() + spot.within)
            }
        })
    }

    pub fn lines(&self, range: &Range<Spot>) -> u32 {
        self.line_of(range.end) - self.line_of(range.start)
    }

    pub fn spot_of(&self, line: u32) -> Spot {
        if line >= self.version.lines {
            return self.bottom();
        }
        let after = self.all().partition_point(|p| p.line <= line);
        let piece = self.version.first + after.max(1) - 1;
        let within = self.piece(piece).map_or(0, |p| {
            self.text.past_newlines(p.at(), line - p.line) - p.at()
        });
        Spot { piece, within }
    }

    pub fn write(&self, range: &Range<Spot>, out: &mut Vec<u8>) {
        for i in range.start.piece..=range.end.piece {
            let Some(p) = self.piece(i) else {
                return;
            };
            let from = if i == range.start.piece {
                range.start.within
            } else {
                0
            };
            let to = if i == range.end.piece {
                range.end.within
            } else {
                p.len()
            };
            out.extend_from_slice(self.text.get(p.at() + from, p.at() + to));
        }
    }

    fn first_difference(&self, after: &View<'_>) -> (Spot, Spot, usize) {
        let before = self;
        let alike = before
            .all()
            .iter()
            .zip(after.all())
            .take_while(|(p, q)| (p.at, p.len) == (q.at, q.len))
            .count();
        let start = |view: &View<'_>| Spot {
            piece: view.version.first + alike,
            within: 0,
        };
        let (mut a, mut b) = (start(before), start(after));
        let mut passed = before
            .piece(a.piece)
            .map_or(before.version.len, |p| p.start as usize);
        while let (Some(p), Some(q)) = (before.piece(a.piece), after.piece(b.piece)) {
            let most = (p.len() - a.within).min(q.len() - b.within);
            let (at, other) = (p.at() + a.within, q.at() + b.within);
            let same = if at == other {
                most
            } else {
                common_prefix(
                    self.text.get(at, at + most),
                    self.text.get(other, other + most),
                )
            };
            passed += same;
            a.within += same;
            b.within += same;
            a = before.settled(a);
            b = after.settled(b);
            if same < most {
                break;
            }
        }
        (a, b, passed)
    }

    fn common_end(&self, after: &View<'_>, most: usize) -> (Spot, Spot) {
        let before = self;
        let (mut x, mut y) = (before.bottom(), after.bottom());
        let mut tail = 0;
        for (p, q) in before.all().iter().rev().zip(after.all().iter().rev()) {
            if (p.at, p.len) != (q.at, q.len) || tail + p.len() > most {
                break;
            }
            tail += p.len();
            x.piece -= 1;
            y.piece -= 1;
        }
        while tail < most {
            let (i, j) = (before.back(x, 1).piece, after.back(y, 1).piece);
            let (Some(p), Some(q)) = (before.piece(i), after.piece(j)) else {
                break;
            };
            let (p_end, q_end) = (
                if x.within == 0 { p.len() } else { x.within },
                if y.within == 0 { q.len() } else { y.within },
            );
            let step = p_end.min(q_end).min(most - tail);
            let (at, other) = (p.at() + p_end, q.at() + q_end);
            let same = if at == other {
                step
            } else {
                common_suffix(
                    self.text.get(at - step, at),
                    self.text.get(other - step, other),
                )
            };
            tail += same;
            x = Spot {
                piece: i,
                within: p_end - same,
            };
            y = Spot {
                piece: j,
                within: q_end - same,
            };
            if same < step {
                break;
            }
        }
        (before.settled(x), after.settled(y))
    }

    /// The lines two versions differ in. None when they are the same.
    pub fn differing(&self, after: &View<'_>) -> Option<Stretch> {
        let before = self;
        let (a, b, passed) = before.first_difference(after);
        if passed == before.version.len && passed == after.version.len {
            return None;
        }
        let (a, moved) = before.line_start(a);
        let b = after.back(b, moved);
        let start = passed - moved;
        let most = (before.version.len - start).min(after.version.len - start);
        let (mut x, mut y) = before.common_end(after, most);
        if !before.starts_line(x) || !after.starts_line(y) {
            let (end, moved) = before.line_end(x);
            x = end;
            y = after.on(y, moved);
        }
        Some(Stretch {
            above: before.line_of(a),
            before: a..x,
            after: b..y,
        })
    }
}
