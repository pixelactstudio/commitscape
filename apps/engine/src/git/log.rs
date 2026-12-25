use std::cmp::Reverse;
use std::ops::Range;
use std::sync::atomic::{AtomicU32, Ordering::Relaxed};

use commitscape_core::{AuthorId, CommitMeta, FileId, Index, SignatureId};
use commitscape_metrics::facts::{Folders, NONE};
use commitscape_metrics::quick::QuickMap;
use rayon::prelude::*;
use serde::Serialize;

use super::GIT_FORMAT;
use crate::json::{items, listed, number, side_by_side, text, texts, Item, Object};
use crate::loaded::LoadedPack;
use crate::view::{mark, Marked};

const PIECE: usize = 2_000;

const BLOCK: usize = 256;

const NAMES: usize = 2_048;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct GitLogPerson {
    pub id: u32,
    pub name: String,
    pub login: Option<String>,
    pub colour: Option<u8>,
    pub bot: bool,
}

fn logged<'i>(index: &'i Index, span: &Range<usize>) -> impl Iterator<Item = &'i CommitMeta> {
    let commits = index.commits.get(span.clone()).unwrap_or_default();
    commits.iter().filter(|c| !c.is_merge())
}

struct Numbers {
    of: Vec<u32>,
    items: Vec<Option<Item>>,
}

impl Numbers {
    fn new(of: Vec<u32>) -> Numbers {
        let numbers = of.par_iter().with_min_len(8_192);
        let items = numbers.map(|&n| Item::of(u64::from(n))).collect();
        Numbers { of, items }
    }

    fn write(
        &self,
        out: &mut Vec<u8>,
        most: usize,
        mut places: impl Iterator<Item = usize> + Clone,
    ) -> serde_json::Result<()> {
        let found = places
            .clone()
            .map(|at| self.items.get(at).copied().flatten());
        if items(out, most, found) {
            return Ok(());
        }
        places.try_for_each(|at| number(out, self.of.get(at).copied().unwrap_or(0)))
    }
}

struct Numbered {
    files: Vec<FileId>,
    places: Vec<u32>,
}

impl Numbered {
    fn of(held: &LoadedPack) -> Numbered {
        let index = &held.pack.index;
        let mut places = vec![NONE; index.paths.len()];
        let mut files: Vec<FileId> = Vec::with_capacity(places.len());
        for h in &index.head {
            if let Some(slot) = places.get_mut(h.file.idx()) {
                *slot = files.len() as u32;
            }
            files.push(h.file);
        }
        for file in met_first(held, &places) {
            if let Some(slot) = places.get_mut(file.idx()).filter(|n| **n == NONE) {
                *slot = files.len() as u32;
                files.push(file);
            }
        }
        Numbered { files, places }
    }
}

fn met_first(held: &LoadedPack, places: &[u32]) -> Vec<FileId> {
    let index = &held.pack.index;
    let (track, by_file) = (held.facts().track(index), held.facts().by_file(index));
    let is_gone = |file: usize| places.get(file) == Some(&NONE);
    let first_of = |file: usize| {
        let first = by_file.of(file).first().filter(|_| is_gone(file));
        let first = first.and_then(|&p| track.at.get(p as usize));
        AtomicU32::new(first.copied().unwrap_or(NONE))
    };
    let first = (0..places.len()).into_par_iter().with_min_len(PIECE);
    let first: Vec<AtomicU32> = first.map(first_of).collect();
    let first = first.as_slice();
    let changes_at = |at: u32| {
        let commit = index.commits.get(at as usize);
        commit.map(|c| index.changes_of(c)).unwrap_or_default()
    };
    let elsewhere = track.off.par_iter().with_min_len(PIECE);
    elsewhere.for_each(|&(at, _)| {
        for file in changes_at(at).iter().map(|c| c.file.idx()) {
            if let Some(first) = first.get(file).filter(|_| is_gone(file)) {
                first.fetch_min(at, Relaxed);
            }
        }
    });
    let mut marks = vec![0u64; index.commits.len().div_ceil(64)];
    first
        .iter()
        .for_each(|at| mark(&mut marks, at.load(Relaxed)));
    let mut firsts: Vec<u32> = Marked::of(marks).newest(0).collect();
    firsts.reverse();
    let met = |&at: &u32| {
        let files = changes_at(at).iter().map(|c| c.file);
        files.filter(move |file| {
            let first = first.get(file.idx());
            first.is_some_and(|first| first.load(Relaxed) == at)
        })
    };
    let firsts = firsts.par_iter().with_min_len(BLOCK);
    firsts.flat_map_iter(met).collect()
}

fn folders_of(
    index: &Index,
    folders: &Folders,
    files: &[FileId],
) -> serde_json::Result<[Vec<u8>; 2]> {
    let mut named: Vec<u8> = Vec::new();
    let mut folder: Vec<u8> = Vec::with_capacity(files.len() * 6);
    let mut places = vec![NONE; folders.len()];
    let mut by_text: QuickMap<String, u32> = QuickMap::default();
    let mut many = 0;
    for &file in files {
        let own = folders.of(file);
        let Some(place) = places.get_mut(own as usize) else {
            continue;
        };
        if *place == NONE {
            let path = folders.path(index, own);
            *place = many;
            if !path.is_ascii() {
                let path = String::from_utf8_lossy(path).into_owned();
                *place = *by_text.entry(path).or_insert(many);
            }
            if *place == many {
                text(&mut named, path)?;
                many += 1;
            }
        }
        number(&mut folder, *place)?;
    }
    Ok([named, folder])
}

