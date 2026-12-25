use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, OnceLock};

use commitscape_core::{FileClass, FileId, HeadFile, Oid, PathId, PathTable};
use serde::{Deserialize, Serialize};
use xxhash_rust::xxh3::xxh3_64;

use crate::classify::{is_classification_input, nested_projects, Classifier, CLASSIFIER_VERSION};
use crate::hash_index::HashIndex;
use crate::measure::measure;
use crate::source::{HeadEntry, Opener, RawChangeKind, RepoSource};
use crate::threads::of_each;

const FEWEST_AT_ONCE: usize = 64;

const SHARES_OF_THE_REST: usize = 32;

const FOUND_AT_ONCE: usize = 4096;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct ClassifyContext {
    pub version: u32,
    pub attribute_files: Vec<(Vec<u8>, Oid)>,
    pub nested_projects: Vec<Vec<u8>>,
}

pub(crate) struct HeadTable {
    pub files: Vec<HeadFile>,
    pub context: ClassifyContext,
}

impl HeadTable {
    fn of(mut files: Vec<HeadFile>, context: ClassifyContext) -> HeadTable {
        files.sort_by_key(|h| h.file);
        files.dedup_by_key(|h| h.file);
        HeadTable { files, context }
    }
}

impl ClassifyContext {
    fn of(entries: &[HeadEntry]) -> ClassifyContext {
        ClassifyContext {
            version: CLASSIFIER_VERSION,
            attribute_files: attribute_files(entries.iter()),
            nested_projects: nested_projects(entries.iter().map(|e| e.path.as_slice())),
        }
    }
}

pub(crate) struct Previous<'a> {
    pub files: &'a [HeadFile],
    pub context: &'a ClassifyContext,
    pub commit: Option<Oid>,
}

pub(crate) fn head_pass<S: RepoSource>(
    source: &S,
    paths: &Paths<'_>,
    previous: Option<Previous<'_>>,
    ahead: impl FnOnce() -> Option<Ahead<S>>,
) -> Result<HeadTable, S::Error> {
    let span = tracing::info_span!("head_pass", files = tracing::field::Empty);
    let _entered = span.enter();
    let table = match ahead().and_then(|ahead| ahead.table(paths)) {
        Some(table) => table,
        None => read_head(source, paths, previous)?,
    };
    span.record("files", table.files.len());
    Ok(table)
}

fn read_head<S: RepoSource>(
    source: &S,
    paths: &Paths<'_>,
    previous: Option<Previous<'_>>,
) -> Result<HeadTable, S::Error> {
    let current = previous
        .as_ref()
        .filter(|p| p.context.version == CLASSIFIER_VERSION);
    if let Some(prev) = current {
        if let Some(since) = prev.commit {
            if let Some(changes) = source.head_changes(since)? {
                let reclassifies = changes.iter().any(|c| {
                    is_classification_input(&c.entry.path, c.kind != RawChangeKind::Modified)
                });
                if !reclassifies {
                    return apply_changes(source, paths, prev, changes);
                }
            }
        }
    }
    full_pass(source, paths, previous)
}

