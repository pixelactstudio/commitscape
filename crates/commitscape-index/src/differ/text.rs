const BLOCK: usize = 64;
const SEED: u64 = 0x9e37_79b9_7f4a_7c15;
const MIX: u64 = 0xd6e8_feb8_6659_fd93;
const ONES: u64 = 0x0101_0101_0101_0101;
const LOWS: u64 = 0x7f7f_7f7f_7f7f_7f7f;
const HIGHS: u64 = 0x8080_8080_8080_8080;
const NEWLINES: u64 = 0x0a0a_0a0a_0a0a_0a0a;
const STEPS: [usize; 3] = [2048, 256, 32];

pub(super) fn word_at(text: &[u8], at: usize) -> Option<u64> {
    let bytes: [u8; 8] = text.get(at..at + 8)?.try_into().ok()?;
    Some(u64::from_le_bytes(bytes))
}

fn newline_in(word: u64) -> u64 {
    let x = word ^ NEWLINES;
    x.wrapping_sub(ONES) & !x & HIGHS
}

fn newlines_in(word: u64) -> u32 {
    let x = word ^ NEWLINES;
    let flags = !(((x & LOWS) + LOWS) | x | LOWS);
    ((flags >> 7).wrapping_mul(ONES) >> 56) as u32
}

fn mixed(hash: u64, word: u64) -> u64 {
    let wide = u128::from(hash ^ word) * u128::from(MIX);
    (wide as u64) ^ ((wide >> 64) as u64)
}

/// Where the line that begins at `start` ends, its newline included, and its hash.
pub(super) fn next_line(text: &[u8], start: usize) -> (usize, u64) {
    let mut hash = SEED;
    let mut at = start;
    while let Some(word) = word_at(text, at) {
        let found = newline_in(word);
        if found != 0 {
            let bytes = found.trailing_zeros() / 8 + 1;
            return (
                at + bytes as usize,
                mixed(hash, word & (u64::MAX >> (64 - 8 * bytes))),
            );
        }
        hash = mixed(hash, word);
        at += 8;
    }
    let mut last = 0u64;
    for (i, &b) in text.get(at..).unwrap_or_default().iter().enumerate() {
        last |= u64::from(b) << (8 * i);
        at += 1;
        if b == b'\n' {
            break;
        }
    }
    (at, mixed(hash, last))
}

pub(super) fn last_newline(text: &[u8]) -> Option<usize> {
    let mut end = text.len();
    while let Some(word) = end.checked_sub(8).and_then(|at| word_at(text, at)) {
        if newline_in(word) != 0 {
            break;
        }
        end -= 8;
    }
    text.get(..end)?.iter().rposition(|&b| b == b'\n')
}

pub(super) fn first_newline(text: &[u8]) -> Option<usize> {
    let mut at = 0;
    while let Some(word) = word_at(text, at) {
        let found = newline_in(word);
        if found != 0 {
            return Some(at + (found.trailing_zeros() / 8) as usize);
        }
        at += 8;
    }
    text.get(at..)?
        .iter()
        .position(|&b| b == b'\n')
        .map(|i| at + i)
}

pub(super) fn common_prefix(a: &[u8], b: &[u8]) -> usize {
    let n = a.len().min(b.len());
    let mut at = 0;
    while let (Some(x), Some(y)) = (word_at(a, at), word_at(b, at)) {
        if x != y {
            return at + ((x ^ y).trailing_zeros() / 8) as usize;
        }
        at += 8;
        if at == 32 {
            for step in STEPS {
                while at + step <= n && a.get(at..at + step) == b.get(at..at + step) {
                    at += step;
                }
            }
        }
    }
    while at < n && a.get(at) == b.get(at) {
        at += 1;
    }
    at
}

pub(super) fn common_suffix(a: &[u8], b: &[u8]) -> usize {
    let n = a.len().min(b.len());
    let (la, lb) = (a.len(), b.len());
    let mut at = 0;
    while at + 8 <= n {
        let (Some(x), Some(y)) = (word_at(a, la - at - 8), word_at(b, lb - at - 8)) else {
            break;
        };
        if x != y {
            return at + ((x ^ y).leading_zeros() / 8) as usize;
        }
        at += 8;
        if at == 32 {
            for step in STEPS {
                while at + step <= n
                    && a.get(la - at - step..la - at) == b.get(lb - at - step..lb - at)
                {
                    at += step;
                }
            }
        }
    }
    while at < n && a.get(la - at - 1) == b.get(lb - at - 1) {
        at += 1;
    }
    at
}

