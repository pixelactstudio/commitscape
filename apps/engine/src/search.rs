use std::cmp::Reverse;
use std::collections::HashSet;
use std::ops::Range;
use std::sync::{Arc, OnceLock};

use commitscape_core::{AuthorId, CommitMeta, Index, Oid};
use commitscape_metrics::facts::{Track, NONE};
use commitscape_metrics::spread::beside;
use rayon::prelude::*;

use crate::commits::{is_hash_start, CommitQuery, HOUR};
use crate::loaded::LoadedPack;
use crate::view::{kind_code, mark, Marked, DAY};

const BLOCK: usize = 64;

const SPAN: usize = 32;

const TEXTS: usize = 256;

const SAID: u8 = 1;

const ODD: u8 = 2;

const NOBODY: &str = "someone unknown ";

type Hits = [u64; SPAN];

fn each_match(text: &[u8], word: &[u8], mut tell: impl FnMut(usize, bool)) {
    let (Some(&first), Some(&last)) = (word.first(), word.last()) else {
        return;
    };
    let either = |b: u8| if b.is_ascii_lowercase() { 0x20 } else { 0 };
    let (soft_first, soft_last) = (either(first), either(last));
    let flag = |a: u8, b: u8| {
        let starts = (a | soft_first == first) & (b | soft_last == last);
        u8::from(starts) | ((a >> 7) << 1)
    };
    let mut told = |at: usize, flag: u8| {
        if flag & ODD != 0 {
            tell(at, false);
        }
        let here = || text.get(at..at + word.len());
        if flag & SAID != 0 && here().is_some_and(|t| t.eq_ignore_ascii_case(word)) {
            tell(at, true);
        }
    };
    let many = (text.len() + 1).saturating_sub(word.len());
    let (heads, rest) = text.split_at(many);
    let tails = text.get(word.len() - 1..).unwrap_or_default();
    let (head_blocks, head_rest) = heads.as_chunks::<BLOCK>();
    let (tail_blocks, tail_rest) = tails.as_chunks::<BLOCK>();
    for (n, (heads, tails)) in head_blocks.iter().zip(tail_blocks).enumerate() {
        let mut flags = [0u8; BLOCK];
        for (slot, (&a, &b)) in flags.iter_mut().zip(heads.iter().zip(tails)) {
            *slot = flag(a, b);
        }
        if flags.iter().fold(0, |any, &flag| any | flag) == 0 {
            continue;
        }
        let (eights, _) = flags.as_chunks::<8>();
        for (k, eight) in eights.iter().enumerate() {
            let mut left = u64::from_le_bytes(*eight);
            while left != 0 {
                let byte = left.trailing_zeros() / 8;
                let at = n * BLOCK + k * 8 + byte as usize;
                told(at, (left >> (byte * 8)) as u8);
                left &= !(0xff << (byte * 8));
            }
        }
    }
    let from = head_blocks.len() * BLOCK;
    for (at, (&a, &b)) in (from..).zip(head_rest.iter().zip(tail_rest)) {
        told(at, flag(a, b));
    }
    for (at, &a) in (many..).zip(rest) {
        told(at, flag(a, 0) & ODD);
    }
}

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

    fn holding(&self, word: &[u8]) -> Vec<u32> {
        let mut out: Vec<u32> = Vec::new();
        let mut at = 0;
        each_match(&self.bytes, word, |found, is_said| {
            if !is_said {
                return;
            }
            while self.ends.get(at).is_some_and(|&end| end as usize <= found) {
                at += 1;
            }
            if out.last() != Some(&(at as u32)) {
                out.push(at as u32);
            }
        });
        out
    }
}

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

fn set(words: &mut [u64], at: usize, to: bool) {
    if let Some(word) = words.get_mut(at / 64) {
        let bit = 1u64 << (at % 64);
        *word = if to { *word | bit } else { *word & !bit };
    }
}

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

fn between<'p>(places: &'p [u32], span: &Range<usize>) -> &'p [u32] {
    let from = places.partition_point(|&p| (p as usize) < span.start);
    let to = places.partition_point(|&p| (p as usize) < span.end);
    places.get(from..to).unwrap_or_default()
}

fn in_order(commits: &[CommitMeta]) -> Option<Range<usize>> {
    let start = commits.first()?.subject().start;
    let mut last = start;
    let in_order = commits.iter().fold(true, |in_order, c| {
        let own = c.subject();
        let follows = own.start == last;
        last = own.end;
        in_order & follows
    });
    in_order.then_some(start..last)
}