fn full_pass<S: RepoSource>(
    source: &S,
    paths: &Paths<'_>,
    previous: Option<Previous<'_>>,
) -> Result<HeadTable, S::Error> {
    let entries = source.head_files()?;
    let context = ClassifyContext::of(&entries);
    let (classifier, attribute_bytes) = classifier(source, &context)?;
    let reusable = previous.filter(|p| p.context.version == context.version);
    let turned = reusable
        .as_ref()
        .map(|p| folders_classed_anew(p.context, &context))
        .unwrap_or_default();
    let is_classed_anew = |path: &[u8]| turned.iter().any(|dir| path.starts_with(dir));
    let known = reusable.as_ref().map(|p| p.files).unwrap_or_default();
    let found = found_among(&entries, |entry| {
        let (path, file) = paths.live(&entry.path)?;
        let at = known.binary_search_by_key(&file, |h| h.file).ok();
        let carried = at
            .and_then(|at| known.get(at))
            .filter(|h| h.blob == entry.blob && h.path == path && !is_classed_anew(&entry.path));
        Some((path, file, carried))
    });

    let mut files: Vec<HeadFile> = Vec::with_capacity(entries.len());
    let mut to_read: Vec<(PathId, &HeadEntry)> = Vec::new();
    for (entry, found) in entries.iter().zip(found) {
        let Some((path, file, carried)) = found else {
            continue;
        };
        if let Some(carried) = carried {
            files.push(*carried);
        } else if let Some(bytes) = attribute_bytes.get(&entry.path) {
            files.push(measure_file(&classifier, file, path, entry, bytes));
        } else {
            to_read.push((path, entry));
        }
    }

    files.extend(read_and_measure(source, paths, &classifier, &to_read)?);
    Ok(HeadTable::of(files, context))
}

struct Plan {
    entries: Vec<HeadEntry>,
    order: Vec<usize>,
    context: ClassifyContext,
    classifier: Classifier,
}

/// Measures every file at HEAD before the Index is there to say which they are, on as many threads as take part.
pub(crate) struct Ahead<S> {
    open: Opener<S>,
    plan: OnceLock<Option<Plan>>,
    taken: Mutex<usize>,
    measured: Mutex<Vec<(usize, HeadFile)>>,
}

impl<S: RepoSource> Ahead<S> {
    pub fn new(open: Opener<S>) -> Ahead<S> {
        Ahead {
            open,
            plan: OnceLock::new(),
            taken: Mutex::default(),
            measured: Mutex::default(),
        }
    }

    /// Takes part in it until no file is left to measure.
    pub fn work(&self) {
        let source = (self.open)();
        let plan = self.plan.get_or_init(|| {
            let entries = source.head_files().ok()?;
            let context = ClassifyContext::of(&entries);
            let (classifier, _) = classifier(&source, &context).ok()?;
            let blobs: Vec<Oid> = entries.iter().map(|e| e.blob).collect();
            Some(Plan {
                order: source.reading_order(&blobs),
                entries,
                context,
                classifier,
            })
        });
        let Some(plan) = plan else {
            return;
        };
        while let Some(batch) = self.next(&plan.order) {
            let batch: Vec<(usize, &HeadEntry)> = batch
                .iter()
                .filter_map(|&n| Some((n, plan.entries.get(n)?)))
                .collect();
            let blobs: Vec<Oid> = batch.iter().map(|(_, e)| e.blob).collect();
            let read = source.read_blobs(&blobs, &|i, contents| {
                let Some(&(n, entry)) = batch.get(i) else {
                    return;
                };
                let head = measure_file(&plan.classifier, FileId(0), PathId(0), entry, contents);
                if let Ok(mut measured) = self.measured.lock() {
                    measured.push((n, head));
                }
            });
            if read.is_err() {
                return;
            }
        }
    }

    fn next<'p>(&self, order: &'p [usize]) -> Option<&'p [usize]> {
        let mut taken = self.taken.lock().ok()?;
        let left = order.get(*taken..)?;
        let count = (left.len() / SHARES_OF_THE_REST)
            .max(FEWEST_AT_ONCE)
            .min(left.len());
        *taken += count;
        left.get(..count).filter(|batch| !batch.is_empty())
    }

    /// The files that were measured, as the Index knows them. None when not every one could be read.
    pub fn table(self, paths: &Paths<'_>) -> Option<HeadTable> {
        let plan = self.plan.into_inner()??;
        let mut measured = self.measured.into_inner().ok()?;
        if measured.len() < plan.entries.len() {
            return None;
        }
        measured.sort_unstable_by_key(|(n, _)| *n);
        let live = found_among(&plan.entries, |entry| paths.live(&entry.path));
        let files = measured.into_iter().filter_map(|(n, head)| {
            let (path, file) = (*live.get(n)?)?;
            Some(HeadFile { file, path, ..head })
        });
        Some(HeadTable::of(files.collect(), plan.context))
    }
}

