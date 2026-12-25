use std::ops::Range;

use super::myers::Myers;

const WINDOW: usize = 100;
const MOST_OFTEN: u32 = 1024;
const NEAR: usize = 8;
const FEW: usize = 8;

/// How many lines two slices have in common at their starts.
pub(super) fn alike(a: &[u32], b: &[u32]) -> usize {
    if a.first() != b.first() {
        return 0;
    }
    let (x, _) = a.as_chunks::<16>();
    let (y, _) = b.as_chunks::<16>();
    let whole = x.iter().zip(y).take_while(|(x, y)| x == y).count() * 16;
    let (a, b) = (a.iter().skip(whole), b.iter().skip(whole));
    whole + a.zip(b).take_while(|(x, y)| x == y).count()
}

/// How many lines two slices have in common at their ends.
pub(super) fn alike_at_ends(a: &[u32], b: &[u32]) -> usize {
    if a.last() != b.last() {
        return 0;
    }
    let (_, x) = a.as_rchunks::<16>();
    let (_, y) = b.as_rchunks::<16>();
    let whole = x.iter().rev().zip(y.iter().rev());
    let whole = whole.take_while(|(x, y)| x == y).count() * 16;
    let (a, b) = (a.iter().rev().skip(whole), b.iter().rev().skip(whole));
    whole + a.zip(b).take_while(|(x, y)| x == y).count()
}

fn rest(lines: &[u32], at: usize) -> &[u32] {
    lines.get(at..).unwrap_or_default()
}

fn within(lines: &[u32], range: Range<usize>) -> &[u32] {
    lines.get(range).unwrap_or_default()
}

/// Adds a range after others, in one with the last when they touch.
pub(super) fn join<T: Copy + PartialOrd>(ranges: &mut Vec<Range<T>>, next: Range<T>) {
    match ranges.last_mut() {
        Some(last) if next.start <= last.end => last.end = next.end,
        _ => ranges.push(next),
    }
}

struct Area {
    old: Range<usize>,
    new: Range<usize>,
}

/// One of the two versions, by the lines that differ.
#[derive(Default)]
pub(super) struct Side {
    pub lines: Vec<u32>,
    pub changed: Vec<Range<i64>>,
    pruned: Vec<Range<u32>>,
    left: Vec<u32>,
    kept: Vec<u32>,
    runs: Vec<(u32, u32)>,
    cut: Vec<Range<u32>>,
}

#[derive(Default)]
struct Tally {
    marks: Vec<u64>,
    times: Vec<[u32; 2]>,
    lines: Vec<u32>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Seen {
    Never,
    Some,
    Often,
}

/// What it takes to tell which lines of two sides changed.
#[derive(Default)]
pub(super) struct Changes {
    pub old: Side,
    pub new: Side,
    areas: Vec<Area>,
    seats: Vec<u32>,
    tally: Tally,
    seen: Vec<Seen>,
    myers: Myers,
}

fn often_from(lines: usize) -> u32 {
    let bits = (usize::BITS - lines.leading_zeros()) / 2;
    (1u32 << bits).min(MOST_OFTEN)
}

fn seen(times: u32, often: u32) -> Seen {
    if times == 0 {
        Seen::Never
    } else if times >= often {
        Seen::Often
    } else {
        Seen::Some
    }
}

impl Tally {
    fn room(&mut self, count: usize) {
        if self.times.len() < count {
            self.times.resize(count, [0; 2]);
            self.marks.resize(count / 64 + 1, 0);
        }
    }

    fn marked(&self, line: u32) -> bool {
        let held = self.marks.get(line as usize / 64);
        held.is_some_and(|held| held >> (line % 64) & 1 != 0)
    }

    fn mark(&mut self, line: u32) {
        if let Some(held) = self.marks.get_mut(line as usize / 64) {
            let bit = 1 << (line % 64);
            if *held & bit == 0 {
                *held |= bit;
                self.lines.push(line);
            }
        }
    }

    fn add(&mut self, line: u32, [old, new]: [u32; 2]) {
        if let Some(times) = self.times.get_mut(line as usize) {
            *times = [times[0] + old, times[1] + new];
        }
    }

