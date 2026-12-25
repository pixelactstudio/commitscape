use std::collections::BTreeMap;
use std::ops::Range;

use commitscape_core::{Index, Month, Role};

use super::files::Files;
use super::postings::pieces;
use super::track::Track;
use crate::pulse::Work;
use crate::spread::{joined, spread};

const CLEANUP_LINES: u64 = 500;

const SKIPPED: u16 = 1 << 5;

/// What the files and the Lines Changed of each commit say, by position: the kind of work it is, as a place in `Work::EVERY`, and in `marks` the Roles its files have and whether it has Lines Changed to count (`LINED`: not a Bulk Commit, not blame-ignored, some file counted). Lines are kept as running totals, so those of any span are one subtraction. `cleanups` are the commits that removed 500 lines more than they added, and `spoken` the lines added in each language in each quarter.
#[derive(Debug, Default)]
pub struct Shape {
    pub work: Vec<u8>,
    pub marks: Vec<u8>,
    pub cleanups: Vec<(u32, u64)>,
    added: Vec<u64>,
    removed: Vec<u64>,
    spoken: BTreeMap<(i64, u8), u64>,
    files: Vec<u16>,
}

struct Reader<'i> {
    index: &'i Index,
    track: &'i Track,
    files: &'i [u16],
}

/// The calendar quarter a moment falls in, in UTC, counted from year 0.
pub fn quarter_of(time: i64) -> i64 {
    Month::of(time).0.div_euclid(3)
}

fn quarter_start(quarter: i64) -> i64 {
    Month(quarter * 3).start()
}

fn marked(files: &Files) -> Vec<u16> {
    files
        .role
        .iter()
        .zip(files.skipped.iter().zip(&files.language))
        .map(|(&role, (&skipped, &language))| {
            let skipped = if skipped { SKIPPED } else { 0 };
            u16::from(Shape::mark(role)) | skipped | (u16::from(language) << 8)
        })
        .collect()
}

fn running<'p>(parts: impl Iterator<Item = &'p [u64]>) -> Vec<u64> {
    let mut before = 0;
    let mut pieces = Vec::new();
    let mut parts = parts.peekable();
    while let Some(part) = parts.next() {
        let Some((all, rest)) = part.split_last() else {
            continue;
        };
        let own = if parts.peek().is_some() { rest } else { part };
        pieces.push((own, before));
        before += all;
    }
    joined(pieces.into_iter(), |sum, before| sum + before)
}

impl Reader<'_> {
    fn part(&self, span: Range<usize>) -> Shape {
        let mut out = Shape {
            work: Vec::with_capacity(span.len()),
            marks: Vec::with_capacity(span.len()),
            added: Vec::with_capacity(span.len() + 1),
            removed: Vec::with_capacity(span.len() + 1),
            ..Shape::default()
        };
        let mut spoken = Spoken::default();
        let (mut all_added, mut all_removed) = (0u64, 0u64);
        for p in span {
            out.added.push(all_added);
            out.removed.push(all_removed);
            let changes = self.track.changes(self.index, p);
            spoken.reach(self.track.time.get(p).copied().unwrap_or(0));
            let mut marks = 0u8;
            let mut lined = changes.is_empty();
            let (mut added, mut removed) = (0u64, 0u64);
            for change in changes {
                let file = self.files.get(change.file.idx()).copied();
                marks |= file.map_or(Shape::mark(Role::Code), |f| (f & 0x1f) as u8);
                let Some((file, lines)) = file.filter(|f| f & SKIPPED == 0).zip(change.lines())
                else {
                    continue;
                };
                lined = true;
                added += u64::from(lines.added);
                removed += u64::from(lines.removed);
                spoken.add((file >> 8) as u8, u64::from(lines.added));
            }
            let left_out = self.track.flags.get(p).copied().unwrap_or(0) != 0;
            if lined && !left_out {
                marks |= Shape::LINED;
                all_added += added;
                all_removed += removed;
            }
            let net = removed.saturating_sub(added);
            if net >= CLEANUP_LINES {
                out.cleanups.push((p as u32, net));
            }
            let kind = Track::kind_of(self.track.kind.get(p).copied().unwrap_or(0));
            let roles = Role::EVERY
                .into_iter()
                .filter(|&r| marks & Shape::mark(r) != 0);
            out.work.push(Work::of(roles, kind) as u8);
            out.marks.push(marks);
        }
        out.added.push(all_added);
        out.removed.push(all_removed);
        out.spoken = spoken.done();
        out
    }
}

struct Spoken {
    ends: i64,
    quarter: i64,
    now: Vec<u64>,
    all: BTreeMap<(i64, u8), u64>,
}

impl Default for Spoken {
    fn default() -> Self {
        Spoken {
            ends: i64::MIN,
            quarter: 0,
            now: vec![0; 256],
            all: BTreeMap::new(),
        }
    }
}

impl Spoken {
    fn reach(&mut self, time: i64) {
        if time >= self.ends {
            self.flush();
            self.quarter = quarter_of(time);
            self.ends = quarter_start(self.quarter + 1);
        }
    }

    fn add(&mut self, language: u8, lines: u64) {
        if let Some(n) = self.now.get_mut(usize::from(language)) {
            *n += lines;
        }
    }