struct Blocks(Vec<OnceLock<Option<Range<usize>>>>);

impl Blocks {
    fn of(held: &LoadedPack) -> Arc<Blocks> {
        held.keep(|| {
            let blocks = held.pack.index.commits.len().div_ceil(TEXTS);
            Blocks((0..blocks).map(|_| OnceLock::new()).collect())
        })
    }

    fn text(&self, block: usize, commits: &[CommitMeta]) -> Option<Range<usize>> {
        let known = self.0.get(block)?.get_or_init(|| in_order(commits));
        known.clone()
    }
}

fn said_in(index: &Index, blocks: &Blocks, word: &str, span: &Range<usize>) -> Hits {
    let mut out = [0; SPAN];
    let mut odd: Vec<usize> = Vec::new();
    let all = index.commits.get(span.clone()).unwrap_or_default();
    for (n, commits) in all.chunks(TEXTS).enumerate() {
        let from = n * TEXTS;
        let own = blocks.text(span.start / TEXTS + n, commits);
        let start = own.as_ref().map_or(0, |own| own.start);
        let Some(text) = own.and_then(|own| index.subjects.get(own)) else {
            odd.extend(from..from + commits.len());
            continue;
        };
        let end = |at: usize| {
            let own = commits.get(at);
            own.map_or(usize::MAX, |c| c.subject().end - start)
        };
        let mut at = 0;
        each_match(text, word.as_bytes(), |place, is_said| {
            while end(at) <= place {
                at += 1;
            }
            if !is_said {
                if odd.last() != Some(&(from + at)) {
                    odd.push(from + at);
                }
            } else if place + word.len() <= end(at) {
                set(&mut out, from + at, true);
            }
        });
    }
    for at in odd {
        let subject = all.get(at).and_then(|c| index.subjects.get(c.subject()));
        let text = String::from_utf8_lossy(subject.unwrap_or_default());
        set(&mut out, at, text.to_lowercase().contains(word));
    }
    out
}

struct Word {
    shas: Vec<u32>,
    people: Vec<bool>,
    nobody: bool,
}

impl Word {
    fn of(held: &LoadedPack, word: &str) -> Word {
        let index = &held.pack.index;
        let named = Names::of(held).0.holding(word.as_bytes());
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
            shas,
            people,
            nobody: NOBODY.contains(word),
        }
    }

    fn keep(&self, index: &Index, span: &Range<usize>, mut hits: Hits, alive: &mut [u64]) {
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
                let commit = index.commits.get(span.start + n * 64 + bit);
                let named = match commit.and_then(|c| index.author_of(c)) {
                    Some(who) => self.people.get(who.idx()) == Some(&true),
                    None => self.nobody,
                };
                *alive |= u64::from(named) << bit;
            }
        }
    }
}

enum By {
    Anyone,
    Nobody,
    One(AuthorId),
    Never,
}

struct Asked<'q> {
    q: &'q CommitQuery,
    by: By,
    kind: Option<u8>,
    clock: i64,
    scope: Option<String>,
}

fn exact(n: f64) -> Option<u32> {
    let whole = n.fract() == 0.0 && (0.0..=f64::from(u32::MAX)).contains(&n);
    whole.then_some(n as u32)
}