    fn clear(&mut self) {
        for line in self.lines.drain(..) {
            if let Some(held) = self.marks.get_mut(line as usize / 64) {
                *held = 0;
            }
            if let Some(times) = self.times.get_mut(line as usize) {
                *times = [0; 2];
            }
        }
    }
}

fn meet(a: &[u32], b: &[u32], seats: &mut Vec<u32>, count: usize) -> (usize, usize) {
    let go_on = |p: usize, q: usize| match (rest(a, p), rest(b, q)) {
        ([x, x2, ..], [y, y2, ..]) => x == y && x2 == y2,
        ([x], [y]) => x == y,
        _ => false,
    };
    for passed in 1..=NEAR.min(a.len() + b.len()) {
        for p in passed.saturating_sub(b.len())..=passed.min(a.len()) {
            if go_on(p, passed - p) {
                return (p, passed - p);
            }
        }
    }
    if a.len() + b.len() <= NEAR || a.is_empty() || b.is_empty() {
        return (a.len(), b.len());
    }
    if seats.len() < count {
        seats.resize(count, 0);
    }
    let mut window = 8 * NEAR;
    loop {
        let left = a.get(..window).unwrap_or(a);
        for (p, &line) in left.iter().enumerate().rev() {
            if let Some(seat) = seats.get_mut(line as usize) {
                *seat = p as u32 + 1;
            }
        }
        let mut best: Option<(usize, usize)> = None;
        for (q, &line) in b.iter().take(window).enumerate() {
            if best.is_some_and(|b| q >= b.0 + b.1) {
                break;
            }
            let seat = seats.get(line as usize).copied().unwrap_or(0);
            let Some(p) = seat.checked_sub(1) else {
                continue;
            };
            let p = p as usize;
            if best.is_none_or(|b| p + q < b.0 + b.1) && go_on(p, q) {
                best = Some((p, q));
            }
        }
        for &line in left {
            if let Some(seat) = seats.get_mut(line as usize) {
                *seat = 0;
            }
        }
        if let Some(best) = best {
            return best;
        }
        if window >= a.len().max(b.len()) {
            return (a.len(), b.len());
        }
        window *= 8;
    }
}

fn between<'l>(areas: &'l [Area], old: &'l [u32]) -> impl Iterator<Item = &'l [u32]> {
    areas
        .iter()
        .zip(areas.iter().skip(1))
        .map(|(above, below)| within(old, above.old.end..below.old.start))
}

fn count_in<'l>(runs: impl Iterator<Item = &'l [u32]>, line: u32) -> u32 {
    runs.map(|run| run.iter().map(|&l| u32::from(l == line)).sum::<u32>())
        .sum()
}

impl Changes {
    /// Works out which lines changed, as imara-diff does: lines the other side does not have and common ones between many such are left out first, and Myers' algorithm told the rest. `count` is one more than the largest number of a line.
    pub fn find(&mut self, count: usize) {
        for side in [&mut self.old, &mut self.new] {
            side.changed.clear();
            side.pruned.clear();
            side.cut.clear();
        }
        if self.old.lines.is_empty() || self.new.lines.is_empty() {
            for side in [&mut self.old, &mut self.new] {
                if !side.lines.is_empty() {
                    side.changed.push(0..side.lines.len() as i64);
                }
            }
            return;
        }
        self.lay_beside(count);
        self.count(count);
        if !self.prune() {
            self.old.keep();
            self.new.keep();
            self.myers.run(
                (&self.old.kept, &self.new.kept),
                (&mut self.old.cut, &mut self.new.cut),
            );
        }
        self.tally.clear();
        self.old.settle();
        self.new.settle();
    }

    fn lay_beside(&mut self, count: usize) {
        let (a, b) = (self.old.lines.as_slice(), self.new.lines.as_slice());
        self.areas.clear();
        let (mut i, mut j) = (0, 0);
        loop {
            let same = alike(rest(a, i), rest(b, j));
            i += same;
            j += same;
            if i == a.len() && j == b.len() {
                return;
            }
            let (p, q) = meet(rest(a, i), rest(b, j), &mut self.seats, count);
            self.areas.push(Area {
                old: i..i + p,
                new: j..j + q,
            });
            i += p;
            j += q;
        }
    }

