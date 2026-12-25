use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, OnceLock};

use commitscape_core::{FileClass, FileId, HeadFile, Oid, PathId, PathTable};
use serde::{Deserialize, Serialize};

use crate::classify::{is_classification_input, nested_projects, Classifier, CLASSIFIER_VERSION};
use crate::hash_index::HashIndex;
use crate::measure::measure;
use crate::source::{HeadEntry, Opener, RawChangeKind, RepoSource};

const BATCH: usize = 256;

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
    paths: &PathTable,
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
    paths: &PathTable,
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
    paths: &PathTable,
    previous: Option<Previous<'_>>,
) -> Result<HeadTable, S::Error> {
    let entries = source.head_files()?;
    let live = LivePaths::of(paths);
    let context = ClassifyContext::of(&entries);
    let (classifier, attribute_bytes) = classifier(source, &context)?;
    let reusable = previous.filter(|p| {
        p.context.version == context.version && p.context.attribute_files == context.attribute_files
    });
    let turned = reusable
        .as_ref()
        .map(|p| projects_in_one_only(&p.context.nested_projects, &context.nested_projects))
        .unwrap_or_default();
    let is_classed_anew = |path: &[u8]| turned.iter().any(|dir| path.starts_with(dir));

    let mut files: Vec<HeadFile> = Vec::with_capacity(entries.len());
    let mut to_read: Vec<(PathId, &HeadEntry)> = Vec::new();
    for entry in &entries {
        let Some((path, file)) = live.find(&entry.path) else {
            continue;
        };
        let carried = reusable.as_ref().and_then(|p| {
            p.files
                .binary_search_by_key(&file, |h| h.file)
                .ok()
                .and_then(|i| p.files.get(i))
                .filter(|h| h.blob == entry.blob && h.path == path && !is_classed_anew(&entry.path))
        });
        match (carried, attribute_bytes.get(&entry.path)) {
            (Some(h), _) => files.push(*h),
            (None, Some(bytes)) => files.push(measure_file(&classifier, file, path, entry, bytes)),
            (None, None) => to_read.push((path, entry)),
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
    next: AtomicUsize,
    measured: Mutex<Vec<(usize, HeadFile)>>,
}

impl<S: RepoSource> Ahead<S> {
    pub fn new(open: Opener<S>) -> Ahead<S> {
        Ahead {
            open,
            plan: OnceLock::new(),
            next: AtomicUsize::new(0),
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
        loop {
            let from = self.next.fetch_add(BATCH, Ordering::Relaxed);
            let left = plan.order.get(from..).unwrap_or_default();
            let batch: Vec<(usize, &HeadEntry)> = left
                .iter()
                .take(BATCH)
                .filter_map(|&n| Some((n, plan.entries.get(n)?)))
                .collect();
            if batch.is_empty() {
                return;
            }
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
                self.next.store(plan.order.len(), Ordering::Relaxed);
                return;
            }
        }
    }

    /// The files that were measured, as the Index knows them. None when not every one could be read.
    pub fn table(self, paths: &PathTable) -> Option<HeadTable> {
        let plan = self.plan.into_inner()??;
        let mut measured = self.measured.into_inner().ok()?;
        if measured.len() < plan.entries.len() {
            return None;
        }
        measured.sort_unstable_by_key(|(n, _)| *n);
        let live = LivePaths::of(paths);
        let files = measured.into_iter().filter_map(|(n, head)| {
            let (path, file) = live.find(&plan.entries.get(n)?.path)?;
            Some(HeadFile { file, path, ..head })
        });
        Some(HeadTable::of(files.collect(), plan.context))
    }
}

/// The folders that hold a project of their own by one list and not by the other.
fn projects_in_one_only<'p>(some: &'p [Vec<u8>], others: &'p [Vec<u8>]) -> Vec<&'p [u8]> {
    let left = some.iter().filter(|dir| !others.contains(dir));
    let right = others.iter().filter(|dir| !some.contains(dir));
    left.chain(right).map(Vec::as_slice).collect()
}

fn apply_changes<S: RepoSource>(
    source: &S,
    paths: &PathTable,
    previous: &Previous<'_>,
    changes: Vec<crate::source::HeadChange>,
) -> Result<HeadTable, S::Error> {
    let wanted: HashMap<&[u8], usize> = changes
        .iter()
        .enumerate()
        .map(|(i, c)| (c.entry.path.as_slice(), i))
        .collect();
    let mut path_ids: Vec<Option<PathId>> = vec![None; changes.len()];
    for (id, name) in paths.path_names() {
        if let Some(&i) = wanted.get(name) {
            if let Some(slot) = path_ids.get_mut(i) {
                *slot = Some(id);
            }
        }
    }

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
    paths: &PathTable,
    classifier: &Classifier,
    to_read: &[(PathId, &HeadEntry)],
) -> Result<Vec<HeadFile>, S::Error> {
    let blobs: Vec<Oid> = to_read.iter().map(|(_, e)| e.blob).collect();
    let measured: Mutex<Vec<Option<HeadFile>>> = Mutex::new(vec![None; to_read.len()]);
    source.read_blobs(&blobs, &|i, contents| {
        let Some((path, entry)) = to_read.get(i) else {
            return;
        };
        let Some(file) = paths.live_file(*path) else {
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

/// The paths files lie at now, to be found by name.
struct LivePaths<'p> {
    paths: &'p PathTable,
    index: HashIndex,
}

impl LivePaths<'_> {
    fn of(paths: &PathTable) -> LivePaths<'_> {
        let mut index = HashIndex::default();
        for (id, name) in paths.path_names() {
            if paths.live_file(id).is_some() {
                index.insert(xxhash_rust::xxh3::xxh3_64(name), id.0);
            }
        }
        LivePaths { paths, index }
    }

    fn find(&self, name: &[u8]) -> Option<(PathId, FileId)> {
        let hash = xxhash_rust::xxh3::xxh3_64(name);
        let found = self
            .index
            .get(hash, |id| self.paths.path_name(PathId(id)) == Some(name));
        let path = PathId(found?);
        Some((path, self.paths.live_file(path)?))
    }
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