    fn flush(&mut self) {
        for (language, lines) in (0u8..=u8::MAX).zip(&mut self.now) {
            if *lines > 0 && language > 0 {
                *self.all.entry((self.quarter, language)).or_default() += *lines;
            }
            *lines = 0;
        }
    }

    fn done(mut self) -> BTreeMap<(i64, u8), u64> {
        self.flush();
        self.all
    }
}

impl Shape {
    pub const LINED: u8 = 1 << 7;

    /// The mark a file's Role leaves on the commits that changed it.
    pub const fn mark(role: Role) -> u8 {
        match role {
            Role::Code => 1,
            Role::Test => 1 << 1,
            Role::Docs => 1 << 2,
            Role::Ci => 1 << 3,
            Role::Dependencies => 1 << 4,
        }
    }

    pub(super) fn read(index: &Index, track: &Track, files: &Files) -> Shape {
        let files = marked(files);
        let reader = Reader {
            index,
            track,
            files: &files,
        };
        let parts = spread(pieces(track.len()), |span| reader.part(span));
        let mut out = Shape {
            work: joined(parts.iter().map(|p| (p.work.as_slice(), ())), |&n, ()| n),
            marks: joined(parts.iter().map(|p| (p.marks.as_slice(), ())), |&n, ()| n),
            added: running(parts.iter().map(|p| p.added.as_slice())),
            removed: running(parts.iter().map(|p| p.removed.as_slice())),
            ..Shape::default()
        };
        for part in parts {
            out.cleanups.extend_from_slice(&part.cleanups);
            for (at, lines) in part.spoken {
                *out.spoken.entry(at).or_default() += lines;
            }
        }
        out.files = files;
        out
    }

    /// The Lines Changed of a span, added and removed, as they are counted for each person.
    pub fn lines_in(&self, span: &Range<usize>) -> (u64, u64) {
        let between = |all: &[u64]| {
            let at = |p: usize| all.get(p).copied().unwrap_or(0);
            at(span.end) - at(span.start)
        };
        (between(&self.added), between(&self.removed))
    }

    /// The Lines Changed of one commit; None when it has none to count.
    pub fn lines_at(&self, position: usize) -> Option<(u64, u64)> {
        let lined = self.marks.get(position)? & Shape::LINED != 0;
        lined.then(|| self.lines_in(&(position..position + 1)))
    }

    /// The commits of a span with Lines Changed to count: each one's position, lines added and lines removed.
    pub fn lined(&self, span: &Range<usize>) -> impl Iterator<Item = (usize, u64, u64)> + '_ {
        let ends = span.start..span.end + 1;
        let added = self.added.get(ends.clone()).unwrap_or_default();
        let removed = self.removed.get(ends).unwrap_or_default();
        let marks = self.marks.get(span.clone()).unwrap_or_default();
        (span.start..)
            .zip(marks)
            .zip(added.iter().zip(added.iter().skip(1)))
            .zip(removed.iter().zip(removed.iter().skip(1)))
            .filter(|(((_, &marks), _), _)| marks & Shape::LINED != 0)
            .map(|(((p, _), (a, b)), (r, s))| (p, b - a, s - r))
    }

    pub(crate) fn spoken_in(
        &self,
        index: &Index,
        track: &Track,
        span: Range<usize>,
    ) -> BTreeMap<(i64, u8), u64> {
        let quarter = |p: usize| track.time.get(p).map(|&t| quarter_of(t));
        let from = |q: i64| track.time.partition_point(|&t| t < quarter_start(q));
        let (Some(first), Some(last)) = (
            quarter(span.start).filter(|_| !span.is_empty()),
            span.end.checked_sub(1).and_then(quarter),
        ) else {
            return BTreeMap::new();
        };
        let whole_from = if from(first) == span.start {
            first
        } else {
            first + 1
        };
        let whole_to = if from(last + 1) == span.end {
            last + 1
        } else {
            last
        };
        let mut edges = Vec::new();
        if whole_from >= whole_to {
            edges.push(span);
        } else {
            edges.push(span.start..from(whole_from).max(span.start));
            edges.push(from(whole_to).min(span.end)..span.end);
        }
        let mut out: BTreeMap<(i64, u8), u64> = if whole_from < whole_to {
            self.spoken
                .range((whole_from, 0)..(whole_to, 0))
                .map(|(&at, &lines)| (at, lines))
                .collect()
        } else {
            BTreeMap::new()
        };
        let reader = Reader {
            index,
            track,
            files: &self.files,
        };
        for edge in edges.into_iter().filter(|e| !e.is_empty()) {
            for (at, lines) in reader.part(edge).spoken {
                *out.entry(at).or_default() += lines;
            }
        }
        out
    }

    pub fn heap_bytes(&self) -> usize {
        self.work.capacity()
            + self.marks.capacity()
            + self.cleanups.capacity() * size_of::<(u32, u64)>()
            + (self.added.capacity() + self.removed.capacity()) * size_of::<u64>()
            + self.files.capacity() * size_of::<u16>()
            + self.spoken.len() * size_of::<((i64, u8), u64)>() * 2
    }
}
