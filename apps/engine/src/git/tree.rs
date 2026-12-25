use std::borrow::Cow;
use std::collections::{BTreeMap, HashSet};

use commitscape_core::{AuthorId, FileClass, FileId, HeadFile, Oid};
use commitscape_metrics::compare_text;
use commitscape_metrics::facts::{Named, Nested, Postings, Reach, Renumbered, Tally, Track, NONE};
use commitscape_metrics::quick::{QuickMap, Seeded};
use rayon::prelude::*;
use serde::Serialize;

use super::{
    BlobFacts, GitPerson, TreeOf, FILE_BIG, FILE_BINARY, FILE_BYTES_MAX, FILE_LINK, FILE_STORED,
    GIT_FORMAT,
};
use crate::json::{listed, number, side_by_side, text, Object};
use crate::languages::Highlights;
use crate::loaded::LoadedPack;

const OWNERS_KEPT: usize = 3;

const PIECE: usize = 1_024;

const LEAVES: usize = 64;

const SOMEONE: u32 = 0;

type Owners = [(u32, u32); OWNERS_KEPT];

#[derive(Serialize)]
struct GitDir<'t> {
    path: Cow<'t, str>,
    files: u32,
    size: u64,
    commits: u32,
    last: i64,
    owners: Vec<u32>,
}

fn makers_of(track: &Track) -> Vec<u32> {
    let who = track.who.par_iter().with_min_len(16_384);
    who.zip(&track.flags)
        .map(|(&who, &flags)| match Track::author(who) {
            _ if flags & Track::BULK != 0 => NONE,
            Some(author) => author.0 + 1,
            None => SOMEONE,
        })
        .collect()
}

fn count(tally: &mut Tally, makers: &[u32], commits: &[u32]) {
    for &p in commits {
        match makers.get(p as usize) {
            Some(&maker) if maker != NONE => tally.add(AuthorId(maker)),
            _ => {}
        }
    }
}

fn most(tally: &Tally) -> Owners {
    let mut out = [(NONE, 0); OWNERS_KEPT];
    for owner in tally.iter() {
        let mut own = (owner.author.0, owner.commits);
        for place in &mut out {
            if (place.1, own.0) < (own.1, place.0) {
                std::mem::swap(place, &mut own);
            }
        }
    }
    out
}

struct People<'a> {
    held: &'a LoadedPack,
    list: Vec<GitPerson>,
    at: Vec<u32>,
}

impl People<'_> {
    fn of(held: &LoadedPack) -> People<'_> {
        People {
            held,
            list: Vec::new(),
            at: vec![NONE; held.pack.index.authors.len() + 1],
        }
    }

    fn meet(&mut self, owners: &Owners) {
        for &(who, _) in owners {
            if let Some(at) = self.at.get_mut(who as usize).filter(|at| **at == NONE) {
                *at = self.list.len() as u32;
                self.list.push(git_person(self.held, who));
            }
        }
    }

    fn told<'o>(&'o self, owners: &'o Owners) -> impl Iterator<Item = u32> + 'o {
        let (at, owners) = (&self.at, owners.iter());
        owners
            .filter_map(move |&(who, commits)| Some([*at.get(who as usize)?, commits]))
            .flatten()
    }

    fn write(&self, owners: &Owners, out: &mut Vec<u8>) -> serde_json::Result<()> {
        out.push(b',');
        let from = out.len();
        for n in self.told(owners) {
            number(out, n)?;
        }
        match out.get_mut(from) {
            Some(comma) => *comma = b'[',
            None => out.push(b'['),
        }
        out.push(b']');
        Ok(())
    }
}

fn git_person(held: &LoadedPack, who: u32) -> GitPerson {
    match who.checked_sub(1).map(AuthorId) {
        Some(id) => {
            let p = held.person(id);
            GitPerson {
                name: p.name,
                login: p.login,
            }
        }
        None => GitPerson {
            name: "someone unknown".to_string(),
            login: None,
        },
    }
}

struct HeadFolders {
    of: Vec<u32>,
    around: Vec<u32>,
    named: Vec<Named>,
}

impl HeadFolders {
    fn of(held: &LoadedPack) -> HeadFolders {
        let index = &held.pack.index;
        let folders = held.facts().folders(index);
        let mut numbered = Renumbered::of(folders);
        let mut out = HeadFolders {
            of: vec![NONE; index.paths.len()],
            around: vec![NONE],
            named: vec![Named::ROOT],
        };
        for &row in &held.facts().listing(index).rows {
            let Some(head) = index.head.get(row as usize) else {
                continue;
            };
            let own = numbered.number(folders, folders.of(head.file), |folder, around| {
                out.around.push(around);
                out.named.push(folders.named(folder));
                out.around.len() as u32 - 1
            });
            if let Some(slot) = out.of.get_mut(head.file.idx()) {
                *slot = own;
            }
        }
        out
    }

    fn len(&self) -> usize {
        self.around.len()
    }

