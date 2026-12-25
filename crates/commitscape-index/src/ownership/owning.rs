use std::sync::Mutex;
use std::time::Instant;

use commitscape_core::{Index, Oid, ParentTable, PathId, NO_PARENT};
use foldhash::{HashMap, HashSet};

use super::ancestry::{as_listed, tag_of, Ancestry, Made, Source, Stretch, Version, UNTOLD};
use super::contents::Contents;
use super::renames::{blob_of, find, Held, Search};
use crate::cache::{KeptHunks, RenameStore};
use crate::differ::Hunk;
use crate::hunks::{How, Hunks, Tag};
use crate::lines::ends_like;
use crate::source::{Between, Files, HeldAt, RepoSource, Versions};
use crate::surviving::OwnError;
use crate::trail::{Step, Steps};

const FILES_TOGETHER: usize = if cfg!(test) { 2 } else { 16 };
const LONGEST_WAY: usize = 64;
const AHEAD: usize = 8;

type Lines = (u32, u32, u32);

/// Lines asked about, of a version of a file.
#[derive(Debug, Clone)]
pub(crate) struct Asked {
    pub version: u32,
    pub lines: Vec<(u32, u32)>,
}

/// Lines that belong to one commit of the Index: its place, and how many they are.
pub(crate) type Run = (u32, u32);

/// Everything there is to tell which commit each line belongs to, but the files themselves.
pub(crate) struct Telling<'a> {
    pub index: &'a Index,
    pub parents: &'a ParentTable,
    pub steps: &'a Steps,
    pub ancestry: &'a Ancestry,
    pub renames: &'a RenameStore,
    pub kept: &'a KeptHunks,
    /// Whether a commit's lines go to its parent's where only whitespace differs.
    pub passes: &'a (dyn Fn(u32) -> bool + Sync),
    /// Whose the lines of a version are, where that is known already.
    pub known: &'a (dyn Fn(u32) -> Option<Vec<Run>> + Sync),
    pub until: Option<Instant>,
}

/// Whether the lines asked about were all told.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Told {
    All,
    /// There was no time left for some.
    Late,
    /// The files followed were too few to tell.
    Short(Lacking),
}

/// What it takes to tell more where not all files are followed: the renames in some commits, and the past of the files at some paths. Where it is neither, all files are to be followed.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Lacking {
    pub renames: Vec<u32>,
    pub paths: Vec<PathId>,
}

type Decided = HashMap<(u32, u32), Option<u32>>;

type Open = (u32, u32, Stretch);

type Hand<'t> = &'t mut (dyn FnMut(usize, Vec<Run>) + Send);

struct Tracked {
    file: usize,
    left: Vec<(u32, Vec<Lines>)>,
    told: Vec<Lines>,
}

enum Met {
    End,
    Unknown(u32, u32, Stretch),
    Missing(u32),
    NoTime,
}

impl Tracked {
    fn of(file: usize, asked: &Asked) -> Tracked {
        let mut lines = Vec::with_capacity(asked.lines.len());
        let mut count = 0;
        for &(start, len) in &asked.lines {
            if len > 0 {
                lines.push((start, len, count));
                count += len;
            }
        }
        lines.sort_unstable();
        Tracked {
            file,
            left: vec![(asked.version, lines)],
            told: Vec::new(),
        }
    }

    fn pass(&mut self, version: u32, lines: Vec<Lines>) {
        match self.left.binary_search_by_key(&version, |l| l.0) {
            Ok(at) => {
                if let Some((_, there)) = self.left.get_mut(at) {
                    there.extend(lines);
                    there.sort_unstable();
                }
            }
            Err(at) => self.left.insert(at, (version, lines)),
        }
    }

    fn runs(mut self) -> Vec<Run> {
        self.told.sort_unstable();
        let mut runs: Vec<Run> = Vec::with_capacity(self.told.len());
        for (_, len, commit) in self.told {
            match runs.last_mut() {
                Some(last) if last.0 == commit => last.1 += len,
                _ => runs.push((commit, len)),
            }
        }
        runs
    }
}

