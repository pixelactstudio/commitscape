use std::collections::HashSet;
use std::ops::Range;
use std::sync::Arc;

use commitscape_core::{CommitMeta, Index, Oid};
use commitscape_metrics::facts::NONE;
use commitscape_metrics::spread::{joined, spans, spread};
use commitscape_metrics::Mainline;
use rayon::prelude::*;

use crate::commits::{is_hash_start, CommitQuery, HOUR};
use crate::loaded::LoadedPack;
use crate::view::{kind_code, Marked, DAY};

const BLOCK: usize = 64;

const SPAN: usize = 64;

const MERGE: u8 = 1 << 4;

const ON_MAINLINE: u8 = 1 << 5;

const NEVER: u8 = 1 << 6;

const NOBODY: &str = "someone unknown ";

/// Calls `found` with every place where a word in lower case starts in a text, ASCII letters of either case alike.
fn each_match(text: &[u8], word: &[u8], mut found: impl FnMut(usize)) {
    let (Some(&first), Some(&last)) = (word.first(), word.last()) else {
        return;
    };
    let Some(many) = (text.len() + 1).checked_sub(word.len()) else {
        return;
    };
    let either = |b: u8| if b.is_ascii_lowercase() { 0x20 } else { 0 };
    let (soft_first, soft_last) = (either(first), either(last));
    let starts = |a: u8, b: u8| (a | soft_first == first) & (b | soft_last == last);
    let heads = text.get(..many).unwrap_or_default();
    let tails = text.get(word.len() - 1..).unwrap_or_default();
    let mut check = |from: usize, heads: &[u8], tails: &[u8]| {
        for (at, (&a, &b)) in (from..).zip(heads.iter().zip(tails)) {
            let here = || text.get(at..at + word.len());
            if starts(a, b) && here().is_some_and(|t| t.eq_ignore_ascii_case(word)) {
                found(at);
            }
        }
    };
    let (head_blocks, head_rest) = heads.as_chunks::<BLOCK>();
    let (tail_blocks, tail_rest) = tails.as_chunks::<BLOCK>();
    for (n, (heads, tails)) in head_blocks.iter().zip(tail_blocks).enumerate() {
        let pairs = heads.iter().zip(tails);
        let any = pairs.fold(0u8, |any, (&a, &b)| any | u8::from(starts(a, b)));
        if any != 0 {
            check(n * BLOCK, heads, tails);
        }
    }
    check(head_blocks.len() * BLOCK, head_rest, tail_rest);
}

/// Some texts in lower case one after another, each ending with a line end, which no word of a search holds.
#[derive(Default)]
struct Texts {
    bytes: Vec<u8>,
    ends: Vec<u32>,
}

impl Texts {
    fn push(&mut self, text: &str) {
        self.bytes.extend_from_slice(text.as_bytes());
        self.bytes.push(b'\n');
        self.ends.push(self.bytes.len() as u32);
    }

    fn push_ascii<const N: usize>(&mut self, parts: [&str; N]) {
        let from = self.bytes.len();
        for part in parts {
            self.bytes.extend_from_slice(part.as_bytes());
        }
        if let Some(text) = self.bytes.get_mut(from..) {
            text.make_ascii_lowercase();
        }
        self.push("");
    }

    /// The numbers of the texts that hold a word, in order.
    fn holding(&self, word: &[u8]) -> Vec<u32> {
        let mut out: Vec<u32> = Vec::new();
        let mut at = 0;
        each_match(&self.bytes, word, |found| {
            while self.ends.get(at).is_some_and(|&end| end as usize <= found) {
                at += 1;
            }
            if out.last() != Some(&(at as u32)) {
                out.push(at as u32);
            }
        });
        out
    }

    fn heap_bytes(&self) -> usize {
        self.bytes.capacity() + self.ends.capacity() * size_of::<u32>()
    }
}

/// Each author's name and GitHub login, by AuthorId.
struct Names(Texts);

impl Names {
    fn of(held: &LoadedPack) -> Arc<Names> {
        held.keep(|| {
            let mut out = Texts::default();
            for (id, a) in held.pack.index.authors.iter() {
                let login = held.login(id).unwrap_or_default();
                if a.name.is_ascii() && login.is_ascii() {
                    out.push_ascii([a.name, " ", login]);
                } else {
                    out.push(&format!("{} {login}", a.name).to_lowercase());
                }
            }
            Names(out)
        })
    }
}