    fn holds(&self, head: &[HeadFile]) -> Vec<(u32, u64)> {
        let mut out: Vec<(u32, u64)> = vec![(0, 0); self.len()];
        for h in head {
            let own = self.of.get(h.file.idx());
            if let Some((files, size)) = own.and_then(|&d| out.get_mut(d as usize)) {
                *files += 1;
                *size += h.bytes;
            }
        }
        for folder in (1..out.len()).rev() {
            let own = out.get(folder).copied().unwrap_or_default();
            let around = self.around.get(folder);
            if let Some((files, size)) = around.and_then(|&d| out.get_mut(d as usize)) {
                *files += own.0;
                *size += own.1;
            }
        }
        out
    }

    fn touched(&self, held: &LoadedPack) -> Vec<Postings> {
        let index = &held.pack.index;
        let track = held.facts().track(index);
        let nested = Nested::of(&self.around);
        let read = |span| {
            Postings::gather(
                self.len(),
                vec![span],
                || Reach::new(&nested),
                |reach, at, out| {
                    if track.is_counted(at) {
                        let changes = track.changes(index, at).iter();
                        let folder = |f: FileId| self.of.get(f.idx()).copied().unwrap_or(NONE);
                        reach.take(changes.map(|c| folder(c.file)));
                        reach.every(out);
                    }
                },
            )
        };
        let pieces = track.pieces(6_000).into_par_iter();
        pieces.map(read).collect()
    }
}

struct Commits {
    many: u32,
    last: i64,
    owners: Owners,
}

fn commits_of(held: &LoadedPack, folders: &HeadFolders, makers: &[u32]) -> Vec<Commits> {
    let touched = folders.touched(held);
    let time = &held.facts().track(&held.pack.index).time;
    let people = held.pack.index.authors.len() + 1;
    (0..folders.len())
        .into_par_iter()
        .with_max_len(folders.len().div_ceil(LEAVES))
        .map_init(
            || Tally::new(people),
            |tally, folder| {
                for part in &touched {
                    count(tally, makers, part.of(folder));
                }
                let mut parts = touched.iter().rev();
                let last = parts.find_map(|part| part.of(folder).last());
                let last = last.and_then(|&p| time.get(p as usize));
                let out = Commits {
                    many: tally.total(),
                    last: last.copied().unwrap_or(0),
                    owners: most(tally),
                };
                tally.clear();
                out
            },
        )
        .collect()
}

#[derive(Default)]
struct Said {
    lists: [Vec<u8>; 8],
    waiting: Vec<(&'static str, Owners)>,
    stored: Vec<Oid>,
    skipped: usize,
}

struct Reader<'a> {
    held: &'a LoadedPack,
    by_file: &'a Postings,
    makers: &'a [u32],
    blobs: &'a BTreeMap<String, BlobFacts>,
    file_bytes: f64,
}

impl Reader<'_> {
    fn is_binary(&self, head: &HeadFile) -> bool {
        let blob = || self.blobs.get(&head.blob.to_hex());
        head.class == FileClass::Binary
            || (!self.blobs.is_empty() && blob().is_some_and(|b| b.binary))
    }

    fn read(&self, tally: &mut Tally, rows: &[u32]) -> serde_json::Result<Said> {
        let index = &self.held.pack.index;
        let folders = self.held.facts().folders(index);
        let mut highlights = Highlights::default();
        let mut out = Said::default();
        let [paths, size, sha, flags, lines, churn, first, last] = &mut out.lists;
        for head in rows.iter().filter_map(|&row| index.head.get(row as usize)) {
            let path = index.paths.path(head.file).unwrap_or_default();
            let name = folders.end(folders.of(head.file));
            let (language, is_binary) = highlights.of(path, name);
            let kept = if is_binary || self.is_binary(head) {
                FILE_BINARY
            } else if head.bytes as f64 > self.file_bytes {
                out.skipped += 1;
                FILE_BIG
            } else {
                out.stored.push(head.blob);
                FILE_STORED
            };
            let link = if head.class == FileClass::Symlink {
                FILE_LINK
            } else {
                0
            };
            count(tally, self.makers, self.by_file.of(head.file.idx()));
            let history = index.history_of(head.file).unwrap_or_default();
            text(paths, path)?;
            number(size, head.bytes)?;
            sha.extend_from_slice(b",\"");
            sha.extend_from_slice(&head.blob.hex());
            sha.push(b'"');
            number(flags, link | kept)?;
            match kept {
                FILE_BINARY => listed(lines, &None::<u32>)?,
                _ => number(lines, head.loc)?,
            }
            number(churn, tally.total())?;
            listed(first, &history.first_seen)?;
            listed(last, &history.last_touched)?;
            out.waiting.push((language, most(tally)));
            tally.clear();
        }
        Ok(out)
    }
}

