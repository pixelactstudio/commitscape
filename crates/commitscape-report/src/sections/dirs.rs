use std::ops::Range;
use std::sync::Arc;

use commitscape_core::{FileId, HeadFile, Index};
use commitscape_metrics::facts::{Named, Nested, Postings, Reach, Renumbered, NONE};
use commitscape_metrics::spread::{beside, spans};
use commitscape_metrics::{first_letters, Analysis};

/// What the files people wrote at HEAD in a folder, at any depth, come to: their code lines, how many they are and when one last changed.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Holds {
    pub lines: u64,
    pub files: u32,
    pub last: Option<i64>,
}

/// Which of the commits that changed a file in a folder, at any depth, are meant: those Churn counts, those of them that changed none further inside, or the Bulk Commits.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Touch {
    Counted,
    Alone,
    Bulk,
}

/// Every folder a file of the history is or was in, generated files and lockfiles aside, by number: 0 is the root, and a folder comes after the one around it. `touched` holds the commits of each `Touch` one after another, each by folder.
pub struct Dirs {
    pub holds: Vec<Holds>,
    touched: Postings,
    around: Vec<u32>,
    of: Vec<u32>,
    named: Vec<Named>,
    kids: Postings,
    walk: Vec<(u32, u32)>,
    written: Postings,
}

fn at<T: Copy + Default>(of: &[T], n: u32) -> T {
    of.get(n as usize).copied().unwrap_or_default()
}

fn is_written(a: &Analysis<'_>, h: &HeadFile) -> bool {
    h.class.is_rankable() && !a.files().is_skipped(h.file)
}

impl Dirs {
    /// The folders of an Index's history, worked out once.
    pub fn of(a: &Analysis<'_>) -> Arc<Dirs> {
        a.facts().keep(|| Dirs::read(a))
    }

    fn read(a: &Analysis<'_>) -> Dirs {
        let (index, files, folders) = (a.index(), a.files(), a.folders());
        let mut around = vec![NONE];
        let mut named = vec![Named::ROOT];
        let mut numbered = Renumbered::of(folders);
        let of = (0..index.paths.len() as u32)
            .map(FileId)
            .map(|f| {
                if files.is_skipped(f) {
                    return NONE;
                }
                numbered.number(folders, folders.of(f), |d, outer| {
                    around.push(outer);
                    named.push(folders.named(d));
                    around.len() as u32 - 1
                })
            })
            .collect();
        let out = Dirs {
            holds: Vec::new(),
            touched: Postings::default(),
            around,
            of,
            named,
            kids: Postings::default(),
            walk: Vec::new(),
            written: Postings::default(),
        };
        let (touched, (kids, walk, written, holds)) = beside(
            a.track().len(),
            || out.touching(a),
            || {
                let kids = out.inside(index);
                let walk = out.walked(&kids);
                let written = out.placed(a, &walk);
                (kids, walk, written, out.holding(a))
            },
        );
        Dirs {
            holds,
            touched,
            kids,
            walk,
            written,
            ..out
        }
    }

    fn inside(&self, index: &Index) -> Postings {
        Postings::gather(
            self.len(),
            spans(self.len(), self.len()),
            || (),
            |(), d, given| given.extend(self.around.get(d).filter(|&&p| p != NONE)),
        )
        .ordered(
            |d| first_letters(self.name(index, d)),
            |x, y| self.name(index, x).cmp(self.name(index, y)),
        )
    }

    fn placed(&self, a: &Analysis<'_>, walk: &[(u32, u32)]) -> Postings {
        let head = &a.index().head;
        Postings::gather(
            self.len(),
            spans(head.len(), 16_000),
            || (),
            |(), row, given| {
                let written = head.get(row).filter(|h| is_written(a, h));
                given.extend(written.map(|h| at(walk, at(&self.of, h.file.0)).0));
            },
        )
    }

    fn holding(&self, a: &Analysis<'_>) -> Vec<Holds> {
        let mut out = vec![Holds::default(); self.len()];
        for h in a.index().head.iter().filter(|h| is_written(a, h)) {
            if let Some(held) = out.get_mut(at(&self.of, h.file.0) as usize) {
                held.files += 1;
                if h.class.is_code() {
                    held.lines += u64::from(h.loc);
                }
                held.last = held.last.max(a.history_of(h.file).map(|x| x.last_touched));
            }
        }
        for d in (1..self.len()).rev() {
            let own = at(&out, d as u32);
            if let Some(around) = self.around.get(d).and_then(|&p| out.get_mut(p as usize)) {
                around.files += own.files;
                around.lines += own.lines;
                around.last = around.last.max(own.last);
            }
        }
        out
    }

    fn walked(&self, kids: &Postings) -> Vec<(u32, u32)> {
        let mut sizes = vec![1u32; self.len()];
        for d in (1..self.len()).rev() {
            let own = at(&sizes, d as u32);
            if let Some(n) = self.around.get(d).and_then(|&p| sizes.get_mut(p as usize)) {
                *n += own;
            }
        }
        let mut out = vec![(0u32, at(&sizes, 0)); self.len()];
        for d in 0..self.len() {
            let mut next = at(&out, d as u32).0 + 1;
            for &kid in kids.of(d) {
                let end = next + at(&sizes, kid);
                if let Some(slot) = out.get_mut(kid as usize) {
                    *slot = (next, end);
                }
                next = end;
            }
        }
        out
    }

    fn key(&self, touch: Touch, d: u32) -> usize {
        touch as usize * self.len() + d as usize
    }

