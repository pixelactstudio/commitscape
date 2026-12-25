use std::sync::Mutex;
use std::time::Instant;

use commitscape_core::{Index, Oid, PathId};
use foldhash::HashMap;

use crate::cache::{Came, RenameStore};
use crate::hunks::{Tag, Text};
use crate::similarity::{basename, spans, Lost, Spans};
use crate::source::{RawChangeKind, RepoSource};
use crate::surviving::OwnError;
use crate::threads::of_each;
use crate::trail::{Step, Steps};

const READ_AT_ONCE: u64 = if cfg!(test) { 4096 } else { 32 << 20 };
const TOGETHER: usize = 64;

/// A version of a file: the path it is compared by, and a commit that holds it and its path there.
#[derive(Debug, Clone, Copy)]
pub(super) struct Held {
    pub path: PathId,
    pub tag: Tag,
    pub commit: u32,
    pub at: PathId,
}

/// Files one commit no longer holds, to be looked through for where some files it holds came from.
pub(super) struct Search {
    pub gone: Vec<Held>,
    pub wanted: Vec<Held>,
}

struct Open<'a> {
    search: usize,
    lost: Lost<'a>,
    wanted: Vec<usize>,
    gone: Vec<usize>,
}

type Found = Vec<Option<u32>>;

/// Says for each search which of the files gone each file wanted came from, as git's rename detection would, by its place among them. None for those no time was left for.
pub(super) fn find<S: RepoSource>(
    source: &S,
    index: &Index,
    searches: &[Search],
    until: Option<Instant>,
) -> Result<Vec<Option<Found>>, OwnError<S::Error>> {
    let mut found: Vec<Option<Found>> = Vec::with_capacity(searches.len());
    let mut left: Vec<(usize, Vec<usize>)> = Vec::new();
    for (n, search) in searches.iter().enumerate() {
        let same = just_the_same(index, search);
        let unlike = (0..same.len()).filter(|&i| same.get(i) == Some(&None));
        let unlike: Vec<usize> = unlike.collect();
        if unlike.is_empty() || search.gone.is_empty() {
            found.push(Some(same));
        } else {
            left.push((n, unlike));
            found.push(None);
        }
    }

    let mut files: Vec<Held> = left
        .iter()
        .filter_map(|(n, wanted)| Some((searches.get(*n)?, wanted)))
        .flat_map(|(s, wanted)| {
            let wanted = wanted.iter().filter_map(|&i| s.wanted.get(i));
            wanted.chain(&s.gone).copied()
        })
        .collect();
    files.sort_unstable_by_key(|f| f.tag);
    files.dedup_by_key(|f| f.tag);
    let tags: Vec<Tag> = files.iter().map(|f| f.tag).collect();
    let sizes = sizes(source, index, &files, &tags)?;
    let place = |tag: Tag| tags.binary_search(&tag).ok();
    let size = |tag: Tag| sizes.get(place(tag)?).copied().flatten();

    let mut left = left.into_iter().peekable();
    while left.peek().is_some() {
        if until.is_some_and(|t| Instant::now() >= t) {
            break;
        }
        let mut open: Vec<Open<'_>> = Vec::new();
        let mut reads: HashMap<usize, Held> = HashMap::default();
        let mut bytes = 0;
        while let Some((n, wanted)) = left.next_if(|_| bytes < READ_AT_ONCE) {
            let Some(search) = searches.get(n) else {
                continue;
            };
            let gone = search.gone.iter();
            let lost = Lost::of(gone.map(|f| (name(index, f.path), size(f.tag))));
            let mut may_be = vec![false; search.gone.len()];
            for &i in &wanted {
                let Some(&file) = search.wanted.get(i) else {
                    continue;
                };
                for &(_, j) in size(file.tag).map_or(&[][..], |size| lost.may_be(size)) {
                    if let Some(slot) = may_be.get_mut(j) {
                        *slot = true;
                    }
                }
                if let Some(p) = place(file.tag) {
                    bytes += size(file.tag).unwrap_or(0);
                    reads.insert(p, file);
                }
            }
            let gone: Vec<usize> = (0..may_be.len())
                .filter(|&j| may_be.get(j) == Some(&true))
                .collect();
            for &j in &gone {
                if let Some((&file, p)) = search
                    .gone
                    .get(j)
                    .and_then(|file| Some((file, place(file.tag)?)))
                {
                    bytes += size(file.tag).unwrap_or(0);
                    reads.entry(p).or_insert(file);
                }
            }
            open.push(Open {
                search: n,
                lost,
                wanted,
                gone,
            });
        }
        let read = read_spans(source, index, &tags, reads)?;
        for (n, came) in compared(index, searches, &open, &|tag| read.get(&place(tag)?)) {
            let (Some(search), Some(found)) = (searches.get(n), found.get_mut(n)) else {
                continue;
            };
            let found = found.get_or_insert_with(|| just_the_same(index, search));
            for (i, j) in came {
                if let Some(slot) = found.get_mut(i) {
                    *slot = j.map(|j| j as u32);
                }
            }
        }
    }
    Ok(found)
}

