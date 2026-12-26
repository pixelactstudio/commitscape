use std::cmp::Reverse;
use std::collections::HashMap;
use std::rc::Rc;

use commitscape_core::Oid;

const MAX_SCORE: u64 = 60_000;
const RENAME_SCORE: u64 = 30_000;
const BASENAME_SCORE: u64 = RENAME_SCORE + (MAX_SCORE - RENAME_SCORE) / 2;
const HASHBASE: u32 = 107_927;
const CHUNK: usize = 64;
const FIRST_FEW_BYTES: usize = 8_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Spans {
    size: u64,
    counts: Vec<(u32, u32)>,
}

/// Cuts a file into the chunks git's rename detection compares: lines, or 64 bytes where a line is longer.
pub fn spans(data: &[u8]) -> Spans {
    let text = !data.iter().take(FIRST_FEW_BYTES).any(|&b| b == 0);
    let mut chunks: Vec<u64> = Vec::with_capacity(data.len() / 32 + 1);
    let mut rest = data;
    while !rest.is_empty() {
        let near = rest.get(..CHUNK).unwrap_or(rest);
        let mut line = near.iter().position(|&b| b == b'\n');
        let mut body = near.get(..line.unwrap_or(near.len())).unwrap_or(near);
        if text && line.or(Some(CHUNK)).and_then(|i| rest.get(i)) == Some(&b'\n') {
            if let Some((b'\r', before)) = body.split_last() {
                body = before;
                line = line.or(Some(CHUNK));
            }
        }
        let mut hash = body.iter().fold(0, |hash, &c| rolled(hash, c));
        let mut len = body.len() as u64;
        if line.is_some() {
            hash = rolled(hash, b'\n');
            len += 1;
        }
        let bucket = (hash as u32).wrapping_add(((hash >> 32) as u32).wrapping_mul(0x61));
        chunks.push(u64::from(bucket % HASHBASE) << 32 | len);
        let end = line.map_or(near.len(), |i| i + 1);
        rest = rest.get(end..).unwrap_or_default();
    }
    chunks.sort_unstable();
    let mut counts: Vec<(u32, u32)> = Vec::with_capacity(chunks.len());
    for chunk in chunks {
        let (hash, len) = ((chunk >> 32) as u32, chunk as u32);
        match counts.last_mut() {
            Some(last) if last.0 == hash => last.1 += len,
            _ => counts.push((hash, len)),
        }
    }
    Spans {
        size: data.len() as u64,
        counts,
    }
}

fn rolled(hash: u64, c: u8) -> u64 {
    let hash = hash.rotate_left(7);
    hash >> 32 << 32 | u64::from((hash as u32).wrapping_add(u32::from(c)))
}

pub(crate) fn may_be_renamed(from: u64, to: u64) -> bool {
    sizes_allow(from, to, RENAME_SCORE)
}

fn sizes_allow(src: u64, dst: u64, minimum: u64) -> bool {
    let max = src.max(dst);
    let delta = max - src.min(dst);
    max * (MAX_SCORE - minimum) >= delta * MAX_SCORE
}

fn score(src: &Spans, dst: &Spans, minimum: u64) -> u64 {
    if !sizes_allow(src.size, dst.size, minimum) || dst.size == 0 {
        return 0;
    }
    let mut copied = 0u64;
    let mut d = dst.counts.iter().peekable();
    for &(hash, count) in &src.counts {
        while d.peek().is_some_and(|&&(h, _)| h < hash) {
            d.next();
        }
        if let Some(&&(h, other)) = d.peek() {
            if h == hash {
                copied += u64::from(count.min(other));
                d.next();
            }
        }
    }
    copied * MAX_SCORE / src.size.max(dst.size)
}

pub(crate) fn basename(path: &[u8]) -> &[u8] {
    path.rsplit(|&b| b == b'/').next().unwrap_or(path)
}