/// What a search reads of every commit, by its place in `index.commits`: who made it, its Commit Kind and whether it is a Merge Commit or on the Mainline, and where its subject ends in the text of them all, which is the pack's own when it holds them in the order of the commits. The few subjects that are not ASCII are beside in lower case.
pub struct Roll {
    who: Vec<u32>,
    marks: Vec<u8>,
    ends: Vec<u32>,
    copied: Option<Vec<u8>>,
    odd: Vec<u32>,
    odd_texts: Texts,
}

struct Part {
    who: Vec<u32>,
    marks: Vec<u8>,
    ends: Vec<u32>,
    odd: Vec<u32>,
    in_order: bool,
}

struct Reader<'h> {
    index: &'h Index,
    mainline: Mainline<'h>,
}

impl Reader<'_> {
    fn subject(&self, c: &CommitMeta) -> &[u8] {
        self.index.subjects.get(c.subject()).unwrap_or_default()
    }

    fn read(&self, span: Range<usize>) -> Part {
        let commits = &self.index.commits;
        let before = span.start.checked_sub(1).and_then(|at| commits.get(at));
        let mut last = before.map_or(0, |c| c.subject().end);
        let from = last;
        let mut out = Part {
            who: Vec::with_capacity(span.len()),
            marks: Vec::with_capacity(span.len()),
            ends: Vec::with_capacity(span.len()),
            odd: Vec::new(),
            in_order: true,
        };
        let mut end = 0;
        for (at, c) in (span.start..).zip(commits.get(span.clone()).unwrap_or_default()) {
            let merge = if c.is_merge() { MERGE } else { 0 };
            let on = if self.mainline.holds(at) { ON_MAINLINE } else { 0 };
            out.who.push(self.index.author_of(c).map_or(NONE, |p| p.0));
            out.marks.push(kind_code(c) | merge | on);
            end += u32::from(c.subject_len);
            out.ends.push(end);
            out.in_order &= c.subject().start == last;
            last = c.subject().end;
        }
        let whole = self.index.subjects.get(from..last);
        if !(out.in_order && whole.is_some_and(<[u8]>::is_ascii)) {
            let commits = commits.get(span.clone()).unwrap_or_default();
            let odd = (span.start as u32..).zip(commits);
            let odd = odd.filter(|(_, c)| !self.subject(c).is_ascii());
            out.odd.extend(odd.map(|(at, _)| at));
        }
        out
    }
}

impl Roll {
    fn of(held: &LoadedPack) -> Arc<Roll> {
        held.keep(|| Roll::read(held))
    }

    fn read(held: &LoadedPack) -> Roll {
        let index = &held.pack.index;
        let reader = Reader {
            index,
            mainline: held.mainline(),
        };
        let parts = spread(spans(index.commits.len(), 8_000), |span| reader.read(span));
        let mut before = 0;
        let ends = parts.iter().map(|part| {
            let from = before;
            before += part.ends.last().copied().unwrap_or(0);
            (part.ends.as_slice(), from)
        });
        let mut out = Roll {
            ends: joined(ends, |end, before| end + before),
            who: joined(parts.iter().map(|p| (p.who.as_slice(), ())), |&w, ()| w),
            marks: joined(parts.iter().map(|p| (p.marks.as_slice(), ())), |&m, ()| m),
            copied: None,
            odd: parts.iter().flat_map(|p| &p.odd).copied().collect(),
            odd_texts: Texts::default(),
        };
        if !parts.iter().all(|p| p.in_order) {
            let mut text = Vec::with_capacity(before as usize);
            for c in index.commits.iter() {
                text.extend_from_slice(reader.subject(c));
            }
            out.copied = Some(text);
        }
        for &at in &out.odd {
            if let Some(c) = index.commits.get(at as usize) {
                let text = String::from_utf8_lossy(reader.subject(c));
                out.odd_texts.push(&text.to_lowercase());
            }
        }
        out
    }

    fn start(&self, at: usize) -> usize {
        let end = at.checked_sub(1).and_then(|before| self.ends.get(before));
        end.map_or(0, |&end| end as usize)
    }