fn folders_classed_anew<'c>(was: &'c ClassifyContext, now: &'c ClassifyContext) -> Vec<&'c [u8]> {
    let projects = in_one_only(&was.nested_projects, &now.nested_projects);
    let attributes = in_one_only(&was.attribute_files, &now.attribute_files);
    let of_attributes = attributes.into_iter().map(|(path, _)| {
        let folder = path.strip_suffix(b".gitattributes").unwrap_or_default();
        let is_plain = !folder.iter().any(|b| b"*?[]{}\\!".contains(b));
        folder.get(..).filter(|_| is_plain).unwrap_or_default()
    });
    let projects = projects.into_iter().map(Vec::as_slice);
    projects.chain(of_attributes).collect()
}

fn in_one_only<'l, T: PartialEq>(some: &'l [T], others: &'l [T]) -> Vec<&'l T> {
    let left = some.iter().filter(|one| !others.contains(one));
    let right = others.iter().filter(|one| !some.contains(one));
    left.chain(right).collect()
}

fn apply_changes<S: RepoSource>(
    source: &S,
    paths: &Paths<'_>,
    previous: &Previous<'_>,
    changes: Vec<crate::source::HeadChange>,
) -> Result<HeadTable, S::Error> {
    let path_ids: Vec<Option<PathId>> = changes.iter().map(|c| paths.find(&c.entry.path)).collect();
    let touched: HashSet<PathId> = path_ids.iter().flatten().copied().collect();
    let mut files: Vec<HeadFile> = previous
        .files
        .iter()
        .filter(|h| !touched.contains(&h.path))
        .copied()
        .collect();

    let (classifier, _) = classifier(source, previous.context)?;
    let to_read: Vec<(PathId, &HeadEntry)> = changes
        .iter()
        .zip(&path_ids)
        .filter(|(c, _)| c.kind != RawChangeKind::Deleted)
        .filter_map(|(c, path)| path.map(|p| (p, &c.entry)))
        .collect();
    let fresh = read_and_measure(source, paths, &classifier, &to_read)?;

    let refreshed: HashSet<FileId> = fresh.iter().map(|h| h.file).collect();
    files.retain(|h| !refreshed.contains(&h.file));
    files.extend(fresh);
    files.sort_by_key(|h| h.file);
    Ok(HeadTable {
        files,
        context: previous.context.clone(),
    })
}

fn read_and_measure<S: RepoSource>(
    source: &S,
    paths: &Paths<'_>,
    classifier: &Classifier,
    to_read: &[(PathId, &HeadEntry)],
) -> Result<Vec<HeadFile>, S::Error> {
    let blobs: Vec<Oid> = to_read.iter().map(|(_, e)| e.blob).collect();
    let measured: Mutex<Vec<Option<HeadFile>>> = Mutex::new(vec![None; to_read.len()]);
    source.read_blobs(&blobs, &|i, contents| {
        let Some((path, entry)) = to_read.get(i) else {
            return;
        };
        let Some(file) = paths.table.live_file(*path) else {
            return;
        };
        let head = measure_file(classifier, file, *path, entry, contents);
        if let Ok(mut slots) = measured.lock() {
            if let Some(slot) = slots.get_mut(i) {
                *slot = Some(head);
            }
        }
    })?;
    Ok(measured
        .into_inner()
        .unwrap_or_default()
        .into_iter()
        .flatten()
        .collect())
}