/// The files a commit no longer holds, by name and size, to be asked for many files it added where each came from.
pub(crate) struct Lost<'a> {
    names: Vec<&'a [u8]>,
    alone: HashMap<&'a [u8], Option<usize>>,
    by_size: Vec<(u64, usize)>,
}

impl<'a> Lost<'a> {
    /// The files gone, each by its path and its size, None where that is not known.
    pub fn of(gone: impl Iterator<Item = (&'a [u8], Option<u64>)>) -> Lost<'a> {
        let mut lost = Lost {
            names: Vec::new(),
            alone: HashMap::new(),
            by_size: Vec::new(),
        };
        for (i, (path, size)) in gone.enumerate() {
            let name = basename(path);
            lost.names.push(name);
            lost.alone
                .entry(name)
                .and_modify(|only| *only = None)
                .or_insert(Some(i));
            lost.by_size.extend(size.map(|size| (size, i)));
        }
        lost.by_size.sort_unstable();
        lost
    }

    /// The files gone whose size alone does not say they cannot be where a file of `size` bytes came from.
    pub fn may_be(&self, size: u64) -> &[(u64, usize)] {
        let from = self.by_size.partition_point(|s| s.0 * 2 < size);
        let to = self.by_size.partition_point(|s| s.0 <= size * 2);
        self.by_size.get(from..to).unwrap_or_default()
    }

    /// Picks the file a file at `path` came from as `rename_source` does when none gone held just the same.
    pub fn source_of<'s>(
        &self,
        path: &[u8],
        ours: &Spans,
        spans_of: &dyn Fn(usize) -> Option<&'s Spans>,
    ) -> Option<usize> {
        let name = basename(path);
        if let Some(only) = self.alone.get(name).copied().flatten() {
            let alike = |theirs| score(theirs, ours, BASENAME_SCORE) >= BASENAME_SCORE;
            if spans_of(only).is_some_and(alike) {
                return Some(only);
            }
        }
        let near = self.may_be(ours.size);
        let middle = near.partition_point(|s| s.0 < ours.size);
        let (smaller, larger) = near.split_at_checked(middle)?;
        let mut best: Option<(u64, bool, Reverse<usize>)> = None;
        for side in [
            &mut larger.iter() as &mut dyn Iterator<Item = &(u64, usize)>,
            &mut smaller.iter().rev(),
        ] {
            for &(size, i) in side {
                let most = size.min(ours.size) * MAX_SCORE / size.max(ours.size).max(1);
                if best.is_some_and(|b| most < b.0) {
                    break;
                }
                let Some(theirs) = spans_of(i) else {
                    continue;
                };
                let s = score(theirs, ours, RENAME_SCORE);
                if s >= RENAME_SCORE {
                    let same_name = self.names.get(i) == Some(&name);
                    best = best.max(Some((s, same_name, Reverse(i))));
                }
            }
        }
        best.map(|b| b.2 .0)
    }
}

/// Picks the deleted file git's rename detection would say `target` came from: the same contents first, then the one deleted file with its name if 75% similar, then the most similar of at least 50%.
pub fn rename_source<E>(
    target: (&[u8], Oid, &[u8]),
    deleted: &[(Vec<u8>, Oid)],
    spans_of: &mut dyn FnMut(usize) -> Result<Option<Rc<Spans>>, E>,
) -> Result<Option<usize>, E> {
    let (path, blob, data) = target;
    let name = basename(path);
    let same_name = |i: usize| deleted.get(i).is_some_and(|(p, _)| basename(p) == name);
    let exact: Vec<usize> = (0..deleted.len())
        .filter(|&i| deleted.get(i).is_some_and(|(_, b)| *b == blob))
        .collect();
    if let Some(&first) = exact.first() {
        return Ok(Some(
            exact
                .iter()
                .copied()
                .find(|&i| same_name(i))
                .unwrap_or(first),
        ));
    }
    if deleted.is_empty() {
        return Ok(None);
    }
    let ours = spans(data);

    let named: Vec<usize> = (0..deleted.len()).filter(|&i| same_name(i)).collect();
    if let [only] = named.as_slice() {
        if let Some(theirs) = spans_of(*only)? {
            if score(&theirs, &ours, BASENAME_SCORE) >= BASENAME_SCORE {
                return Ok(Some(*only));
            }
        }
    }

    let mut best: Option<(u64, bool, usize)> = None;
    for i in 0..deleted.len() {
        let Some(theirs) = spans_of(i)? else {
            continue;
        };
        let s = score(&theirs, &ours, RENAME_SCORE);
        if s < RENAME_SCORE {
            continue;
        }
        let candidate = (s, same_name(i), i);
        best = match best {
            Some(b) if (b.0, b.1) >= (candidate.0, candidate.1) => Some(b),
            _ => Some(candidate),
        };
    }
    Ok(best.map(|b| b.2))
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use super::*;

    #[test]
    fn identical_files_score_the_maximum_and_crlf_counts_as_lf() {
        let a = spans(b"one\ntwo\nthree\n");
        assert_eq!(score(&a, &a, RENAME_SCORE), MAX_SCORE);
        let crlf = spans(b"one\r\ntwo\r\nthree\r\n");
        assert_eq!(crlf.counts, a.counts);
    }

    fn spans_as_git_has_them(data: &[u8]) -> Vec<(u32, u32)> {
        let text = !data.iter().take(FIRST_FEW_BYTES).any(|&b| b == 0);
        let mut counts = std::collections::BTreeMap::new();
        let (mut accum1, mut accum2, mut n) = (0u32, 0u32, 0u32);
        for (i, &c) in data.iter().enumerate() {
            if text && c == b'\r' && data.get(i + 1) == Some(&b'\n') {
                continue;
            }
            let old = accum1;
            accum1 = (accum1 << 7) ^ (accum2 >> 25);
            accum2 = (accum2 << 7) ^ (old >> 25);
            accum1 = accum1.wrapping_add(u32::from(c));
            n += 1;
            if n == 64 || c == b'\n' || i + 1 == data.len() {
                let hash = accum1.wrapping_add(accum2.wrapping_mul(0x61)) % HASHBASE;
                *counts.entry(hash).or_default() += n;
                (accum1, accum2, n) = (0, 0, 0);
            }
        }
        counts.into_iter().collect()
    }

    #[test]
    fn files_are_cut_into_the_chunks_git_cuts_them_into() {
        let mut seed = 3u64;
        let mut roll = |sides: usize| {
            seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1);
            (seed >> 33) as usize % sides
        };
        for n in 0..3_000 {
            let mut data = Vec::new();
            for _ in 0..roll(9) {
                let len = [roll(6), 60 + roll(10), 120 + roll(20)][roll(3)];
                let few = [2, 240][roll(2)];
                data.extend((0..len).map(|_| b'\r' + roll(few) as u8));
                data.extend_from_slice([&b"\n"[..], b"\r\n", b"\r\r\n", b"\r", b""][roll(5)]);
            }
            if n % 5 == 0 {
                data.insert(roll(data.len() + 1), 0);
            }
            assert_eq!(
                spans(&data).counts,
                spans_as_git_has_them(&data),
                "{data:?}"
            );
        }
    }