    fn text<'r>(&'r self, index: &'r Index) -> &'r [u8] {
        self.copied.as_deref().unwrap_or(&index.subjects)
    }

    pub fn heap_bytes(&self) -> usize {
        (self.who.capacity() + self.ends.capacity() + self.odd.capacity()) * size_of::<u32>()
            + self.marks.capacity()
            + self.copied.as_ref().map_or(0, Vec::capacity)
            + self.odd_texts.heap_bytes()
    }
}

/// Sets or clears the bit of a place.
fn set(words: &mut [u64], at: usize, to: bool) {
    if let Some(word) = words.get_mut(at / 64) {
        let bit = 1u64 << (at % 64);
        *word = if to { *word | bit } else { *word & !bit };
    }
}

/// Clears the bits whose places do not pass.
fn retain(words: &mut [u64], from: usize, mut passes: impl FnMut(usize) -> bool) {
    for (n, word) in words.iter_mut().enumerate() {
        let mut left = *word;
        while left != 0 {
            let bit = left.trailing_zeros() as usize;
            left &= left - 1;
            if !passes(from + n * 64 + bit) {
                *word &= !(1 << bit);
            }
        }
    }
}

/// The part of some places in order that lies in a span.
fn between<'p>(places: &'p [u32], span: &Range<usize>) -> &'p [u32] {
    let from = places.partition_point(|&p| (p as usize) < span.start);
    let to = places.partition_point(|&p| (p as usize) < span.end);
    places.get(from..to).unwrap_or_default()
}

/// A word looked for in the subjects: itself and the odd subjects that hold it.
struct Said {
    word: Vec<u8>,
    odd: Vec<u32>,
}

impl Said {
    fn of(roll: &Roll, word: &str) -> Said {
        let word = word.as_bytes().to_vec();
        let odd = roll.odd_texts.holding(&word);
        Said {
            odd: odd
                .into_iter()
                .filter_map(|n| roll.odd.get(n as usize).copied())
                .collect(),
            word,
        }
    }

    /// The commits of a span whose subjects hold the word.
    fn hits(&self, roll: &Roll, index: &Index, span: &Range<usize>) -> [u64; SPAN] {
        let mut out = [0u64; SPAN];
        if self.word.is_ascii() {
            let base = roll.start(span.start);
            let text = roll.text(index).get(base..roll.start(span.end));
            let mut at = span.start;
            each_match(text.unwrap_or_default(), &self.word, |found| {
                let found = base + found;
                while roll.start(at + 1) <= found {
                    at += 1;
                }
                if found + self.word.len() <= roll.start(at + 1) {
                    set(&mut out, at - span.start, true);
                }
            });
        }
        for &at in between(&roll.odd, span) {
            set(&mut out, at as usize - span.start, false);
        }
        for &at in between(&self.odd, span) {
            set(&mut out, at as usize - span.start, true);
        }
        out
    }
}

/// A word of a search: a commit has it in its subject, at the start of its sha, or in the name or login of who made it.
struct Word {
    said: Said,
    shas: Vec<u32>,
    people: Vec<bool>,
    nobody: bool,
}

impl Word {
    fn of(held: &LoadedPack, roll: &Roll, word: &str) -> Word {
        let index = &held.pack.index;
        let names = Names::of(held);
        let named = names.0.holding(word.as_bytes());
        let mut people = vec![
            false;
            if named.is_empty() {
                0
            } else {
                index.authors.len()
            }
        ];
        for person in named {
            if let Some(slot) = people.get_mut(person as usize) {
                *slot = true;
            }
        }
        let shas = if is_hash_start(word) {
            let starts = held.facts().starts(index);
            starts.named(index, word).map(|at| at as u32).collect()
        } else {
            Vec::new()
        };
        Word {
            said: Said::of(roll, word),
            shas,
            people,
            nobody: NOBODY.contains(word),
        }
    }

