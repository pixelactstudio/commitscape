use std::borrow::Cow;
use std::cmp::Ordering;
use std::collections::HashSet;
use std::ops::Range;
use std::sync::{Arc, OnceLock};

use commitscape_core::{AuthorId, CommitMeta, FileChange, FileId, HeadFile, Index};
use commitscape_metrics::facts::{aside, Facts, Track, NONE};
use commitscape_metrics::quick::Few;
use commitscape_metrics::spread::{spans, spread};
use commitscape_metrics::Options;
use rayon::prelude::*;

pub const DAY: i64 = 86_400;

pub const OTHER: u8 = 10;

const MAINTAINER_DAYS: i64 = 90;

const MAINTAINER_COMMITS: u32 = 3;

const MARKED_PIECE: usize = 512;

const COMMITS_PIECE: usize = 20_000;

/// What the Site's in-memory view of a Stored Index held beside its columns, each made the first time it is read: the row of each file, the files at HEAD whose path a newer file had too, and who the Maintainers are.
pub struct View {
    facts: Arc<Facts>,
    anchor: i64,
    rows: OnceLock<Vec<u32>>,
    overtaken: OnceLock<Vec<u32>>,
    maintainers: OnceLock<HashSet<AuthorId>>,
}

/// Some commits by their places in `index.commits`.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Marked {
    words: Vec<u64>,
    many: usize,
}

impl Marked {
    /// The commits whose bits are set, 64 to a word, the first commit's the lowest of the first.
    pub fn of(words: Vec<u64>) -> Marked {
        let many = words.iter().map(|w| w.count_ones() as usize).sum();
        Marked { words, many }
    }

    /// The first `many` commits.
    pub fn all(many: usize) -> Marked {
        let mut words = vec![u64::MAX; many.div_ceil(64)];
        if let Some(last) = words.last_mut().filter(|_| many % 64 != 0) {
            *last = (1 << (many % 64)) - 1;
        }
        Marked { words, many }
    }

    pub fn into_words(self) -> Vec<u64> {
        self.words
    }

    pub fn len(&self) -> usize {
        self.many
    }

    pub fn is_empty(&self) -> bool {
        self.many == 0
    }

    /// The commits, newest first, leaving out the first `skipped` of them.
    pub fn newest(&self, skipped: usize) -> impl Iterator<Item = u32> + '_ {
        let mut left = skipped;
        let mut from = self.words.len();
        while let Some(word) = from.checked_sub(1).and_then(|n| self.words.get(n)) {
            let here = word.count_ones() as usize;
            if here > left {
                break;
            }
            left -= here;
            from -= 1;
        }
        (0..from)
            .rev()
            .flat_map(move |n| {
                let mut word = self.words.get(n).copied().unwrap_or(0);
                std::iter::from_fn(move || {
                    let bit = 63u32.checked_sub(word.leading_zeros())?;
                    word &= !(1 << bit);
                    Some(n as u32 * 64 + bit)
                })
            })
            .skip(left)
    }

    pub fn heap_bytes(&self) -> usize {
        self.words.capacity() * size_of::<u64>()
    }
}

/// Sets the bit of a commit, as `Marked::of` reads them.
pub fn mark(words: &mut [u64], at: u32) {
    if let Some(word) = words.get_mut(at as usize / 64) {
        *word |= 1 << (at % 64);
    }
}

/// A file's path now, or the path it had when it was deleted.
pub fn path_of(index: &Index, file: FileId) -> Cow<'_, str> {
    index
        .paths
        .path(file)
        .map(String::from_utf8_lossy)
        .unwrap_or_default()
}

/// Compares two strings as JavaScript does, by UTF-16 code unit.
pub fn compare_text(a: &str, b: &str) -> Ordering {
    commitscape_metrics::compare_text(a.as_bytes(), b.as_bytes())
}

/// Whether a commit counts: not a Merge Commit and not a Bulk Commit.
pub fn counts(options: &Options, c: &CommitMeta) -> bool {
    !c.is_merge() && !options.is_bulk(c)
}

/// A commit's Commit Kind as the Stored Index numbers it: its place in `CommitKind::EVERY`.
pub fn kind_code(c: &CommitMeta) -> u8 {
    c.kind as u8
}

