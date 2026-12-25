#![allow(clippy::panic, clippy::indexing_slicing)]

use super::pieces::SHORT;
use super::*;
use crate::blame::{ignored_map, line_map, UNMAPPED};

struct Dice(u64);

impl Dice {
    fn roll(&mut self, sides: usize) -> usize {
        self.0 = self
            .0
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        (self.0 >> 33) as usize % sides.max(1)
    }
}

const LINES: [&str; 14] = [
    "}\n",
    "{\n",
    "\n",
    "    }\n",
    "\t}\n",
    "    let a = 1;\n",
    "        return a + b;\n",
    "fn one() {\n",
    "fn two() {\n",
    "   \n",
    "\r\n",
    "let a = 1;\r\n",
    "// a line longer than one word and than two\n",
    "\x0c\n",
];

fn text(dice: &mut Dice, lines: usize) -> Vec<u8> {
    let mut out = Vec::new();
    for _ in 0..lines {
        if dice.roll(5) == 0 {
            out.extend_from_slice(format!("line {}\n", dice.roll(40)).as_bytes());
        } else {
            let kinds = 1 + dice.roll(LINES.len());
            out.extend_from_slice(LINES[dice.roll(kinds)].as_bytes());
        }
    }
    if dice.roll(6) == 0 {
        out.extend_from_slice(b"no newline");
    }
    out
}

fn edited(dice: &mut Dice, from: &[u8]) -> Vec<u8> {
    let mut lines: Vec<Vec<u8>> = from
        .split_inclusive(|&b| b == b'\n')
        .map(<[u8]>::to_vec)
        .collect();
    for _ in 0..1 + dice.roll(5) {
        let at = dice.roll(lines.len() + 1);
        match dice.roll(5) {
            0 => {
                let end = (at + 1 + dice.roll(6)).min(lines.len());
                lines.drain(at.min(end)..end);
            }
            1 => {
                let count = 1 + dice.roll(6);
                let new = text(dice, count);
                lines.splice(
                    at..at,
                    new.split_inclusive(|&b| b == b'\n').map(<[u8]>::to_vec),
                );
            }
            2 => {
                let end = (at + 1 + dice.roll(8)).min(lines.len());
                let copied: Vec<Vec<u8>> = lines[at.min(end)..end].to_vec();
                lines.splice(at..at, copied);
            }
            3 => {
                if let Some(line) = lines.get_mut(at) {
                    line.insert(0, b' ');
                }
            }
            _ => {
                if let Some(line) = lines.get_mut(at) {
                    *line = b"replaced\n".to_vec();
                }
            }
        }
    }
    lines.concat()
}

fn size(out: &mut Vec<u8>, mut n: usize) {
    while n >= 0x80 {
        out.push(n as u8 | 0x80);
        n >>= 7;
    }
    out.push(n as u8);
}

fn copy(out: &mut Vec<u8>, offset: usize, len: usize) {
    let at = out.len();
    out.push(0x80);
    for (first, count, value) in [(0, 4, offset), (4, 3, len)] {
        for i in 0..count {
            let byte = (value >> (8 * i)) as u8;
            if byte != 0 {
                out[at] |= 1 << (first + i);
                out.push(byte);
            }
        }
    }
}

fn delta(dice: &mut Dice, from: &[u8], to: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    size(&mut out, from.len());
    size(&mut out, to.len());
    let mut at = 0;
    while at < to.len() {
        let want = (1 + dice.roll(90)).min(to.len() - at);
        let found: Vec<usize> = from
            .windows(want)
            .enumerate()
            .filter(|(_, w)| *w == &to[at..at + want])
            .map(|(i, _)| i)
            .collect();
        if found.is_empty() || dice.roll(8) == 0 {
            let new = want.min(1 + dice.roll(20));
            out.push(new as u8);
            out.extend_from_slice(&to[at..at + new]);
            at += new;
            continue;
        }
        let offset = found[dice.roll(found.len())];
        let more = from[offset..]
            .iter()
            .zip(&to[at..])
            .take_while(|(a, b)| a == b)
            .count();
        let len = if dice.roll(3) == 0 { want } else { more };
        copy(&mut out, offset, len);
        at += len;
    }
    out
}

fn check(differ: &mut Differ, a: &(Version, Vec<u8>), b: &(Version, Vec<u8>)) {
    assert_eq!(
        differ.compare(a.0, b.0, How::Whole),
        whole_files(&a.1, &b.1),
        "{:?} -> {:?}",
        String::from_utf8_lossy(&a.1),
        String::from_utf8_lossy(&b.1)
    );
    assert_eq!(
        differ.compare(a.0, b.0, How::Squeezed),
        whole_files_squeezed(&a.1, &b.1),
        "{:?} -> {:?}",
        String::from_utf8_lossy(&a.1),
        String::from_utf8_lossy(&b.1)
    );
}