impl Telling<'_> {
    /// Hands over whose the lines asked about are, in their order, for each file asked about by its place. Not for all of them, unless it says so. Where versions are missing, it follows every file as far as it can, has those brought with the ones needed next, and goes on.
    pub fn tell<S: RepoSource>(
        &self,
        contents: &mut Contents<'_, S>,
        asked: &[Asked],
        told: Hand<'_>,
    ) -> Result<Told, OwnError<S::Error>> {
        let span = tracing::info_span!("follow", files = asked.len());
        let _entered = span.enter();
        let near = |file: &Tracked| {
            let version = asked.get(file.file).map_or(0, |a| a.version);
            let path = self.step(version).map_or(PathId(0), |(_, s)| s.path);
            let name = self.index.paths.path_name(path).unwrap_or_default();
            (ends_like(name), path)
        };
        let files = asked.iter().enumerate();
        let mut left: Vec<Tracked> = files.map(|(n, a)| Tracked::of(n, a)).collect();
        left.sort_by_cached_key(near);
        let told = Mutex::new(told);
        let mut decided = Decided::default();
        let mut all = Told::All;
        let mut ahead = AHEAD;
        while !left.is_empty() {
            let (source, until) = (contents.now(), contents.put_off(self.until));
            let (mut open, mut stopped) = (Vec::new(), Vec::new());
            let files = std::mem::take(&mut left);
            for (file, met) in self.follow_all(source, files, until, &decided, &told)? {
                match met {
                    Met::End => {}
                    Met::NoTime => all = Told::Late,
                    Met::Missing(version) => {
                        stopped.push(version);
                        left.push(file);
                    }
                    Met::Unknown(version, nth, gone) => {
                        open.push((version, nth, gone));
                        left.push(file);
                    }
                }
            }
            if open.is_empty() && stopped.is_empty() {
                break;
            }
            open.sort_unstable_by_key(|o| (o.0, o.1));
            open.dedup_by_key(|o| (o.0, o.1));
            let mut lacks: Option<Vec<Oid>> = None;
            if !stopped.is_empty() {
                lacks = Some(self.lacking(source, &stopped, &mut ahead, &decided)?);
            }
            if !self.ancestry.whole {
                match self.look_in_trees(source, &open)? {
                    Ok(found) => decided.extend(found),
                    Err(lacking) => return Ok(Told::Short(lacking)),
                }
            } else {
                match self.look_for(source, until, &open) {
                    Ok(Some(found)) => decided.extend(found),
                    Ok(None) => return Ok(Told::Late),
                    Err(OwnError::Missing(more)) => {
                        lacks.get_or_insert_with(Vec::new).extend(more);
                    }
                    Err(e) => return Err(e),
                }
            }
            if let Some(lacks) = lacks {
                contents.bring(lacks)?;
            }
        }
        Ok(all)
    }

    fn renames_unknown(&self, v: u32) -> Option<u32> {
        let (version, step) = self.step(v)?;
        let commit = self.index.commits.get(version.commit as usize)?;
        let made = self.ancestry.made(version);
        let moved = matches!(made, Made::Moved(_)) && !step.symlink();
        (moved && self.renames.of(&commit.id).is_none()).then_some(version.commit)
    }

    fn follow_all<S: RepoSource>(
        &self,
        source: &S,
        files: Vec<Tracked>,
        until: Option<Instant>,
        decided: &Decided,
        told: &Mutex<Hand<'_>>,
    ) -> Result<Vec<(Tracked, Met)>, OwnError<S::Error>> {
        let mut files = files.into_iter();
        let together = std::iter::from_fn(|| {
            let some: Vec<Tracked> = files.by_ref().take(FILES_TOGETHER).collect();
            (!some.is_empty()).then_some(Mutex::new(some))
        });
        let parts: Vec<Mutex<Vec<Tracked>>> = together.collect();
        let stopped: Mutex<Vec<(Tracked, Met)>> = Mutex::default();
        let work = |part: usize, versions: &mut dyn Versions<S::Error>| -> Result<(), S::Error> {
            let part = parts.get(part).and_then(|p| p.lock().ok());
            let part = part.map(|mut files| std::mem::take(&mut *files));
            for mut file in part.unwrap_or_default() {
                let met = self.follow(&mut file, until, decided, versions)?;
                if matches!(met, Met::End) {
                    let (n, runs) = (file.file, file.runs());
                    if let Ok(mut told) = told.lock() {
                        told(n, runs);
                    }
                } else if let Ok(mut stopped) = stopped.lock() {
                    stopped.push((file, met));
                }
            }
            Ok(())
        };
        source
            .with_versions(parts.len(), &work)
            .map_err(OwnError::Source)?;
        Ok(stopped.into_inner().unwrap_or_default())
    }

    fn follow<E>(
        &self,
        file: &mut Tracked,
        until: Option<Instant>,
        decided: &Decided,
        versions: &mut dyn Versions<E>,
    ) -> Result<Met, E> {
        let mut changes: Vec<Change> = Vec::new();
        while let Some((v, mut lines)) = file.left.pop() {
            if until.is_some_and(|t| Instant::now() >= t) {
                return Ok(Met::NoTime);
            }
            if let Some(runs) = (self.known)(v) {
                owned(&runs, &lines, &mut file.told);
                continue;
            }
            for (nth, source) in self.sources(v) {
                if lines.is_empty() {
                    break;
                }
                let from = match source {
                    Source::Held(from) => Some(from),
                    Source::Moved(gone) => match self.came_from(v, nth, gone, decided) {
                        Some(from) => from,
                        None => {
                            file.left.push((v, lines));
                            return Ok(Met::Unknown(v, nth, gone));
                        }
                    },
                };
                let Some(from) = from else {
                    continue;
                };
                if let Some(hunks) = self.kept_hunks(v) {
                    changed(hunks, &mut changes);
                } else {
                    let (Some(before), Some(after)) = (self.held(from), self.held(v)) else {
                        continue;
                    };
                    let how = if self.squeezes(v) {
                        How::Squeezed
                    } else {
                        How::Whole
                    };
                    match versions.compare(before, after, how)? {
                        Between::Hunks(hunks) => changed(hunks.iter().copied(), &mut changes),
                        Between::TooLarge => continue,
                        Between::Missing => {
                            file.left.push((v, lines));
                            return Ok(Met::Missing(v));
                        }
                    }
                }
                let (passed, stay) = split(&lines, &changes);
                lines = stay;
                if !passed.is_empty() {
                    file.pass(from, passed);
                }
            }
            let commit = self.version(v).map_or(0, |v| v.commit);
            file.told
                .extend(lines.iter().map(|&(_, len, first)| (first, len, commit)));
        }
        Ok(Met::End)
    }

    fn version(&self, v: u32) -> Option<&Version> {
        self.ancestry.versions.get(v as usize)
    }

    fn made(&self, v: u32) -> Made {
        let version = self.version(v);
        version.map_or(Made::New, |v| self.ancestry.made(v))
    }

    fn step(&self, v: u32) -> Option<(&Version, &Step)> {
        let version = self.version(v)?;
        let steps = self.steps.of(version.commit as usize)?;
        Some((version, steps.get(version.step as usize)?))
    }

    fn held(&self, v: u32) -> Option<HeldAt<'_>> {
        let (version, step) = self.step(v)?;
        Some(HeldAt {
            tag: step.after(),
            commit: self.index.commits.get(version.commit as usize)?.id,
            path: self.index.paths.path_name(step.path)?,
        })
    }

    fn sources(&self, v: u32) -> impl Iterator<Item = (u32, Source)> + '_ {
        let made = self.made(v);
        let one = match made {
            Made::From(from) => Some(Source::Held(from)),
            Made::Moved(gone) => Some(Source::Moved(gone)),
            _ => None,
        };
        let several = match made {
            Made::Merged(at) => self.ancestry.sources.get(at.range()),
            _ => None,
        };
        let several = several.unwrap_or_default().iter().copied();
        (0..).zip(one.into_iter().chain(several))
    }

    fn came_from(&self, v: u32, nth: u32, gone: Stretch, decided: &Decided) -> Option<Option<u32>> {
        self.renamed(v, gone)
            .or_else(|| decided.get(&(v, nth)).copied())
    }

    fn renamed(&self, v: u32, gone: Stretch) -> Option<Option<u32>> {
        let (version, step) = self.step(v)?;
        let commit = self.index.commits.get(version.commit as usize)?;
        if step.symlink() || self.made(v) != Made::Moved(gone) {
            return None;
        }
        let came = self.renames.of(&commit.id)?;
        let Ok(found) = came.binary_search_by_key(&version.step, |c| c.0) else {
            return Some(None);
        };
        let place = came.get(found)?.1 as usize;
        let from = self.ancestry.gone.get(gone.range())?.get(place)?.1;
        (from != UNTOLD).then_some(Some(from))
    }

    fn look_for<S: RepoSource>(
        &self,
        source: &S,
        until: Option<Instant>,
        open: &[Open],
    ) -> Result<Option<Decided>, OwnError<S::Error>> {
        let mut searches: Vec<Search> = Vec::new();
        let mut lists: Vec<Vec<(PathId, u32)>> = Vec::new();
        let mut at: HashMap<Stretch, usize> = HashMap::default();
        let mut places: Vec<(usize, usize)> = Vec::with_capacity(open.len());
        for &(v, _, gone) in open {
            let n = *at.entry(gone).or_insert_with(|| {
                let files = self.ancestry.gone.get(gone.range());
                let mut files = files.unwrap_or_default().to_vec();
                let name = |path: PathId| self.index.paths.path_name(path).unwrap_or_default();
                files.sort_by(|a, b| as_listed(name(a.0), name(b.0)));
                let gone = files.iter();
                let gone = gone.filter_map(|&(path, v)| {
                    Some(Held {
                        path,
                        ..self.file(v)?
                    })
                });
                searches.push(Search {
                    gone: gone.collect(),
                    wanted: Vec::new(),
                });
                lists.push(files);
                searches.len() - 1
            });
            if let (Some(search), Some(file)) = (searches.get_mut(n), self.file(v)) {
                search.wanted.push(file);
                places.push((n, search.wanted.len() - 1));
            }
        }
        let found = find(source, self.index, &searches, until)?;
        let Some(found) = found.into_iter().collect::<Option<Vec<_>>>() else {
            return Ok(None);
        };
        let came = open.iter().zip(places).map(|(&(v, nth, _), (n, i))| {
            let place = found.get(n).and_then(|f| *f.get(i)?);
            let from = place.and_then(|j| Some(lists.get(n)?.get(j as usize)?.1));
            ((v, nth), from)
        });
        Ok(Some(came.collect()))
    }

    fn look_in_trees<S: RepoSource>(
        &self,
        source: &S,
        open: &[Open],
    ) -> Result<Result<Decided, Lacking>, OwnError<S::Error>> {
        let mut lacking = Lacking::default();
        let mut merged: Vec<((u32, u32), Open)> = Vec::new();
        for &(v, nth, gone) in open {
            match (self.version(v), self.made(v)) {
                (Some(version), Made::Merged(_)) => {
                    merged.push(((version.commit, nth), (v, nth, gone)));
                }
                _ => match self.renames_unknown(v) {
                    Some(commit) => lacking.renames.push(commit),
                    None => return Ok(Err(Lacking::default())),
                },
            }
        }
        lacking.renames.dedup();
        merged.sort_unstable_by_key(|m| (m.0, m.1 .0));

        let mut sides: Vec<(u32, u32)> = merged.iter().map(|m| m.0).collect();
        sides.dedup();
        let span = tracing::info_span!("look_in_trees", files = merged.len(), trees = sides.len());
        let _entered = span.enter();
        let mut lost = Vec::with_capacity(sides.len());
        for (merge, nth) in sides {
            lost.push(self.lost(source, merge, nth)?);
        }
        let names: HashSet<&[u8]> = lost
            .iter()
            .flat_map(|(_, files)| files)
            .map(|(name, _)| name.as_slice())
            .collect();
        let paths = self.index.paths.path_names();
        let paths: HashMap<&[u8], PathId> = paths
            .filter(|(_, name)| names.contains(name))
            .map(|(id, name)| (name, id))
            .collect();
        let merges = || merged.chunk_by(|a, b| a.0 == b.0);
        let searches = merges().zip(&lost).map(|(merge, (parent, files))| {
            let mut files: Vec<&(Vec<u8>, Oid)> = files.iter().collect();
            files.sort_by(|a, b| as_listed(&a.0, &b.0));
            let gone = files.iter().filter_map(|(name, blob)| {
                let path = *paths.get(name.as_slice())?;
                Some(Held {
                    path,
                    tag: Tag::of(blob),
                    commit: *parent,
                    at: path,
                })
            });
            Search {
                gone: gone.collect(),
                wanted: merge.iter().filter_map(|m| self.file(m.1 .0)).collect(),
            }
        });
        let searches: Vec<Search> = searches.collect();
        let found = find(source, self.index, &searches, None)?;

        let mut decided = Decided::default();
        for ((merge, search), found) in merges().zip(&searches).zip(found) {
            for (&(_, (v, nth, gone)), from) in merge.iter().zip(found.unwrap_or_default()) {
                let path = from.and_then(|from| Some(search.gone.get(from as usize)?.path));
                let followed = self.ancestry.gone.get(gone.range()).unwrap_or_default();
                let version = followed.iter().find(|g| Some(g.0) == path).map(|g| g.1);
                match (path, version.filter(|&v| v != UNTOLD)) {
                    (Some(path), None) => lacking.paths.push(path),
                    (_, version) => {
                        decided.insert((v, nth), version);
                    }
                }
            }
        }
        Ok(if lacking == Lacking::default() {
            Ok(decided)
        } else {
            Err(lacking)
        })
    }

    fn lost<S: RepoSource>(
        &self,
        source: &S,
        merge: u32,
        nth: u32,
    ) -> Result<(u32, Files), OwnError<S::Error>> {
        let parents = self.parents.of(merge as usize);
        let parent = parents.get(nth as usize).copied().unwrap_or(NO_PARENT);
        let id = |commit: u32| self.index.commits.get(commit as usize).map(|c| c.id);
        let files = match (id(merge), id(parent)) {
            (Some(merge), Some(parent)) => source.files_lost(merge, parent),
            _ => Ok(Vec::new()),
        };
        Ok((parent, files.map_err(OwnError::Source)?))
    }

    fn file(&self, v: u32) -> Option<Held> {
        let (version, step) = self.step(v)?;
        Some(Held {
            path: step.path,
            tag: step.after(),
            commit: version.commit,
            at: step.path,
        })
    }

    fn squeezes(&self, v: u32) -> bool {
        let commit = self.version(v).map(|v| v.commit);
        commit.is_some_and(self.passes) && !matches!(self.made(v), Made::Merged(_))
    }

    fn kept_hunks(&self, v: u32) -> Option<Hunks<'_>> {
        let version = self.version(v)?;
        if !matches!(self.made(v), Made::From(_)) || self.squeezes(v) {
            return None;
        }
        let mut hunks = self.kept.of(version.commit);
        hunks.nth(version.step as usize).flatten()
    }

    /// The versions missing where files stopped and those needed next: all on the way most lines go to a version whose lines are known, or `ahead` comparisons' where none is near, and then more of them the next time.
    fn lacking<S: RepoSource>(
        &self,
        source: &S,
        stopped: &[u32],
        ahead: &mut usize,
        decided: &Decided,
    ) -> Result<Vec<Oid>, OwnError<S::Error>> {
        let mut wanted: Vec<(Tag, u32)> = Vec::new();
        let mut far = false;
        for &at in stopped {
            let mut way: Vec<Vec<u32>> = Vec::new();
            let mut known = false;
            let mut next = Some(at);
            while let Some(v) = next.filter(|_| way.len() < LONGEST_WAY.max(*ahead)) {
                known = (self.known)(v).is_some();
                if known {
                    break;
                }
                let from = self.sources(v).filter_map(|(nth, source)| match source {
                    Source::Held(from) => Some(from),
                    Source::Moved(gone) => self.came_from(v, nth, gone, decided).flatten(),
                });
                let versions: Vec<u32> = std::iter::once(v).chain(from).collect();
                next = versions.get(1).copied();
                if next.is_some() && self.kept_hunks(v).is_none() {
                    way.push(versions);
                }
            }
            let some = if known { way.len() } else { *ahead };
            far |= !known && (next.is_some() || way.len() > some);
            let versions = way.into_iter().take(some).flatten();
            wanted.extend(versions.map(|v| (tag_of(self.ancestry, self.steps, v), v)));
        }
        if far {
            *ahead *= AHEAD;
        }
        wanted.sort_unstable();
        wanted.dedup_by_key(|w| w.0);
        let tags: Vec<Tag> = wanted.iter().map(|w| w.0).collect();
        let sizes = source.sizes_of(&tags).map_err(OwnError::Source)?;
        let mut lacking: Vec<Oid> = Vec::new();
        for ((_, v), _) in wanted.into_iter().zip(sizes).filter(|w| w.1.is_none()) {
            let blob = self.blob(source, v).map_err(OwnError::Source)?;
            let Some(blob) = blob else {
                continue;
            };
            if source.text_of(blob).map_err(OwnError::Source)?.is_none() {
                lacking.push(blob);
            }
        }
        Ok(lacking)
    }

    fn blob<S: RepoSource>(&self, source: &S, v: u32) -> Result<Option<Oid>, S::Error> {
        match self.file(v) {
            Some(file) => blob_of(source, self.index, &file),
            None => Ok(None),
        }
    }
}