/// Who made a commit, unless it was a Bot.
pub fn person_of(index: &Index, c: &CommitMeta) -> Option<AuthorId> {
    index.author_of(c).filter(|p| !index.authors.is_bot(*p))
}

/// Lines added and removed, or None where they were not counted.
pub type Lines = Option<(u64, u64)>;

/// Two counts of lines together: None only when neither was counted.
pub fn joined(x: Lines, y: Lines) -> Lines {
    match (x, y) {
        (Some((a, r)), Some((b, s))) => Some((a + b, r + s)),
        (one, other) => one.or(other),
    }
}

/// The lines a commit added and removed in the files wanted: None when it changed some and none of them was counted (a Bulk Commit, lockfiles, Generated Files, binary files).
pub fn lines_of(index: &Index, c: &CommitMeta, wanted: impl Fn(FileId) -> bool) -> Lines {
    index
        .changes_of(c)
        .iter()
        .filter(|ch| wanted(ch.file))
        .map(|ch| {
            ch.lines()
                .map(|l| (u64::from(l.added), u64::from(l.removed)))
        })
        .reduce(joined)
        .unwrap_or(Some((0, 0)))
}

fn rows_of(index: &Index) -> Vec<u32> {
    let mut rows = vec![NONE; index.paths.len()];
    for (row, h) in (0u32..).zip(&index.head) {
        if let Some(slot) = rows.get_mut(h.file.idx()) {
            *slot = row;
        }
    }
    rows
}

fn overtaken_of(index: &Index) -> Vec<u32> {
    let mut newest: Vec<u32> = Vec::new();
    for f in 0..index.paths.len() as u32 {
        let Some(path) = index.paths.path_id(FileId(f)) else {
            continue;
        };
        if path.idx() >= newest.len() {
            newest.resize(path.idx() + 1, NONE);
        }
        if let Some(slot) = newest.get_mut(path.idx()) {
            *slot = f;
        }
    }
    let is_overtaken = |f: &u32| {
        let path = index.paths.path_id(FileId(*f));
        path.is_some_and(|p| newest.get(p.idx()) != Some(f))
    };
    let mut overtaken: Vec<u32> = index.head.iter().map(|h| h.file.0).collect();
    overtaken.retain(is_overtaken);
    overtaken.sort_unstable();
    overtaken
}

impl View {
    /// The view of an Index whose Mainline has these Facts, on a Report clock that stands at `anchor`.
    pub fn of(facts: Arc<Facts>, anchor: i64) -> View {
        View {
            facts,
            anchor,
            rows: OnceLock::new(),
            overtaken: OnceLock::new(),
            maintainers: OnceLock::new(),
        }
    }

    /// The rows of HEAD in the order of their paths.
    pub fn order(&self, index: &Index) -> &[u32] {
        &self.facts.listing(index).rows
    }

    /// Makes what the view keeps, if nobody has, without anyone ever waiting for it; the commits of the Facts must be made already. For work nobody asked for.
    pub fn ready_aside(&self, index: &Index) {
        aside(&self.maintainers, || self.read_maintainers(index));
        aside(&self.rows, || rows_of(index));
        aside(&self.overtaken, || overtaken_of(index));
    }

    /// Who the Maintainers are.
    pub fn maintainers(&self, index: &Index) -> &HashSet<AuthorId> {
        self.maintainers
            .get_or_init(|| self.read_maintainers(index))
    }

    fn read_maintainers(&self, index: &Index) -> HashSet<AuthorId> {
        maintainers(index, self.facts.track(index), self.anchor)
    }

    fn is_overtaken(&self, index: &Index, file: FileId) -> bool {
        let overtaken = self.overtaken.get_or_init(|| overtaken_of(index));
        overtaken.binary_search(&file.0).is_ok()
    }

    /// The file whose path is `path` when it is at HEAD; None when a newer file had that path too and is not there.
    pub fn live_file(&self, index: &Index, path: &str) -> Option<FileId> {
        let one = std::slice::from_ref(&path);
        let head = if path.contains(char::REPLACEMENT_CHARACTER) {
            self.head(index, files_named(index, one).first().copied().flatten()?)
        } else {
            index.head.get(self.row_named(index, path)? as usize)
        };
        let file = head?.file;
        (!self.is_overtaken(index, file)).then_some(file)
    }

