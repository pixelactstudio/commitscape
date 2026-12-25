use std::ops::Range;

use commitscape_core::{read_subject, CommitMeta, Index, KindBy};

use super::postings::pieces;
use super::track::Track;
use crate::quick::QuickMap;
use crate::spread::{joined, spread};

const TEXTS: usize = 512;

/// What each commit's subject says, by position: which step gave its Commit Kind, as a place in `STEPS`, and its scope as a place in `scopes` counted from 1 (0 for none).
#[derive(Debug, Default)]
pub struct Subjects {
    pub by: Vec<u8>,
    pub scope: Vec<u32>,
    pub scopes: Vec<String>,
}

#[derive(Default)]
struct Scopes {
    named: Vec<String>,
    numbered: QuickMap<String, u32>,
    lower: String,
}

impl Scopes {
    fn number(&mut self, scope: &str) -> u32 {
        if let Some(&n) = self.numbered.get(scope) {
            return n;
        }
        self.named.push(scope.to_string());
        let n = self.named.len() as u32;
        self.numbered.insert(scope.to_string(), n);
        n
    }

    fn lowered(&mut self, scope: &str) -> u32 {
        if !scope.is_ascii() {
            return self.number(&scope.to_lowercase());
        }
        if !scope.bytes().any(|b| b.is_ascii_uppercase()) {
            return self.number(scope);
        }
        let mut lower = std::mem::take(&mut self.lower);
        lower.clear();
        lower.push_str(scope);
        lower.make_ascii_lowercase();
        let n = self.number(&lower);
        self.lower = lower;
        n
    }
}

impl Subjects {
    pub const STEPS: [KindBy; 4] = [
        KindBy::Prefix,
        KindBy::Word,
        KindBy::Files,
        KindBy::Unclassified,
    ];

    pub(super) fn read(index: &Index, track: &Track) -> Subjects {
        let parts = spread(pieces(track.len()), |span| part(index, track, span));
        let mut scopes = Scopes::default();
        let numbered = parts.iter().map(|(own, theirs)| {
            let mut numbers = vec![0];
            numbers.extend(theirs.named.iter().map(|s| scopes.number(s)));
            (own.scope.as_slice(), numbers)
        });
        Subjects {
            scope: joined(numbered, |&n, numbers| {
                numbers.get(n as usize).copied().unwrap_or(0)
            }),
            by: joined(parts.iter().map(|(p, _)| (p.by.as_slice(), ())), |&n, ()| n),
            scopes: scopes.named,
        }
    }

    pub fn scope_named(&self, n: u32) -> Option<&str> {
        self.scopes
            .get(n.checked_sub(1)? as usize)
            .map(String::as_str)
    }

    pub fn heap_bytes(&self) -> usize {
        self.by.capacity()
            + self.scope.capacity() * size_of::<u32>()
            + self.scopes.capacity() * size_of::<String>()
            + self.scopes.iter().map(String::capacity).sum::<usize>()
    }
}

struct Texts<'i> {
    index: &'i Index,
    from: usize,
    whole: &'i str,
}

impl<'i> Texts<'i> {
    fn of(index: &'i Index, track: &Track, span: &Range<usize>) -> Texts<'i> {
        let subject = |p: usize| Some(track.commit(index, p)?.subject());
        let first = subject(span.start).map_or(0, |s| s.start);
        let last = span
            .end
            .checked_sub(1)
            .and_then(subject)
            .map_or(0, |s| s.end);
        let whole = index.subjects.get(first..last);
        let whole = whole.and_then(|bytes| std::str::from_utf8(bytes).ok());
        Texts {
            index,
            from: first,
            whole: whole.unwrap_or_default(),
        }
    }

    fn subject_of(&self, c: &CommitMeta) -> &'i str {
        let own = c.subject();
        let here = own
            .start
            .checked_sub(self.from)
            .zip(own.end.checked_sub(self.from));
        here.and_then(|(start, end)| self.whole.get(start..end))
            .unwrap_or_else(|| self.index.subject_of(c))
    }
}

fn part(index: &Index, track: &Track, span: Range<usize>) -> (Subjects, Scopes) {
    let mut out = Subjects {
        by: Vec::with_capacity(span.len()),
        scope: Vec::with_capacity(span.len()),
        scopes: Vec::new(),
    };
    let mut scopes = Scopes::default();
    for from in span.clone().step_by(TEXTS) {
        let here = from..(from + TEXTS).min(span.end);
        let texts = Texts::of(index, track, &here);
        for p in here {
            let (by, scope) = match track.commit(index, p) {
                Some(c) => {
                    let read = read_subject(texts.subject_of(c));
                    let by = read.gave(c.kind);
                    (by, read.scope.map_or(0, |s| scopes.lowered(s)))
                }
                None => (KindBy::Unclassified, 0),
            };
            out.by.push(match by {
                KindBy::Prefix => 0,
                KindBy::Word => 1,
                KindBy::Files => 2,
                KindBy::Unclassified => 3,
            });
            out.scope.push(scope);
        }
    }
    (out, scopes)
}