fn owned(runs: &[Run], lines: &[Lines], told: &mut Vec<Lines>) {
    let (mut near, mut begins) = (0, 0);
    for &(start, len, first) in lines {
        while let Some(run) = runs.get(near).filter(|r| begins + r.1 <= start) {
            begins += run.1;
            near += 1;
        }
        let mut end = begins;
        for &(commit, count) in runs.get(near..).unwrap_or_default() {
            let at = end.max(start);
            end += count;
            let to = end.min(start + len);
            if at < to {
                told.push((first + (at - start), to - at, commit));
            }
            if end >= start + len {
                break;
            }
        }
    }
}

struct Change {
    from: u32,
    to: u32,
    further: i64,
}

fn changed(hunks: impl Iterator<Item = Hunk>, out: &mut Vec<Change>) {
    out.clear();
    let (mut at, mut further) = (0u32, 0i64);
    for h in hunks {
        let from = at + h.same;
        at = from + h.added;
        further += i64::from(h.added) - i64::from(h.removed);
        out.push(Change {
            from,
            to: at,
            further,
        });
    }
}

fn split(lines: &[Lines], changes: &[Change]) -> (Vec<Lines>, Vec<Lines>) {
    let mut passed: Vec<Lines> = Vec::with_capacity(lines.len());
    let mut stay: Vec<Lines> = Vec::new();
    let mut near = 0;
    for &(start, len, first) in lines {
        while changes.get(near).is_some_and(|c| c.to <= start) {
            near += 1;
        }
        let (mut at, end, mut next) = (start, start + len, near);
        while at < end {
            while changes.get(next).is_some_and(|c| c.to <= at) {
                next += 1;
            }
            let further = match next.checked_sub(1) {
                Some(before) => changes.get(before).map_or(0, |c| c.further),
                None => 0,
            };
            let change = changes.get(next);
            let from = change.map_or(end, |c| c.from.min(end));
            if at < from {
                let there = (i64::from(at) - further) as u32;
                extend(&mut passed, (there, from - at, first + (at - start)));
                at = from;
            }
            let to = change.map_or(end, |c| c.to.min(end));
            if at < to {
                extend(&mut stay, (at, to - at, first + (at - start)));
                at = to;
            }
        }
    }
    for lines in [&mut passed, &mut stay] {
        if !lines.is_sorted() {
            lines.sort_unstable();
        }
    }
    (passed, stay)
}