    fn keep(&self, roll: &Roll, index: &Index, span: &Range<usize>, alive: &mut [u64]) {
        let mut hits = self.said.hits(roll, index, span);
        for &at in between(&self.shas, span) {
            set(&mut hits, at as usize - span.start, true);
        }
        let by_name = self.nobody || !self.people.is_empty();
        for (n, (alive, hits)) in alive.iter_mut().zip(hits).enumerate() {
            let mut left = if by_name { *alive & !hits } else { 0 };
            *alive &= hits;
            while left != 0 {
                let bit = left.trailing_zeros() as usize;
                left &= left - 1;
                let who = roll.who.get(span.start + n * 64 + bit).copied();
                let named = match who {
                    Some(who) if who != NONE => self.people.get(who as usize) == Some(&true),
                    _ => self.nobody,
                };
                *alive |= u64::from(named) << bit;
            }
        }
    }
}

/// The parts of a query that a commit's columns answer.
struct Asked<'q> {
    who: Option<u32>,
    mask: u8,
    marks: u8,
    times: Option<&'q CommitQuery>,
    clock: i64,
    scope: Option<(String, Option<Said>)>,
}

/// A whole number a query gives as JavaScript's numbers are, when it is one of `u32`'s.
fn exact(n: f64) -> Option<u32> {
    let whole = n.fract() == 0.0 && (0.0..=f64::from(u32::MAX)).contains(&n);
    whole.then_some(n as u32)
}