impl<'q> Asked<'q> {
    fn of(held: &LoadedPack, q: &'q CommitQuery) -> Asked<'q> {
        let mut by = match q.person.map(|p| (p, exact(p))) {
            None => By::Anyone,
            Some((_, Some(who))) if who != NONE => By::One(AuthorId(who)),
            Some((p, who)) if who.is_some() || p == -1.0 => By::Nobody,
            Some(_) => By::Never,
        };
        let kind = q
            .kind
            .map(|kind| exact(kind).and_then(|k| u8::try_from(k).ok()));
        if kind == Some(None) {
            by = By::Never;
        }
        let days = q.since.is_some() || q.until.is_some();
        let offset = if days {
            held.facts().track(&held.pack.index).offset
        } else {
            None
        };
        Asked {
            q,
            by,
            kind: kind.flatten(),
            clock: i64::from(offset.unwrap_or(0)) * 60,
            scope: q.scope.as_ref().map(|scope| scope.to_lowercase()),
        }
    }

    fn among(&self, held: &LoadedPack, within: Option<&Marked>) -> Vec<u64> {
        let all = || Marked::all(held.pack.index.commits.len());
        let mut out = within.cloned().unwrap_or_else(all).into_words();
        match self.by {
            By::Anyone | By::Nobody => {}
            By::One(who) => {
                let theirs = made_by(held, who);
                for (word, own) in out.iter_mut().zip(theirs) {
                    *word &= own;
                }
            }
            By::Never => out.fill(0),
        }
        out
    }

    fn keep(&self, held: &LoadedPack, blocks: &Blocks, span: &Range<usize>, alive: &mut [u64]) {
        let (index, q, mainline) = (&held.pack.index, self.q, held.mainline());
        let nobody = matches!(self.by, By::Nobody);
        let timed = [q.from, q.to, q.since, q.until, q.weekday, q.hour];
        let timed = timed.iter().any(Option::is_some);
        let merges = q.merges != Some(0.0);
        if nobody || timed || !merges || self.kind.is_some() || q.mainline.is_some() {
            retain(alive, span.start, |at| {
                index.commits.get(at).is_some_and(|c| {
                    self.kind.is_none_or(|kind| kind == kind_code(c))
                        && (merges || !c.is_merge())
                        && q.mainline
                            .is_none_or(|on| (on != 0.0) == mainline.holds(at))
                        && (!nobody || index.author_of(c).is_none())
                        && (!timed || in_time(q, c, self.clock))
                })
            });
        }
        if let Some(scope) = &self.scope {
            if scope.is_ascii() && !scope.is_empty() {
                let hits = said_in(index, blocks, scope, span);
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

fn made_by(held: &LoadedPack, who: AuthorId) -> Vec<u64> {
    let index = &held.pack.index;
    let (track, by_author) = (held.facts().track(index), held.facts().by_author(index));
    let mut out = vec![0; index.commits.len().div_ceil(64)];
    for &position in by_author.of(who.idx()) {
        if let Some(&at) = track.at.get(position as usize) {
            mark(&mut out, at);
        }
    }
    let others = track.merges.iter().chain(&track.off);
    for &(at, author) in others.chain(&track.off_merges) {
        if Track::author(author) == Some(who) {
            mark(&mut out, at);
        }
    }
    out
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
    let asked = Asked::of(held, query);
    let blocks = Blocks::of(held);
    let mut words: Vec<&str> = words.iter().map(String::as_str).collect();
    words.sort_by_key(|word| Reverse(word.len()));
    let mut found = asked.among(held, within);
    let span_of = |n: usize| n * SPAN * 64..((n + 1) * SPAN * 64).min(commits);
    let is_left = |alive: &[u64]| alive.iter().any(|&w| w != 0);
    let look = |(n, alive): (usize, &mut [u64])| {
        let span = span_of(n);
        asked.keep(held, &blocks, &span, alive);
        let longest = words.first().filter(|_| is_left(alive));
        longest.map(|word| said_in(index, &blocks, word, &span))
    };
    let (named, hits) = beside(
        commits,
        || words.iter().map(|w| Word::of(held, w)).collect::<Vec<_>>(),
        || {
            let spans = found.par_chunks_mut(SPAN).enumerate();
            spans.map(look).collect::<Vec<_>>()
        },
    );
    let spans = found.par_chunks_mut(SPAN).zip(hits).enumerate();
    spans.for_each(|(n, (alive, mut longest))| {
        let span = span_of(n);
        for (word, named) in words.iter().zip(&named) {
            if !is_left(alive) {
                return;
            }
            let known = longest.take();
            let hits = known.unwrap_or_else(|| said_in(index, &blocks, word, &span));
            named.keep(index, &span, hits, alive);
        }
        if let Some(said) = said {
            retain(alive, span.start, |at| {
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
        let (mut out, mut odd, mut last) = (Vec::new(), Vec::new(), 0);
        each_match(text.as_bytes(), word.as_bytes(), |at, is_said| {
            assert!(at >= last, "told in the order of the text");
            last = at;
            if is_said { &mut out } else { &mut odd }.push(at);
        });
        let bytes = text.bytes().enumerate();
        let not_ascii: Vec<usize> = bytes
            .filter(|(_, b)| *b >= 0x80)
            .map(|(at, _)| at)
            .collect();
        assert_eq!(odd, not_ascii, "{word} in {text}");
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