fn extend(lines: &mut Vec<Lines>, more: Lines) {
    match lines.last_mut() {
        Some(last) if last.0 + last.1 == more.0 && last.2 + last.1 == more.2 => last.1 += more.1,
        _ => lines.push(more),
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::indexing_slicing)]

    use super::*;
    use crate::gix_source::made::Random;

    fn some_lines(random: &mut Random, of: usize) -> (Vec<Lines>, usize) {
        let mut lines: Vec<Lines> = Vec::new();
        let mut asked = 0;
        for _ in 0..random.below(5) {
            let start = random.below(of);
            let len = 1 + random.below(of - start) as u32;
            lines.push((start as u32, len, asked));
            asked += len;
        }
        lines.sort_unstable();
        (lines, asked as usize)
    }

    fn overlaps(lines: &[Lines]) -> usize {
        let next = lines.windows(2);
        next.filter(|w| w[0].0 + w[0].1 > w[1].0).count()
    }

    #[test]
    fn lines_that_came_from_the_same_ones_are_each_told_whose_those_are() {
        let mut random = Random::new(11);
        let mut shared = 0;
        for _ in 0..2_000 {
            let runs: Vec<Run> = (0..1 + random.below(6) as u32)
                .map(|commit| (commit, 1 + random.below(5) as u32))
                .collect();
            let of_run = |&(commit, count): &Run| std::iter::repeat_n(commit, count as usize);
            let each: Vec<u32> = runs.iter().flat_map(of_run).collect();
            let (lines, asked) = some_lines(&mut random, each.len());
            shared += overlaps(&lines);

            let mut expected = vec![None; asked];
            for &(start, len, first) in &lines {
                for n in 0..len {
                    expected[(first + n) as usize] = Some(each[(start + n) as usize]);
                }
            }
            let mut told = Vec::new();
            owned(&runs, &lines, &mut told);
            let mut ours = vec![None; asked];
            for (at, len, commit) in told {
                for n in at..at + len {
                    assert_eq!(ours[n as usize].replace(commit), None);
                }
            }
            assert_eq!(ours, expected, "{runs:?}, {lines:?}");
        }
        assert!(shared > 1_000, "{shared}");
    }

    #[test]
    fn lines_that_came_from_the_same_ones_each_go_through_the_hunks_in_order() {
        let mut random = Random::new(12);
        let mut shared = 0;
        for _ in 0..2_000 {
            let mut each: Vec<Option<u32>> = Vec::new();
            let mut hunks: Vec<Hunk> = Vec::new();
            let mut before = 0;
            for _ in 0..random.below(6) {
                let hunk = Hunk {
                    same: random.below(4) as u32,
                    removed: random.below(3) as u32,
                    added: random.below(4) as u32,
                };
                each.extend((before..before + hunk.same).map(Some));
                each.extend((0..hunk.added).map(|_| None));
                before += hunk.same + hunk.removed;
                hunks.push(hunk);
            }
            each.extend((before..=before + random.below(4) as u32).map(Some));
            let (lines, asked) = some_lines(&mut random, each.len());
            shared += overlaps(&lines);

            let mut expected = vec![None; asked];
            for &(start, len, first) in &lines {
                for n in 0..len {
                    let at = start + n;
                    let there = each[at as usize].map_or((false, at), |there| (true, there));
                    expected[(first + n) as usize] = Some(there);
                }
            }
            let mut changes = Vec::new();
            changed(hunks.iter().copied(), &mut changes);
            let (passed, stay) = split(&lines, &changes);
            assert!(
                passed.is_sorted() && stay.is_sorted(),
                "{passed:?}, {stay:?}"
            );
            let mut ours = vec![None; asked];
            for (passed, lines) in [(true, passed), (false, stay)] {
                for (start, len, first) in lines {
                    for n in 0..len {
                        let told = ours[(first + n) as usize].replace((passed, start + n));
                        assert_eq!(told, None);
                    }
                }
            }
            assert_eq!(ours, expected, "{hunks:?}, {lines:?}");
        }
        assert!(shared > 1_000, "{shared}");
    }
}