pub(super) fn holds_nul(text: &[u8]) -> bool {
    text.chunks(1024)
        .any(|c| c.iter().fold(false, |found, &b| found | (b == 0)))
}

/// Bytes that are only added to, with how many lines end before each block of them.
#[derive(Default)]
pub(super) struct Text {
    pub bytes: Vec<u8>,
    pub nul: bool,
    marks: Vec<u32>,
}

impl Text {
    pub fn clear(&mut self) {
        self.bytes.clear();
        self.marks.clear();
        self.nul = false;
    }

    pub fn on_new_line(&mut self) -> usize {
        if self.bytes.last().is_some_and(|&b| b != b'\n') {
            self.bytes.push(b'\n');
        }
        self.bytes.len()
    }

    /// Takes note of the bytes added since the last call.
    pub fn mark(&mut self) {
        if self.marks.is_empty() {
            self.marks.push(0);
        }
        let done = (self.marks.len() - 1) * BLOCK;
        let mut lines = self.marks.last().copied().unwrap_or(0);
        let fresh = self.bytes.get(done..).unwrap_or_default();
        let (blocks, rest) = fresh.as_chunks::<BLOCK>();
        for block in blocks {
            let (found, nuls) = block.iter().fold((0u8, 0u8), |(found, nuls), &b| {
                (found + u8::from(b == b'\n'), nuls + u8::from(b == 0))
            });
            lines += u32::from(found);
            self.nul |= nuls > 0;
            self.marks.push(lines);
        }
        self.nul |= holds_nul(rest);
    }

    pub fn lines_before(&self, at: usize) -> u32 {
        let block = at / BLOCK;
        let mut lines = self.marks.get(block).copied().unwrap_or(0);
        let mut from = block * BLOCK;
        while from + 8 <= at {
            lines += word_at(&self.bytes, from).map_or(0, newlines_in);
            from += 8;
        }
        if let Some(rest) = self.bytes.get(from..at) {
            lines += rest.iter().map(|&b| u32::from(b == b'\n')).sum::<u32>();
        }
        lines
    }

    pub fn lines_in(&self, from: usize, to: usize) -> u32 {
        self.lines_before(to) - self.lines_before(from)
    }

    pub fn past_newlines(&self, from: usize, count: u32) -> usize {
        if count == 0 {
            return from;
        }
        let wanted = self.lines_before(from) + count;
        let block = self.marks.partition_point(|&m| m < wanted).max(1) - 1;
        let mut lines = self.marks.get(block).copied().unwrap_or(0);
        let start = block * BLOCK;
        let last = self
            .bytes
            .get(start..)
            .unwrap_or_default()
            .iter()
            .position(|&b| {
                lines += u32::from(b == b'\n');
                lines == wanted
            });
        last.map_or(self.bytes.len(), |i| start + i + 1)
    }

    pub fn get(&self, from: usize, to: usize) -> &[u8] {
        self.bytes.get(from..to).unwrap_or_default()
    }

    /// Keeps only these stretches, which are in order, apart and each begin on a new line, and says where each begins now.
    pub fn keep(&mut self, stretches: &[(u32, u32)]) -> Vec<u32> {
        let mut end = 0usize;
        let mut places = Vec::with_capacity(stretches.len());
        for &(from, to) in stretches {
            let last = end.checked_sub(1).and_then(|i| self.bytes.get(i));
            if last.is_some_and(|&b| b != b'\n') {
                if let Some(slot) = self.bytes.get_mut(end) {
                    *slot = b'\n';
                }
                end += 1;
            }
            places.push(end as u32);
            self.bytes.copy_within(from as usize..to as usize, end);
            end += (to - from) as usize;
        }
        self.bytes.truncate(end);
        self.marks.clear();
        self.mark();
        places
    }
}