fn measure_file(
    classifier: &Classifier,
    file: FileId,
    path: PathId,
    entry: &HeadEntry,
    contents: &[u8],
) -> HeadFile {
    let class = classifier.classify(&entry.path, contents, entry.symlink);
    let text = !matches!(class, FileClass::Binary | FileClass::Symlink);
    let m = if text {
        measure(contents)
    } else {
        measure(b"")
    };
    HeadFile {
        file,
        path,
        blob: entry.blob,
        bytes: contents.len() as u64,
        loc: m.loc,
        indent_levels: m.indent_levels,
        indent_mean: m.indent_mean,
        indent_stddev: m.indent_stddev,
        class,
    }
}

/// The paths of an Index, to be found by name.
pub(crate) struct Paths<'p> {
    table: &'p PathTable,
    ids: HashIndex,
}

impl<'p> Paths<'p> {
    /// Takes the ids there are by the hash of each path.
    pub fn new(table: &'p PathTable, ids: HashIndex) -> Paths<'p> {
        Paths { table, ids }
    }

    pub fn of(table: &'p PathTable) -> Paths<'p> {
        let mut ids = HashIndex::with_room(table.len());
        for (id, name) in table.path_names() {
            ids.insert(xxh3_64(name), id.0);
        }
        Paths { table, ids }
    }

    fn find(&self, name: &[u8]) -> Option<PathId> {
        let is_it = |id| self.table.path_name(PathId(id)) == Some(name);
        self.ids.get(xxh3_64(name), is_it).map(PathId)
    }

    fn live(&self, name: &[u8]) -> Option<(PathId, FileId)> {
        let path = self.find(name)?;
        Some((path, self.table.live_file(path)?))
    }
}

fn found_among<T: Send>(entries: &[HeadEntry], find: impl Fn(&HeadEntry) -> T + Sync) -> Vec<T> {
    let parts: Vec<&[HeadEntry]> = entries.chunks(FOUND_AT_ONCE).collect();
    let found = of_each(parts, |part: &[HeadEntry]| {
        part.iter().map(&find).collect::<Vec<T>>()
    });
    found.into_iter().flatten().collect()
}

fn is_gitattributes(path: &[u8]) -> bool {
    path.rsplit(|&b| b == b'/').next() == Some(b".gitattributes")
}

fn attribute_files<'e>(entries: impl Iterator<Item = &'e HeadEntry>) -> Vec<(Vec<u8>, Oid)> {
    let mut found: Vec<(Vec<u8>, Oid)> = entries
        .filter(|e| !e.symlink && is_gitattributes(&e.path))
        .map(|e| (e.path.clone(), e.blob))
        .collect();
    found.sort_by_key(|(p, _)| (p.iter().filter(|&&b| b == b'/').count(), p.clone()));
    found
}

type AttributeBytes = HashMap<Vec<u8>, Vec<u8>>;

fn classifier<S: RepoSource>(
    source: &S,
    context: &ClassifyContext,
) -> Result<(Classifier, AttributeBytes), S::Error> {
    let blobs: Vec<Oid> = context.attribute_files.iter().map(|(_, b)| *b).collect();
    let contents: Mutex<Vec<Vec<u8>>> = Mutex::new(vec![Vec::new(); blobs.len()]);
    source.read_blobs(&blobs, &|i, bytes| {
        if let Ok(mut c) = contents.lock() {
            if let Some(slot) = c.get_mut(i) {
                *slot = bytes.to_vec();
            }
        }
    })?;
    let contents = contents.into_inner().unwrap_or_default();
    let by_dir: Vec<(Vec<u8>, Vec<u8>)> = context
        .attribute_files
        .iter()
        .zip(&contents)
        .map(|((path, _), bytes)| {
            let dir = path
                .strip_suffix(b".gitattributes")
                .unwrap_or_default()
                .to_vec();
            (dir, bytes.clone())
        })
        .collect();
    let by_path = context
        .attribute_files
        .iter()
        .map(|(p, _)| p.clone())
        .zip(contents)
        .collect();
    Ok((
        Classifier::new(&by_dir, context.nested_projects.clone()),
        by_path,
    ))
}
