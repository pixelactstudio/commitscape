use std::ops::Range;

use commitscape_core::{read_subject, Index, KindBy};

use super::postings::pieces;
use super::track::Track;
use crate::quick::QuickMap;
use crate::spread::spread;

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
        let mut parts = spread(pieces(track.len()), |span| part(index, track, span)).into_iter();
        let (mut out, mut scopes) = parts.next().unwrap_or_default();
        let left = track.len().saturating_sub(out.by.len());
        out.by.reserve_exact(left);
        out.scope.reserve_exact(left);
        for (own, theirs) in parts {
            let numbers: Vec<u32> = theirs.named.iter().map(|s| scopes.number(s)).collect();
            out.by.extend_from_slice(&own.by);
            out.scope.extend(own.scope.iter().map(|&n| {
                n.checked_sub(1)
                    .and_then(|n| numbers.get(n as usize).copied())
                    .unwrap_or(0)
            }));
        }
        out.scopes = scopes.named;
        out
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

fn part(index: &Index, track: &Track, span: Range<usize>) -> (Subjects, Scopes) {
    let mut out = Subjects {
        by: Vec::with_capacity(span.len()),
        scope: Vec::with_capacity(span.len()),
        scopes: Vec::new(),
    };
    let mut scopes = Scopes::default();
    for p in span {
        let (by, scope) = match track.commit(index, p) {
            Some(c) => {
                let read = read_subject(index.subject_of(c));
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
    (out, scopes)
}