fn sizes<S: RepoSource>(
    source: &S,
    index: &Index,
    files: &[Held],
    tags: &[Tag],
) -> Result<Vec<Option<u64>>, OwnError<S::Error>> {
    let mut sizes = source.sizes_of(tags).map_err(OwnError::Source)?;
    let unknown: Vec<(usize, Held)> = sizes
        .iter()
        .zip(files)
        .enumerate()
        .filter_map(|(n, (size, file))| size.is_none().then_some((n, *file)))
        .collect();
    let (at, blobs) = blobs_of(source, index, &unknown).map_err(OwnError::Source)?;
    let held = source.blob_sizes(&blobs).map_err(OwnError::Source)?;
    let mut missing = Vec::new();
    for ((n, blob), size) in at.into_iter().zip(blobs).zip(held) {
        match size {
            Some(size) => {
                if let Some(slot) = sizes.get_mut(n) {
                    *slot = Some(size);
                }
            }
            None => missing.push(blob),
        }
    }
    if missing.is_empty() {
        Ok(sizes)
    } else {
        Err(OwnError::Missing(missing))
    }
}

fn name(index: &Index, path: PathId) -> &[u8] {
    index.paths.path_name(path).unwrap_or_default()
}

fn just_the_same(index: &Index, search: &Search) -> Found {
    let mut like: HashMap<Tag, Vec<usize>> = HashMap::default();
    for (j, file) in search.gone.iter().enumerate() {
        like.entry(file.tag).or_default().push(j);
    }
    let named = |j: usize, path: &[u8]| {
        search
            .gone
            .get(j)
            .is_some_and(|f| basename(name(index, f.path)) == path)
    };
    search
        .wanted
        .iter()
        .map(|file| {
            let same = like.get(&file.tag)?;
            let path = basename(name(index, file.path));
            let found = same.iter().find(|&&j| named(j, path)).or(same.first())?;
            Some(*found as u32)
        })
        .collect()
}

fn read_spans<S: RepoSource>(
    source: &S,
    index: &Index,
    tags: &[Tag],
    reads: HashMap<usize, Held>,
) -> Result<HashMap<usize, Spans>, OwnError<S::Error>> {
    let wanted: Vec<(usize, Held)> = reads.into_iter().collect();
    let versions: Vec<Tag> = wanted
        .iter()
        .filter_map(|(p, _)| tags.get(*p).copied())
        .collect();
    let read: Mutex<HashMap<usize, Spans>> = Mutex::default();
    let apart: Mutex<Vec<usize>> = Mutex::default();
    source
        .read_versions(&versions, &|n, text| match text {
            Text::Held(text) => {
                let spans = spans(text);
                if let (Some((p, _)), Ok(mut read)) = (wanted.get(n), read.lock()) {
                    read.insert(*p, spans);
                }
            }
            _ => {
                if let Ok(mut apart) = apart.lock() {
                    apart.push(n);
                }
            }
        })
        .map_err(OwnError::Source)?;
    let unclear: Vec<(usize, Held)> = apart
        .into_inner()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|n| wanted.get(n).copied())
        .collect();
    let (places, blobs) = blobs_of(source, index, &unclear).map_err(OwnError::Source)?;
    let read = Mutex::new(read.into_inner().unwrap_or_default());
    let missing: Mutex<Vec<Oid>> = Mutex::default();
    source
        .read_texts(
            &blobs,
            &|n, text| match (text, places.get(n), blobs.get(n)) {
                (Text::Held(text), Some(&p), _) => {
                    let spans = spans(text);
                    if let Ok(mut read) = read.lock() {
                        read.insert(p, spans);
                    }
                }
                (_, _, Some(&blob)) => {
                    if let Ok(mut missing) = missing.lock() {
                        missing.push(blob);
                    }
                }
                _ => {}
            },
        )
        .map_err(OwnError::Source)?;
    let read = read.into_inner().unwrap_or_default();
    let missing = missing.into_inner().unwrap_or_default();
    if missing.is_empty() {
        Ok(read)
    } else {
        Err(OwnError::Missing(missing))
    }
}