    fn row_named(&self, index: &Index, path: &str) -> Option<u32> {
        let row = *self.order(index).get(self.first(index, path))?;
        let file = index.head.get(row as usize)?.file;
        (path_of(index, file) == path).then_some(row)
    }

    fn first(&self, index: &Index, key: &str) -> usize {
        self.order(index).partition_point(|&row| {
            let head = index.head.get(row as usize);
            let path = head.and_then(|h| index.paths.path(h.file));
            let path = path.unwrap_or_default();
            commitscape_metrics::compare_text(path, key.as_bytes()) == Ordering::Less
        })
    }

    /// Where the files at HEAD under a path that is empty or ends with a slash are in `order`.
    pub fn range(&self, index: &Index, folder: &str) -> Range<usize> {
        self.first(index, folder)..self.first(index, &format!("{folder}\u{ffff}"))
    }

    /// A file as HEAD has it, if HEAD has it.
    pub fn head<'a>(&self, index: &'a Index, file: FileId) -> Option<&'a HeadFile> {
        let rows = self.rows.get_or_init(|| rows_of(index));
        let row = rows.get(file.idx()).copied()?;
        index.head.get(row as usize)
    }

    /// The files at HEAD that are a path, or are in a folder and everything in it, by path.
    pub fn files_under(&self, index: &Index, path: &str) -> Vec<FileId> {
        let rows = if path.is_empty() || path.ends_with('/') {
            let range = self.range(index, path);
            self.order(index).get(range).unwrap_or_default().to_vec()
        } else {
            self.row_named(index, path).into_iter().collect()
        };
        rows.into_iter()
            .filter_map(|row| index.head.get(row as usize))
            .map(|h| h.file)
            .collect()
    }

    pub fn heap_bytes(&self) -> usize {
        let numbers = [&self.rows, &self.overtaken].into_iter();
        let maintainers = self.maintainers.get().map_or(0, HashSet::capacity);
        numbers
            .filter_map(OnceLock::get)
            .map(Vec::capacity)
            .sum::<usize>()
            * size_of::<u32>()
            + maintainers * size_of::<AuthorId>()
    }
}

/// The newest file that has or had each of some paths.
pub fn files_named(index: &Index, paths: &[&str]) -> Vec<Option<FileId>> {
    let mut out = vec![None; paths.len()];
    let mut wanted: Few<'_, Vec<usize>> = Few::default();
    for (n, path) in paths.iter().enumerate() {
        wanted.entry(path.as_bytes()).push(n);
    }
    let odd = paths
        .iter()
        .any(|p| p.contains(char::REPLACEMENT_CHARACTER));
    for (f, path) in index.paths.iter() {
        let found = if odd {
            wanted.get(String::from_utf8_lossy(path).as_bytes())
        } else {
            wanted.get(path)
        };
        for &n in found.into_iter().flatten() {
            if let Some(slot) = out.get_mut(n) {
                *slot = Some(f);
            }
        }
    }
    out
}

/// Some files, to ask of any whether it is among them.
pub struct Among(Vec<bool>);

impl Among {
    pub fn of(index: &Index, files: &[FileId]) -> Among {
        let mut out = vec![false; index.paths.len()];
        for f in files {
            if let Some(slot) = out.get_mut(f.idx()) {
                *slot = true;
            }
        }
        Among(out)
    }

    pub fn has(&self, file: FileId) -> bool {
        self.0.get(file.idx()).copied().unwrap_or(false)
    }

    fn is_in(&self, changes: &[FileChange]) -> bool {
        changes.iter().any(|c| self.has(c.file))
    }
}

/// The commits that touched a path at HEAD, or a folder and everything in it, Merge Commits left out, with the files there.
pub struct Under {
    pub files: Vec<FileId>,
    pub on_mainline: Marked,
    anywhere: OnceLock<Marked>,
}