    #[test]
    fn the_score_is_the_share_of_the_larger_file_copied() {
        let src = spans(b"aaaa\nbbbb\ncccc\ndddd\n");
        let dst = spans(b"aaaa\nbbbb\ncccc\neeee\n");
        assert_eq!(score(&src, &dst, RENAME_SCORE), 45_000);
        let small = spans(b"aaaa\n");
        assert_eq!(score(&src, &small, RENAME_SCORE), 0);
    }

    fn oid(n: u8) -> Oid {
        Oid([n; 20])
    }

    fn pick(target: (&str, u8, &str), deleted: &[(&str, u8, &str)]) -> Option<usize> {
        let list: Vec<(Vec<u8>, Oid)> = deleted
            .iter()
            .map(|(p, b, _)| (p.as_bytes().to_vec(), oid(*b)))
            .collect();
        let data: Vec<&[u8]> = deleted.iter().map(|(_, _, d)| d.as_bytes()).collect();
        rename_source::<()>(
            (target.0.as_bytes(), oid(target.1), target.2.as_bytes()),
            &list,
            &mut |i| {
                Ok(Some(Rc::new(spans(
                    data.get(i).copied().unwrap_or_default(),
                ))))
            },
        )
        .unwrap()
    }

    #[test]
    fn many_files_are_told_where_they_came_from_as_one_by_one() {
        let mut seed = 7u64;
        let mut roll = |sides: usize| {
            seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1);
            (seed >> 33) as usize % sides
        };
        let mut found = [0; 2];
        for _ in 0..400 {
            let mut texts: Vec<String> = Vec::new();
            for _ in 0..1 + roll(9) {
                let lines = 1 + roll(12);
                let mut text: String = (0..lines).map(|_| format!("{}\n", roll(30))).collect();
                if roll(2) == 0 {
                    if let Some(near) = texts.last() {
                        text = near.replacen('1', "x\n", 1 + roll(3));
                    }
                }
                texts.push(text);
            }
            let names = ["a/x", "b/x", "x", "a/y", "c/y", "z", "a/z", "d/w"];
            let paths: Vec<&[u8]> = texts
                .iter()
                .map(|_| names.get(roll(names.len())).unwrap().as_bytes())
                .collect();
            let gone: Vec<(Vec<u8>, Oid)> = paths
                .iter()
                .enumerate()
                .map(|(i, p)| (p.to_vec(), oid(i as u8)))
                .collect();
            let all: Vec<Spans> = texts.iter().map(|t| spans(t.as_bytes())).collect();
            let sizes = texts.iter().map(|t| Some(t.len() as u64));
            let lost = Lost::of(paths.iter().copied().zip(sizes));
            for _ in 0..5 {
                let near = texts.get(roll(texts.len())).unwrap();
                let text = near.replacen('2', "new\n", roll(4));
                let path = names.get(roll(names.len())).unwrap().as_bytes();
                let want = rename_source::<()>((path, oid(99), text.as_bytes()), &gone, &mut |i| {
                    Ok(all.get(i).cloned().map(Rc::new))
                })
                .unwrap();
                let ours = spans(text.as_bytes());
                assert_eq!(lost.source_of(path, &ours, &|i| all.get(i)), want);
                if let Some(slot) = found.get_mut(usize::from(want.is_some())) {
                    *slot += 1;
                }
            }
        }
        assert!(found.iter().all(|&n| n > 50), "{found:?}");
    }

    #[test]
    fn renames_prefer_the_same_contents_then_the_same_name_then_the_most_similar() {
        let body = "aaaa\nbbbb\ncccc\ndddd\n";
        let edited = "aaaa\nbbbb\ncccc\neeee\n";
        assert_eq!(
            pick(
                ("new/x.rs", 1, body),
                &[("old/y.rs", 2, body), ("old/x.rs", 1, body)]
            ),
            Some(1)
        );
        assert_eq!(
            pick(
                ("new/x.rs", 1, edited),
                &[("old/y.rs", 2, body), ("old/x.rs", 3, body)]
            ),
            Some(1)
        );
        assert_eq!(
            pick(
                ("new/z.rs", 1, edited),
                &[("old/y.rs", 2, "zzzz\n"), ("old/w.rs", 3, body)]
            ),
            Some(1)
        );
        assert_eq!(
            pick(("new/z.rs", 1, edited), &[("old/y.rs", 2, "zzzz\nyyyy\n")]),
            None
        );
    }
}