/// The whole ids of versions' blobs, each looked up in a commit that holds it, with the number each was asked for with, and none for those their commit does not hold.
pub(super) fn blobs_of<S: RepoSource>(
    source: &S,
    index: &Index,
    files: &[(usize, Held)],
) -> Result<(Vec<usize>, Vec<Oid>), S::Error> {
    let (numbers, wanted): (Vec<usize>, Vec<(Oid, &[u8])>) = files
        .iter()
        .filter_map(|&(n, file)| {
            let commit = index.commits.get(file.commit as usize)?;
            Some((n, (commit.id, name(index, file.at))))
        })
        .unzip();
    let found = source.blobs_at(&wanted)?;
    Ok(numbers
        .into_iter()
        .zip(found)
        .filter_map(|(n, blob)| Some((n, blob?)))
        .unzip())
}

type Answers = Vec<(usize, Option<usize>)>;

fn compared<'s>(
    index: &Index,
    searches: &[Search],
    open: &[Open<'_>],
    spans_of: &(dyn Fn(Tag) -> Option<&'s Spans> + Sync),
) -> Vec<(usize, Answers)> {
    let parts: Vec<(&Open<'_>, &[usize])> = open
        .iter()
        .flat_map(|o| o.wanted.chunks(TOGETHER).map(move |w| (o, w)))
        .collect();
    of_each(parts, |(open, wanted)| {
        let search = searches.get(open.search);
        let gone: HashMap<usize, &Spans> = open
            .gone
            .iter()
            .filter_map(|&j| Some((j, spans_of(search?.gone.get(j)?.tag)?)))
            .collect();
        let came = wanted
            .iter()
            .map(|&i| {
                let came = search.and_then(|s| s.wanted.get(i)).and_then(|w| {
                    let ours = spans_of(w.tag)?;
                    open.lost
                        .source_of(name(index, w.path), ours, &|j| gone.get(&j).copied())
                });
                (i, came)
            })
            .collect();
        (open.search, came)
    })
}

fn search_in(index: &Index, place: u32, steps: &[Step], parent: Option<u32>) -> Option<Search> {
    index
        .commits
        .get(place as usize)
        .filter(|c| !c.is_merge())?;
    let of = |kind: RawChangeKind| steps.iter().filter(move |s| s.kind() == kind);
    let held = |path: PathId, tag: Tag, commit: u32| Held {
        path,
        tag,
        commit,
        at: path,
    };
    let parent = parent.unwrap_or(place);
    let gone: Vec<Held> = of(RawChangeKind::Deleted)
        .map(|s| held(s.path, s.before(), parent))
        .collect();
    let wanted: Vec<Held> = of(RawChangeKind::Added)
        .filter(|s| !s.symlink())
        .map(|s| held(s.path, s.after(), place))
        .collect();
    (!gone.is_empty() && !wanted.is_empty()).then_some(Search { gone, wanted })
}

/// Finds the renames in those of the commits with one parent the store does not hold them for, and keeps them. False when no time was left for some.
#[allow(clippy::too_many_arguments)]
pub(super) fn find_in<'p, S: RepoSource>(
    source: &S,
    index: &Index,
    steps: &Steps,
    parents: &dyn Fn(u32) -> &'p [u32],
    commits: &[u32],
    store: &mut RenameStore,
    until: Option<Instant>,
) -> Result<bool, OwnError<S::Error>> {
    let mut searches: Vec<Search> = Vec::new();
    let mut places: Vec<u32> = Vec::new();
    for &place in commits {
        let commit = index.commits.get(place as usize);
        if commit.is_none_or(|c| store.of(&c.id).is_some()) {
            continue;
        }
        let steps = steps.of(place as usize).unwrap_or_default();
        let parent = parents(place).first().copied();
        if let Some(search) = search_in(index, place, steps, parent) {
            searches.push(search);
            places.push(place);
        }
    }
    let span = tracing::info_span!("renames", commits = searches.len());
    let _entered = span.enter();
    let found = find(source, index, &searches, until)?;
    commitscape_map::release_free_memory();
    let whole = found.iter().all(Option::is_some);
    let mut fresh: Vec<(Oid, Came)> = Vec::new();
    for (place, found) in places.into_iter().zip(found) {
        let (Some(found), Some(commit)) = (found, index.commits.get(place as usize)) else {
            continue;
        };
        let steps = steps.of(place as usize).unwrap_or_default();
        let added = (0u32..)
            .zip(steps)
            .filter(|(_, s)| s.kind() == RawChangeKind::Added && !s.symlink());
        let came = added
            .zip(found)
            .filter_map(|((step, _), from)| Some((step, from?)))
            .collect();
        fresh.push((commit.id, came));
    }
    if let Err(e) = store.add(fresh) {
        tracing::warn!("the renames found were not kept: {e}");
    }
    Ok(whole)
}
