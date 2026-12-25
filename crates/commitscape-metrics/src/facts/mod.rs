mod files;
mod folders;
mod listing;
mod met;
mod nested;
mod postings;
mod seen;
mod shape;
mod span;
mod starts;
mod store;
mod subjects;
mod tally;
mod track;
mod tree;

use std::any::{Any, TypeId};
use std::ops::Range;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};

use commitscape_core::{FileHistory, FileId, Index};

use crate::mainline::Mainline;

pub use files::Files;
pub use folders::{folder_part, Folders, Named, Renumbered};
pub use listing::Listing;
pub use met::Met;
pub use nested::{Nested, Reach};
pub use postings::{clipped, each_once, Postings};
pub use seen::Seen;
pub use shape::{quarter_of, Shape};
pub use span::{churn_in, Made, Making};
pub use starts::Starts;
pub use store::Store;
pub use subjects::Subjects;
pub use tally::Tally;
pub use track::{start_of, Track};
pub use tree::Tree;

/// The number that stands for none in the columns of the Facts.
pub const NONE: u32 = u32::MAX;

const HELD: usize = 4;

const SPANS_KEPT: usize = 8;

const ROOM: usize = 64 * 1024;

const COMMIT_ROOM: usize = 110;

const CHANGE_ROOM: usize = 24;

const PATH_ROOM: usize = 300;

const AUTHOR_ROOM: usize = 800;

type Slot = Mutex<Vec<Arc<Facts>>>;

type Kept = Arc<dyn Any + Send + Sync>;

type History = Vec<Option<FileHistory>>;

/// The ranked files at HEAD in the order of their paths: each FileId's place in it (`NONE` for a file that is not ranked), and the FileId at each place.
#[derive(Debug, Default)]
pub struct Order {
    pub rank: Vec<u32>,
    pub files: Vec<u32>,
}

/// What is worked out once from an Index and its Mainline and shared by every answer: compact columns of the commits, what each path says, and which commits touched each file, folder and person. Each part is made the first time an answer needs it.
pub struct Facts {
    on: Vec<u8>,
    limit: u32,
    sizes: [usize; 5],
    offset: Option<Option<i32>>,
    track: OnceLock<Track>,
    folders: OnceLock<Folders>,
    files: OnceLock<Files>,
    history: OnceLock<Option<History>>,
    shape: OnceLock<Shape>,
    subjects: OnceLock<Subjects>,
    tree: OnceLock<Tree>,
    listing: OnceLock<Listing>,
    order: OnceLock<Order>,
    touched: OnceLock<Postings>,
    by_file: OnceLock<Postings>,
    by_node: OnceLock<Postings>,
    by_author: OnceLock<Postings>,
    kept: Store,
    by_span: Mutex<Vec<(TypeId, Range<usize>, Kept)>>,
}

fn locked<T>(lock: &Mutex<T>) -> MutexGuard<'_, T> {
    lock.lock().unwrap_or_else(PoisonError::into_inner)
}

fn sizes_of(index: &Index) -> [usize; 5] {
    [
        index.commits.len(),
        index.changes.len(),
        index.authors.len(),
        index.head.len(),
        index.co_authors.len(),
    ]
}

impl Facts {
    /// The Facts of an Index and its Mainline, kept beside the Index: `limit` is the most files a commit changes without being a Bulk Commit; None takes any that are kept.
    pub fn of(index: &Index, mainline: Mainline<'_>, limit: Option<u32>) -> Arc<Facts> {
        let on: &[u8] = if mainline.known() {
            mainline.bits()
        } else {
            &[]
        };
        let sizes = sizes_of(index);
        let fresh = || {
            let limit = limit.unwrap_or(crate::analysis::DEFAULT_MAX_CHANGESET_SIZE);
            Arc::new(Facts::fresh(on, limit, sizes, None))
        };
        let Some(slot) = index.aside.get_or_make(Slot::default) else {
            return fresh();
        };
        let mut kept = locked(slot);
        let found = kept.iter().find(|f| {
            limit.is_none_or(|l| l == f.limit) && f.sizes == sizes && f.on.as_slice() == on
        });
        if let Some(found) = found {
            return found.clone();
        }
        let made = fresh();
        if kept.len() < HELD {
            kept.push(made.clone());
        }
        made
    }

