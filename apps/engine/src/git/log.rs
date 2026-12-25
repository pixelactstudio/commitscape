use std::cmp::Reverse;
use std::ops::Range;

use commitscape_core::{AuthorId, CommitMeta, FileId, Index, SignatureId};
use commitscape_metrics::facts::{Folders, NONE};
use commitscape_metrics::quick::QuickMap;
use rayon::prelude::*;
use serde::Serialize;

use super::GIT_FORMAT;
use crate::json::{listed, number, side_by_side, text, Item, Object};
use crate::loaded::LoadedPack;

const PIECE: usize = 2_000;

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

    fn write(&self, out: &mut Vec<u8>, at: usize) -> serde_json::Result<()> {
        match self.items.get(at) {
            Some(Some(item)) => item.write(out),
            _ => number(out, self.of.get(at).copied().unwrap_or(0))?,
        }
        Ok(())
    }
}

struct Numbered {
    files: Vec<FileId>,
    places: Vec<u32>,
}

impl Numbered {
    fn of(index: &Index, pieces: &[Range<usize>]) -> Numbered {
        let mut places = vec![NONE; index.paths.len()];
        let mut files: Vec<FileId> = Vec::with_capacity(places.len());
        for h in &index.head {
            if let Some(slot) = places.get_mut(h.file.idx()) {
                *slot = files.len() as u32;
            }
            files.push(h.file);
        }
        let gone: Vec<Vec<FileId>> = pieces
            .par_iter()
            .map_init(
                || vec![NONE; places.len()],
                |met, span| {
                    let mut out = Vec::new();
                    for ch in logged(index, span).flat_map(|c| index.changes_of(c)) {
                        if places.get(ch.file.idx()) != Some(&NONE) {
                            continue;
                        }
                        let last = met.get_mut(ch.file.idx());
                        if let Some(last) = last.filter(|last| **last != span.start as u32) {
                            *last = span.start as u32;
                            out.push(ch.file);
                        }
                    }
                    out
                },
            )
            .collect();
        for file in gone.into_iter().flatten() {
            if let Some(slot) = places.get_mut(file.idx()).filter(|n| **n == NONE) {
                *slot = files.len() as u32;
                files.push(file);
            }
        }
        Numbered { files, places }
    }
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
    who: Numbers,
    files: Numbers,
}

impl Replay<'_> {
    fn of(&self, span: &Range<usize>) -> serde_json::Result<[Vec<u8>; 5]> {
        let index = &self.held.pack.index;
        let earlier = index.commits.get(..span.start).unwrap_or_default();
        let earlier = earlier.iter().rev().find(|c| !c.is_merge());
        let mut before = earlier.map_or(0, |c| c.time);
        let mut out: [Vec<u8>; 5] = Default::default();
        let [gaps, who, kept, sizes, files] = &mut out;
        for c in logged(index, span) {
            let gap = c.time - before;
            before = c.time;
            match u64::try_from(gap) {
                Ok(gap) => number(gaps, gap)?,
                Err(_) => listed(gaps, &gap)?,
            }
            match index.author_of(c) {
                Some(author) => self.who.write(who, author.idx())?,
                None => who.extend_from_slice(b",-1"),
            }
            let counts = !self.held.pack.options.is_bulk(c);
            kept.extend_from_slice(if counts { b",1" } else { b",0" });
            number(sizes, c.changes_len)?;
            for ch in index.changes_of(c) {
                self.files.write(files, ch.file.idx())?;
            }
        }
        Ok(out)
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
    let Numbered { files, places } = Numbered::of(index, &pieces);
    let folders = held.facts().folders(index);
    let replay = Replay {
        held,
        who: Numbers::new(who),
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
    out.list("names", files.len(), |at, out| {
        let file = files.get(at).copied().unwrap_or(FileId(NONE));
        let path = index.paths.path(file).unwrap_or_default();
        let from = folders.end(folders.of(file));
        text(out, path.get(from..).unwrap_or_default())
    })?;
    out.list("lines", files.len(), |at, out| {
        number(out, index.head.get(at).map_or(0, |h| h.loc))
    })?;
    out.list("alive", files.len(), |at, out| {
        out.extend_from_slice(if at < index.head.len() { b",1" } else { b",0" });
        Ok(())
    })?;
    out.pieces("gaps", gaps)?;
    out.pieces("who", who)?;
    out.pieces("kept", kept)?;
    out.pieces("sizes", sizes)?;
    out.pieces("files", changed)?;
    Ok(out.done())
}