    fn touching(&self, a: &Analysis<'_>) -> Postings {
        let (index, track) = (a.index(), a.track());
        let nested = Nested::of(&self.around);
        let marked = |given: &mut Vec<u32>, from: usize, touch: Touch| {
            let first = self.key(touch, 0) as u32;
            let pushed = given.iter_mut().skip(from);
            pushed.for_each(|d| *d += first);
        };
        Postings::gather(
            self.key(Touch::Bulk, self.len() as u32),
            spans(track.len(), 6_000),
            || Reach::new(&nested),
            |reach, p, given| {
                let changes = track.changes(index, p).iter();
                reach.take(changes.map(|c| self.of.get(c.file.idx()).copied().unwrap_or(NONE)));
                let from = given.len();
                reach.every(given);
                if track.is_counted(p) {
                    let from = given.len();
                    reach.innermost(given);
                    marked(given, from, Touch::Alone);
                } else {
                    marked(given, from, Touch::Bulk);
                }
            },
        )
    }

    /// The commits of a span that changed a file in a folder, at any depth.
    pub fn touched(&self, touch: Touch, d: u32, span: &Range<usize>) -> &[u32] {
        self.touched.within(self.key(touch, d), span)
    }

    pub fn len(&self) -> usize {
        self.around.len()
    }

    /// The path of a folder, with its last slash; empty for the root.
    pub fn path<'i>(&self, index: &'i Index, d: u32) -> &'i [u8] {
        let named = self.named.get(d as usize);
        named.map_or(&[], |n| n.path(index))
    }

    fn name<'i>(&self, index: &'i Index, d: u32) -> &'i [u8] {
        let named = self.named.get(d as usize);
        named.map_or(&[], |n| n.name(index))
    }

    /// The folder a file of the history is or was in; None for a generated file or a lockfile.
    pub fn of_file(&self, file: FileId) -> Option<u32> {
        self.of.get(file.idx()).copied().filter(|&d| d != NONE)
    }

    /// The folders right inside one, by path.
    pub fn kids(&self, d: u32) -> &[u32] {
        self.kids.of(d as usize)
    }

    /// The folders right inside one that hold a file people wrote at HEAD, by path.
    pub fn held_kids(&self, d: u32) -> impl Iterator<Item = u32> + '_ {
        self.kids(d)
            .iter()
            .copied()
            .filter(move |&k| self.is_held(k))
    }

    /// Whether a file people wrote at HEAD is in a folder, at any depth.
    pub fn is_held(&self, d: u32) -> bool {
        self.held(d).files > 0
    }

    pub fn held(&self, d: u32) -> Holds {
        at(&self.holds, d)
    }

    /// The folder around one; None for the root.
    pub fn around(&self, d: u32) -> Option<u32> {
        self.around.get(d as usize).copied().filter(|&p| p != NONE)
    }

    /// A folder and those around it, the root last.
    pub fn up(&self, d: u32) -> impl Iterator<Item = u32> + '_ {
        std::iter::successors(Some(d), move |&d| self.around(d))
    }

    /// Whether a folder is another or is in it, at any depth.
    pub fn is_in(&self, d: u32, outer: u32) -> bool {
        let (from, to) = at(&self.walk, outer);
        let place = at(&self.walk, d).0;
        (from..to).contains(&place)
    }

    /// The folder at a path with its last slash; the root for an empty one.
    pub fn find(&self, index: &Index, path: &[u8]) -> Option<u32> {
        let mut d = 0;
        let mut end = 0;
        while end < path.len() {
            end += path.get(end..)?.iter().position(|&b| b == b'/')? + 1;
            let part = path.get(..end)?;
            let kids = self.kids(d);
            let found = kids.binary_search_by(|&k| self.path(index, k).cmp(part));
            d = found.ok().and_then(|n| kids.get(n).copied())?;
        }
        Some(d)
    }

    /// The files people wrote at HEAD: Source files and prose, lockfiles aside.
    pub fn written<'d, 'i>(
        &'d self,
        index: &'i Index,
    ) -> impl Iterator<Item = &'i HeadFile> + use<'d, 'i> {
        self.written_in(index, 0)
    }

    /// The files people wrote at HEAD in a folder, at any depth.
    pub fn written_in<'d, 'i>(
        &'d self,
        index: &'i Index,
        d: u32,
    ) -> impl Iterator<Item = &'i HeadFile> + use<'d, 'i> {
        let (from, to) = at(&self.walk, d);
        let rows = self.written.of_all(from as usize..to as usize).iter();
        rows.filter_map(move |&row| index.head.get(row as usize))
    }

    /// For each folder, the number `own` gives it, else that of the nearest folder around it with one; `NONE` where there is none.
    pub fn spread_down(&self, own: impl IntoIterator<Item = (u32, u32)>) -> Vec<u32> {
        let mut out = vec![NONE; self.len()];
        for (d, number) in own {
            if let Some(slot) = out.get_mut(d as usize) {
                *slot = number;
            }
        }
        for d in 1..self.len() {
            let above = self
                .around(d as u32)
                .map_or(NONE, |p| out.get(p as usize).copied().unwrap_or(NONE));
            if let Some(slot) = out.get_mut(d).filter(|n| **n == NONE) {
                *slot = above;
            }
        }
        out
    }

    pub fn heap_bytes(&self) -> usize {
        self.touched.heap_bytes()
            + self.kids.heap_bytes()
            + self.written.heap_bytes()
            + self.holds.capacity() * size_of::<Holds>()
            + (self.around.capacity() + self.of.capacity()) * size_of::<u32>()
            + self.named.capacity() * size_of::<Named>()
            + self.walk.capacity() * size_of::<(u32, u32)>()
    }
}
