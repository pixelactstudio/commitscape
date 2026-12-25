use std::ops::Range;

use super::changed::{alike, alike_at_ends, join};

const ENOUGH: u32 = 256;
const LONG_SNAKE: usize = 20;
const FAR: u32 = 4;

/// Myers' algorithm with the shortcuts imara-diff takes where two files differ a lot, so that the same lines come out.
#[derive(Default)]
pub(super) struct Myers {
    down: Vec<i32>,
    up: Vec<i32>,
    boxes: Vec<Part>,
}

struct Part {
    old: Range<usize>,
    new: Range<usize>,
    shortest: bool,
}

struct Split {
    old: i32,
    new: i32,
    above: bool,
    below: bool,
}

struct Search<'r> {
    row: &'r mut [i32],
    middle: i32,
    low: i32,
    high: i32,
}

impl<'r> Search<'r> {
    fn of(row: &'r mut [i32], middle: i32, start: i32) -> Search<'r> {
        Search {
            row,
            middle,
            low: start,
            high: start,
        }
    }

    fn at(&self, k: i32) -> i32 {
        self.row
            .get((k + self.middle) as usize)
            .copied()
            .unwrap_or(0)
    }

    fn set(&mut self, k: i32, x: i32) {
        if let Some(slot) = self.row.get_mut((k + self.middle) as usize) {
            *slot = x;
        }
    }

    fn widen(&mut self, old: i32, new: i32, beyond: i32) {
        if self.low > -new {
            self.low -= 1;
            self.set(self.low - 1, beyond);
        } else {
            self.low += 1;
        }
        if self.high < old {
            self.high += 1;
            self.set(self.high + 1, beyond);
        } else {
            self.high -= 1;
        }
    }

    fn holds(&self, k: i32) -> bool {
        (self.low..=self.high).contains(&k)
    }

    fn diagonals(&self) -> impl Iterator<Item = i32> {
        (self.low..=self.high).rev().step_by(2)
    }
}

fn to(lines: &[u32], end: i32) -> &[u32] {
    lines.get(..end as usize).unwrap_or_default()
}

fn on(lines: &[u32], start: i32) -> &[u32] {
    lines.get(start as usize..).unwrap_or_default()
}

fn longest(edits: usize) -> u32 {
    let bits = (usize::BITS - edits.leading_zeros()) / 2;
    (1u32 << bits).max(ENOUGH)
}

fn step_down(search: &mut Search<'_>, old: &[u32], new: &[u32]) -> bool {
    let (n, m) = (old.len() as i32, new.len() as i32);
    let mut snake = false;
    let mut k = search.high;
    while k >= search.low {
        let (left, right) = (search.at(k - 1), search.at(k + 1));
        let mut x = if left >= right { left + 1 } else { right };
        let y = x - k;
        if x < n && y < m {
            let same = alike(on(old, x), on(new, y));
            snake |= same > LONG_SNAKE;
            x += same as i32;
        }
        search.set(k, x);
        k -= 2;
    }
    snake
}

fn step_up(
    search: &mut Search<'_>,
    down: &Search<'_>,
    old: &[u32],
    new: &[u32],
) -> Result<bool, (i32, i32)> {
    let mut snake = false;
    let mut k = search.high;
    while k >= search.low {
        let (left, right) = (search.at(k - 1), search.at(k + 1));
        let mut x = if left < right { left } else { right - 1 };
        let mut y = x - k;
        if x > 0 && y > 0 {
            let same = alike_at_ends(to(old, x), to(new, y));
            snake |= same > LONG_SNAKE;
            x -= same as i32;
            y -= same as i32;
        }
        search.set(k, x);
        if down.holds(k) && x <= down.at(k) {
            return Err((x, y));
        }
        k -= 2;
    }
    Ok(snake)
}

fn far_down(search: &Search<'_>, cost: u32, old: &[u32], new: &[u32]) -> Option<(i32, i32)> {
    let (n, m) = (old.len() as i32, new.len() as i32);
    let mut best = (0, None);
    for k in search.diagonals() {
        let x = search.at(k);
        let y = x.wrapping_sub(k);
        let long = LONG_SNAKE as i32;
        if !(long..n).contains(&x) || !(long..m).contains(&y) {
            continue;
        }
        let score = (x + y) as u32 + k.unsigned_abs();
        if score > FAR * cost && score > best.0 {
            let alike = to(old, x).iter().zip(to(new, y));
            if alike.rev().take(LONG_SNAKE).all(|(a, b)| a == b) {
                best = (score, Some((x, y)));
            }
        }
    }
    best.1
}

fn far_up(search: &Search<'_>, cost: u32, old: &[u32], new: &[u32]) -> Option<(i32, i32)> {
    let (n, m) = (old.len() as i32, new.len() as i32);
    let mut best = (0, None);
    for k in search.diagonals() {
        let x = search.at(k);
        let y = x.wrapping_sub(k);
        let long = LONG_SNAKE as i32;
        if !(0..n - long).contains(&x) || !(0..m - long).contains(&y) {
            continue;
        }
        let score = (n - x + m - y) as u32 + k.unsigned_abs();
        if score > FAR * cost && score > best.0 {
            let alike = on(old, x).iter().zip(on(new, y));
            if alike.take(LONG_SNAKE).all(|(a, b)| a == b) {
                best = (score, Some((x, y)));
            }
        }
    }
    best.1
}

impl Myers {
    /// Says which lines of each side changed.
    pub fn run(
        &mut self,
        (old, new): (&[u32], &[u32]),
        (removed, added): (&mut Vec<Range<u32>>, &mut Vec<Range<u32>>),
    ) {
        let diagonals = old.len() + new.len() + 3;
        let most = longest(diagonals);
        let middle = new.len() as i32 + 1;
        for row in [&mut self.down, &mut self.up] {
            if row.len() < diagonals {
                row.resize(diagonals, 0);
            }
        }
        self.boxes.clear();
        self.boxes.push(Part {
            old: 0..old.len(),
            new: 0..new.len(),
            shortest: false,
        });
        while let Some(part) = self.boxes.pop() {
            let (a, b) = (
                old.get(part.old.clone()).unwrap_or_default(),
                new.get(part.new.clone()).unwrap_or_default(),
            );
            let top = alike(a, b);
            let (a, b) = (on(a, top as i32), on(b, top as i32));
            let bottom = alike_at_ends(a, b);
            let (a, b) = (
                to(a, (a.len() - bottom) as i32),
                to(b, (b.len() - bottom) as i32),
            );
            let (x, y) = (part.old.start + top, part.new.start + top);
            let range = |from: usize, lines: &[u32]| from as u32..(from + lines.len()) as u32;
            if a.is_empty() || b.is_empty() {
                if !a.is_empty() {
                    join(removed, range(x, a));
                } else if !b.is_empty() {
                    join(added, range(y, b));
                }
                continue;
            }
            let split = self.split(a, b, middle, most, part.shortest);
            let (p, q) = (x + split.old as usize, y + split.new as usize);
            self.boxes.push(Part {
                old: p..x + a.len(),
                new: q..y + b.len(),
                shortest: split.below,
            });
            self.boxes.push(Part {
                old: x..p,
                new: y..q,
                shortest: split.above,
            });
        }
    }