    fn count(&mut self, count: usize) {
        let tally = &mut self.tally;
        tally.room(count);
        for area in &self.areas {
            for &line in within(&self.old.lines, area.old.clone()) {
                tally.mark(line);
                tally.add(line, [1, 0]);
            }
            for &line in within(&self.new.lines, area.new.clone()) {
                tally.mark(line);
                tally.add(line, [0, 1]);
            }
        }
        let runs = || between(&self.areas, &self.old.lines);
        for run in runs() {
            for line in run.first().into_iter().chain(run.last()) {
                tally.mark(*line);
            }
        }
        if tally.lines.len() <= FEW {
            for n in 0..tally.lines.len() {
                if let Some(&line) = tally.lines.get(n) {
                    let times = count_in(runs(), line);
                    tally.add(line, [times; 2]);
                }
            }
            return;
        }
        for run in runs() {
            for &line in run {
                if tally.marked(line) {
                    tally.add(line, [1; 2]);
                }
            }
        }
    }

    fn times(&mut self, old: bool, line: u32) -> u32 {
        if !self.tally.marked(line) {
            let times = count_in(between(&self.areas, &self.old.lines), line);
            self.tally.mark(line);
            self.tally.add(line, [times; 2]);
        }
        let [in_old, in_new] = self
            .tally
            .times
            .get(line as usize)
            .copied()
            .unwrap_or_default();
        if old {
            in_new
        } else {
            in_old
        }
    }

    fn side(&self, old: bool) -> &Side {
        if old {
            &self.old
        } else {
            &self.new
        }
    }

    fn seen_at(&mut self, old: bool, at: usize, often: u32) -> Seen {
        let line = self.side(old).lines.get(at).copied().unwrap_or(0);
        seen(self.times(old, line), often)
    }

    fn prune(&mut self) -> bool {
        let often = [self.old.lines.len(), self.new.lines.len()].map(often_from);
        let mut even = true;
        let mut first = 0;
        while let Some(area) = self.areas.get(first) {
            let (mut old, mut new) = (area.old.clone(), area.new.clone());
            first += 1;
            while let Some(next) = self.areas.get(first) {
                let (next_old, next_new) = (next.old.clone(), next.new.clone());
                let run = old.end..next_old.start;
                if !self.all_often(true, run, often[0])
                    && !self.all_often(false, new.end..next_new.start, often[1])
                {
                    break;
                }
                old.end = next_old.end;
                new.end = next_new.end;
                first += 1;
            }
            self.prune_in(true, old, often[0]);
            self.prune_in(false, new, often[1]);
            even &= self.old.left == self.new.left;
        }
        even
    }

    fn all_often(&mut self, old: bool, mut lines: Range<usize>, often: u32) -> bool {
        lines.all(|at| self.seen_at(old, at, often) == Seen::Often)
    }

    fn prune_in(&mut self, old: bool, lines: Range<usize>, often: u32) {
        self.seen.clear();
        let (mut never_any, mut often_any) = (false, false);
        for at in lines.clone() {
            let seen = self.seen_at(old, at, often);
            never_any |= seen == Seen::Never;
            often_any |= seen == Seen::Often;
            self.seen.push(seen);
        }
        let count = self.side(old).lines.len();
        let (mut top, mut below) = (lines.start, 0);
        if never_any && often_any {
            while top > 0 && self.seen_at(old, top - 1, often) == Seen::Often {
                top -= 1;
            }
            let end = (lines.end + WINDOW).min(count);
            while lines.end + below < end
                && self.seen_at(old, lines.end + below, often) == Seen::Often
            {
                below += 1;
            }
        }
        let mut above = Above::of(top..lines.start);
        let side = if old { &mut self.old } else { &mut self.new };
        side.left.clear();
        for (n, &seen) in self.seen.iter().enumerate() {
            let at = lines.start + n;
            let gone = match seen {
                Seen::Never => true,
                Seen::Some => false,
                Seen::Often => {
                    let rest = self.seen.get(n..).unwrap_or_default();
                    never_any && above.drowns(at, rest, below)
                }
            };
            above.pass(at, seen);
            if gone {
                join(&mut side.pruned, at as u32..at as u32 + 1);
            } else {
                side.left.extend(side.lines.get(at));
            }
        }
    }
}