impl Under {
    pub fn of(index: &Index, facts: &Facts, files: Vec<FileId>) -> Under {
        let (track, by_file) = (facts.track(index), facts.by_file(index));
        let none = || vec![0u64; index.commits.len().div_ceil(64)];
        let touches: usize = files.iter().map(|f| by_file.of(f.idx()).len()).sum();
        let parts: Vec<Vec<u64>> = if touches > track.len() {
            let among = Among::of(index, &files);
            spread(spans(track.len(), COMMITS_PIECE), |span| {
                let mut words = none();
                let places = track.at.get(span.clone()).unwrap_or_default();
                for (p, &at) in span.zip(places) {
                    if among.is_in(track.changes(index, p)) {
                        mark(&mut words, at);
                    }
                }
                words
            })
        } else {
            let marked = |files: &[FileId]| {
                let mut words = none();
                for &p in files.iter().flat_map(|f| by_file.of(f.idx())) {
                    if let Some(&at) = track.at.get(p as usize) {
                        mark(&mut words, at);
                    }
                }
                words
            };
            if files.len() <= MARKED_PIECE {
                vec![marked(&files)]
            } else {
                files.par_chunks(MARKED_PIECE).map(marked).collect()
            }
        };
        let mut parts = parts.into_iter();
        let mut words = parts.next().unwrap_or_else(none);
        for part in parts {
            for (word, own) in words.iter_mut().zip(part) {
                *word |= own;
            }
        }
        Under {
            files,
            on_mainline: Marked::of(words),
            anywhere: OnceLock::new(),
        }
    }

    /// Those commits with the ones only other branches reach.
    pub fn anywhere(&self, index: &Index, facts: &Facts) -> &Marked {
        let off = &facts.track(index).off;
        if off.is_empty() || self.files.is_empty() {
            return &self.on_mainline;
        }
        self.anywhere.get_or_init(|| {
            let among = Among::of(index, &self.files);
            let mut words = self.on_mainline.words.clone();
            for &(at, _) in off {
                let changes = index.commits.get(at as usize).map(|c| index.changes_of(c));
                if changes.is_some_and(|all| among.is_in(all)) {
                    mark(&mut words, at);
                }
            }
            Marked::of(words)
        })
    }
}

fn maintainers(index: &Index, track: &Track, anchor: i64) -> HashSet<AuthorId> {
    let recent = track.span(Some(anchor - MAINTAINER_DAYS * DAY + 1), anchor);
    let mut made = vec![0u32; index.authors.len()];
    for &who in track.who.get(recent).unwrap_or_default() {
        if let Some(n) = Track::person(who).and_then(|p| made.get_mut(p.idx())) {
            *n += 1;
        }
    }
    (0u32..)
        .zip(made)
        .filter(|&(_, n)| n >= MAINTAINER_COMMITS)
        .map(|(p, _)| AuthorId(p))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn commit_kinds_are_numbered_by_their_places() {
        for (place, kind) in commitscape_core::CommitKind::EVERY.into_iter().enumerate() {
            assert_eq!(kind as usize, place);
        }
    }

    #[test]
    fn lines_not_counted_are_none_and_never_zero() {
        assert_eq!(joined(None, None), None);
        assert_eq!(joined(None, Some((0, 0))), Some((0, 0)));
        assert_eq!(joined(Some((2, 1)), None), Some((2, 1)));
        assert_eq!(joined(Some((2, 1)), Some((3, 4))), Some((5, 5)));
    }

    #[test]
    fn marked_commits_come_newest_first_from_any_place() {
        let places = [0u32, 1, 63, 64, 130, 131, 190, 321];
        let mut words = vec![0u64; 6];
        for &at in &places {
            mark(&mut words, at);
        }
        let marked = Marked::of(words);
        assert_eq!(marked.len(), places.len());
        let mut newest = places.to_vec();
        newest.reverse();
        for skipped in 0..=places.len() + 1 {
            let found: Vec<u32> = marked.newest(skipped).collect();
            assert_eq!(found, newest.get(skipped..).unwrap_or_default());
        }
        assert_eq!(Marked::default().newest(0).count(), 0);
        for many in [0, 1, 63, 64, 65, 200] {
            let all = Marked::all(many);
            assert_eq!(all, Marked::of(all.clone().into_words()));
            assert_eq!(all.newest(0).count(), many);
        }
    }
}