pub(crate) fn whole_files(before: &[u8], after: &[u8]) -> Vec<Hunk> {
    let input = InternedInput::new(before, after);
    let mut diff = Diff::compute(Algorithm::Myers, &input);
    diff.postprocess_lines(&input);
    let mut end = 0;
    diff.hunks()
        .map(|h| {
            let same = h.before.start - end;
            end = h.before.end;
            Hunk {
                same,
                removed: h.before.end - h.before.start,
                added: h.after.end - h.after.start,
            }
        })
        .collect()
}

fn whole_files_squeezed(before: &[u8], after: &[u8]) -> Vec<Hunk> {
    let input = InternedInput::new(before, after);
    let mut diff = Diff::compute(Algorithm::Myers, &input);
    diff.postprocess_lines(&input);
    let ignored = ignored_map(before, after, &diff);
    let mut map = line_map(&diff, input.before.len(), input.after.len());
    for (line, ignored) in map.iter_mut().zip(ignored) {
        *line = (*line).min(ignored);
    }
    let mut out = Vec::new();
    let (mut a, mut b, mut same) = (0, 0, 0);
    let ends = (input.before.len() as u32, input.after.len() as u32);
    let kept = (0u32..).zip(map).filter(|(_, from)| *from != UNMAPPED);
    for (to, from) in kept.map(|(to, from)| (from, to)).chain([ends]) {
        let hunk = Hunk {
            same,
            removed: to - a,
            added: from - b,
        };
        if hunk.removed + hunk.added > 0 {
            out.push(hunk);
            same = 0;
        }
        (a, b, same) = (to + 1, from + 1, same + 1);
    }
    out
}

#[test]
fn every_comparison_is_what_imara_diff_finds_in_the_whole_files() {
    let mut dice = Dice(11);
    let mut differ = Differ::default();
    let mut cases: Vec<(Vec<u8>, Vec<u8>)> = [
        ("", ""),
        ("", "a\n"),
        ("a\n", ""),
        ("a", "a\n"),
        ("a\nb", "a\nb\nc\n"),
        ("a\n", "a\na\n"),
        ("a\na\na\n", "a\na\n"),
        ("\n\n\n\n", "\n\n"),
        ("x\n\n\ny\n", "x\n\ny\n"),
        ("a\nb\nc\nd\n", "c\nd\na\nb\n"),
    ]
    .iter()
    .map(|(a, b)| (a.as_bytes().to_vec(), b.as_bytes().to_vec()))
    .collect();
    for n in 0..12_000 {
        let lines = dice.roll(4 + n % 160);
        let before = text(&mut dice, lines);
        let after = if dice.roll(12) == 0 {
            let lines = dice.roll(80);
            text(&mut dice, lines)
        } else {
            edited(&mut dice, &before)
        };
        cases.push((before, after));
    }
    for (before, after) in cases {
        differ.clear();
        let a = (differ.take(&before), before);
        let b = (differ.take(&after), after);
        check(&mut differ, &a, &b);
    }
}

#[test]
fn versions_made_by_deltas_compare_as_their_whole_texts_do() {
    let mut dice = Dice(5);
    let mut differ = Differ::default();
    for round in 0..500 {
        differ.clear();
        let lines = dice.roll(6 + round % 90);
        let first = text(&mut dice, lines);
        let mut held = vec![(differ.take(&first), first)];
        for _ in 0..1 + dice.roll(9) {
            let (base, from) = held[dice.roll(held.len())].clone();
            let to = edited(&mut dice, &from);
            let made = delta(&mut dice, &from, &to);
            held.push((differ.delta(base, &made).unwrap(), to));
        }
        for (version, text) in &held {
            let mut out = Vec::new();
            differ.write(*version, &mut out);
            assert_eq!(&out, text);
            assert_eq!(version.len, text.len());
            assert_eq!(
                differ.lines(*version) as usize,
                text.split_inclusive(|&b| b == b'\n').count()
            );
        }
        for a in &held {
            for b in &held {
                check(&mut differ, a, b);
            }
        }
    }
}

#[test]
fn long_files_that_differ_a_lot_compare_as_imara_diff_has_it() {
    let mut dice = Dice(17);
    let mut differ = Differ::default();
    for n in 0..120 {
        differ.clear();
        let kinds = [2, 3, 8, 40, 300, 4000][n % 6];
        let apart = [1, 2, 6, 40, 400][n % 5];
        let line = |dice: &mut Dice| {
            let kinds = 1 + dice.roll(kinds);
            format!("{}{}\n", " ".repeat(dice.roll(3)), dice.roll(kinds))
        };
        let mut before: Vec<String> = Vec::new();
        for _ in 0..1 + dice.roll(2500) {
            before.push(line(&mut dice));
        }
        let mut after: Vec<String> = Vec::new();
        for old in &before {
            match dice.roll(3 * apart) {
                0 => {}
                1 => after.push(line(&mut dice)),
                2 => after.extend([old.clone(), line(&mut dice)]),
                _ => after.push(old.clone()),
            }
        }
        if dice.roll(4) == 0 {
            let at = dice.roll(after.len() + 1);
            after.rotate_left(at);
        }
        let (before, after) = (before.concat().into_bytes(), after.concat().into_bytes());
        let a = (differ.take(&before), before);
        let b = (differ.take(&after), after);
        check(&mut differ, &a, &b);
        check(&mut differ, &b, &a);
    }
}