    fn split(&mut self, old: &[u32], new: &[u32], middle: i32, most: u32, shortest: bool) -> Split {
        let (n, m) = (old.len() as i32, new.len() as i32);
        let mut down = Search::of(&mut self.down, middle, 0);
        let mut up = Search::of(&mut self.up, middle, n - m);
        down.set(0, 0);
        up.set(n - m, n);
        let place = |(old, new): (i32, i32), above: bool, below: bool| Split {
            old,
            new,
            above,
            below,
        };
        let mut cost = 0;
        while cost <= most {
            down.widen(n, m, i32::MIN);
            let mut snake = step_down(&mut down, old, new);
            up.widen(n, m, i32::MAX);
            match step_up(&mut up, &down, old, new) {
                Err(met) => return place(met, true, true),
                Ok(long) => snake |= long,
            }
            if shortest {
                continue;
            }
            if snake && cost > ENOUGH {
                if let Some(found) = far_down(&down, cost, old, new) {
                    return place(found, true, false);
                }
                if let Some(found) = far_up(&up, cost, old, new) {
                    return place(found, false, true);
                }
            }
            cost += 1;
        }

        let (mut lowest, mut best_down) = (-1, (-1, 0));
        for k in down.diagonals() {
            let x = down.at(k).min(n);
            let (x, y) = if x - k > m { (m + k, m) } else { (x, x - k) };
            if x + y > lowest {
                (lowest, best_down) = (x + y, (x, y));
            }
        }
        let (mut highest, mut best_up) = (i32::MAX, (i32::MAX, 0));
        for k in up.diagonals() {
            let x = up.at(k).max(0);
            let (x, y) = if x - k < 0 { (k, 0) } else { (x, x - k) };
            if x + y < highest {
                (highest, best_up) = (x + y, (x, y));
            }
        }
        if i64::from(lowest) > i64::from(n) + i64::from(m) - i64::from(highest) {
            place(best_down, true, false)
        } else {
            place(best_up, false, true)
        }
    }
}