struct Replay<'a> {
    held: &'a LoadedPack,
    who: Vec<u32>,
    files: Numbers,
}

impl Replay<'_> {
    fn of(&self, span: &Range<usize>) -> serde_json::Result<[Vec<u8>; 5]> {
        let index = &self.held.pack.index;
        let earlier = index.commits.get(..span.start).unwrap_or_default();
        let earlier = earlier.iter().rev().find(|c| !c.is_merge());
        let mut before = earlier.map_or(0, |c| c.time);
        let mut out: [Vec<u8>; 5] = Default::default();
        let commits: Vec<&CommitMeta> = logged(index, span).collect();
        for commits in commits.chunks(BLOCK) {
            self.write(&mut out, &mut before, commits)?;
        }
        Ok(out)
    }

    fn write(
        &self,
        [gaps, who, kept, sizes, files]: &mut [Vec<u8>; 5],
        before: &mut i64,
        commits: &[&CommitMeta],
    ) -> serde_json::Result<()> {
        let index = &self.held.pack.index;
        let mut changed = 0;
        for &c in commits {
            match u64::try_from(c.time - *before) {
                Ok(gap) => number(gaps, gap)?,
                Err(_) => listed(gaps, &(c.time - *before))?,
            }
            *before = c.time;
            match index.author_of(c).and_then(|a| self.who.get(a.idx())) {
                Some(&person) => number(who, person)?,
                None => who.extend_from_slice(b",-1"),
            }
            let counts = !self.held.pack.options.is_bulk(c);
            kept.extend_from_slice(if counts { b",1" } else { b",0" });
            number(sizes, c.changes_len)?;
            changed += c.changes_len as usize;
        }
        let changes = commits.iter().flat_map(|c| index.changes_of(c));
        self.files
            .write(files, changed, changes.map(|ch| ch.file.idx()))
    }
}

/// The whole history as columns for the Universe to replay, as `gitLog` wrote it: Merge Commits left out, every path the history had, and whether each commit counts.
pub fn log(held: &LoadedPack) -> serde_json::Result<Vec<u8>> {
    let index = &held.pack.index;
    let used = index.authors.used();
    let commits_of = |s: &SignatureId| used.get(s.idx()).copied().unwrap_or(0);
    let authors = index.authors.iter();
    let mut persons: Vec<(Reverse<u32>, AuthorId)> = authors
        .map(|(id, a)| (Reverse(a.signatures.iter().map(commits_of).sum()), id))
        .collect();
    persons.par_sort_unstable();
    let mut who = vec![0; index.authors.len()];
    for (at, (_, id)) in (0u32..).zip(&persons) {
        if let Some(slot) = who.get_mut(id.idx()) {
            *slot = at;
        }
    }

    let commits = index.commits.len();
    let piece = commits.div_ceil(4 * rayon::current_num_threads());
    let piece = piece.max(PIECE);
    let pieces: Vec<Range<usize>> = (0..commits)
        .step_by(piece)
        .map(|from| from..(from + piece).min(commits))
        .collect();
    let Numbered { files, places } = Numbered::of(held);
    let folders = held.facts().folders(index);
    let replay = Replay {
        held,
        who,
        files: Numbers::new(places),
    };
    let (named, replayed) = rayon::join(
        || folders_of(index, folders, &files),
        || {
            let replayed = pieces.par_iter().map(|span| replay.of(span));
            replayed.collect::<serde_json::Result<Vec<[Vec<u8>; 5]>>>()
        },
    );
    let [named, folder] = named?;
    let [gaps, who, kept, sizes, changed] = side_by_side(replayed?);

    let mut out = Object::default();
    out.put("v", &GIT_FORMAT)?;
    out.put("anchor", &held.pack.anchor)?;
    out.list("people", persons.len(), |at, out| {
        let person = persons.get(at).map(|&(_, id)| {
            let p = held.person(id);
            GitLogPerson {
                id: id.0,
                name: p.name,
                login: p.login,
                colour: p.colour,
                bot: index.authors.is_bot(id),
            }
        });
        listed(out, &person)
    })?;
    out.pieces("folders", vec![named])?;
    out.pieces("folder", vec![folder])?;
    let name = |&file: &FileId| {
        let path = index.paths.path(file).unwrap_or_default();
        let from = folders.end(folders.of(file));
        path.get(from..).unwrap_or_default()
    };
    let named = |files: &[FileId]| -> serde_json::Result<Vec<u8>> {
        let mut out = Vec::new();
        texts(&mut out, files.iter().map(name))?;
        Ok(out)
    };
    let names = files.par_chunks(NAMES).map(named);
    out.pieces("names", names.collect::<serde_json::Result<_>>()?)?;
    out.list("lines", files.len(), |at, out| {
        number(out, index.head.get(at).map_or(0, |h| h.loc))
    })?;
    let gone = files.len() - index.head.len();
    out.pieces(
        "alive",
        vec![b",1".repeat(index.head.len()), b",0".repeat(gone)],
    )?;
    out.pieces("gaps", gaps)?;
    out.pieces("who", who)?;
    out.pieces("kept", kept)?;
    out.pieces("sizes", sizes)?;
    out.pieces("files", changed)?;
    Ok(out.done())
}