    pub(crate) fn once(
        index: &Index,
        mainline: Mainline<'_>,
        limit: u32,
        offset: Option<i32>,
    ) -> Arc<Facts> {
        let on: &[u8] = if mainline.known() {
            mainline.bits()
        } else {
            &[]
        };
        Arc::new(Facts::fresh(on, limit, sizes_of(index), Some(offset)))
    }

    fn fresh(on: &[u8], limit: u32, sizes: [usize; 5], offset: Option<Option<i32>>) -> Facts {
        Facts {
            on: on.to_vec(),
            limit,
            sizes,
            offset,
            track: OnceLock::new(),
            folders: OnceLock::new(),
            files: OnceLock::new(),
            history: OnceLock::new(),
            shape: OnceLock::new(),
            subjects: OnceLock::new(),
            tree: OnceLock::new(),
            listing: OnceLock::new(),
            order: OnceLock::new(),
            touched: OnceLock::new(),
            by_file: OnceLock::new(),
            by_node: OnceLock::new(),
            by_author: OnceLock::new(),
            kept: Store::default(),
            by_span: Mutex::default(),
        }
    }

    fn mainline(&self) -> Mainline<'_> {
        Mainline::of(&self.on)
    }

    /// About how many bytes everything worked out from an Index and kept beside it comes to once every answer was asked: its Facts, and what the Report and the engine service keep like them.
    pub fn room(index: &Index) -> usize {
        ROOM + index.commits.len() * COMMIT_ROOM
            + index.changes.len() * CHANGE_ROOM
            + index.paths.len() * PATH_ROOM
            + index.authors.len() * AUTHOR_ROOM
    }

    /// How many bytes the parts made so far take, without what is kept by `keep` and `for_span`.
    pub fn heap_bytes(&self) -> usize {
        let postings = [&self.touched, &self.by_file, &self.by_node, &self.by_author];
        let order = |o: &Order| (o.rank.capacity() + o.files.capacity()) * size_of::<u32>();
        let history = |h: &Option<History>| h.as_ref().map_or(0, Vec::capacity);
        self.on.capacity()
            + self.track.get().map_or(0, Track::heap_bytes)
            + self.folders.get().map_or(0, Folders::heap_bytes)
            + self.files.get().map_or(0, Files::heap_bytes)
            + self.shape.get().map_or(0, Shape::heap_bytes)
            + self.subjects.get().map_or(0, Subjects::heap_bytes)
            + self.tree.get().map_or(0, Tree::heap_bytes)
            + self.listing.get().map_or(0, Listing::heap_bytes)
            + self.order.get().map_or(0, order)
            + self.history.get().map_or(0, history) * size_of::<Option<FileHistory>>()
            + postings
                .into_iter()
                .filter_map(OnceLock::get)
                .map(Postings::heap_bytes)
                .sum::<usize>()
    }

    /// The commits as columns.
    pub fn track(&self, index: &Index) -> &Track {
        self.track
            .get_or_init(|| Track::read(index, self.mainline(), self.limit, self.offset))
    }

    /// The folder of each file of the history.
    pub fn folders(&self, index: &Index) -> &Folders {
        self.folders.get_or_init(|| Folders::read(index))
    }

    /// What each file's path and its row at HEAD say.
    pub fn files(&self, index: &Index) -> &Files {
        self.files
            .get_or_init(|| Files::read(index, self.folders(index)))
    }

    /// The kind of work, the Roles and the Lines Changed of each commit.
    pub fn shape(&self, index: &Index) -> &Shape {
        self.shape
            .get_or_init(|| Shape::read(index, self.track(index), self.files(index)))
    }

    /// The scope of each commit and which step gave its Commit Kind.
    pub fn subjects(&self, index: &Index) -> &Subjects {
        self.subjects
            .get_or_init(|| Subjects::read(index, self.track(index)))
    }

    /// The folders and ranked files of HEAD.
    pub fn tree(&self, index: &Index) -> &Tree {
        self.tree.get_or_init(|| {
            Tree::read(index, self.folders(index), |f| {
                self.history_of(index, f).map_or(0, |h| h.last_touched)
            })
        })
    }

    /// Every file at HEAD in the order of their paths.
    pub fn listing(&self, index: &Index) -> &Listing {
        self.listing
            .get_or_init(|| Listing::read(index, self.folders(index)))
    }

    /// The ranked files at HEAD in the order of their paths.
    pub fn order(&self, index: &Index) -> &Order {
        self.order.get_or_init(|| {
            let rows = self.listing(index).rows.iter();
            let files: Vec<u32> = rows
                .filter_map(|&row| index.head.get(row as usize))
                .filter(|h| h.class.is_rankable() && index.paths.path_id(h.file).is_some())
                .map(|h| h.file.0)
                .collect();
            let mut rank = vec![NONE; index.paths.len()];
            for (n, &f) in (0u32..).zip(&files) {
                if let Some(slot) = rank.get_mut(f as usize) {
                    *slot = n;
                }
            }
            Order { rank, files }
        })
    }

    /// The ranked files each counted commit touched, by position: their places in `order`, each once, in that order; none for a Bulk Commit.
    pub fn touched(&self, index: &Index) -> &Postings {
        self.touched.get_or_init(|| {
            let (track, order) = (self.track(index), self.order(index));
            Postings::listed(
                postings::pieces(track.len()),
                Vec::new,
                |here: &mut Vec<u32>, at, out| {
                    if !track.is_counted(at) {
                        return;
                    }
                    here.clear();
                    here.extend(
                        track
                            .changes(index, at)
                            .iter()
                            .filter_map(|c| order.rank.get(c.file.idx()).copied())
                            .filter(|&r| r != NONE),
                    );
                    here.sort_unstable();
                    here.dedup();
                    out.extend_from_slice(here);
                },
            )
        })
    }

    /// The commits that changed each file, by FileId, a file changed twice in one commit twice.
    pub fn by_file(&self, index: &Index) -> &Postings {
        self.by_file.get_or_init(|| {
            let track = self.track(index);
            Postings::gather(
                index.paths.len(),
                postings::pieces(track.len()),
                || (),
                |(), at, out| out.extend(track.changes(index, at).iter().map(|c| c.file.0)),
            )
        })
    }

    /// The commits by people that touched a ranked file in each folder of `tree`, by its node, Bulk Commits included.
    pub fn by_node(&self, index: &Index) -> &Postings {
        self.by_node.get_or_init(|| {
            let (track, tree) = (self.track(index), self.tree(index));
            let nodes = 0..tree.len() as u32;
            let folders: Vec<u32> = nodes.filter(|&n| tree.is_folder(n)).collect();
            let mut numbers = vec![NONE; tree.len()];
            for (number, &node) in (0u32..).zip(&folders) {
                if let Some(slot) = numbers.get_mut(node as usize) {
                    *slot = number;
                }
            }
            let around = |node: u32| {
                let outer = tree.parent_of(node);
                outer.map_or(NONE, |p| numbers.get(p as usize).copied().unwrap_or(NONE))
            };
            let folder_of: Vec<u32> = tree.leaf.iter().map(|&leaf| around(leaf)).collect();
            let nested: Vec<u32> = folders.iter().map(|&node| around(node)).collect();
            let nested = Nested::of(&nested);
            Postings::gather(
                folders.len(),
                postings::pieces(track.len()),
                || Reach::new(&nested),
                |reach, at, out| {
                    let who = track.who.get(at).copied().unwrap_or(NONE);
                    if Track::person(who).is_some() {
                        let changes = track.changes(index, at).iter();
                        let folder = |f: FileId| folder_of.get(f.idx()).copied().unwrap_or(NONE);
                        reach.take(changes.map(|c| folder(c.file)));
                        reach.every(out);
                    }
                },
            )
            .keyed(&folders, tree.len())
        })
    }

    /// The commits each author made, by AuthorId, Bots included.
    pub fn by_author(&self, index: &Index) -> &Postings {
        self.by_author.get_or_init(|| {
            let track = self.track(index);
            Postings::gather(
                index.authors.len(),
                postings::pieces(track.len()),
                || (),
                |(), at, out| {
                    out.extend(
                        track
                            .who
                            .get(at)
                            .and_then(|&w| Track::author(w))
                            .map(|a| a.0),
                    );
                },
            )
        })
    }

    /// When a file was first and last changed by a commit that counts, Merge Commits included.
    pub fn history_of(&self, index: &Index, file: FileId) -> Option<FileHistory> {
        match self.history.get_or_init(|| self.file_history(index)) {
            Some(history) => history.get(file.idx()).copied().flatten(),
            None => index.history_of(file),
        }
    }

    fn file_history(&self, index: &Index) -> Option<History> {
        let track = self.track(index);
        if track.off.is_empty() && track.off_merges.is_empty() {
            return None;
        }
        let by_file = self.by_file(index);
        let time = |p: Option<&u32>| track.time.get(*p? as usize).copied();
        let mut out: History = (0..index.paths.len())
            .map(|file| {
                let touched = by_file.of(file);
                Some(FileHistory {
                    first_seen: time(touched.first())?,
                    last_touched: time(touched.last())?,
                })
            })
            .collect();
        let merges = track.merges.iter();
        for c in merges.filter_map(|&(at, _)| index.commits.get(at as usize)) {
            let alone = FileHistory {
                first_seen: c.time,
                last_touched: c.time,
            };
            for change in index.changes_of(c) {
                if let Some(slot) = out.get_mut(change.file.idx()) {
                    *slot = Some(slot.map_or(alone, |h| h.touched(c.time)));
                }
            }
        }
        Some(out)
    }

    /// Something else worked out from the Index once, one of each type, made the first time it is asked for.
    pub fn keep<T: Any + Send + Sync>(&self, make: impl FnOnce() -> T) -> Arc<T> {
        self.kept.keep(make)
    }

    /// The same for a thing that takes long to make: one thread makes it while the others that ask wait, so nothing it does may run on rayon's pool.
    pub fn keep_once<T: Any + Send + Sync>(&self, make: impl FnOnce() -> T) -> Arc<T> {
        self.kept.keep_once(make)
    }

    /// The start of every commit's id.
    pub fn starts(&self, index: &Index) -> Arc<Starts> {
        self.keep(|| Starts::read(index))
    }

    /// What each author did in the commits of a span.
    pub fn made(&self, index: &Index, span: &Range<usize>) -> Arc<Made> {
        self.for_span(span, || {
            Made::of(index, self.track(index), span, span::PIECE)
        })
    }

    /// Something worked out from the commits of a span, kept for the last few spans asked for.
    pub fn for_span<T: Any + Send + Sync>(
        &self,
        span: &Range<usize>,
        make: impl FnOnce() -> T,
    ) -> Arc<T> {
        let id = TypeId::of::<T>();
        let hit = {
            let mut kept = locked(&self.by_span);
            let at = kept.iter().position(|(t, s, _)| *t == id && s == span);
            at.map(|at| {
                let hit = kept.remove(at);
                let found = hit.2.clone();
                kept.push(hit);
                found
            })
        };
        if let Some(Ok(hit)) = hit.map(|k| k.downcast::<T>()) {
            return hit;
        }
        let made = Arc::new(make());
        let mut kept = locked(&self.by_span);
        if kept.iter().filter(|(t, ..)| *t == id).count() >= SPANS_KEPT {
            if let Some(oldest) = kept.iter().position(|(t, ..)| *t == id) {
                kept.remove(oldest);
            }
        }
        let shared: Kept = made.clone();
        kept.push((id, span.clone(), shared));
        made
    }
}