struct Above {
    all: [usize; 2],
    late: [usize; 2],
}

impl Above {
    fn of(often: Range<usize>) -> Above {
        let late = often.end.saturating_sub(often.start.max(WINDOW));
        Above {
            all: [0, often.len()],
            late: [0, late],
        }
    }

    fn pass(&mut self, at: usize, seen: Seen) {
        let kind = match seen {
            Seen::Never => 0,
            Seen::Often => 1,
            Seen::Some => {
                *self = Above::of(0..0);
                return;
            }
        };
        let step = |counts: &mut [usize; 2]| {
            if let Some(count) = counts.get_mut(kind) {
                *count += 1;
            }
        };
        step(&mut self.all);
        if at >= WINDOW {
            step(&mut self.late);
        }
    }

    fn drowns(&self, at: usize, rest: &[Seen], below: usize) -> bool {
        let [never_above, often_above] = if at > WINDOW { self.late } else { self.all };
        if never_above == 0 {
            return false;
        }
        let (mut never, mut often) = (0, 0);
        let near = rest.get(..WINDOW).unwrap_or(rest);
        for seen in near {
            match seen {
                Seen::Never => never += 1,
                Seen::Often => often += 1,
                Seen::Some => break,
            }
        }
        if never == 0 {
            return false;
        }
        if never + often == near.len() {
            often += below.min(WINDOW - near.len());
        }
        never_above + never > 3 * (often_above + often)
    }
}

impl Side {
    /// Whether some lines that changed could as well be those next to them. `above` and `below` are the lines around the side's.
    pub fn may_slide<'t>(
        &self,
        above: Option<&[u8]>,
        below: Option<&[u8]>,
        text: &dyn Fn(u32) -> &'t [u8],
    ) -> bool {
        let line = |at: i64| self.lines.get(usize::try_from(at).ok()?).copied();
        self.changed.iter().any(|r| {
            let (first, last) = (line(r.start), line(r.end - 1));
            let before = match line(r.start - 1) {
                Some(line) => last == Some(line),
                None => above.is_some_and(|above| last.is_some_and(|last| text(last) == above)),
            };
            before
                || match line(r.end) {
                    Some(line) => first == Some(line),
                    None => below.is_some_and(|b| first.is_some_and(|first| text(first) == b)),
                }
        })
    }

    fn keep(&mut self) {
        self.kept.clear();
        self.runs.clear();
        let end = self.lines.len() as u32;
        let mut at = 0;
        for gone in self.pruned.iter().cloned().chain(std::iter::once(end..end)) {
            if gone.start > at {
                self.runs.push((self.kept.len() as u32, at));
                let run = at as usize..gone.start as usize;
                self.kept.extend_from_slice(within(&self.lines, run));
            }
            at = gone.end;
        }
    }

    fn settle(&mut self) {
        let mut pruned = self.pruned.iter().cloned().peekable();
        let wide = |r: Range<u32>| i64::from(r.start)..i64::from(r.end);
        let mut run = 0;
        for cut in &self.cut {
            let mut at = cut.start;
            while at < cut.end {
                while self.runs.get(run + 1).is_some_and(|r| r.0 <= at) {
                    run += 1;
                }
                let Some(&(kept, line)) = self.runs.get(run) else {
                    break;
                };
                let next = self.runs.get(run + 1);
                let to = next.map_or(cut.end, |r| r.0.min(cut.end));
                let lines = line + (at - kept)..line + (to - kept);
                while let Some(gone) = pruned.next_if(|p| p.start < lines.start) {
                    join(&mut self.changed, wide(gone));
                }
                join(&mut self.changed, wide(lines));
                at = to;
            }
        }
        for gone in pruned {
            join(&mut self.changed, wide(gone));
        }
    }
}