fn languages_in(files: &[Said]) -> serde_json::Result<(Vec<&'static str>, Vec<u8>)> {
    let mut langs: Vec<&'static str> = Vec::new();
    let mut places: QuickMap<&'static str, u32> = QuickMap::default();
    let mut out = Vec::new();
    let mut last = ("", 0);
    for &(language, _) in files.iter().flat_map(|said| &said.waiting) {
        if last.0 != language {
            let place = *places.entry(language).or_insert_with(|| {
                langs.push(language);
                langs.len() as u32 - 1
            });
            last = (language, place);
        }
        number(&mut out, last.1)?;
    }
    Ok((langs, out))
}

/// The Code window's tree as `gitTree` built it from a Stored Index: every file at HEAD with its size, language and Churn, and the same for every folder.
pub fn tree(
    held: &LoadedPack,
    blobs: &BTreeMap<String, BlobFacts>,
    of: &TreeOf,
) -> serde_json::Result<Vec<u8>> {
    let index = &held.pack.index;
    let facts = held.facts();
    let (track, listing) = (facts.track(index), facts.listing(index));
    let makers = makers_of(track);
    let reader = Reader {
        held,
        by_file: facts.by_file(index),
        makers: &makers,
        blobs,
        file_bytes: of.file_bytes.unwrap_or(FILE_BYTES_MAX as f64),
    };
    let (files, (folders, commits)) = rayon::join(
        || {
            let pieces = listing.rows.par_chunks(PIECE);
            let tally = || Tally::new(index.authors.len() + 1);
            pieces
                .map_init(tally, |tally, rows| reader.read(tally, rows))
                .collect::<serde_json::Result<Vec<Said>>>()
        },
        || {
            let folders = HeadFolders::of(held);
            let commits = commits_of(held, &folders, &makers);
            (folders, commits)
        },
    );
    let mut files = files?;

    let mut dirs: Vec<usize> = Vec::new();
    if !index.head.is_empty() {
        dirs.extend(0..folders.len());
    }
    let skipped: usize = files.iter().map(|said| said.skipped).sum();
    let meet = || {
        let mut people = People::of(held);
        let owners = files.iter().flat_map(|said| &said.waiting);
        owners.for_each(|(_, owners)| people.meet(owners));
        let owners = dirs.iter().filter_map(|&folder| commits.get(folder));
        owners.for_each(|own| people.meet(&own.owners));
        people
    };
    let stored = || {
        let mut stored: HashSet<&Oid, Seeded> = HashSet::default();
        stored.reserve(index.head.len());
        files.iter().for_each(|said| stored.extend(&said.stored));
        stored.len()
    };
    let ((stored, holds), (people, languages)) = rayon::join(
        || rayon::join(stored, || folders.holds(&index.head)),
        || rayon::join(meet, || languages_in(&files)),
    );
    let (langs, lang) = languages?;
    let path = |folder: usize| {
        let named = folders.named.get(folder);
        named.map_or(&[][..], |n| n.path(index))
    };
    if !listing.is_plain {
        dirs.sort_by(|&a, &b| compare_text(path(a), path(b)));
    }
    let owners = files
        .par_iter()
        .map(|said| {
            let mut out = Vec::with_capacity(said.waiting.len() * 16);
            for (_, owners) in &said.waiting {
                people.write(owners, &mut out)?;
            }
            Ok(out)
        })
        .collect::<serde_json::Result<Vec<Vec<u8>>>>()?;

    let lists = files.iter_mut().map(|said| std::mem::take(&mut said.lists));
    let [paths, size, sha, flags, lines, churn, first, last] = side_by_side(lists.collect());
    let mut out = Object::default();
    out.put("v", &GIT_FORMAT)?;
    out.put("builtAt", &of.built_at)?;
    out.put("head", &of.head)?;
    out.put("branch", &of.branch)?;
    out.put("logged", &track.len())?;
    out.put("complete", &true)?;
    out.put("people", &people.list)?;
    out.put("langs", &langs)?;
    out.pieces("paths", paths)?;
    out.pieces("size", size)?;
    out.pieces("sha", sha)?;
    out.pieces("lang", vec![lang])?;
    out.pieces("flags", flags)?;
    out.pieces("lines", lines)?;
    out.pieces("churn", churn)?;
    out.pieces("first", first)?;
    out.pieces("last", last)?;
    out.pieces("owners", owners)?;
    out.list("dirs", dirs.len(), |at, out| {
        let folder = dirs.get(at).copied().unwrap_or(0);
        let (files, size) = holds.get(folder).copied().unwrap_or_default();
        let own = commits.get(folder);
        let dir = GitDir {
            path: String::from_utf8_lossy(path(folder)),
            files,
            size,
            commits: own.map_or(0, |c| c.many),
            last: own.map_or(0, |c| c.last),
            owners: own
                .map(|c| people.told(&c.owners).collect())
                .unwrap_or_default(),
        };
        listed(out, &dir)
    })?;
    out.put("stored", &stored)?;
    out.put("skipped", &skipped)?;
    out.put("raw", &of.raw)?;
    Ok(out.done())
}