#[test]
fn versions_kept_stay_as_they_were_when_the_rest_is_let_go() {
    let mut dice = Dice(29);
    let mut differ = Differ::default();
    for round in 0..120 {
        differ.clear();
        let lines = dice.roll(20 + round);
        let first = text(&mut dice, lines);
        let mut held = vec![(differ.take(&first), first)];
        for _ in 0..8 {
            for _ in 0..1 + dice.roll(5) {
                let (base, from) = held[dice.roll(held.len())].clone();
                let to = edited(&mut dice, &from);
                let made = delta(&mut dice, &from, &to);
                held.push((differ.delta(base, &made).unwrap(), to));
                let other = dice.roll(held.len());
                check(&mut differ, &held[other], &held[held.len() - 1]);
            }
            for _ in 0..dice.roll(held.len()) {
                held.swap_remove(dice.roll(held.len()));
            }
            let before = differ.held();
            differ.keep(held.iter_mut().map(|h| &mut h.0));
            assert!(differ.held() <= before);
            for (version, text) in &held {
                let mut out = Vec::new();
                differ.write(*version, &mut out);
                assert_eq!(&out, text);
            }
            for pair in held.windows(2) {
                check(&mut differ, &pair[0], &pair[1]);
            }
        }
    }
}

#[test]
fn versions_stay_few_pieces_however_long_their_chain_is() {
    let mut dice = Dice(3);
    let mut differ = Differ::default();
    let first = text(&mut dice, 800);
    let mut held = vec![(differ.take(&first), first)];
    for _ in 0..40 {
        let (base, from) = held.last().unwrap().clone();
        let mut to = from.clone();
        for _ in 0..30 {
            to = edited(&mut dice, &to);
        }
        let mut made = Vec::new();
        size(&mut made, from.len());
        size(&mut made, to.len());
        for lines in to.chunks(100) {
            match from.windows(lines.len()).position(|w| w == lines) {
                Some(at) => copy(&mut made, at, lines.len()),
                None => {
                    made.push(lines.len() as u8);
                    made.extend_from_slice(lines);
                }
            }
        }
        held.push((differ.delta(base, &made).unwrap(), to));
    }
    for pair in held.windows(2) {
        let version = pair[1].0;
        let most = 2 * (version.len / SHORT) + 2;
        assert!(version.end - version.first <= most);
        check(&mut differ, &pair[0], &pair[1]);
    }
    check(&mut differ, &held[0], &held[40]);
}

#[test]
fn a_broken_delta_makes_nothing() {
    let mut differ = Differ::default();
    let base = differ.take(b"one\ntwo\n");
    for broken in [
        &[][..],
        &[8],
        &[7, 1, 1, b'x'],
        &[8, 2, 1, b'x'],
        &[8, 1, 0],
        &[8, 9, 0x90, 9],
        &[8, 4, 0x91],
        &[8, 5, 5, b'x'],
    ] {
        assert!(differ.delta(base, broken).is_none(), "{broken:?}");
    }
    assert!(differ.delta(base, &[8, 4, 0x91, 4, 4]).is_some());
}

#[test]
fn a_nul_near_the_start_makes_a_version_binary_and_only_that_one() {
    let mut differ = Differ::default();
    let plain = differ.take(b"text\n");
    assert!(!differ.is_binary(plain));
    let binary = differ.take(b"te\0xt\n");
    let mut bytes = vec![b'a'; SNIFFED];
    bytes.push(0);
    let late = differ.take(&bytes);
    assert!(!differ.is_binary(plain));
    assert!(differ.is_binary(binary));
    assert!(!differ.is_binary(late));
    let end = differ.delta(late, &[0xc1, 0x3e, 2, 0x93, 0x3f, 0x1f, 2]);
    assert!(differ.is_binary(end.unwrap()));
}

#[test]
fn a_hunk_that_slides_past_the_lines_read_around_it_is_still_put_where_git_puts_it() {
    let mut differ = Differ::default();
    for lines in [10, 30, 90, 700] {
        for tail in ["", "}\n", "  end\n"] {
            for line in ["same\n", "\n"] {
                differ.clear();
                let before = format!("head\n{}{tail}", line.repeat(lines)).into_bytes();
                let after = format!("head\n{}{tail}", line.repeat(lines + 3)).into_bytes();
                let a = (differ.take(&before), before);
                let b = (differ.take(&after), after);
                check(&mut differ, &a, &b);
                check(&mut differ, &b, &a);
            }
        }
    }
}