impl<'q> Asked<'q> {
    fn of(held: &LoadedPack, roll: &Roll, q: &'q CommitQuery) -> Asked<'q> {
        let (mut mask, mut marks) = (0, 0);
        let mut want = |bits: u8, to: u8| {
            mask |= bits;
            marks |= to;
        };
        if let Some(kind) = q.kind {
            match exact(kind).filter(|&k| k < u32::from(MERGE)) {
                Some(kind) => want(MERGE - 1, kind as u8),
                None => want(NEVER, NEVER),
            }
        }
        if q.merges == Some(0.0) {
            want(MERGE, 0);
        }
        if let Some(on) = q.mainline {
            want(ON_MAINLINE, if on != 0.0 { ON_MAINLINE } else { 0 });
        }
        let who = q.person.map(|p| match exact(p) {
            Some(who) => who,
            None if p == -1.0 => NONE,
            None => {
                want(NEVER, NEVER);
                NONE
            }
        });
        let days = q.since.is_some() || q.until.is_some();
        let hours = q.weekday.is_some() || q.hour.is_some();
        let timed = days || hours || q.from.is_some() || q.to.is_some();
        let offset = if days {
            held.facts().track(&held.pack.index).offset
        } else {
            None
        };
        Asked {
            who,
            mask,
            marks,
            times: timed.then_some(q),
            clock: i64::from(offset.unwrap_or(0)) * 60,
            scope: q.scope.as_deref().map(|scope| {
                let scope = scope.to_lowercase();
                let said = scope.is_ascii().then(|| Said::of(roll, &scope));
                (scope, said)
            }),
        }
    }

    fn keep(&self, roll: &Roll, index: &Index, span: &Range<usize>, alive: &mut [u64]) {
        if self.who.is_some() || self.mask != 0 {
            retain(alive, span.start, |at| {
                let marks = roll.marks.get(at).copied().unwrap_or(0);
                marks & self.mask == self.marks
                    && self.who.is_none_or(|w| roll.who.get(at) == Some(&w))
            });
        }
        if let Some(q) = self.times {
            retain(alive, span.start, |at| {
                let commit = index.commits.get(at);
                commit.is_some_and(|c| in_time(q, c, self.clock))
            });
        }
        if let Some((scope, said)) = &self.scope {
            if let Some(said) = said.as_ref().filter(|s| !s.word.is_empty()) {
                let hits = said.hits(roll, index, span);
                for (alive, hits) in alive.iter_mut().zip(hits) {
                    *alive &= hits;
                }
            }
            retain(alive, span.start, |at| {
                let subject = index.commits.get(at).map(|c| index.subject_of(c));
                subject.and_then(commitscape_core::scope_of).as_ref() == Some(scope)
            });
        }
    }
}

fn in_time(q: &CommitQuery, c: &CommitMeta, clock: i64) -> bool {
    let time = c.time + i64::from(c.author_delta);
    let local = time + i64::from(c.offset_minutes) * 60;
    let day = local.div_euclid(DAY);
    let landed = (c.time + clock).div_euclid(DAY);
    q.from.is_none_or(|f| time as f64 >= f)
        && q.to.is_none_or(|t| time as f64 <= t)
        && q.since.is_none_or(|s| landed as f64 >= s)
        && q.until.is_none_or(|u| landed as f64 <= u)
        && q.weekday.is_none_or(|w| ((day + 3) % 7) as f64 == w)
        && q.hour
            .is_none_or(|h| (local % DAY).div_euclid(HOUR) as f64 == h)
}

/// The commits that match a query, words and all: of every commit, or of those `within`, and only those `said` names when it names some.
pub fn matching(
    held: &LoadedPack,
    query: &CommitQuery,
    words: &[String],
    within: Option<&Marked>,
    said: Option<&HashSet<Oid>>,
) -> Marked {
    let index = &held.pack.index;
    let commits = index.commits.len();
    let all = || Marked::all(commits);
    let plain = CommitQuery {
        limit: query.limit,
        q: query.q.clone(),
        ..CommitQuery::default()
    };
    if *query == plain && words.is_empty() && said.is_none() {
        return within.cloned().unwrap_or_else(all);
    }
    let roll = Roll::of(held);
    let asked = Asked::of(held, &roll, query);
    let words: Vec<Word> = words.iter().map(|w| Word::of(held, &roll, w)).collect();
    let mut found = within.cloned().unwrap_or_else(all).into_words();
    found
        .par_chunks_mut(SPAN)
        .enumerate()
        .for_each(|(n, alive)| {
            let from = n * SPAN * 64;
            let span = from..(from + SPAN * 64).min(commits);
            let left = |alive: &[u64]| alive.iter().any(|&w| w != 0);
            asked.keep(&roll, index, &span, alive);
            for word in &words {
                if left(alive) {
                    word.keep(&roll, index, &span, alive);
                }
            }
            if let Some(said) = said {
                retain(alive, from, |at| {
                    index.commits.get(at).is_some_and(|c| said.contains(&c.id))
                });
            }
        });
    Marked::of(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plain(text: &str, word: &str) -> Vec<usize> {
        let (text, word) = (text.to_ascii_lowercase(), word.as_bytes());
        (0..text.len())
            .filter(|&at| text.as_bytes().get(at..at + word.len()) == Some(word))
            .collect()
    }

    fn found(text: &str, word: &str) -> Vec<usize> {
        let mut out = Vec::new();
        each_match(text.as_bytes(), word.as_bytes(), |at| out.push(at));
        out
    }

    #[test]
    fn a_word_is_found_wherever_a_plain_look_finds_it() {
        let mut texts = vec![
            String::new(),
            "f".into(),
            "Fix".into(),
            "a fix. FIX!fix".into(),
        ];
        let mut state = 11u64;
        for len in [63usize, 64, 65, 127, 128, 129, 1_000] {
            texts.push(
                (0..len)
                    .map(|_| {
                        state = state
                            .wrapping_mul(6_364_136_223_846_793_005)
                            .wrapping_add(1);
                        let letters = b"fFiIxX\xc3@`{[ ";
                        let at = (state >> 33) as usize % letters.len();
                        char::from(letters.get(at).copied().unwrap_or(b' '))
                    })
                    .collect(),
            );
        }
        for text in &texts {
            for word in ["f", "fi", "fix", "x", "`f", "[", "\u{c3}", "nowhere at all"] {
                assert_eq!(found(text, word), plain(text, word), "{word} in {text}");
            }
        }
    }

    #[test]
    fn the_texts_that_hold_a_word_are_named_once_and_in_order() {
        let mut texts = Texts::default();
        for text in ["fix the fix", "", "nothing", "a fi", "x fix"] {
            texts.push(text);
        }
        assert_eq!(texts.holding(b"fix"), [0, 4]);
        assert_eq!(texts.holding(b"nothing"), [2]);
        assert_eq!(texts.holding(b"never"), [] as [u32; 0]);
    }

    #[test]
    fn numbers_a_query_gives_are_whole_or_match_nothing() {
        assert_eq!(exact(7.0), Some(7));
        assert_eq!(exact(4_294_967_295.0), Some(NONE));
        assert_eq!(
            (exact(7.5), exact(-1.0), exact(f64::NAN)),
            (None, None, None)
        );
    }
}
